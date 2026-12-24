import { isUUID } from 'class-validator';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Actor } from '../applications/application-access';
import { AnalyticsQuery } from './analytics.dto';
import { analyticsSql } from './analytics.sql';
const stages = ['RESPONSES', 'INTERVIEWS', 'INTERNSHIPS', 'OFFERS', 'HIRED'] as const;
const rounded = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ratio = (n: number, d: number) => (d === 0 ? null : rounded((n / d) * 100));
type Reason =
  | 'not_applicable_for_filter'
  | 'zero_denominator'
  | 'no_data'
  | 'mixed_currencies'
  | 'no_previous_stage';
interface Context {
  reason: Reason;
  unfiltered_total: number | null;
  excluded_dimensions: string[];
}
interface Raw {
  reached: Record<string, number>;
  views_total: number;
  expense_totals: { currency: string; amount: number }[];
  hired: number;
  passed_hires: number;
  unfiltered_search_hired: number;
  unfiltered_search_passed: number;
  unfiltered_search_responses: number;
  unfiltered_plan_hired: number;
  time_to_hire_days: number | null;
  time_on_stage: { stage: string; samples: number; avg_seconds: number; median_seconds: number }[];
  current_by_stage: Record<string, number>;
  rejections: {
    rejection_reason_id: string | null;
    rejection_side: string | null;
    reason_name: string | null;
    count: number;
  }[];
  counters: { no_show: number; reschedule: number; no_answer: number };
  sources: {
    source_id: string | null;
    source_name: string;
    responses: number;
    offers_reached: number;
    hired: number;
  }[];
  plan: {
    vacancy_id: string;
    vacancy_title: string;
    planned: number;
    hired: number;
    unfiltered_hired: number;
  }[];
  planned: number;
  vacancy_close_time_days: number | null;
  closed_vacancies: number;
  openings: { total: number; reopened: number };
  completed: { passed: number; total: number };
}
@Injectable()
export class AnalyticsService {
  constructor(private readonly db: DataSource) {}
  async overview(q: AnalyticsQuery, actor: Actor) {
    if (
      actor.role !== 'manager' &&
      q.department_id !== undefined &&
      (typeof q.department_id !== 'string' || !isUUID(q.department_id))
    )
      throw new BadRequestException('department_id должен быть UUID.');
    const department =
      actor.role === 'manager' ? (actor.department_id ?? null) : (q.department_id ?? null);
    const emptyScope = actor.role === 'manager' && !actor.department_id;
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const [period] = await m.query<
        { id: string; code: string; start_date: string; end_date: string }[]
      >('SELECT id,code,start_date::text,end_date::text FROM reporting_periods WHERE id=$1', [
        q.period_id,
      ]);
      if (!period) throw new NotFoundException('Отчётный период не найден.');
      const [{ result: raw }] = await m.query<{ result: Raw }[]>(analyticsSql, [
        period.start_date,
        period.end_date,
        q.vacancy_id ?? null,
        department,
        q.source_id ?? null,
        q.search_type ?? null,
        emptyScope,
        q.period_id,
      ]);
      const warnings: { metric: string; reason: Reason }[] = [];
      const metric_context: Record<string, Context> = {};
      const unavailable = (
        metric: string,
        reason: Reason,
        total: number | null = null,
        excluded: string[] = [],
      ): null => {
        warnings.push({ metric, reason });
        metric_context[metric] = {
          reason,
          unfiltered_total: total === null ? null : rounded(total),
          excluded_dimensions: excluded,
        };
        return null;
      };
      const fraction = (metric: string, n: number, d: number) =>
        d === 0 ? unavailable(metric, 'zero_denominator') : ratio(n, d);
      const average = (metric: string, value: number | null) =>
        value === null ? unavailable(metric, 'no_data') : rounded(value);
      const searchExcluded = q.search_type ? ['search_type'] : [];
      const appExcluded = [...(q.source_id ? ['source_id'] : []), ...searchExcluded];
      const views = q.search_type
        ? unavailable('views_total', 'not_applicable_for_filter', raw.views_total, searchExcluded)
        : raw.views_total;
      const funnel: {
        stage: string;
        reached: number | null;
        conversion_from_prev_percent: number | null;
      }[] = [{ stage: 'VIEWS', reached: views, conversion_from_prev_percent: null }];
      // VIEWS has no previous stage; its structural null is explained rather than treated as zero.
      unavailable('funnel.VIEWS.conversion_from_prev_percent', 'no_previous_stage');
      if (views === null)
        unavailable(
          'funnel.VIEWS.reached',
          'not_applicable_for_filter',
          raw.views_total,
          searchExcluded,
        );
      for (const [index, stage] of stages.entries()) {
        const n = raw.reached[stage] ?? 0;
        const previous = index === 0 ? views : (raw.reached[stages[index - 1]] ?? 0);
        const conversion =
          previous === null
            ? unavailable(
                `funnel.${stage}.conversion_from_prev_percent`,
                'not_applicable_for_filter',
                ratio(raw.unfiltered_search_responses, raw.views_total),
                searchExcluded,
              )
            : fraction(`funnel.${stage}.conversion_from_prev_percent`, n, previous);
        funnel.push({ stage, reached: n, conversion_from_prev_percent: conversion });
      }
      const sources = raw.sources.map((s) => ({
        ...s,
        conversion_hired_percent: fraction(
          `sources.${s.source_id ?? 'unknown'}.conversion_hired_percent`,
          s.hired,
          s.responses,
        ),
      }));
      const plan = {
        planned_total: appExcluded.length
          ? unavailable('plan.planned_total', 'not_applicable_for_filter', raw.planned, appExcluded)
          : raw.planned,
        hired_total: raw.hired,
        completion_percent: appExcluded.length
          ? unavailable(
              'plan.completion_percent',
              'not_applicable_for_filter',
              ratio(raw.unfiltered_plan_hired, raw.planned),
              appExcluded,
            )
          : fraction('plan.completion_percent', raw.hired, raw.planned),
        items: raw.plan.map((p) => ({
          vacancy_id: p.vacancy_id,
          vacancy_title: p.vacancy_title,
          period_id: q.period_id,
          planned: appExcluded.length
            ? unavailable(
                `plan.${p.vacancy_id}.planned`,
                'not_applicable_for_filter',
                p.planned,
                appExcluded,
              )
            : p.planned,
          hired: p.hired,
          completion_percent: appExcluded.length
            ? unavailable(
                `plan.${p.vacancy_id}.completion_percent`,
                'not_applicable_for_filter',
                ratio(p.unfiltered_hired, p.planned),
                appExcluded,
              )
            : fraction(`plan.${p.vacancy_id}.completion_percent`, p.hired, p.planned),
        })),
      };
      const amount = raw.expense_totals.length > 1 ? null : (raw.expense_totals[0]?.amount ?? 0);
      const expenseReason: Reason | null = q.search_type
        ? 'not_applicable_for_filter'
        : amount === null
          ? 'mixed_currencies'
          : null;
      const expenses = expenseReason
        ? unavailable('cost.expenses_total', expenseReason, amount, searchExcluded)
        : rounded(amount!);
      const costValue = (key: string, denominator: number, unfilteredDenominator: number) =>
        expenseReason
          ? unavailable(
              key,
              expenseReason,
              amount === null || unfilteredDenominator === 0
                ? null
                : amount / unfilteredDenominator,
              searchExcluded,
            )
          : denominator === 0
            ? unavailable(key, 'zero_denominator')
            : rounded(amount! / denominator);
      const cost = {
        expenses_total: expenses,
        currency:
          raw.expense_totals.length > 1 ? 'mixed' : (raw.expense_totals[0]?.currency ?? 'RUB'),
        unfiltered_expenses_by_currency: {
          items: raw.expense_totals,
          excluded_dimensions: searchExcluded,
        },
        hired: raw.hired,
        passed_hires: raw.passed_hires,
        direct_cost: costValue('cost.direct_cost', raw.hired, raw.unfiltered_search_hired),
        successful_hire_cost: costValue(
          'cost.successful_hire_cost',
          raw.passed_hires,
          raw.unfiltered_search_passed,
        ),
        not_connected: { internal_labor_costs: true },
      };
      const reopen = ratio(raw.openings.reopened, raw.openings.total);
      const kpi = {
        hired: raw.hired,
        time_to_hire_days: average('kpi.time_to_hire_days', raw.time_to_hire_days),
        vacancy_close_time_days: appExcluded.length
          ? unavailable(
              'kpi.vacancy_close_time_days',
              'not_applicable_for_filter',
              raw.vacancy_close_time_days,
              appExcluded,
            )
          : average('kpi.vacancy_close_time_days', raw.vacancy_close_time_days),
        reopen_share_percent: appExcluded.length
          ? unavailable(
              'kpi.reopen_share_percent',
              'not_applicable_for_filter',
              reopen,
              appExcluded,
            )
          : fraction('kpi.reopen_share_percent', raw.openings.reopened, raw.openings.total),
        plan_completion_percent: plan.completion_percent,
        is_result_passed_percent: fraction(
          'kpi.is_result_passed_percent',
          raw.completed.passed,
          raw.completed.total,
        ),
        is_result_completed: raw.completed.total,
        is_result_passed: raw.completed.passed,
      };
      if (kpi.plan_completion_percent === null) {
        const c = metric_context['plan.completion_percent'];
        unavailable(
          'kpi.plan_completion_percent',
          c.reason,
          c.unfiltered_total,
          c.excluded_dimensions,
        );
      }
      return {
        period,
        filters: {
          vacancy_id: q.vacancy_id ?? null,
          department_id: department,
          source_id: q.source_id ?? null,
          search_type: q.search_type ?? null,
          empty_scope: emptyScope,
        },
        views_total: views,
        funnel,
        kpi,
        time_on_stage: raw.time_on_stage
          .sort(
            (a, b) =>
              stages.indexOf(a.stage as (typeof stages)[number]) -
              stages.indexOf(b.stage as (typeof stages)[number]),
          )
          .map((t) => ({
            ...t,
            avg_seconds: rounded(t.avg_seconds),
            median_seconds: rounded(t.median_seconds),
          })),
        current_by_stage: stages.map((stage) => ({
          stage,
          count: raw.current_by_stage[stage] ?? 0,
        })),
        rejections: {
          items: raw.rejections,
          total: raw.rejections.reduce((sum, r) => sum + r.count, 0),
          counters: raw.counters,
        },
        sources,
        plan,
        cost,
        metric_context,
        warnings,
      };
    });
  }
  async csv(q: AnalyticsQuery, actor: Actor) {
    const data = await this.overview(q, actor);
    const header = [
      'table',
      'stage',
      'reason_id',
      'rejection_side',
      'source_id',
      'vacancy_id',
      'name',
      'count',
      'responses',
      'offers_reached',
      'hired',
      'planned',
      'conversion_from_prev_percent',
      'conversion_hired_percent',
      'completion_percent',
      'reason',
      'unfiltered_total',
      'excluded_dimensions',
    ];
    const rows: Record<string, unknown>[] = [];
    const context = (key: string) => {
      const c = data.metric_context[key];
      return c
        ? {
            reason: c.reason,
            unfiltered_total: c.unfiltered_total,
            excluded_dimensions: c.excluded_dimensions.join(';'),
          }
        : {};
    };
    for (const f of data.funnel)
      rows.push({
        table: 'funnel',
        stage: f.stage,
        count: f.reached,
        conversion_from_prev_percent: f.conversion_from_prev_percent,
        ...context(
          f.reached === null
            ? `funnel.${f.stage}.reached`
            : `funnel.${f.stage}.conversion_from_prev_percent`,
        ),
      });
    for (const r of data.rejections.items)
      rows.push({
        table: 'rejections',
        reason_id: r.rejection_reason_id,
        rejection_side: r.rejection_side,
        name: r.reason_name,
        count: r.count,
      });
    for (const [name, count] of Object.entries(data.rejections.counters))
      rows.push({ table: 'rejections', name, count });
    for (const s of data.sources)
      rows.push({
        table: 'sources',
        ...s,
        name: s.source_name,
        ...context(`sources.${s.source_id ?? 'unknown'}.conversion_hired_percent`),
      });
    for (const p of data.plan.items)
      rows.push({
        table: 'plan',
        ...p,
        name: p.vacancy_title,
        ...context(
          p.planned === null
            ? `plan.${p.vacancy_id}.planned`
            : `plan.${p.vacancy_id}.completion_percent`,
        ),
      });
    const cell = (value: unknown) => {
      let text = value === null || value === undefined ? '' : String(value);
      if (typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    return (
      '\ufeff' +
      [
        header.map(cell).join(','),
        ...rows.map((r) => header.map((k) => cell(r[k])).join(',')),
      ].join('\r\n') +
      '\r\n'
    );
  }
}

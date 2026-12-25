'use client';
import type { Period } from '../../lib/portal';
import { stageNames } from '../../lib/portal';
import { Card } from '../ui';
export interface MetricContext {
  reason: string;
  unfiltered_total: number | null;
  excluded_dimensions: string[];
}
export interface Analytics {
  period: Period;
  filters: { department_id: string | null };
  views_total: number | null;
  funnel: { stage: string; reached: number | null; conversion_from_prev_percent: number | null }[];
  kpi: { hired: number; time_to_hire_days: number | null; plan_completion_percent: number | null };
  cost: { direct_cost: number | null; successful_hire_cost: number | null; currency: string };
  current_by_stage: { stage: string; count: number }[];
  metric_context: Record<string, MetricContext>;
  warnings: { metric: string; reason: string }[];
  rejections: {
    items: {
      rejection_reason_id: string | null;
      rejection_side: string | null;
      reason_name: string | null;
      count: number;
    }[];
    counters: { no_show: number; reschedule: number; no_answer: number };
  };
  sources: {
    source_id: string | null;
    source_name: string;
    responses: number;
    offers_reached: number;
    hired: number;
    conversion_hired_percent: number | null;
  }[];
  plan: {
    items: {
      vacancy_id: string;
      vacancy_title: string;
      planned: number | null;
      hired: number;
      completion_percent: number | null;
    }[];
  };
}
export const reasons: Record<string, string> = {
  not_applicable_for_filter: 'Метрика недоступна с выбранным фильтром',
  zero_denominator: 'Нет данных для деления',
  no_data: 'Нет данных за период',
  no_previous_stage: 'У первого этапа нет предыдущего',
  mixed_currencies: 'Расходы в разных валютах',
};
const dimensions: Record<string, string> = { search_type: 'тип поиска', source_id: 'источник' };
export const number = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
export function contextText(c?: MetricContext, metric = '') {
  if (!c) return 'Нет данных за выбранный период.';
  if (c.reason !== 'not_applicable_for_filter')
    return reasons[c.reason] ?? 'Недостаточно данных для расчёта.';
  const excluded = c.excluded_dimensions.map((d) => dimensions[d] ?? d).join(' и ');
  const value = number(c.unfiltered_total);
  if (metric.includes('conversion'))
    return `Конверсию нельзя точно рассчитать: просмотры не разделяются по типу поиска. Конверсия без этого фильтра: ${value}%.`;
  if (metric.includes('completion'))
    return `План найма не привязан к измерению «${excluded}». Выполнение плана без этого фильтра: ${value}%.`;
  if (metric.includes('VIEWS') || metric === 'views_total')
    return `Просмотры не разделяются по типу поиска. Общее значение по остальным фильтрам: ${value}.`;
  if (metric.includes('plan') || metric.includes('planned'))
    return `План найма не привязан к измерению «${excluded}». Значение без этого фильтра: ${value}.`;
  if (metric.includes('cost') || metric.includes('expense'))
    return `Расходы не разделяются по типу поиска. Значение без этого фильтра: ${value} ₽.`;
  return `Показатель нельзя точно отнести к измерению «${excluded}». Значение без этого фильтра: ${value}.`;
}
export function MetricHelp() {
  return (
    <details className="notice">
      <summary>Как считаются показатели и что означает «—»</summary>
      <p>
        Выполнение плана = фактические наймы / план × 100%. Время до выхода — среднее число дней от
        отклика до даты выхода.
      </p>
      <p>
        Прямая стоимость = расходы / фактические наймы. Успешная стоимость = расходы / наймы с
        пройденным ИС.
      </p>
      <p>
        Конверсия = достигшие этапа / достигшие предыдущего × 100%. Пропущенные необязательные этапы
        учитываются как достигнутые при переходе дальше. Просмотры считаются отдельно.
      </p>
      <p>
        Будущие даты выхода не входят в факт найма. Прочерк означает отсутствие данных, нулевой
        знаменатель или невозможность точно применить выбранный фильтр; наведите на него для
        пояснения.
      </p>
    </details>
  );
}
export function Metric({
  value,
  metric,
  data,
  suffix = '',
}: {
  value: number | null | undefined;
  metric: string;
  data: Analytics;
  suffix?: string;
}) {
  const title = value == null ? contextText(data.metric_context[metric], metric) : undefined;
  return (
    <span title={title} aria-label={title} tabIndex={value == null ? 0 : undefined}>
      {number(value)}
      {value != null ? suffix : ''}
    </span>
  );
}
export function Kpis({ data }: { data: Analytics }) {
  const items = [
    {
      label: 'Выполнение плана найма',
      value: data.kpi.plan_completion_percent,
      key: 'kpi.plan_completion_percent',
      suffix: ' %',
      icon: '◎',
    },
    {
      label: 'Время до выхода',
      value: data.kpi.time_to_hire_days,
      key: 'kpi.time_to_hire_days',
      suffix: ' дн.',
      icon: '◷',
    },
    {
      label: 'Прямая стоимость найма',
      value: data.cost.direct_cost,
      key: 'cost.direct_cost',
      suffix: data.cost.currency === 'RUB' ? ' ₽' : ' ' + data.cost.currency,
      icon: '↗',
    },
    {
      label: 'Стоимость успешного найма',
      value: data.cost.successful_hire_cost,
      key: 'cost.successful_hire_cost',
      suffix: data.cost.currency === 'RUB' ? ' ₽' : ' ' + data.cost.currency,
      icon: '✓',
    },
  ];
  return (
    <div className="kpi-grid">
      {items.map((i) => (
        <Card key={i.key}>
          <span className="kpi-icon" aria-hidden>
            {i.icon}
          </span>
          <div className="kpi-number">
            <Metric value={i.value} metric={i.key} data={data} suffix={i.suffix} />
          </div>
          <div className="kpi-label">{i.label}</div>
        </Card>
      ))}
    </div>
  );
}
export function FunnelChart({ data }: { data: Analytics }) {
  const max = Math.max(1, ...data.funnel.map((f) => f.reached ?? 0));
  return (
    <Card>
      <div className="section-heading">
        <h2>Воронка подбора</h2>
        <span
          className="muted"
          title="Пропущенные необязательные этапы считаются достигнутыми при переходе на более поздний этап."
        >
          Уникальные отклики · накопительное достижение этапов
        </span>
      </div>
      <div className="table-scroll">
        <div className="funnel-chart">
          {data.funnel.map((f, i) => (
            <div className="funnel-step" key={f.stage}>
              <div className="muted">
                {String(i + 1).padStart(2, '0')} · {stageNames[f.stage]}
              </div>
              <div className="bar-track">
                {f.reached != null && f.reached > 0 && (
                  <div
                    className="bar"
                    style={{
                      height: Math.max(3, (100 * f.reached) / max) + '%',
                      opacity: 1 - i * 0.1,
                    }}
                  />
                )}
              </div>
              <div className="metric-value">
                <Metric data={data} value={f.reached} metric={`funnel.${f.stage}.reached`} />
              </div>
              <p className="muted">
                <Metric
                  data={data}
                  value={f.conversion_from_prev_percent}
                  metric={`funnel.${f.stage}.conversion_from_prev_percent`}
                  suffix=" %"
                />
                {i > 0 ? ' от предыдущего' : ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

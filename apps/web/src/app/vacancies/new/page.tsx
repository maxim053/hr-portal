import { Access } from '../../../components/layout/app-shell';
import { VacancyForm } from '../../../components/vacancies/vacancy-form';
import { PageHeader } from '../../../components/ui';
export default function Page() {
  return (
    <Access write>
      <PageHeader title="Новая вакансия" description="Опишите роль и выберите воронку подбора." />
      <VacancyForm />
    </Access>
  );
}

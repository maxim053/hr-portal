import { Access } from '../../../components/layout/app-shell';
import { VacancyDetail } from '../../../components/vacancies/vacancy-detail';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Access>
      <VacancyDetail key={id} id={id} />
    </Access>
  );
}

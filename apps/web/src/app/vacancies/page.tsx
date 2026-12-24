import { Access } from '../../components/layout/app-shell';
import { VacancyList } from '../../components/vacancies/vacancy-list';
export default function Page() {
  return (
    <Access>
      <VacancyList />
    </Access>
  );
}

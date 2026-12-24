'use client';
import { useAuth } from '../auth/auth-provider';
import { Dashboard } from '../components/analytics/dashboard';
import { Card, PageHeader, EmptyState, Spinner } from '../components/ui';
export default function Home() {
  const { user } = useAuth();
  if (!user) return <Spinner />;
  if (user.role === 'interviewer')
    return (
      <main>
        <PageHeader
          title={`Здравствуйте, ${user.name}`}
          description="Добро пожаловать в HR Portal."
        />
        <Card>
          <EmptyState
            title="Рабочее пространство интервьюера"
            description="Недостаточно прав для кандидатов, вакансий и аналитики. Доступ к подбору предоставляют HR и администратор."
          />
        </Card>
      </main>
    );
  return <Dashboard />;
}

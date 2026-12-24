import { CandidateAccess } from '../../../components/candidates/candidate-access';
import { CandidateForm } from '../../../components/candidates/candidate-form';
import { ResumeUpload } from '../../../components/candidates/resume-upload';
import { PageHeader } from '../../../components/ui';
export default function NewCandidatePage() {
  return (
    <CandidateAccess writeOnly>
      <main className="candidate-card">
        <PageHeader
          title="Новый кандидат"
          description="Заполните карточку вручную или создайте её из резюме."
        />
        <ResumeUpload />
        <CandidateForm />
      </main>
    </CandidateAccess>
  );
}

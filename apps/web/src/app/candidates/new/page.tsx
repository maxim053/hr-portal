import { CandidateAccess } from '../../../components/candidates/candidate-access';
import { CandidateForm } from '../../../components/candidates/candidate-form';
export default function NewCandidatePage() {
  return (
    <CandidateAccess writeOnly>
      <main className="candidate-card">
        <h1>Новый кандидат</h1>
        <CandidateForm />
      </main>
    </CandidateAccess>
  );
}

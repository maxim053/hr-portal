import { CandidateAccess } from '../../components/candidates/candidate-access';
import { CandidateList } from '../../components/candidates/candidate-list';
export default function CandidatesPage() {
  return (
    <CandidateAccess>
      <CandidateList />
    </CandidateAccess>
  );
}

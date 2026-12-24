'use client';
import { useParams } from 'next/navigation';
import { CandidateAccess } from '../../../components/candidates/candidate-access';
import { CandidateCard } from '../../../components/candidates/candidate-card';
export default function CandidatePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <CandidateAccess>
      <CandidateCard key={id} id={id} />
    </CandidateAccess>
  );
}

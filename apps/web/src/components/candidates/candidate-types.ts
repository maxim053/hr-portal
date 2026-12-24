export interface CandidateTag {
  id: string;
  name: string;
}
export interface CandidateSource {
  id: string;
  code: string;
  name: string;
}
export interface PossibleDuplicate {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  matched_by: 'email' | 'phone';
}
export interface Candidate {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  resume_url: string | null;
  resume_text: string | null;
  portfolio_url: string | null;
  experience_summary: string | null;
  skills: string[];
  salary_expectation?: number | null;
  work_format: 'office' | 'remote' | 'hybrid' | null;
  source_id: string | null;
  source_detail: string | null;
  source: CandidateSource | null;
  tags: CandidateTag[];
  consent_pd: boolean;
  consent_pd_at: string | null;
  consent_source: string | null;
  pd_retention_until: string | null;
  is_anonymized: boolean;
  anonymized_at: string | null;
  created_at: string;
  updated_at: string;
  possible_duplicates?: PossibleDuplicate[];
}
export interface CandidatesPage {
  items: Candidate[];
  total: number;
  page: number;
  limit: number;
}
export const workFormats = { office: 'Офис', remote: 'Удалённо', hybrid: 'Гибрид' };

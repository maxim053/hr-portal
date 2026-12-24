export interface ChannelVacancy {
  id: string;
  title: string;
}
export interface ChannelApplication {
  id: string;
  vacancy_id: string;
  resume_id: string;
  created_at: string;
}
export interface ChannelResume {
  id: string;
  full_name: string;
  email?: string;
  phone?: string;
  city?: string;
  resume_text?: string;
}
export interface ChannelAdapter {
  readonly mode: 'mock' | 'real' | 'pending';
  fetchVacancies(): Promise<ChannelVacancy[]>;
  fetchApplications(since?: string): Promise<ChannelApplication[]>;
  fetchResume(externalId: string): Promise<ChannelResume>;
  pushStatus(applicationId: string, status: string): Promise<{ supported: boolean }>;
  fetchViewStats(
    vacancyId: string,
    period: string,
  ): Promise<{ vacancy_id: string; period: string; views: number }[]>;
}

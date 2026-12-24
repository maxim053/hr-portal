import {
  ChannelAdapter,
  ChannelApplication,
  ChannelResume,
  ChannelVacancy,
} from './channel-adapter';
export class AvitoAdapter implements ChannelAdapter {
  readonly mode = 'pending' as const;
  async fetchVacancies(): Promise<ChannelVacancy[]> {
    return [];
  }
  async fetchApplications(_since?: string): Promise<ChannelApplication[]> {
    void _since;
    return [];
  }
  async fetchResume(_externalId: string): Promise<ChannelResume> {
    void _externalId;
    throw new Error('AVITO_PENDING_API');
  }
  async pushStatus(_id: string, _status: string) {
    void _id;
    void _status;
    return { supported: false };
  }
  async fetchViewStats(_vacancyId: string, _period: string) {
    void _vacancyId;
    void _period;
    return [];
  }
}

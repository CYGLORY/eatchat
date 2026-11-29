import type { VisitorProfile } from '../../../models/profile';
import type { CloudCaller } from '../../cloud/cloud-caller';
import type { ProfileRepository } from '../contracts';
import { getLocalVisitorProfile } from '../local/local-profile-repository';

export class CloudProfileRepository implements ProfileRepository {
  constructor(private readonly caller: CloudCaller) {}
  async getVisitorProfile(): Promise<VisitorProfile> {
    return (await this.caller.call<Record<string, unknown>, VisitorProfile | null>('profile', { action: 'get' })) ?? getLocalVisitorProfile();
  }
  async initializeProfile(): Promise<VisitorProfile> {
    return await this.caller.call<Record<string, unknown>, VisitorProfile>('profile', { action: 'initialize' });
  }
  async updateProfile(profile: { nickname?: string; avatarPath?: string }): Promise<VisitorProfile> {
    return await this.caller.call<Record<string, unknown>, VisitorProfile>('profile', { action: 'update', ...profile });
  }
  async getProfileFeed(): Promise<{ profile: VisitorProfile; favoriteStoreIds: string[] }> {
    const feed = await this.caller.call<
      Record<string, unknown>,
      { profile: VisitorProfile | null; favoriteStoreIds: string[] }
    >('profile', { action: 'getWithFavorites' });
    return {
      profile: feed.profile ?? getLocalVisitorProfile(),
      favoriteStoreIds: Array.isArray(feed.favoriteStoreIds) ? feed.favoriteStoreIds : []
    };
  }
}

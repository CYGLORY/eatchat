import type { VisitorProfile } from '../../../models/profile';
import type { ProfileRepository } from '../contracts';

const VISITOR_PROFILE: VisitorProfile = {
  id: 'local-visitor',
  nickname: '一只胖胖',
  avatarPath: '/assets/avatars/visitor.png',
  authenticated: false
};

export class LocalProfileRepository implements ProfileRepository {
  /** 本地模式下收藏列表由外部（工厂）注入，聚合读取时一并返回。 */
  constructor(private readonly listFavoriteStoreIds: () => Promise<string[]> = async () => []) {}

  async getVisitorProfile(): Promise<VisitorProfile> {
    return { ...VISITOR_PROFILE };
  }
  async updateProfile(_profile: { nickname?: string; avatarPath?: string }): Promise<VisitorProfile> {
    return { ...VISITOR_PROFILE };
  }
  async initializeProfile(): Promise<VisitorProfile> {
    return { ...VISITOR_PROFILE };
  }
  async getProfileFeed(): Promise<{ profile: VisitorProfile; favoriteStoreIds: string[] }> {
    return {
      profile: { ...VISITOR_PROFILE },
      favoriteStoreIds: await this.listFavoriteStoreIds()
    };
  }
}

export function getLocalVisitorProfile(): VisitorProfile {
  return { ...VISITOR_PROFILE };
}

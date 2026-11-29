import { followEvents } from '../../app-events';
import type { CloudCaller } from '../../cloud/cloud-caller';
import type { FollowsRepository } from '../contracts';

export class CloudFollowsRepository implements FollowsRepository {
  constructor(private readonly caller: CloudCaller) {}

  listFollowingBloggerIds(): Promise<string[]> {
    return this.caller.call<Record<string, unknown>, string[]>('follows', { action: 'list' });
  }

  async setFollowing(bloggerId: string, following: boolean): Promise<void> {
    await this.caller.call('follows', { action: 'set', bloggerId, following });
    followEvents.emit({ bloggerId, following });
  }
}

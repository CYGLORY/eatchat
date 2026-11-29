import { FOLLOWS_STORAGE_KEY } from '../../../config/constants';
import { followEvents } from '../../app-events';
import type { StorageAdapter } from '../../storage-service';
import type { FollowsRepository } from '../contracts';

interface FollowRecord {
  version: 1;
  /** 已关注博主 ID，按关注时间倒序排列 */
  bloggerIds: string[];
}

function isFollowRecord(value: unknown): value is FollowRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<FollowRecord>;
  return (
    record.version === 1 &&
    Array.isArray(record.bloggerIds) &&
    record.bloggerIds.every((id) => typeof id === 'string' && id.length > 0)
  );
}

/** 本地模式（develop）的关注实现：与云端 follows 云函数同契约，换设备不保留。 */
export class LocalFollowsRepository implements FollowsRepository {
  constructor(private readonly storage: StorageAdapter) {}

  async listFollowingBloggerIds(): Promise<string[]> {
    return [...this.read().bloggerIds];
  }

  async setFollowing(bloggerId: string, following: boolean): Promise<void> {
    const current = this.read().bloggerIds;
    const bloggerIds = following
      ? [bloggerId, ...current.filter((id) => id !== bloggerId)]
      : current.filter((id) => id !== bloggerId);
    this.storage.set<FollowRecord>(FOLLOWS_STORAGE_KEY, { version: 1, bloggerIds });
    followEvents.emit({ bloggerId, following });
  }

  private read(): FollowRecord {
    const value = this.storage.get<unknown>(FOLLOWS_STORAGE_KEY);
    if (value === undefined) return { version: 1, bloggerIds: [] };
    if (!isFollowRecord(value)) {
      this.storage.remove(FOLLOWS_STORAGE_KEY);
      return { version: 1, bloggerIds: [] };
    }
    return { version: 1, bloggerIds: [...value.bloggerIds] };
  }
}

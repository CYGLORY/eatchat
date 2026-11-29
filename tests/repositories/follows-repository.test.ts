import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLLOWS_STORAGE_KEY } from '../../miniprogram/config/constants';
import { LocalFollowsRepository } from '../../miniprogram/services/repositories/local/local-follows-repository';
import { followEvents } from '../../miniprogram/services/app-events';
import type { StorageAdapter } from '../../miniprogram/services/storage-service';

function memoryStorage(initial?: unknown): StorageAdapter & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  if (initial !== undefined) values.set(FOLLOWS_STORAGE_KEY, initial);
  return {
    values,
    get<T>(key: string) { return values.get(key) as T | undefined; },
    set<T>(key: string, value: T) { values.set(key, value); },
    remove(key: string) { values.delete(key); }
  };
}

describe('local follows repository', () => {
  beforeEach(() => {
    followEvents.emit({ bloggerId: '', following: false });
  });

  it('starts empty and reports followed IDs in reverse follow order', async () => {
    const repository = new LocalFollowsRepository(memoryStorage());
    expect(await repository.listFollowingBloggerIds()).toEqual([]);

    await repository.setFollowing('blogger-1', true);
    await repository.setFollowing('blogger-2', true);
    expect(await repository.listFollowingBloggerIds()).toEqual(['blogger-2', 'blogger-1']);
  });

  it('is idempotent: following twice keeps a single entry', async () => {
    const repository = new LocalFollowsRepository(memoryStorage());
    await repository.setFollowing('blogger-1', true);
    await repository.setFollowing('blogger-1', true);
    expect(await repository.listFollowingBloggerIds()).toEqual(['blogger-1']);
  });

  it('unfollows without touching other entries', async () => {
    const repository = new LocalFollowsRepository(memoryStorage());
    await repository.setFollowing('blogger-1', true);
    await repository.setFollowing('blogger-2', true);
    await repository.setFollowing('blogger-1', false);
    expect(await repository.listFollowingBloggerIds()).toEqual(['blogger-2']);
  });

  it('emits a follow change event so other pages can react', async () => {
    const repository = new LocalFollowsRepository(memoryStorage());
    const events: Array<{ bloggerId: string; following: boolean }> = [];
    const unsubscribe = followEvents.on((event) => events.push(event));

    await repository.setFollowing('blogger-1', true);
    await repository.setFollowing('blogger-1', false);
    unsubscribe();

    expect(events).toEqual([
      { bloggerId: 'blogger-1', following: true },
      { bloggerId: 'blogger-1', following: false }
    ]);
  });

  it('discards a corrupted record instead of throwing', async () => {
    const storage = memoryStorage({ version: 99, bloggerIds: ['blogger-1'] });
    const repository = new LocalFollowsRepository(storage);

    expect(await repository.listFollowingBloggerIds()).toEqual([]);
    expect(storage.values.has(FOLLOWS_STORAGE_KEY)).toBe(false);
  });

  it('ignores records that contain non-string blogger IDs', async () => {
    const repository = new LocalFollowsRepository(memoryStorage({ version: 1, bloggerIds: ['ok', 42] }));
    expect(await repository.listFollowingBloggerIds()).toEqual([]);
  });
});

describe('cloud follows repository contract', () => {
  it('calls the follows cloud function and emits the same event', async () => {
    const { CloudFollowsRepository } = await import('../../miniprogram/services/repositories/cloud/cloud-follows-repository');
    const calls: Array<{ name: string; payload: Record<string, unknown> }> = [];
    const caller = {
      async call(name: string, payload: Record<string, unknown>) {
        calls.push({ name, payload });
        return ['blogger-1'];
      }
    };
    const repository = new CloudFollowsRepository(caller as never);
    const seen = vi.fn();
    const unsubscribe = followEvents.on(seen);

    expect(await repository.listFollowingBloggerIds()).toEqual(['blogger-1']);
    await repository.setFollowing('blogger-1', true);
    unsubscribe();

    expect(calls).toEqual([
      { name: 'follows', payload: { action: 'list' } },
      { name: 'follows', payload: { action: 'set', bloggerId: 'blogger-1', following: true } }
    ]);
    expect(seen).toHaveBeenCalledWith({ bloggerId: 'blogger-1', following: true });
  });
});

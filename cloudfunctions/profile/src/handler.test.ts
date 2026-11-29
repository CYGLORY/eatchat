import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOpenId } from '../../shared/identity';
import {
  handleProfile,
  monthlyEditCount,
  nextMonthStart,
  trimEditTimestamps,
  type ProfileDataSource,
  type StoredProfile
} from './handler';

function profileAt(timestamp: number): StoredProfile {
  return {
    nickname: `profile-${timestamp}`,
    avatarPath: '',
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

interface RecordingProfileSource extends ProfileDataSource {
  initializations: Array<{ ownerId: string; profile: StoredProfile }>;
  updates: Array<{ ownerId: string; profile: StoredProfile }>;
}

function profileSource(options: {
  hashed?: StoredProfile | null;
  legacy?: StoredProfile | null;
  favoriteStoreIds?: string[];
} = {}): RecordingProfileSource {
  const hashed = new Map<string, StoredProfile>();
  const legacy = new Map<string, StoredProfile>();
  if (options.hashed) hashed.set(hashOpenId('raw-openid'), options.hashed);
  if (options.legacy) legacy.set('raw-openid', options.legacy);
  const initializations: Array<{ ownerId: string; profile: StoredProfile }> = [];
  const updates: Array<{ ownerId: string; profile: StoredProfile }> = [];
  return {
    initializations,
    updates,
    async getByOwnerId(ownerId) {
      return hashed.get(ownerId) ?? null;
    },
    async getLegacyByOpenId(openId) {
      return legacy.get(openId) ?? null;
    },
    async initialize(ownerId, profile) {
      initializations.push({ ownerId, profile });
      hashed.set(ownerId, profile);
      return profile;
    },
    async initializeWithDisplayId(ownerId, _openId, profile) {
      initializations.push({ ownerId, profile });
      const stored: StoredProfile = { ...profile, displayId: 'CS01' };
      hashed.set(ownerId, stored);
      return stored;
    },
    async backfillDisplayId(ownerId) {
      const current = hashed.get(ownerId);
      if (!current) return null;
      if (current.displayId) return current;
      const stored: StoredProfile = { ...current, displayId: 'CS99' };
      hashed.set(ownerId, stored);
      return stored;
    },
    async update(ownerId, profile) {
      updates.push({ ownerId, profile });
      hashed.set(ownerId, profile);
    },
    async updateWithQuota(ownerId, _openId, changes, limit, now) {
      const current = hashed.get(ownerId);
      if (!current) return null;
      if (monthlyEditCount(current, now) >= limit) {
        return { status: 'quota_exceeded' as const, resetAt: nextMonthStart(now) };
      }
      const updated: StoredProfile = {
        ...current,
        ...changes,
        updatedAt: now,
        editTimestamps: trimEditTimestamps([...(current.editTimestamps ?? []), now])
      };
      updates.push({ ownerId, profile: updated });
      hashed.set(ownerId, updated);
      return { status: 'updated' as const, profile: updated };
    },
    async listFavoriteStoreIds() {
      return [...(options.favoriteStoreIds ?? [])];
    }
  };
}

const cloudHarness = vi.hoisted(() => {
  type QueryResult = { data: unknown[] };
  const state = {
    getResults: [] as Array<QueryResult | Error>,
    setResults: [] as Array<unknown | Error>,
    collections: [] as string[],
    whereCalls: [] as Array<Record<string, unknown>>,
    setCalls: [] as Array<{ id: string; value: unknown }>,
    /** 事务内已存在的文档 ID（用于模拟"已初始化/已补号"的用户） */
    existingDocuments: new Set<string>()
  };
  function query() {
    return {
      limit() { return this; },
      async get() {
        const result = state.getResults.shift() ?? { data: [] };
        if (result instanceof Error) throw result;
        return result;
      }
    };
  }
  const database = {
    collection(name: string) {
      state.collections.push(name);
      return {
        where(condition: Record<string, unknown>) {
          state.whereCalls.push(condition);
          return query();
        },
        doc(id: string) {
          return {
            async set(value: unknown) {
              state.setCalls.push({ id, value });
              const result = state.setResults.shift() ?? {
                _id: id,
                errMsg: 'document.set:ok',
                stats: { updated: 0, created: 1 }
              };
              if (result instanceof Error) throw result;
              return result;
            }
          };
        }
      };
    },
    /**
     * 初始化走 runTransaction（分配 CS 序号与写资料在同一事务内）。
     * 这里用同一套 setCalls 记录事务内的写入，保持既有断言可读。
     */
    async runTransaction<T>(run: (transaction: unknown) => Promise<T>, retry = 2): Promise<T> {
      const transaction = {
        collection(name: string) {
          state.collections.push(name);
          return {
            doc(id: string) {
              return {
                async get() {
                  // 事务内读取：只有被显式标记存在的文档才返回数据，否则为"文档不存在"
                  if (!state.existingDocuments.has(id)) {
                    return { errMsg: 'document.get:fail', errCode: -502004 };
                  }
                  const result = state.getResults.shift() ?? { data: [{ _id: id }] };
                  if (result instanceof Error) throw result;
                  const data = Array.isArray((result as QueryResult).data)
                    ? (result as QueryResult).data[0]
                    : undefined;
                  return { errMsg: 'document.get:ok', data };
                },
                async set(value: unknown) {
                  state.setCalls.push({ id, value });
                  // 事务内写入同样消费 setResults，便于测试失败分支
                  const next = state.setResults.shift();
                  if (next instanceof Error) throw next;
                  const result = next ?? {
                    _id: id,
                    errMsg: 'document.set:ok',
                    stats: { updated: 0, created: 1 }
                  };
                  return result;
                }
              };
            }
          };
        }
      };
      let lastError: unknown;
      for (let attempt = 0; attempt <= retry; attempt += 1) {
        const callsBefore = state.setCalls.length;
        try {
          return await run(transaction);
        } catch (error) {
          lastError = error;
          state.setCalls.length = callsBefore;
        }
      }
      throw lastError;
    }
  };
  return {
    state,
    cloud: {
      DYNAMIC_CURRENT_ENV: 'current',
      init() { return undefined; },
      database() { return database; },
      getWXContext() { return { OPENID: 'raw-openid' }; }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const { main } = await import('./index');

beforeEach(() => {
  process.env.APP_ENV_KIND = 'test';
  cloudHarness.state.getResults = [];
  cloudHarness.state.setResults = [];
  cloudHarness.state.collections = [];
  cloudHarness.state.whereCalls = [];
  cloudHarness.state.setCalls = [];
  cloudHarness.state.existingDocuments = new Set<string>();
});

describe('profile handler', () => {
  it('requires server identity', async () => {
    expect((await handleProfile({ action: 'get' }, { requestId: 'r' }, profileSource())).error?.code).toBe('UNAUTHENTICATED');
  });

  it.each(['ownerId', 'openId'])('rejects client supplied ownership field %s', async (field) => {
    const result = await handleProfile(
      { action: 'get', [field]: 'forged' },
      { openId: 'raw-openid', requestId: 'r' },
      profileSource()
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('rejects ownership injection before identity and never calls the data source', async () => {
    const source = profileSource();
    const dataSourceCalls = [
      vi.spyOn(source, 'getByOwnerId'),
      vi.spyOn(source, 'getLegacyByOpenId'),
      vi.spyOn(source, 'initialize')
    ];
    const result = await handleProfile(
      { action: 'get', openId: 'forged' },
      { requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    for (const call of dataSourceCalls) expect(call).not.toHaveBeenCalled();
  });

  it('reads hashed profile before legacy profile', async () => {
    const source = profileSource({ hashed: profileAt(200), legacy: profileAt(100) });
    expect((await handleProfile(
      { action: 'get' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    )).data).toMatchObject({ nickname: 'profile-200' });
  });

  it('falls back to the legacy profile without rewriting it', async () => {
    const source = profileSource({ legacy: profileAt(100) });
    expect((await handleProfile(
      { action: 'get' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    )).data).toMatchObject({ nickname: 'profile-100' });
    expect(source.initializations).toEqual([]);
  });

  it('returns profile and favorite store ids in one aggregated call', async () => {
    const source = profileSource({ hashed: profileAt(200), favoriteStoreIds: ['store-a', 'store-b'] });
    const result = await handleProfile(
      { action: 'getWithFavorites' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.data).toEqual({
      profile: {
        id: 'CS99',
        nickname: 'profile-200',
        avatarPath: '',
        authenticated: true,
        displayId: 'CS99',
        editCountThisMonth: 0,
        monthlyEditLimit: 3
      },
      favoriteStoreIds: ['store-a', 'store-b']
    });
    expect(source.initializations).toEqual([]);
  });

  it('returns null profile with favorites for a new user without initializing', async () => {
    const source = profileSource({ favoriteStoreIds: ['store-a'] });
    const result = await handleProfile(
      { action: 'getWithFavorites' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.data).toEqual({ profile: null, favoriteStoreIds: ['store-a'] });
    expect(source.initializations).toEqual([]);
  });

  it('initializes minimal data with only the hashed owner identity', async () => {
    const source = profileSource();
    const first = await handleProfile(
      { action: 'initialize' },
      { openId: 'raw-openid', requestId: '1' },
      source,
      () => 100
    );
    const second = await handleProfile(
      { action: 'initialize' },
      { openId: 'raw-openid', requestId: '2' },
      source,
      () => 200
    );
    expect(first.data).toEqual(second.data);
    expect(source.initializations).toEqual([{
      ownerId: hashOpenId('raw-openid'),
      profile: { nickname: '微信用户', avatarPath: '', createdAt: 100, updatedAt: 100 }
    }]);
    expect(JSON.stringify(source.initializations)).not.toContain('raw-openid');
  });

  it('returns unavailable on database failure without initializing a new user', async () => {
    const source = profileSource();
    source.getByOwnerId = async () => { throw new Error('database failed'); };
    const result = await handleProfile(
      { action: 'initialize' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('UNAVAILABLE');
    expect(source.initializations).toEqual([]);
  });

  it('uses hashed user document ids and never writes raw openId', async () => {
    await main({ action: 'initialize' });
    const ownerId = hashOpenId('raw-openid');
    // 事务内会写两份：序号计数器 + 用户资料
    const userWrites = cloudHarness.state.setCalls.filter((call) => call.id === ownerId);
    expect(userWrites).toEqual([{
      id: ownerId,
      value: {
        data: {
          ownerId,
          nickname: '微信用户',
          avatarPath: '',
          createdAt: expect.any(Number),
          updatedAt: expect.any(Number),
          displayId: 'CS01'
        }
      }
    }]);
    // 写入的文档 ID 是哈希；原始 openId 不作为文档主键出现
    expect(cloudHarness.state.setCalls.some((call) => call.id === 'raw-openid')).toBe(false);
  });

  it('maps database failures to unavailable instead of a new profile', async () => {
    cloudHarness.state.getResults = [new Error('database failed')];
    expect((await main({ action: 'initialize' })).error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('treats explicit empty profile queries as no profile', async () => {
    cloudHarness.state.getResults = [{ data: [] }, { data: [] }];
    expect((await main({ action: 'get' })).data).toBeNull();
  });

  it('rejects multiple hashed profiles without initializing a new profile', async () => {
    const ownerId = hashOpenId('raw-openid');
    cloudHarness.state.getResults = [{
      data: [
        { ownerId, ...profileAt(100) },
        { ownerId, ...profileAt(200) }
      ]
    }];
    expect((await main({ action: 'initialize' })).error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('rejects multiple legacy profiles without initializing a new profile', async () => {
    cloudHarness.state.getResults = [
      { data: [] },
      {
        data: [
          { openId: 'raw-openid', ...profileAt(100) },
          { openId: 'raw-openid', ...profileAt(200) }
        ]
      }
    ];
    expect((await main({ action: 'initialize' })).error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('queries hashed profile first and only then falls back to exact legacy identity', async () => {
    const ownerId = hashOpenId('raw-openid');
    cloudHarness.state.getResults = [{ data: [{ ownerId, ...profileAt(200) }] }];
    expect((await main({ action: 'get' })).data).toMatchObject({ nickname: 'profile-200' });
    expect(cloudHarness.state.whereCalls).toEqual([{ _id: ownerId, ownerId }]);

    cloudHarness.state.whereCalls = [];
    cloudHarness.state.getResults = [
      { data: [] },
      { data: [{ openId: 'raw-openid', ...profileAt(100) }] }
    ];
    expect((await main({ action: 'get' })).data).toMatchObject({ nickname: 'profile-100' });
    expect(cloudHarness.state.whereCalls).toEqual([
      { _id: ownerId, ownerId },
      { _id: 'raw-openid', openId: 'raw-openid' }
    ]);
  });

  it('maps a malformed resolved profile write to unavailable', async () => {
    // 计数器写入成功、用户资料写入返回畸形结果 → 始终失败，重试耗尽后 UNAVAILABLE
    cloudHarness.state.setResults = [
      { _id: 'user_display_id_seq', errMsg: 'document.set:ok', stats: { updated: 0, created: 1 } },
      {},
      { _id: 'user_display_id_seq', errMsg: 'document.set:ok', stats: { updated: 0, created: 1 } },
      {},
      { _id: 'user_display_id_seq', errMsg: 'document.set:ok', stats: { updated: 0, created: 1 } },
      {}
    ];
    expect((await main({ action: 'initialize' })).error?.code).toBe('UNAVAILABLE');
  });

  it('rejects ownership injection before making SDK calls', async () => {
    expect((await main({ action: 'get', ownerId: 'forged' })).error?.code).toBe('INVALID_ARGUMENT');
    expect(cloudHarness.state.whereCalls).toEqual([]);
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('updates nickname and avatar for an existing hashed profile', async () => {
    const source = profileSource({ hashed: profileAt(100) });
    const result = await handleProfile(
      { action: 'update', nickname: '新昵称', avatarPath: 'cloud://new-avatar.jpg' },
      { openId: 'raw-openid', requestId: 'r' },
      source,
      () => 200
    );
    expect(result.data).toMatchObject({ nickname: '新昵称', avatarPath: 'cloud://new-avatar.jpg', authenticated: true });
    expect(source.updates).toHaveLength(1);
    expect(source.updates[0].ownerId).toBe(hashOpenId('raw-openid'));
    expect(source.updates[0].profile).toMatchObject({
      nickname: '新昵称',
      avatarPath: 'cloud://new-avatar.jpg',
      createdAt: 100,
      updatedAt: 200
    });
    // 每次修改都会记一次配额时间戳
    expect(source.updates[0].profile.editTimestamps).toEqual([200]);
    expect(result.data).toMatchObject({ editCountThisMonth: 1, monthlyEditLimit: 3 });
  });

  it('updates nickname without changing avatar', async () => {
    const source = profileSource({ hashed: { nickname: 'old', avatarPath: 'old-avatar', createdAt: 1, updatedAt: 1 } });
    const result = await handleProfile(
      { action: 'update', nickname: 'new' },
      { openId: 'raw-openid', requestId: 'r' },
      source,
      () => 50
    );
    expect(result.data).toMatchObject({ nickname: 'new', avatarPath: 'old-avatar' });
    expect(source.updates[0].profile).toMatchObject({ nickname: 'new', avatarPath: 'old-avatar', updatedAt: 50 });
  });

  it('updates avatar without changing nickname', async () => {
    const source = profileSource({ hashed: { nickname: 'keep', avatarPath: 'old', createdAt: 1, updatedAt: 1 } });
    const result = await handleProfile(
      { action: 'update', avatarPath: 'new-avatar' },
      { openId: 'raw-openid', requestId: 'r' },
      source,
      () => 99
    );
    expect(result.data).toMatchObject({ nickname: 'keep', avatarPath: 'new-avatar' });
  });

  it('rejects update with empty nickname and avatar', async () => {
    const source = profileSource({ hashed: profileAt(100) });
    const result = await handleProfile(
      { action: 'update', nickname: '', avatarPath: '' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    expect(source.updates).toEqual([]);
  });

  it('rejects update when user has no profile', async () => {
    const source = profileSource();
    const result = await handleProfile(
      { action: 'update', nickname: 'someone' },
      { openId: 'raw-openid', requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('NOT_FOUND');
  });

  it('rejects ownership injection on update before data source calls', async () => {
    const source = profileSource({ hashed: profileAt(100) });
    const dataSourceCalls = [vi.spyOn(source, 'getByOwnerId'), vi.spyOn(source, 'update')];
    const result = await handleProfile(
      { action: 'update', nickname: 'x', ownerId: 'forged' },
      { requestId: 'r' },
      source
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    for (const call of dataSourceCalls) expect(call).not.toHaveBeenCalled();
  });
});

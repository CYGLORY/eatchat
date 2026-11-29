import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOpenId } from '../../shared/identity';
import { formatDisplayId, isValidDisplayId } from './handler';

/**
 * 覆盖 CS 序号分配的两条硬要求：
 * 1) 老用户补号与计数器前进后不重号；
 * 2) 并发初始化不重号（冲突时事务重试，而不是各自写入同一个号）。
 */

const cloudHarness = vi.hoisted(() => {
  interface DocStore {
    /** 每个文档的当前数据（不存在则不在此表） */
    docs: Map<string, Record<string, unknown>>;
    /** 每次 doc.set 的调用记录 */
    setCalls: Array<{ collection: string; id: string; data: Record<string, unknown> }>;
    /** 计数器写入历史，用于断言序号单调 */
    seqWrites: number[];
    /** 人为制造一次冲突：第 N 次计数器写入抛错（模拟事务冲突） */
    conflictOnCounterWrite: number;
    /** 每次计数器写入都冲突（用于验证重试耗尽后的失败分支） */
    alwaysConflictCounterWrite: boolean;
    counterWriteAttempts: number;
    runTransactionCalls: number;
    /** 模拟"文档不存在时 doc().get() 直接抛异常"这一未经验证的 CloudBase 行为 */
    missingDocumentThrows: boolean;
  }

  const state: DocStore = {
    docs: new Map(),
    setCalls: [],
    seqWrites: [],
    conflictOnCounterWrite: 0,
    alwaysConflictCounterWrite: false,
    counterWriteAttempts: 0,
    runTransactionCalls: 0,
    missingDocumentThrows: false
  };

  function docKey(collection: string, id: string): string {
    return `${collection}/${id}`;
  }

  function makeTransaction(attemptIndex: number) {
    return {
      collection(name: string) {
        return {
          doc(id: string) {
            return {
              async get() {
                const key = docKey(name, id);
                if (state.missingDocumentThrows && !state.docs.has(key)) {
                  // 模拟 CloudBase 在“文档不存在”时直接抛异常（而非返回 errCode 对象）
                  throw new Error('document.get:fail -502004');
                }
                if (!state.docs.has(key)) {
                  return { errMsg: 'document.get:fail', errCode: -502004 };
                }
                return { errMsg: 'document.get:ok', data: { ...state.docs.get(key) } };
              },
              async set(value: { data: Record<string, unknown> }) {
                const key = docKey(name, id);
                if (id === 'user_display_id_seq') {
                  state.counterWriteAttempts += 1;
                  const firstAttempt = attemptIndex === 0;
                  if (state.alwaysConflictCounterWrite
                    || (firstAttempt && state.conflictOnCounterWrite === 1)) {
                    // 模拟事务提交冲突：本次事务不生效
                    throw new Error('transaction conflict');
                  }
                  state.seqWrites.push(Number(value.data.seq));
                }
                state.setCalls.push({ collection: name, id, data: value.data });
                state.docs.set(key, { _id: id, ...value.data });
                return { _id: id, errMsg: 'document.set:ok', stats: { created: 0, updated: 1 } };
              }
            };
          }
        };
      }
    };
  }

  const database = {
    collection(name: string) {
      return {
        where(condition: Record<string, unknown>) {
          return {
            limit() { return this; },
            async get() {
              // 让普通查询也能看到已 seed 的文档（get / getWithFavorites 走这里）
              const id = typeof condition._id === 'string' ? condition._id : undefined;
              const doc = id === undefined ? undefined : state.docs.get(docKey(name, id));
              return { errMsg: 'collection.get:ok', data: doc === undefined ? [] : [{ ...doc }] };
            }
          };
        },
        doc(id: string) {
          return {
            async set(value: { data: Record<string, unknown> }) {
              state.setCalls.push({ collection: name, id, data: value.data });
              state.docs.set(docKey(name, id), { _id: id, ...value.data });
              return { _id: id, errMsg: 'document.set:ok', stats: { created: 1, updated: 0 } };
            }
          };
        }
      };
    },
    async runTransaction<T>(run: (transaction: unknown) => Promise<T>, retry = 2): Promise<T> {
      state.runTransactionCalls += 1;
      let lastError: unknown;
      for (let attempt = 0; attempt <= retry; attempt += 1) {
        // 快照：冲突时回滚，模拟真实事务语义（失败的尝试不留下任何写入）
        const docsBefore = new Map(state.docs);
        const callsBefore = state.setCalls.length;
        const seqBefore = state.seqWrites.length;
        const attemptIndex = attempt;
        try {
          return await run(makeTransaction(attemptIndex));
        } catch (error) {
          lastError = error;
          state.docs = docsBefore;
          state.setCalls.length = callsBefore;
          state.seqWrites.length = seqBefore;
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

const usersCollection = 'test_users';
const systemMetaCollection = 'test_system_meta';
const seqKey = `${systemMetaCollection}/user_display_id_seq`;

function seedProfile(ownerId: string, extra: Record<string, unknown> = {}): void {
  cloudHarness.state.docs.set(`${usersCollection}/${ownerId}`, {
    _id: ownerId,
    ownerId,
    nickname: '微信用户',
    avatarPath: '',
    createdAt: 1,
    updatedAt: 1,
    ...extra
  });
}

beforeEach(() => {
  // 每个用例都重置 SDK 状态与身份
  cloudHarness.state.docs = new Map();
  cloudHarness.state.setCalls = [];
  cloudHarness.state.seqWrites = [];
  cloudHarness.state.conflictOnCounterWrite = 0;
  cloudHarness.state.alwaysConflictCounterWrite = false;
  cloudHarness.state.counterWriteAttempts = 0;
  cloudHarness.state.runTransactionCalls = 0;
  cloudHarness.state.missingDocumentThrows = false;
  process.env.APP_ENV_KIND = 'test';
});

describe('display id format', () => {
  it('starts at CS01 and pads to at least two digits', () => {
    expect(formatDisplayId(1)).toBe('CS01');
    expect(formatDisplayId(9)).toBe('CS09');
    expect(formatDisplayId(10)).toBe('CS10');
    expect(formatDisplayId(99)).toBe('CS99');
  });

  it('carries over past 99 instead of breaking the format', () => {
    expect(formatDisplayId(100)).toBe('CS100');
    expect(formatDisplayId(1234)).toBe('CS1234');
  });

  it('only accepts CS followed by at least two digits', () => {
    expect(isValidDisplayId('CS01')).toBe(true);
    expect(isValidDisplayId('CS100')).toBe(true);
    expect(isValidDisplayId('CS1')).toBe(false);
    expect(isValidDisplayId('cs01')).toBe(false);
    expect(isValidDisplayId('CS')).toBe(false);
    expect(isValidDisplayId('CS01x')).toBe(false);
    expect(isValidDisplayId(1)).toBe(false);
    expect(isValidDisplayId(undefined)).toBe(false);
  });
});

describe('display id allocation', () => {
  it('assigns CS01 to the first user when the counter is absent', async () => {
    const result = await main({ action: 'initialize' });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ displayId: 'CS01', id: 'CS01', authenticated: true });
    expect(cloudHarness.state.seqWrites).toEqual([1]);
    const written = cloudHarness.state.docs.get(`${usersCollection}/${hashOpenId('raw-openid')}`);
    expect(written).toMatchObject({ displayId: 'CS01' });
  });

  it('continues from the stored counter so a backfill cannot be duplicated', async () => {
    // 模拟老用户补号已经把计数器推到 18
    cloudHarness.state.docs.set(seqKey, { _id: 'user_display_id_seq', seq: 18 });

    const result = await main({ action: 'initialize' });

    expect(result.data).toMatchObject({ displayId: 'CS19' });
    expect(cloudHarness.state.seqWrites).toEqual([19]);
  });

  it('does not allocate again when the profile already exists', async () => {
    seedProfile(hashOpenId('raw-openid'), { displayId: 'CS07' });

    const result = await main({ action: 'initialize' });

    expect(result.data).toMatchObject({ displayId: 'CS07', id: 'CS07' });
    // 既没有推进计数器，也没有覆盖写资料
    expect(cloudHarness.state.seqWrites).toEqual([]);
    expect(cloudHarness.state.setCalls).toEqual([]);
  });

  it('keeps a legacy openId profile and its id untouched', async () => {
    cloudHarness.state.docs.set(`${usersCollection}/raw-openid`, {
      _id: 'raw-openid',
      openId: 'raw-openid',
      nickname: 'legacy',
      avatarPath: '',
      createdAt: 1,
      updatedAt: 1,
      displayId: 'CS03'
    });

    const result = await main({ action: 'initialize' });

    expect(result.data).toMatchObject({ displayId: 'CS03' });
    expect(cloudHarness.state.seqWrites).toEqual([]);
  });

  it('backfills an id on read for a legacy user without one', async () => {
    seedProfile(hashOpenId('raw-openid'));

    const result = await main({ action: 'get' });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ displayId: 'CS01', id: 'CS01', authenticated: true });
    expect(cloudHarness.state.seqWrites).toEqual([1]);
  });

  it('does not spend a sequence number when the user already has an id', async () => {
    seedProfile(hashOpenId('raw-openid'), { displayId: 'CS05' });

    const result = await main({ action: 'get' });

    expect(result.data).toMatchObject({ displayId: 'CS05' });
    expect(cloudHarness.state.seqWrites).toEqual([]);
  });

  it('backfills a legacy openId document in place without duplicating it', async () => {
    cloudHarness.state.docs.set(`${usersCollection}/raw-openid`, {
      _id: 'raw-openid',
      openId: 'raw-openid',
      nickname: 'legacy',
      avatarPath: '',
      createdAt: 1,
      updatedAt: 1
    });

    const result = await main({ action: 'get' });

    expect(result.data).toMatchObject({ displayId: 'CS01' });
    // 只写入既有 legacy 文档，不新建哈希文档
    expect(cloudHarness.state.docs.has(`${usersCollection}/${hashOpenId('raw-openid')}`)).toBe(false);
    expect(cloudHarness.state.setCalls.some((call) => call.id === 'raw-openid')).toBe(true);
  });

  it('still returns the profile when backfill fails', async () => {
    seedProfile(hashOpenId('raw-openid'));
    cloudHarness.state.alwaysConflictCounterWrite = true;

    const result = await main({ action: 'get' });

    // 读取成功，只是没有编号
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ displayId: '', id: 'cloud-user' });
  });

  it('still returns the profile when a missing document read throws instead of returning errCode', async () => {
    // 未经验证的 CloudBase 行为：文档不存在时 doc().get() 可能直接抛异常。
    // 补号路径必须容错，绝不能把资料读取变成失败。
    seedProfile(hashOpenId('raw-openid'));
    cloudHarness.state.missingDocumentThrows = true;

    const result = await main({ action: 'get' });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ nickname: '微信用户', authenticated: true });
  });

  it('retries on a counter write conflict and still ends with a unique id', async () => {
    // 第一次计数器写入制造冲突，事务应回滚并重试，最终只提交一次序号
    cloudHarness.state.conflictOnCounterWrite = 1;

    const result = await main({ action: 'initialize' });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ displayId: 'CS01' });
    // 一次 runTransaction 调用内部重试了两次（失败尝试已回滚，不残留写入）
    expect(cloudHarness.state.runTransactionCalls).toBe(1);
    expect(cloudHarness.state.counterWriteAttempts).toBe(2);
    expect(cloudHarness.state.seqWrites).toEqual([1]);
  });

  it('never emits a duplicate id for two sequential first-time users', async () => {
    const first = await main({ action: 'initialize' });
    // 第二个用户：换一个 openId 需要不同的哈希，这里直接改上下文
    cloudHarness.cloud.getWXContext = () => ({ OPENID: 'raw-openid-2' });
    const second = await main({ action: 'initialize' });
    cloudHarness.cloud.getWXContext = () => ({ OPENID: 'raw-openid' });

    expect(first.data).toMatchObject({ displayId: 'CS01' });
    expect(second.data).toMatchObject({ displayId: 'CS02' });
    expect(cloudHarness.state.seqWrites).toEqual([1, 2]);
  });

  it('fails with UNAVAILABLE when conflicts exhaust the transaction retries', async () => {
    // 每次计数器写入都冲突 → 超过重试上限 → 整体失败且不落库
    cloudHarness.state.conflictOnCounterWrite = 1;
    cloudHarness.state.alwaysConflictCounterWrite = true;

    const result = await main({ action: 'initialize' });

    expect(result.error?.code).toBe('UNAVAILABLE');
    expect(cloudHarness.state.docs.has(`${usersCollection}/${hashOpenId('raw-openid')}`)).toBe(false);
  });
});

/**
 * 2026-10-12 用户反馈：「修改次数限制在第一次修改后，次数永久停留在两次，
 * 后续修改不会减少」。
 *
 * 根因：数据源的 `parseProfile()` 读记录时**丢掉了 `editTimestamps`**，
 * 于是「读旧值 → 追加 → 写回」每次都被重置为只有当前这一次，
 * `monthlyEditCount()` 永远返回 1 → 剩余恒为 2。
 *
 * 这组用例走**真实数据源**（内存文档表），专门覆盖这条往返链路——
 * 之前的配额测试都停在 mock 层，测不到 parseProfile 丢字段。
 */
describe('profile update quota round-trip through the real data source', () => {
  const ownerId = hashOpenId('raw-openid');

  function editCountOf(profile: Record<string, unknown> | undefined): number {
    const timestamps = profile?.editTimestamps;
    return Array.isArray(timestamps) ? timestamps.length : 0;
  }

  it('accumulates edit timestamps across consecutive edits', async () => {
    seedProfile(ownerId, { displayId: 'CS01' });

    const first = await main({ action: 'update', nickname: '第一次' });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ nickname: '第一次', editCountThisMonth: 1 });
    expect(editCountOf(cloudHarness.state.docs.get(`${usersCollection}/${ownerId}`))).toBe(1);

    const second = await main({ action: 'update', nickname: '第二次' });
    expect(second.error).toBeNull();
    // 关键断言：第二次必须是 2，而不是被重置回 1
    expect(second.data).toMatchObject({ nickname: '第二次', editCountThisMonth: 2 });
    expect(editCountOf(cloudHarness.state.docs.get(`${usersCollection}/${ownerId}`))).toBe(2);

    const third = await main({ action: 'update', nickname: '第三次' });
    expect(third.data).toMatchObject({ editCountThisMonth: 3 });

    // 第 4 次必须被拒绝（每月 3 次），且不写入
    const fourth = await main({ action: 'update', nickname: '第四次' });
    expect(fourth.error?.code).toBe('QUOTA_EXCEEDED');
    expect(editCountOf(cloudHarness.state.docs.get(`${usersCollection}/${ownerId}`))).toBe(3);
  });

  it('reports the accumulated count when reading the profile back', async () => {
    seedProfile(ownerId, { displayId: 'CS01', editTimestamps: [Date.now()] });

    const result = await main({ action: 'getWithFavorites' });

    expect(result.data).toMatchObject({
      profile: { editCountThisMonth: 1, monthlyEditLimit: 3 }
    });
  });

  it('ignores non-numeric garbage in the stored timestamp list', async () => {
    seedProfile(ownerId, { displayId: 'CS01', editTimestamps: ['x', null, Date.now(), { nope: 1 }] });

    const result = await main({ action: 'get' });

    // 只统计合法数字，脏数据不能让配额算多或算少
    expect(result.data).toMatchObject({ editCountThisMonth: 1 });
  });
});

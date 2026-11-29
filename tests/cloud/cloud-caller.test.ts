import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudCaller } from '../../miniprogram/services/cloud/cloud-caller';

const envelope = (value: unknown) => ({ ok: true, data: value, error: null, requestId: 'req-1' });

describe('CloudCaller', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns validated data', async () => {
    const caller = new CloudCaller(async () => envelope({ id: 'store-1' }));
    await expect(caller.call('catalog', {})).resolves.toEqual({ id: 'store-1' });
  });

  it('maps cloud errors', async () => {
    const caller = new CloudCaller(async () => ({
      ok: false, data: null, error: { code: 'NOT_FOUND', message: 'not found' }, requestId: 'r'
    }));
    await expect(caller.call('catalog', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it.each([
    ['UNAUTHENTICATED', 'PERMISSION'],
    ['FORBIDDEN', 'PERMISSION'],
    ['CONFLICT', 'CONFLICT']
  ] as const)('maps %s to the client %s error', async (cloudCode, repositoryCode) => {
    const caller = new CloudCaller(async () => ({
      ok: false, data: null, error: { code: cloudCode, message: 'admin failure' }, requestId: 'r'
    }));
    await expect(caller.call('catalog', {})).rejects.toMatchObject({
      code: repositoryCode, message: 'admin failure'
    });
  });

  it.each([null, {}, { ok: true, data: null, error: null, requestId: '' }, { ok: false, data: null, error: null, requestId: 'r' }])('rejects invalid envelopes', async (result) => {
    await expect(new CloudCaller(async () => result).call('catalog', {})).rejects.toMatchObject({ code: 'INVALID_DATA' });
  });

  it('maps SDK failures and unknown codes safely', async () => {
    await expect(new CloudCaller(async () => { throw new Error('secret'); }).call('x', {})).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(new CloudCaller(async () => ({
      ok: false, data: null, error: { code: 'INTERNAL', message: 'retry' }, requestId: 'r'
    })).call('x', {})).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('routes trial calls to canonical production functions', async () => {
    const callFunction = vi.fn(({ success }: { success(value: { result: unknown }): void }) => success({ result: envelope({}) }));
    vi.stubGlobal('wx', {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }),
      cloud: { callFunction }
    });

    await new CloudCaller().call('catalog', { action: 'listStores' });

    expect(callFunction).toHaveBeenCalledWith(expect.objectContaining({
      name: 'catalog',
      config: { env: 'cloudbase-d8g56garxf565ee8a' }
    }));
  });

  it('routes release calls only to canonical production functions', async () => {
    const callFunction = vi.fn(({ success }: { success(value: { result: unknown }): void }) => success({ result: envelope({}) }));
    vi.stubGlobal('wx', {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
      cloud: { callFunction }
    });

    await new CloudCaller().call('catalog', { action: 'getCapabilities' });

    expect(callFunction).toHaveBeenCalledWith(expect.objectContaining({
      name: 'catalog',
      config: { env: 'cloudbase-d8g56garxf565ee8a' }
    }));
  });

  it('rejects unknown canonical functions before calling the cloud SDK', async () => {
    const callFunction = vi.fn();
    vi.stubGlobal('wx', {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
      cloud: { callFunction }
    });

    await expect(new CloudCaller().call('test-catalog', {})).rejects.toMatchObject({ code: 'INVALID_DATA' });
    expect(callFunction).not.toHaveBeenCalled();
  });

  it.each(['catalog', 'favorites', 'follows', 'profile', 'feedback'])(
    'allows the canonical production function %s through the name guard',
    async (name) => {
      const callFunction = vi.fn(({ success }: { success(value: { result: unknown }): void }) => success({ result: envelope([]) }));
      vi.stubGlobal('wx', {
        getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
        cloud: { callFunction }
      });

      await new CloudCaller().call(name, {});

      // 回归：follows 曾遗漏在白名单中，导致关注请求在发出前就被拒绝
      expect(callFunction).toHaveBeenCalledWith(expect.objectContaining({ name }));
    }
  );
});

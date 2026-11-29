import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_ENV_ID,
  getCurrentEnvironment,
  resolveCloudEnvironment
} from '../../miniprogram/config/environment';

interface TestAppOptions {
  onLaunch(): void;
}

describe('cloud environment routing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['develop', { mode: 'local', environmentKind: null, cloudEnvId: CLOUD_ENV_ID }],
    ['trial', { mode: 'cloud', environmentKind: 'production', cloudEnvId: CLOUD_ENV_ID }],
    ['release', { mode: 'cloud', environmentKind: 'production', cloudEnvId: CLOUD_ENV_ID }]
  ] as const)('maps %s without crossing cloud environments', (envVersion, expected) => {
    expect(resolveCloudEnvironment(envVersion)).toEqual(expected);
  });

  it('resolves the current WeChat runtime through the same mapping', () => {
    vi.stubGlobal('wx', {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } })
    });

    expect(getCurrentEnvironment()).toEqual({
      mode: 'cloud',
      environmentKind: 'production',
      cloudEnvId: CLOUD_ENV_ID
    });
  });

  it.each([
    ['develop', { env: CLOUD_ENV_ID, traceUser: true }],
    ['trial', { env: CLOUD_ENV_ID, traceUser: true }],
    ['release', { env: CLOUD_ENV_ID, traceUser: true }]
  ] as const)('initializes %s without falling through to another environment', async (envVersion, expected) => {
    const init = vi.fn();
    let appOptions: TestAppOptions | undefined;
    vi.stubGlobal('wx', {
      getAccountInfoSync: () => ({ miniProgram: { envVersion } }),
      cloud: { init }
    });
    vi.stubGlobal('App', (options: TestAppOptions) => {
      appOptions = options;
    });
    vi.resetModules();

    await import('../../miniprogram/app');
    expect(appOptions).toBeDefined();
    appOptions?.onLaunch();

    expect(init).toHaveBeenCalledOnce();
    expect(init).toHaveBeenCalledWith(expected);
  });
});

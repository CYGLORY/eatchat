export type RuntimeMode = 'local' | 'cloud';
export type EnvVersion = 'develop' | 'trial' | 'release';

export const CLOUD_ENV_ID = 'cloudbase-d8g56garxf565ee8a';

export interface RuntimeEnvironment {
  mode: RuntimeMode;
  environmentKind: 'test' | 'production' | null;
  cloudEnvId: string | null;
}

export function resolveCloudEnvironment(envVersion: EnvVersion): RuntimeEnvironment {
  if (envVersion === 'develop') {
    return { mode: 'local', environmentKind: null, cloudEnvId: CLOUD_ENV_ID };
  }
  if (envVersion === 'trial') {
    return { mode: 'cloud', environmentKind: 'production', cloudEnvId: CLOUD_ENV_ID };
  }
  return { mode: 'cloud', environmentKind: 'production', cloudEnvId: CLOUD_ENV_ID };
}

export function getCurrentEnvironment(): RuntimeEnvironment {
  const { envVersion } = wx.getAccountInfoSync().miniProgram;
  return resolveCloudEnvironment(envVersion as EnvVersion);
}

export function getCurrentRuntimeMode(): RuntimeMode {
  return getCurrentEnvironment().mode;
}

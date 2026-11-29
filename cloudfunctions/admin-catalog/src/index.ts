import { randomUUID } from 'node:crypto';
import CloudBase from '@cloudbase/manager-node';
import cloud from 'wx-server-sdk';
import tcb from '@cloudbase/node-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { createAdminDataSource, type AdminDatabase } from './admin-data-source';
import { handleAdminCatalog, type PasswordResetter } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const tcbApp = tcb.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const databaseOptions = { throwOnNotFound: false } as unknown as Parameters<typeof cloud.database>[0];

function resolveWebIdentity(): { uid?: string; customUserId?: string } {
  try {
    const userInfo = tcbApp.auth().getUserInfo();
    return {
      ...(userInfo.uid ? { uid: userInfo.uid } : {}),
      ...(userInfo.customUserId ? { customUserId: userInfo.customUserId } : {})
    };
  } catch {
    // 非 Web 账号调用（小程序 openid 路径）时无平台用户上下文，回退小程序身份解析
    return {};
  }
}

function createPasswordResetter(): PasswordResetter {
  const secretId = process.env.TCB_AUTH_SECRET_ID ?? process.env.TENCENTCLOUD_SECRETID;
  const secretKey = process.env.TCB_AUTH_SECRET_KEY ?? process.env.TENCENTCLOUD_SECRETKEY;
  const sessionToken = process.env.TCB_AUTH_SESSION_TOKEN ?? process.env.TENCENTCLOUD_SESSIONTOKEN;
  if (!secretId || !secretKey) {
    return () => Promise.reject(new CloudFunctionError('UNAVAILABLE', '密码重置服务未配置'));
  }
  const manager = new CloudBase({
    secretId,
    secretKey,
    ...(sessionToken ? { token: sessionToken } : {}),
    envId: cloud.DYNAMIC_CURRENT_ENV as unknown as string
  });
  return async (uid, password) => {
    const result = await manager.user.modifyUser({ uid, password });
    if (result.Data?.Success !== true) {
      throw new CloudFunctionError('UNAVAILABLE', '密码重置服务暂时不可用');
    }
  };
}

export const main = (event: unknown) => {
  const identity = resolveWebIdentity();
  return handleAdminCatalog(
    event,
    {
      openId: cloud.getWXContext().OPENID,
      ...identity,
      requestId: randomUUID()
    },
    createAdminDataSource(
      cloud.database(databaseOptions) as unknown as AdminDatabase,
      createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND))
    ),
    process.env,
    undefined,
    createPasswordResetter()
  );
};

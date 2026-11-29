import { randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { createBootstrapDataSource, type BootstrapDatabase } from './bootstrap-data-source';
import { handleDatabaseBootstrap } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

export const main = (event: unknown) => handleDatabaseBootstrap(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  createBootstrapDataSource(
    cloud.database() as unknown as BootstrapDatabase,
    createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND))
  ),
  process.env
);

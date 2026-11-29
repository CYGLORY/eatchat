import type { StoredBloggerDocument, StoredStoreDocument } from '../../shared/catalog-documents';
import { readEnvironmentKind, requireEnvironment } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import type { CloudFunctionContext, EnvironmentKind } from '../../shared/types';
import { asRecord, requiredAction } from '../../shared/validation';
import { SEED_BLOGGERS, SEED_STORES } from './seed-data';

export interface SeedDataSource {
  getEnvironmentKind(): Promise<EnvironmentKind | null>;
  upsertStores(values: readonly StoredStoreDocument[]): Promise<number>;
  upsertBloggers(values: readonly StoredBloggerDocument[]): Promise<number>;
}

function isSeedAuthorized(context: CloudFunctionContext, environment: Record<string, string | undefined>): boolean {
  const admins = (environment.ADMIN_OPENIDS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const openId = context.openId;
  return environment.ALLOW_SEED === 'true' && typeof openId === 'string' && openId.length > 0 && admins.includes(openId);
}

export function handleSeed(
  event: unknown,
  context: CloudFunctionContext,
  source: SeedDataSource,
  environment: Record<string, string | undefined>
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    if (requiredAction(asRecord(event).action) !== 'run') {
      throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
    }
    if (!isSeedAuthorized(context, environment)) {
      throw new CloudFunctionError('FORBIDDEN', '测试数据初始化未授权');
    }

    const configuredKind = readEnvironmentKind(environment.APP_ENV_KIND);
    if (configuredKind !== 'test') {
      throw new CloudFunctionError('FORBIDDEN', '测试数据初始化未授权');
    }
    const storedKind = await source.getEnvironmentKind();
    if (storedKind === null) {
      throw new CloudFunctionError('FORBIDDEN', '测试数据初始化未授权');
    }
    requireEnvironment(configuredKind, storedKind);

    return {
      storesUpserted: await source.upsertStores(SEED_STORES),
      bloggersUpserted: await source.upsertBloggers(SEED_BLOGGERS)
    };
  });
}

import { parseAdminDocument, type StoredAdminDocument } from '../../shared/admin-documents';
import type { LogicalCollectionName } from '../../shared/collection-namespace';
import { DATABASE_SCHEMA, SCHEMA_VERSION, type EnvironmentKind } from '../../shared/database-schema';
import { readEnvironmentKind, requireEnvironment } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId, requireOpenId } from '../../shared/identity';
import {
  DATABASE_MANIFEST_HASH,
  parseMigratableSystemEnvironmentMeta,
  parseSystemEnvironmentMeta,
  parseSystemMigrationRecord,
  type SystemEnvironmentMeta,
  type SystemMigrationRecord
} from '../../shared/system-documents';
import type { CloudFunctionContext } from '../../shared/types';
import { asRecord, requiredAction } from '../../shared/validation';
import type { BootstrapDataSource, CollectionInspection } from './bootstrap-data-source';

const ACTIONS = [
  'inspect',
  'plan',
  'applyCollections',
  'recordVersion',
  'verify',
  'promoteBootstrapAdmin'
] as const;
type BootstrapAction = typeof ACTIONS[number];
type LegacyBootstrapAction = Exclude<BootstrapAction, 'promoteBootstrapAdmin'>;

interface BootstrapCollectionStatus {
  name: LogicalCollectionName;
  status: Exclude<CollectionInspection, 'unavailable'>;
}

interface BootstrapResult {
  action: LegacyBootstrapAction;
  schemaVersion: number;
  environmentKind: EnvironmentKind;
  collections: BootstrapCollectionStatus[];
  missingCollections: string[];
  writesPerformed: boolean;
  createdCollections?: string[];
  bootstrapAdminCreated?: boolean;
  environmentMeta?: SystemEnvironmentMeta | null;
  migration?: SystemMigrationRecord;
  indexesVerifiedBySdk?: false;
  manualIndexChecklist?: typeof DATABASE_SCHEMA.indexes;
}

interface PromoteBootstrapAdminResult {
  action: 'promoteBootstrapAdmin';
  schemaVersion: 3;
  environmentKind: 'production';
  writesPerformed: boolean;
  promotion: {
    changed: boolean;
    role: 'super_admin';
  };
}

interface Authorization {
  adminId: string;
  bootstrap: boolean;
}

function exactPromotionRequestKeys(record: Record<string, unknown>): void {
  const allowed = new Set(['action', 'tcbContext', 'userInfo']);
  if (Object.keys(record).some((key) => !allowed.has(key))) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '请求包含不允许的字段');
  }
}

function parseAction(event: unknown): { action: BootstrapAction; dryRun: unknown } {
  const record = asRecord(event);
  const action = requiredAction(record.action);
  if (!ACTIONS.includes(action as BootstrapAction)) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的数据库初始化操作');
  }
  if (action === 'promoteBootstrapAdmin') exactPromotionRequestKeys(record);
  return { action: action as BootstrapAction, dryRun: record.dryRun };
}

function bootstrapWhitelist(environment: Record<string, string | undefined>): string[] {
  return (environment.BOOTSTRAP_ADMIN_OPENIDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function isEnabledSuperAdmin(value: StoredAdminDocument | null): boolean {
  if (value === null) return false;
  const admin = parseAdminDocument(value);
  return admin.role === 'super_admin' && admin.status === 'enabled';
}

async function authorize(
  action: LegacyBootstrapAction,
  openId: string,
  adminId: string,
  source: BootstrapDataSource,
  environment: Record<string, string | undefined>
): Promise<Authorization> {
  const hasEnabledSuperAdmin = await source.hasEnabledSuperAdmin();
  const currentAdmin = await source.getAdmin(adminId);

  if (hasEnabledSuperAdmin) {
    if (!isEnabledSuperAdmin(currentAdmin)) {
      throw new CloudFunctionError('FORBIDDEN', '数据库初始化未授权');
    }
    return { adminId, bootstrap: false };
  }

  if (action === 'recordVersion') {
    throw new CloudFunctionError('FORBIDDEN', '数据库版本登记未授权');
  }

  if (currentAdmin !== null) {
    parseAdminDocument(currentAdmin);
    throw new CloudFunctionError('FORBIDDEN', '数据库初始化未授权');
  }

  const bootstrapAllowed = environment.ALLOW_ADMIN_BOOTSTRAP === 'true'
    && bootstrapWhitelist(environment).includes(openId);
  if (!bootstrapAllowed) {
    throw new CloudFunctionError('FORBIDDEN', '数据库初始化未授权');
  }
  return { adminId, bootstrap: true };
}

async function inspectCollections(source: BootstrapDataSource): Promise<BootstrapCollectionStatus[]> {
  const collections: BootstrapCollectionStatus[] = [];
  for (const { name } of DATABASE_SCHEMA.collections) {
    const status = await source.inspectCollection(name);
    if (status === 'unavailable') {
      throw new CloudFunctionError('UNAVAILABLE', '数据库初始化服务暂时不可用');
    }
    collections.push({ name, status });
  }
  return collections;
}

async function readCheckedEnvironment(
  source: BootstrapDataSource,
  configuredKind: EnvironmentKind,
  allowMigrationSource: boolean
): Promise<SystemEnvironmentMeta | null> {
  const metadata = await source.readEnvironmentMeta();
  if (metadata !== null) {
    const parsed = allowMigrationSource
      ? parseMigratableSystemEnvironmentMeta(metadata)
      : parseSystemEnvironmentMeta(metadata);
    requireEnvironment(configuredKind, parsed.kind);
    return parsed;
  }
  return null;
}

function baseResult(
  action: LegacyBootstrapAction,
  environmentKind: EnvironmentKind,
  collections: BootstrapCollectionStatus[],
  writesPerformed: boolean
): BootstrapResult {
  return {
    action,
    schemaVersion: SCHEMA_VERSION,
    environmentKind,
    collections,
    missingCollections: collections.filter((item) => item.status === 'missing').map((item) => item.name),
    writesPerformed
  };
}

function bootstrapAdmin(adminId: string, now: number): StoredAdminDocument {
  return parseAdminDocument({
    _id: adminId,
    role: 'super_admin',
    status: 'enabled',
    createdByAdminId: adminId,
    createdAt: now,
    updatedAt: now
  });
}

export function handleDatabaseBootstrap(
  event: unknown,
  context: CloudFunctionContext,
  source: BootstrapDataSource,
  environment: Record<string, string | undefined>
): Promise<CloudEnvelope<BootstrapResult | PromoteBootstrapAdminResult>> {
  return handleEnvelope(context.requestId, async () => {
    const { action, dryRun } = parseAction(event);
    const configuredKind = readEnvironmentKind(environment.APP_ENV_KIND);
    const openId = requireOpenId(context.openId);
    const adminId = hashOpenId(openId);

    if (action === 'promoteBootstrapAdmin') {
      if (configuredKind !== 'production' || environment.ALLOW_ADMIN_PROMOTION !== 'true') {
        throw new CloudFunctionError('FORBIDDEN', '超级管理员升级未授权');
      }
      const storedEnvironment = await readCheckedEnvironment(source, configuredKind, true);
      if (storedEnvironment === null || storedEnvironment.schemaVersion !== 2) {
        throw new CloudFunctionError('FORBIDDEN', '超级管理员升级未授权');
      }

      const currentAdmin = await source.getAdmin(adminId);
      if (currentAdmin === null) {
        throw new CloudFunctionError('FORBIDDEN', '超级管理员升级未授权');
      }
      const parsedAdmin = parseAdminDocument(currentAdmin);
      const enabledSuperAdminIds = await source.getEnabledSuperAdminIds();
      const isFirstPromotion = parsedAdmin.role === 'catalog_admin'
        && parsedAdmin.status === 'enabled'
        && enabledSuperAdminIds.length === 0;
      const isSameIdentityRetry = parsedAdmin.role === 'super_admin'
        && parsedAdmin.status === 'enabled'
        && enabledSuperAdminIds.length === 1
        && enabledSuperAdminIds[0] === adminId;
      if (!isFirstPromotion && !isSameIdentityRetry) {
        const conflict = enabledSuperAdminIds.some((id) => id !== adminId);
        throw new CloudFunctionError(
          conflict ? 'CONFLICT' : 'FORBIDDEN',
          conflict ? '超级管理员升级状态冲突' : '超级管理员升级未授权'
        );
      }

      const outcome = await source.promoteBootstrapAdmin(adminId, Date.now());
      if (outcome === 'claim_conflict') {
        throw new CloudFunctionError('CONFLICT', '超级管理员升级状态冲突');
      }
      const changed = outcome === 'promoted';
      return {
        action,
        schemaVersion: SCHEMA_VERSION,
        environmentKind: 'production',
        writesPerformed: changed,
        promotion: { changed, role: 'super_admin' }
      };
    }

    const authorization = await authorize(action, openId, adminId, source, environment);
    const storedEnvironment = await readCheckedEnvironment(
      source,
      configuredKind,
      action !== 'verify'
    );

    if (action === 'applyCollections') {
      if (dryRun !== false || environment.ALLOW_DATABASE_BOOTSTRAP !== 'true') {
        throw new CloudFunctionError('FORBIDDEN', '数据库集合写入未授权');
      }

      const before = await inspectCollections(source);
      const createdCollections: string[] = [];
      for (const collection of before) {
        if (collection.status === 'missing') {
          await source.createCollection(collection.name);
          createdCollections.push(collection.name);
        }
      }

      let bootstrapAdminCreated = false;
      if (authorization.bootstrap) {
        const claim = await source.claimBootstrapAdmin(bootstrapAdmin(adminId, Date.now()));
        if (claim !== 'created') {
          throw new CloudFunctionError('FORBIDDEN', '数据库初始化未授权');
        }
        bootstrapAdminCreated = true;
      }

      const after = await inspectCollections(source);
      return {
        ...baseResult(action, configuredKind, after, createdCollections.length > 0 || bootstrapAdminCreated),
        createdCollections,
        bootstrapAdminCreated
      };
    }

    const collections = await inspectCollections(source);

    if (action === 'recordVersion') {
      if (collections.some((item) => item.status === 'missing')) {
        throw new CloudFunctionError('CONFLICT', '数据库集合尚未完整建立');
      }
      const now = Date.now();
      const environmentMetadata = parseSystemEnvironmentMeta({
        _id: 'environment',
        kind: configuredKind,
        schemaVersion: SCHEMA_VERSION,
        updatedAt: now
      });
      const migration = parseSystemMigrationRecord({
        _id: `migration:${SCHEMA_VERSION}`,
        version: SCHEMA_VERSION,
        manifestHash: DATABASE_MANIFEST_HASH,
        environmentKind: configuredKind,
        executedByAdminId: authorization.adminId,
        createdAt: now
      });
      await source.recordSchemaVersion(environmentMetadata, migration);
      return {
        ...baseResult(action, configuredKind, collections, true),
        environmentMeta: environmentMetadata,
        migration
      };
    }

    if (action === 'verify') {
      return {
        ...baseResult(action, configuredKind, collections, false),
        environmentMeta: storedEnvironment,
        indexesVerifiedBySdk: false,
        manualIndexChecklist: DATABASE_SCHEMA.indexes
      };
    }

    return {
      ...baseResult(action, configuredKind, collections, false),
      environmentMeta: storedEnvironment
    };
  });
}

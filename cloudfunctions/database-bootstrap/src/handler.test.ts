import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredAdminDocument } from '../../shared/admin-documents';
import { DATABASE_SCHEMA, SCHEMA_VERSION } from '../../shared/database-schema';
import { CloudFunctionError } from '../../shared/errors';
import { hashOpenId } from '../../shared/identity';
import {
  DATABASE_MANIFEST_HASH,
  type SystemEnvironmentMeta,
  type SystemMigrationRecord
} from '../../shared/system-documents';
import {
  createBootstrapDataSource,
  type BootstrapAdminPromotionOutcome,
  type BootstrapDataSource,
  type BootstrapDatabase,
  type BootstrapQuery,
  type BootstrapTransaction
} from './bootstrap-data-source';
import { handleDatabaseBootstrap } from './handler';

const cloudHarness = vi.hoisted(() => {
  interface DynamicDatabase {
    collection(name: string): unknown;
    createCollection(name: string): Promise<unknown>;
    runTransaction(
      run: (transaction: unknown) => Promise<unknown>,
      retry?: number
    ): Promise<unknown>;
  }

  const state = {
    openId: '',
    database: null as DynamicDatabase | null,
    databaseCalls: 0,
    contextCalls: 0,
    initCalls: [] as unknown[]
  };

  function currentDatabase(): DynamicDatabase {
    if (state.database === null) throw new Error('database harness is not configured');
    return state.database;
  }

  const database = {
    collection(name: string) {
      return currentDatabase().collection(name);
    },
    createCollection(name: string) {
      return currentDatabase().createCollection(name);
    },
    runTransaction(run: (transaction: unknown) => Promise<unknown>, retry?: number) {
      return currentDatabase().runTransaction(run, retry);
    }
  };

  return {
    state,
    setDatabase(value: unknown) {
      state.database = value as DynamicDatabase;
    },
    cloud: {
      DYNAMIC_CURRENT_ENV: 'current',
      init(options: unknown) {
        state.initCalls.push(options);
      },
      database() {
        state.databaseCalls += 1;
        return database;
      },
      getWXContext() {
        state.contextCalls += 1;
        return { OPENID: state.openId };
      }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const { main } = await import('./index');

const bootstrapOpenId = 'bootstrap-test-identity';
const bootstrapAdminId = hashOpenId(bootstrapOpenId);
const adminOpenId = 'existing-test-admin';
const adminId = hashOpenId(adminOpenId);

const testBootstrapEnvironment: Record<string, string | undefined> = {
  APP_ENV_KIND: 'test',
  ALLOW_ADMIN_BOOTSTRAP: 'true',
  BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId,
  ALLOW_DATABASE_BOOTSTRAP: 'false'
};

const allCollections = DATABASE_SCHEMA.collections.map((item) => item.name);

function adminDocument(id: string, role: StoredAdminDocument['role'] = 'super_admin', status: StoredAdminDocument['status'] = 'enabled'): StoredAdminDocument {
  return {
    _id: id,
    role,
    status,
    createdByAdminId: id,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000
  };
}

class MemoryBootstrapSource implements BootstrapDataSource {
  readonly present = new Set<string>();
  readonly admins = new Map<string, StoredAdminDocument>();
  readonly created: string[] = [];
  readonly dropped: string[] = [];
  readonly writes: string[] = [];
  readonly migrations: SystemMigrationRecord[] = [];
  readonly adminLookups: string[] = [];
  readonly promotionCalls: Array<{ adminId: string; now: number }> = [];
  bootstrapAdmin: StoredAdminDocument | null = null;
  environmentMeta: SystemEnvironmentMeta | null = null;
  promotionOutcome: BootstrapAdminPromotionOutcome = 'promoted';
  unavailableCollection: string | null = null;
  failCreateCollection: string | null = null;

  constructor(collections: readonly string[]) {
    for (const collection of collections) this.present.add(collection);
  }

  async inspectCollection(name: string): Promise<'present' | 'missing' | 'unavailable'> {
    if (name === this.unavailableCollection) return 'unavailable';
    return this.present.has(name) ? 'present' : 'missing';
  }

  async createCollection(name: string): Promise<void> {
    if (name === this.failCreateCollection) {
      throw new CloudFunctionError('UNAVAILABLE', '数据库初始化服务暂时不可用');
    }
    if (!this.present.has(name)) {
      this.present.add(name);
      this.created.push(name);
    }
  }

  async getAdmin(id: string): Promise<StoredAdminDocument | null> {
    this.adminLookups.push(id);
    return this.present.has('admins') ? this.admins.get(id) ?? null : null;
  }

  async hasEnabledSuperAdmin(): Promise<boolean> {
    if (!this.present.has('admins')) return false;
    return [...this.admins.values()].some((admin) => admin.role === 'super_admin' && admin.status === 'enabled');
  }

  async getEnabledSuperAdminIds(): Promise<string[]> {
    if (!this.present.has('admins')) return [];
    return [...this.admins.values()]
      .filter((admin) => admin.role === 'super_admin' && admin.status === 'enabled')
      .map((admin) => admin._id);
  }

  async promoteBootstrapAdmin(id: string, now: number): Promise<BootstrapAdminPromotionOutcome> {
    this.promotionCalls.push({ adminId: id, now });
    if (this.promotionOutcome !== 'promoted') return this.promotionOutcome;
    const current = this.admins.get(id);
    if (current === undefined) return 'claim_conflict';
    this.admins.set(id, { ...current, role: 'super_admin', updatedAt: now });
    this.writes.push(`promotion:${id}`);
    return 'promoted';
  }

  async claimBootstrapAdmin(
    value: StoredAdminDocument
  ): Promise<'created' | 'admin_exists' | 'super_admin_exists'> {
    if (this.admins.has(value._id)) return 'admin_exists';
    if (await this.hasEnabledSuperAdmin()) return 'super_admin_exists';
    this.admins.set(value._id, value);
    this.bootstrapAdmin = value;
    this.writes.push(`admin:${value._id}`);
    return 'created';
  }

  async readEnvironmentMeta(): Promise<SystemEnvironmentMeta | null> {
    return this.present.has('system_meta') ? this.environmentMeta : null;
  }

  async recordSchemaVersion(
    environment: SystemEnvironmentMeta,
    migration: SystemMigrationRecord
  ): Promise<void> {
    this.environmentMeta = environment;
    this.migrations.push(migration);
    this.writes.push(environment._id, migration._id);
  }
}

function memoryBootstrapSource(collections: readonly string[]): MemoryBootstrapSource {
  return new MemoryBootstrapSource(collections);
}

function sourceWithAdmin(
  id: string,
  role: StoredAdminDocument['role'] = 'super_admin',
  status: StoredAdminDocument['status'] = 'enabled',
  collections: readonly string[] = allCollections
): MemoryBootstrapSource {
  const source = memoryBootstrapSource(collections);
  source.admins.set(id, adminDocument(id, role, status));
  return source;
}

function sourceWithProductionCatalogAdmin(): MemoryBootstrapSource {
  const source = sourceWithAdmin(adminId, 'catalog_admin');
  source.environmentMeta = {
    _id: 'environment',
    kind: 'production',
    schemaVersion: 2,
    updatedAt: 1
  };
  return source;
}

function bootstrapEnvironment(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    ...testBootstrapEnvironment,
    ...overrides
  };
}

async function apply(source: MemoryBootstrapSource) {
  return handleDatabaseBootstrap(
    { action: 'applyCollections', dryRun: false },
    { openId: bootstrapOpenId, requestId: 'apply-request' },
    source,
    bootstrapEnvironment({ ALLOW_DATABASE_BOOTSTRAP: 'true' })
  );
}

describe('database bootstrap handler', () => {
  it('plans missing collections without writing', async () => {
    const source = memoryBootstrapSource(['stores', 'bloggers']);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'plan-request' },
      source,
      testBootstrapEnvironment
    );

    expect(result.data).toMatchObject({
      schemaVersion: 3,
      environmentKind: 'test',
      missingCollections: ['favorites', 'users', 'admins', 'audit_logs', 'system_meta', 'visit_videos', 'images', 'store_feedback', 'followers'],
      writesPerformed: false
    });
    expect(source.created).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('requires explicit write gates to create collections', async () => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      { action: 'applyCollections', dryRun: false },
      { openId: bootstrapOpenId, requestId: 'write-gate-request' },
      source,
      { ...testBootstrapEnvironment, ALLOW_DATABASE_BOOTSTRAP: 'false' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.created).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('allows the controlled bootstrap identity before admins exists', async () => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'bootstrap-plan-request' },
      source,
      bootstrapEnvironment()
    );

    expect(result.ok).toBe(true);
    expect(source.writes).toEqual([]);
  });

  it('creates only a hashed first super admin during collection apply', async () => {
    const source = memoryBootstrapSource([]);
    const result = await apply(source);

    expect(result.ok).toBe(true);
    expect(source.bootstrapAdmin).toEqual(expect.objectContaining({
      _id: bootstrapAdminId,
      createdByAdminId: bootstrapAdminId,
      role: 'super_admin',
      status: 'enabled'
    }));
    expect(JSON.stringify(source.bootstrapAdmin)).not.toContain(bootstrapOpenId);
    expect(JSON.stringify(result)).not.toContain(bootstrapOpenId);
  });

  it('ignores the bootstrap whitelist after an enabled super admin exists', async () => {
    const source = sourceWithAdmin('different-existing-admin');
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'whitelist-disabled-request' },
      source,
      bootstrapEnvironment()
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('is repeatable and never drops collections', async () => {
    const source = memoryBootstrapSource([]);
    await apply(source);
    await handleDatabaseBootstrap(
      { action: 'applyCollections', dryRun: false },
      { openId: bootstrapOpenId, requestId: 'repeat-request' },
      source,
      bootstrapEnvironment({ ALLOW_DATABASE_BOOTSTRAP: 'true' })
    );

    expect(source.created.sort()).toEqual([...allCollections].sort());
    expect(source.dropped).toEqual([]);
    expect(source.writes.filter((value) => value.startsWith('admin:'))).toHaveLength(1);
  });

  it('requires a server OpenID and never consults bootstrap controls from the event', async () => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      {
        action: 'plan',
        openId: bootstrapOpenId,
        ALLOW_ADMIN_BOOTSTRAP: 'true',
        BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId
      },
      { requestId: 'missing-openid-request' },
      source,
      bootstrapEnvironment({ ALLOW_ADMIN_BOOTSTRAP: 'false' })
    );

    expect(result.error?.code).toBe('UNAUTHENTICATED');
    expect(source.created).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it.each([
    { label: 'disabled bootstrap', environment: { ALLOW_ADMIN_BOOTSTRAP: 'false' } },
    { label: 'missing whitelist', environment: { BOOTSTRAP_ADMIN_OPENIDS: '' } },
    { label: 'different identity', environment: { BOOTSTRAP_ADMIN_OPENIDS: 'another-test-identity' } }
  ])('rejects first-admin planning with $label', async ({ environment }) => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'rejected-bootstrap-request' },
      source,
      bootstrapEnvironment(environment)
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('never upgrades a stored catalog admin through the bootstrap whitelist', async () => {
    const source = sourceWithAdmin(adminId, 'catalog_admin');
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: adminOpenId, requestId: 'catalog-bootstrap-request' },
      source,
      bootstrapEnvironment({ BOOTSTRAP_ADMIN_OPENIDS: adminOpenId })
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('passes only the hashed identity to data-source lookups', async () => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'hashed-lookup-request' },
      source,
      bootstrapEnvironment()
    );

    expect(result.ok).toBe(true);
    expect(source.adminLookups).toEqual([bootstrapAdminId]);
    expect(source.adminLookups).not.toContain(bootstrapOpenId);
  });

  it.each([
    { role: 'catalog_admin' as const, status: 'enabled' as const },
    { role: 'super_admin' as const, status: 'disabled' as const }
  ])('rejects an existing $role with $status status', async ({ role, status }) => {
    const source = sourceWithAdmin(adminId, role, status);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: adminOpenId, requestId: 'role-request' },
      source,
      bootstrapEnvironment({ ALLOW_ADMIN_BOOTSTRAP: 'false', BOOTSTRAP_ADMIN_OPENIDS: '' })
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('allows an enabled stored super admin without bootstrap environment controls', async () => {
    const source = sourceWithAdmin(adminId);
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: adminOpenId, requestId: 'stored-admin-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.ok).toBe(true);
    expect(source.writes).toEqual([]);
  });

  it('allows production inspection but rejects stored environment drift', async () => {
    const source = sourceWithAdmin(adminId);
    source.environmentMeta = { _id: 'environment', kind: 'test', schemaVersion: SCHEMA_VERSION, updatedAt: 1 };
    const result = await handleDatabaseBootstrap(
      { action: 'inspect' },
      { openId: adminOpenId, requestId: 'environment-drift-request' },
      source,
      { APP_ENV_KIND: 'production' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('plans from v2 environment metadata and records the v3 migration after collections are complete', async () => {
    const source = sourceWithAdmin(adminId);
    source.environmentMeta = { _id: 'environment', kind: 'test', schemaVersion: 2, updatedAt: 1 };

    const planned = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: adminOpenId, requestId: 'v2-plan-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );
    const recorded = await handleDatabaseBootstrap(
      { action: 'recordVersion' },
      { openId: adminOpenId, requestId: 'v3-record-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(planned.data).toMatchObject({
      schemaVersion: 3,
      environmentMeta: expect.objectContaining({ _id: 'environment', schemaVersion: 2 })
    });
    expect(recorded.data).toMatchObject({
      schemaVersion: 3,
      environmentMeta: expect.objectContaining({ _id: 'environment', schemaVersion: 3 }),
      migration: expect.objectContaining({ _id: 'migration:3', version: 3 })
    });
  });

  it('rejects unsupported v1 environment metadata during migration reads', async () => {
    const source = sourceWithAdmin(adminId);
    source.environmentMeta = { _id: 'environment', kind: 'test', schemaVersion: 1, updatedAt: 1 };

    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: adminOpenId, requestId: 'v1-plan-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('keeps verify strict while the environment metadata is still v2', async () => {
    const source = sourceWithAdmin(adminId);
    source.environmentMeta = { _id: 'environment', kind: 'test', schemaVersion: 2, updatedAt: 1 };

    const result = await handleDatabaseBootstrap(
      { action: 'verify' },
      { openId: adminOpenId, requestId: 'v2-verify-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it.each([
    { event: { action: 'applyCollections' } },
    { event: { action: 'applyCollections', dryRun: true } },
    { event: { action: 'applyCollections', dryRun: false }, environment: { ALLOW_DATABASE_BOOTSTRAP: 'false' } }
  ])('rejects collection writes unless both explicit gates pass', async ({ event, environment }) => {
    const source = memoryBootstrapSource([]);
    const result = await handleDatabaseBootstrap(
      event,
      { openId: bootstrapOpenId, requestId: 'explicit-gate-request' },
      source,
      bootstrapEnvironment(environment)
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.created).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('does not write an admin or version after a partial collection failure and resumes by filling gaps', async () => {
    const source = memoryBootstrapSource([]);
    source.failCreateCollection = 'users';

    const failed = await apply(source);

    expect(failed.error?.code).toBe('UNAVAILABLE');
    expect(source.created).toEqual(['stores', 'bloggers', 'favorites']);
    expect(source.bootstrapAdmin).toBeNull();
    expect(source.environmentMeta).toBeNull();
    expect(source.migrations).toEqual([]);

    source.failCreateCollection = null;
    const retried = await apply(source);
    expect(retried.ok).toBe(true);
    expect(source.created.sort()).toEqual([...allCollections].sort());
    expect(source.bootstrapAdmin?._id).toBe(bootstrapAdminId);
  });

  it('invalidates the bootstrap whitelist if another enabled super admin appears before the first write', async () => {
    const source = memoryBootstrapSource(allCollections);
    let superAdminChecks = 0;
    source.hasEnabledSuperAdmin = async () => {
      superAdminChecks += 1;
      return superAdminChecks > 1;
    };

    const result = await apply(source);

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(superAdminChecks).toBe(2);
    expect(source.bootstrapAdmin).toBeNull();
    expect(source.writes).toEqual([]);
  });

  it('maps an unavailable collection inspection without treating it as missing', async () => {
    const source = memoryBootstrapSource([]);
    source.unavailableCollection = 'stores';
    const result = await handleDatabaseBootstrap(
      { action: 'plan' },
      { openId: bootstrapOpenId, requestId: 'unavailable-request' },
      source,
      bootstrapEnvironment()
    );

    expect(result.error?.code).toBe('UNAVAILABLE');
    expect(source.created).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('allows recordVersion only for an already stored enabled super admin', async () => {
    const source = memoryBootstrapSource(allCollections);
    const result = await handleDatabaseBootstrap(
      { action: 'recordVersion' },
      { openId: bootstrapOpenId, requestId: 'bootstrap-version-request' },
      source,
      bootstrapEnvironment()
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.writes).toEqual([]);
  });

  it('records parsed environment and migration documents only after every collection exists', async () => {
    const source = sourceWithAdmin(adminId);
    const result = await handleDatabaseBootstrap(
      { action: 'recordVersion' },
      { openId: adminOpenId, requestId: 'record-version-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.ok).toBe(true);
    expect(source.environmentMeta).toEqual(expect.objectContaining({
      _id: 'environment',
      kind: 'test',
      schemaVersion: SCHEMA_VERSION
    }));
    expect(source.migrations).toEqual([
      expect.objectContaining({
        _id: `migration:${SCHEMA_VERSION}`,
        version: SCHEMA_VERSION,
        environmentKind: 'test',
        executedByAdminId: adminId,
        manifestHash: expect.stringMatching(/^[a-f0-9]{64}$/)
      })
    ]);
    expect(JSON.stringify(source.writes)).not.toContain(adminOpenId);
  });

  it('refuses to record a version while any collection is missing', async () => {
    const source = sourceWithAdmin(adminId, 'super_admin', 'enabled', ['admins', 'stores']);
    const result = await handleDatabaseBootstrap(
      { action: 'recordVersion' },
      { openId: adminOpenId, requestId: 'incomplete-version-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.error?.code).toBe('CONFLICT');
    expect(source.writes).toEqual([]);
  });

  it('returns a manual index checklist without claiming SDK index verification', async () => {
    const source = sourceWithAdmin(adminId);
    source.environmentMeta = { _id: 'environment', kind: 'test', schemaVersion: SCHEMA_VERSION, updatedAt: 1 };
    const result = await handleDatabaseBootstrap(
      { action: 'verify' },
      { openId: adminOpenId, requestId: 'verify-request' },
      source,
      { APP_ENV_KIND: 'test' }
    );

    expect(result.data).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      environmentKind: 'test',
      missingCollections: [],
      writesPerformed: false,
      indexesVerifiedBySdk: false,
      manualIndexChecklist: DATABASE_SCHEMA.indexes
    });
    expect(source.writes).toEqual([]);
  });

  it('promotes the current production catalog admin without exposing identity', async () => {
    const source = sourceWithProductionCatalogAdmin();

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'promotion-request' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.data).toEqual({
      action: 'promoteBootstrapAdmin',
      schemaVersion: 3,
      environmentKind: 'production',
      writesPerformed: true,
      promotion: { changed: true, role: 'super_admin' }
    });
    expect(source.promotionCalls).toHaveLength(1);
    expect(source.promotionCalls[0]?.adminId).toBe(adminId);
    expect(JSON.stringify(result)).not.toContain(adminOpenId);
    expect(JSON.stringify(result)).not.toContain(adminId);
  });

  it('returns a write-free result for the same promoted identity retry', async () => {
    const source = sourceWithAdmin(adminId, 'super_admin');
    source.environmentMeta = {
      _id: 'environment', kind: 'production', schemaVersion: 2, updatedAt: 1
    };
    source.promotionOutcome = 'already_promoted';

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'promotion-retry' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.data).toMatchObject({
      writesPerformed: false,
      promotion: { changed: false, role: 'super_admin' }
    });
    expect(source.promotionCalls).toHaveLength(1);
    expect(source.writes).toEqual([]);
  });

  it('maps a fixed-claim race to CONFLICT without a write result', async () => {
    const source = sourceWithProductionCatalogAdmin();
    source.promotionOutcome = 'claim_conflict';

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'promotion-conflict' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('CONFLICT');
    expect(source.promotionCalls).toHaveLength(1);
    expect(source.writes).toEqual([]);
  });

  it.each([
    ['missing gate', { APP_ENV_KIND: 'production' }, 'production', 2, 'catalog_admin', 'enabled'],
    ['false gate', { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'false' }, 'production', 2, 'catalog_admin', 'enabled'],
    ['unknown gate', { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'TRUE' }, 'production', 2, 'catalog_admin', 'enabled'],
    ['test function', { APP_ENV_KIND: 'test', ALLOW_ADMIN_PROMOTION: 'true' }, 'test', 2, 'catalog_admin', 'enabled'],
    ['schema v1', { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }, 'production', 1, 'catalog_admin', 'enabled'],
    ['schema v3', { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }, 'production', 3, 'catalog_admin', 'enabled'],
    ['disabled admin', { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }, 'production', 2, 'catalog_admin', 'disabled']
  ] as const)(
    'rejects promotion with %s',
    async (_label, environment, kind, schemaVersion, role, status) => {
      const source = sourceWithAdmin(adminId, role, status);
      source.environmentMeta = { _id: 'environment', kind, schemaVersion, updatedAt: 1 };

      const result = await handleDatabaseBootstrap(
        { action: 'promoteBootstrapAdmin' },
        { openId: adminOpenId, requestId: 'rejected-promotion' },
        source,
        environment
      );

      expect(result.ok).toBe(false);
      expect(source.promotionCalls).toEqual([]);
      expect(source.writes).toEqual([]);
    }
  );

  it('rejects promotion when production environment metadata is missing', async () => {
    const source = sourceWithAdmin(adminId, 'catalog_admin');

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'missing-environment-promotion' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.promotionCalls).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('rejects promotion when stored environment metadata drifts from production', async () => {
    const source = sourceWithAdmin(adminId, 'catalog_admin');
    source.environmentMeta = {
      _id: 'environment', kind: 'test', schemaVersion: 2, updatedAt: 1
    };

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'drifted-environment-promotion' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.promotionCalls).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('rejects promotion when the current administrator is missing', async () => {
    const source = memoryBootstrapSource(allCollections);
    source.environmentMeta = {
      _id: 'environment', kind: 'production', schemaVersion: 2, updatedAt: 1
    };

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'missing-admin-promotion' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.promotionCalls).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('rejects a disabled super admin retry', async () => {
    const source = sourceWithAdmin(adminId, 'super_admin', 'disabled');
    source.environmentMeta = {
      _id: 'environment', kind: 'production', schemaVersion: 2, updatedAt: 1
    };

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'disabled-retry-promotion' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(source.promotionCalls).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('rejects promotion when another enabled super admin exists', async () => {
    const source = sourceWithProductionCatalogAdmin();
    source.admins.set(hashOpenId('another-enabled-super-admin'), adminDocument(
      hashOpenId('another-enabled-super-admin'),
      'super_admin'
    ));

    const result = await handleDatabaseBootstrap(
      { action: 'promoteBootstrapAdmin' },
      { openId: adminOpenId, requestId: 'existing-super-admin-promotion' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.error?.code).toBe('CONFLICT');
    expect(source.promotionCalls).toEqual([]);
    expect(source.writes).toEqual([]);
  });

  it('rejects client-forged promotion business fields', async () => {
    const forbiddenFields = ['openId', 'adminId', 'role', 'environmentKind', 'ALLOW_ADMIN_PROMOTION'];

    for (const field of forbiddenFields) {
      const source = sourceWithProductionCatalogAdmin();
      const result = await handleDatabaseBootstrap(
        { action: 'promoteBootstrapAdmin', [field]: 'client-forged-value' },
        { openId: adminOpenId, requestId: `forged-${field}` },
        source,
        { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
      );

      expect(result.error?.code).toBe('INVALID_ARGUMENT');
      expect(source.promotionCalls).toEqual([]);
      expect(source.writes).toEqual([]);
    }
  });

  it('ignores compatible CloudBase transport fields for promotion authorization', async () => {
    const source = sourceWithProductionCatalogAdmin();

    const result = await handleDatabaseBootstrap(
      {
        action: 'promoteBootstrapAdmin',
        tcbContext: { OPENID: 'client-forged-openid', APP_ENV_KIND: 'test' },
        userInfo: { openId: 'client-forged-openid', role: 'super_admin' }
      },
      { openId: adminOpenId, requestId: 'transport-fields' },
      source,
      { APP_ENV_KIND: 'production', ALLOW_ADMIN_PROMOTION: 'true' }
    );

    expect(result.ok).toBe(true);
    expect(source.promotionCalls).toHaveLength(1);
    expect(source.promotionCalls[0]?.adminId).toBe(adminId);
    expect(JSON.stringify(result)).not.toContain('client-forged-openid');
  });
});

interface DatabaseHarness {
  database: BootstrapDatabase;
  getResults: Array<unknown | Error>;
  createResults: Array<unknown | Error>;
  addResults: Array<unknown | Error>;
  setResults: Array<unknown | Error>;
  calls: {
    collections: string[];
    limits: number[];
    creates: string[];
    adds: Array<{ collection: string; value: unknown }>;
    sets: Array<{ collection: string; id: string; value: unknown }>;
    committedAdds: Array<{ collection: string; value: unknown }>;
    committedSets: Array<{ collection: string; id: string; value: unknown }>;
    transactions: number;
    rollbacks: number;
  };
}

function databaseHarness(): DatabaseHarness {
  const harness: DatabaseHarness = {
    getResults: [],
    createResults: [],
    addResults: [],
    setResults: [],
    calls: {
      collections: [],
      limits: [],
      creates: [],
      adds: [],
      sets: [],
      committedAdds: [],
      committedSets: [],
      transactions: 0,
      rollbacks: 0
    },
    database: undefined as unknown as BootstrapDatabase
  };

  function queryFor(
    collection: string,
    stagedAdds?: Array<{ collection: string; value: unknown }>,
    stagedSets?: Array<{ collection: string; id: string; value: unknown }>
  ): BootstrapQuery {
    harness.calls.collections.push(collection);
    const query: BootstrapQuery = {
        where() { return query; },
        limit(value: number) {
          harness.calls.limits.push(value);
          return query;
        },
        async get() {
          const result = harness.getResults.shift() ?? { data: [], errMsg: 'collection.get:ok' };
          if (result instanceof Error) throw result;
          return result;
        },
        async add(value: unknown) {
          harness.calls.adds.push({ collection, value });
          const data = (value as { data: Record<string, unknown> }).data;
          const result = harness.addResults.shift() ?? {
            _id: data._id,
            errMsg: 'collection.add:ok'
          };
          if (result instanceof Error) throw result;
          stagedAdds?.push({ collection, value });
          return result;
        },
        doc(id: string) {
          return {
            async get() {
              const result = harness.getResults.shift() ?? { data: null, errMsg: 'document.get:ok' };
              if (result instanceof Error) throw result;
              return result;
            },
            async set(value: unknown) {
              harness.calls.sets.push({ collection, id, value });
              const result = harness.setResults.shift() ?? {
                _id: id,
                errMsg: 'document.set:ok',
                stats: { updated: 0, created: 1 }
              };
              if (result instanceof Error) throw result;
              stagedSets?.push({ collection, id, value });
              return result;
            }
          };
        }
    };
    return query;
  }

  harness.database = {
    collection(collection: string) {
      return queryFor(collection);
    },
    async createCollection(name: string) {
      harness.calls.creates.push(name);
      const result = harness.createResults.shift() ?? { errMsg: 'createCollection:ok', requestId: 'sdk-request' };
      if (result instanceof Error) throw result;
      return result;
    },
    async runTransaction<T>(run: (transaction: BootstrapTransaction) => Promise<T>): Promise<T> {
      harness.calls.transactions += 1;
      const stagedAdds: Array<{ collection: string; value: unknown }> = [];
      const stagedSets: Array<{ collection: string; id: string; value: unknown }> = [];
      try {
        const result = await run({
          collection(collection: string) {
            return queryFor(collection, stagedAdds, stagedSets);
          }
        });
        harness.calls.committedAdds.push(...stagedAdds);
        harness.calls.committedSets.push(...stagedSets);
        return result;
      } catch (error) {
        harness.calls.rollbacks += 1;
        throw error;
      }
    }
  };
  return harness;
}

function sdkError(errCode: number): Error {
  return Object.assign(new Error('safe sdk failure'), { errCode, errMsg: 'safe sdk failure' });
}

describe('database bootstrap CloudBase data source', () => {
  it('reads at most one document and accepts the locked SDK 4.0.2 query shape', async () => {
    const harness = databaseHarness();
    harness.getResults = [{ data: [], errMsg: 'collection.get:ok' }];
    const source = createBootstrapDataSource(harness.database);

    await expect(source.inspectCollection('stores')).resolves.toBe('present');
    expect(harness.calls.collections).toEqual(['stores']);
    expect(harness.calls.limits).toEqual([1]);
  });

  it('recognizes only SDK errCode -502005 as a missing collection', async () => {
    const missingHarness = databaseHarness();
    missingHarness.getResults = [sdkError(-502005)];
    await expect(createBootstrapDataSource(missingHarness.database).inspectCollection('stores')).resolves.toBe('missing');

    const unavailableHarness = databaseHarness();
    unavailableHarness.getResults = [sdkError(-502001)];
    await expect(createBootstrapDataSource(unavailableHarness.database).inspectCollection('stores'))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('rejects malformed resolved query shapes as UNAVAILABLE', async () => {
    const harness = databaseHarness();
    harness.getResults = [{ data: [] }];
    await expect(createBootstrapDataSource(harness.database).inspectCollection('stores'))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('accepts only the locked SDK 4.0.2 createCollection success shape', async () => {
    const validHarness = databaseHarness();
    const validSource = createBootstrapDataSource(validHarness.database);
    await expect(validSource.createCollection('stores')).resolves.toBeUndefined();
    expect(validHarness.calls.creates).toEqual(['stores']);

    const malformedHarness = databaseHarness();
    malformedHarness.createResults = [{ requestId: 'sdk-request' }];
    await expect(createBootstrapDataSource(malformedHarness.database).createCollection('stores'))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('maps missing admins to empty results but does not hide other database failures', async () => {
    const missingHarness = databaseHarness();
    missingHarness.getResults = [sdkError(-502005), sdkError(-502005)];
    const missingSource = createBootstrapDataSource(missingHarness.database);
    await expect(missingSource.getAdmin(adminId)).resolves.toBeNull();
    await expect(missingSource.hasEnabledSuperAdmin()).resolves.toBe(false);

    const failedHarness = databaseHarness();
    failedHarness.getResults = [sdkError(-502001)];
    await expect(createBootstrapDataSource(failedHarness.database).getAdmin(adminId))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('returns at most two validated enabled super admin ids', async () => {
    const first = adminDocument(hashOpenId('first-super-admin'));
    const second = adminDocument(hashOpenId('second-super-admin'));
    const harness = databaseHarness();
    harness.getResults = [{ data: [first, second], errMsg: 'collection.get:ok' }];

    const source = createBootstrapDataSource(harness.database);

    await expect(source.getEnabledSuperAdminIds()).resolves.toEqual([first._id, second._id]);
    expect(harness.calls.collections).toEqual(['admins']);
    expect(harness.calls.limits).toEqual([2]);
  });

  it('rejects malformed super admin query documents as UNAVAILABLE', async () => {
    const harness = databaseHarness();
    harness.getResults = [{
      data: [{ ...adminDocument(adminId), role: 'catalog_admin' }],
      errMsg: 'collection.get:ok'
    }];

    await expect(createBootstrapDataSource(harness.database).getEnabledSuperAdminIds())
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('parses admin and system documents and validates SDK add results', async () => {
    const harness = databaseHarness();
    harness.getResults = [
      { data: [adminDocument(adminId)], errMsg: 'collection.get:ok' },
      {
        data: [{ _id: 'environment', kind: 'test', schemaVersion: SCHEMA_VERSION, updatedAt: 1 }],
        errMsg: 'collection.get:ok'
      },
      { data: [], errMsg: 'collection.get:ok' },
      { data: [], errMsg: 'collection.get:ok' }
    ];
    const source = createBootstrapDataSource(harness.database);

    await expect(source.getAdmin(adminId)).resolves.toEqual(adminDocument(adminId));
    await expect(source.readEnvironmentMeta()).resolves.toEqual({
      _id: 'environment', kind: 'test', schemaVersion: SCHEMA_VERSION, updatedAt: 1
    });
    await expect(source.claimBootstrapAdmin(adminDocument(adminId))).resolves.toBe('created');
    expect(harness.calls.adds).toEqual([
      {
        collection: 'system_meta',
        value: { data: { _id: 'bootstrap_admin', adminId, createdAt: 1_720_000_000_000 } }
      },
      {
        collection: 'admins',
        value: { data: adminDocument(adminId) }
      }
    ]);

    const malformedHarness = databaseHarness();
    malformedHarness.getResults = [
      { data: [], errMsg: 'collection.get:ok' },
      { data: [], errMsg: 'collection.get:ok' }
    ];
    malformedHarness.addResults = [{}];
    await expect(createBootstrapDataSource(malformedHarness.database).claimBootstrapAdmin(adminDocument(adminId)))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('does not commit the fixed claim when creating the admin fails', async () => {
    const harness = databaseHarness();
    harness.addResults = [
      { _id: 'bootstrap_admin', errMsg: 'collection.add:ok' },
      new Error('admin create failed')
    ];
    const source = createBootstrapDataSource(harness.database);

    await expect(source.claimBootstrapAdmin(adminDocument(adminId)))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(harness.calls.adds).toHaveLength(2);
    expect(harness.calls.committedAdds).toEqual([]);
    expect(harness.calls.rollbacks).toBe(1);
  });
});

function transactionQuery(
  documents: Map<string, StoredAdminDocument>,
  staged: Map<string, StoredAdminDocument>
): BootstrapQuery {
  let condition: Record<string, unknown> = {};
  let maximumItems = Number.MAX_SAFE_INTEGER;
  const query: BootstrapQuery = {
    where(value) {
      condition = value;
      return query;
    },
    limit(value) {
      maximumItems = value;
      return query;
    },
    async get() {
      const data = [...documents.values()]
        .filter((document) => Object.entries(condition).every(
          ([key, value]) => (document as unknown as Record<string, unknown>)[key] === value
        ))
        .slice(0, maximumItems);
      return { data, errMsg: 'collection.get:ok' };
    },
    async add(value) {
      const document = value.data as unknown as StoredAdminDocument;
      const id = String(value.data._id);
      staged.set(id, document);
      return { _id: id, errMsg: 'collection.add:ok' };
    },
    doc(id) {
      return {
        async get() {
          return { data: documents.get(id) ?? null, errMsg: 'document.get:ok' };
        },
        async set(value) {
          staged.set(id, { _id: id, ...value.data } as unknown as StoredAdminDocument);
          return {
            _id: id,
            errMsg: 'document.set:ok',
            stats: { updated: 0, created: 1 }
          };
        }
      };
    }
  };
  return query;
}

function finalWindowBarrierDatabase(): {
  database: BootstrapDatabase;
  documents: Map<string, Record<string, unknown>>;
  state: { firstWindowArrivals: number; transactionAttempts: number };
} {
  const documents = new Map<string, Record<string, unknown>>();
  const versions = new Map<string, number>();
  const state = { firstWindowArrivals: 0, transactionAttempts: 0 };
  let releaseBarrier: (() => void) | undefined;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });

  const runTransaction = async <T>(
    run: (transaction: BootstrapTransaction) => Promise<T>,
    retry = 3
  ): Promise<T> => {
    state.transactionAttempts += 1;
    const snapshot = new Map(documents);
    const snapshotVersions = new Map(versions);
    const staged = new Map<string, Record<string, unknown>>();
    const result = await run({
      collection(collection) {
        return {
          where() {
            throw new Error('transaction where is not supported');
          },
          limit() {
            throw new Error('transaction limit is not supported');
          },
          async get() {
            throw new Error('transaction query get is not supported');
          },
          async add(value: { data: Record<string, unknown> }) {
            const id = String(value.data._id);
            const key = `${collection}/${id}`;
            if (snapshot.has(key) || staged.has(key)) throw new Error('duplicate document');
            staged.set(key, value.data);
            return { _id: id, errMsg: 'collection.add:ok' };
          },
          doc() {
            throw new Error('bootstrap claim must use create-only writes');
          }
        } as unknown as BootstrapQuery;
      }
    });

    if (snapshot.size === 0 && state.firstWindowArrivals < 2) {
      state.firstWindowArrivals += 1;
      if (state.firstWindowArrivals === 2) releaseBarrier?.();
      await barrier;
    }

    for (const key of staged.keys()) {
      if ((versions.get(key) ?? 0) !== (snapshotVersions.get(key) ?? 0)) {
        if (retry === 0) throw new Error('transaction conflict');
        return runTransaction(run, retry - 1);
      }
    }

    for (const [key, document] of staged) {
      documents.set(key, document);
      versions.set(key, (versions.get(key) ?? 0) + 1);
    }
    return result;
  };

  const database = {
    collection(collection: string) {
      return {
        where() {
          throw new Error('unexpected query');
        },
        limit() {
          throw new Error('unexpected query');
        },
        async get() {
          throw new Error('unexpected query');
        },
        async add() {
          throw new Error('unexpected add outside transaction');
        },
        doc(id: string) {
          return {
            async get() {
              return {
                data: documents.get(`${collection}/${id}`) ?? null,
                errMsg: 'document.get:ok'
              };
            },
            async set() {
              throw new Error('unexpected set outside transaction');
            }
          };
        }
      } as BootstrapQuery;
    },
    async createCollection() {
      return { errMsg: 'createCollection:ok' };
    },
    runTransaction
  } satisfies BootstrapDatabase;

  return { database, documents, state };
}

interface PromotionHarnessState {
  commits: number;
  rollbacks: number;
  addAttempts: number;
  setAttempts: number;
  failAdminUpdate: boolean;
}

function promotionTransactionDatabase(
  admin: StoredAdminDocument,
  claim?: { _id: 'bootstrap_admin'; adminId: string; createdAt: number }
): {
  database: BootstrapDatabase;
  documents: Map<string, Record<string, unknown>>;
  state: PromotionHarnessState;
} {
  const documents = new Map<string, Record<string, unknown>>([
    [`admins/${admin._id}`, admin as unknown as Record<string, unknown>]
  ]);
  if (claim !== undefined) {
    documents.set('system_meta/bootstrap_admin', claim);
  }
  const state: PromotionHarnessState = {
    commits: 0,
    rollbacks: 0,
    addAttempts: 0,
    setAttempts: 0,
    failAdminUpdate: false
  };

  function transactionCollection(
    collection: string,
    snapshot: Map<string, Record<string, unknown>>,
    staged: Map<string, Record<string, unknown>>
  ): BootstrapQuery {
    let condition: Record<string, unknown> = {};
    let maximumItems = Number.MAX_SAFE_INTEGER;
    const query: BootstrapQuery = {
      where(value) {
        condition = value;
        return query;
      },
      limit(value) {
        maximumItems = value;
        return query;
      },
      async get() {
        const prefix = `${collection}/`;
        const merged = new Map(snapshot);
        for (const [key, value] of staged) merged.set(key, value);
        const data = [...merged.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([, value]) => value)
          .filter((value) => Object.entries(condition).every(
            ([key, expected]) => value[key] === expected
          ))
          .slice(0, maximumItems);
        return { data, errMsg: 'collection.get:ok' };
      },
      async add(value) {
        state.addAttempts += 1;
        const id = String(value.data._id);
        const key = `${collection}/${id}`;
        if (snapshot.has(key) || staged.has(key)) throw new Error('duplicate document');
        staged.set(key, value.data);
        return { _id: id, errMsg: 'collection.add:ok' };
      },
      doc(id) {
        const key = `${collection}/${id}`;
        return {
          async get() {
            return {
              data: staged.get(key) ?? snapshot.get(key) ?? null,
              errMsg: 'document.get:ok'
            };
          },
          async set(value) {
            state.setAttempts += 1;
            if (state.failAdminUpdate && collection === 'admins') {
              throw new Error('admin update failed');
            }
            const current = staged.get(key) ?? snapshot.get(key);
            if (current === undefined) throw new Error('missing document');
            staged.set(key, { _id: id, ...value.data });
            return {
              _id: id,
              errMsg: 'document.set:ok',
              stats: { created: 0, updated: 1 }
            };
          }
        };
      }
    };
    return query;
  }

  const database = {
    collection(collection: string) {
      return transactionCollection(collection, documents, new Map());
    },
    async createCollection() {
      return { errMsg: 'createCollection:ok' };
    },
    async runTransaction<T>(run: (transaction: BootstrapTransaction) => Promise<T>): Promise<T> {
      const snapshot = new Map(documents);
      const staged = new Map<string, Record<string, unknown>>();
      try {
        const result = await run({
          collection(collection) {
            return transactionCollection(collection, snapshot, staged);
          }
        });
        for (const [key, value] of staged) documents.set(key, value);
        state.commits += 1;
        return result;
      } catch (error) {
        state.rollbacks += 1;
        throw error;
      }
    }
  } satisfies BootstrapDatabase;

  return { database, documents, state };
}

function finalPromotionWindowDatabase(admins: StoredAdminDocument[]): {
  database: BootstrapDatabase;
  documents: Map<string, Record<string, unknown>>;
  state: { firstWindowArrivals: number; transactionAttempts: number };
} {
  const documents = new Map<string, Record<string, unknown>>();
  const versions = new Map<string, number>();
  for (const admin of admins) {
    const key = `admins/${admin._id}`;
    documents.set(key, admin as unknown as Record<string, unknown>);
    versions.set(key, 1);
  }
  const state = { firstWindowArrivals: 0, transactionAttempts: 0 };
  let releaseBarrier: (() => void) | undefined;
  const barrier = new Promise<void>((resolve) => {
    releaseBarrier = resolve;
  });

  function queryFor(
    collection: string,
    snapshot: Map<string, Record<string, unknown>>,
    staged: Map<string, Record<string, unknown>>
  ): BootstrapQuery {
    let condition: Record<string, unknown> = {};
    let maximumItems = Number.MAX_SAFE_INTEGER;
    const query: BootstrapQuery = {
      where(value) {
        condition = value;
        return query;
      },
      limit(value) {
        maximumItems = value;
        return query;
      },
      async get() {
        const prefix = `${collection}/`;
        const data = [...snapshot.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([, value]) => value)
          .filter((value) => Object.entries(condition).every(
            ([key, expected]) => value[key] === expected
          ))
          .slice(0, maximumItems);
        return { data, errMsg: 'collection.get:ok' };
      },
      async add(value) {
        const id = String(value.data._id);
        const key = `${collection}/${id}`;
        if (snapshot.has(key) || staged.has(key)) throw new Error('duplicate document');
        staged.set(key, value.data);
        return { _id: id, errMsg: 'collection.add:ok' };
      },
      doc(id) {
        const key = `${collection}/${id}`;
        return {
          async get() {
            return {
              data: staged.get(key) ?? snapshot.get(key) ?? null,
              errMsg: 'document.get:ok'
            };
          },
          async set(value) {
            const current = staged.get(key) ?? snapshot.get(key);
            if (current === undefined) throw new Error('missing document');
            staged.set(key, { _id: id, ...value.data });
            return {
              _id: id,
              errMsg: 'document.set:ok',
              stats: { created: 0, updated: 1 }
            };
          }
        };
      }
    };
    return query;
  }

  const runTransaction = async <T>(
    run: (transaction: BootstrapTransaction) => Promise<T>,
    retry = 3
  ): Promise<T> => {
    state.transactionAttempts += 1;
    const snapshot = new Map(documents);
    const snapshotVersions = new Map(versions);
    const staged = new Map<string, Record<string, unknown>>();
    const result = await run({
      collection(collection) {
        return queryFor(collection, snapshot, staged);
      }
    });

    if (state.firstWindowArrivals < 2) {
      state.firstWindowArrivals += 1;
      if (state.firstWindowArrivals === 2) releaseBarrier?.();
      await barrier;
    }

    for (const key of staged.keys()) {
      if ((versions.get(key) ?? 0) !== (snapshotVersions.get(key) ?? 0)) {
        if (retry === 0) throw new Error('transaction conflict');
        return runTransaction(run, retry - 1);
      }
    }
    for (const [key, value] of staged) {
      documents.set(key, value);
      versions.set(key, (versions.get(key) ?? 0) + 1);
    }
    return result;
  };

  const database = {
    collection(collection: string) {
      return queryFor(collection, documents, new Map());
    },
    async createCollection() {
      return { errMsg: 'createCollection:ok' };
    },
    runTransaction
  } satisfies BootstrapDatabase;

  return { database, documents, state };
}

function rollbackOnSecondWriteDatabase(): {
  database: BootstrapDatabase;
  committed: Array<{ collection: string; id: string }>;
  state: { rollbacks: number; setAttempts: number };
} {
  const committed: Array<{ collection: string; id: string }> = [];
  const state = { rollbacks: 0, setAttempts: 0 };
  const database = {
    collection() {
      return transactionQuery(new Map(), new Map());
    },
    async createCollection() {
      return { errMsg: 'createCollection:ok' };
    },
    async runTransaction<T>(run: (transaction: BootstrapTransaction) => Promise<T>): Promise<T> {
      const staged: Array<{ collection: string; id: string }> = [];
      const transaction: BootstrapTransaction = {
        collection(collection) {
          const query = transactionQuery(new Map(), new Map());
          query.doc = (id) => ({
            async get() {
              return { data: null, errMsg: 'document.get:ok' };
            },
            async set() {
              state.setAttempts += 1;
              if (state.setAttempts === 2) throw new Error('second transaction write failed');
              staged.push({ collection, id });
              return {
                _id: id,
                errMsg: 'document.set:ok',
                stats: { updated: 0, created: 1 }
              };
            }
          });
          return query;
        }
      };

      try {
        const result = await run(transaction);
        committed.push(...staged);
        return result;
      } catch (error) {
        state.rollbacks += 1;
        throw error;
      }
    }
  } satisfies BootstrapDatabase;

  return { database, committed, state };
}

describe('database bootstrap atomic transaction boundaries', () => {
  it('claims the fixed bootstrap document without transaction queries', async () => {
    const added: Array<{ collection: string; value: Record<string, unknown> }> = [];
    const database = {
      collection() {
        return transactionQuery(new Map(), new Map());
      },
      async createCollection() {
        return { errMsg: 'createCollection:ok' };
      },
      async runTransaction<T>(run: (transaction: BootstrapTransaction) => Promise<T>): Promise<T> {
        return run({
          collection(collection: string) {
            return {
              where() {
                throw new Error('transaction where is not supported');
              },
              limit() {
                throw new Error('transaction limit is not supported');
              },
              async get() {
                throw new Error('transaction query get is not supported');
              },
              async add(value: { data: Record<string, unknown> }) {
                added.push({ collection, value: value.data });
                return {
                  _id: value.data._id,
                  errMsg: 'collection.add:ok'
                };
              },
              doc() {
                throw new Error('transaction set must not create bootstrap records');
              }
            } as unknown as BootstrapQuery;
          }
        });
      }
    } satisfies BootstrapDatabase;
    const source = createBootstrapDataSource(database);

    await expect(source.claimBootstrapAdmin(adminDocument(adminId))).resolves.toBe('created');
    expect(added).toEqual([
      {
        collection: 'system_meta',
        value: {
          _id: 'bootstrap_admin',
          adminId,
          createdAt: 1_720_000_000_000
        }
      },
      {
        collection: 'admins',
        value: adminDocument(adminId)
      }
    ]);
  });

  it('allows only one bootstrap claim when two transactions reach the final commit window together', async () => {
    const harness = finalWindowBarrierDatabase();
    const source = createBootstrapDataSource(harness.database);
    const first = adminDocument(hashOpenId('first-bootstrap-candidate'));
    const second = adminDocument(hashOpenId('second-bootstrap-candidate'));

    const results = await Promise.all([
      source.claimBootstrapAdmin(first),
      source.claimBootstrapAdmin(second)
    ]);

    expect(harness.state.firstWindowArrivals).toBe(2);
    expect(harness.state.transactionAttempts).toBe(3);
    expect(results.sort()).toEqual(['created', 'super_admin_exists']);
    expect(harness.documents).toHaveLength(2);
    expect(harness.documents.get('system_meta/bootstrap_admin')).toMatchObject({
      _id: 'bootstrap_admin',
      adminId: expect.stringMatching(/^[a-f0-9]{64}$/)
    });
  });

  it('atomically creates the fixed claim and promotes the existing catalog admin', async () => {
    const originalCatalogAdmin = adminDocument(adminId, 'catalog_admin');
    const harness = promotionTransactionDatabase(originalCatalogAdmin);
    const source = createBootstrapDataSource(harness.database);
    const now = 1_730_000_000_000;

    await expect(source.promoteBootstrapAdmin(adminId, now)).resolves.toBe('promoted');
    expect(harness.documents.get('system_meta/bootstrap_admin')).toEqual({
      _id: 'bootstrap_admin',
      adminId,
      createdAt: now
    });
    expect(harness.documents.get(`admins/${adminId}`)).toEqual({
      ...originalCatalogAdmin,
      role: 'super_admin',
      updatedAt: now
    });
    expect(harness.state.addAttempts).toBe(1);
    expect(harness.state.setAttempts).toBe(1);
    expect(harness.state.commits).toBe(1);
  });

  it('returns already_promoted without another write for a matching claim retry', async () => {
    const promoted = adminDocument(adminId, 'super_admin');
    const harness = promotionTransactionDatabase(promoted, {
      _id: 'bootstrap_admin',
      adminId,
      createdAt: promoted.updatedAt
    });
    const source = createBootstrapDataSource(harness.database);

    await expect(source.promoteBootstrapAdmin(adminId, promoted.updatedAt + 1))
      .resolves.toBe('already_promoted');
    expect(harness.state.addAttempts).toBe(0);
    expect(harness.state.setAttempts).toBe(0);
    expect(harness.documents.get(`admins/${adminId}`)).toEqual(promoted);
  });

  it('rolls back the fixed claim when the admin update fails', async () => {
    const originalCatalogAdmin = adminDocument(adminId, 'catalog_admin');
    const harness = promotionTransactionDatabase(originalCatalogAdmin);
    harness.state.failAdminUpdate = true;
    const source = createBootstrapDataSource(harness.database);

    await expect(source.promoteBootstrapAdmin(adminId, 1_730_000_000_000))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(harness.state.rollbacks).toBe(1);
    expect(harness.documents.has('system_meta/bootstrap_admin')).toBe(false);
    expect(harness.documents.get(`admins/${adminId}`)).toEqual(originalCatalogAdmin);
  });

  it('does not overwrite a fixed claim owned by another admin', async () => {
    const originalCatalogAdmin = adminDocument(adminId, 'catalog_admin');
    const otherAdminId = hashOpenId('other-admin');
    const harness = promotionTransactionDatabase(originalCatalogAdmin, {
      _id: 'bootstrap_admin',
      adminId: otherAdminId,
      createdAt: 1
    });
    const source = createBootstrapDataSource(harness.database);

    await expect(source.promoteBootstrapAdmin(adminId, 1_730_000_000_000))
      .resolves.toBe('claim_conflict');
    expect(harness.documents.get('system_meta/bootstrap_admin')).toMatchObject({
      adminId: otherAdminId
    });
    expect(harness.documents.get(`admins/${adminId}`)).toEqual(originalCatalogAdmin);
  });

  it('allows only one catalog admin promotion in the final commit window', async () => {
    const firstId = hashOpenId('first-promotion-candidate');
    const secondId = hashOpenId('second-promotion-candidate');
    const harness = finalPromotionWindowDatabase([
      adminDocument(firstId, 'catalog_admin'),
      adminDocument(secondId, 'catalog_admin')
    ]);
    const source = createBootstrapDataSource(harness.database);

    const outcomes = await Promise.all([
      source.promoteBootstrapAdmin(firstId, 1_730_000_000_001),
      source.promoteBootstrapAdmin(secondId, 1_730_000_000_002)
    ]);

    expect(harness.state.firstWindowArrivals).toBe(2);
    expect(outcomes.sort()).toEqual(['claim_conflict', 'promoted']);
    const claim = harness.documents.get('system_meta/bootstrap_admin');
    expect(claim?.adminId).toMatch(/^[a-f0-9]{64}$/);
    const enabledSuperAdmins = [firstId, secondId].filter(
      (id) => harness.documents.get(`admins/${id}`)?.role === 'super_admin'
    );
    expect(enabledSuperAdmins).toEqual([claim?.adminId]);
  });

  it('rejects invalid promotion inputs before opening a transaction', async () => {
    const harness = promotionTransactionDatabase(adminDocument(adminId, 'catalog_admin'));
    const source = createBootstrapDataSource(harness.database);

    await expect(source.promoteBootstrapAdmin('client-value', 1_730_000_000_000))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(source.promoteBootstrapAdmin(adminId, -1))
      .rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(harness.state.commits).toBe(0);
    expect(harness.state.rollbacks).toBe(0);
  });

  it('rolls back the environment write when the migration write fails', async () => {
    const harness = rollbackOnSecondWriteDatabase();
    const source = createBootstrapDataSource(harness.database);
    const timestamp = 1_720_000_000_000;

    await expect(source.recordSchemaVersion(
      { _id: 'environment', kind: 'test', schemaVersion: SCHEMA_VERSION, updatedAt: timestamp },
      {
        _id: `migration:${SCHEMA_VERSION}`,
        version: SCHEMA_VERSION,
        manifestHash: DATABASE_MANIFEST_HASH,
        environmentKind: 'test',
        executedByAdminId: adminId,
        createdAt: timestamp
      }
    )).rejects.toMatchObject({ code: 'UNAVAILABLE' });

    expect(harness.state.setAttempts).toBe(2);
    expect(harness.state.rollbacks).toBe(1);
    expect(harness.committed).toEqual([]);
  });
});

const bootstrapEnvironmentKeys = [
  'APP_ENV_KIND',
  'ALLOW_ADMIN_BOOTSTRAP',
  'BOOTSTRAP_ADMIN_OPENIDS',
  'ALLOW_DATABASE_BOOTSTRAP'
] as const;

const originalBootstrapEnvironment = Object.fromEntries(
  bootstrapEnvironmentKeys.map((key) => [key, process.env[key]])
) as Record<typeof bootstrapEnvironmentKeys[number], string | undefined>;

function setServerBootstrapEnvironment(values: Record<string, string | undefined>): void {
  for (const key of bootstrapEnvironmentKeys) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterAll(() => {
  setServerBootstrapEnvironment(originalBootstrapEnvironment);
});

describe('database bootstrap cloud entrypoint', () => {
  let indexHarness: DatabaseHarness;

  beforeEach(() => {
    indexHarness = databaseHarness();
    cloudHarness.setDatabase(indexHarness.database);
    cloudHarness.state.openId = bootstrapOpenId;
    cloudHarness.state.contextCalls = 0;
    setServerBootstrapEnvironment({
      APP_ENV_KIND: 'test',
      ALLOW_ADMIN_BOOTSTRAP: 'true',
      BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId,
      ALLOW_DATABASE_BOOTSTRAP: 'false'
    });
  });

  it('wires cloud.database, getWXContext and process.env into main', async () => {
    const result = await main({
      action: 'plan',
      openId: 'client-supplied-identity',
      APP_ENV_KIND: 'production',
      ALLOW_ADMIN_BOOTSTRAP: 'false',
      BOOTSTRAP_ADMIN_OPENIDS: 'client-supplied-identity'
    });

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ environmentKind: 'test', writesPerformed: false });
    expect(cloudHarness.state.initCalls).toEqual([{ env: 'current' }]);
    expect(cloudHarness.state.databaseCalls).toBe(1);
    expect(cloudHarness.state.contextCalls).toBe(1);
    expect(indexHarness.calls.collections.length).toBeGreaterThan(0);
    expect(indexHarness.calls.sets).toEqual([]);
  });

  it.each([
    {
      label: 'client identity',
      serverOpenId: 'unlisted-server-identity',
      serverEnvironment: {
        APP_ENV_KIND: 'test',
        ALLOW_ADMIN_BOOTSTRAP: 'true',
        BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId,
        ALLOW_DATABASE_BOOTSTRAP: 'true'
      }
    },
    {
      label: 'client write gates',
      serverOpenId: bootstrapOpenId,
      serverEnvironment: {
        APP_ENV_KIND: 'test',
        ALLOW_ADMIN_BOOTSTRAP: 'false',
        BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId,
        ALLOW_DATABASE_BOOTSTRAP: 'false'
      }
    }
  ])('does not let $label override server identity or gates', async ({ serverOpenId, serverEnvironment }) => {
    cloudHarness.state.openId = serverOpenId;
    setServerBootstrapEnvironment(serverEnvironment);

    const result = await main({
      action: 'applyCollections',
      dryRun: false,
      openId: bootstrapOpenId,
      APP_ENV_KIND: 'test',
      ALLOW_ADMIN_BOOTSTRAP: 'true',
      BOOTSTRAP_ADMIN_OPENIDS: bootstrapOpenId,
      ALLOW_DATABASE_BOOTSTRAP: 'true'
    });

    expect(result.error?.code).toBe('FORBIDDEN');
    expect(cloudHarness.state.contextCalls).toBe(1);
    expect(indexHarness.calls.creates).toEqual([]);
    expect(indexHarness.calls.sets).toEqual([]);
  });
});

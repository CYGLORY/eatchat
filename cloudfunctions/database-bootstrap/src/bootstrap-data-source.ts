import { parseAdminDocument, type StoredAdminDocument } from '../../shared/admin-documents';
import {
  createCollectionNamespace,
  type CollectionNamespace,
  type LogicalCollectionName
} from '../../shared/collection-namespace';
import { CloudFunctionError } from '../../shared/errors';
import {
  parseMigratableSystemEnvironmentMeta,
  parseSystemEnvironmentMeta,
  parseSystemMigrationRecord,
  type SystemEnvironmentMeta,
  type SystemMigrationRecord
} from '../../shared/system-documents';

export type CollectionInspection = 'present' | 'missing' | 'unavailable';

export type BootstrapAdminPromotionOutcome =
  | 'promoted'
  | 'already_promoted'
  | 'claim_conflict';

export interface BootstrapDataSource {
  inspectCollection(name: LogicalCollectionName): Promise<CollectionInspection>;
  createCollection(name: LogicalCollectionName): Promise<void>;
  getAdmin(id: string): Promise<StoredAdminDocument | null>;
  hasEnabledSuperAdmin(): Promise<boolean>;
  getEnabledSuperAdminIds(): Promise<string[]>;
  claimBootstrapAdmin(value: StoredAdminDocument): Promise<'created' | 'admin_exists' | 'super_admin_exists'>;
  promoteBootstrapAdmin(adminId: string, now: number): Promise<BootstrapAdminPromotionOutcome>;
  readEnvironmentMeta(): Promise<SystemEnvironmentMeta | null>;
  recordSchemaVersion(environment: SystemEnvironmentMeta, migration: SystemMigrationRecord): Promise<void>;
}

export interface BootstrapQuery {
  where(condition: Record<string, unknown>): BootstrapQuery;
  limit(value: number): BootstrapQuery;
  get(): Promise<unknown>;
  add(value: { data: Record<string, unknown> }): Promise<unknown>;
  doc(id: string): {
    get(): Promise<unknown>;
    set(value: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export interface BootstrapTransaction {
  collection(name: string): BootstrapQuery;
}

export interface BootstrapDatabase extends BootstrapTransaction {
  createCollection(name: string): Promise<unknown>;
  runTransaction<T>(
    run: (transaction: BootstrapTransaction) => Promise<T>,
    retry?: number
  ): Promise<T>;
}

const COLLECTION_NOT_FOUND_ERR_CODE = -502005;
const BOOTSTRAP_ADMIN_CLAIM_ID = 'bootstrap_admin';

interface BootstrapAdminClaim {
  _id: typeof BOOTSTRAP_ADMIN_CLAIM_ID;
  adminId: string;
  createdAt: number;
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '数据库初始化服务暂时不可用');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isMissingCollectionError(error: unknown): boolean {
  if ((typeof error !== 'object' && typeof error !== 'function') || error === null) return false;
  const descriptor = Object.getOwnPropertyDescriptor(error, 'errCode');
  return descriptor !== undefined
    && 'value' in descriptor
    && descriptor.value === COLLECTION_NOT_FOUND_ERR_CODE;
}

function readQueryData(value: unknown, maximumItems: number): unknown[] {
  if (!isPlainRecord(value) || value.errMsg !== 'collection.get:ok' || !Array.isArray(value.data)) {
    throw unavailable();
  }
  if (value.data.length > maximumItems) throw unavailable();
  return value.data;
}

function readDocumentData(value: unknown): unknown {
  if (!isPlainRecord(value)
    || value.errMsg !== 'document.get:ok'
    || !Object.prototype.hasOwnProperty.call(value, 'data')) {
    throw unavailable();
  }
  return value.data;
}

function isCreateCollectionResult(value: unknown): boolean {
  if (!isPlainRecord(value) || value.errMsg !== 'createCollection:ok') return false;
  return value.requestId === undefined || typeof value.requestId === 'string';
}

function isSetResult(value: unknown, id: string): boolean {
  if (!isPlainRecord(value) || value._id !== id || value.errMsg !== 'document.set:ok') return false;
  const stats = value.stats;
  return isPlainRecord(stats)
    && isNonNegativeInteger(stats.created)
    && isNonNegativeInteger(stats.updated);
}

function isAddResult(value: unknown, id: string): boolean {
  return isPlainRecord(value)
    && value._id === id
    && value.errMsg === 'collection.add:ok';
}

function parseBootstrapAdminClaim(value: unknown): BootstrapAdminClaim {
  if (!isPlainRecord(value)
    || value._id !== BOOTSTRAP_ADMIN_CLAIM_ID
    || typeof value.adminId !== 'string'
    || !/^[a-f0-9]{64}$/.test(value.adminId)
    || typeof value.createdAt !== 'number'
    || !Number.isSafeInteger(value.createdAt)
    || value.createdAt < 0) {
    throw unavailable();
  }
  return {
    _id: BOOTSTRAP_ADMIN_CLAIM_ID,
    adminId: value.adminId,
    createdAt: value.createdAt
  };
}

function withoutId(value: Record<string, unknown>): Record<string, unknown> {
  const data = { ...value };
  delete data._id;
  return data;
}

async function readDocuments(
  database: BootstrapTransaction,
  collection: string,
  condition: Record<string, unknown>,
  limit: number
): Promise<unknown[]> {
  const result = await database.collection(collection).where(condition).limit(limit).get();
  return readQueryData(result, limit);
}

async function writeDocument(
  database: BootstrapTransaction,
  collection: string,
  id: string,
  value: Record<string, unknown>
): Promise<void> {
  const result = await database.collection(collection).doc(id).set({ data: withoutId(value) });
  if (!isSetResult(result, id)) throw unavailable();
}

async function updateExistingDocument(
  database: BootstrapTransaction,
  collection: string,
  id: string,
  value: Record<string, unknown>
): Promise<void> {
  const result = await database.collection(collection).doc(id).set({ data: withoutId(value) });
  if (!isPlainRecord(result)
    || result._id !== id
    || result.errMsg !== 'document.set:ok'
    || !isPlainRecord(result.stats)
    || result.stats.created !== 0
    || result.stats.updated !== 1) {
    throw unavailable();
  }
}

async function addDocument(
  database: BootstrapTransaction,
  collection: string,
  id: string,
  value: Record<string, unknown>
): Promise<void> {
  const result = await database.collection(collection).add({ data: value });
  if (!isAddResult(result, id)) throw unavailable();
}

async function readBootstrapAdminClaim(
  database: BootstrapTransaction,
  systemMetaCollection: string
): Promise<BootstrapAdminClaim> {
  const result = await database.collection(systemMetaCollection).doc(BOOTSTRAP_ADMIN_CLAIM_ID).get();
  return parseBootstrapAdminClaim(readDocumentData(result));
}

export function createBootstrapDataSource(
  database: BootstrapDatabase,
  namespace: CollectionNamespace = createCollectionNamespace('production')
): BootstrapDataSource {
  const adminCollection = namespace.collection('admins');
  const systemMetaCollection = namespace.collection('system_meta');
  return {
    async inspectCollection(name) {
      try {
        const result = await database.collection(namespace.collection(name)).limit(1).get();
        readQueryData(result, 1);
        return 'present';
      } catch (error) {
        if (isMissingCollectionError(error)) return 'missing';
        throw unavailable();
      }
    },

    async createCollection(name) {
      try {
        const result = await database.createCollection(namespace.collection(name));
        if (!isCreateCollectionResult(result)) throw unavailable();
      } catch {
        throw unavailable();
      }
    },

    async getAdmin(id) {
      try {
        const documents = await readDocuments(database, adminCollection, { _id: id }, 2);
        if (documents.length === 0) return null;
        if (documents.length !== 1) throw unavailable();
        return parseAdminDocument(documents[0]);
      } catch (error) {
        if (isMissingCollectionError(error)) return null;
        throw unavailable();
      }
    },

    async hasEnabledSuperAdmin() {
      try {
        const documents = await readDocuments(
          database,
          adminCollection,
          { role: 'super_admin', status: 'enabled' },
          1
        );
        if (documents.length === 0) return false;
        const admin = parseAdminDocument(documents[0]);
        return admin.role === 'super_admin' && admin.status === 'enabled';
      } catch (error) {
        if (isMissingCollectionError(error)) return false;
        throw unavailable();
      }
    },

    async getEnabledSuperAdminIds() {
      try {
        const documents = await readDocuments(
          database,
          adminCollection,
          { role: 'super_admin', status: 'enabled' },
          2
        );
        return documents.map((value) => {
          const admin = parseAdminDocument(value);
          if (admin.role !== 'super_admin' || admin.status !== 'enabled') throw unavailable();
          return admin._id;
        });
      } catch {
        throw unavailable();
      }
    },

    async claimBootstrapAdmin(value) {
      let admin: StoredAdminDocument;
      try {
        admin = parseAdminDocument(value);
        if (
          !/^[a-f0-9]{64}$/.test(admin._id)
          || admin.createdByAdminId !== admin._id
          || admin.role !== 'super_admin'
          || admin.status !== 'enabled'
        ) {
          throw unavailable();
        }
      } catch {
        throw unavailable();
      }

      const claim = parseBootstrapAdminClaim({
        _id: BOOTSTRAP_ADMIN_CLAIM_ID,
        adminId: admin._id,
        createdAt: admin.createdAt
      });
      try {
        const result = await database.runTransaction(async (transaction) => {
          await addDocument(
            transaction,
            systemMetaCollection,
            claim._id,
            claim as unknown as Record<string, unknown>
          );
          await addDocument(
            transaction,
            adminCollection,
            admin._id,
            admin as unknown as Record<string, unknown>
          );
          return 'created' as const;
        });

        if (result !== 'created') throw unavailable();
        return result;
      } catch {
        try {
          await readBootstrapAdminClaim(database, systemMetaCollection);
          return 'super_admin_exists';
        } catch {
          try {
            const currentAdmins = await readDocuments(database, adminCollection, { _id: admin._id }, 2);
            if (currentAdmins.length === 1) {
              parseAdminDocument(currentAdmins[0]);
              return 'admin_exists';
            }
          } catch {
            // The fixed claim and admin reads are only safe result mapping after a failed transaction.
          }
          throw unavailable();
        }
      }
    },

    async promoteBootstrapAdmin(adminId, now) {
      if (!/^[a-f0-9]{64}$/.test(adminId)
        || !Number.isSafeInteger(now)
        || now < 0) {
        throw unavailable();
      }

      try {
        const outcome = await database.runTransaction(async (transaction) => {
          const current = parseAdminDocument(readDocumentData(
            await transaction.collection(adminCollection).doc(adminId).get()
          ));
          if (current._id !== adminId || current.status !== 'enabled') {
            return 'claim_conflict' as const;
          }

          if (current.role === 'super_admin') {
            const claim = await readBootstrapAdminClaim(transaction, systemMetaCollection);
            return claim.adminId === adminId
              ? 'already_promoted' as const
              : 'claim_conflict' as const;
          }
          if (current.role !== 'catalog_admin') return 'claim_conflict' as const;

          const claim = parseBootstrapAdminClaim({
            _id: BOOTSTRAP_ADMIN_CLAIM_ID,
            adminId,
            createdAt: now
          });
          await addDocument(
            transaction,
            systemMetaCollection,
            claim._id,
            claim as unknown as Record<string, unknown>
          );
          const promoted = parseAdminDocument({ ...current, role: 'super_admin', updatedAt: now });
          await updateExistingDocument(
            transaction,
            adminCollection,
            adminId,
            promoted as unknown as Record<string, unknown>
          );
          return 'promoted' as const;
        });

        if (outcome !== 'promoted'
          && outcome !== 'already_promoted'
          && outcome !== 'claim_conflict') {
          throw unavailable();
        }
        return outcome;
      } catch {
        try {
          const claim = await readBootstrapAdminClaim(database, systemMetaCollection);
          if (claim.adminId !== adminId) return 'claim_conflict';
          const documents = await readDocuments(database, adminCollection, { _id: adminId }, 2);
          if (documents.length !== 1) return 'claim_conflict';
          const current = parseAdminDocument(documents[0]);
          return current.role === 'super_admin' && current.status === 'enabled'
            ? 'already_promoted'
            : 'claim_conflict';
        } catch {
          throw unavailable();
        }
      }
    },

    async readEnvironmentMeta() {
      try {
        const documents = await readDocuments(database, systemMetaCollection, { _id: 'environment' }, 2);
        if (documents.length === 0) return null;
        if (documents.length !== 1) throw unavailable();
        return parseMigratableSystemEnvironmentMeta(documents[0]);
      } catch (error) {
        if (isMissingCollectionError(error)) return null;
        throw unavailable();
      }
    },

    async recordSchemaVersion(environment, migration) {
      try {
        const metadata = parseSystemEnvironmentMeta(environment);
        const migrationRecord = parseSystemMigrationRecord(migration);
        const result = await database.runTransaction(async (transaction) => {
          await writeDocument(
            transaction,
            systemMetaCollection,
            metadata._id,
            metadata as unknown as Record<string, unknown>
          );
          await writeDocument(
            transaction,
            systemMetaCollection,
            migrationRecord._id,
            migrationRecord as unknown as Record<string, unknown>
          );
          return 'recorded' as const;
        });

        if (result !== 'recorded') throw unavailable();
      } catch {
        throw unavailable();
      }
    }
  };
}

import { FieldPath, type Firestore, type Query, type WhereFilterOp } from 'firebase-admin/firestore';
import type {
  AuditLogRecord,
  BookingRequestRecord,
  DestinationRecord,
  ExperienceRecord,
  IdempotencyEntry,
  IntegrationConfigRecord,
  ItineraryRecord,
  NotificationRecord,
  OrganisationMemberRecord,
  ProviderRecord,
  SupportPiiGrantRecord,
  SupportTicketRecord,
  TravellerProfileRecord,
  TripRecord,
  UserRecord,
} from '../../shared/types/api';
import type {
  ContentCategoryRecord,
  InformationArticleRecord,
  InformationAuditLogRecord,
  InformationLinkCheckRecord,
  InformationMaintenanceTaskRecord,
  InformationReviewRecord,
  InformationVersionRecord,
  OfficialSourceRecord,
} from '../../shared/types/infoCms';
import { PAGINATION_DEFAULTS } from '../../shared/constants';
import { ServiceUnavailableError } from '../config/errors';
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  type CursorScalar,
} from '../utils/sanitize';

export type CollectionName =
  | 'users'
  | 'travellerProfiles'
  | 'trips'
  | 'itineraries'
  | 'destinations'
  | 'providers'
  | 'experiences'
  | 'organisationMembers'
  | 'bookings'
  | 'supportTickets'
  | 'notifications'
  | 'auditLogs'
  | 'idempotencyKeys'
  | 'integrationConfigs'
  | 'supportPiiGrants'
  | 'informationArticles'
  | 'officialSources'
  | 'informationReviews'
  | 'informationVersions'
  | 'informationAuditLogs'
  | 'contentCategories'
  | 'informationMaintenanceTasks'
  | 'informationLinkChecks';

export interface CollectionTypeMap {
  users: UserRecord;
  travellerProfiles: TravellerProfileRecord;
  trips: TripRecord;
  itineraries: ItineraryRecord;
  destinations: DestinationRecord;
  providers: ProviderRecord;
  experiences: ExperienceRecord;
  organisationMembers: OrganisationMemberRecord;
  bookings: BookingRequestRecord;
  supportTickets: SupportTicketRecord;
  notifications: NotificationRecord;
  auditLogs: AuditLogRecord;
  idempotencyKeys: IdempotencyEntry;
  integrationConfigs: IntegrationConfigRecord;
  supportPiiGrants: SupportPiiGrantRecord;
  informationArticles: InformationArticleRecord;
  officialSources: OfficialSourceRecord;
  informationReviews: InformationReviewRecord;
  informationVersions: InformationVersionRecord;
  informationAuditLogs: InformationAuditLogRecord;
  contentCategories: ContentCategoryRecord;
  informationMaintenanceTasks: InformationMaintenanceTaskRecord;
  informationLinkChecks: InformationLinkCheckRecord;
}

export type StoreFilterOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains';

export interface StoreFilter {
  field: string;
  op: StoreFilterOp;
  value: CursorScalar | ReadonlyArray<string | number | boolean>;
}

export interface StoreOrderBy {
  field: string;
  direction: 'asc' | 'desc';
}

export interface StoreQueryOptions {
  filters?: ReadonlyArray<StoreFilter>;
  orderBy?: ReadonlyArray<StoreOrderBy>;
  limit?: number;
  cursor?: string;
}

export interface StorePage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface DataStore {
  readonly kind: 'firestore' | 'memory' | 'unconfigured';
  get<K extends CollectionName>(collection: K, id: string): Promise<CollectionTypeMap[K] | null>;
  set<K extends CollectionName>(collection: K, id: string, value: CollectionTypeMap[K]): Promise<void>;
  /**
   * Field-scoped, indexed query with strict limit clamping (1..50) and opaque keyset cursor pagination.
   */
  query<K extends CollectionName>(
    collection: K,
    options?: StoreQueryOptions
  ): Promise<StorePage<CollectionTypeMap[K]>>;
  /**
   * Server-side aggregation count using index entries only (zero document body reads on Firestore).
   */
  count<K extends CollectionName>(
    collection: K,
    filters?: ReadonlyArray<StoreFilter>
  ): Promise<number>;
  /**
   * @deprecated Retained exclusively for legacy test-harness assertions.
   * Never call list() from Express routers or services — use query() or count().
   */
  list<K extends CollectionName>(collection: K, limit?: number): Promise<CollectionTypeMap[K][]>;
  delete<K extends CollectionName>(collection: K, id: string): Promise<void>;
  /**
   * Executes a callback atomically so multi-document writes (e.g., article update + immutable version snapshot)
   * commit together or roll back cleanly on error.
   */
  runTransaction<T>(fn: (tx: DataStore) => Promise<T>): Promise<T>;
}

function clampQueryLimit(limit?: number): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit)
    ? Math.trunc(limit)
    : PAGINATION_DEFAULTS.DEFAULT_LIMIT;
  return Math.min(Math.max(raw, PAGINATION_DEFAULTS.MIN_LIMIT), PAGINATION_DEFAULTS.MAX_LIMIT);
}

function toCursorScalar(value: unknown): CursorScalar {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  return value === undefined ? null : String(value);
}

function compareScalars(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

function matchesFilter(doc: Record<string, unknown>, filter: StoreFilter): boolean {
  const actual = doc[filter.field];
  if (filter.op === 'in') {
    return Array.isArray(filter.value) && filter.value.includes(actual as never);
  }
  if (filter.op === 'array-contains') {
    return Array.isArray(actual) && actual.includes(filter.value as never);
  }
  switch (filter.op) {
    case '==':
      return actual === filter.value;
    case '!=':
      return actual !== filter.value;
    case '<':
      if (actual === undefined || actual === null) return false;
      return compareScalars(actual, filter.value) < 0;
    case '<=':
      if (actual === undefined || actual === null) return false;
      return compareScalars(actual, filter.value) <= 0;
    case '>':
      if (actual === undefined || actual === null) return false;
      return compareScalars(actual, filter.value) > 0;
    case '>=':
      if (actual === undefined || actual === null) return false;
      return compareScalars(actual, filter.value) >= 0;
    default:
      return false;
  }
}

/**
 * Production Firestore Admin SDK adapter for trusted Cloud Run / user-owned GCP environments.
 * Uses Application Default Credentials with explicit database ID.
 */
export class FirestoreDataStore implements DataStore {
  public readonly kind = 'firestore' as const;
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  async get<K extends CollectionName>(
    collection: K,
    id: string
  ): Promise<CollectionTypeMap[K] | null> {
    const snap = await this.db.collection(collection).doc(id).get();
    return snap.exists ? (snap.data() as CollectionTypeMap[K]) : null;
  }

  async set<K extends CollectionName>(
    collection: K,
    id: string,
    value: CollectionTypeMap[K]
  ): Promise<void> {
    await this.db.collection(collection).doc(id).set(value);
  }

  async query<K extends CollectionName>(
    collection: K,
    options: StoreQueryOptions = {}
  ): Promise<StorePage<CollectionTypeMap[K]>> {
    const limit = clampQueryLimit(options.limit);
    const primaryOrder = options.orderBy && options.orderBy.length > 0
      ? options.orderBy
      : [];
    const cursorSortField = primaryOrder[0]?.field ?? '__name__';
    const cursorSortOrder: 'asc' | 'desc' = primaryOrder[0]?.direction ?? 'asc';

    const decodedCursor = options.cursor
      ? decodeKeysetCursor(options.cursor, cursorSortField, cursorSortOrder)
      : null;

    let q: Query = this.db.collection(collection);

    if (options.filters) {
      for (const filter of options.filters) {
        q = q.where(filter.field, filter.op as WhereFilterOp, filter.value);
      }
    }

    for (const order of primaryOrder) {
      q = q.orderBy(order.field, order.direction);
    }
    // Always append deterministic documentId tie-breaker matching the primary sort direction
    q = q.orderBy(FieldPath.documentId(), cursorSortOrder);

    if (decodedCursor) {
      const startValues =
        primaryOrder.length > 0
          ? [...decodedCursor.v.slice(0, primaryOrder.length), decodedCursor.id]
          : [decodedCursor.id];
      q = q.startAfter(...startValues);
    }

    // Over-fetch by 1 to compute hasMore accurately without counting or scanning the full collection
    const snap = await q.limit(limit + 1).get();
    const docs = snap.docs;
    const hasMore = docs.length > limit;
    const pageDocs = hasMore ? docs.slice(0, limit) : docs;
    const items = pageDocs.map((doc) => doc.data() as CollectionTypeMap[K]);

    let nextCursor: string | null = null;
    if (hasMore && pageDocs.length > 0) {
      const lastDoc = pageDocs[pageDocs.length - 1];
      const lastData = lastDoc.data() as Record<string, unknown>;
      const sortValues =
        primaryOrder.length > 0
          ? primaryOrder.map((o) => toCursorScalar(lastData[o.field]))
          : [lastDoc.id];
      nextCursor = encodeKeysetCursor({
        v: sortValues,
        id: lastDoc.id,
        f: cursorSortField,
        d: cursorSortOrder,
      });
    }

    return { items, nextCursor, hasMore };
  }

  async count<K extends CollectionName>(
    collection: K,
    filters?: ReadonlyArray<StoreFilter>
  ): Promise<number> {
    let q: Query = this.db.collection(collection);
    if (filters) {
      for (const filter of filters) {
        q = q.where(filter.field, filter.op as WhereFilterOp, filter.value);
      }
    }
    const aggSnap = await q.count().get();
    return Number(aggSnap.data().count ?? 0);
  }

  async list<K extends CollectionName>(
    collection: K,
    limit = 200
  ): Promise<CollectionTypeMap[K][]> {
    const bounded = Math.min(Math.max(limit, 1), 200);
    const snap = await this.db.collection(collection).limit(bounded).get();
    return snap.docs.map((doc) => doc.data() as CollectionTypeMap[K]);
  }

  async delete<K extends CollectionName>(collection: K, id: string): Promise<void> {
    await this.db.collection(collection).doc(id).delete();
  }

  async runTransaction<T>(fn: (tx: DataStore) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (fsTx) => {
      const txAdapter: DataStore = {
        kind: 'firestore',
        get: async <K extends CollectionName>(collection: K, id: string) => {
          const snap = await fsTx.get(this.db.collection(collection).doc(id));
          return snap.exists ? (snap.data() as CollectionTypeMap[K]) : null;
        },
        set: async <K extends CollectionName>(
          collection: K,
          id: string,
          value: CollectionTypeMap[K]
        ) => {
          fsTx.set(this.db.collection(collection).doc(id), value);
        },
        delete: async <K extends CollectionName>(collection: K, id: string) => {
          fsTx.delete(this.db.collection(collection).doc(id));
        },
        query: (collection, options) => this.query(collection, options),
        count: (collection, filters) => this.count(collection, filters),
        list: (collection, limit) => this.list(collection, limit),
        runTransaction: (nestedFn) => nestedFn(txAdapter),
      };
      return fn(txAdapter);
    });
  }
}

/**
 * Fail-closed adapter returned when server-side Firestore is not configured.
 * Prevents silently falling back to insecure in-memory data in production.
 */
export class UnconfiguredDataStore implements DataStore {
  public readonly kind = 'unconfigured' as const;

  private fail(): never {
    throw new ServiceUnavailableError(
      'Server-side Firestore operations are disabled in this runtime. Use the client-side Firebase SDK with Firestore Security Rules for user-scoped data; privileged backend operations require a dedicated trusted production backend.'
    );
  }

  async get<K extends CollectionName>(_c: K, _id: string): Promise<CollectionTypeMap[K] | null> {
    this.fail();
  }

  async set<K extends CollectionName>(_c: K, _id: string, _v: CollectionTypeMap[K]): Promise<void> {
    this.fail();
  }

  async query<K extends CollectionName>(
    _c: K,
    _options?: StoreQueryOptions
  ): Promise<StorePage<CollectionTypeMap[K]>> {
    this.fail();
  }

  async count<K extends CollectionName>(
    _c: K,
    _filters?: ReadonlyArray<StoreFilter>
  ): Promise<number> {
    this.fail();
  }

  async list<K extends CollectionName>(_c: K, _limit?: number): Promise<CollectionTypeMap[K][]> {
    this.fail();
  }

  async delete<K extends CollectionName>(_c: K, _id: string): Promise<void> {
    this.fail();
  }

  async runTransaction<T>(_fn: (tx: DataStore) => Promise<T>): Promise<T> {
    this.fail();
  }
}

/**
 * Deterministic in-memory adapter used exclusively by automated tests.
 * Mirrors Firestore's exact filter semantics, deterministic tie-breaker sorting,
 * strict limit clamping, keyset cursor pagination, and aggregation counts.
 */
export class InMemoryTestDataStore implements DataStore {
  public readonly kind = 'memory' as const;
  private readonly tables = new Map<CollectionName, Map<string, unknown>>();
  /** Optional read counter used by scalability regression tests to assert bounded reads. */
  public readMetrics: { queryCalls: number; countCalls: number; listCalls: number; docsReturned: number } = {
    queryCalls: 0,
    countCalls: 0,
    listCalls: 0,
    docsReturned: 0,
  };

  public resetReadMetrics(): void {
    this.readMetrics = { queryCalls: 0, countCalls: 0, listCalls: 0, docsReturned: 0 };
  }

  private table(collection: CollectionName): Map<string, unknown> {
    let t = this.tables.get(collection);
    if (!t) {
      t = new Map<string, unknown>();
      this.tables.set(collection, t);
    }
    return t;
  }

  async get<K extends CollectionName>(
    collection: K,
    id: string
  ): Promise<CollectionTypeMap[K] | null> {
    const val = this.table(collection).get(id);
    return val ? (structuredClone(val) as CollectionTypeMap[K]) : null;
  }

  async set<K extends CollectionName>(
    collection: K,
    id: string,
    value: CollectionTypeMap[K]
  ): Promise<void> {
    this.table(collection).set(id, structuredClone(value));
  }

  async query<K extends CollectionName>(
    collection: K,
    options: StoreQueryOptions = {}
  ): Promise<StorePage<CollectionTypeMap[K]>> {
    this.readMetrics.queryCalls += 1;
    const limit = clampQueryLimit(options.limit);
    const primaryOrder = options.orderBy && options.orderBy.length > 0
      ? options.orderBy
      : [];
    const cursorSortField = primaryOrder[0]?.field ?? '__name__';
    const cursorSortOrder: 'asc' | 'desc' = primaryOrder[0]?.direction ?? 'asc';

    const decodedCursor = options.cursor
      ? decodeKeysetCursor(options.cursor, cursorSortField, cursorSortOrder)
      : null;

    const entries = Array.from(this.table(collection).entries())
      .map(([id, data]) => ({ id, data: data as Record<string, unknown> }))
      .filter((entry) =>
        !options.filters || options.filters.every((f) => matchesFilter(entry.data, f))
      );

    entries.sort((a, b) => {
      for (const order of primaryOrder) {
        const cmp = compareScalars(a.data[order.field], b.data[order.field]);
        if (cmp !== 0) return order.direction === 'asc' ? cmp : -cmp;
      }
      const idCmp = a.id.localeCompare(b.id);
      return cursorSortOrder === 'asc' ? idCmp : -idCmp;
    });

    const afterCursor = decodedCursor
      ? entries.filter((entry) => {
          for (let i = 0; i < primaryOrder.length; i += 1) {
            const order = primaryOrder[i];
            const cmp = compareScalars(entry.data[order.field], decodedCursor.v[i]);
            if (cmp !== 0) {
              return order.direction === 'asc' ? cmp > 0 : cmp < 0;
            }
          }
          const idCmp = entry.id.localeCompare(decodedCursor.id);
          return cursorSortOrder === 'asc' ? idCmp > 0 : idCmp < 0;
        })
      : entries;

    const hasMore = afterCursor.length > limit;
    const pageEntries = hasMore ? afterCursor.slice(0, limit) : afterCursor;
    this.readMetrics.docsReturned += pageEntries.length;

    const items = pageEntries.map(
      (entry) => structuredClone(entry.data) as unknown as CollectionTypeMap[K]
    );
    let nextCursor: string | null = null;
    if (hasMore && pageEntries.length > 0) {
      const last = pageEntries[pageEntries.length - 1];
      const sortValues =
        primaryOrder.length > 0
          ? primaryOrder.map((o) => toCursorScalar(last.data[o.field]))
          : [last.id];
      nextCursor = encodeKeysetCursor({
        v: sortValues,
        id: last.id,
        f: cursorSortField,
        d: cursorSortOrder,
      });
    }

    return { items, nextCursor, hasMore };
  }

  async count<K extends CollectionName>(
    collection: K,
    filters?: ReadonlyArray<StoreFilter>
  ): Promise<number> {
    this.readMetrics.countCalls += 1;
    let total = 0;
    for (const value of this.table(collection).values()) {
      const doc = value as Record<string, unknown>;
      if (!filters || filters.every((f) => matchesFilter(doc, f))) {
        total += 1;
      }
    }
    return total;
  }

  async list<K extends CollectionName>(
    collection: K,
    limit = 200
  ): Promise<CollectionTypeMap[K][]> {
    this.readMetrics.listCalls += 1;
    const items = Array.from(this.table(collection).values()).slice(0, Math.min(limit, 200));
    this.readMetrics.docsReturned += items.length;
    return items.map((v) => structuredClone(v) as CollectionTypeMap[K]);
  }

  async delete<K extends CollectionName>(collection: K, id: string): Promise<void> {
    this.table(collection).delete(id);
  }

  async runTransaction<T>(fn: (tx: DataStore) => Promise<T>): Promise<T> {
    const backup = new Map<CollectionName, Map<string, unknown>>();
    for (const [col, tbl] of this.tables.entries()) {
      const copy = new Map<string, unknown>();
      for (const [id, val] of tbl.entries()) {
        copy.set(id, structuredClone(val));
      }
      backup.set(col, copy);
    }
    try {
      return await fn(this);
    } catch (err) {
      this.tables.clear();
      for (const [col, tbl] of backup.entries()) {
        this.tables.set(col, tbl);
      }
      throw err;
    }
  }
}

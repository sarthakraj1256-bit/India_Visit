import type { Firestore } from 'firebase-admin/firestore';
import type {
  AuditLogRecord,
  BookingRequestRecord,
  DestinationRecord,
  ExperienceRecord,
  IdempotencyEntry,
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
import { ServiceUnavailableError } from '../config/errors';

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
  | 'supportPiiGrants';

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
  supportPiiGrants: SupportPiiGrantRecord;
}

export interface DataStore {
  readonly kind: 'firestore' | 'memory' | 'unconfigured';
  get<K extends CollectionName>(collection: K, id: string): Promise<CollectionTypeMap[K] | null>;
  set<K extends CollectionName>(collection: K, id: string, value: CollectionTypeMap[K]): Promise<void>;
  list<K extends CollectionName>(collection: K, limit?: number): Promise<CollectionTypeMap[K][]>;
  delete<K extends CollectionName>(collection: K, id: string): Promise<void>;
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

  async list<K extends CollectionName>(_c: K, _limit?: number): Promise<CollectionTypeMap[K][]> {
    this.fail();
  }

  async delete<K extends CollectionName>(_c: K, _id: string): Promise<void> {
    this.fail();
  }
}

/**
 * Deterministic in-memory adapter used exclusively by automated tests.
 */
export class InMemoryTestDataStore implements DataStore {
  public readonly kind = 'memory' as const;
  private readonly tables = new Map<CollectionName, Map<string, unknown>>();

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

  async list<K extends CollectionName>(
    collection: K,
    limit = 200
  ): Promise<CollectionTypeMap[K][]> {
    const items = Array.from(this.table(collection).values()).slice(0, Math.min(limit, 200));
    return items.map((v) => structuredClone(v) as CollectionTypeMap[K]);
  }

  async delete<K extends CollectionName>(collection: K, id: string): Promise<void> {
    this.table(collection).delete(id);
  }
}

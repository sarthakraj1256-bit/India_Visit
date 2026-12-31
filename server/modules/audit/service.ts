import type { AuditLogRecord } from '../../../shared/types/api';
import type { UserRole } from '../../../shared/rbac/roles';
import type { DataStore, StoreFilter, StorePage } from '../../repositories/store';
import { newId } from '../../utils/sanitize';

export interface AuditInput {
  actorUid: string;
  actorRole: UserRole;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'success' | 'denied' | 'failure';
  requestId: string;
  metadata?: Record<string, string | number | boolean | null>;
}

const FORBIDDEN_META_KEYS = /password|token|secret|apikey|email|phone|passport|dietary|accessibility|emergency|nationality|deactivationreason/i;

export class AuditService {
  private readonly store: DataStore;

  constructor(store: DataStore) {
    this.store = store;
  }

  async record(input: AuditInput): Promise<AuditLogRecord | null> {
    if (this.store.kind === 'unconfigured') {
      return null;
    }

    const safeMeta: Record<string, string | number | boolean | null> = {};
    if (input.metadata) {
      for (const [k, v] of Object.entries(input.metadata)) {
        if (!FORBIDDEN_META_KEYS.test(k)) {
          safeMeta[k] = v;
        }
      }
    }

    const entry: AuditLogRecord = {
      id: newId('aud'),
      actorUid: input.actorUid,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      outcome: input.outcome,
      metadata: Object.keys(safeMeta).length > 0 ? safeMeta : undefined,
      requestId: input.requestId,
      createdAt: new Date().toISOString(),
    };

    await this.store.set('auditLogs', entry.id, entry);
    return entry;
  }

  async listPaged(
    filters: {
      actorUid?: string;
      resourceType?: string;
      outcome?: 'success' | 'denied' | 'failure';
    },
    pagination: {
      limit: number;
      cursor?: string;
      sortOrder?: 'asc' | 'desc';
    }
  ): Promise<StorePage<AuditLogRecord>> {
    const queryFilters: StoreFilter[] = [];
    if (filters.actorUid) {
      queryFilters.push({ field: 'actorUid', op: '==', value: filters.actorUid });
    }
    if (filters.resourceType) {
      queryFilters.push({ field: 'resourceType', op: '==', value: filters.resourceType });
    }
    if (filters.outcome) {
      queryFilters.push({ field: 'outcome', op: '==', value: filters.outcome });
    }
    return this.store.query('auditLogs', {
      filters: queryFilters,
      orderBy: [{ field: 'createdAt', direction: pagination.sortOrder ?? 'desc' }],
      limit: pagination.limit,
      cursor: pagination.cursor,
    });
  }

  /** @deprecated Use listPaged() for cursor-paginated indexed reads. */
  async list(filters: {
    actorUid?: string;
    resourceType?: string;
    outcome?: 'success' | 'denied' | 'failure';
  }): Promise<AuditLogRecord[]> {
    const page = await this.listPaged(filters, { limit: 50, sortOrder: 'desc' });
    return page.items;
  }
}

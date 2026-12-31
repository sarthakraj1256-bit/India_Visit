import type { AuditLogRecord } from '../../../shared/types/api';
import type { UserRole } from '../../../shared/rbac/roles';
import type { DataStore } from '../../repositories/store';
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

  async list(filters: {
    actorUid?: string;
    resourceType?: string;
    outcome?: 'success' | 'denied' | 'failure';
  }): Promise<AuditLogRecord[]> {
    const all = await this.store.list('auditLogs', 200);
    return all
      .filter((log) => (!filters.actorUid || log.actorUid === filters.actorUid))
      .filter((log) => (!filters.resourceType || log.resourceType === filters.resourceType))
      .filter((log) => (!filters.outcome || log.outcome === filters.outcome))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

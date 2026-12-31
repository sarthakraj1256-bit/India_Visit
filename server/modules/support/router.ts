import { Router } from 'express';
import {
  addTicketMessageSchema,
  createTicketSchema,
  idParamSchema,
  paginationQuerySchema,
  updateTicketSchema,
} from '../../../shared/schemas';
import { TICKET_TERMINAL_STATUSES, TICKET_TRANSITIONS } from '../../../shared/constants';
import type { DataStore, StoreFilter } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ConflictError, ForbiddenError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createSupportRouter(store: DataStore, audit: AuditService): Router {
  const router = Router();

  router.get('/tickets', validateQuery(paginationQuerySchema), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
      };
      const canSeeAll =
        auth.role === 'support_agent' || auth.role === 'admin' || auth.role === 'super_admin';
      const filters: StoreFilter[] = canSeeAll
        ? []
        : [{ field: 'ownerId', op: '==', value: auth.uid }];
      const page = await store.query('supportTickets', {
        filters,
        orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
        limit: q.limit,
        cursor: q.cursor,
      });
      sendSuccess(res, 200, page.items, {
        limit: q.limit,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/tickets',
    requireVerifiedEmail(),
    requirePermission('support:create'),
    validateBody(createTicketSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const now = new Date().toISOString();
        const ticket = {
          id: newId('tkt'),
          ownerId: auth.uid,
          assignedAgentUid: null,
          subject: req.body.subject as string,
          category: req.body.category,
          priority: req.body.priority,
          status: 'open' as const,
          messages: [
            {
              id: newId('msg'),
              senderUid: auth.uid,
              senderRole: auth.role,
              body: req.body.message as string,
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        };
        await store.set('supportTickets', ticket.id, ticket);
        sendSuccess(res, 201, ticket);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tickets/:id/messages',
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(addTicketMessageSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const ticket = await store.get('supportTickets', req.params.id);
        if (!ticket) throw new NotFoundError('Support ticket not found.');
        assertOwnerOrRoles(res, ticket.ownerId, ['support_agent', 'admin', 'super_admin']);

        if (ticket.status === 'closed') {
          throw new ConflictError('Closed tickets cannot receive new replies.', 'TERMINAL_STATE_LOCKED');
        }
        const isStaff =
          auth.role === 'support_agent' || auth.role === 'admin' || auth.role === 'super_admin';
        if (TICKET_TERMINAL_STATUSES.has(ticket.status) && !isStaff) {
          throw new ConflictError('Resolved or closed tickets cannot receive new replies.', 'TERMINAL_STATE_LOCKED');
        }
        if (ticket.messages.length >= 50) {
          throw new ConflictError(
            'Maximum message limit reached for this support ticket.',
            'TICKET_MESSAGE_LIMIT_REACHED'
          );
        }

        const now = new Date().toISOString();
        const updated = {
          ...ticket,
          messages: [
            ...ticket.messages,
            {
              id: newId('msg'),
              senderUid: auth.uid,
              senderRole: auth.role,
              body: req.body.body as string,
              createdAt: now,
            },
          ],
          updatedAt: now,
        };
        await store.set('supportTickets', ticket.id, updated);
        sendSuccess(res, 201, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/tickets/:id',
    requirePermission('support:manage_any'),
    validateParams(idParamSchema),
    validateBody(updateTicketSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const ticket = await store.get('supportTickets', req.params.id);
        if (!ticket) throw new NotFoundError('Support ticket not found.');

        if (ticket.status === 'closed') {
          throw new ConflictError('Closed tickets cannot be modified.', 'TERMINAL_STATE_LOCKED');
        }

        if (auth.role === 'support_agent') {
          if (ticket.assignedAgentUid && ticket.assignedAgentUid !== auth.uid) {
            throw new ForbiddenError('Support agents cannot modify tickets assigned to another agent.');
          }
          if (
            req.body.assignedAgentUid !== undefined &&
            req.body.assignedAgentUid !== auth.uid
          ) {
            throw new ForbiddenError('Support agents may only assign tickets to themselves.');
          }
        }

        const nextStatus = (req.body.status as string | undefined) ?? ticket.status;
        if (nextStatus !== ticket.status) {
          const allowedNext = TICKET_TRANSITIONS[ticket.status] ?? [];
          if (!allowedNext.includes(nextStatus)) {
            throw new ConflictError(
              `Cannot transition ticket from ${ticket.status} to ${nextStatus}.`,
              'TERMINAL_STATE_LOCKED'
            );
          }
        }

        const updated = {
          ...ticket,
          ...(req.body.status !== undefined ? { status: req.body.status } : {}),
          ...(req.body.priority !== undefined ? { priority: req.body.priority } : {}),
          ...(req.body.assignedAgentUid !== undefined
            ? { assignedAgentUid: req.body.assignedAgentUid }
            : {}),
          ownerId: ticket.ownerId,
          createdAt: ticket.createdAt,
          updatedAt: new Date().toISOString(),
        };
        await store.set('supportTickets', ticket.id, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'support_ticket.updated',
          resourceType: 'supportTicket',
          resourceId: ticket.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { status: updated.status },
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

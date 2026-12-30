import { Router, type RequestHandler } from 'express';
import {
  createExperienceSchema,
  experienceQuerySchema,
  idParamSchema,
  publishExperienceSchema,
} from '../../../shared/schemas';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import {
  assertOrgMemberOrRoles,
  requirePermission,
  requireVerifiedEmail,
} from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { NotFoundError } from '../../config/errors';
import { newId, paginateArray, sendSuccess } from '../../utils/sanitize';

export function createExperiencesRouter(
  store: DataStore,
  audit: AuditService,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  // Public published experiences list
  router.get('/', validateQuery(experienceQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
        sortBy: 'title' | 'priceHintUsd' | 'createdAt';
        destinationId?: string;
        providerId?: string;
        category?: string;
      };
      const all = await store.list('experiences', 200);
      const filtered = all
        .filter((e) => e.status === 'published')
        .filter((e) => (!q.destinationId || e.destinationId === q.destinationId))
        .filter((e) => (!q.providerId || e.providerId === q.providerId))
        .filter((e) => (!q.category || e.category === q.category))
        .sort((a, b) => {
          const cmp =
            q.sortBy === 'title'
              ? a.title.localeCompare(b.title)
              : q.sortBy === 'priceHintUsd'
                ? a.priceHintUsd - b.priceHintUsd
                : a.createdAt.localeCompare(b.createdAt);
          return q.sortOrder === 'asc' ? cmp : -cmp;
        });
      const page = paginateArray(filtered, q.limit, q.cursor);
      sendSuccess(res, 200, page.items, {
        limit: q.limit,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  // Partner owners create drafts only within their own organisation
  router.post(
    '/',
    requireAuth,
    requireVerifiedEmail(),
    requirePermission('experiences:manage_org'),
    validateBody(createExperienceSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        assertOrgMemberOrRoles(res, req.body.providerId as string, ['admin', 'super_admin']);

        const provider = await store.get('providers', req.body.providerId as string);
        if (!provider) throw new NotFoundError('Referenced provider organisation not found.');

        const destination = await store.get('destinations', req.body.destinationId as string);
        if (!destination) throw new NotFoundError('Referenced destination not found.');

        const now = new Date().toISOString();
        const experience = {
          id: newId('exp'),
          providerId: provider.id,
          destinationId: destination.id,
          title: req.body.title as string,
          category: req.body.category,
          durationMinutes: req.body.durationMinutes as number,
          priceHintUsd: req.body.priceHintUsd as number,
          description: req.body.description as string,
          status: 'draft' as const, // Never auto-published by partner submission
          createdBy: auth.uid,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('experiences', experience.id, experience);
        sendSuccess(res, 201, experience);
      } catch (err) {
        next(err);
      }
    }
  );

  // Content editors & admins control publication status
  router.patch(
    '/:id/status',
    requireAuth,
    requirePermission('experiences:publish'),
    validateParams(idParamSchema),
    validateBody(publishExperienceSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const existing = await store.get('experiences', req.params.id);
        if (!existing) throw new NotFoundError('Experience not found.');

        const updated = {
          ...existing,
          status: req.body.status,
          updatedAt: new Date().toISOString(),
        };
        await store.set('experiences', existing.id, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'experience.status_changed',
          resourceType: 'experience',
          resourceId: existing.id,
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

import { Router, type RequestHandler } from 'express';
import {
  createProviderSchema,
  idParamSchema,
  paginationQuerySchema,
} from '../../../shared/schemas';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { assertOrgMemberOrRoles, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createProvidersRouter(
  store: DataStore,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  // Public read returns ONLY approved providers with contact email omitted
  router.get('/', validateQuery(paginationQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
      };
      const page = await store.query('providers', {
        filters: [{ field: 'verificationStatus', op: '==', value: 'approved' }],
        orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
        limit: q.limit,
        cursor: q.cursor,
      });
      const publicItems = page.items.map(({ contactEmail: _email, ...publicFields }) => publicFields);
      sendSuccess(res, 200, publicItems, {
        limit: q.limit,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  // Protected org detail view
  router.get(
    '/:id',
    requireAuth,
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const provider = await store.get('providers', req.params.id);
        if (!provider) throw new NotFoundError('Provider not found.');
        assertOrgMemberOrRoles(res, provider.id, ['support_agent', 'admin', 'super_admin']);
        sendSuccess(res, 200, provider);
      } catch (err) {
        next(err);
      }
    }
  );

  // Authenticated application to become a provider (starts strictly as 'pending')
  router.post(
    '/',
    requireAuth,
    requireVerifiedEmail(),
    validateBody(createProviderSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const now = new Date().toISOString();
        const provider = {
          id: newId('prv'),
          name: req.body.name as string,
          ownerUid: auth.uid,
          region: req.body.region as string,
          category: req.body.category,
          description: req.body.description as string,
          contactEmail: req.body.contactEmail as string,
          verificationStatus: 'pending' as const,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('providers', provider.id, provider);
        sendSuccess(res, 201, provider);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

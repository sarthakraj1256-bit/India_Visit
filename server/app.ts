import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import YAML from 'yaml';
import { API_PREFIX, API_VERSION, REQUEST_LIMITS } from '../shared/constants';
import type { AppEnv } from './config/env';
import type { Logger } from './config/logger';
import type { AccountLifecycleAdapter, TokenVerifier } from './config/firebase';
import type { ConciergeAiAdapter } from './config/gemini';
import type { DataStore } from './repositories/store';
import { createRequestIdMiddleware } from './middleware/requestId';
import { createAppCheckMiddleware, createAuthMiddleware } from './middleware/auth';
import { rejectInjectionPayload } from './middleware/validate';
import { createRateLimiters } from './middleware/rateLimit';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { AuditService } from './modules/audit/service';
import { createAuthRouter } from './modules/auth/router';
import { createUsersRouter } from './modules/users/router';
import { createTravellerProfilesRouter } from './modules/travellerProfiles/router';
import { createTripsRouter } from './modules/trips/router';
import { createItinerariesRouter } from './modules/itineraries/router';
import { createDestinationsRouter } from './modules/destinations/router';
import { createProvidersRouter } from './modules/providers/router';
import { createExperiencesRouter } from './modules/experiences/router';
import { createBookingsRouter } from './modules/bookings/router';
import { createPartnersRouter } from './modules/partners/router';
import { createSupportRouter } from './modules/support/router';
import { createNotificationsRouter } from './modules/notifications/router';
import { createConciergeRouter } from './modules/concierge/router';
import { createAdminRouter } from './modules/admin/router';
import { createInfoCmsRouter, createPublicInfoCmsRouter } from './modules/infoCms/router';
import { createSchedulerTriggerHandler } from './modules/infoCms/maintenanceRouter';
import { checkOfficialSourceUrl } from './modules/infoCms/urlHealthCheck';
import { createAuditRouter } from './modules/audit/router';
import { sendSuccess } from './utils/sanitize';

export interface AppDependencies {
  env: AppEnv;
  logger: Logger;
  store: DataStore;
  tokenVerifier: TokenVerifier;
  accountLifecycle?: AccountLifecycleAdapter;
  aiAdapter: ConciergeAiAdapter;
  rateLimitOverrides?: {
    generalMax?: number;
    bookingsMax?: number;
    conciergeMax?: number;
    adminMax?: number;
    windowMs?: number;
  };
}

export function createApiApp(deps: AppDependencies): Express {
  const { env, logger, store, tokenVerifier, aiAdapter } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(createRequestIdMiddleware(logger));

  // Security headers compatible with iframe previews (no rigid X-Frame-Options: DENY)
  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy:
        env.NODE_ENV === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                fontSrc: ["'self'", 'https://fonts.gstatic.com'],
                imgSrc: ["'self'", 'data:', 'blob:'],
                connectSrc: ["'self'"],
              },
            }
          : false,
    })
  );

  // Strict CORS allowlist — never wildcard '*' on authenticated APIs
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.allowedOrigins.includes(origin.replace(/\/$/, ''))) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Idempotency-Key',
        'X-Request-Id',
        'X-Firebase-AppCheck',
      ],
      credentials: false,
      maxAge: 600,
    })
  );

  app.use(express.json({ limit: REQUEST_LIMITS.JSON_BODY_MAX }));
  app.use(rejectInjectionPayload);

  const limiters = createRateLimiters(deps.rateLimitOverrides);
  const appCheck = createAppCheckMiddleware(env, tokenVerifier);
  const requireAuth = createAuthMiddleware(env, tokenVerifier, store);
  const auditService = new AuditService(store);

  const api = express.Router();
  api.use(limiters.general);

  // Public health & OpenAPI specification endpoints
  api.get('/health/live', (_req, res) => {
    sendSuccess(res, 200, { status: 'ok', version: API_VERSION });
  });

  api.get('/health/ready', (_req, res) => {
    const adminFirestoreEnabled = store.kind === 'firestore';
    sendSuccess(res, 200, {
      status: 'ready',
      version: API_VERSION,
      firestoreMode: adminFirestoreEnabled ? 'admin_sdk' : 'client_sdk_only',
      adminFirestoreEnabled,
      databaseConfigured: adminFirestoreEnabled,
      aiConfigured: Boolean(env.GEMINI_API_KEY),
      firebaseAuthConfigured: Boolean(env.FIREBASE_PROJECT_ID),
      appCheckEnforced: env.APP_CHECK_ENFORCED,
      privilegedMfaRequired: env.REQUIRE_PRIVILEGED_MFA,
    });
  });

  api.get('/openapi.json', (_req, res) => {
    const specPath = path.resolve(process.cwd(), 'docs/openapi/openapi.yaml');
    if (!fs.existsSync(specPath)) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'OpenAPI specification not found.',
          requestId: String(res.locals.requestId ?? 'unknown'),
        },
      });
      return;
    }
    const parsed = YAML.parse(fs.readFileSync(specPath, 'utf8'));
    res.json(parsed);
  });

  // Public catalog reads with protected mutations
  api.use('/destinations', appCheck, createDestinationsRouter(store, auditService, requireAuth));
  api.use('/providers', appCheck, createProvidersRouter(store, requireAuth));
  api.use('/experiences', appCheck, createExperiencesRouter(store, auditService, requireAuth));
  api.use('/information-centre', appCheck, createPublicInfoCmsRouter(store));

  // Protected modules (App Check + Verified Firebase ID token mandatory)
  api.use(
    '/auth',
    appCheck,
    requireAuth,
    createAuthRouter(store, auditService, deps.accountLifecycle)
  );
  api.use('/users', appCheck, requireAuth, createUsersRouter(store));
  api.use(
    '/traveller-profiles',
    appCheck,
    requireAuth,
    createTravellerProfilesRouter(store, auditService)
  );
  api.use('/trips', appCheck, requireAuth, createTripsRouter(store));
  api.use('/itineraries', appCheck, requireAuth, createItinerariesRouter(store));
  api.use(
    '/bookings',
    appCheck,
    requireAuth,
    createBookingsRouter(store, auditService, limiters.bookings)
  );
  api.use('/partners', appCheck, requireAuth, createPartnersRouter(store, auditService));
  api.use('/support', appCheck, requireAuth, createSupportRouter(store, auditService));
  api.use('/notifications', appCheck, requireAuth, createNotificationsRouter(store));
  api.use(
    '/concierge',
    appCheck,
    requireAuth,
    createConciergeRouter(aiAdapter, limiters.concierge)
  );
  api.post(
    '/admin/information-centre/scheduler/trigger',
    appCheck,
    limiters.admin,
    createSchedulerTriggerHandler(store, auditService, {
      runUrlHealthCheck: (url) => checkOfficialSourceUrl(url),
      schedulerSecret: env.CMS_SCHEDULER_SECRET,
    })
  );
  api.use(
    '/admin/information-centre',
    appCheck,
    limiters.admin,
    requireAuth,
    createInfoCmsRouter(store, auditService, {
      schedulerSecret: env.CMS_SCHEDULER_SECRET,
    })
  );
  api.use('/admin', appCheck, limiters.admin, requireAuth, createAdminRouter(store, auditService));
  api.use('/audit', appCheck, limiters.admin, requireAuth, createAuditRouter(auditService));

  api.use(notFoundHandler);

  app.use(API_PREFIX, api);
  app.use(createErrorHandler(logger));

  return app;
}

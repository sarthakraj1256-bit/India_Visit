import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadEnv } from './server/config/env';
import { createLogger } from './server/config/logger';
import {
  createAdminFirestore,
  createFirebaseAccountLifecycle,
  createFirebaseTokenVerifier,
} from './server/config/firebase';
import { createGeminiConciergeAdapter } from './server/config/gemini';
import { FirestoreDataStore, UnconfiguredDataStore } from './server/repositories/store';
import { createApiApp } from './server/app';

async function bootstrap() {
  const baseEnv = loadEnv();
  const appletConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let appletProjectId: string | undefined;
  let appletDatabaseId: string | undefined;
  if (fs.existsSync(appletConfigPath)) {
    try {
      const rawCfg = JSON.parse(fs.readFileSync(appletConfigPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (rawCfg.projectId && rawCfg.projectId !== 'remixed-project-id') {
        appletProjectId = rawCfg.projectId;
      }
      if (
        rawCfg.firestoreDatabaseId &&
        rawCfg.firestoreDatabaseId !== 'remixed-firestore-database-id'
      ) {
        appletDatabaseId = rawCfg.firestoreDatabaseId;
      }
    } catch {
      // Ignore malformed optional config file
    }
  }

  const env = {
    ...baseEnv,
    FIREBASE_PROJECT_ID: baseEnv.FIREBASE_PROJECT_ID ?? appletProjectId,
    FIREBASE_DATABASE_ID: baseEnv.FIREBASE_DATABASE_ID ?? appletDatabaseId,
  };
  const logger = createLogger(env.LOG_LEVEL);
  const tokenVerifier = createFirebaseTokenVerifier(env);
  // Keep server-side Admin SDK Firestore disabled in the AI Studio preview runtime
  // (shared sandbox principal lacks IAM permission on gen-lang-client-0966069065).
  // Only enable on a dedicated trusted production backend by setting ENABLE_ADMIN_FIRESTORE=true.
  const firestore =
    env.ENABLE_ADMIN_FIRESTORE && baseEnv.FIREBASE_PROJECT_ID
      ? createAdminFirestore(env)
      : null;
  const store = firestore ? new FirestoreDataStore(firestore) : new UnconfiguredDataStore();
  const accountLifecycle = createFirebaseAccountLifecycle(env);
  const aiAdapter = createGeminiConciergeAdapter(env);

  const app = createApiApp({
    env,
    logger,
    store,
    tokenVerifier,
    accountLifecycle,
    aiAdapter,
  });

  if (env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (indexFile.startsWith(distDir + path.sep) && fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('server_started', {
      port: env.PORT,
      env: env.NODE_ENV,
      databaseKind: store.kind,
      firebaseConfigured: Boolean(env.FIREBASE_PROJECT_ID),
      aiConfigured: Boolean(env.GEMINI_API_KEY),
    });
  });

  server.on('error', (err) => {
    logger.error('server_listen_error', {
      code: (err as NodeJS.ErrnoException).code ?? 'UNKNOWN',
      port: env.PORT,
    });
    process.exit(1);
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  process.stderr.write(`${JSON.stringify({ severity: 'CRITICAL', message: err instanceof Error ? err.message : 'Boot failure' })}\n`);
  process.exit(1);
});

import 'dotenv/config';
import type { DatabaseSync } from 'node:sqlite';
import express, { type Express } from 'express';
import { createApiRouter } from '../server/app.ts';
import { createDatabase } from '../server/db/database.ts';

let cachedApp: Express | null = null;
let cachedDb: DatabaseSync | null = null;

export function getVercelApp(): { app: Express; db: DatabaseSync } {
  if (!cachedDb) {
    cachedDb = createDatabase();
  }
  if (!cachedApp) {
    const app = express();
    app.set('trust proxy', 1);
    const apiRouter = createApiRouter(cachedDb);
    app.use('/api', apiRouter);
    app.use('/', apiRouter);
    cachedApp = app;
  }
  return { app: cachedApp, db: cachedDb };
}

function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const input = rawUrl || '/api';
  const parsed = new URL(input, 'http://localhost');
  const rewrittenPath = parsed.searchParams.get('__vercel_path');

  if (rewrittenPath !== null) {
    parsed.searchParams.delete('__vercel_path');
    const cleanSubpath = rewrittenPath.replace(/^\/+/, '');
    const base = parsed.pathname.replace(/\/+$/, '');
    const targetPath =
      base === '/api' || base === '/api/index' || base === '' || base === '/'
        ? cleanSubpath
          ? `/api/${cleanSubpath}`
          : '/api'
        : parsed.pathname;
    const qs = parsed.searchParams.toString();
    return qs ? `${targetPath}?${qs}` : targetPath;
  }

  return input;
}

export default function handler(req: express.Request, res: express.Response) {
  req.url = normalizeVercelApiUrl(req.url);
  const { app } = getVercelApp();
  return app(req, res);
}

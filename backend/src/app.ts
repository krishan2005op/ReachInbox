import cors from 'cors';
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { env } from './config/env.js';
import { AppError } from './domain/errors/app-error.js';
import { prisma } from './infrastructure/database/prisma.js';
import { errorHandler, notFoundHandler } from './infrastructure/http/error-handler.js';
import { schedulerRouter } from './api/scheduler.routes.js';
import { emailQueue } from './infrastructure/queue/queue.js';
import session from 'express-session';
import { RedisSessionStore } from './infrastructure/http/redis-session-store.js';
import { authRouter } from './api/auth.routes.js';
import { integrationsRouter } from './api/integrations.routes.js';
import { searchRouter } from './api/search.routes.js';

export function createApp(frontendOrigin: string) {
  const app = express();

  app.disable('x-powered-by');
  if (env.nodeEnv === 'production') app.set('trust proxy', 1);
  app.use(cors({ origin: frontendOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(session({
    name: 'reachinbox.sid',
    store: new RedisSessionStore(),
    secret: env.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: env.sessionCookieSecure,
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
    },
  }));
  app.use((request, _response, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) && request.path.startsWith('/api/')) {
      const origin = request.get('origin');
      if (origin && origin !== frontendOrigin) {
        next(new AppError('Request origin is not allowed', 403, 'ORIGIN_NOT_ALLOWED'));
        return;
      }
      if (env.nodeEnv === 'production' && request.session.userId && !origin) {
        next(new AppError('Origin header is required for authenticated requests', 403, 'ORIGIN_REQUIRED'));
        return;
      }
    }
    next();
  });

  const boardAdapter = new ExpressAdapter();
  boardAdapter.setBasePath('/admin/queues');
  createBullBoard({ queues: [new BullMQAdapter(emailQueue)], serverAdapter: boardAdapter });
  app.use('/admin/queues', protectBullBoard, boardAdapter.getRouter());
  app.use('/api/auth', authRouter);
  app.use('/api/integrations', integrationsRouter);
  app.use('/api/search', searchRouter);
  app.use('/api', schedulerRouter);

  app.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok', service: 'reachinbox-api' });
  });

  app.get('/health/ready', async (_request, response, next) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      response.status(200).json({ status: 'ready', dependencies: { database: 'ok' } });
    } catch (error) {
      console.error('Database readiness check failed', error);
      next(new AppError('Database is not available', 503, 'DATABASE_UNAVAILABLE'));
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

function protectBullBoard(request: express.Request, response: express.Response, next: express.NextFunction) {
  if (!env.bullBoardToken) {
    response.status(503).json({ error: { code: 'QUEUE_DASHBOARD_NOT_CONFIGURED', message: 'Queue dashboard is not configured' } });
    return;
  }
  const authorization = request.header('authorization') ?? '';
  let supplied = '';
  if (/^Bearer\s+/i.test(authorization)) {
    supplied = authorization.replace(/^Bearer\s+/i, '');
  } else if (/^Basic\s+/i.test(authorization)) {
    const decoded = Buffer.from(authorization.replace(/^Basic\s+/i, ''), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    if (separator >= 0 && decoded.slice(0, separator) === 'reachinbox') {
      supplied = decoded.slice(separator + 1);
    }
  }
  const expectedBytes = Buffer.from(env.bullBoardToken);
  const suppliedBytes = Buffer.from(supplied);
  if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
    response.setHeader('WWW-Authenticate', 'Basic realm="ReachInbox Bull Board"');
    response.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Valid queue dashboard token is required' } });
    return;
  }
  next();
}

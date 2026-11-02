import cors from 'cors';
import express from 'express';
import { AppError } from './domain/errors/app-error.js';
import { prisma } from './infrastructure/database/prisma.js';
import { errorHandler, notFoundHandler } from './infrastructure/http/error-handler.js';

export function createApp(frontendOrigin: string) {
  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: frontendOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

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

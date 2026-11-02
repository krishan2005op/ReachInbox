import cors from 'cors';
import express from 'express';

export function createApp(frontendOrigin: string) {
  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: frontendOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok', service: 'reachinbox-api' });
  });

  return app;
}

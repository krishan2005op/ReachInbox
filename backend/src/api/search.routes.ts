import { Router } from 'express';
import { emailIndexService } from '../application/search/email-index.service.js';
import { AppError } from '../domain/errors/app-error.js';
import { requireAuthentication } from '../infrastructure/http/require-authentication.js';
import { prisma } from '../infrastructure/database/prisma.js';

export const searchRouter = Router();
searchRouter.use(requireAuthentication);
searchRouter.get('/', async (request, response) => {
  const query = request.query.q;
  if (typeof query !== 'string' || query.trim().length < 2 || query.length > 200) {
    throw new AppError('q must contain between 2 and 200 characters', 400, 'INVALID_INPUT');
  }
  const results = await emailIndexService.search(request.userId!, query.trim());
  response.json({ results });
});

searchRouter.post('/reindex', async (request, response) => {
  const userId = request.userId!;
  const total = await prisma.email.count({ where: { userId } });
  if (total > 50_000) throw new AppError('Reindex is limited to 50000 records per request', 413, 'REINDEX_LIMIT_EXCEEDED');
  let cursor: string | undefined;
  let queued = 0;
  while (true) {
    const emails = await prisma.email.findMany({
      where: { userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 1_000,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (emails.length === 0) break;
    const inserted = await prisma.outboxEvent.createMany({
      data: emails.map(({ id }) => ({
        userId,
        aggregateId: id,
        eventType: 'email.index',
        dedupeKey: `email:${id}:index:backfill-v1`,
        payload: { emailId: id },
      })),
      skipDuplicates: true,
    });
    queued += inserted.count;
    cursor = emails[emails.length - 1]!.id;
  }
  response.status(202).json({ queued, total, message: 'Email search indexing queued' });
});

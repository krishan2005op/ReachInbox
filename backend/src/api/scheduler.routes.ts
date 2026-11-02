import { Router } from 'express';
import { AppError } from '../domain/errors/app-error.js';
import { senderService } from '../application/senders/sender.service.js';
import { scheduleService } from '../application/scheduling/schedule.service.js';
import { requireAuthentication } from '../infrastructure/http/require-authentication.js';

export const schedulerRouter = Router();
schedulerRouter.use(requireAuthentication);

schedulerRouter.get('/senders', async (request, response) => {
  response.json({ senders: await senderService.list(requireUserId(request.userId)) });
});

schedulerRouter.post('/senders', async (request, response) => {
  const sender = await senderService.create(requireUserId(request.userId), request.body ?? {});
  response.status(201).json({ sender });
});

schedulerRouter.post('/schedules', async (request, response) => {
  const input = request.body ?? {};
  const headerKey = request.get('idempotency-key');
  const result = await scheduleService.create(requireUserId(request.userId), {
    ...input,
    idempotencyKey: headerKey ?? input.idempotencyKey,
  });
  response.status(result.reused ? 200 : 202).json({ ...result, status: 'scheduled' });
});

schedulerRouter.get('/emails', async (request, response) => {
  const emails = await scheduleService.listEmails(
    requireUserId(request.userId),
    request.query.status,
    request.query.limit,
  );
  response.json({ emails });
});

function requireUserId(userId: string | undefined): string {
  if (!userId) throw new AppError('Authenticated user is required', 401, 'UNAUTHENTICATED');
  return userId;
}

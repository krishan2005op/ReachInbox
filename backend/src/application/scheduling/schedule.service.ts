import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type EmailStatus } from '../../../generated/prisma-client/index.js';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { campaignRepository } from '../../infrastructure/repositories/campaign.repository.js';
import { emailRepository } from '../../infrastructure/repositories/email.repository.js';
import { senderRepository } from '../../infrastructure/repositories/sender.repository.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { requireEmail, requirePositiveInteger, requireText } from '../validation/input.js';

export interface ScheduleInput {
  senderId: unknown;
  subject: unknown;
  body: unknown;
  recipients: unknown;
  startAt: unknown;
  delayBetweenMs: unknown;
  hourlyLimit: unknown;
  idempotencyKey?: unknown;
}

function parseStartAt(value: unknown): Date {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('startAt must be an ISO date string', 400, 'INVALID_INPUT');
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new AppError('startAt must be a valid date', 400, 'INVALID_INPUT');
  }
  return date;
}

function parseRecipients(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 10_000) {
    throw new AppError('recipients must contain between 1 and 10000 email addresses', 400, 'INVALID_INPUT');
  }
  const recipients = value.map((email, index) => requireEmail(email, `recipients[${index}]`));
  if (new Set(recipients).size !== recipients.length) {
    throw new AppError('recipients contains duplicate email addresses', 400, 'DUPLICATE_RECIPIENT');
  }
  return recipients;
}

function validUuid(value: unknown, field: string): string {
  const id = requireText(value, field, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new AppError(`${field} must be a UUID`, 400, 'INVALID_INPUT');
  }
  return id;
}

export const scheduleService = {
  async create(userId: string, input: ScheduleInput) {
    const senderId = validUuid(input.senderId, 'senderId');
    const subject = requireText(input.subject, 'subject', 998);
    const body = requireText(input.body, 'body', 100_000);
    const recipients = parseRecipients(input.recipients);
    const startAt = parseStartAt(input.startAt);
    const delayBetweenMs = requirePositiveInteger(input.delayBetweenMs, 'delayBetweenMs', 86_400_000);
    const hourlyLimit = requirePositiveInteger(
      input.hourlyLimit,
      'hourlyLimit',
      env.maxEmailsPerHourPerSender,
    );
    const idempotencyKey = input.idempotencyKey === undefined
      ? undefined
      : requireText(input.idempotencyKey, 'idempotencyKey', 200);

    if (idempotencyKey) {
      const existing = await campaignRepository.findByIdempotencyKey(userId, idempotencyKey);
      if (existing) return { campaignId: existing.id, totalEmails: existing._count.emails, reused: true };
    }

    const sender = await senderRepository.findEnabledForUser(userId, senderId);
    if (!sender) throw new AppError('Sender was not found', 404, 'SENDER_NOT_FOUND');

    const campaignId = randomUUID();
    const emailIds = recipients.map(() => randomUUID());
    const emailIdempotencyPrefix = idempotencyKey ? `${idempotencyKey}:` : undefined;

    try {
      await prisma.$transaction(async (tx) => {
        await tx.campaign.create({
          data: {
            id: campaignId,
            userId,
            senderId,
            subject,
            body,
            startAt,
            delayBetweenMs,
            hourlyLimit,
            status: 'SCHEDULED',
            idempotencyKey,
          },
        });

        await tx.email.createMany({
          data: recipients.map((recipient, index) => ({
            id: emailIds[index],
            userId,
            campaignId,
            senderId,
            recipient,
            subject,
            body,
            scheduledAt: new Date(startAt.getTime() + index * delayBetweenMs),
            idempotencyKey: emailIdempotencyPrefix
              ? createHash('sha256').update(`${emailIdempotencyPrefix}${recipient}`).digest('hex')
              : null,
          })),
        });

        await tx.outboxEvent.createMany({
          data: emailIds.map((emailId) => ({
            userId,
            aggregateId: emailId,
            eventType: 'email.schedule',
            dedupeKey: `email:${emailId}:schedule`,
            payload: { emailId },
          })),
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && idempotencyKey) {
        const existing = await campaignRepository.findByIdempotencyKey(userId, idempotencyKey);
        if (existing) return { campaignId: existing.id, totalEmails: existing._count.emails, reused: true };
      }
      throw error;
    }

    return { campaignId, totalEmails: recipients.length, reused: false };
  },

  async listEmails(userId: string, status: unknown, take: unknown) {
    const statuses: EmailStatus[] = ['SCHEDULED', 'QUEUED', 'SENDING', 'SENT', 'FAILED', 'AMBIGUOUS'];
    let selectedStatus: EmailStatus[] | undefined;
    if (status !== undefined) {
      if (typeof status !== 'string' || !statuses.includes(status as EmailStatus)) {
        throw new AppError(`status must be one of: ${statuses.join(', ')}`, 400, 'INVALID_INPUT');
      }
      selectedStatus = [status as EmailStatus];
    }
    let count = 100;
    if (take !== undefined) {
      const parsed = Number(take);
      count = requirePositiveInteger(parsed, 'limit', 500);
    }
    return emailRepository.listForUser(userId, selectedStatus, count);
  },
};

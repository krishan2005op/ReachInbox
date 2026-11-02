import { DelayedError, type Job } from 'bullmq';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import type { DeliveryAttemptStatus, EmailStatus } from '../../../generated/prisma-client/index.js';
import { env } from '../../config/env.js';
import { prisma } from '../database/prisma.js';
import { getSenderTransport } from '../mail/smtp-transport.js';
import { reserveSendSlot } from './send-slot.js';
import type { EmailJobData } from './queue.js';
import { enqueueEmailIndex } from './email-index-outbox.js';
import { notifySlackRateLimit } from '../../application/integrations/slack.service.js';

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : 'SMTP delivery failed';
  return message.slice(0, 1_000);
}

function smtpFailure(error: unknown): {
  emailStatus: EmailStatus;
  attemptStatus: DeliveryAttemptStatus;
  retry: boolean;
} {
  const smtpError = error as { responseCode?: number; command?: string };
  if (smtpError.responseCode && smtpError.responseCode >= 500) {
    return { emailStatus: 'FAILED', attemptStatus: 'FAILED', retry: false };
  }
  if (smtpError.responseCode && smtpError.responseCode >= 400) {
    return { emailStatus: 'QUEUED', attemptStatus: 'FAILED', retry: true };
  }
  if (smtpError.command === 'DATA' || smtpError.command === 'QUIT') {
    return { emailStatus: 'AMBIGUOUS', attemptStatus: 'AMBIGUOUS', retry: false };
  }
  return { emailStatus: 'QUEUED', attemptStatus: 'FAILED', retry: true };
}

async function markInterruptedSendAmbiguous(emailId: string) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const changed = await tx.email.updateMany({
      where: { id: emailId, status: 'SENDING' },
      data: { status: 'AMBIGUOUS', lastError: 'Worker stopped during SMTP delivery; outcome is unknown' },
    });
    await tx.deliveryAttempt.updateMany({
      where: { emailId, status: 'STARTED' },
      data: { status: 'AMBIGUOUS', finishedAt: now, error: 'Worker stopped during SMTP delivery; outcome is unknown' },
    });
    if (changed.count) {
      const email = await tx.email.findUnique({ where: { id: emailId }, select: { userId: true } });
      if (email) await enqueueEmailIndex(tx, { emailId, userId: email.userId, version: 'ambiguous' });
    }
  });
}

export async function processEmailJob(job: Job<EmailJobData>, token?: string) {
  const email = await prisma.email.findUnique({
    where: { id: job.data.emailId },
    include: { sender: true, campaign: true },
  });
  if (!email || ['SENT', 'FAILED', 'AMBIGUOUS'].includes(email.status)) return;

  if (email.status === 'SENDING') {
    await markInterruptedSendAmbiguous(email.id);
    return;
  }

  const transport = getSenderTransport(email.sender);
  const slot = await reserveSendSlot({
    senderId: email.senderId,
    campaignId: email.campaignId,
    emailId: email.id,
    campaignLimit: email.campaign.hourlyLimit,
    delayMs: email.campaign.delayBetweenMs,
  });
  if (!slot.allowed) {
    if (slot.reason === 'hourly') {
      const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
      await notifySlackRateLimit({ userId: email.userId, senderId: email.senderId, windowStart: new Date(hour) });
    }
    await prisma.$transaction(async (tx) => {
      const changed = await tx.email.updateMany({
        where: { id: email.id, status: { in: ['SCHEDULED', 'QUEUED'] } },
        data: { scheduledAt: new Date(slot.at) },
      });
      if (changed.count) {
        await enqueueEmailIndex(tx, {
          emailId: email.id,
          userId: email.userId,
          version: `reschedule:${slot.at}`,
        });
      }
    });
    if (!token) throw new Error('BullMQ lock token is missing; the job will be retried');
    await job.moveToDelayed(slot.at, token);
    throw new DelayedError();
  }

  const attempt = await prisma.$transaction(async (tx) => {
    const claimed = await tx.email.updateMany({
      where: { id: email.id, status: { in: ['SCHEDULED', 'QUEUED'] } },
      data: { status: 'SENDING', attemptCount: { increment: 1 }, lastError: null },
    });
    if (claimed.count === 0) return null;
    const current = await tx.email.findUniqueOrThrow({ where: { id: email.id }, select: { attemptCount: true } });
    const createdAttempt = await tx.deliveryAttempt.create({
      data: { emailId: email.id, attemptNumber: current.attemptCount, status: 'STARTED' },
    });
    await enqueueEmailIndex(tx, { emailId: email.id, userId: email.userId, version: `sending:${current.attemptCount}` });
    return createdAttempt;
  });
  if (!attempt) return;

  let result: SMTPTransport.SentMessageInfo;
  try {
    result = await transport.sendMail({
      from: { name: email.sender.displayName ?? undefined, address: email.sender.email },
      to: email.recipient,
      subject: email.subject,
      text: email.body,
    }) as unknown as SMTPTransport.SentMessageInfo;
  } catch (error) {
    const failure = smtpFailure(error);
    const message = errorMessage(error);
    await prisma.$transaction(async (tx) => {
      await tx.email.update({
        where: { id: email.id },
        data: { status: failure.emailStatus, lastError: message },
      });
      await tx.deliveryAttempt.update({
        where: { id: attempt.id },
        data: { status: failure.attemptStatus, finishedAt: new Date(), error: message },
      });
      await enqueueEmailIndex(tx, {
        emailId: email.id,
        userId: email.userId,
        version: `attempt:${attempt.attemptNumber}:${failure.emailStatus}`,
      });
    });
    if (failure.retry) throw error;
    return;
  }

  const sentAt = new Date();
  const previewUrl = nodemailer.getTestMessageUrl(result);
  await prisma.$transaction(async (tx) => {
    await tx.email.update({
      where: { id: email.id },
      data: {
        status: 'SENT',
        sentAt,
        smtpMessageId: result.messageId ?? null,
        smtpPreviewUrl: typeof previewUrl === 'string' ? previewUrl : null,
        lastError: null,
      },
    });
    await tx.deliveryAttempt.update({
      where: { id: attempt.id },
      data: { status: 'SENT', finishedAt: sentAt, smtpMessageId: result.messageId ?? null },
    });
    await enqueueEmailIndex(tx, { emailId: email.id, userId: email.userId, version: `sent:${attempt.attemptNumber}` });
  });
}

export async function markFinalQueueFailure(job: Job<EmailJobData> | undefined, error: Error) {
  if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
  const message = errorMessage(error);
  await prisma.$transaction(async (tx) => {
    const changed = await tx.email.updateMany({
      where: { id: job.data.emailId, status: 'QUEUED' },
      data: { status: 'FAILED', lastError: message },
    });
    if (changed.count) {
      const email = await tx.email.findUnique({ where: { id: job.data.emailId }, select: { userId: true } });
      if (email) await enqueueEmailIndex(tx, { emailId: job.data.emailId, userId: email.userId, version: 'queue-failed' });
    }
  });
}

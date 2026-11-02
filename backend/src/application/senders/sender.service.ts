import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { encryptSecret } from '../../infrastructure/security/credential-cipher.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { requireEmail, requireText } from '../validation/input.js';

export interface CreateSenderInput {
  email: unknown;
  displayName?: unknown;
  smtpHost: unknown;
  smtpPort: unknown;
  smtpSecure?: unknown;
  smtpUsername: unknown;
  smtpPassword: unknown;
}

function safeSender(sender: {
  id: string;
  email: string;
  displayName: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  isEnabled: boolean;
  createdAt: Date;
}) {
  return sender;
}

function smtpVerificationAppError(error: unknown) {
  const details = error as { code?: unknown; responseCode?: unknown; command?: unknown };
  const code = typeof details?.code === 'string' ? details.code : undefined;
  const responseCode = typeof details?.responseCode === 'number' ? details.responseCode : undefined;
  const command = typeof details?.command === 'string' ? details.command : undefined;
  console.warn('SMTP verification failed', { code, responseCode, command });

  if (code === 'EAUTH' || responseCode === 535) {
    return new AppError(
      'SMTP server rejected the credentials. Copy the exact SMTP username and password from Ethereal.',
      400,
      'SMTP_AUTH_FAILED',
    );
  }
  if (['ETIMEDOUT', 'ECONNECTION', 'ECONNREFUSED', 'ENOTFOUND', 'ESOCKET'].includes(code ?? '')) {
    return new AppError(
      'Could not reach the SMTP server. Check port 587, STARTTLS settings, and network access.',
      503,
      'SMTP_CONNECTION_FAILED',
    );
  }
  return new AppError('SMTP verification failed; check the Ethereal account settings.', 400, 'SMTP_VERIFICATION_FAILED');
}

export const senderService = {
  async list(userId: string) {
    const senders = await prisma.sender.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, email: true, displayName: true, smtpHost: true,
        smtpPort: true, smtpSecure: true, isEnabled: true, createdAt: true,
      },
    });
    return senders.map(safeSender);
  },

  async create(userId: string, input: CreateSenderInput) {
    const email = requireEmail(input.email, 'sender email');
    const smtpHost = requireText(input.smtpHost, 'smtpHost', 255).toLowerCase();
    if (!env.allowedSmtpHosts.includes(smtpHost)) {
      throw new AppError('SMTP host is not allowed', 400, 'SMTP_HOST_NOT_ALLOWED');
    }
    const smtpPort = input.smtpPort;
    if (smtpPort !== 465 && smtpPort !== 587) {
      throw new AppError('SMTP port must be 465 or 587', 400, 'INVALID_INPUT');
    }
    const smtpSecure = smtpPort === 465;
    if (input.smtpSecure !== undefined && input.smtpSecure !== smtpSecure) {
      throw new AppError('smtpSecure must match the selected SMTP port', 400, 'INVALID_INPUT');
    }
    const smtpUsername = requireText(input.smtpUsername, 'smtpUsername', 320);
    const smtpPassword = requireText(input.smtpPassword, 'smtpPassword', 4_000);
    let encrypted: ReturnType<typeof encryptSecret>;
    try {
      encrypted = encryptSecret(smtpPassword, env.integrationEncryptionKey);
    } catch {
      throw new AppError('Credential encryption is not configured', 503, 'CREDENTIAL_ENCRYPTION_NOT_CONFIGURED');
    }
    const displayName = input.displayName === undefined
      ? null
      : requireText(input.displayName, 'displayName', 200);

    const verificationTransport = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      auth: { user: smtpUsername, pass: smtpPassword },
      connectionTimeout: env.smtpConnectionTimeoutMs,
      greetingTimeout: env.smtpConnectionTimeoutMs,
      socketTimeout: env.smtpConnectionTimeoutMs,
    });
    try {
      await verificationTransport.verify();
    } catch (error) {
      throw smtpVerificationAppError(error);
    } finally {
      verificationTransport.close();
    }

    const sender = await prisma.sender.create({
      data: {
        userId,
        email,
        displayName,
        smtpHost,
        smtpPort,
        smtpSecure,
        smtpUsername,
        smtpPasswordCiphertext: encrypted.ciphertext,
        smtpPasswordIv: encrypted.iv,
        smtpPasswordAuthTag: encrypted.authTag,
      },
      select: {
        id: true, email: true, displayName: true, smtpHost: true,
        smtpPort: true, smtpSecure: true, isEnabled: true, createdAt: true,
      },
    });
    return safeSender(sender);
  },
};

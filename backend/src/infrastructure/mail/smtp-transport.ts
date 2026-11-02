import nodemailer, { type Transporter } from 'nodemailer';
import type { Sender } from '../../../generated/prisma-client/index.js';
import { env } from '../../config/env.js';
import { decryptSecret } from '../security/credential-cipher.js';

const transports = new Map<string, Transporter>();

export function getSenderTransport(sender: Sender): Transporter {
  let transport = transports.get(sender.id);
  if (!transport) {
    const password = decryptSecret({
      ciphertext: sender.smtpPasswordCiphertext,
      iv: sender.smtpPasswordIv,
      authTag: sender.smtpPasswordAuthTag,
    }, env.integrationEncryptionKey);
    transport = nodemailer.createTransport({
      host: sender.smtpHost,
      port: sender.smtpPort,
      secure: sender.smtpSecure,
      auth: { user: sender.smtpUsername, pass: password },
      connectionTimeout: env.smtpConnectionTimeoutMs,
      greetingTimeout: env.smtpConnectionTimeoutMs,
      socketTimeout: env.smtpConnectionTimeoutMs,
      pool: true,
      maxConnections: Math.max(1, Math.min(env.workerConcurrency, 5)),
      maxMessages: 100,
    });
    transports.set(sender.id, transport);
  }
  return transport;
}

export function closeSenderTransports() {
  for (const transport of transports.values()) transport.close();
  transports.clear();
}

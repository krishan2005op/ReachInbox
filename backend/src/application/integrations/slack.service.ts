import { Prisma } from '../../../generated/prisma-client/index.js';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { decryptSecret, encryptSecret } from '../../infrastructure/security/credential-cipher.js';
import { prisma } from '../../infrastructure/database/prisma.js';

type SlackOAuthResponse = {
  ok?: boolean;
  error?: string;
  access_token?: string;
  team?: { id?: string; name?: string };
  bot_user_id?: string;
  incoming_webhook?: { url?: string; channel_id?: string; channel?: string };
};

function configured() {
  if (!env.slackClientId || !env.slackClientSecret) {
    throw new AppError('Slack OAuth is not configured', 503, 'SLACK_OAUTH_NOT_CONFIGURED');
  }
}

export const slackService = {
  authorizationUrl(state: string) {
    configured();
    const url = new URL('https://slack.com/oauth/v2/authorize');
    url.searchParams.set('client_id', env.slackClientId!);
    url.searchParams.set('scope', 'chat:write,incoming-webhook');
    url.searchParams.set('redirect_uri', env.slackRedirectUri);
    url.searchParams.set('state', state);
    return url.toString();
  },

  async exchangeAndStore(code: string, userId: string) {
    configured();
    const form = new URLSearchParams({
      client_id: env.slackClientId!,
      client_secret: env.slackClientSecret!,
      code,
      redirect_uri: env.slackRedirectUri,
    });
    const response = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const result = await response.json() as SlackOAuthResponse;
    const webhook = result.incoming_webhook;
    if (!response.ok || !result.ok || !result.access_token || !result.team?.id || !result.team.name || !webhook?.url || !webhook.channel_id) {
      throw new AppError('Slack authorization did not return a usable channel webhook', 502, 'SLACK_OAUTH_EXCHANGE_FAILED');
    }
    const webhookUrl = new URL(webhook.url);
    if (webhookUrl.protocol !== 'https:' || webhookUrl.hostname !== 'hooks.slack.com' || !webhookUrl.pathname.startsWith('/services/')) {
      throw new AppError('Slack returned an unexpected webhook destination', 502, 'SLACK_WEBHOOK_INVALID');
    }
    const accessToken = encryptSecret(result.access_token, env.integrationEncryptionKey);
    const encryptedWebhookUrl = encryptSecret(webhookUrl.toString(), env.integrationEncryptionKey);
    await prisma.slackConnection.upsert({
      where: { userId },
      update: {
        teamId: result.team.id,
        teamName: result.team.name,
        botUserId: result.bot_user_id ?? null,
        accessTokenCiphertext: accessToken.ciphertext,
        accessTokenIv: accessToken.iv,
        accessTokenAuthTag: accessToken.authTag,
        webhookUrlCiphertext: encryptedWebhookUrl.ciphertext,
        webhookUrlIv: encryptedWebhookUrl.iv,
        webhookUrlAuthTag: encryptedWebhookUrl.authTag,
        channelId: webhook.channel_id,
        channelName: webhook.channel ?? null,
        connectedAt: new Date(),
        revokedAt: null,
      },
      create: {
        userId,
        teamId: result.team.id,
        teamName: result.team.name,
        botUserId: result.bot_user_id ?? null,
        accessTokenCiphertext: accessToken.ciphertext,
        accessTokenIv: accessToken.iv,
        accessTokenAuthTag: accessToken.authTag,
        webhookUrlCiphertext: encryptedWebhookUrl.ciphertext,
        webhookUrlIv: encryptedWebhookUrl.iv,
        webhookUrlAuthTag: encryptedWebhookUrl.authTag,
        channelId: webhook.channel_id,
        channelName: webhook.channel ?? null,
      },
    });
  },

  async status(userId: string) {
    const connection = await prisma.slackConnection.findUnique({
      where: { userId },
      select: { teamName: true, channelName: true, connectedAt: true, revokedAt: true },
    });
    return connection && !connection.revokedAt
      ? { connected: true, teamName: connection.teamName, channelName: connection.channelName, connectedAt: connection.connectedAt }
      : { connected: false as const };
  },

  async disconnect(userId: string) {
    const connection = await prisma.slackConnection.findUnique({ where: { userId } });
    if (!connection) return;
    const accessToken = decryptSecret({
      ciphertext: connection.accessTokenCiphertext,
      iv: connection.accessTokenIv,
      authTag: connection.accessTokenAuthTag,
    }, env.integrationEncryptionKey);
    const response = await fetch('https://slack.com/api/auth.revoke', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json() as { ok?: boolean };
    if (!response.ok || result.ok !== true) {
      throw new AppError('Slack could not revoke the connection; retry disconnect', 502, 'SLACK_REVOKE_FAILED');
    }
    await prisma.slackConnection.delete({ where: { userId } });
  },
};

export async function notifySlackRateLimit(input: { userId: string; senderId: string; windowStart: Date }) {
  let notificationId: string;
  try {
    const notification = await prisma.rateLimitNotification.create({ data: input, select: { id: true } });
    notificationId = notification.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
    console.error('Could not persist Slack rate-limit notification');
    return;
  }

  try {
    const [connection, sender, user] = await Promise.all([
      prisma.slackConnection.findUnique({ where: { userId: input.userId } }),
      prisma.sender.findUnique({ where: { id: input.senderId }, select: { email: true, displayName: true } }),
      prisma.user.findUnique({ where: { id: input.userId }, select: { email: true } }),
    ]);
    if (!connection || connection.revokedAt || !connection.webhookUrlCiphertext || !connection.webhookUrlIv || !connection.webhookUrlAuthTag) {
      await prisma.rateLimitNotification.update({ where: { id: notificationId }, data: { status: 'FAILED', lastError: 'Slack is not connected' } });
      return;
    }
    const webhookUrl = decryptSecret({
      ciphertext: connection.webhookUrlCiphertext,
      iv: connection.webhookUrlIv,
      authTag: connection.webhookUrlAuthTag,
    }, env.integrationEncryptionKey);
    const senderLabel = sender?.displayName || sender?.email || 'A sender';
    const message = `ReachInbox hourly email limit reached for ${senderLabel}${user?.email ? ` (${user.email})` : ''}. Queued emails will resume in the next UTC hour.`;
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: message }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Slack webhook returned HTTP ${response.status}`);
    await prisma.rateLimitNotification.update({
      where: { id: notificationId },
      data: { status: 'SENT', sentAt: new Date(), lastError: null },
    });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith('Slack webhook returned HTTP ')
      ? error.message
      : 'Slack notification could not be delivered';
    await prisma.rateLimitNotification.update({ where: { id: notificationId }, data: { status: 'FAILED', lastError: message } }).catch(() => undefined);
    console.error('Slack rate-limit notification failed');
  }
}

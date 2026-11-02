import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';

function client() {
  if (!env.googleClientId || !env.googleClientSecret) {
    throw new AppError('Google OAuth is not configured', 503, 'GOOGLE_OAUTH_NOT_CONFIGURED');
  }
  return new OAuth2Client(env.googleClientId, env.googleClientSecret, env.googleRedirectUri);
}

export const googleOAuthService = {
  authorizationUrl(state: string) {
    return client().generateAuthUrl({
      access_type: 'online',
      prompt: 'select_account',
      response_type: 'code',
      scope: ['openid', 'email', 'profile'],
      state,
    });
  },

  async authenticate(code: string) {
    const oauthClient = client();
    const { tokens } = await oauthClient.getToken({ code, redirect_uri: env.googleRedirectUri });
    if (!tokens.id_token) throw new AppError('Google did not return an identity token', 401, 'GOOGLE_IDENTITY_MISSING');
    const ticket = await oauthClient.verifyIdToken({ idToken: tokens.id_token, audience: env.googleClientId });
    const identity = ticket.getPayload();
    if (!identity?.email || identity.email_verified !== true || !identity.sub) {
      throw new AppError('Google account must have a verified email address', 403, 'GOOGLE_EMAIL_UNVERIFIED');
    }
    const email = identity.email.trim().toLowerCase();
    return prisma.user.upsert({
      where: { email },
      update: {
        name: identity.name?.slice(0, 200) || email,
        avatarUrl: identity.picture ?? null,
      },
      create: {
        email,
        name: identity.name?.slice(0, 200) || email,
        avatarUrl: identity.picture ?? null,
      },
      select: { id: true },
    });
  },
};

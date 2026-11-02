import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { googleOAuthService } from '../application/auth/google-oauth.service.js';
import { env } from '../config/env.js';
import { AppError } from '../domain/errors/app-error.js';
import { requireAuthentication } from '../infrastructure/http/require-authentication.js';

export const authRouter = Router();

authRouter.get('/google', (request, response, next) => {
  try {
    const state = randomBytes(32).toString('hex');
    request.session.googleOAuthState = state;
    response.redirect(googleOAuthService.authorizationUrl(state));
  } catch (error) { next(error); }
});

authRouter.get('/google/callback', async (request, response) => {
  try {
    const state = request.query.state;
    const code = request.query.code;
    if (typeof state !== 'string' || typeof code !== 'string' || !statesMatch(request.session.googleOAuthState, state)) {
      throw new AppError('Google sign-in state is invalid or expired', 400, 'OAUTH_STATE_INVALID');
    }
    delete request.session.googleOAuthState;
    const user = await googleOAuthService.authenticate(code);
    await new Promise<void>((resolve, reject) => request.session.regenerate((error) => error ? reject(error) : resolve()));
    request.session.userId = user.id;
    response.redirect(env.frontendOrigin);
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'GOOGLE_OAUTH_FAILED';
    console.warn('Google OAuth callback failed', { code });
    response.redirect(`${env.frontendOrigin}/?authError=${encodeURIComponent(code)}`);
  }
});

authRouter.get('/me', requireAuthentication, (request, response) => {
  response.json({
    user: request.authUser,
    authMode: request.session.userId ? 'google' : 'development',
  });
});

authRouter.post('/logout', async (request, response, next) => {
  try {
    if (request.session) {
      await new Promise<void>((resolve, reject) => request.session.destroy((error) => error ? reject(error) : resolve()));
    }
    response.clearCookie('reachinbox.sid', { httpOnly: true, sameSite: 'lax', secure: env.sessionCookieSecure });
    response.status(204).end();
  } catch (error) { next(error); }
});

function statesMatch(expected: string | undefined, actual: string) {
  if (!expected) return false;
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return expectedBytes.length === actualBytes.length && timingSafeEqual(expectedBytes, actualBytes);
}

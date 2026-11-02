import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { slackService } from '../application/integrations/slack.service.js';
import { env } from '../config/env.js';
import { AppError } from '../domain/errors/app-error.js';
import { requireAuthentication } from '../infrastructure/http/require-authentication.js';

export const integrationsRouter = Router();
integrationsRouter.use(requireAuthentication);

integrationsRouter.get('/slack/status', async (request, response) => {
  response.json(await slackService.status(requireUserId(request.userId)));
});

integrationsRouter.get('/slack/connect', (request, response, next) => {
  try {
    const userId = requireUserId(request.userId);
    const state = randomBytes(32).toString('hex');
    request.session.slackOAuthState = state;
    request.session.slackOAuthUserId = userId;
    response.redirect(slackService.authorizationUrl(state));
  } catch (error) { next(error); }
});

integrationsRouter.get('/slack/callback', async (request, response) => {
  const userId = request.session.slackOAuthUserId;
  try {
    if (!userId || typeof request.query.state !== 'string' || typeof request.query.code !== 'string'
      || !statesMatch(request.session.slackOAuthState, request.query.state)) {
      throw new AppError('Slack authorization state is invalid or expired', 400, 'OAUTH_STATE_INVALID');
    }
    delete request.session.slackOAuthState;
    delete request.session.slackOAuthUserId;
    await slackService.exchangeAndStore(request.query.code, userId);
    response.redirect(env.frontendOrigin);
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'SLACK_OAUTH_FAILED';
    console.warn('Slack OAuth callback failed', { code });
    response.redirect(`${env.frontendOrigin}/?slackError=${encodeURIComponent(code)}`);
  }
});

integrationsRouter.post('/slack/disconnect', async (request, response, next) => {
  try {
    await slackService.disconnect(requireUserId(request.userId));
    response.status(204).end();
  } catch (error) { next(error); }
});

function requireUserId(value: string | undefined) {
  if (!value) throw new AppError('Authenticated user is required', 401, 'UNAUTHENTICATED');
  return value;
}

function statesMatch(expected: string | undefined, actual: string) {
  if (!expected) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

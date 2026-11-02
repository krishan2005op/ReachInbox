import 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    googleOAuthState?: string;
    slackOAuthState?: string;
    slackOAuthUserId?: string;
  }
}

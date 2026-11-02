declare namespace Express {
  interface Request {
    userId?: string;
    authUser?: { id: string; email: string; name: string; avatarUrl: string | null };
  }
}

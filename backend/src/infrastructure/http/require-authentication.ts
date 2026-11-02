import type { RequestHandler } from 'express';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { prisma } from '../database/prisma.js';

export const requireAuthentication: RequestHandler = async (request, _response, next) => {
  try {
    let userId = request.session?.userId;
    if (!userId && env.nodeEnv === 'development') {
      const developer = await prisma.user.upsert({
        where: { email: env.devUserEmail },
        update: {},
        create: { email: env.devUserEmail, name: 'Local Developer' },
        select: { id: true },
      });
      userId = developer.id;
    }
    if (!userId) throw new AppError('Sign in is required', 401, 'UNAUTHENTICATED');
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, avatarUrl: true },
    });
    if (!user) throw new AppError('Your session is no longer valid; sign in again', 401, 'SESSION_INVALID');
    request.userId = user.id;
    request.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
};

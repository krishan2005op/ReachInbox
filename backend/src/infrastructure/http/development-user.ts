import type { RequestHandler } from 'express';
import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';
import { prisma } from '../database/prisma.js';

export const developmentUser: RequestHandler = async (request, _response, next) => {
  if (env.nodeEnv !== 'development') {
    next(new AppError('Authentication is not configured yet', 503, 'AUTH_NOT_CONFIGURED'));
    return;
  }

  try {
    const user = await prisma.user.upsert({
      where: { email: env.devUserEmail },
      update: {},
      create: { email: env.devUserEmail, name: 'Local Developer' },
      select: { id: true },
    });
    request.userId = user.id;
    next();
  } catch (error) {
    next(error);
  }
};

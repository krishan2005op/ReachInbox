import type { EmailStatus } from '../../../generated/prisma-client/index.js';
import { prisma } from '../database/prisma.js';

export const emailRepository = {
  findForUser(userId: string, emailId: string) {
    return prisma.email.findFirst({ where: { id: emailId, userId } });
  },

  findByIdempotencyKey(userId: string, idempotencyKey: string) {
    return prisma.email.findFirst({ where: { userId, idempotencyKey } });
  },

  listForUser(userId: string, statuses?: EmailStatus[], take = 100) {
    return prisma.email.findMany({
      where: { userId, ...(statuses ? { status: { in: statuses } } : {}) },
      orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }],
      take: Math.min(Math.max(take, 1), 500),
    });
  },
};

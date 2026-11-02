import { prisma } from '../database/prisma.js';

export const senderRepository = {
  findEnabledForUser(userId: string, senderId: string) {
    return prisma.sender.findFirst({
      where: { id: senderId, userId, isEnabled: true },
    });
  },
};

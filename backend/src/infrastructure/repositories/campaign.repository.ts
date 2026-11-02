import type { CampaignStatus } from '@prisma/client';
import { prisma } from '../database/prisma.js';

export const campaignRepository = {
  findForUser(userId: string, campaignId: string) {
    return prisma.campaign.findFirst({
      where: { id: campaignId, userId },
      include: { _count: { select: { emails: true } } },
    });
  },

  listForUser(userId: string, statuses?: CampaignStatus[]) {
    return prisma.campaign.findMany({
      where: { userId, ...(statuses ? { status: { in: statuses } } : {}) },
      orderBy: { createdAt: 'desc' },
    });
  },
};

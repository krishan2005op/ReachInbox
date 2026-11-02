import { prisma } from '../../infrastructure/database/prisma.js';
import { putEmailDocument, searchEmailDocuments } from '../../infrastructure/search/elasticsearch.js';

export const emailIndexService = {
  async index(emailId: string) {
    const email = await prisma.email.findUnique({
      where: { id: emailId },
      select: {
        id: true, userId: true, recipient: true, subject: true, body: true,
        status: true, scheduledAt: true, sentAt: true, createdAt: true,
      },
    });
    if (!email) return;
    await putEmailDocument(email.id, {
      ...email,
      scheduledAt: email.scheduledAt.toISOString(),
      sentAt: email.sentAt?.toISOString() ?? null,
      createdAt: email.createdAt.toISOString(),
    });
  },

  search(userId: string, query: string) {
    return searchEmailDocuments(userId, query);
  },
};

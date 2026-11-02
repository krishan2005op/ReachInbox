import type { Prisma } from '../../../generated/prisma-client/index.js';

export async function enqueueEmailIndex(
  tx: Prisma.TransactionClient,
  input: { emailId: string; userId: string; version: string },
) {
  await tx.outboxEvent.createMany({
    data: [{
      userId: input.userId,
      aggregateId: input.emailId,
      eventType: 'email.index',
      dedupeKey: `email:${input.emailId}:index:${input.version}`,
      payload: { emailId: input.emailId },
    }],
    skipDuplicates: true,
  });
}

ALTER TABLE "SlackConnection"
ADD COLUMN "webhookUrlCiphertext" TEXT,
ADD COLUMN "webhookUrlIv" VARCHAR(64),
ADD COLUMN "webhookUrlAuthTag" VARCHAR(64),
ADD COLUMN "channelId" VARCHAR(100),
ADD COLUMN "channelName" VARCHAR(200);

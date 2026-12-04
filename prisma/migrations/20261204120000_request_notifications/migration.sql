-- CreateEnum
CREATE TYPE "TimeLimitUnit" AS ENUM ('HOURS', 'DAYS');

-- CreateEnum
CREATE TYPE "ArtistNotifyMode" AS ENUM ('EVERY_ALBUM', 'FIRST_ALBUM', 'OFF');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "artistNotifyMode" "ArtistNotifyMode" NOT NULL DEFAULT 'EVERY_ALBUM',
ADD COLUMN     "email" TEXT,
ADD COLUMN     "timeLimitUnit" "TimeLimitUnit" NOT NULL DEFAULT 'DAYS',
ADD COLUMN     "timeLimitValue" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "notifiedAlbumIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "stuck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN     "smtpFrom" TEXT,
ADD COLUMN     "smtpHost" TEXT,
ADD COLUMN     "smtpPasswordEncrypted" TEXT,
ADD COLUMN     "smtpPort" INTEGER,
ADD COLUMN     "smtpUsername" TEXT,
ADD COLUMN     "timeLimitMaxDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "timeLimitMinHours" INTEGER NOT NULL DEFAULT 6,
ADD COLUMN     "vapidPrivateKeyEncrypted" TEXT,
ADD COLUMN     "vapidPublicKey" TEXT;

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

UPDATE "Request" SET "submittedAt" = "createdAt" WHERE "status" = 'SUBMITTED';

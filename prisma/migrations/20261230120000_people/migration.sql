-- People page: blocking and a weekly request limit per person, with an admin-set default
CREATE TYPE "RequestLimitMode" AS ENUM ('DEFAULT', 'CUSTOM', 'UNLIMITED');
ALTER TABLE "User" ADD COLUMN "blockedAt" TIMESTAMP(3),
ADD COLUMN "requestLimit" INTEGER,
ADD COLUMN "requestLimitMode" "RequestLimitMode" NOT NULL DEFAULT 'DEFAULT';
ALTER TABLE "AppConfig" ADD COLUMN "defaultRequestLimit" INTEGER NOT NULL DEFAULT 15;

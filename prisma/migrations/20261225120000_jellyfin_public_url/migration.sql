-- Address Songarr links to Jellyfin with (reachable from outside home); null means no links
ALTER TABLE "AppConfig" ADD COLUMN "jellyfinPublicUrl" TEXT;

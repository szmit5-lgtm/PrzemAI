-- Additive tables only. No existing records, user permissions or credentials changed.
CREATE TABLE "OrganizationMailAccount" (
 "id" TEXT NOT NULL,
 "organizationId" TEXT NOT NULL,
 "ownerUserId" TEXT NOT NULL,
 "email" VARCHAR(254) NOT NULL,
 "imapHost" VARCHAR(80) NOT NULL,
 "credential" TEXT,
 "state" TEXT NOT NULL DEFAULT 'CONNECTED',
 "revision" INTEGER NOT NULL DEFAULT 1,
 "testedAt" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "OrganizationMailAccount_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "OrganizationMailAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "OrganizationMailAccount_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "OrganizationMailAccount_revision_check" CHECK ("revision" >= 1),
 CONSTRAINT "OrganizationMailAccount_state_check" CHECK (("state" = 'CONNECTED' AND "credential" IS NOT NULL) OR ("state" = 'DISCONNECTED' AND "credential" IS NULL))
);
CREATE UNIQUE INDEX "OrganizationMailAccount_organizationId_ownerUserId_email_key" ON "OrganizationMailAccount"("organizationId","ownerUserId","email");
CREATE INDEX "OrganizationMailAccount_organizationId_ownerUserId_state_idx" ON "OrganizationMailAccount"("organizationId","ownerUserId","state");
CREATE TABLE "MailSetupAttemptBucket" (
 "userId" TEXT NOT NULL,
 "bucket" TIMESTAMP(3) NOT NULL,
 "count" INTEGER NOT NULL DEFAULT 0,
 CONSTRAINT "MailSetupAttemptBucket_pkey" PRIMARY KEY ("userId","bucket"),
 CONSTRAINT "MailSetupAttemptBucket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "MailSetupAttemptBucket_count_check" CHECK ("count" >= 0)
);
CREATE INDEX "MailSetupAttemptBucket_bucket_idx" ON "MailSetupAttemptBucket"("bucket");

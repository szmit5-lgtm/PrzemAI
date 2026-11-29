"use strict";

const { PrismaClient } = require("@prisma/client");

async function main() {
  const { WHATSAPP_ORGANIZATION_ID: organizationId, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
    EXPECTED_WHATSAPP_PHONE_NUMBER_ID: expectedPhone, WHATSAPP_RECEIPT_ID: messageId,
    RAILWAY_GIT_COMMIT_SHA: sha } = process.env;
  const report = {
    deploymentSha: /^[a-f0-9]{40}$/i.test(sha || "") ? sha : null,
    webhookSecretPresent: Boolean(process.env.WHATSAPP_APP_SECRET),
    organizationConfigured: Boolean(organizationId),
    phoneNumberIdValid: /^\d{1,32}$/.test(phoneNumberId || ""),
    phoneNumberIdMatchesMeta: expectedPhone ? expectedPhone === phoneNumberId : null
  };
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL_MISSING");
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [schema] = await tx.$queryRaw`
        SELECT to_regclass('"WhatsAppMessage"') IS NOT NULL AS inbox,
          EXISTS (SELECT FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'WhatsAppMessage'
                    AND column_name = 'draftState') AS drafts
      `;
      report.schema = schema;
      const organization = organizationId ? await tx.organization.findUnique({
        where: { id: organizationId }, select: { name: true, displayName: true, status: true }
      }) : null;
      report.activeDekonica = organization?.status === "ACTIVE" &&
        [organization.name, organization.displayName].some(name => /^dekonica\b/i.test(name?.trim() || ""));
      if (messageId && schema.inbox && report.activeDekonica && report.phoneNumberIdValid) {
        const row = await tx.whatsAppMessage.findFirst({
          where: { organizationId, phoneNumberId, externalMessageId: messageId, direction: "INBOUND" },
          select: { receivedAt: true }
        });
        report.receipt = row ? { found: true, receivedAt: row.receivedAt } : { found: false };
      }
    });
  } finally {
    await db.$disconnect();
  }
  console.log(JSON.stringify(report));
  if (!report.webhookSecretPresent || !report.activeDekonica || !report.phoneNumberIdValid ||
      report.phoneNumberIdMatchesMeta === false || !report.schema.inbox || !report.schema.drafts ||
      report.receipt?.found === false) process.exitCode = 1;
}

main().catch(error => {
  console.error("WhatsApp readiness check failed:", error.code || error.name);
  process.exitCode = 1;
});

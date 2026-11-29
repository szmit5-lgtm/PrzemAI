CREATE TABLE "WhatsAppOutbound" (
  "id" TEXT NOT NULL,
  "sourceMessageId" TEXT NOT NULL,
  "providerId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'CLAIMED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppOutbound_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppOutbound_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId")
    REFERENCES "WhatsAppMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WhatsAppOutbound_sourceMessageId_key" ON "WhatsAppOutbound"("sourceMessageId");
CREATE UNIQUE INDEX "WhatsAppOutbound_providerId_key" ON "WhatsAppOutbound"("providerId");

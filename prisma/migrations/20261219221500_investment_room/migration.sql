CREATE TABLE "RoomPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "investmentId" TEXT NOT NULL REFERENCES "OrganizationInvestment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "authorId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "externalId" TEXT,
    "pinKind" TEXT,
    "pinId" TEXT,
    "answer" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "RoomPost_externalId_key" ON "RoomPost"("externalId");
CREATE INDEX "RoomPost_investmentId_createdAt_id_idx" ON "RoomPost"("investmentId", "createdAt", "id");

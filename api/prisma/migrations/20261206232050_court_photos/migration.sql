-- CreateTable
CREATE TABLE "CourtPhoto" (
    "id" TEXT NOT NULL,
    "establishmentId" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourtPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourtPhoto_publicId_key" ON "CourtPhoto"("publicId");

-- CreateIndex
CREATE INDEX "CourtPhoto_courtId_sortOrder_idx" ON "CourtPhoto"("courtId", "sortOrder");

-- AddForeignKey
ALTER TABLE "CourtPhoto" ADD CONSTRAINT "CourtPhoto_courtId_establishmentId_fkey" FOREIGN KEY ("courtId", "establishmentId") REFERENCES "Court"("id", "establishmentId") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "Amenity" AS ENUM ('PARKING', 'LIGHTING', 'SHOWERS', 'LOCKERS', 'CAFETERIA', 'WIFI', 'STANDS');

-- AlterTable
ALTER TABLE "Establishment" ADD COLUMN     "address" TEXT,
ADD COLUMN     "amenities" "Amenity"[] DEFAULT ARRAY[]::"Amenity"[],
ADD COLUMN     "cancellationPolicy" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "mapsUrl" TEXT;

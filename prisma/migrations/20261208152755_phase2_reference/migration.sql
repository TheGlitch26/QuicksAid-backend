-- CreateEnum
CREATE TYPE "Provider" AS ENUM ('government', 'private');

-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('ambulance', 'moto', 'air', 'disaster', 'doctor', 'transport');

-- CreateEnum
CREATE TYPE "EmergencyStatus" AS ENUM ('open', 'limited', 'closed');

-- CreateEnum
CREATE TYPE "AmbulanceStatus" AS ENUM ('available', 'service');

-- CreateTable
CREATE TABLE "Hospital" (
    "id" TEXT NOT NULL,
    "type" "Provider" NOT NULL,
    "name" TEXT NOT NULL,
    "short" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "emergency" "EmergencyStatus" NOT NULL DEFAULT 'open',
    "freeBeds" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hospital_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ambulance" (
    "id" TEXT NOT NULL,
    "provider" "Provider" NOT NULL,
    "service" "ServiceType" NOT NULL,
    "type" TEXT NOT NULL,
    "crew" TEXT NOT NULL,
    "phone" TEXT,
    "status" "AmbulanceStatus" NOT NULL DEFAULT 'available',
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ambulance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pharmacy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "opensAt" TEXT,
    "closesAt" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Pharmacy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reason" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "labelKey" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "priority" INTEGER NOT NULL,
    "redFlag" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "citizen" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3),
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reason_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Reason_labelKey_key" ON "Reason"("labelKey");

-- CreateIndex
CREATE INDEX "Reason_position_idx" ON "Reason"("position");

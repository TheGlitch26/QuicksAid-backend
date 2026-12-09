-- CreateEnum
CREATE TYPE "CallSource" AS ENUM ('app', 'phone');

-- CreateTable
CREATE TABLE "Call" (
    "id" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "source" "CallSource" NOT NULL,
    "status" TEXT NOT NULL,
    "outcome" TEXT,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT,
    "dispatcherId" TEXT,
    "dispatcherName" TEXT,
    "name" TEXT NOT NULL,
    "age" INTEGER,
    "gender" "Gender",
    "birthDate" TEXT,
    "fin" TEXT,
    "photo" TEXT,
    "phone" TEXT NOT NULL,
    "callerName" TEXT,
    "callerPhone" TEXT,
    "callerExtra" TEXT,
    "forOther" JSONB,
    "symptomId" TEXT NOT NULL,
    "symptom" TEXT NOT NULL,
    "severity" INTEGER NOT NULL,
    "suggestedSeverity" INTEGER NOT NULL,
    "severityConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "redFlag" BOOLEAN NOT NULL DEFAULT false,
    "triageFlags" TEXT[],
    "reason" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "condition" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "address" JSONB,
    "provider" "Provider" NOT NULL,
    "service" "ServiceType" NOT NULL,
    "doctor" JSONB,
    "hospitalId" TEXT,
    "ambulanceId" TEXT,
    "eta" INTEGER,
    "waitingCrew" JSONB,
    "refusal" JSONB,
    "manualClose" JSONB,
    "duplicate" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "voice" JSONB,
    "medical" JSONB,
    "events" JSONB NOT NULL DEFAULT '[]',
    "messages" JSONB NOT NULL DEFAULT '[]',
    "notes" JSONB NOT NULL DEFAULT '[]',
    "familyReplies" JSONB NOT NULL DEFAULT '[]',
    "rating" JSONB,

    CONSTRAINT "Call_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "Call_protocol_key" ON "Call"("protocol");

-- CreateIndex
CREATE INDEX "Call_createdAt_idx" ON "Call"("createdAt");

-- CreateIndex
CREATE INDEX "Call_status_idx" ON "Call"("status");

-- CreateIndex
CREATE INDEX "Call_userId_createdAt_idx" ON "Call"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Call_dispatcherId_status_idx" ON "Call"("dispatcherId", "status");

-- CreateIndex
CREATE INDEX "Call_ambulanceId_status_idx" ON "Call"("ambulanceId", "status");

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Call" ADD CONSTRAINT "Call_dispatcherId_fkey" FOREIGN KEY ("dispatcherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

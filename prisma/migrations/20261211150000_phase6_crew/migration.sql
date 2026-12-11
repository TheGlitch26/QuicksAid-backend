-- Phase 6: crew tablets. One account per vehicle (role crew), linked to its Ambulance; deleting the vehicle deletes the account.
-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'crew';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "unitId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_unitId_key" ON "User"("unitId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Ambulance"("id") ON DELETE CASCADE ON UPDATE CASCADE;


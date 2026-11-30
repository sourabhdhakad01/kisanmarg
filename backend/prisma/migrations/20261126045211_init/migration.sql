-- CreateEnum
CREATE TYPE "Role" AS ENUM ('FARMER', 'OPERATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('NONE', 'MACHINE', 'LABOUR', 'STORAGE', 'TRANSPORT');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TokenStatus" AS ENUM ('WAITING', 'CALLED', 'PROCESSING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProcurementStage" AS ENUM ('GATE', 'QUALITY_CHECK', 'WEIGHMENT', 'PROCUREMENT', 'PAYMENT');

-- CreateEnum
CREATE TYPE "StageStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('BOOKING_CONFIRMED', 'BOOKING_CANCELLED', 'TOKEN_UPDATE', 'QUEUE_CHANGE', 'ETA_CHANGE', 'ARRIVAL_UPDATE', 'STAGE_UPDATE', 'DISRUPTION', 'CENTRE_REOPENED');

-- CreateEnum
CREATE TYPE "SimulationEventType" AS ENUM ('SPEED_CHANGE', 'MACHINE_BREAKDOWN', 'MACHINE_RESTORED', 'LABOUR_SHORTAGE', 'STORAGE_REDUCED', 'TRANSPORT_DISRUPTION', 'CENTRE_CLOSED', 'CENTRE_REOPENED');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'FARMER',
    "assignedCentreId" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FarmerProfile" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "village" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "farmerIdCode" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FarmerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementCentre" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "village" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "address" TEXT,
    "openTime" TEXT NOT NULL DEFAULT '09:00',
    "closeTime" TEXT NOT NULL DEFAULT '17:00',
    "dailyCapacity" INTEGER NOT NULL DEFAULT 40,
    "defaultAvgMinutes" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "arrivalBufferMinutes" INTEGER NOT NULL DEFAULT 15,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isTemporarilyClosed" BOOLEAN NOT NULL DEFAULT false,
    "closureReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcurementCentre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreCapacity" (
    "id" SERIAL NOT NULL,
    "centreId" INTEGER NOT NULL,
    "baselineDailyCapacity" INTEGER NOT NULL DEFAULT 40,
    "machineCapacity" INTEGER NOT NULL DEFAULT 40,
    "labourCapacity" INTEGER NOT NULL DEFAULT 40,
    "storageCapacity" INTEGER NOT NULL DEFAULT 40,
    "transportCapacity" INTEGER NOT NULL DEFAULT 40,
    "effectiveCapacity" INTEGER NOT NULL DEFAULT 40,
    "limitingResource" "ResourceType" NOT NULL DEFAULT 'NONE',
    "speedMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "machineOperational" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CentreCapacity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Slot" (
    "id" SERIAL NOT NULL,
    "centreId" INTEGER NOT NULL,
    "slotDate" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "maxBookings" INTEGER NOT NULL DEFAULT 10,
    "bookedCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Slot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" SERIAL NOT NULL,
    "farmerId" INTEGER NOT NULL,
    "centreId" INTEGER NOT NULL,
    "slotId" INTEGER NOT NULL,
    "bookingDate" TEXT NOT NULL,
    "cropType" TEXT NOT NULL DEFAULT 'Wheat',
    "estimatedQuantityQuintals" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "cancelledReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueToken" (
    "id" SERIAL NOT NULL,
    "bookingId" INTEGER NOT NULL,
    "centreId" INTEGER NOT NULL,
    "queueDate" TEXT NOT NULL,
    "tokenNumber" INTEGER NOT NULL,
    "tokenCode" TEXT NOT NULL,
    "status" "TokenStatus" NOT NULL DEFAULT 'WAITING',
    "estimatedWaitMinutes" INTEGER NOT NULL DEFAULT 0,
    "recommendedArrivalTime" TEXT,
    "calledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessingRecord" (
    "id" SERIAL NOT NULL,
    "tokenId" INTEGER NOT NULL,
    "centreId" INTEGER NOT NULL,
    "operatorId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementTracking" (
    "id" SERIAL NOT NULL,
    "bookingId" INTEGER NOT NULL,
    "stage" "ProcurementStage" NOT NULL,
    "status" "StageStatus" NOT NULL,
    "notes" TEXT,
    "updatedById" INTEGER,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementTracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "bookingId" INTEGER,
    "centreId" INTEGER,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulationEvent" (
    "id" SERIAL NOT NULL,
    "centreId" INTEGER NOT NULL,
    "triggeredById" INTEGER NOT NULL,
    "eventType" "SimulationEventType" NOT NULL,
    "description" TEXT NOT NULL,
    "previousState" JSONB NOT NULL,
    "newState" JSONB NOT NULL,
    "isSimulated" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SimulationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "details" JSONB,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "User_role_isDemo_idx" ON "User"("role", "isDemo");

-- CreateIndex
CREATE UNIQUE INDEX "FarmerProfile_userId_key" ON "FarmerProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementCentre_code_key" ON "ProcurementCentre"("code");

-- CreateIndex
CREATE INDEX "ProcurementCentre_district_state_isActive_idx" ON "ProcurementCentre"("district", "state", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CentreCapacity_centreId_key" ON "CentreCapacity"("centreId");

-- CreateIndex
CREATE INDEX "Slot_centreId_slotDate_idx" ON "Slot"("centreId", "slotDate");

-- CreateIndex
CREATE UNIQUE INDEX "Slot_centreId_slotDate_startTime_key" ON "Slot"("centreId", "slotDate", "startTime");

-- CreateIndex
CREATE INDEX "Booking_farmerId_bookingDate_status_idx" ON "Booking"("farmerId", "bookingDate", "status");

-- CreateIndex
CREATE INDEX "Booking_centreId_bookingDate_status_idx" ON "Booking"("centreId", "bookingDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QueueToken_bookingId_key" ON "QueueToken"("bookingId");

-- CreateIndex
CREATE INDEX "QueueToken_centreId_queueDate_status_idx" ON "QueueToken"("centreId", "queueDate", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QueueToken_centreId_queueDate_tokenNumber_key" ON "QueueToken"("centreId", "queueDate", "tokenNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingRecord_tokenId_key" ON "ProcessingRecord"("tokenId");

-- CreateIndex
CREATE INDEX "ProcessingRecord_centreId_createdAt_idx" ON "ProcessingRecord"("centreId", "createdAt");

-- CreateIndex
CREATE INDEX "ProcurementTracking_bookingId_createdAt_idx" ON "ProcurementTracking"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "SimulationEvent_centreId_createdAt_idx" ON "SimulationEvent"("centreId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_createdAt_idx" ON "AuditLog"("entityType", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_assignedCentreId_fkey" FOREIGN KEY ("assignedCentreId") REFERENCES "ProcurementCentre"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FarmerProfile" ADD CONSTRAINT "FarmerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreCapacity" ADD CONSTRAINT "CentreCapacity_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Slot" ADD CONSTRAINT "Slot_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_farmerId_fkey" FOREIGN KEY ("farmerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "Slot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingRecord" ADD CONSTRAINT "ProcessingRecord_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "QueueToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingRecord" ADD CONSTRAINT "ProcessingRecord_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingRecord" ADD CONSTRAINT "ProcessingRecord_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementTracking" ADD CONSTRAINT "ProcurementTracking_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementTracking" ADD CONSTRAINT "ProcurementTracking_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationEvent" ADD CONSTRAINT "SimulationEvent_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "ProcurementCentre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationEvent" ADD CONSTRAINT "SimulationEvent_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

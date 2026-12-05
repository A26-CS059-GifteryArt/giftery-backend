BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ProductCategory" AS ENUM ('PUZZLE_KEYCAP', 'CLICKER_3D', 'CLICKER_2D_UV', 'KEYCHAIN_UV');

-- CreateEnum
CREATE TYPE "DesignStatus" AS ENUM ('APPROVED_FINAL');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING_REVIEW', 'VERIFIED_DIGITAL', 'VERIFIED_PHYSICAL', 'NEEDS_CLARIFICATION', 'PRINTED');

-- CreateEnum
CREATE TYPE "ComponentType" AS ENUM ('KEYCAP', 'BASE', 'CLICKER_TOP', 'UV_LAYER', 'HANG_TAB');

-- CreateEnum
CREATE TYPE "AssetType" AS ENUM ('THREE_MF', 'STL', 'UV_IMAGE', 'ALIGNMENT_OVERLAY', 'PREVIEW_PNG', 'RAW_UPLOAD');

-- CreateEnum
CREATE TYPE "PhysicalTestStatus" AS ENUM ('NOT_TESTED', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('ADMIN', 'OPERATOR');

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'OPERATOR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FilamentColor" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hex" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FilamentColor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopeeMapping" (
    "id" TEXT NOT NULL,
    "category" "ProductCategory" NOT NULL,
    "variantKey" TEXT NOT NULL,
    "variantLabel" TEXT NOT NULL,
    "priceIdr" INTEGER NOT NULL,
    "shopeeUrl" TEXT NOT NULL,
    "isSimulated" BOOLEAN NOT NULL DEFAULT true,
    "confirmedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopeeMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Design" (
    "id" TEXT NOT NULL,
    "designCode" TEXT NOT NULL,
    "category" "ProductCategory" NOT NULL,
    "status" "DesignStatus" NOT NULL DEFAULT 'APPROVED_FINAL',
    "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "title" TEXT,
    "specSnapshotJson" JSONB NOT NULL,
    "uvRegistrationJson" JSONB,
    "filamentSummaryJson" JSONB NOT NULL,
    "shopeeMappingId" TEXT NOT NULL,
    "priceSnapshotIdr" INTEGER NOT NULL,
    "shopeeUrlSnapshot" TEXT NOT NULL,
    "variantLabelSnapshot" TEXT NOT NULL,
    "isSimulatedMapping" BOOLEAN NOT NULL DEFAULT true,
    "aiDraftLogId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Design_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignComponent" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "sequenceOrder" INTEGER NOT NULL,
    "componentType" "ComponentType" NOT NULL,
    "character" TEXT,
    "fontName" TEXT,
    "textColorHex" TEXT,
    "bodyColorHex" TEXT,
    "baseColorHex" TEXT,
    "extruderSlot" INTEGER,
    "metadataJson" JSONB,

    CONSTRAINT "DesignComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionAsset" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "assetType" "AssetType" NOT NULL,
    "storageDriver" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "widthPx" INTEGER,
    "heightPx" INTEGER,
    "dpi" INTEGER,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiDraftLog" (
    "id" TEXT NOT NULL,
    "promptText" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "modelName" TEXT,
    "rawResponseJson" JSONB,
    "parsedDraftJson" JSONB,
    "clarificationsJson" JSONB,
    "usedFallback" BOOLEAN NOT NULL DEFAULT false,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiDraftLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperatorReviewLog" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "adminUserId" TEXT NOT NULL,
    "fromStatus" "ReviewStatus" NOT NULL,
    "toStatus" "ReviewStatus" NOT NULL,
    "digitalCheckPassed" BOOLEAN NOT NULL DEFAULT false,
    "physicalTestStatus" "PhysicalTestStatus" NOT NULL DEFAULT 'NOT_TESTED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperatorReviewLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "FilamentColor_code_key" ON "FilamentColor"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ShopeeMapping_variantKey_key" ON "ShopeeMapping"("variantKey");

-- CreateIndex
CREATE INDEX "ShopeeMapping_category_isActive_idx" ON "ShopeeMapping"("category", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Design_designCode_key" ON "Design"("designCode");

-- CreateIndex
CREATE UNIQUE INDEX "Design_aiDraftLogId_key" ON "Design"("aiDraftLogId");

-- CreateIndex
CREATE INDEX "Design_category_idx" ON "Design"("category");

-- CreateIndex
CREATE INDEX "DesignComponent_designId_sequenceOrder_idx" ON "DesignComponent"("designId", "sequenceOrder");

-- CreateIndex
CREATE INDEX "ProductionAsset_designId_assetType_idx" ON "ProductionAsset"("designId", "assetType");

-- CreateIndex
CREATE INDEX "OperatorReviewLog_designId_createdAt_idx" ON "OperatorReviewLog"("designId", "createdAt");

-- AddForeignKey
ALTER TABLE "Design" ADD CONSTRAINT "Design_shopeeMappingId_fkey" FOREIGN KEY ("shopeeMappingId") REFERENCES "ShopeeMapping"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Design" ADD CONSTRAINT "Design_aiDraftLogId_fkey" FOREIGN KEY ("aiDraftLogId") REFERENCES "AiDraftLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignComponent" ADD CONSTRAINT "DesignComponent_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionAsset" ADD CONSTRAINT "ProductionAsset_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorReviewLog" ADD CONSTRAINT "OperatorReviewLog_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorReviewLog" ADD CONSTRAINT "OperatorReviewLog_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Application data is accessed through Express and Prisma.
ALTER TABLE "AdminUser" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FilamentColor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ShopeeMapping" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Design" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DesignComponent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductionAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiDraftLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OperatorReviewLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

COMMIT;

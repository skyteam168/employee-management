-- CreateTable
CREATE TABLE `rec_appraisal_record` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `deptId` CHAR(36) NULL,
    `templateId` CHAR(36) NOT NULL,
    `templateCode` VARCHAR(32) NOT NULL,
    `templateNameZh` VARCHAR(120) NOT NULL,
    `templateNameVi` VARCHAR(120) NOT NULL,
    `templateNameEn` VARCHAR(120) NULL,
    `periodStart` DATE NOT NULL,
    `periodEnd` DATE NOT NULL,
    `totalScore` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `maxScore` DECIMAL(6, 2) NOT NULL,
    `gradeLevel` VARCHAR(16) NULL,
    `gradeNameZh` VARCHAR(64) NULL,
    `gradeNameVi` VARCHAR(64) NULL,
    `gradeNameEn` VARCHAR(64) NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING') NOT NULL DEFAULT 'DRAFT',
    `appraiserId` CHAR(36) NULL,
    `appraiserName` VARCHAR(64) NULL,
    `submittedAt` DATETIME(3) NULL,
    `submittedById` CHAR(36) NULL,
    `submittedBy` VARCHAR(64) NULL,
    `reviewedAt` DATETIME(3) NULL,
    `reviewerId` CHAR(36) NULL,
    `reviewerName` VARCHAR(64) NULL,
    `reviewComment` TEXT NULL,
    `appealReason` TEXT NULL,
    `appealedAt` DATETIME(3) NULL,
    `appealedById` CHAR(36) NULL,
    `appealedBy` VARCHAR(64) NULL,
    `appealResult` VARCHAR(16) NULL,
    `appealComment` TEXT NULL,
    `appealResolvedAt` DATETIME(3) NULL,
    `appealResolvedById` CHAR(36) NULL,
    `appealResolvedBy` VARCHAR(64) NULL,
    `remark` TEXT NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `rec_appraisal_record_code_key`(`code`),
    INDEX `rec_appraisal_record_employeeId_periodStart_idx`(`employeeId`, `periodStart`),
    INDEX `rec_appraisal_record_deptId_status_idx`(`deptId`, `status`),
    INDEX `rec_appraisal_record_templateId_idx`(`templateId`),
    INDEX `rec_appraisal_record_status_idx`(`status`),
    INDEX `rec_appraisal_record_periodStart_idx`(`periodStart`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_appraisal_score` (
    `id` CHAR(36) NOT NULL,
    `recordId` CHAR(36) NOT NULL,
    `indicatorId` CHAR(36) NULL,
    `nameZh` VARCHAR(64) NOT NULL,
    `nameVi` VARCHAR(64) NOT NULL,
    `nameEn` VARCHAR(64) NULL,
    `weight` DECIMAL(5, 2) NOT NULL,
    `maxScore` DECIMAL(6, 2) NOT NULL,
    `score` DECIMAL(6, 2) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `remark` VARCHAR(255) NULL,

    INDEX `rec_appraisal_score_recordId_idx`(`recordId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_appraisal_event` (
    `id` CHAR(36) NOT NULL,
    `recordId` CHAR(36) NOT NULL,
    `type` ENUM('CREATE', 'UPDATE', 'SUBMIT', 'APPROVE', 'REJECT', 'APPEAL', 'APPEAL_WITHDRAW', 'APPEAL_MAINTAIN', 'APPEAL_ADJUST', 'DELETE') NOT NULL,
    `fromStatus` ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING') NULL,
    `toStatus` ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'APPEALING') NULL,
    `actorId` CHAR(36) NULL,
    `actorName` VARCHAR(64) NULL,
    `comment` TEXT NULL,
    `scoreBefore` DECIMAL(6, 2) NULL,
    `scoreAfter` DECIMAL(6, 2) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `rec_appraisal_event_recordId_createdAt_idx`(`recordId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `rec_appraisal_record` ADD CONSTRAINT `rec_appraisal_record_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_appraisal_record` ADD CONSTRAINT `rec_appraisal_record_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `rec_appraisal_template`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_appraisal_score` ADD CONSTRAINT `rec_appraisal_score_recordId_fkey` FOREIGN KEY (`recordId`) REFERENCES `rec_appraisal_record`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_appraisal_event` ADD CONSTRAINT `rec_appraisal_event_recordId_fkey` FOREIGN KEY (`recordId`) REFERENCES `rec_appraisal_record`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

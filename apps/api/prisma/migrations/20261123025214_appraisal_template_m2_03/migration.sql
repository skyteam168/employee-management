-- CreateTable
CREATE TABLE `rec_appraisal_template` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(120) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `descZh` VARCHAR(500) NULL,
    `descVi` VARCHAR(500) NULL,
    `descEn` VARCHAR(500) NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `maxScore` DECIMAL(6, 2) NOT NULL DEFAULT 100,
    `totalWeight` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `remark` VARCHAR(500) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `rec_appraisal_template_code_key`(`code`),
    INDEX `rec_appraisal_template_status_idx`(`status`),
    INDEX `rec_appraisal_template_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_appraisal_template_indicator` (
    `id` CHAR(36) NOT NULL,
    `templateId` CHAR(36) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(120) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `weight` DECIMAL(5, 2) NOT NULL,
    `maxScore` DECIMAL(6, 2) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `remark` VARCHAR(255) NULL,

    INDEX `rec_appraisal_template_indicator_templateId_idx`(`templateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_appraisal_template_grade` (
    `id` CHAR(36) NOT NULL,
    `templateId` CHAR(36) NOT NULL,
    `level` VARCHAR(16) NOT NULL,
    `nameZh` VARCHAR(64) NOT NULL,
    `nameVi` VARCHAR(64) NOT NULL,
    `nameEn` VARCHAR(64) NULL,
    `minScore` DECIMAL(6, 2) NOT NULL,
    `maxScore` DECIMAL(6, 2) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    INDEX `rec_appraisal_template_grade_templateId_idx`(`templateId`),
    UNIQUE INDEX `rec_appraisal_template_grade_templateId_level_key`(`templateId`, `level`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `rec_appraisal_template_indicator` ADD CONSTRAINT `rec_appraisal_template_indicator_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `rec_appraisal_template`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_appraisal_template_grade` ADD CONSTRAINT `rec_appraisal_template_grade_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `rec_appraisal_template`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

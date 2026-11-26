-- CreateTable
CREATE TABLE `sel_election` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(120) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `year` INTEGER NOT NULL,
    `baseDate` DATE NOT NULL,
    `scopeDeptId` CHAR(36) NULL,
    `positionScope` VARCHAR(500) NULL,
    `status` ENUM('DRAFT', 'SCREENING', 'OPEN', 'CLOSED', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `remark` VARCHAR(500) NULL,
    `screenedAt` DATETIME(3) NULL,
    `screenedBy` CHAR(36) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `sel_election_code_key`(`code`),
    INDEX `sel_election_year_status_idx`(`year`, `status`),
    INDEX `sel_election_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sel_election_rule` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `type` ENUM('SENIORITY', 'APPRAISAL', 'EXAM', 'SKILL') NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `params` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sel_election_rule_electionId_type_key`(`electionId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sel_election_candidate` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `eligible` BOOLEAN NOT NULL DEFAULT false,
    `failReasons` JSON NOT NULL,
    `metrics` JSON NOT NULL,
    `snapshotAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sel_election_candidate_electionId_eligible_idx`(`electionId`, `eligible`),
    UNIQUE INDEX `sel_election_candidate_electionId_employeeId_key`(`electionId`, `employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sel_election_rule` ADD CONSTRAINT `sel_election_rule_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_candidate` ADD CONSTRAINT `sel_election_candidate_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_candidate` ADD CONSTRAINT `sel_election_candidate_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

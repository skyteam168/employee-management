-- AlterTable
ALTER TABLE `sel_election` ADD COLUMN `publishEndAt` DATETIME(3) NULL,
    ADD COLUMN `publishStartAt` DATETIME(3) NULL,
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `publishedBy` CHAR(36) NULL,
    ADD COLUMN `scoredAt` DATETIME(3) NULL,
    ADD COLUMN `scoredBy` CHAR(36) NULL,
    ADD COLUMN `scoringConfig` JSON NULL,
    ADD COLUMN `voteEndAt` DATETIME(3) NULL,
    ADD COLUMN `voteStartAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `sel_election_vote` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `voterEmployeeId` CHAR(36) NOT NULL,
    `candidateEmployeeId` CHAR(36) NOT NULL,
    `choice` ENUM('APPROVE', 'REJECT', 'ABSTAIN') NOT NULL,
    `comment` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sel_election_vote_electionId_candidateEmployeeId_idx`(`electionId`, `candidateEmployeeId`),
    INDEX `sel_election_vote_electionId_voterEmployeeId_idx`(`electionId`, `voterEmployeeId`),
    UNIQUE INDEX `sel_election_vote_electionId_voterEmployeeId_candidateEmploy_key`(`electionId`, `voterEmployeeId`, `candidateEmployeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sel_election_score` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `teamId` CHAR(36) NULL,
    `metrics` JSON NOT NULL,
    `dimensionScores` JSON NOT NULL,
    `objectiveScore` DECIMAL(5, 2) NOT NULL,
    `voteApprove` INTEGER NOT NULL DEFAULT 0,
    `voteReject` INTEGER NOT NULL DEFAULT 0,
    `voteAbstain` INTEGER NOT NULL DEFAULT 0,
    `voteApproveRate` DECIMAL(5, 2) NULL,
    `finalScore` DECIMAL(5, 2) NOT NULL,
    `rank` INTEGER NOT NULL,
    `elected` BOOLEAN NOT NULL DEFAULT false,
    `termLimitSkipped` BOOLEAN NOT NULL DEFAULT false,
    `snapshotAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sel_election_score_electionId_rank_idx`(`electionId`, `rank`),
    INDEX `sel_election_score_electionId_elected_idx`(`electionId`, `elected`),
    UNIQUE INDEX `sel_election_score_electionId_employeeId_key`(`electionId`, `employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sel_election_term` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `teamId` CHAR(36) NULL,
    `termNo` INTEGER NOT NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NOT NULL,
    `status` ENUM('ACTIVE', 'EXPIRED', 'TERMINATED') NOT NULL DEFAULT 'ACTIVE',
    `terminatedAt` DATETIME(3) NULL,
    `terminatedBy` CHAR(36) NULL,
    `terminateReason` VARCHAR(200) NULL,
    `createdBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sel_election_term_employeeId_teamId_idx`(`employeeId`, `teamId`),
    INDEX `sel_election_term_status_endDate_idx`(`status`, `endDate`),
    UNIQUE INDEX `sel_election_term_electionId_employeeId_key`(`electionId`, `employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sel_election_objection` (
    `id` CHAR(36) NOT NULL,
    `electionId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `candidateEmployeeId` CHAR(36) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `status` ENUM('PENDING', 'ACCEPTED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `handledBy` CHAR(36) NULL,
    `handledAt` DATETIME(3) NULL,
    `handleNote` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sel_election_objection_electionId_status_idx`(`electionId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sel_election_vote` ADD CONSTRAINT `sel_election_vote_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_vote` ADD CONSTRAINT `sel_election_vote_voterEmployeeId_fkey` FOREIGN KEY (`voterEmployeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_vote` ADD CONSTRAINT `sel_election_vote_candidateEmployeeId_fkey` FOREIGN KEY (`candidateEmployeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_score` ADD CONSTRAINT `sel_election_score_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_score` ADD CONSTRAINT `sel_election_score_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_term` ADD CONSTRAINT `sel_election_term_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_term` ADD CONSTRAINT `sel_election_term_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_objection` ADD CONSTRAINT `sel_election_objection_electionId_fkey` FOREIGN KEY (`electionId`) REFERENCES `sel_election`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_objection` ADD CONSTRAINT `sel_election_objection_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sel_election_objection` ADD CONSTRAINT `sel_election_objection_candidateEmployeeId_fkey` FOREIGN KEY (`candidateEmployeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

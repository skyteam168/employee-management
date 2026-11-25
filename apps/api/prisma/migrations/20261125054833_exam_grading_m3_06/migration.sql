-- AlterTable
ALTER TABLE `exam_attempt` ADD COLUMN `gradedAt` DATETIME(3) NULL,
    ADD COLUMN `gradedBy` CHAR(36) NULL,
    ADD COLUMN `gradingStatus` ENUM('PENDING', 'GRADED') NOT NULL DEFAULT 'PENDING',
    ADD COLUMN `objectiveScore` DECIMAL(6, 2) NULL,
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `publishedBy` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `exam_attempt_answer` ADD COLUMN `autoGraded` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `comment` VARCHAR(500) NULL,
    ADD COLUMN `gradedAt` DATETIME(3) NULL,
    ADD COLUMN `gradedBy` CHAR(36) NULL;

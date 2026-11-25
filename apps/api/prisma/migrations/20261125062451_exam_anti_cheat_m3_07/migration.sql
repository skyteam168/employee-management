-- AlterTable
ALTER TABLE `exam_attempt` ADD COLUMN `lastSwitchAt` DATETIME(3) NULL,
    ADD COLUMN `switchCount` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `exam_task` ADD COLUMN `shuffleOptions` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `shuffleQuestions` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `exam_attempt_question` (
    `id` CHAR(36) NOT NULL,
    `attemptId` CHAR(36) NOT NULL,
    `paperQuestionId` CHAR(36) NOT NULL,
    `sortOrder` INTEGER NOT NULL,
    `optionOrderJson` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_attempt_question_attemptId_sortOrder_idx`(`attemptId`, `sortOrder`),
    UNIQUE INDEX `exam_attempt_question_attemptId_paperQuestionId_key`(`attemptId`, `paperQuestionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_attempt_event` (
    `id` CHAR(36) NOT NULL,
    `attemptId` CHAR(36) NOT NULL,
    `kind` ENUM('VISIBILITY_HIDDEN', 'WINDOW_BLUR') NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `durationSeconds` INTEGER NULL,
    `userAgent` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_attempt_event_attemptId_occurredAt_idx`(`attemptId`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `exam_attempt_question` ADD CONSTRAINT `exam_attempt_question_attemptId_fkey` FOREIGN KEY (`attemptId`) REFERENCES `exam_attempt`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_attempt_question` ADD CONSTRAINT `exam_attempt_question_paperQuestionId_fkey` FOREIGN KEY (`paperQuestionId`) REFERENCES `exam_paper_question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_attempt_event` ADD CONSTRAINT `exam_attempt_event_attemptId_fkey` FOREIGN KEY (`attemptId`) REFERENCES `exam_attempt`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

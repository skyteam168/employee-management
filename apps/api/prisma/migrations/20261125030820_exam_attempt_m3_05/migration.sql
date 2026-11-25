-- AlterTable
ALTER TABLE `sys_user` ADD COLUMN `mustChangePassword` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `exam_attempt` (
    `id` CHAR(36) NOT NULL,
    `taskId` CHAR(36) NOT NULL,
    `paperId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `attemptNo` INTEGER NOT NULL,
    `status` ENUM('IN_PROGRESS', 'SUBMITTED', 'EXPIRED') NOT NULL DEFAULT 'IN_PROGRESS',
    `startedAt` DATETIME(3) NOT NULL,
    `deadlineAt` DATETIME(3) NOT NULL,
    `submittedAt` DATETIME(3) NULL,
    `lastSavedAt` DATETIME(3) NULL,
    `answeredCount` INTEGER NOT NULL DEFAULT 0,
    `score` DECIMAL(6, 2) NULL,
    `passed` BOOLEAN NULL,
    `deviceInfo` VARCHAR(200) NULL,
    `interruptedCount` INTEGER NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `exam_attempt_employeeId_status_idx`(`employeeId`, `status`),
    INDEX `exam_attempt_taskId_status_idx`(`taskId`, `status`),
    UNIQUE INDEX `exam_attempt_taskId_employeeId_attemptNo_key`(`taskId`, `employeeId`, `attemptNo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_attempt_answer` (
    `id` CHAR(36) NOT NULL,
    `attemptId` CHAR(36) NOT NULL,
    `paperQuestionId` CHAR(36) NOT NULL,
    `questionId` CHAR(36) NOT NULL,
    `answerJson` TEXT NOT NULL,
    `answeredAt` DATETIME(3) NOT NULL,
    `score` DECIMAL(6, 2) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `exam_attempt_answer_attemptId_idx`(`attemptId`),
    INDEX `exam_attempt_answer_questionId_idx`(`questionId`),
    UNIQUE INDEX `exam_attempt_answer_attemptId_paperQuestionId_key`(`attemptId`, `paperQuestionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `exam_attempt` ADD CONSTRAINT `exam_attempt_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `exam_task`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_attempt` ADD CONSTRAINT `exam_attempt_paperId_fkey` FOREIGN KEY (`paperId`) REFERENCES `exam_paper`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_attempt` ADD CONSTRAINT `exam_attempt_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_attempt_answer` ADD CONSTRAINT `exam_attempt_answer_attemptId_fkey` FOREIGN KEY (`attemptId`) REFERENCES `exam_attempt`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

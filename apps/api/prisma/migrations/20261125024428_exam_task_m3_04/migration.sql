-- CreateTable
CREATE TABLE `exam_task` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `paperId` CHAR(36) NOT NULL,
    `titleZh` VARCHAR(200) NOT NULL,
    `titleVi` VARCHAR(200) NOT NULL,
    `titleEn` VARCHAR(200) NULL,
    `remark` TEXT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `maxAttempts` INTEGER NOT NULL DEFAULT 1,
    `status` ENUM('DRAFT', 'PUBLISHED', 'CLOSED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `publishedAt` DATETIME(3) NULL,
    `closedAt` DATETIME(3) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `exam_task_code_key`(`code`),
    INDEX `exam_task_paperId_idx`(`paperId`),
    INDEX `exam_task_status_idx`(`status`),
    INDEX `exam_task_startAt_endAt_idx`(`startAt`, `endAt`),
    INDEX `exam_task_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_task_target` (
    `id` CHAR(36) NOT NULL,
    `taskId` CHAR(36) NOT NULL,
    `targetType` ENUM('DEPT', 'POSITION', 'EMPLOYEE') NOT NULL,
    `deptId` CHAR(36) NULL,
    `positionId` CHAR(36) NULL,
    `employeeId` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_task_target_taskId_idx`(`taskId`),
    INDEX `exam_task_target_deptId_idx`(`deptId`),
    INDEX `exam_task_target_positionId_idx`(`positionId`),
    INDEX `exam_task_target_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_task_participant` (
    `id` CHAR(36) NOT NULL,
    `taskId` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `sourceType` ENUM('DEPT', 'POSITION', 'EMPLOYEE') NOT NULL,
    `sourceTargetId` CHAR(36) NULL,
    `attemptCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_task_participant_taskId_idx`(`taskId`),
    INDEX `exam_task_participant_employeeId_idx`(`employeeId`),
    UNIQUE INDEX `exam_task_participant_taskId_employeeId_key`(`taskId`, `employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `exam_task` ADD CONSTRAINT `exam_task_paperId_fkey` FOREIGN KEY (`paperId`) REFERENCES `exam_paper`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_target` ADD CONSTRAINT `exam_task_target_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `exam_task`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_target` ADD CONSTRAINT `exam_task_target_deptId_fkey` FOREIGN KEY (`deptId`) REFERENCES `sys_dept`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_target` ADD CONSTRAINT `exam_task_target_positionId_fkey` FOREIGN KEY (`positionId`) REFERENCES `sys_position`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_target` ADD CONSTRAINT `exam_task_target_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_participant` ADD CONSTRAINT `exam_task_participant_taskId_fkey` FOREIGN KEY (`taskId`) REFERENCES `exam_task`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_task_participant` ADD CONSTRAINT `exam_task_participant_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

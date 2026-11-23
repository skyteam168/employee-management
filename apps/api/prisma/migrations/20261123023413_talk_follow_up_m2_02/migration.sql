-- CreateTable
CREATE TABLE `rec_talk_follow_up` (
    `id` CHAR(36) NOT NULL,
    `talkId` CHAR(36) NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `ownerId` CHAR(36) NULL,
    `ownerName` VARCHAR(64) NULL,
    `dueDate` DATE NOT NULL,
    `status` ENUM('PENDING', 'DONE') NOT NULL DEFAULT 'PENDING',
    `doneAt` DATETIME(3) NULL,
    `remark` TEXT NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `rec_talk_follow_up_talkId_idx`(`talkId`),
    INDEX `rec_talk_follow_up_status_dueDate_idx`(`status`, `dueDate`),
    INDEX `rec_talk_follow_up_ownerId_status_idx`(`ownerId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `rec_talk_follow_up` ADD CONSTRAINT `rec_talk_follow_up_talkId_fkey` FOREIGN KEY (`talkId`) REFERENCES `rec_talk`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_talk_follow_up` ADD CONSTRAINT `rec_talk_follow_up_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `hr_employee`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

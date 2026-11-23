-- CreateTable
CREATE TABLE `rec_talk` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `talkAt` DATE NOT NULL,
    `type` VARCHAR(30) NOT NULL,
    `secrecy` ENUM('NORMAL', 'INTERNAL', 'CONFIDENTIAL') NOT NULL DEFAULT 'NORMAL',
    `topic` VARCHAR(255) NOT NULL,
    `content` TEXT NULL,
    `talkerId` CHAR(36) NULL,
    `talkerName` VARCHAR(64) NULL,
    `deptId` CHAR(36) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `rec_talk_employeeId_talkAt_idx`(`employeeId`, `talkAt`),
    INDEX `rec_talk_deptId_idx`(`deptId`),
    INDEX `rec_talk_talkAt_idx`(`talkAt`),
    INDEX `rec_talk_type_idx`(`type`),
    INDEX `rec_talk_secrecy_idx`(`secrecy`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_talk_participant` (
    `id` CHAR(36) NOT NULL,
    `talkId` CHAR(36) NOT NULL,
    `role` ENUM('TALKER', 'PARTICIPANT', 'RECORDER') NOT NULL DEFAULT 'PARTICIPANT',
    `name` VARCHAR(64) NOT NULL,
    `employeeId` CHAR(36) NULL,
    `userId` CHAR(36) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    INDEX `rec_talk_participant_talkId_idx`(`talkId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rec_talk_attachment` (
    `id` CHAR(36) NOT NULL,
    `talkId` CHAR(36) NOT NULL,
    `fileId` CHAR(36) NOT NULL,
    `objectKey` VARCHAR(255) NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(120) NULL,
    `size` INTEGER NOT NULL DEFAULT 0,
    `uploadedBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `rec_talk_attachment_talkId_idx`(`talkId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `rec_talk` ADD CONSTRAINT `rec_talk_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_talk_participant` ADD CONSTRAINT `rec_talk_participant_talkId_fkey` FOREIGN KEY (`talkId`) REFERENCES `rec_talk`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rec_talk_attachment` ADD CONSTRAINT `rec_talk_attachment_talkId_fkey` FOREIGN KEY (`talkId`) REFERENCES `rec_talk`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

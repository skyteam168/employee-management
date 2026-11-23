-- AlterTable
ALTER TABLE `hr_skill_level` ADD COLUMN `descEn` VARCHAR(255) NULL;

-- CreateTable
CREATE TABLE `hr_position_skill` (
    `id` CHAR(36) NOT NULL,
    `positionId` CHAR(36) NOT NULL,
    `skillId` CHAR(36) NOT NULL,
    `requiredLevel` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `hr_position_skill_skillId_idx`(`skillId`),
    UNIQUE INDEX `hr_position_skill_positionId_skillId_key`(`positionId`, `skillId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `hr_position_skill` ADD CONSTRAINT `hr_position_skill_positionId_fkey` FOREIGN KEY (`positionId`) REFERENCES `sys_position`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_position_skill` ADD CONSTRAINT `hr_position_skill_skillId_fkey` FOREIGN KEY (`skillId`) REFERENCES `hr_skill`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

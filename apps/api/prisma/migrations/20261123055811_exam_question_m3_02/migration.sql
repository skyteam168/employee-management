-- AlterTable
ALTER TABLE `exam_question` ADD COLUMN `difficulty` ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `reviewRemark` VARCHAR(500) NULL,
    ADD COLUMN `reviewedAt` DATETIME(3) NULL,
    ADD COLUMN `reviewedBy` CHAR(36) NULL,
    ADD COLUMN `status` ENUM('DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED') NOT NULL DEFAULT 'DRAFT';

-- CreateTable
CREATE TABLE `exam_knowledge_point` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `nameZh` VARCHAR(100) NOT NULL,
    `nameVi` VARCHAR(100) NOT NULL,
    `nameEn` VARCHAR(100) NULL,
    `description` VARCHAR(500) NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `exam_knowledge_point_code_key`(`code`),
    INDEX `exam_knowledge_point_enabled_sortOrder_idx`(`enabled`, `sortOrder`),
    INDEX `exam_knowledge_point_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_question_knowledge_point` (
    `questionId` CHAR(36) NOT NULL,
    `knowledgePointId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_question_knowledge_point_knowledgePointId_idx`(`knowledgePointId`),
    PRIMARY KEY (`questionId`, `knowledgePointId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `exam_question_status_idx` ON `exam_question`(`status`);

-- CreateIndex
CREATE INDEX `exam_question_difficulty_idx` ON `exam_question`(`difficulty`);

-- AddForeignKey
ALTER TABLE `exam_question_knowledge_point` ADD CONSTRAINT `exam_question_knowledge_point_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `exam_question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_question_knowledge_point` ADD CONSTRAINT `exam_question_knowledge_point_knowledgePointId_fkey` FOREIGN KEY (`knowledgePointId`) REFERENCES `exam_knowledge_point`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

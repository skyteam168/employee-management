-- CreateTable
CREATE TABLE `exam_paper` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `titleZh` VARCHAR(200) NOT NULL,
    `titleVi` VARCHAR(200) NOT NULL,
    `titleEn` VARCHAR(200) NULL,
    `remark` TEXT NULL,
    `mode` ENUM('MANUAL', 'RANDOM') NOT NULL DEFAULT 'MANUAL',
    `totalScore` DECIMAL(6, 2) NOT NULL,
    `passScore` DECIMAL(6, 2) NOT NULL,
    `durationMinutes` INTEGER NOT NULL DEFAULT 60,
    `status` ENUM('DRAFT', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `publishedAt` DATETIME(3) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `exam_paper_code_key`(`code`),
    INDEX `exam_paper_status_idx`(`status`),
    INDEX `exam_paper_mode_idx`(`mode`),
    INDEX `exam_paper_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_paper_question` (
    `id` CHAR(36) NOT NULL,
    `paperId` CHAR(36) NOT NULL,
    `questionId` CHAR(36) NOT NULL,
    `score` DECIMAL(6, 2) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_paper_question_paperId_sortOrder_idx`(`paperId`, `sortOrder`),
    INDEX `exam_paper_question_questionId_idx`(`questionId`),
    UNIQUE INDEX `exam_paper_question_paperId_questionId_key`(`paperId`, `questionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_paper_rule` (
    `id` CHAR(36) NOT NULL,
    `paperId` CHAR(36) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `type` ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER', 'PRACTICAL') NULL,
    `difficulty` ENUM('EASY', 'MEDIUM', 'HARD') NULL,
    `knowledgePointId` CHAR(36) NULL,
    `count` INTEGER NOT NULL,
    `score` DECIMAL(6, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `exam_paper_rule_paperId_sortOrder_idx`(`paperId`, `sortOrder`),
    INDEX `exam_paper_rule_knowledgePointId_idx`(`knowledgePointId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `exam_paper_question` ADD CONSTRAINT `exam_paper_question_paperId_fkey` FOREIGN KEY (`paperId`) REFERENCES `exam_paper`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_paper_question` ADD CONSTRAINT `exam_paper_question_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `exam_question`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_paper_rule` ADD CONSTRAINT `exam_paper_rule_paperId_fkey` FOREIGN KEY (`paperId`) REFERENCES `exam_paper`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_paper_rule` ADD CONSTRAINT `exam_paper_rule_knowledgePointId_fkey` FOREIGN KEY (`knowledgePointId`) REFERENCES `exam_knowledge_point`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

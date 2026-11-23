-- CreateTable
CREATE TABLE `exam_question` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `type` ENUM('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER', 'PRACTICAL') NOT NULL,
    `contentZh` TEXT NOT NULL,
    `contentVi` TEXT NOT NULL,
    `contentEn` TEXT NULL,
    `fillAnswers` TEXT NULL,
    `answerZh` TEXT NULL,
    `answerVi` TEXT NULL,
    `analysisZh` TEXT NULL,
    `analysisVi` TEXT NULL,
    `score` DECIMAL(6, 2) NOT NULL DEFAULT 5,
    `remark` VARCHAR(500) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `exam_question_code_key`(`code`),
    INDEX `exam_question_type_idx`(`type`),
    INDEX `exam_question_deletedAt_idx`(`deletedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_question_option` (
    `id` CHAR(36) NOT NULL,
    `questionId` CHAR(36) NOT NULL,
    `optionKey` VARCHAR(8) NOT NULL,
    `textZh` VARCHAR(500) NOT NULL,
    `textVi` VARCHAR(500) NOT NULL,
    `textEn` VARCHAR(500) NULL,
    `isCorrect` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    INDEX `exam_question_option_questionId_idx`(`questionId`),
    UNIQUE INDEX `exam_question_option_questionId_optionKey_key`(`questionId`, `optionKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_question_rubric` (
    `id` CHAR(36) NOT NULL,
    `questionId` CHAR(36) NOT NULL,
    `itemZh` VARCHAR(200) NOT NULL,
    `itemVi` VARCHAR(200) NOT NULL,
    `itemEn` VARCHAR(200) NULL,
    `maxScore` DECIMAL(6, 2) NOT NULL,
    `criteriaZh` VARCHAR(500) NULL,
    `criteriaVi` VARCHAR(500) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    INDEX `exam_question_rubric_questionId_idx`(`questionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `exam_question_option` ADD CONSTRAINT `exam_question_option_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `exam_question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_question_rubric` ADD CONSTRAINT `exam_question_rubric_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `exam_question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

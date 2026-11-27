-- CreateTable
CREATE TABLE `webhook_subscription` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `url` VARCHAR(512) NOT NULL,
    `secretCipher` VARCHAR(512) NOT NULL,
    `secretLast4` VARCHAR(4) NOT NULL,
    `eventTypes` JSON NOT NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `description` VARCHAR(255) NULL,
    `lastDeliveredAt` DATETIME(3) NULL,
    `lastFailedAt` DATETIME(3) NULL,
    `failureStreak` INTEGER NOT NULL DEFAULT 0,
    `createdBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `webhook_subscription_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `outbox_event` (
    `id` CHAR(36) NOT NULL,
    `eventType` VARCHAR(64) NOT NULL,
    `aggregateType` VARCHAR(32) NOT NULL,
    `aggregateId` CHAR(36) NOT NULL,
    `payload` JSON NOT NULL,
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deliveryCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `outbox_event_eventType_occurredAt_idx`(`eventType`, `occurredAt`),
    INDEX `outbox_event_aggregateType_aggregateId_idx`(`aggregateType`, `aggregateId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `outbox_delivery` (
    `id` CHAR(36) NOT NULL,
    `eventId` CHAR(36) NOT NULL,
    `subscriptionId` CHAR(36) NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    `attemptCount` INTEGER NOT NULL DEFAULT 0,
    `nextRetryAt` DATETIME(3) NULL,
    `responseStatus` INTEGER NULL,
    `lastError` VARCHAR(500) NULL,
    `latencyMs` INTEGER NULL,
    `deliveredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `outbox_delivery_status_nextRetryAt_idx`(`status`, `nextRetryAt`),
    INDEX `outbox_delivery_subscriptionId_createdAt_idx`(`subscriptionId`, `createdAt`),
    UNIQUE INDEX `outbox_delivery_eventId_subscriptionId_key`(`eventId`, `subscriptionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `outbox_delivery` ADD CONSTRAINT `outbox_delivery_eventId_fkey` FOREIGN KEY (`eventId`) REFERENCES `outbox_event`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `outbox_delivery` ADD CONSTRAINT `outbox_delivery_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `webhook_subscription`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE `mcp_call_log` ADD COLUMN `confirmTokenId` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `mcp_confirm_token` (
    `id` CHAR(36) NOT NULL,
    `agentClientId` CHAR(36) NOT NULL,
    `toolName` VARCHAR(80) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `argsHash` CHAR(64) NOT NULL,
    `humanSummary` JSON NOT NULL,
    `locale` VARCHAR(10) NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `issuedTraceId` VARCHAR(64) NOT NULL,
    `usedTraceId` VARCHAR(64) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `mcp_confirm_token_tokenHash_key`(`tokenHash`),
    INDEX `mcp_confirm_token_agentClientId_status_expiresAt_idx`(`agentClientId`, `status`, `expiresAt`),
    INDEX `mcp_confirm_token_argsHash_idx`(`argsHash`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `mcp_call_log_confirmTokenId_idx` ON `mcp_call_log`(`confirmTokenId`);

-- AddForeignKey
ALTER TABLE `mcp_confirm_token` ADD CONSTRAINT `mcp_confirm_token_agentClientId_fkey` FOREIGN KEY (`agentClientId`) REFERENCES `agent_client`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

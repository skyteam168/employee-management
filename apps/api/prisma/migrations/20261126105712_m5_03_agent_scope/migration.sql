-- AlterTable
ALTER TABLE `agent_client` ADD COLUMN `scopeDeptIds` JSON NULL,
    ADD COLUMN `scopeMode` ENUM('INHERIT', 'DEPT', 'SELF') NOT NULL DEFAULT 'INHERIT';

-- CreateIndex
CREATE INDEX `agent_client_scopeMode_idx` ON `agent_client`(`scopeMode`);

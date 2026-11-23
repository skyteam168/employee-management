-- CreateTable
CREATE TABLE `sys_dept` (
    `id` CHAR(36) NOT NULL,
    `parentId` CHAR(36) NULL,
    `code` VARCHAR(50) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(160) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `type` ENUM('FACTORY', 'WORKSHOP', 'DEPARTMENT', 'TEAM') NOT NULL,
    `path` VARCHAR(600) NOT NULL,
    `level` INTEGER NOT NULL DEFAULT 1,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `leaderEmployeeId` CHAR(36) NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `sys_dept_code_key`(`code`),
    INDEX `sys_dept_parentId_idx`(`parentId`),
    INDEX `sys_dept_path_idx`(`path`),
    INDEX `sys_dept_type_idx`(`type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_position` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(160) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `deptId` CHAR(36) NULL,
    `level` INTEGER NOT NULL DEFAULT 1,
    `status` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sys_position_code_key`(`code`),
    INDEX `sys_position_deptId_idx`(`deptId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_user` (
    `id` CHAR(36) NOT NULL,
    `username` VARCHAR(64) NOT NULL,
    `password` VARCHAR(120) NOT NULL,
    `displayName` VARCHAR(100) NOT NULL,
    `email` VARCHAR(150) NULL,
    `mobile` VARCHAR(30) NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `employeeId` CHAR(36) NULL,
    `lastLoginAt` DATETIME(3) NULL,
    `loginFailCount` INTEGER NOT NULL DEFAULT 0,
    `lockedUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `sys_user_username_key`(`username`),
    UNIQUE INDEX `sys_user_employeeId_key`(`employeeId`),
    INDEX `sys_user_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_role` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `nameZh` VARCHAR(100) NOT NULL,
    `nameVi` VARCHAR(140) NOT NULL,
    `nameEn` VARCHAR(100) NULL,
    `description` VARCHAR(255) NULL,
    `isSystem` BOOLEAN NOT NULL DEFAULT false,
    `status` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `sys_role_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_permission` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(120) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(160) NOT NULL,
    `nameEn` VARCHAR(120) NOT NULL,
    `module` VARCHAR(50) NOT NULL,
    `type` ENUM('MENU', 'BUTTON', 'API') NOT NULL DEFAULT 'API',
    `parentCode` VARCHAR(120) NULL,
    `routePath` VARCHAR(200) NULL,
    `icon` VARCHAR(60) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `sys_permission_code_key`(`code`),
    INDEX `sys_permission_module_idx`(`module`),
    INDEX `sys_permission_parentCode_idx`(`parentCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_user_role` (
    `userId` CHAR(36) NOT NULL,
    `roleId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`userId`, `roleId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_role_permission` (
    `roleId` CHAR(36) NOT NULL,
    `permissionId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`roleId`, `permissionId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_role_data_scope` (
    `id` CHAR(36) NOT NULL,
    `roleId` CHAR(36) NOT NULL,
    `scopeType` ENUM('ALL', 'DEPT', 'SELF') NOT NULL,
    `scopeId` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sys_role_data_scope_roleId_idx`(`roleId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_dict` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(60) NOT NULL,
    `nameZh` VARCHAR(100) NOT NULL,
    `nameVi` VARCHAR(140) NOT NULL,
    `nameEn` VARCHAR(100) NULL,
    `remark` VARCHAR(255) NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sys_dict_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_dict_item` (
    `id` CHAR(36) NOT NULL,
    `dictId` CHAR(36) NOT NULL,
    `itemKey` VARCHAR(60) NOT NULL,
    `labelZh` VARCHAR(120) NOT NULL,
    `labelVi` VARCHAR(160) NOT NULL,
    `labelEn` VARCHAR(120) NULL,
    `value` VARCHAR(120) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `status` INTEGER NOT NULL DEFAULT 1,

    UNIQUE INDEX `sys_dict_item_dictId_itemKey_key`(`dictId`, `itemKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_file` (
    `id` CHAR(36) NOT NULL,
    `bucket` VARCHAR(60) NOT NULL DEFAULT 'local',
    `objectKey` VARCHAR(255) NOT NULL,
    `originalName` VARCHAR(255) NOT NULL,
    `mimeType` VARCHAR(120) NULL,
    `size` INTEGER NOT NULL DEFAULT 0,
    `sha256` CHAR(64) NULL,
    `bizType` VARCHAR(50) NULL,
    `uploadedBy` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sys_file_bizType_idx`(`bizType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sys_audit_log` (
    `id` CHAR(36) NOT NULL,
    `traceId` VARCHAR(64) NULL,
    `userId` CHAR(36) NULL,
    `username` VARCHAR(64) NULL,
    `module` VARCHAR(50) NOT NULL,
    `action` VARCHAR(60) NOT NULL,
    `targetType` VARCHAR(50) NULL,
    `targetId` VARCHAR(64) NULL,
    `method` VARCHAR(10) NULL,
    `path` VARCHAR(255) NULL,
    `ip` VARCHAR(64) NULL,
    `userAgent` VARCHAR(255) NULL,
    `payload` JSON NULL,
    `success` BOOLEAN NOT NULL DEFAULT true,
    `errorCode` INTEGER NULL,
    `durationMs` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sys_audit_log_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `sys_audit_log_module_createdAt_idx`(`module`, `createdAt`),
    INDEX `sys_audit_log_targetType_targetId_idx`(`targetType`, `targetId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee` (
    `id` CHAR(36) NOT NULL,
    `employeeNo` VARCHAR(40) NOT NULL,
    `nameZh` VARCHAR(120) NULL,
    `nameVi` VARCHAR(160) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `nameViNormalized` VARCHAR(160) NULL,
    `displayName` VARCHAR(160) NOT NULL,
    `gender` ENUM('MALE', 'FEMALE', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    `birthDate` DATE NULL,
    `nationality` VARCHAR(60) NULL,
    `idCardNo` VARCHAR(255) NULL,
    `idCardNoMask` VARCHAR(40) NULL,
    `idIssueDate` DATE NULL,
    `idIssuePlace` VARCHAR(200) NULL,
    `maritalStatus` VARCHAR(30) NULL,
    `deptId` CHAR(36) NOT NULL,
    `workshopId` CHAR(36) NULL,
    `departmentId` CHAR(36) NULL,
    `teamId` CHAR(36) NULL,
    `positionId` CHAR(36) NULL,
    `positionName` VARCHAR(120) NULL,
    `employeeType` ENUM('STAFF', 'CADRE') NOT NULL DEFAULT 'STAFF',
    `employmentStatus` ENUM('PROBATION', 'ACTIVE', 'SUSPENDED', 'RESIGNED') NOT NULL DEFAULT 'ACTIVE',
    `hireDate` DATE NOT NULL,
    `leaveDate` DATE NULL,
    `resignReason` VARCHAR(255) NULL,
    `currentTask` VARCHAR(255) NULL,
    `currentStation` VARCHAR(120) NULL,
    `currentShift` VARCHAR(60) NULL,
    `phone` VARCHAR(30) NULL,
    `mobile` VARCHAR(30) NULL,
    `email` VARCHAR(150) NULL,
    `homeAddress` VARCHAR(255) NULL,
    `permanentAddress` VARCHAR(255) NULL,
    `hobbies` TEXT NULL,
    `habits` TEXT NULL,
    `note` TEXT NULL,
    `photoFileId` CHAR(36) NULL,
    `createdBy` CHAR(36) NULL,
    `updatedBy` CHAR(36) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    UNIQUE INDEX `hr_employee_employeeNo_key`(`employeeNo`),
    INDEX `hr_employee_deptId_idx`(`deptId`),
    INDEX `hr_employee_workshopId_idx`(`workshopId`),
    INDEX `hr_employee_departmentId_idx`(`departmentId`),
    INDEX `hr_employee_teamId_idx`(`teamId`),
    INDEX `hr_employee_employmentStatus_idx`(`employmentStatus`),
    INDEX `hr_employee_employeeType_idx`(`employeeType`),
    INDEX `hr_employee_hireDate_idx`(`hireDate`),
    INDEX `hr_employee_nameViNormalized_idx`(`nameViNormalized`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_education` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `school` VARCHAR(160) NOT NULL,
    `major` VARCHAR(120) NULL,
    `degree` VARCHAR(60) NULL,
    `startDate` DATE NULL,
    `endDate` DATE NULL,
    `graduated` BOOLEAN NOT NULL DEFAULT true,
    `remark` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `hr_employee_education_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_contract` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `contractNo` VARCHAR(60) NOT NULL,
    `contractType` VARCHAR(40) NOT NULL,
    `startDate` DATE NOT NULL,
    `endDate` DATE NULL,
    `signDate` DATE NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    `remark` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `hr_employee_contract_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_transfer` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `fromDeptId` CHAR(36) NULL,
    `toDeptId` CHAR(36) NOT NULL,
    `transferDate` DATE NOT NULL,
    `reason` VARCHAR(255) NULL,
    `remark` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `hr_employee_transfer_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_emergency` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `contactName` VARCHAR(120) NOT NULL,
    `relation` VARCHAR(40) NULL,
    `phone` VARCHAR(30) NULL,
    `address` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `hr_employee_emergency_employeeId_idx`(`employeeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_skill` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `nameZh` VARCHAR(120) NOT NULL,
    `nameVi` VARCHAR(160) NOT NULL,
    `nameEn` VARCHAR(120) NULL,
    `category` VARCHAR(60) NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `hr_skill_code_key`(`code`),
    INDEX `hr_skill_category_idx`(`category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_skill_level` (
    `id` CHAR(36) NOT NULL,
    `skillId` CHAR(36) NOT NULL,
    `level` INTEGER NOT NULL,
    `descZh` VARCHAR(255) NOT NULL,
    `descVi` VARCHAR(255) NOT NULL,

    UNIQUE INDEX `hr_skill_level_skillId_level_key`(`skillId`, `level`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_skill` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `skillId` CHAR(36) NOT NULL,
    `level` INTEGER NOT NULL DEFAULT 1,
    `assessedAt` DATE NULL,
    `assessedBy` CHAR(36) NULL,
    `remark` VARCHAR(255) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `hr_employee_skill_skillId_idx`(`skillId`),
    UNIQUE INDEX `hr_employee_skill_employeeId_skillId_key`(`employeeId`, `skillId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hr_employee_certificate` (
    `id` CHAR(36) NOT NULL,
    `employeeId` CHAR(36) NOT NULL,
    `certName` VARCHAR(160) NOT NULL,
    `certNo` VARCHAR(80) NULL,
    `issuer` VARCHAR(160) NULL,
    `issueDate` DATE NULL,
    `expireDate` DATE NULL,
    `fileId` CHAR(36) NULL,
    `remark` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `hr_employee_certificate_employeeId_idx`(`employeeId`),
    INDEX `hr_employee_certificate_expireDate_idx`(`expireDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `agent_client` (
    `id` CHAR(36) NOT NULL,
    `clientId` VARCHAR(64) NOT NULL,
    `clientSecretHash` VARCHAR(120) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` VARCHAR(255) NULL,
    `ownerUserId` CHAR(36) NOT NULL,
    `status` INTEGER NOT NULL DEFAULT 1,
    `lastUsedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `agent_client_clientId_key`(`clientId`),
    INDEX `agent_client_ownerUserId_idx`(`ownerUserId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `agent_tool_grant` (
    `id` CHAR(36) NOT NULL,
    `agentClientId` CHAR(36) NOT NULL,
    `toolName` VARCHAR(80) NOT NULL,
    `mode` VARCHAR(10) NOT NULL DEFAULT 'READ',
    `allowSensitive` BOOLEAN NOT NULL DEFAULT false,
    `requiresConfirmation` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `agent_tool_grant_agentClientId_toolName_key`(`agentClientId`, `toolName`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mcp_call_log` (
    `id` CHAR(36) NOT NULL,
    `agentClientId` CHAR(36) NOT NULL,
    `toolName` VARCHAR(80) NOT NULL,
    `requestSummary` JSON NULL,
    `resultCount` INTEGER NULL,
    `maskedFields` VARCHAR(255) NULL,
    `latencyMs` INTEGER NULL,
    `success` BOOLEAN NOT NULL DEFAULT true,
    `errorCode` INTEGER NULL,
    `traceId` VARCHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mcp_call_log_agentClientId_createdAt_idx`(`agentClientId`, `createdAt`),
    INDEX `mcp_call_log_toolName_createdAt_idx`(`toolName`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sys_dept` ADD CONSTRAINT `sys_dept_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `sys_dept`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_user` ADD CONSTRAINT `sys_user_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_user_role` ADD CONSTRAINT `sys_user_role_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `sys_user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_user_role` ADD CONSTRAINT `sys_user_role_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `sys_role`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_role_permission` ADD CONSTRAINT `sys_role_permission_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `sys_role`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_role_permission` ADD CONSTRAINT `sys_role_permission_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `sys_permission`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_role_data_scope` ADD CONSTRAINT `sys_role_data_scope_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `sys_role`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sys_dict_item` ADD CONSTRAINT `sys_dict_item_dictId_fkey` FOREIGN KEY (`dictId`) REFERENCES `sys_dict`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee` ADD CONSTRAINT `hr_employee_deptId_fkey` FOREIGN KEY (`deptId`) REFERENCES `sys_dept`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee` ADD CONSTRAINT `hr_employee_positionId_fkey` FOREIGN KEY (`positionId`) REFERENCES `sys_position`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_education` ADD CONSTRAINT `hr_employee_education_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_contract` ADD CONSTRAINT `hr_employee_contract_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_transfer` ADD CONSTRAINT `hr_employee_transfer_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_emergency` ADD CONSTRAINT `hr_employee_emergency_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_skill_level` ADD CONSTRAINT `hr_skill_level_skillId_fkey` FOREIGN KEY (`skillId`) REFERENCES `hr_skill`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_skill` ADD CONSTRAINT `hr_employee_skill_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_skill` ADD CONSTRAINT `hr_employee_skill_skillId_fkey` FOREIGN KEY (`skillId`) REFERENCES `hr_skill`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hr_employee_certificate` ADD CONSTRAINT `hr_employee_certificate_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `hr_employee`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `agent_tool_grant` ADD CONSTRAINT `agent_tool_grant_agentClientId_fkey` FOREIGN KEY (`agentClientId`) REFERENCES `agent_client`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mcp_call_log` ADD CONSTRAINT `mcp_call_log_agentClientId_fkey` FOREIGN KEY (`agentClientId`) REFERENCES `agent_client`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

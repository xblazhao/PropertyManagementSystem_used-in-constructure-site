CREATE TABLE IF NOT EXISTS wuye_business_record (
    module VARCHAR(64) NOT NULL COMMENT '业务模块标识',
    record_id VARCHAR(64) NOT NULL COMMENT '业务记录ID',
    project_id VARCHAR(64) NULL COMMENT '所属项目ID',
    record_status VARCHAR(64) NULL COMMENT '审批或业务状态',
    bill_no VARCHAR(96) NULL COMMENT '业务单号',
    business_month VARCHAR(7) NULL COMMENT '业务归属月份',
    created_at DATETIME NULL COMMENT '创建时间',
    updated_at DATETIME NULL COMMENT '最后修改时间',
    data_json JSON NOT NULL COMMENT '完整业务字段JSON',
    PRIMARY KEY (module, record_id),
    KEY idx_wuye_project_status (module, project_id, record_status),
    KEY idx_wuye_bill_no (bill_no),
    KEY idx_wuye_business_month (module, business_month),
    KEY idx_wuye_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='后勤物业全模块业务记录';

CREATE TABLE IF NOT EXISTS wuye_migration_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    source_file VARCHAR(512) NOT NULL,
    record_count INT NOT NULL,
    migrated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    remark VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='旧版数据迁移记录';

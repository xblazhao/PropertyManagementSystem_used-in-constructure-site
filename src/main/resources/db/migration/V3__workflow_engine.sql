CREATE TABLE IF NOT EXISTS wuye_wf_definition (
    id VARCHAR(40) PRIMARY KEY,
    flow_code VARCHAR(80) NOT NULL UNIQUE,
    module VARCHAR(64) NOT NULL UNIQUE,
    flow_name VARCHAR(160) NOT NULL,
    version INT NOT NULL DEFAULT 1,
    enabled TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='审批流程定义';

CREATE TABLE IF NOT EXISTS wuye_wf_node (
    id VARCHAR(48) PRIMARY KEY,
    flow_id VARCHAR(40) NOT NULL,
    node_order INT NOT NULL,
    node_name VARCHAR(120) NOT NULL,
    approver_type VARCHAR(40) NOT NULL,
    approver_value VARCHAR(120) NOT NULL,
    time_limit_hours INT NOT NULL DEFAULT 24,
    CONSTRAINT fk_wf_node_flow FOREIGN KEY (flow_id) REFERENCES wuye_wf_definition(id) ON DELETE CASCADE,
    UNIQUE KEY uk_wf_node_order (flow_id, node_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='审批节点及鉴权规则';

CREATE TABLE IF NOT EXISTS wuye_wf_instance (
    id VARCHAR(48) PRIMARY KEY,
    flow_id VARCHAR(40) NOT NULL,
    module VARCHAR(64) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    project_id VARCHAR(64) NULL,
    bill_no VARCHAR(96) NULL,
    title VARCHAR(500) NULL,
    amount DECIMAL(18,2) NOT NULL DEFAULT 0,
    status VARCHAR(32) NOT NULL,
    current_node_order INT NOT NULL DEFAULT 1,
    current_node_name VARCHAR(120) NULL,
    current_assignee VARCHAR(80) NULL,
    initiator VARCHAR(80) NOT NULL,
    initiator_name VARCHAR(80) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    finished_at DATETIME NULL,
    CONSTRAINT fk_wf_instance_flow FOREIGN KEY (flow_id) REFERENCES wuye_wf_definition(id),
    UNIQUE KEY uk_wf_instance_business (module, record_id),
    KEY idx_wf_instance_todo (status, current_assignee),
    KEY idx_wf_instance_project (project_id, module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='审批流程实例';

CREATE TABLE IF NOT EXISTS wuye_wf_task (
    id VARCHAR(56) PRIMARY KEY,
    instance_id VARCHAR(48) NOT NULL,
    node_order INT NOT NULL,
    node_name VARCHAR(120) NOT NULL,
    approver_type VARCHAR(40) NOT NULL,
    approver_value VARCHAR(120) NOT NULL,
    assignee VARCHAR(80) NULL,
    assignee_name VARCHAR(80) NULL,
    status VARCHAR(32) NOT NULL,
    received_at DATETIME NULL,
    approved_by VARCHAR(80) NULL,
    approved_by_name VARCHAR(80) NULL,
    approved_at DATETIME NULL,
    comment VARCHAR(1000) NULL,
    CONSTRAINT fk_wf_task_instance FOREIGN KEY (instance_id) REFERENCES wuye_wf_instance(id) ON DELETE CASCADE,
    UNIQUE KEY uk_wf_task_node (instance_id, node_order),
    KEY idx_wf_task_assignee (assignee, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='节点任务、候选人与实际审批人';

CREATE TABLE IF NOT EXISTS wuye_wf_action (
    id VARCHAR(56) PRIMARY KEY,
    instance_id VARCHAR(48) NOT NULL,
    task_id VARCHAR(56) NULL,
    node_order INT NOT NULL,
    node_name VARCHAR(120) NOT NULL,
    action VARCHAR(32) NOT NULL,
    operator VARCHAR(80) NOT NULL,
    operator_name VARCHAR(80) NOT NULL,
    comment VARCHAR(1000) NULL,
    created_at DATETIME NOT NULL,
    CONSTRAINT fk_wf_action_instance FOREIGN KEY (instance_id) REFERENCES wuye_wf_instance(id) ON DELETE CASCADE,
    KEY idx_wf_action_instance (instance_id, node_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='审批操作日志';

INSERT INTO wuye_business_record
(module, record_id, project_id, record_status, bill_no, business_month, created_at, updated_at, data_json)
VALUES
('users','U003','P001','启用',NULL,'2026-11','2026-11-20 09:00:00','2026-11-20 09:00:00','{"_module":"users","id":"U003","username":"zhaohao","passwordHash":"8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92","name":"赵浩","phone":"13800000021","role":"USER","projectId":"P001","position":"项目后勤管理员","status":"启用"}'),
('users','U004','P001','启用',NULL,'2026-11','2026-11-20 09:00:00','2026-11-20 09:00:00','{"_module":"users","id":"U004","username":"heguo","passwordHash":"8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92","name":"何国","phone":"13800000022","role":"USER","projectId":"P001","position":"项目书记","status":"启用"}'),
('users','U005','P001','启用',NULL,'2026-11','2026-11-20 09:00:00','2026-11-20 09:00:00','{"_module":"users","id":"U005","username":"liuxiang","passwordHash":"8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92","name":"刘湘","phone":"13800000023","role":"USER","projectId":"P001","position":"项目经理","status":"启用"}'),
('users','U006','P001','启用',NULL,'2026-11','2026-11-20 09:00:00','2026-11-20 09:00:00','{"_module":"users","id":"U006","username":"wangmin","passwordHash":"8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92","name":"王敏","phone":"13800000024","role":"USER","projectId":"P001","position":"分公司后勤负责人","status":"启用"}'),
('users','U007','P001','启用',NULL,'2026-11','2026-11-20 09:00:00','2026-11-20 09:00:00','{"_module":"users","id":"U007","username":"supplier","passwordHash":"8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92","name":"孙师傅","phone":"13800000025","role":"USER","projectId":"P001","position":"供货商","status":"启用"}')
ON DUPLICATE KEY UPDATE data_json = VALUES(data_json), record_status = VALUES(record_status), updated_at = VALUES(updated_at);

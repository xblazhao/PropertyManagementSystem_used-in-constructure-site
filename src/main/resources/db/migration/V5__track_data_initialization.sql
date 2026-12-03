CREATE TABLE wuye_initialization (
    id TINYINT NOT NULL PRIMARY KEY,
    initialized_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_initialization_singleton CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='业务数据初始化标记';

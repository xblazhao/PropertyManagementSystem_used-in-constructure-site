# 中建三局三公司后勤物业管理系统

Property management system for the logistics sector of the construction site.

面向工地项目后勤物业的全周期管理系统。前端已升级为 Vue 3 企业级单页应用，包含 66 个业务模块、公司/分公司/项目三级看板、角色权限和审批流程；数据层使用 MySQL 8。

## 技术栈

- 前端：Vue 3、Element Plus、ECharts、Axios、Vue Router
- 后端：Java 17+，内嵌 HTTP 服务
- 构建：Maven 3.9.9（项目内置 Maven Wrapper）
- 数据库：MySQL 8.0.34、MySQL Connector/J
- 连接池：HikariCP
- 结构迁移：Flyway
- JSON：Jackson
- 测试：JUnit 5
- 打包：Maven Shade 单一可执行 JAR

前端运行库已本地托管在 `web/vendor`，不依赖外网 CDN。如需重建依赖，进入 `web` 后执行 `npm install`；日常运行可直接使用已提交的 `vendor` 文件。

## 1. 配置 MySQL

编辑 `config/application.properties`：

```properties
db.url=jdbc:mysql://localhost:3306/wuye?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false
db.username=root
db.password=你的本机MySQL密码
db.pool.maximumSize=10
```

应用会尝试自动创建 `wuye` 数据库，字符集为 `utf8mb4`。也可以手动创建：

```sql
CREATE DATABASE IF NOT EXISTS wuye CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

生产环境建议使用仅授权 `wuye` 数据库的独立账号，不要提交真实密码。也可通过 `DB_URL`、`DB_USERNAME`、`DB_PASSWORD`、`DB_POOL_MAXIMUM_SIZE` 环境变量覆盖配置。

## 2. 构建与启动

- 双击 `start.bat`：自动执行 Maven 构建并启动。
- 双击 `run.bat`：直接运行已经构建的 JAR。
- 命令行构建：`mvnw.cmd clean package`
- 命令行运行：`java -jar target/wuye-management.jar 8080`
- 浏览器访问：`http://localhost:8080`

首次使用 Wrapper 时会下载 Maven 和依赖，需要网络；之后使用本机 Maven 缓存。

演示账号：管理员 `manager / 123456`，普通用户 `user / 123456`。普通用户归属绍兴民生医药项目，验证码不区分大小写。

## 3. 数据迁移与存储

- Flyway 自动执行 `src/main/resources/db/migration/` 中的 SQL，业务数据保存在 `wuye_business_record` 表。
- 模块、记录 ID、项目、状态、单号、业务月份和时间采用关系字段及索引，各模块差异化字段保存在 MySQL JSON 列。
- 每次业务保存通过事务增量同步新增、修改和删除；失败时回滚事务并重新加载数据库快照。
- 如果 MySQL 是空库且存在旧版 `data/wuye-data.bin`，首次启动会自动迁移并写入 `wuye_migration_log`。**原文件会保留作为备份，迁移后以 MySQL 为准。**
- 如果空库且没有旧版文件，则自动写入演示数据。
- 附件仍保存在 `data/uploads/`，附件元数据及业务关联保存在 MySQL。

健康检查：`http://localhost:8080/api/health`，可查看 MySQL 版本、业务记录数和连接池状态。

## 4. 业务规则

- 管理员可管理全部项目、审批和系统配置；普通用户可维护所属项目业务、提交审批，并只能审批分配给自己的节点任务。
- 采购须逐级审批后收货；物资付款必须关联已收货订单并校验订单余额和月度支付上限。
- 付款完成后联动订单累计付款与共管账户余额；各汇总页和数据看板由业务明细自动计算。
- 列表支持 CSV 导出，标记“导入 Excel”的模块支持 CSV 批量导入。

## 5. 数据库审批流

- `wuye_wf_definition` 保存流程定义，`wuye_wf_node` 保存节点顺序、岗位/角色/用户鉴权规则和时限。
- `wuye_wf_instance` 保存流程实例，`wuye_wf_task` 保存节点候选人、接收时间、实际审批人、审批时间和意见，`wuye_wf_action` 保存完整操作日志。
- 采购流程为“发起→项目后勤管理员审批→项目书记审批→供货商知会”；全部付款模块为“发起→项目书记初审→项目经理复核→分公司后勤负责人终审→公司物业专班审批”。
- 提交、审批、驳回和业务状态变更在同一 MySQL 事务中完成；付款最终通过后才执行账户与订单联动。
- 采购及付款详情支持节点审批记录、状态流程图和打印；系统管理中的流程图直接读取数据库定义。
- `/api/workflow-definitions` 查询流程配置，`/api/workflow-detail` 查询实例任务和审批记录。

> 迁移前建议备份旧版 `data` 目录及 MySQL 数据库。不要在系统运行时手工修改业务 JSON，除非清楚字段关联规则。
>>>>>>> 5f9295a (feat: 工地后勤物业管理系统初始版本)

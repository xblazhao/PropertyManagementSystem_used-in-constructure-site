# 工地后勤物业管理系统

系统覆盖项目、人员、采购收货、资金、合同、审批和经营看板。前端使用 Vue 3、Element Plus 和 ECharts，后端使用 Java 17、内嵌 HTTP 服务和 MySQL 8。Maven Wrapper 用于构建，Flyway 用于数据库迁移。

## 工程结构

```text
src/main/java/com/cscec/wuye/
  App.java          应用入口，组装依赖并管理服务生命周期
  controller/       HTTP 路由、参数解析、会话、状态码和静态资源
  service/          台账操作、数据权限、审批编排、财务规则和初始化
  dao/              JDBC 查询、事务、记录持久化和流程数据读写
  config/           应用配置
  util/             JSON 及值转换
src/main/resources/db/migration/  Flyway 迁移脚本
src/test/java/                    JUnit 测试
web/                              Vue 页面、模块配置和本地前端依赖
config/                           外部数据库配置样例
```

请求沿 `Controller → Service → DAO` 处理。控制层将请求参数转换为明确的查询对象，并将结果映射为 HTTP 响应。业务层校验项目范围、业务状态及金额，持久层负责 SQL 和事务。台账通过通用 API 处理，各模块特有字段仍保存在 MySQL JSON 列中。

## 配置和启动

构建需要 JDK 17 或更高版本和 MySQL 8。将 `config/application.properties.example` 复制为 `config/application.properties`，填入数据库地址和凭据。也可设置 `DB_URL`、`DB_USERNAME`、`DB_PASSWORD` 和 `DB_POOL_MAXIMUM_SIZE` 环境变量。部署时使用仅具有目标库所需权限的数据库账号。

- **首次创建正式库**时，通过 `APP_BOOTSTRAP_ADMIN_PASSWORD` 提供至少 12 位的管理员密码。初始化会创建 `manager` 和系统角色，停用迁移留下的示例账号。初始化完成后即可从应用环境中移除该变量。
- **本地演示**可使用独立数据库并设置 `APP_INITIALIZE_DEMO=true`，再使用 `manager` 或 `user` 登录，演示密码为 `123456`。

在项目根目录执行以下命令。首次构建需要下载 Maven 和依赖。

```powershell
.\mvnw.cmd verify
java -jar target/wuye-management.jar 8080
```

浏览器打开 `http://localhost:8080`。健康检查在 `/api/health`。Windows 也可使用 `start.bat` 构建并运行，或用 `run.bat` 运行已有 JAR。发布目录需要同时包含 JAR 和 `web/`，前端依赖已预置在 `web/vendor/`。配置和附件路径相对于程序的工作目录。

## 已有数据与升级

- Flyway 在启动时应用版本化迁移。审批实例支持为同一业务单据保留多次提交记录，单据详情默认显示当前一轮，审批历史可以打开指定轮次。
- 已有业务库沿用现有记录和账号。首次初始化且业务库仅含原有迁移样例时，程序优先导入本地 `data/wuye-data.bin`，按模块和原记录 ID 合并数据，保留原文件。初始化标记随数据一起提交。
- 新密码使用带随机盐的 PBKDF2 存储。已有 SHA-256 密码哈希会在账号成功登录后升级。
- 业务记录在 MySQL 保存，附件文件位于 `data/uploads/`。升级前应备份两处，并在备份恢复出的数据库上验证迁移后再切换正式服务。
- 当前运行方式以单应用实例为准。会话和业务数据快照在进程内维护，同一个数据库应由一个应用实例写入。

## 业务入口

- 普通用户按所属项目访问业务数据，并在分配到审批任务时进行处理。管理员可以管理所有项目和系统配置。
- 采购通过审批后收货。物资付款必须关联已收货订单，并通过余额和月度限额校验；最终审批通过后联动累计付款和共管账户。
- 台账支持 CSV 导出，启用了导入的模块支持 CSV 批量录入。经营看板接收年度、分公司、项目、运营模式等筛选条件。

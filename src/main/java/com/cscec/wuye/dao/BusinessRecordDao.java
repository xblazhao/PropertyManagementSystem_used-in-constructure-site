package com.cscec.wuye.dao;

import com.cscec.wuye.config.AppConfig;
import com.cscec.wuye.util.RecordValues;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.flywaydb.core.Flyway;

import java.io.IOException;
import java.net.URI;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** MySQL-backed transactional repository. Indexed columns support relational queries; JSON preserves module-specific fields. */
public final class BusinessRecordDao implements AutoCloseable {
    @FunctionalInterface
    public interface SqlWork {
        void execute(Connection connection) throws Exception;
    }

    @FunctionalInterface
    private interface Transaction<T> {
        T execute(Connection connection) throws Exception;
    }

    private static final TypeReference<LinkedHashMap<String, Object>> MAP_TYPE = new TypeReference<>() {};
    private static final String UPSERT = """
            INSERT INTO wuye_business_record
                (module, record_id, project_id, record_status, bill_no, business_month, created_at, updated_at, data_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                project_id = VALUES(project_id), record_status = VALUES(record_status),
                bill_no = VALUES(bill_no), business_month = VALUES(business_month),
                created_at = VALUES(created_at), updated_at = VALUES(updated_at), data_json = VALUES(data_json)
            """;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HikariDataSource dataSource;
    private Map<String, Map<String, Map<String, Object>>> committed = new LinkedHashMap<>();

    public BusinessRecordDao(AppConfig config) throws IOException {
        try {
            Class.forName("com.mysql.cj.jdbc.Driver");
            ensureDatabase(config);
            HikariConfig hikari = new HikariConfig();
            hikari.setJdbcUrl(config.get("db.url"));
            hikari.setUsername(config.get("db.username"));
            hikari.setPassword(config.get("db.password"));
            hikari.setMaximumPoolSize(config.getInt("db.pool.maximumSize"));
            hikari.setMinimumIdle(config.getInt("db.pool.minimumIdle"));
            hikari.setConnectionTimeout(config.getInt("db.pool.connectionTimeout"));
            hikari.setPoolName("wuye-mysql-pool");
            hikari.setAutoCommit(true);
            hikari.addDataSourceProperty("cachePrepStmts", "true");
            hikari.addDataSourceProperty("prepStmtCacheSize", "250");
            hikari.addDataSourceProperty("prepStmtCacheSqlLimit", "2048");
            hikari.addDataSourceProperty("rewriteBatchedStatements", "true");
            dataSource = new HikariDataSource(hikari);
            try {
                Flyway.configure().dataSource(dataSource).locations("classpath:db/migration")
                        .validateMigrationNaming(true).load().migrate();
            } catch (RuntimeException e) {
                dataSource.close();
                throw e;
            }
        } catch (ClassNotFoundException | SQLException e) {
            throw new IOException("MySQL 初始化失败，请检查服务、账号密码及 config/application.properties：" + e.getMessage(), e);
        } catch (RuntimeException e) {
            throw new IOException("数据库迁移或连接池初始化失败：" + e.getMessage(), e);
        }
    }

    private void ensureDatabase(AppConfig config) throws SQLException {
        String url = config.get("db.url");
        try (Connection ignored = DriverManager.getConnection(url, config.get("db.username"), config.get("db.password"))) {
            return;
        } catch (SQLException e) {
            if (e.getErrorCode() != 1049) throw e;
        }
        URI uri = URI.create(url.substring("jdbc:".length()));
        String database = uri.getPath() == null ? "" : uri.getPath().replace("/", "");
        if (!database.matches("[A-Za-z0-9_]+")) throw new SQLException("数据库名称只能包含字母、数字和下划线");
        String serverUrl = "jdbc:mysql://" + uri.getHost() + ":" + (uri.getPort() < 0 ? 3306 : uri.getPort()) + "/";
        if (uri.getRawQuery() != null) serverUrl += "?" + uri.getRawQuery();
        try (Connection connection = DriverManager.getConnection(serverUrl, config.get("db.username"), config.get("db.password"));
             Statement statement = connection.createStatement()) {
            statement.execute("CREATE DATABASE IF NOT EXISTS `" + database
                    + "` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci");
        }
    }

    public synchronized Map<String, List<Map<String, Object>>> load() throws IOException {
        Map<String, List<Map<String, Object>>> tables = new LinkedHashMap<>();
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement("""
                     SELECT module, record_id, created_at, updated_at, data_json FROM wuye_business_record
                     ORDER BY created_at DESC, module, record_id
                     """)) {
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) {
                    String module = result.getString(1);
                    Map<String, Object> row = readMap(result.getString(5));
                    row.remove("_module");
                    if (module.isEmpty()) throw new IOException("数据库记录缺少模块标识");
                    row.put("id", result.getString(2));
                    addTimestamp(row, "createdAt", result.getObject(3, LocalDateTime.class));
                    addTimestamp(row, "updatedAt", result.getObject(4, LocalDateTime.class));
                    tables.computeIfAbsent(module, key -> new ArrayList<>()).add(row);
                }
            }
            committed = copyIndex(index(tables));
            return tables;
        } catch (SQLException e) {
            throw sql("读取 MySQL 业务数据失败", e);
        }
    }

    Connection connection() throws SQLException {
        return dataSource.getConnection();
    }

    public synchronized void persist(Map<String, List<Map<String, Object>>> tables) throws IOException {
        persist(tables, null);
    }

    public synchronized void persist(Map<String, List<Map<String, Object>>> tables, SqlWork additionalWork) throws IOException {
        if (additionalWork == null && index(tables).equals(committed)) {
            return;
        }
        committed = inTransaction("保存 MySQL 业务数据失败", connection -> {
            // Workflow transitions can set the current approver on the approval record.
            if (additionalWork != null) {
                additionalWork.execute(connection);
            }
            Map<String, Map<String, Map<String, Object>>> desired = index(tables);
            Set<String> modules = new LinkedHashSet<>(committed.keySet());
            modules.addAll(desired.keySet());
            for (String module : modules) {
                Map<String, Map<String, Object>> before = committed.getOrDefault(module, Map.of());
                Map<String, Map<String, Object>> after = desired.getOrDefault(module, Map.of());
                for (Map.Entry<String, Map<String, Object>> entry : after.entrySet()) {
                    if (!entry.getValue().equals(before.get(entry.getKey()))) {
                        upsert(connection, module, entry.getValue());
                    }
                }
                for (String id : before.keySet()) {
                    if (!after.containsKey(id)) {
                        delete(connection, module, id);
                    }
                }
            }
            return copyIndex(desired);
        });
    }

    void inTransaction(SqlWork work) throws IOException {
        inTransaction("保存审批数据失败", connection -> {
            work.execute(connection);
            return null;
        });
    }

    private <T> T inTransaction(String message, Transaction<T> work) throws IOException {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.execute(connection);
                connection.commit();
                return result;
            } catch (Exception e) {
                try {
                    connection.rollback();
                } catch (SQLException rollbackError) {
                    e.addSuppressed(rollbackError);
                }
                if (e instanceof IOException ioException) {
                    throw ioException;
                }
                if (e instanceof SQLException sqlException) {
                    throw sql(message, sqlException);
                }
                throw new IOException(message, e);
            }
        } catch (SQLException e) {
            throw sql(message, e);
        }
    }

    private void upsert(Connection connection, String module, Map<String, Object> row) throws SQLException, IOException {
        String id = RecordValues.str(row.get("id"));
        if (id.isEmpty()) throw new IOException("模块 " + module + " 存在缺少 ID 的记录");
        try (PreparedStatement statement = connection.prepareStatement(UPSERT)) {
            statement.setString(1, module);
            statement.setString(2, id);
            statement.setString(3, nullable(row.get("projectId")));
            statement.setString(4, nullable(row.get("status")));
            statement.setString(5, nullable(row.getOrDefault("billNo", row.get("orderNo"))));
            statement.setString(6, nullable(RecordValues.month(row)));
            setTimestamp(statement, 7, row.get("createdAt"));
            setTimestamp(statement, 8, row.get("updatedAt"));
            Map<String, Object> stored = new LinkedHashMap<>(row);
            stored.put("_module", module);
            statement.setString(9, mapper.writeValueAsString(stored));
            statement.executeUpdate();
        }
    }

    private void delete(Connection connection, String module, String id) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "DELETE FROM wuye_business_record WHERE module = ? AND record_id = ?")) {
            statement.setString(1, module);
            statement.setString(2, id);
            statement.executeUpdate();
        }
    }

    public boolean hasInitializationMarker() throws IOException {
        try (Connection connection = dataSource.getConnection();
             PreparedStatement statement = connection.prepareStatement("SELECT id FROM wuye_initialization WHERE id = 1");
             ResultSet result = statement.executeQuery()) {
            return result.next();
        } catch (SQLException e) {
            throw sql("检查数据初始化状态失败", e);
        }
    }

    public void recordInitialization(Connection connection, String source, int count, String remark) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "INSERT INTO wuye_initialization (id) VALUES (1)")) {
            statement.executeUpdate();
        }
        if (source != null) {
            recordMigration(connection, source, count, remark);
        }
    }

    private void recordMigration(Connection connection, String source, int count, String remark) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                     "INSERT INTO wuye_migration_log(source_file, record_count, remark) VALUES (?, ?, ?)")) {
            statement.setString(1, source);
            statement.setInt(2, count);
            statement.setString(3, remark);
            statement.executeUpdate();
        }
    }

    public Map<String, Object> health() throws IOException {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement();
             ResultSet result = statement.executeQuery("SELECT VERSION(), (SELECT COUNT(*) FROM wuye_business_record)")) {
            result.next();
            Map<String, Object> health = new LinkedHashMap<>();
            health.put("database", "MySQL");
            health.put("version", result.getString(1));
            health.put("records", result.getLong(2));
            health.put("pool", dataSource.getHikariPoolMXBean().getActiveConnections() + "/"
                    + dataSource.getHikariPoolMXBean().getTotalConnections());
            return health;
        } catch (SQLException e) {
            throw sql("MySQL 健康检查失败", e);
        }
    }

    private Map<String, Map<String, Map<String, Object>>> index(Map<String, List<Map<String, Object>>> tables) {
        Map<String, Map<String, Map<String, Object>>> result = new LinkedHashMap<>();
        tables.forEach((module, rows) -> {
            Map<String, Map<String, Object>> indexed = new LinkedHashMap<>();
            rows.forEach(row -> indexed.put(RecordValues.str(row.get("id")), row));
            result.put(module, indexed);
        });
        return result;
    }

    private Map<String, Map<String, Map<String, Object>>> copyIndex(
            Map<String, Map<String, Map<String, Object>>> source) throws IOException {
        try {
            String json = mapper.writeValueAsString(source);
            return mapper.readValue(json, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IOException("复制数据库事务快照失败", e);
        }
    }

    private Map<String, Object> readMap(String json) throws IOException {
        try {
            return mapper.readValue(json, MAP_TYPE);
        } catch (JsonProcessingException e) {
            throw new IOException("MySQL JSON 业务数据解析失败", e);
        }
    }

    private static String nullable(Object value) {
        String text = RecordValues.str(value);
        return text.isEmpty() ? null : text;
    }

    private static void addTimestamp(Map<String, Object> row, String key, LocalDateTime value) {
        if (value != null && RecordValues.str(row.get(key)).isBlank()) {
            row.put(key, RecordValues.formatTimestamp(value));
        }
    }

    private static void setTimestamp(PreparedStatement statement, int index, Object value) throws SQLException {
        String text = RecordValues.str(value).trim().replace('T', ' ');
        if (text.isEmpty()) {
            statement.setNull(index, Types.TIMESTAMP);
            return;
        }
        try {
            if (text.length() == 16) text += ":00";
            statement.setTimestamp(index, Timestamp.valueOf(text));
        } catch (IllegalArgumentException e) {
            statement.setNull(index, Types.TIMESTAMP);
        }
    }

    private static IOException sql(String message, SQLException e) {
        return new IOException(message + " [SQLState=" + e.getSQLState() + ", error=" + e.getErrorCode() + "]：" + e.getMessage(), e);
    }

    @Override
    public void close() {
        dataSource.close();
    }
}

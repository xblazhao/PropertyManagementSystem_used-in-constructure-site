package com.cscec.wuye.service;

import com.cscec.wuye.config.AppConfig;
import com.cscec.wuye.dao.BusinessRecordDao;

import java.io.IOException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.cscec.wuye.util.RecordValues.now;
import static com.cscec.wuye.util.RecordValues.str;

/** Initializes only a database containing no records beyond the original Flyway seed rows. */
final class DataInitializer {
    private static final String SEED_TIMESTAMP = "2026-11-20 09:00:00";
    private static final long MAX_LEGACY_FILE_BYTES = 128L * 1024 * 1024;
    private static final Map<String, String> MIGRATION_USERNAMES = Map.of(
            "U003", "zhaohao", "U004", "heguo", "U005", "liuxiang", "U006", "wangmin", "U007", "supplier");
    private static final ObjectInputFilter LEGACY_FILTER = ObjectInputFilter.Config.createFilter(
            "maxdepth=50;maxrefs=2000000;maxbytes=134217728;maxarray=2000000;"
                    + "java.util.LinkedHashMap;java.util.HashMap;java.util.ArrayList;java.util.LinkedList;"
                    + "java.util.Map$Entry;java.util.CollSer;java.util.Arrays$ArrayList;"
                    + "java.util.ImmutableCollections$Map1;java.util.ImmutableCollections$MapN;"
                    + "java.util.ImmutableCollections$List12;java.util.ImmutableCollections$ListN;"
                    + "java.util.Collections$EmptyMap;java.util.Collections$SingletonMap;"
                    + "java.util.Collections$EmptyList;java.util.Collections$SingletonList;"
                    + "java.lang.Object;java.lang.String;java.lang.Number;java.lang.Integer;java.lang.Long;"
                    + "java.lang.Double;java.lang.Float;java.lang.Boolean;java.lang.Short;java.lang.Byte;"
                    + "java.math.BigDecimal;java.math.BigInteger;!*");

    private DataInitializer() {}

    static Map<String, List<Map<String, Object>>> load(BusinessRecordDao database, AppConfig config, Path directory)
            throws IOException {
        Map<String, List<Map<String, Object>>> tables = database.load();
        if (database.hasInitializationMarker() || !containsOnlyMigrationRows(tables)) return tables;

        boolean demo = config.getBoolean("app.initializeDemo");
        Path legacyFile = directory.resolve("wuye-data.bin");
        if (Files.isRegularFile(legacyFile)) {
            Map<String, List<Map<String, Object>>> legacy = readLegacy(legacyFile);
            if (!demo) disableMigrationUsers(tables);
            merge(tables, legacy);
            int count = legacy.values().stream().mapToInt(List::size).sum();
            database.persist(tables, connection -> database.recordInitialization(
                    connection, legacyFile.toAbsolutePath().toString(), count, "旧版二进制数据已迁移，原文件保留用于备份"));
            return tables;
        }
        if (demo) {
            SeedData.seed(tables);
            database.persist(tables, connection -> database.recordInitialization(connection, null, 0, "初始化演示数据"));
            return tables;
        }
        String password = config.get("app.bootstrapAdminPassword");
        if (password.isBlank() || password.length() < 12) {
            throw new IOException("首次初始化需要通过 APP_BOOTSTRAP_ADMIN_PASSWORD 配置至少 12 位的管理员密码");
        }
        disableMigrationUsers(tables);
        Map<String, Object> admin = new LinkedHashMap<>(Map.of(
                "id", "U001", "username", "manager", "role", "ADMIN", "name", "管理员",
                "position", "公司物业专班负责人", "projectId", "", "status", "启用",
                "passwordHash", PasswordHasher.hash(password)));
        SeedData.add(tables, "users", admin);
        SeedData.seedRoles(tables);
        database.persist(tables, connection -> database.recordInitialization(connection, null, 0, "初始化管理员及系统角色"));
        return tables;
    }

    private static void disableMigrationUsers(Map<String, List<Map<String, Object>>> tables) {
        tables.getOrDefault("users", List.of()).forEach(user -> {
            user.put("status", "停用");
            user.remove("passwordHash");
            user.put("updatedAt", now());
        });
    }

    static boolean containsOnlyMigrationRows(Map<String, List<Map<String, Object>>> tables) {
        return tables.entrySet().stream().allMatch(entry -> entry.getValue().stream()
                .allMatch(row -> isMigrationRow(entry.getKey(), row)));
    }

    private static boolean isMigrationRow(String module, Map<String, Object> row) {
        if (!SEED_TIMESTAMP.equals(str(row.get("updatedAt")))) return false;
        String id = str(row.get("id"));
        if ("qualityProjects".equals(module)) return id.matches("QP00[1-9]|QP01[0-2]");
        return "users".equals(module) && str(row.get("username")).equals(MIGRATION_USERNAMES.get(id))
                && "USER".equals(str(row.get("role"))) && "P001".equals(str(row.get("projectId")))
                && "启用".equals(str(row.get("status"))) && PasswordHasher.matches("123456", str(row.get("passwordHash")));
    }

    /** Existing migration rows fill gaps in the legacy data. The imported row wins by its original module and ID. */
    private static void merge(Map<String, List<Map<String, Object>>> tables, Map<String, List<Map<String, Object>>> legacy) {
        legacy.forEach((module, rows) -> {
            Map<String, Map<String, Object>> byId = new LinkedHashMap<>();
            tables.getOrDefault(module, List.of()).forEach(row -> byId.put(str(row.get("id")), row));
            rows.forEach(row -> byId.put(str(row.get("id")), row));
            tables.put(module, new ArrayList<>(byId.values()));
        });
    }

    static Map<String, List<Map<String, Object>>> readLegacy(Path file) throws IOException {
        if (Files.size(file) > MAX_LEGACY_FILE_BYTES) {
            throw new IOException("旧版数据文件超过 128 MB，请先备份并安排数据迁移");
        }
        try (ObjectInputStream input = new ObjectInputStream(Files.newInputStream(file))) {
            input.setObjectInputFilter(LEGACY_FILTER);
            Object root = input.readObject();
            if (!(root instanceof Map<?, ?> modules)) throw invalidLegacy();
            Map<String, List<Map<String, Object>>> result = new LinkedHashMap<>();
            for (Map.Entry<?, ?> module : modules.entrySet()) {
                if (!(module.getKey() instanceof String key) || key.isBlank()
                        || !(module.getValue() instanceof List<?> rows)) throw invalidLegacy();
                Map<String, Map<String, Object>> records = new LinkedHashMap<>();
                for (Object item : rows) {
                    if (!(item instanceof Map<?, ?> fields)) throw invalidLegacy();
                    Map<String, Object> record = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> field : fields.entrySet()) {
                        if (!(field.getKey() instanceof String name)) throw invalidLegacy();
                        record.put(name, field.getValue());
                    }
                    String id = str(record.get("id"));
                    if (id.isEmpty() || records.putIfAbsent(id, record) != null) throw invalidLegacy();
                }
                result.put(key, new ArrayList<>(records.values()));
            }
            return result;
        } catch (ClassNotFoundException | IOException e) {
            throw new IOException("旧版数据文件读取失败，请备份 data/wuye-data.bin 后检查数据格式", e);
        }
    }

    private static IOException invalidLegacy() {
        return new IOException("旧版数据包含无效的模块、记录或记录标识");
    }
}

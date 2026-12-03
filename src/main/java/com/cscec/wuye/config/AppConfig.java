package com.cscec.wuye.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;

/** Externalized application configuration with property, system-property and environment overrides. */
public final class AppConfig {
    private static final Path CONFIG_FILE = Path.of("config", "application.properties");
    private static final Map<String, String> ENV_KEYS = Map.of(
            "db.url", "DB_URL",
            "db.username", "DB_USERNAME",
            "db.password", "DB_PASSWORD",
            "db.pool.maximumSize", "DB_POOL_MAXIMUM_SIZE",
            "app.initializeDemo", "APP_INITIALIZE_DEMO",
            "app.bootstrapAdminPassword", "APP_BOOTSTRAP_ADMIN_PASSWORD"
    );
    private final Properties properties = new Properties();

    public AppConfig() {
        properties.setProperty("db.url", "jdbc:mysql://localhost:3306/wuye?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false");
        properties.setProperty("db.username", "root");
        properties.setProperty("db.password", "");
        properties.setProperty("db.pool.maximumSize", "10");
        properties.setProperty("db.pool.minimumIdle", "2");
        properties.setProperty("db.pool.connectionTimeout", "10000");
        properties.setProperty("app.initializeDemo", "false");
        if (Files.isRegularFile(CONFIG_FILE)) {
            try (var reader = Files.newBufferedReader(CONFIG_FILE, StandardCharsets.UTF_8)) {
                properties.load(reader);
            } catch (IOException e) {
                throw new IllegalStateException("无法读取数据库配置 config/application.properties", e);
            }
        }
    }

    public String get(String key) {
        String envKey = ENV_KEYS.get(key);
        String value = envKey == null ? null : System.getenv(envKey);
        if (value != null) return value;
        return System.getProperty(key, properties.getProperty(key, ""));
    }

    public int getInt(String key) {
        try {
            return Integer.parseInt(get(key).trim());
        } catch (NumberFormatException e) {
            throw new IllegalStateException("配置项 " + key + " 必须是整数");
        }
    }

    public boolean getBoolean(String key) {
        String value = get(key).trim();
        if ("true".equalsIgnoreCase(value)) {
            return true;
        }
        if ("false".equalsIgnoreCase(value)) {
            return false;
        }
        throw new IllegalStateException("配置项 " + key + " 必须是 true 或 false");
    }

    public String maskedUrl() {
        return get("db.url").replaceAll("(?i)(password=)[^&]+", "$1******");
    }
}

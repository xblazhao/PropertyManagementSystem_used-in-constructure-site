package com.cscec.wuye;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;

/** Embedded web server: REST API, session/captcha security, CSV export and static SPA. */
public final class App {
    private static final int MAX_BODY = 14 * 1024 * 1024;
    private final Store store;
    private final Path webRoot;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final Map<String, Captcha> captchas = new ConcurrentHashMap<>();

    private App(Store store, Path webRoot) {
        this.store = store;
        this.webRoot = webRoot;
    }

    public static void main(String[] args) throws Exception {
        int port = args.length > 0 ? Integer.parseInt(args[0]) : Integer.parseInt(System.getenv().getOrDefault("PORT", "8080"));
        Store store = new Store(Path.of("data").toAbsolutePath());
        App app = new App(store, Path.of("web").toAbsolutePath().normalize());
        HttpServer server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 0);
        server.createContext("/api/", app::handleApi);
        server.createContext("/", app::handleStatic);
        server.setExecutor(Executors.newFixedThreadPool(12));
        server.start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(0);
            store.close();
        }));
        System.out.println("中建三局三公司后勤物业管理系统已启动");
        System.out.println("数据库：" + new AppConfig().maskedUrl());
        System.out.println("访问地址：http://localhost:" + port);
        System.out.println("管理员：manager / 123456；普通用户：user / 123456");
    }

    private void handleApi(HttpExchange exchange) throws IOException {
        try {
            exchange.getResponseHeaders().set("Cache-Control", "no-store");
            String path = exchange.getRequestURI().getPath();
            String method = exchange.getRequestMethod();
            if ("OPTIONS".equals(method)) {
                send(exchange, 204, "", "text/plain");
                return;
            }
            if ("/api/health".equals(path)) {
                Map<String, Object> health = new LinkedHashMap<>();
                health.put("status", "ok");
                health.put("time", Store.now());
                health.putAll(store.databaseHealth());
                json(exchange, 200, health);
                return;
            }
            if ("/api/captcha".equals(path) && "GET".equals(method)) {
                captcha(exchange);
                return;
            }
            if ("/api/login".equals(path) && "POST".equals(method)) {
                login(exchange);
                return;
            }
            Map<String, Object> user = authenticate(exchange);
            if ("/api/logout".equals(path) && "POST".equals(method)) {
                sessions.remove(token(exchange));
                json(exchange, 200, Map.of("message", "已退出"));
                return;
            }
            if ("/api/password".equals(path) && "POST".equals(method)) {
                Map<String, Object> body = body(exchange);
                store.changePassword(user, Store.str(body.get("oldPassword")), Store.str(body.get("newPassword")));
                json(exchange, 200, Map.of("message", "密码修改成功"));
                return;
            }
            if ("/api/bootstrap".equals(path) && "GET".equals(method)) {
                json(exchange, 200, store.bootstrap(user));
                return;
            }
            if ("/api/records".equals(path) && "GET".equals(method)) {
                records(exchange, user);
                return;
            }
            if ("/api/todos".equals(path) && "GET".equals(method)) {
                String box = query(exchange).getOrDefault("box", "todo");
                json(exchange, 200, store.todos(user, box));
                return;
            }
            if ("/api/dashboard".equals(path) && "GET".equals(method)) {
                Map<String, String> q = query(exchange);
                json(exchange, 200, store.dashboard(user, q.getOrDefault("year", "2026"),
                        q.getOrDefault("projectId", ""), q.getOrDefault("branch", ""), q.getOrDefault("mode", "")));
                return;
            }
            if ("/api/export".equals(path) && "GET".equals(method)) {
                export(exchange, user);
                return;
            }
            if ("/api/file".equals(path) && "GET".equals(method)) {
                download(exchange, user, query(exchange).get("id"));
                return;
            }
            if ("/api/workflow-detail".equals(path) && "GET".equals(method)) {
                Map<String, String> q = query(exchange);
                json(exchange, 200, store.workflowDetail(q.get("module"), q.get("recordId"), user));
                return;
            }
            if ("/api/workflow-definitions".equals(path) && "GET".equals(method)) {
                json(exchange, 200, store.workflowDefinitions(user));
                return;
            }
            if (path.startsWith("/api/approvals/") && "POST".equals(method)) {
                String id = path.substring("/api/approvals/".length());
                Map<String, Object> body = body(exchange);
                json(exchange, 200, store.approve(id, Store.str(body.get("action")), Store.str(body.get("comment")), user));
                return;
            }
            if (path.startsWith("/api/records/")) {
                recordAction(exchange, user, path.substring("/api/records/".length()));
                return;
            }
            json(exchange, 404, Map.of("error", "接口不存在"));
        } catch (SecurityException e) {
            int status = Store.str(e.getMessage()).contains("未登录") || Store.str(e.getMessage()).contains("用户名或密码") ? 401 : 403;
            json(exchange, status, Map.of("error", message(e)));
        } catch (NoSuchElementException e) {
            json(exchange, 404, Map.of("error", message(e)));
        } catch (IllegalArgumentException | IllegalStateException e) {
            json(exchange, 400, Map.of("error", message(e)));
        } catch (Exception e) {
            e.printStackTrace();
            json(exchange, 500, Map.of("error", "服务器处理失败：" + message(e)));
        } finally {
            exchange.close();
        }
    }

    private void login(HttpExchange exchange) throws IOException {
        Map<String, Object> body = body(exchange);
        String captchaId = Store.str(body.get("captchaId"));
        Captcha captcha = captchas.remove(captchaId);
        if (captcha == null || captcha.expires < Instant.now().getEpochSecond()
                || !captcha.code.equalsIgnoreCase(Store.str(body.get("captcha")).trim())) {
            throw new IllegalArgumentException("验证码错误或已过期，请刷新后重试");
        }
        Map<String, Object> user = store.login(Store.str(body.get("username")).trim(), Store.str(body.get("password")));
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sessions.put(token, new Session(Store.str(user.get("username")), Instant.now().getEpochSecond() + 8 * 3600));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("token", token);
        result.put("user", user);
        json(exchange, 200, result);
    }

    private void captcha(HttpExchange exchange) throws IOException {
        String alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        StringBuilder code = new StringBuilder();
        for (int i = 0; i < 4; i++) code.append(alphabet.charAt(random.nextInt(alphabet.length())));
        byte[] idBytes = new byte[12];
        random.nextBytes(idBytes);
        String id = Base64.getUrlEncoder().withoutPadding().encodeToString(idBytes);
        captchas.put(id, new Captcha(code.toString(), Instant.now().getEpochSecond() + 300));
        if (captchas.size() > 1000) captchas.entrySet().removeIf(e -> e.getValue().expires < Instant.now().getEpochSecond());
        StringBuilder svg = new StringBuilder("<svg xmlns='http://www.w3.org/2000/svg' width='112' height='38' viewBox='0 0 112 38'>");
        svg.append("<rect width='112' height='38' rx='3' fill='#f3f7e8'/>");
        for (int i = 0; i < 5; i++) {
            svg.append("<line x1='").append(random.nextInt(112)).append("' y1='").append(random.nextInt(38))
                    .append("' x2='").append(random.nextInt(112)).append("' y2='").append(random.nextInt(38))
                    .append("' stroke='#a6b694' stroke-width='1'/>");
        }
        for (int i = 0; i < code.length(); i++) {
            svg.append("<text x='").append(13 + i * 24).append("' y='26' font-family='serif' font-size='23' font-weight='bold' fill='#50603e' transform='rotate(")
                    .append(random.nextInt(25) - 12).append(' ').append(13 + i * 24).append(" 20)'>")
                    .append(code.charAt(i)).append("</text>");
        }
        svg.append("</svg>");
        json(exchange, 200, Map.of("id", id, "svg", svg.toString()));
    }

    private Map<String, Object> authenticate(HttpExchange exchange) {
        String token = token(exchange);
        Session session = sessions.get(token);
        if (session == null || session.expires < Instant.now().getEpochSecond()) {
            sessions.remove(token);
            throw new SecurityException("未登录或会话已过期");
        }
        return store.user(session.username);
    }

    private String token(HttpExchange exchange) {
        String authorization = exchange.getRequestHeaders().getFirst("Authorization");
        return authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7) : "";
    }

    private void records(HttpExchange exchange, Map<String, Object> user) throws IOException {
        Map<String, String> q = query(exchange);
        String module = q.getOrDefault("module", "");
        List<Map<String, Object>> all = store.list(module, user, q);
        int page = positiveInt(q.get("page"), 1);
        int size = Math.min(10000, positiveInt(q.get("size"), 20));
        int from = Math.min(all.size(), (page - 1) * size);
        int to = Math.min(all.size(), from + size);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("records", new ArrayList<>(all.subList(from, to)));
        result.put("total", all.size());
        result.put("page", page);
        result.put("size", size);
        json(exchange, 200, result);
    }

    private void recordAction(HttpExchange exchange, Map<String, Object> user, String route) throws IOException {
        String[] parts = route.split("/");
        if (parts.length < 2 || parts.length > 3) {
            json(exchange, 404, Map.of("error", "接口路径错误"));
            return;
        }
        String module = parts[0];
        String id = parts[1];
        String method = exchange.getRequestMethod();
        if (parts.length == 2 && "POST".equals(method) && "new".equals(id)) {
            json(exchange, 200, store.create(module, body(exchange), user));
        } else if (parts.length == 2 && "PUT".equals(method)) {
            json(exchange, 200, store.update(module, id, body(exchange), user));
        } else if (parts.length == 2 && "DELETE".equals(method)) {
            store.delete(module, id, user);
            json(exchange, 200, Map.of("message", "删除成功"));
        } else if (parts.length == 3 && "POST".equals(method) && "submit".equals(parts[2])) {
            json(exchange, 200, store.submit(module, id, user));
        } else if (parts.length == 3 && "POST".equals(method) && "receive".equals(parts[2]) && "purchases".equals(module)) {
            json(exchange, 200, store.receive(id, body(exchange), user));
        } else {
            json(exchange, 405, Map.of("error", "不支持的操作"));
        }
    }

    private void export(HttpExchange exchange, Map<String, Object> user) throws IOException {
        String module = query(exchange).getOrDefault("module", "");
        List<Map<String, Object>> rows = store.list(module, user, query(exchange));
        List<String> columns = rows.isEmpty() ? List.of("id") : rows.stream().flatMap(row -> row.keySet().stream()).distinct().toList();
        StringBuilder csv = new StringBuilder("﻿");
        csv.append(String.join(",", columns)).append("\r\n");
        for (Map<String, Object> row : rows) {
            List<String> values = new ArrayList<>();
            for (String column : columns) values.add(csv(Store.str(row.get(column))));
            csv.append(String.join(",", values)).append("\r\n");
        }
        Headers headers = exchange.getResponseHeaders();
        headers.set("Content-Type", "text/csv; charset=UTF-8");
        headers.set("Content-Disposition", "attachment; filename*=UTF-8''" + URLEncoder.encode(module + ".csv", StandardCharsets.UTF_8));
        byte[] bytes = csv.toString().getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
    }

    private void download(HttpExchange exchange, Map<String, Object> user, String id) throws IOException {
        Map<String, Object> file = store.file(id, user);
        Path path = store.uploadedFile(Store.str(file.get("filePath")));
        if (!Files.exists(path)) throw new NoSuchElementException("附件文件不存在");
        String name = Store.str(file.getOrDefault("fileName", "attachment"));
        exchange.getResponseHeaders().set("Content-Type", contentType(name));
        exchange.getResponseHeaders().set("Content-Disposition", "attachment; filename*=UTF-8''" + URLEncoder.encode(name, StandardCharsets.UTF_8));
        exchange.sendResponseHeaders(200, Files.size(path));
        Files.copy(path, exchange.getResponseBody());
    }

    private void handleStatic(HttpExchange exchange) throws IOException {
        try {
            if (!Set.of("GET", "HEAD").contains(exchange.getRequestMethod())) {
                send(exchange, 405, "Method Not Allowed", "text/plain");
                return;
            }
            String raw = exchange.getRequestURI().getPath();
            String path = URLDecoder.decode(raw, StandardCharsets.UTF_8);
            if ("/".equals(path) || path.isEmpty()) path = "/index.html";
            Path file = webRoot.resolve(path.substring(1)).normalize();
            if (!file.startsWith(webRoot) || !Files.isRegularFile(file)) {
                file = webRoot.resolve("index.html");
            }
            byte[] bytes = Files.readAllBytes(file);
            exchange.getResponseHeaders().set("Content-Type", contentType(file.toString()));
            exchange.getResponseHeaders().set("Cache-Control", "no-cache");
            exchange.sendResponseHeaders(200, "HEAD".equals(exchange.getRequestMethod()) ? -1 : bytes.length);
            if (!"HEAD".equals(exchange.getRequestMethod())) exchange.getResponseBody().write(bytes);
        } finally {
            exchange.close();
        }
    }

    private Map<String, Object> body(HttpExchange exchange) throws IOException {
        String contentLength = exchange.getRequestHeaders().getFirst("Content-Length");
        if (contentLength != null && Long.parseLong(contentLength) > MAX_BODY) {
            throw new IllegalArgumentException("请求内容过大，附件不能超过 10MB");
        }
        try (InputStream input = exchange.getRequestBody()) {
            byte[] bytes = input.readNBytes(MAX_BODY + 1);
            if (bytes.length > MAX_BODY) throw new IllegalArgumentException("请求内容过大，附件不能超过 10MB");
            if (bytes.length == 0) return new LinkedHashMap<>();
            return Json.parseObject(new String(bytes, StandardCharsets.UTF_8));
        }
    }

    private Map<String, String> query(HttpExchange exchange) {
        Map<String, String> result = new HashMap<>();
        String query = exchange.getRequestURI().getRawQuery();
        if (query == null) return result;
        for (String pair : query.split("&")) {
            int index = pair.indexOf('=');
            if (index > 0) result.put(URLDecoder.decode(pair.substring(0, index), StandardCharsets.UTF_8),
                    URLDecoder.decode(pair.substring(index + 1), StandardCharsets.UTF_8));
        }
        return result;
    }

    private void json(HttpExchange exchange, int status, Object value) throws IOException {
        byte[] bytes = Json.stringify(value).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        exchange.sendResponseHeaders(status, status == 204 ? -1 : bytes.length);
        if (status != 204) exchange.getResponseBody().write(bytes);
    }

    private void send(HttpExchange exchange, int status, String value, String type) throws IOException {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", type + "; charset=UTF-8");
        exchange.sendResponseHeaders(status, status == 204 ? -1 : bytes.length);
        if (status != 204) exchange.getResponseBody().write(bytes);
    }

    private static int positiveInt(String value, int fallback) {
        try {
            return Math.max(1, Integer.parseInt(value));
        } catch (Exception e) {
            return fallback;
        }
    }

    private static String csv(String value) {
        return '"' + value.replace("\"", "\"\"").replace("\r", " ").replace("\n", " ") + '"';
    }

    private static String contentType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html; charset=UTF-8";
        if (lower.endsWith(".css")) return "text/css; charset=UTF-8";
        if (lower.endsWith(".js")) return "application/javascript; charset=UTF-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        return "application/octet-stream";
    }

    private static String message(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private record Session(String username, long expires) {}
    private record Captcha(String code, long expires) {}
}

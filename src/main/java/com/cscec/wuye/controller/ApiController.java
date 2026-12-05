package com.cscec.wuye.controller;

import com.cscec.wuye.service.BusinessService;
import com.cscec.wuye.service.DashboardFilter;
import com.cscec.wuye.service.RecordFilter;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Year;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import static com.cscec.wuye.controller.HttpSupport.body;
import static com.cscec.wuye.controller.HttpSupport.contentType;
import static com.cscec.wuye.controller.HttpSupport.json;
import static com.cscec.wuye.controller.HttpSupport.query;
import static com.cscec.wuye.util.RecordValues.now;
import static com.cscec.wuye.util.RecordValues.str;

/** HTTP adapter for authentication, business records and workflow operations. */
public final class ApiController implements HttpHandler {
    private static final Logger LOGGER = LoggerFactory.getLogger(ApiController.class);
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 10_000;
    private final BusinessService businessService;
    private final SessionManager sessions = new SessionManager();

    public ApiController(BusinessService businessService) {
        this.businessService = businessService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            exchange.getResponseHeaders().set("Cache-Control", "no-store");
            String path = exchange.getRequestURI().getPath();
            String method = exchange.getRequestMethod();
            if ("OPTIONS".equals(method)) {
                exchange.sendResponseHeaders(204, -1);
                return;
            }
            if ("/api/health".equals(path)) {
                Map<String, Object> health = new LinkedHashMap<>();
                health.put("status", "ok");
                health.put("time", now());
                health.putAll(businessService.databaseHealth());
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
                sessions.revoke(token(exchange));
                json(exchange, 200, Map.of("message", "已退出"));
                return;
            }
            if ("/api/password".equals(path) && "POST".equals(method)) {
                Map<String, Object> body = body(exchange);
                businessService.changePassword(user, str(body.get("oldPassword")), str(body.get("newPassword")));
                json(exchange, 200, Map.of("message", "密码修改成功"));
                return;
            }
            if ("/api/bootstrap".equals(path) && "GET".equals(method)) {
                json(exchange, 200, businessService.bootstrap(user));
                return;
            }
            if ("/api/records".equals(path) && "GET".equals(method)) {
                records(exchange, user);
                return;
            }
            if ("/api/todos".equals(path) && "GET".equals(method)) {
                String box = query(exchange).getOrDefault("box", "todo");
                json(exchange, 200, businessService.todos(user, box));
                return;
            }
            if ("/api/dashboard".equals(path) && "GET".equals(method)) {
                Map<String, String> parameters = query(exchange);
                DashboardFilter filter = new DashboardFilter(parameters.getOrDefault("year", Year.now().toString()),
                        parameters.getOrDefault("projectId", ""), parameters.getOrDefault("branch", ""),
                        parameters.getOrDefault("mode", ""), parameters.getOrDefault("scope", ""));
                json(exchange, 200, businessService.dashboard(user, filter));
                return;
            }
            if ("/api/export".equals(path) && "GET".equals(method)) {
                export(exchange, user);
                return;
            }
            if ("/api/file".equals(path) && "GET".equals(method)) {
                Map<String, String> fileQuery = query(exchange);
                download(exchange, user, fileQuery.getOrDefault("module", "library"), fileQuery.get("id"), fileQuery.getOrDefault("kind", "file"));
                return;
            }
            if ("/api/workflow-detail".equals(path) && "GET".equals(method)) {
                Map<String, String> q = query(exchange);
                json(exchange, 200, businessService.workflowDetail(q.get("module"), q.get("recordId"), q.get("approvalId"), user));
                return;
            }
            if ("/api/workflow-definitions".equals(path) && "GET".equals(method)) {
                json(exchange, 200, businessService.workflowDefinitions(user));
                return;
            }
            if (path.startsWith("/api/approvals/") && "POST".equals(method)) {
                String id = path.substring("/api/approvals/".length());
                Map<String, Object> body = body(exchange);
                json(exchange, 200, businessService.approve(id, str(body.get("action")), str(body.get("comment")), user));
                return;
            }
            if (path.startsWith("/api/records/")) {
                recordAction(exchange, user, path.substring("/api/records/".length()));
                return;
            }
            json(exchange, 404, Map.of("error", "接口不存在"));
        } catch (UnauthenticatedException e) {
            json(exchange, 401, Map.of("error", message(e)));
        } catch (SecurityException e) {
            json(exchange, 403, Map.of("error", message(e)));
        } catch (NoSuchElementException e) {
            json(exchange, 404, Map.of("error", message(e)));
        } catch (IllegalArgumentException | IllegalStateException e) {
            json(exchange, 400, Map.of("error", message(e)));
        } catch (Exception e) {
            LOGGER.error("HTTP 请求处理失败", e);
            if (exchange.getResponseCode() == -1) {
                json(exchange, 500, Map.of("error", "服务器处理失败"));
            }
        } finally {
            exchange.close();
        }
    }

    private void login(HttpExchange exchange) throws IOException {
        Map<String, Object> request = body(exchange);
        sessions.verifyCaptcha(str(request.get("captchaId")), str(request.get("captcha")).trim());
        Map<String, Object> user;
        try {
            user = businessService.login(str(request.get("username")).trim(), str(request.get("password")));
        } catch (SecurityException e) {
            throw new UnauthenticatedException(e);
        }
        String token = sessions.issue(str(user.get("username")));
        json(exchange, 200, Map.of("token", token, "user", user));
    }

    private void captcha(HttpExchange exchange) throws IOException {
        SessionManager.CaptchaChallenge challenge = sessions.newCaptcha();
        json(exchange, 200, Map.of("id", challenge.id(), "svg", challenge.svg()));
    }

    private Map<String, Object> authenticate(HttpExchange exchange) {
        String token = token(exchange);
        try {
            return businessService.user(sessions.username(token));
        } catch (SecurityException e) {
            sessions.revoke(token);
            throw new UnauthenticatedException(e);
        }
    }

    private static String token(HttpExchange exchange) {
        String authorization = exchange.getRequestHeaders().getFirst("Authorization");
        return authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7) : "";
    }

    private void records(HttpExchange exchange, Map<String, Object> user) throws IOException {
        Map<String, String> q = query(exchange);
        String module = q.getOrDefault("module", "");
        List<Map<String, Object>> all = businessService.list(module, user, recordFilter(q));
        int page = positiveInt(q.get("page"), 1);
        int size = Math.min(MAX_PAGE_SIZE, positiveInt(q.get("size"), DEFAULT_PAGE_SIZE));
        int from = (int) Math.min(all.size(), (long) (page - 1) * size);
        int to = (int) Math.min(all.size(), (long) from + size);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("records", new ArrayList<>(all.subList(from, to)));
        result.put("total", all.size());
        result.put("page", page);
        result.put("size", size);
        // 合计行：sum=amount,actualAmount 对全部筛选结果求和。
        String sum = q.getOrDefault("sum", "").trim();
        if (!sum.isEmpty()) {
            Map<String, Object> totals = new LinkedHashMap<>();
            for (String field : sum.split(",")) {
                if (!field.matches("[A-Za-z][A-Za-z0-9]{0,63}")) continue;
                java.math.BigDecimal total = java.math.BigDecimal.ZERO;
                for (Map<String, Object> row : all) {
                    try {
                        String value = str(row.get(field));
                        if (!value.isBlank()) total = total.add(new java.math.BigDecimal(value));
                    } catch (NumberFormatException ignored) {
                        // Non-numeric values are not part of the total.
                    }
                }
                totals.put(field, total.setScale(2, java.math.RoundingMode.HALF_UP).doubleValue());
            }
            result.put("totals", totals);
        }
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
            json(exchange, 200, businessService.create(module, body(exchange), user));
        } else if (parts.length == 2 && "PUT".equals(method)) {
            json(exchange, 200, businessService.update(module, id, body(exchange), user));
        } else if (parts.length == 2 && "DELETE".equals(method)) {
            businessService.delete(module, id, user);
            json(exchange, 200, Map.of("message", "删除成功"));
        } else if (parts.length == 3 && "POST".equals(method) && "submit".equals(parts[2])) {
            json(exchange, 200, businessService.submit(module, id, user));
        } else if (parts.length == 3 && "POST".equals(method) && "receive".equals(parts[2]) && "purchases".equals(module)) {
            json(exchange, 200, businessService.receive(id, body(exchange), user));
        } else {
            json(exchange, 405, Map.of("error", "不支持的操作"));
        }
    }

    private void export(HttpExchange exchange, Map<String, Object> user) throws IOException {
        Map<String, String> filters = query(exchange);
        String module = filters.getOrDefault("module", "");
        List<Map<String, Object>> rows = businessService.list(module, user, recordFilter(filters));
        List<String> columns = rows.isEmpty() ? List.of("id") : rows.stream().flatMap(row -> row.keySet().stream()).distinct().toList();
        StringBuilder csv = new StringBuilder("\uFEFF");
        csv.append(String.join(",", columns)).append("\r\n");
        for (Map<String, Object> row : rows) {
            List<String> values = new ArrayList<>();
            for (String column : columns) values.add(csv(str(row.get(column))));
            csv.append(String.join(",", values)).append("\r\n");
        }
        Headers headers = exchange.getResponseHeaders();
        headers.set("Content-Type", "text/csv; charset=UTF-8");
        headers.set("Content-Disposition", "attachment; filename*=UTF-8''" + URLEncoder.encode(module + ".csv", StandardCharsets.UTF_8));
        byte[] bytes = csv.toString().getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
    }

    private void download(HttpExchange exchange, Map<String, Object> user, String module, String id, String kind) throws IOException {
        Map<String, Object> file = businessService.file(module, id, kind, user);
        Path path = businessService.uploadedFile(str(file.get("filePath")));
        if (!Files.isRegularFile(path)) {
            throw new NoSuchElementException("附件文件不存在");
        }
        String name = str(file.getOrDefault("fileName", "attachment"));
        exchange.getResponseHeaders().set("Content-Type", contentType(name));
        exchange.getResponseHeaders().set("Content-Disposition", "attachment; filename*=UTF-8''" + URLEncoder.encode(name, StandardCharsets.UTF_8));
        exchange.sendResponseHeaders(200, Files.size(path));
        Files.copy(path, exchange.getResponseBody());
    }

    private static int positiveInt(String value, int fallback) {
        try {
            return Math.max(1, Integer.parseInt(value));
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static RecordFilter recordFilter(Map<String, String> parameters) {
        Map<String, String> fields = new LinkedHashMap<>();
        for (String key : List.of("type", "parentId", "name", "username", "phone", "organizationType", "organizationId", "roleId", "userId")) {
            String value = parameters.getOrDefault(key, "").trim();
            if (!value.isEmpty()) fields.put(key, value);
        }
        // Generic list filters: eq_<field>, like_<field>, from_<field>, to_<field>, in_<field> (comma separated) and sort.
        parameters.forEach((key, raw) -> {
            String value = raw == null ? "" : raw.trim();
            if (value.isEmpty()) return;
            if (key.matches("(eq|like|from|to|in)_[A-Za-z][A-Za-z0-9]{0,63}") || "sort".equals(key)) fields.put(key, value);
        });
        return new RecordFilter(parameters.getOrDefault("projectId", ""), parameters.getOrDefault("status", ""),
                parameters.getOrDefault("month", ""), parameters.getOrDefault("keyword", ""), fields);
    }

    private static String csv(String value) {
        return '"' + value.replace("\"", "\"\"").replace("\r", " ").replace("\n", " ") + '"';
    }

    private static String message(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private static final class UnauthenticatedException extends RuntimeException {
        private static final long serialVersionUID = 1L;

        private UnauthenticatedException(SecurityException cause) {
            super(cause.getMessage(), cause);
        }
    }
}

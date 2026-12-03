package com.cscec.wuye;

import java.io.IOException;
import java.io.ObjectInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Thread-safe application store with MySQL transactions and legacy data migration. */
public final class Store {
    public static final Set<String> SYSTEM_MODULES = Set.of("users", "roles", "positions", "permissionLibrary",
            "permissionSettings", "workflowDefinitions", "workflowNodes", "dictionaries", "logs", "ciStrategies",
            "securityTargets", "assessmentTemplates", "materialPrices", "organizations");
    public static final Set<String> READONLY_MODULES = Set.of("operationSummary", "purchaseSummary", "receiptSummary",
            "paymentSummary", "canteenSummary", "supermarketSummary", "subcontractSummary", "ciSummary", "securitySummary",
            "attendanceStats", "permissionLibrary", "permissionSettings", "workflowDefinitions", "workflowNodes", "logs",
            "roles", "redBlackList");
    public static final Set<String> WORKFLOW_MODULES = Set.of("plans", "purchases", "materialPayments", "salaryPayments",
            "utilityPayments", "wastePayments", "miscPayments", "bonusRequests", "cashierPayments", "attendanceCorrections",
            "leaves", "qualityChecks", "propertyAssessments", "ciAssessments", "securityAssessments", "unitAssessments",
            "pointsAssessments", "profitDistributions");
    public static final Set<String> PAYMENT_MODULES = Set.of("materialPayments", "salaryPayments", "utilityPayments",
            "wastePayments", "miscPayments", "cashierPayments");
    private static final Set<String> ALL_MODULES = Set.of("users", "roles", "positions", "permissionLibrary", "permissionSettings",
            "workflowDefinitions", "workflowNodes", "workflowApprovals", "dictionaries", "logs", "ciStrategies", "securityTargets",
            "assessmentTemplates", "materialPrices", "organizations", "suppliers", "cloudSuppliers", "materialSuppliers", "qualityProjects",
            "supplierMatches", "tenders", "plans", "employees", "workers", "attendance", "attendanceCorrections", "leaves",
            "projectLocations", "attendanceStats", "unitAssessments", "pointsAssessments", "accounts", "purchases", "stocktakes",
            "materialPayments", "salaryPayments", "utilityPayments", "wastePayments", "miscPayments", "bonusRequests",
            "cashierPayments", "revenueNew", "revenueOld", "cashierRecords", "propertyAssessments", "profitDistributions",
            "subcontractFees", "ciSavings", "ciAssessments", "securityCosts", "securityAssessments", "propertyContracts",
            "ciContracts", "securityContracts", "responsibilities", "library", "qualityChecks", "operationSummary", "purchaseSummary",
            "receiptSummary", "paymentSummary", "canteenSummary", "supermarketSummary", "subcontractSummary", "ciSummary",
            "securitySummary", "redBlackList");
    private final Path dataFile;
    private final Path uploadDir;
    private final Database database;
    private final WorkflowService workflow;
    private Map<String, List<Map<String, Object>>> tables;

    public Store(Path directory) throws IOException {
        Files.createDirectories(directory);
        dataFile = directory.resolve("wuye-data.bin");
        uploadDir = directory.resolve("uploads");
        Files.createDirectories(uploadDir);
        database = new Database(new AppConfig());
        workflow = new WorkflowService(database);
        loadOrSeed();
        workflow.initialize(this);
    }

    @SuppressWarnings("unchecked")
    private void loadOrSeed() throws IOException {
        tables = database.load();
        if (!database.isEmpty()) return;
        if (Files.exists(dataFile)) {
            try (ObjectInputStream input = new ObjectInputStream(Files.newInputStream(dataFile))) {
                tables = (Map<String, List<Map<String, Object>>>) input.readObject();
                persist();
                int count = tables.values().stream().mapToInt(List::size).sum();
                database.recordMigration(dataFile.toAbsolutePath().toString(), count);
                return;
            } catch (ClassNotFoundException e) {
                throw new IOException("旧版数据文件读取失败，请备份 data/wuye-data.bin 后重试", e);
            }
        }
        tables = new LinkedHashMap<>();
        SeedData.seed(this);
        persist();
    }

    public synchronized void seed(String module, Map<String, Object> values) {
        Map<String, Object> row = new LinkedHashMap<>(values);
        row.putIfAbsent("id", UUID.randomUUID().toString().substring(0, 8));
        row.putIfAbsent("createdAt", now());
        row.putIfAbsent("status", "草稿");
        table(module).add(row);
    }

    public synchronized List<Map<String, Object>> table(String module) {
        checkModule(module);
        return tables.computeIfAbsent(module, key -> new ArrayList<>());
    }

    Map<String, Object> mutable(String module, String id) {
        return table(module).stream().filter(row -> id.equals(str(row.get("id")))).findFirst()
                .orElseThrow(() -> new NoSuchElementException("记录不存在或已被删除"));
    }

    public synchronized Map<String, Object> find(String module, String id) {
        return sanitize(mutable(module, id), module);
    }

    public synchronized Map<String, Object> login(String username, String password) {
        String hash = hashPassword(password);
        return table("users").stream().filter(row -> (username.equals(str(row.get("username")))
                        || username.equals(str(row.get("phone")))) && hash.equals(str(row.get("passwordHash")))
                        && !"停用".equals(str(row.get("status"))))
                .findFirst().map(this::publicUser).orElseThrow(() -> new SecurityException("用户名或密码错误，或账户已停用"));
    }

    public synchronized Map<String, Object> user(String username) {
        return table("users").stream().filter(row -> username.equals(str(row.get("username")))).findFirst()
                .map(this::publicUser).orElseThrow(() -> new SecurityException("账户不存在"));
    }

    public synchronized void changePassword(Map<String, Object> user, String oldPassword, String newPassword) throws IOException {
        Map<String, Object> row = mutable("users", str(user.get("id")));
        if (!hashPassword(oldPassword).equals(str(row.get("passwordHash")))) throw new IllegalArgumentException("当前密码不正确");
        if (newPassword == null || newPassword.length() < 6) throw new IllegalArgumentException("新密码至少 6 位");
        if (hashPassword(newPassword).equals(str(row.get("passwordHash")))) throw new IllegalArgumentException("新密码不能与当前密码相同");
        row.put("passwordHash", hashPassword(newPassword));
        row.put("updatedAt", now());
        log("users", row, user, "修改密码", "用户自助修改登录密码");
        persist();
    }

    private Map<String, Object> publicUser(Map<String, Object> user) {
        Map<String, Object> result = sanitize(user, "users");
        result.remove("password");
        return result;
    }

    public synchronized Map<String, Object> bootstrap(Map<String, Object> user) throws IOException {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("user", user);
        result.put("projects", list("organizations", user, Map.of()).stream().filter(row -> "项目".equals(str(row.get("type")))).toList());
        result.put("suppliers", list("materialSuppliers", user, Map.of()));
        result.put("employees", list("employees", user, Map.of()).stream().filter(row -> !"离职".equals(str(row.get("employmentStatus")))).toList());
        result.put("accounts", list("accounts", user, Map.of()));
        result.put("purchases", list("purchases", user, Map.of()));
        result.put("unread", todos(user, "todo").size());
        result.put("serverTime", now());
        return result;
    }

    public synchronized List<Map<String, Object>> list(String module, Map<String, Object> user, Map<String, String> filters) {
        checkAccess(module, user, false);
        String keyword = filters.getOrDefault("keyword", "").trim().toLowerCase(Locale.ROOT);
        String projectId = filters.getOrDefault("projectId", "");
        String status = filters.getOrDefault("status", "");
        String month = filters.getOrDefault("month", "");
        String ownProject = isAdmin(user) ? "" : str(user.get("projectId"));
        return table(module).stream()
                .filter(row -> ownProject.isEmpty() || ownProject.equals(str(row.get("projectId")))
                        || str(row.get("projectId")).isEmpty() || Set.of("users", "roles").contains(module))
                .filter(row -> projectId.isEmpty() || projectId.equals(str(row.get("projectId"))))
                .filter(row -> status.isEmpty() || status.equals(str(row.get("status"))))
                .filter(row -> month.isEmpty() || BusinessRules.month(row).startsWith(month))
                .filter(row -> keyword.isEmpty() || row.entrySet().stream()
                        .filter(entry -> !Set.of("passwordHash", "filePath", "fileContent").contains(entry.getKey()))
                        .anyMatch(entry -> str(entry.getValue()).toLowerCase(Locale.ROOT).contains(keyword)))
                .sorted(Comparator.comparing((Map<String, Object> row) -> str(row.get("createdAt"))).reversed())
                .map(row -> sanitize(row, module)).collect(Collectors.toCollection(ArrayList::new));
    }

    private Map<String, Object> sanitize(Map<String, Object> row, String module) {
        Map<String, Object> result = new LinkedHashMap<>(row);
        result.remove("passwordHash");
        result.remove("filePath");
        result.remove("fileContent");
        result.remove("photoPath");
        result.remove("photoContent");
        if ("users".equals(module)) result.remove("password");
        return result;
    }

    public synchronized Map<String, Object> create(String module, Map<String, Object> values, Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        Map<String, Object> row = new LinkedHashMap<>(values);
        row.put("id", UUID.randomUUID().toString().substring(0, 8));
        row.put("createdAt", now());
        row.put("updatedAt", now());
        row.put("createdBy", user.get("username"));
        row.put("createdName", user.get("name"));
        row.putIfAbsent("status", "草稿");
        if (!isAdmin(user)) row.put("projectId", user.get("projectId"));
        if (WORKFLOW_MODULES.contains(module)) {
            row.put("billNo", nextBill(module));
            if ("purchases".equals(module)) row.put("orderNo", row.get("billNo"));
            row.putIfAbsent("approvalStatus", "未提交");
        }
        handleFile(row);
        handlePassword(row, null);
        BusinessRules.calculate(this, module, row);
        table(module).add(row);
        log(module, row, user, "新增", "新增记录");
        persist();
        return sanitize(row, module);
    }

    public synchronized Map<String, Object> update(String module, String id, Map<String, Object> values,
                                                    Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        Map<String, Object> row = mutable(module, id);
        checkProject(row, user);
        if (Set.of("已审批", "已签订").contains(str(row.get("status")))) throw new IllegalStateException("已审批或已签订的数据已锁定，不能修改");
        if ("待审批".equals(str(row.get("status")))) throw new IllegalStateException("审批中的数据不能修改，请先由审批人驳回");
        String oldPassword = str(row.get("passwordHash"));
        values.forEach((key, value) -> {
            if (!Set.of("id", "createdAt", "createdBy", "createdName", "billNo", "orderNo", "passwordHash").contains(key)) row.put(key, value);
        });
        if (!isAdmin(user)) row.put("projectId", user.get("projectId"));
        row.put("updatedAt", now());
        handleFile(row);
        handlePassword(row, oldPassword);
        BusinessRules.calculate(this, module, row);
        log(module, row, user, "修改", "修改记录");
        persist();
        return sanitize(row, module);
    }

    public synchronized void delete(String module, String id, Map<String, Object> user) throws IOException {
        if (!isAdmin(user)) throw new SecurityException("普通用户无删除权限");
        checkAccess(module, user, true);
        Map<String, Object> row = mutable(module, id);
        if (Set.of("已审批", "已签订").contains(str(row.get("status")))) throw new IllegalStateException("已审批或已签订的数据不能删除");
        if ("待审批".equals(str(row.get("status")))) throw new IllegalStateException("审批中的数据不能删除，请先由审批人驳回");
        table(module).remove(row);
        table("workflowApprovals").removeIf(approval -> id.equals(str(approval.get("recordId")))
                && module.equals(str(approval.get("module"))));
        log(module, row, user, "删除", "删除记录并清理关联流程");
        persist(connection -> workflow.deleteByRecord(connection, module, id));
    }

    public synchronized Map<String, Object> submit(String module, String id, Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        if (!WORKFLOW_MODULES.contains(module)) throw new IllegalArgumentException("该模块无需提交审批");
        Map<String, Object> row = mutable(module, id);
        checkProject(row, user);
        if (Set.of("待审批", "已审批").contains(str(row.get("status")))) throw new IllegalStateException("当前状态不能重复提交");
        BusinessRules.validateSubmit(module, row);
        row.put("status", "待审批");
        row.put("approvalStatus", "审批中");
        row.put("currentNode", firstNode(module));
        row.put("submittedAt", now());
        row.put("updatedAt", now());
        Map<String, Object> approval = new LinkedHashMap<>();
        approval.put("id", UUID.randomUUID().toString().substring(0, 8));
        approval.put("recordId", id);
        approval.put("module", module);
        approval.put("moduleName", moduleName(module));
        approval.put("flowName", flowName(module));
        approval.put("billNo", row.getOrDefault("billNo", id));
        approval.put("projectId", row.get("projectId"));
        approval.put("title", row.getOrDefault("title", row.getOrDefault("name", moduleName(module) + "审批")));
        approval.put("amount", row.getOrDefault("amount", row.getOrDefault("totalScore", 0)));
        approval.put("status", "待审批");
        approval.put("currentNode", firstNode(module));
        approval.put("currentApprover", "");
        approval.put("initiator", user.get("username"));
        approval.put("initiatorName", user.get("name"));
        approval.put("createdAt", now());
        approval.put("updatedAt", now());
        approval.put("history", new ArrayList<Map<String, Object>>());
        table("workflowApprovals").add(approval);
        log(module, row, user, "提交", "提交至" + firstNode(module));
        persist(connection -> workflow.start(connection, approval, this));
        return sanitize(row, module);
    }

    @SuppressWarnings("unchecked")
    public synchronized Map<String, Object> approve(String approvalId, String action, String comment,
                                                     Map<String, Object> user) throws IOException {
        if (!workflow.canApprove(approvalId, user)) throw new SecurityException("您不是当前节点的候选人，或该任务已被处理");
        if (!Set.of("pass", "reject").contains(action)) throw new IllegalArgumentException("审批动作无效");
        Map<String, Object> approval = mutable("workflowApprovals", approvalId);
        if (!"待审批".equals(str(approval.get("status")))) throw new IllegalStateException("该流程已处理");
        boolean pass = "pass".equals(action);
        String module = str(approval.get("module"));
        String currentNode = str(approval.get("currentNode"));
        Map<String, Object> row = mutable(module, str(approval.get("recordId")));
        checkProject(row, user);
        List<String> nodes = workflow.nodeNames(module);
        int nodeIndex = nodes.indexOf(currentNode);
        if (nodeIndex < 0) throw new IllegalStateException("当前节点不在流程定义中，请检查流程配置");
        boolean finished = pass && nodeIndex == nodes.size() - 1;
        if (finished && PAYMENT_MODULES.contains(module)) BusinessRules.onPaymentApproved(this, module, row);
        String nextNode = pass ? (finished ? "完成" : nodes.get(nodeIndex + 1)) : "发起人修改";
        approval.put("status", pass ? (finished ? "已通过" : "待审批") : "已驳回");
        approval.put("currentNode", nextNode);
        approval.put("updatedAt", now());
        approval.put("approver", user.get("username"));
        approval.put("comment", comment);
        row.put("status", pass ? (finished ? "已审批" : "待审批") : "已驳回");
        row.put("approvalStatus", pass ? (finished ? "审批通过" : "审批中") : "审批驳回");
        row.put("currentNode", nextNode);
        if (finished) row.put("approvedAt", now());
        row.put("approverName", user.get("name"));
        row.put("approvalComment", comment);
        List<Map<String, Object>> history = (List<Map<String, Object>>) approval.get("history");
        if (history == null) history = new ArrayList<>();
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("node", currentNode);
        event.put("action", pass ? "通过" : "驳回");
        event.put("approver", user.get("username"));
        event.put("approverName", user.get("name"));
        event.put("comment", comment);
        event.put("createdAt", now());
        history.add(event);
        approval.put("history", history);
        log(module, row, user, pass ? "审批通过" : "审批驳回", comment);
        persist(connection -> workflow.complete(connection, approval, currentNode, action, comment, user, nextNode, finished, this));
        return new LinkedHashMap<>(approval);
    }

    public synchronized Map<String, Object> receive(String id, Map<String, Object> values, Map<String, Object> user) throws IOException {
        checkAccess("purchases", user, true);
        Map<String, Object> row = mutable("purchases", id);
        checkProject(row, user);
        if (!"已审批".equals(str(row.get("status")))) throw new IllegalStateException("采购订单审批通过后才能收货");
        if ("已收货".equals(str(row.get("receiptStatus")))) throw new IllegalStateException("该订单已完成收货，不能重复入库");
        double quantity = number(values.get("actualQuantity"));
        double price = number(values.get("actualPrice"));
        if (quantity <= 0 || price < 0) throw new IllegalArgumentException("实收数量和价格必须有效");
        row.put("actualQuantity", quantity);
        row.put("actualPrice", price);
        row.put("actualAmount", BusinessRules.round(quantity * price));
        row.put("receiptStatus", "已收货");
        row.put("receiptNo", nextBill("receipts"));
        row.put("receivedAt", now());
        row.put("receiverName", user.get("name"));
        row.put("receiptRemark", values.getOrDefault("receiptRemark", ""));
        row.put("updatedAt", now());
        log("purchases", row, user, "收货", "验收并入库，实收金额 " + row.get("actualAmount"));
        persist();
        return sanitize(row, "purchases");
    }

    public synchronized List<Map<String, Object>> todos(Map<String, Object> user, String box) throws IOException {
        Set<String> visibleIds = workflow.visibleIds(user);
        return table("workflowApprovals").stream()
                .filter(row -> visibleIds.contains(str(row.get("id"))))
                .filter(row -> switch (box) {
                    case "done" -> !"待审批".equals(str(row.get("status")));
                    case "history" -> true;
                    default -> "待审批".equals(str(row.get("status")));
                })
                .sorted(Comparator.comparing((Map<String, Object> row) -> str(row.get("createdAt"))).reversed())
                .map(row -> {
                    Map<String, Object> item = new LinkedHashMap<>(row);
                    try {
                        item.put("canApprove", "待审批".equals(str(row.get("status")))
                                && workflow.canApprove(str(row.get("id")), user));
                    } catch (IOException e) {
                        throw new IllegalStateException(e);
                    }
                    return item;
                }).collect(Collectors.toCollection(ArrayList::new));
    }

    public synchronized Map<String, Object> workflowDetail(String module, String recordId,
                                                            Map<String, Object> user) throws IOException {
        checkAccess(module, user, false);
        Map<String, Object> record = find(module, recordId);
        checkProject(record, user);
        Map<String, Object> detail = workflow.detail(module, recordId);
        detail.put("record", record);
        return detail;
    }

    public List<Map<String, Object>> workflowDefinitions(Map<String, Object> user) throws IOException {
        if (!isAdmin(user)) throw new SecurityException("普通用户无流程配置查看权限");
        return workflow.definitions();
    }

    public synchronized Map<String, Object> dashboard(Map<String, Object> user, String year, String projectId,
                                                       String branch, String mode) throws IOException {
        return BusinessRules.dashboard(this, user, year, isAdmin(user) ? projectId : str(user.get("projectId")),
                isAdmin(user) ? branch : "", mode);
    }

    public synchronized Map<String, Object> file(String id, Map<String, Object> user) {
        Map<String, Object> row = new LinkedHashMap<>(mutable("library", id));
        checkProject(row, user);
        if (row.get("filePath") == null) throw new NoSuchElementException("文件不存在");
        return row;
    }

    private void handleFile(Map<String, Object> row) throws IOException {
        saveAttachment(row, "fileContent", "fileName", "filePath", "fileSize");
        saveAttachment(row, "photoContent", "photoName", "photoPath", "photoSize");
    }

    private void saveAttachment(Map<String, Object> row, String contentKey, String nameKey,
                                String pathKey, String sizeKey) throws IOException {
        String content = str(row.remove(contentKey));
        if (content.isEmpty()) return;
        String fileName = str(row.get(nameKey)).replaceAll("[\\\\/:*?\"<>|]", "_");
        if (fileName.isEmpty()) throw new IllegalArgumentException("请选择要上传的文件");
        byte[] bytes;
        try {
            int comma = content.indexOf(',');
            bytes = Base64.getDecoder().decode(comma >= 0 ? content.substring(comma + 1) : content);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("文件内容编码错误");
        }
        if (bytes.length > 10 * 1024 * 1024) throw new IllegalArgumentException("单个附件不能超过 10MB");
        String stored = UUID.randomUUID() + "-" + fileName;
        Files.write(uploadDir.resolve(stored), bytes);
        row.put(pathKey, stored);
        row.put(sizeKey, bytes.length);
    }

    public Path uploadedFile(String storedName) {
        Path path = uploadDir.resolve(Path.of(storedName).getFileName().toString()).normalize();
        if (!path.startsWith(uploadDir)) throw new SecurityException("非法文件路径");
        return path;
    }

    private void handlePassword(Map<String, Object> row, String oldHash) {
        if (!row.containsKey("password")) {
            if (oldHash != null) row.put("passwordHash", oldHash);
            return;
        }
        String password = str(row.remove("password"));
        if (password.isEmpty() && oldHash != null) row.put("passwordHash", oldHash);
        else if (password.length() < 6) throw new IllegalArgumentException("密码至少 6 位");
        else row.put("passwordHash", hashPassword(password));
    }

    public void checkAccess(String module, Map<String, Object> user, boolean write) {
        checkModule(module);
        if (SYSTEM_MODULES.contains(module) && !isAdmin(user)
                && !(write == false && "organizations".equals(module))) {
            throw new SecurityException("普通用户无系统管理权限");
        }
        if (write && READONLY_MODULES.contains(module)) throw new SecurityException("该模块为自动汇总或只读数据");
    }

    private void checkProject(Map<String, Object> row, Map<String, Object> user) {
        if (!isAdmin(user) && !str(row.get("projectId")).isEmpty()
                && !str(user.get("projectId")).equals(str(row.get("projectId")))) {
            throw new SecurityException("不能操作其他项目的数据");
        }
    }

    private void checkModule(String module) {
        if (!ALL_MODULES.contains(module)) throw new NoSuchElementException("未知业务模块");
    }

    void log(String module, Map<String, Object> row, Map<String, Object> user, String action, String detail) {
        Map<String, Object> log = new LinkedHashMap<>();
        log.put("id", UUID.randomUUID().toString().substring(0, 8));
        log.put("createdAt", now());
        log.put("module", module);
        log.put("moduleName", moduleName(module));
        log.put("recordId", row.get("id"));
        log.put("projectId", row.get("projectId"));
        log.put("action", action);
        log.put("operator", user.get("name"));
        log.put("username", user.get("username"));
        log.put("detail", detail);
        table("logs").add(log);
    }

    String nextBill(String module) {
        String prefix = switch (module) {
            case "purchases" -> "CG";
            case "receipts" -> "SH";
            case "plans" -> "FA";
            case "qualityChecks" -> "PZ";
            default -> PAYMENT_MODULES.contains(module) ? "FK" : "SP";
        };
        String date = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        long count = "receipts".equals(module)
                ? table("purchases").stream().filter(row -> str(row.get("receiptNo")).contains(date)).count() + 1
                : table(module).stream().filter(row -> str(row.get("billNo")).contains(date)).count() + 1;
        return String.format("%s%s%04d", prefix, date, count);
    }

    private String firstNode(String module) throws IOException {
        return workflow.firstNode(module);
    }

    private String flowName(String module) throws IOException {
        return workflow.flowName(module);
    }

    static String moduleName(String module) {
        Map<String, String> names = Map.ofEntries(Map.entry("purchases", "采购收货"), Map.entry("plans", "专项方案策划"),
                Map.entry("materialPayments", "物资付款"), Map.entry("salaryPayments", "工资付款"),
                Map.entry("utilityPayments", "水电费付款"), Map.entry("wastePayments", "垃圾清运费付款"),
                Map.entry("miscPayments", "杂项费付款"), Map.entry("cashierPayments", "收银系统付款"),
                Map.entry("qualityChecks", "品质检查"), Map.entry("leaves", "请假"), Map.entry("attendanceCorrections", "考勤补卡"));
        return names.getOrDefault(module, module);
    }

    synchronized void persist() throws IOException {
        persist(null);
    }

    synchronized void persist(Database.SqlWork additionalWork) throws IOException {
        try {
            database.persist(tables, additionalWork);
        } catch (IOException e) {
            try {
                tables = database.load();
            } catch (IOException reloadFailure) {
                e.addSuppressed(reloadFailure);
            }
            throw e;
        }
    }

    public Map<String, Object> databaseHealth() throws IOException {
        return database.health();
    }

    public void close() {
        database.close();
    }

    static boolean isAdmin(Map<String, Object> user) {
        return "ADMIN".equals(str(user.get("role")));
    }

    static String hashPassword(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(digest);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    static double number(Object value) {
        if (value instanceof Number n) return n.doubleValue();
        try {
            return str(value).isEmpty() ? 0 : Double.parseDouble(str(value));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    static double round(double value) {
        return BusinessRules.round(value);
    }

    static String now() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }
}

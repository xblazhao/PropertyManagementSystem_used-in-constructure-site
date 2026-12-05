package com.cscec.wuye.service;

import com.cscec.wuye.config.AppConfig;
import com.cscec.wuye.dao.BusinessRecordDao;
import com.cscec.wuye.dao.WorkflowDao;
import com.cscec.wuye.dao.WorkflowDao.ApprovalTask;
import com.cscec.wuye.dao.WorkflowDao.Node;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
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

import static com.cscec.wuye.util.RecordValues.now;
import static com.cscec.wuye.util.RecordValues.number;
import static com.cscec.wuye.util.RecordValues.str;

/** Business operations and transaction boundaries for property records. */
public final class BusinessService {
    public static final Set<String> SYSTEM_MODULES = Set.of("users", "roles", "positions", "permissionLibrary",
            "permissionSettings", "workflowDefinitions", "workflowNodes", "dictionaries", "logs", "ciStrategies",
            "securityTargets", "assessmentTemplates", "materialPrices", "organizations", "workflowApprovals");
    public static final Set<String> READONLY_MODULES = Set.of("operationSummary", "purchaseSummary", "receiptSummary",
            "paymentSummary", "canteenSummary", "supermarketSummary", "subcontractSummary", "ciSummary", "securitySummary",
            "attendanceStats", "permissionLibrary", "workflowDefinitions", "logs", "redBlackList", "workflowApprovals");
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
            "securitySummary", "redBlackList", "projects");
    private static final Set<String> DASHBOARDS = Set.of("companyDashboard", "branchDashboard", "projectDashboard");
    private static final Set<String> GRANTABLE_MODULES = grantableModules();
    private static final Set<String> METADATA_FIELDS = Set.of("_module", "id", "createdAt", "updatedAt", "managedAccess",
            "createdBy", "createdName", "billNo", "passwordHash", "filePath", "fileSize", "photoPath", "photoSize");
    private static final Set<String> WORKFLOW_FIELDS = Set.of("status", "approvalStatus", "currentNode",
            "workflowInstanceId", "submittedAt", "approvedAt", "approver", "approverName", "currentApprover",
            "approvalComment", "paidAt", "orderNo", "receiptNo");
    private static final Set<String> PURCHASE_RECEIPT_FIELDS = Set.of("receiptStatus", "receivedAt", "receiverName",
            "receiptRemark", "actualQuantity", "actualPrice", "actualAmount", "paidAmount");
    private final Path uploadDir;
    private final BusinessRecordDao database;
    private final WorkflowService workflow;
    private final AccessAdministration access = new AccessAdministration(this);
    private Map<String, List<Map<String, Object>>> tables;

    public BusinessService(Path directory, AppConfig config, BusinessRecordDao database) throws IOException {
        uploadDir = directory.toAbsolutePath().normalize().resolve("uploads");
        Files.createDirectories(uploadDir);
        this.database = database;
        workflow = new WorkflowService(new WorkflowDao(database), access);
        tables = DataInitializer.load(database, config, directory);
        workflow.initialize(this);
    }

    List<Map<String, Object>> table(String module) {
        checkModule(module);
        if (tables == null) {
            try {
                tables = database.load();
            } catch (IOException e) {
                throw new UncheckedIOException("业务数据暂不可用", e);
            }
        }
        return tables.computeIfAbsent(module, key -> new ArrayList<>());
    }

    Map<String, Object> mutable(String module, String id) {
        return table(module).stream().filter(row -> id.equals(str(row.get("id")))).findFirst()
                .orElseThrow(() -> new NoSuchElementException("记录不存在或已被删除"));
    }

    Map<String, Object> find(String module, String id) {
        return sanitize(mutable(module, id), module);
    }

    public synchronized Map<String, Object> login(String username, String password) throws IOException {
        if (username.isBlank()) throw new SecurityException("用户名或密码错误，或账户已停用");
        Map<String, Object> account = table("users").stream().filter(row -> isEnabledUser(row)
                        && (username.equals(str(row.get("username"))) || username.equals(str(row.get("phone"))))
                        && PasswordHasher.matches(password, str(row.get("passwordHash"))))
                .findFirst().orElseThrow(() -> new SecurityException("用户名或密码错误，或账户已停用"));
        if (PasswordHasher.isLegacy(str(account.get("passwordHash")))) {
            account.put("passwordHash", PasswordHasher.hash(password));
            account.put("updatedAt", now());
            persist();
        }
        return sanitize(account, "users");
    }

    public synchronized Map<String, Object> user(String username) {
        return table("users").stream().filter(row -> isEnabledUser(row) && username.equals(str(row.get("username"))))
                .findFirst().map(row -> sanitize(row, "users"))
                .orElseThrow(() -> new SecurityException("账户不存在或已停用，请重新登录"));
    }

    public synchronized void changePassword(Map<String, Object> user, String oldPassword, String newPassword) throws IOException {
        Map<String, Object> row = mutable("users", str(user.get("id")));
        if (!PasswordHasher.matches(oldPassword, str(row.get("passwordHash")))) throw new IllegalArgumentException("当前密码不正确");
        if (newPassword == null || newPassword.length() < 6) throw new IllegalArgumentException("新密码至少 6 位");
        if (newPassword.equals(oldPassword)) throw new IllegalArgumentException("新密码不能与当前密码相同");
        row.put("passwordHash", PasswordHasher.hash(newPassword));
        row.put("updatedAt", now());
        log("users", row, user, "修改密码", "用户自助修改登录密码");
        persist();
    }

    private boolean isEnabledUser(Map<String, Object> user) {
        return !"停用".equals(str(user.get("status")))
                && (isAdmin(user) || ("USER".equals(str(user.get("role")))
                && access.organizations().isActive(access.organizations().accountOrganization(user))));
    }

    public synchronized Map<String, Object> bootstrap(Map<String, Object> user) throws IOException {
        Map<String, Object> result = new LinkedHashMap<>();
        OrganizationAccess hierarchy = access.organizations();
        Set<String> modules = allowedModules(user);
        Map<String, Object> identity = new LinkedHashMap<>(user);
        identity.put("organizationId", hierarchy.accountOrganization(user));
        result.put("user", identity);
        result.put("allowedModules", modules);
        if (!isAdmin(user)) {
            Map<String, Set<String>> scopes = new LinkedHashMap<>();
            for (String module : modules) scopes.put(module, projectScope(module, user, hierarchy));
            result.put("moduleProjects", scopes);
        }
        List<Map<String, Object>> organizations = listRows("organizations", user, RecordFilter.NONE);
        List<Map<String, Object>> directory = isAdmin(user) ? organizations
                : organizations.stream().map(row -> fields(row, "id", "name", "type", "parentId", "parentName", "branch", "companyName")).toList();
        result.put("organizations", directory);
        result.put("projects", directory.stream().filter(row -> OrganizationAccess.PROJECT.equals(row.get("type"))).toList());
        result.put("suppliers", references("materialSuppliers", user, modules, Set.of("purchases", "supplierMatches", "materialPrices"), "id", "name", "contact", "phone"));
        result.put("employees", references("employees", user, modules,
                Set.of("salaryPayments", "bonusRequests", "attendance", "attendanceCorrections", "leaves", "attendanceStats"),
                "id", "name", "projectId", "employmentStatus").stream()
                .filter(row -> !"离职".equals(str(row.get("employmentStatus")))).toList());
        result.put("accounts", references("accounts", user, modules, PAYMENT_MODULES, "id", "accountName", "projectId"));
        result.put("purchases", references("purchases", user, modules, Set.of("materialPayments"),
                "id", "orderNo", "materialName", "projectId", "receiptStatus", "supplierId", "category",
                "purchaseDate", "receiptNo", "actualAmount", "paidAmount"));
        if (isAdmin(user)) {
            result.put("grantableModules", GRANTABLE_MODULES);
            result.put("roleDirectory", table("roles").stream().map(row -> fields(row, "id", "name", "status", "roleCode", "organizationType", "modules")).toList());
            result.put("userDirectory", listRows("users", user, RecordFilter.NONE).stream()
                    .map(row -> fields(row, "id", "name", "username", "organizationId", "status")).toList());
        }
        result.put("unread", todos(user, "todo").size());
        result.put("serverTime", now());
        return result;
    }

    private static Map<String, Object> fields(Map<String, Object> row, String... keys) {
        Map<String, Object> result = new LinkedHashMap<>();
        for (String key : keys) {
            if (row.containsKey(key)) result.put(key, row.get(key));
        }
        return result;
    }

    private List<Map<String, Object>> references(String module, Map<String, Object> user, Set<String> modules,
                                                 Set<String> usingModules, String... keys) {
        Map<String, Map<String, Object>> references = new LinkedHashMap<>();
        if (modules.contains(module)) {
            for (var row : listRows(module, user, RecordFilter.NONE)) references.put(str(row.get("id")), row);
        }
        if (modules.stream().noneMatch(usingModules::contains)) return List.copyOf(references.values());
        var hierarchy = access.organizations();
        Set<String> projects = new java.util.HashSet<>();
        for (String consumer : usingModules) {
            if (modules.contains(consumer)) projects.addAll(projectScope(consumer, user, hierarchy));
        }
        for (var row : table(module)) {
            String projectId = str(row.get("projectId"));
            if (projectId.isEmpty() || projects.contains(projectId)) {
                references.putIfAbsent(str(row.get("id")), fields(row, keys));
            }
        }
        return List.copyOf(references.values());
    }

    public synchronized List<Map<String, Object>> list(String module, Map<String, Object> user, RecordFilter filter) throws IOException {
        checkAccess(module, user, false);
        if ("workflowNodes".equals(module)) return filterRows(workflow.configurableNodes(), filter);
        if ("permissionSettings".equals(module)) return filterRows(permissionSettings(), filter);
        if ("permissionLibrary".equals(module)) return filterRows(GRANTABLE_MODULES.stream()
                .map(key -> Map.<String, Object>of("id", key, "code", key, "module", key)).toList(), filter);
        return listRows(module, user, filter);
    }

    private List<Map<String, Object>> listRows(String module, Map<String, Object> user, RecordFilter filter) {
        OrganizationAccess hierarchy = access.organizations();
        String home = hierarchy.accountOrganization(user);
        Set<String> projects = projectScope(module, user, hierarchy);
        String storage = "projects".equals(module) ? "organizations" : module;
        List<Map<String, Object>> rows = table(storage).stream()
                .filter(row -> !"projects".equals(module) || OrganizationAccess.PROJECT.equals(row.get("type")))
                .filter(row -> isAdmin(user) || !"projects".equals(module) || projects.contains(str(row.get("id"))))
                .filter(row -> isAdmin(user) || inScope(storage, row, home, projects, hierarchy))
                .map(row -> describe(storage, row, hierarchy)).toList();
        return filterRows(rows, filter);
    }

    private List<Map<String, Object>> filterRows(List<Map<String, Object>> rows, RecordFilter filter) {
        String keyword = str(filter.keyword()).trim().toLowerCase(Locale.ROOT);
        String projectId = str(filter.projectId());
        String status = str(filter.status());
        String month = str(filter.month());
        return rows.stream()
                .filter(row -> projectId.isEmpty() || projectId.equals(str(row.get("projectId"))))
                .filter(row -> status.isEmpty() || status.equals(str(row.get("status"))))
                .filter(row -> month.isEmpty() || BusinessRules.month(row).startsWith(month))
                .filter(row -> filter.fields().entrySet().stream().allMatch(entry -> fieldMatches(row, entry.getKey(), entry.getValue())))
                .filter(row -> keyword.isEmpty() || row.entrySet().stream()
                        .filter(entry -> !Set.of("passwordHash", "filePath", "fileContent").contains(entry.getKey()))
                        .anyMatch(entry -> str(entry.getValue()).toLowerCase(Locale.ROOT).contains(keyword)))
                .sorted(sortOrder(str(filter.fields().get("sort"))))
                .collect(Collectors.toCollection(ArrayList::new));
    }

    static boolean fieldMatches(Map<String, Object> row, String key, String expected) {
        if ("sort".equals(key)) return true;
        int split = key.indexOf('_');
        String op = split > 0 ? key.substring(0, split) : "";
        String field = split > 0 ? key.substring(split + 1) : key;
        String value = str(row.get(field));
        return switch (op) {
            case "eq" -> value.equals(expected);
            case "like" -> value.toLowerCase(Locale.ROOT).contains(expected.toLowerCase(Locale.ROOT));
            case "from" -> !value.isEmpty() && value.compareTo(expected) >= 0;
            case "to" -> !value.isEmpty() && value.substring(0, Math.min(value.length(), expected.length())).compareTo(expected) <= 0;
            case "in" -> Set.of(expected.split(",")).contains(value);
            default -> Set.of("name", "username", "phone").contains(key)
                    ? value.toLowerCase(Locale.ROOT).contains(expected.toLowerCase(Locale.ROOT))
                    : value.equals(expected);
        };
    }

    /** sort = "field:asc" or "field:desc"; defaults to newest first. Numeric values compare numerically. */
    static Comparator<Map<String, Object>> sortOrder(String sort) {
        Comparator<Map<String, Object>> newest = Comparator.comparing((Map<String, Object> row) -> str(row.get("createdAt"))).reversed();
        if (sort.isBlank() || !sort.matches("[A-Za-z][A-Za-z0-9]{0,63}:(asc|desc)")) return newest;
        String field = sort.substring(0, sort.indexOf(':'));
        Comparator<Map<String, Object>> order = (left, right) -> {
            Object a = left.get(field), b = right.get(field);
            if (a instanceof Number x && b instanceof Number y) return Double.compare(x.doubleValue(), y.doubleValue());
            return str(a).compareTo(str(b));
        };
        return (sort.endsWith(":desc") ? order.reversed() : order).thenComparing(newest);
    }

    private static boolean inScope(String module, Map<String, Object> row, String home, Set<String> projects, OrganizationAccess hierarchy) {
        if ("organizations".equals(module)) {
            String id = str(row.get("id"));
            return hierarchy.contains(home, id) || hierarchy.contains(id, home);
        }
        String recordProject = str(row.get("projectId"));
        return recordProject.isEmpty() || projects.contains(recordProject);
    }

    private Map<String, Object> describe(String module, Map<String, Object> row, OrganizationAccess hierarchy) {
        if ("organizations".equals(module)) return hierarchy.describe(sanitize(row, module));
        Map<String, Object> result = sanitize(row, module);
        if ("users".equals(module)) result.put("organizationId", hierarchy.accountOrganization(row));
        if ("positions".equals(module) && row.containsKey("userId")) {
            table("users").stream().filter(account -> row.get("userId").equals(account.get("id"))).findFirst()
                    .ifPresent(account -> { result.put("username", account.get("username")); result.put("accountName", account.get("name")); });
            result.put("organizationType", str(hierarchy.get(str(row.get("organizationId"))).get("type")));
        }
        return result;
    }

    private Map<String, Object> sanitize(Map<String, Object> row, String module) {
        Map<String, Object> result = new LinkedHashMap<>(row);
        result.remove("passwordHash");
        result.remove("filePath");
        result.remove("fileContent");
        result.remove("photoPath");
        result.remove("photoContent");
        result.remove("password");
        return result;
    }

    public synchronized Map<String, Object> create(String module, Map<String, Object> values, Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        if (Set.of("workflowNodes", "permissionSettings").contains(module)) throw new IllegalArgumentException("请编辑现有配置");
        Map<String, Object> row = editableFields(module, values);
        row.put("id", UUID.randomUUID().toString());
        row.put("createdAt", now());
        row.put("updatedAt", now());
        row.put("createdBy", user.get("username"));
        row.put("createdName", user.get("name"));
        row.putIfAbsent("status", "草稿");
        if (!isAdmin(user)) assignProject(module, row, user);
        if (WORKFLOW_MODULES.contains(module)) {
            row.put("billNo", nextBill(module));
            if ("purchases".equals(module)) row.put("orderNo", row.get("billNo"));
            row.putIfAbsent("approvalStatus", "未提交");
        }
        access.validate(module, row, null);
        if ("users".equals(module)) handlePassword(row, null);
        BusinessRules.calculate(this, module, row);
        handleFile(row);
        BusinessRules.applyProjectLocation(this, module, row);
        table(storageModule(module)).add(row);
        if ("positions".equals(module)) access.markManaged(row);
        log(module, row, user, "新增", "新增记录");
        persist();
        return describe(storageModule(module), row, access.organizations());
    }

    public synchronized Map<String, Object> update(String module, String id, Map<String, Object> values,
                                                    Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        if ("permissionSettings".equals(module)) return updatePermissions(id, values, user);
        if ("workflowNodes".equals(module)) return updateWorkflowRole(id, values, user);
        Map<String, Object> row = mutable(storageModule(module), id);
        if ("projects".equals(module) && !OrganizationAccess.PROJECT.equals(row.get("type"))) {
            throw new NoSuchElementException("项目不存在");
        }
        checkProject(module, row, user);
        if (!isAdmin(user) && str(row.get("projectId")).isEmpty()) {
            throw new SecurityException("共享记录由管理员维护");
        }
        if (Set.of("已审批", "已签订").contains(str(row.get("status")))) throw new IllegalStateException("已审批或已签订的数据已锁定，不能修改");
        if ("待审批".equals(str(row.get("status")))) throw new IllegalStateException("审批中的数据不能修改，请先由审批人驳回");
        Map<String, Object> updated = new LinkedHashMap<>(row);
        updated.putAll(editableFields(module, values));
        if (!isAdmin(user)) assignProject(module, updated, user);
        updated.put("updatedAt", now());
        access.validate(module, updated, row);
        if ("users".equals(module)) handlePassword(updated, str(row.get("passwordHash")));
        BusinessRules.calculate(this, module, updated);
        handleFile(updated);
        BusinessRules.applyProjectLocation(this, module, updated);
        if ("organizations".equals(storageModule(module))) {
            OrganizationAccess before = access.organizations();
            for (var child : table("organizations")) {
                if (!child.containsKey("parentId") && id.equals(before.parentId(child))) child.put("parentId", id);
            }
        }
        row.clear();
        row.putAll(updated);
        if ("positions".equals(module)) access.markManaged(row);
        log(module, updated, user, "修改", "修改记录");
        persist();
        return describe(storageModule(module), updated, access.organizations());
    }

    private static Map<String, Object> editableFields(String module, Map<String, Object> values) {
        Map<String, Object> editable = new LinkedHashMap<>(values);
        METADATA_FIELDS.forEach(editable::remove);
        if ("roles".equals(module)) editable.remove("modules");
        if (WORKFLOW_MODULES.contains(module)) WORKFLOW_FIELDS.forEach(editable::remove);
        if ("purchases".equals(module)) PURCHASE_RECEIPT_FIELDS.forEach(editable::remove);
        if (!"users".equals(module)) editable.remove("password");
        return editable;
    }

    public synchronized void delete(String module, String id, Map<String, Object> user) throws IOException {
        if (!isAdmin(user)) throw new SecurityException("普通用户无删除权限");
        checkAccess(module, user, true);
        if (Set.of("workflowNodes", "permissionSettings").contains(module)) throw new IllegalArgumentException("该配置不能删除");
        String storage = storageModule(module);
        Map<String, Object> row = mutable(storage, id);
        if ("projects".equals(module) && !OrganizationAccess.PROJECT.equals(row.get("type"))) {
            throw new NoSuchElementException("项目不存在");
        }
        checkReferences(storage, id, row);
        if (Set.of("已审批", "已签订").contains(str(row.get("status")))) throw new IllegalStateException("已审批或已签订的数据不能删除");
        if ("待审批".equals(str(row.get("status")))) throw new IllegalStateException("审批中的数据不能删除，请先由审批人驳回");
        table(storage).remove(row);
        table("workflowApprovals").removeIf(approval -> id.equals(str(approval.get("recordId")))
                && module.equals(str(approval.get("module"))));
        log(module, row, user, "删除", "删除记录并清理关联流程");
        persist(connection -> workflow.deleteByRecord(connection, module, id));
    }

    public synchronized Map<String, Object> submit(String module, String id, Map<String, Object> user) throws IOException {
        checkAccess(module, user, true);
        if (!WORKFLOW_MODULES.contains(module)) throw new IllegalArgumentException("该模块无需提交审批");
        Map<String, Object> row = mutable(module, id);
        checkProject(module, row, user);
        if (Set.of("待审批", "已审批").contains(str(row.get("status")))) throw new IllegalStateException("当前状态不能重复提交");
        BusinessRules.validateSubmit(module, row);
        List<Node> nodes = workflow.submissionNodes(module);
        workflow.validateRoleCandidates(nodes, str(row.get("projectId")), table("users"));
        String firstNode = nodes.get(0).name();
        String flowName = workflow.flowName(module);
        String approvalId = UUID.randomUUID().toString();
        row.put("status", "待审批");
        row.put("approvalStatus", "审批中");
        row.put("currentNode", firstNode);
        row.put("workflowInstanceId", approvalId);
        row.put("submittedAt", now());
        row.put("updatedAt", now());
        Map<String, Object> approval = new LinkedHashMap<>();
        approval.put("id", approvalId);
        approval.put("recordId", id);
        approval.put("module", module);
        approval.put("moduleName", moduleName(module));
        approval.put("flowName", flowName);
        approval.put("billNo", row.getOrDefault("billNo", id));
        approval.put("projectId", row.get("projectId"));
        approval.put("title", row.getOrDefault("title", row.getOrDefault("name", moduleName(module) + "审批")));
        approval.put("amount", row.getOrDefault("amount", row.getOrDefault("totalScore", 0)));
        approval.put("status", "待审批");
        approval.put("currentNode", firstNode);
        approval.put("currentApprover", "");
        approval.put("initiator", user.get("username"));
        approval.put("initiatorName", user.get("name"));
        approval.put("createdAt", now());
        approval.put("updatedAt", now());
        approval.put("history", new ArrayList<Map<String, Object>>());
        table("workflowApprovals").add(approval);
        log(module, row, user, "提交", "提交至" + firstNode);
        List<Map<String, Object>> users = table("users");
        persist(connection -> workflow.start(connection, approval, nodes, users));
        return sanitize(row, module);
    }

    @SuppressWarnings("unchecked")
    public synchronized Map<String, Object> approve(String approvalId, String action, String comment,
                                                     Map<String, Object> user) throws IOException {
        if (!Set.of("pass", "reject").contains(action)) throw new IllegalArgumentException("审批动作无效");
        if (comment.length() > 1000) throw new IllegalArgumentException("审批意见不能超过 1000 个字符");
        Map<String, Object> approval = mutable("workflowApprovals", approvalId);
        if (!"待审批".equals(str(approval.get("status")))) throw new IllegalStateException("该流程已处理");
        boolean pass = "pass".equals(action);
        String module = str(approval.get("module"));
        checkAccess(module, user, false);
        ApprovalTask task = workflow.requireApprovalTask(approvalId, user);
        String currentNode = task.name();
        Map<String, Object> row = mutable(module, str(approval.get("recordId")));
        checkProject(module, row, user);
        boolean finished = pass && task.nextNodeName() == null;
        if (finished && PAYMENT_MODULES.contains(module)) BusinessRules.onPaymentApproved(this, module, row);
        String nextNode = pass ? (finished ? "完成" : task.nextNodeName()) : "发起人修改";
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
        List<Map<String, Object>> previousHistory = (List<Map<String, Object>>) approval.get("history");
        List<Map<String, Object>> history = previousHistory == null ? new ArrayList<>() : new ArrayList<>(previousHistory);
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
        persist(connection -> workflow.complete(connection, approval, task, pass, finished, comment, user, nextNode));
        return new LinkedHashMap<>(approval);
    }

    public synchronized Map<String, Object> receive(String id, Map<String, Object> values, Map<String, Object> user) throws IOException {
        checkAccess("purchases", user, true);
        Map<String, Object> row = mutable("purchases", id);
        checkProject("purchases", row, user);
        if (!"已审批".equals(str(row.get("status")))) throw new IllegalStateException("采购订单审批通过后才能收货");
        if ("已收货".equals(str(row.get("receiptStatus")))) throw new IllegalStateException("该订单已完成收货，不能重复入库");
        if (row.get("items") instanceof List<?> items && !items.isEmpty()) {
            BusinessRules.receiveItems(row, values.get("items"));
        } else {
            double quantity = number(values.get("actualQuantity"));
            double price = number(values.get("actualPrice"));
            if (!Double.isFinite(quantity * price) || quantity <= 0 || price < 0) {
                throw new IllegalArgumentException("实收数量和价格必须有效");
            }
            row.put("actualQuantity", quantity);
            row.put("actualPrice", price);
            row.put("actualAmount", BusinessRules.round(quantity * price));
        }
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
        Set<String> modules = allowedModules(user);
        OrganizationAccess hierarchy = access.organizations();
        Map<String, Set<String>> projectScopes = new LinkedHashMap<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Map<String, Object> row : table("workflowApprovals")) {
            String module = str(row.get("module"));
            if (!modules.contains(module)) continue;
            if (!isAdmin(user) && !inScope(module, row, hierarchy.accountOrganization(user),
                    projectScopes.computeIfAbsent(module, key -> projectScope(key, user, hierarchy)), hierarchy)) continue;
            boolean pending = "待审批".equals(str(row.get("status")));
            if (!"history".equals(box) && pending == "done".equals(box)) continue;
            String id = str(row.get("id"));
            boolean canApprove = pending && workflow.canApprove(id, user);
            if (!visibleIds.contains(id) && !canApprove) continue;
            Map<String, Object> item = new LinkedHashMap<>(row);
            item.put("canApprove", canApprove);
            result.add(item);
        }
        result.sort(Comparator.comparing((Map<String, Object> row) -> str(row.get("createdAt"))).reversed());
        return result;
    }

    public synchronized Map<String, Object> workflowDetail(String module, String recordId, String approvalId,
                                                            Map<String, Object> user) throws IOException {
        checkAccess(module, user, false);
        Map<String, Object> record = find(module, recordId);
        checkProject(module, record, user);
        boolean exactApproval = approvalId != null && !approvalId.isBlank();
        if (exactApproval && !workflow.visibleIds(user).contains(approvalId) && !workflow.canApprove(approvalId, user)) {
            throw new SecurityException("无权查看指定的审批记录");
        }
        String instanceId = exactApproval ? approvalId : str(record.get("workflowInstanceId"));
        Map<String, Object> detail = workflow.detail(module, recordId, instanceId);
        if (exactApproval && !Boolean.TRUE.equals(detail.get("exists"))) {
            throw new NoSuchElementException("审批记录不存在或不属于该单据");
        }
        detail.put("record", record);
        return detail;
    }

    public synchronized List<Map<String, Object>> workflowDefinitions(Map<String, Object> user) throws IOException {
        if (!isAdmin(user)) throw new SecurityException("普通用户无流程配置查看权限");
        return workflow.definitions();
    }

    public synchronized Map<String, Object> dashboard(Map<String, Object> user, DashboardFilter filter) throws IOException {
        String screen = switch (str(filter.scope())) {
            case "company" -> "companyDashboard";
            case "branch" -> "branchDashboard";
            case "project" -> "projectDashboard";
            case "" -> !filter.projectId().isBlank() ? "projectDashboard"
                    : !filter.branch().isBlank() ? "branchDashboard" : "companyDashboard";
            default -> throw new IllegalArgumentException("无效的看板级别");
        };
        if (!allowedModules(user).contains(screen)) throw new SecurityException("无权访问此看板");
        OrganizationAccess hierarchy = access.organizations();
        Set<String> projectIds = isAdmin(user) ? null : projectScope(screen, user, hierarchy);
        return BusinessRules.dashboard(this, user, filter.year(), filter.projectId(), filter.branch(), filter.mode(), projectIds);
    }

    public synchronized Map<String, Object> file(String id, Map<String, Object> user) {
        return file("library", id, "file", user);
    }

    /** Attachment of any business record: kind "file" (附件/单据) or "photo" (照片). */
    public synchronized Map<String, Object> file(String module, String id, String kind, Map<String, Object> user) {
        checkModule(module);
        checkAccess(module, user, false);
        Map<String, Object> row = new LinkedHashMap<>(mutable(storageModule(module), id));
        checkProject(module, row, user);
        boolean photo = "photo".equals(kind);
        Object path = row.get(photo ? "photoPath" : "filePath");
        if (path == null) throw new NoSuchElementException("文件不存在");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filePath", path);
        result.put("fileName", row.get(photo ? "photoName" : "fileName"));
        return result;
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
        String password = str(row.remove("password"));
        if (password.isEmpty() && oldHash != null) return;
        if (password.length() < 6) throw new IllegalArgumentException("密码至少 6 位");
        row.put("passwordHash", PasswordHasher.hash(password));
    }

    private void checkAccess(String module, Map<String, Object> user, boolean write) {
        checkModule(module);
        if (!allowedModules(user).contains(module)) throw new SecurityException("没有该模块的访问权限");
        if (write && "projects".equals(module) && !isAdmin(user)) throw new SecurityException("只有管理员可以维护项目");
        if (write && READONLY_MODULES.contains(module)) throw new SecurityException("该模块为自动汇总或只读数据");
    }

    private void checkProject(String module, Map<String, Object> row, Map<String, Object> user) {
        if (!isAdmin(user) && !str(row.get("projectId")).isEmpty()
                && !projectScope(module, user, access.organizations()).contains(str(row.get("projectId")))) {
            throw new SecurityException("不能操作其他项目的数据");
        }
    }

    private void assignProject(String module, Map<String, Object> row, Map<String, Object> user) {
        Set<String> projects = projectScope(module, user, access.organizations());
        String project = str(row.get("projectId"));
        if (project.isEmpty() && projects.size() == 1) project = projects.iterator().next();
        if (!projects.contains(project)) throw new SecurityException("请选择权限范围内的项目");
        row.put("projectId", project);
    }

    private static String storageModule(String module) {
        return "projects".equals(module) ? "organizations" : module;
    }

    private static Set<String> grantableModules() {
        Set<String> modules = new java.util.TreeSet<>(ALL_MODULES);
        modules.removeAll(SYSTEM_MODULES);
        modules.addAll(DASHBOARDS);
        return modules;
    }

    private Set<String> allowedModules(Map<String, Object> user) {
        Set<String> modules = new java.util.TreeSet<>();
        modules.add("todo");
        if (isAdmin(user)) {
            modules.addAll(ALL_MODULES);
            modules.addAll(DASHBOARDS);
            modules.addAll(Set.of("workflowFlow", "approvalRecords"));
        } else if (access.legacyAccess(user)) {
            modules.addAll(legacyModules());
        } else {
            for (String id : access.roleIds(user, null, access.organizations())) modules.addAll(roleModules(id));
        }
        return modules;
    }

    private Set<String> projectScope(String module, Map<String, Object> user, OrganizationAccess hierarchy) {
        String home = hierarchy.accountOrganization(user);
        Set<String> projects = hierarchy.projectIds(home);
        if (isAdmin(user) || access.legacyAccess(user)) return projects;
        projects.removeIf(project -> access.roleIds(user, project, hierarchy).stream()
                .noneMatch(role -> roleModules(role).contains(module)));
        return projects;
    }

    private Set<String> legacyModules() {
        return table("roles").stream().filter(role -> "USER".equals(role.get("roleCode")) && role.containsKey("modules"))
                .findFirst().map(role -> roleModules(str(role.get("id")))).orElse(GRANTABLE_MODULES);
    }

    private Set<String> roleModules(String id) {
        return access.role(id).map(role -> {
            if (!(role.get("modules") instanceof List<?> values)) return Set.<String>of();
            return values.stream().map(value -> str(value)).filter(GRANTABLE_MODULES::contains).collect(Collectors.toSet());
        }).orElseGet(Set::of);
    }

    private List<Map<String, Object>> permissionSettings() {
        return table("roles").stream().filter(role -> !"ADMIN".equals(role.get("roleCode"))).map(role -> {
            Map<String, Object> item = fields(role, "id", "name", "organizationType", "status");
            item.put("modules", new ArrayList<>("USER".equals(role.get("roleCode")) ? legacyModules() : roleModules(str(role.get("id")))));
            return item;
        }).toList();
    }

    private Map<String, Object> updatePermissions(String id, Map<String, Object> values, Map<String, Object> operator) throws IOException {
        Map<String, Object> role = mutable("roles", id);
        if ("ADMIN".equals(role.get("roleCode"))) throw new IllegalArgumentException("系统管理员的权限固定");
        if (!(values.get("modules") instanceof List<?> input)) throw new IllegalArgumentException("请选择可见模块");
        List<String> modules = input.stream().map(value -> str(value)).distinct().sorted().toList();
        if (!GRANTABLE_MODULES.containsAll(modules)) throw new IllegalArgumentException("包含不可配置的模块");
        if (workflow.configurableNodes().stream().anyMatch(node -> id.equals(node.get("roleId")) && !modules.contains(node.get("module")))) {
            throw new IllegalArgumentException("请先调整使用该角色的流程节点，再移除对应模块权限");
        }
        role.put("modules", modules);
        role.put("updatedAt", now());
        log("permissionSettings", role, operator, "配置", "修改角色的可见模块");
        persist();
        return permissionSettings().stream().filter(item -> id.equals(item.get("id"))).findFirst().orElseThrow();
    }

    private Map<String, Object> updateWorkflowRole(String id, Map<String, Object> values, Map<String, Object> operator) throws IOException {
        String roleId = str(values.get("roleId"));
        Map<String, Object> node = workflow.configurableNodes().stream().filter(item -> id.equals(item.get("id")))
                .findFirst().orElseThrow(() -> new NoSuchElementException("审批节点不存在"));
        String module = str(node.get("module"));
        String type, value, name;
        if (roleId.isEmpty()) {
            Node original = workflow.defaultNode(module, ((Number) node.get("nodeOrder")).intValue());
            type = original.approverType();
            value = name = original.approverValue();
        } else {
            Map<String, Object> role = mutable("roles", roleId);
            if (!AccessAdministration.enabled(role) || AccessAdministration.builtInRole(role)) {
                throw new IllegalArgumentException("请选择已启用的业务角色");
            }
            if (!roleModules(roleId).contains(module)) {
                throw new IllegalArgumentException("请先在权限设置中授予此角色对应的业务模块");
            }
            type = "ORG_ROLE";
            value = roleId;
            name = str(role.get("name"));
        }
        log("workflowNodes", node, operator, "配置", "审批规则：" + name);
        persist(connection -> workflow.bindRole(connection, id, type, value));
        node.put("roleId", roleId);
        node.put("approverRole", name);
        return node;
    }

    private void checkReferences(String module, String id, Map<String, Object> row) throws IOException {
        boolean referenced = switch (module) {
            case "organizations" -> {
                var hierarchy = access.organizations();
                yield table("organizations").stream().anyMatch(child -> id.equals(hierarchy.parentId(child)))
                        || table("users").stream().anyMatch(account -> id.equals(hierarchy.accountOrganization(account)))
                        || table("positions").stream().anyMatch(position -> id.equals(position.get("organizationId")))
                        || tables.values().stream().flatMap(List::stream).anyMatch(record -> id.equals(record.get("projectId")));
            }
            case "users" -> isAdmin(row) || table("positions").stream().anyMatch(position -> id.equals(position.get("userId")));
            case "roles" -> AccessAdministration.builtInRole(row)
                    || table("positions").stream().anyMatch(position -> id.equals(position.get("roleId")))
                    || workflow.configurableNodes().stream().anyMatch(node -> id.equals(node.get("roleId")));
            default -> false;
        };
        if (referenced) throw new IllegalArgumentException("该记录由系统管理或已被其他记录引用，不能删除");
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

    synchronized void persist(BusinessRecordDao.SqlWork additionalWork) throws IOException {
        try {
            database.persist(tables, additionalWork);
        } catch (IOException e) {
            try {
                tables = database.load();
            } catch (IOException reloadFailure) {
                tables = null;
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

}

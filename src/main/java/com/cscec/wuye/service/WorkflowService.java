package com.cscec.wuye.service;

import com.cscec.wuye.dao.WorkflowDao;
import com.cscec.wuye.dao.WorkflowDao.ApprovalTask;
import com.cscec.wuye.dao.WorkflowDao.Flow;
import com.cscec.wuye.dao.WorkflowDao.Node;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.cscec.wuye.util.RecordValues.now;
import static com.cscec.wuye.util.RecordValues.str;

/** Selects approvers and advances persisted workflow tasks. */
final class WorkflowService {
    private final WorkflowDao dao;
    private final AccessAdministration access;

    WorkflowService(WorkflowDao dao, AccessAdministration access) {
        this.dao = dao;
        this.access = access;
    }

    void initialize(BusinessService service) throws IOException {
        dao.saveDefinitions(builtInFlows());
        migrateLegacy(service);
    }

    private static List<Flow> builtInFlows() {
        List<Flow> flows = new ArrayList<>();
        flows.add(new Flow("purchases", "采购申请审批流程", List.of(
                new Node(1, "项目后勤管理员审批", "PROJECT_POSITION", "项目后勤管理员", 24),
                new Node(2, "项目书记审批", "PROJECT_POSITION", "项目书记", 24),
                new Node(3, "供货商知会", "USER", "supplier", 24))));
        for (String module : BusinessService.PAYMENT_MODULES) {
            flows.add(new Flow(module, BusinessService.moduleName(module) + "审批流程", List.of(
                    new Node(1, "项目书记初审", "PROJECT_POSITION", "项目书记", 24),
                    new Node(2, "项目经理复核", "PROJECT_POSITION", "项目经理", 24),
                    new Node(3, "分公司后勤负责人终审", "PROJECT_POSITION", "分公司后勤负责人", 24),
                    new Node(4, "公司物业专班审批", "ROLE", "ADMIN", 24))));
        }
        flows.add(new Flow("plans", "专项方案策划审批流程", List.of(
                new Node(1, "项目书记审批", "PROJECT_POSITION", "项目书记", 24),
                new Node(2, "项目经理审批", "PROJECT_POSITION", "项目经理", 24),
                new Node(3, "分公司后勤管理员审批", "PROJECT_POSITION", "分公司后勤管理员", 24),
                new Node(4, "分公司后勤负责人审批", "PROJECT_POSITION", "分公司后勤负责人", 24),
                new Node(5, "公司策划岗审批", "ROLE", "ADMIN", 24),
                new Node(6, "公司专班负责人审批", "ROLE", "ADMIN", 24))));
        for (String module : BusinessService.WORKFLOW_MODULES) {
            if (flows.stream().noneMatch(flow -> flow.module().equals(module))) {
                flows.add(new Flow(module, BusinessService.moduleName(module) + "审批流程",
                        List.of(new Node(1, "项目后勤负责人审批", "PROJECT_POSITION", "项目后勤管理员", 24))));
            }
        }
        return flows;
    }

    List<Node> submissionNodes(String module) throws IOException {
        List<Node> nodes = dao.nodes(module);
        if (nodes.isEmpty()) throw new IllegalStateException("模块 " + module + " 未配置审批流程");
        return nodes;
    }

    String flowName(String module) throws IOException {
        String name = dao.flowName(module);
        return name == null ? BusinessService.moduleName(module) + "审批流程" : name;
    }

    void start(Connection connection, Map<String, Object> approval, List<Node> nodes,
               List<Map<String, Object>> users) throws SQLException {
        String approvalId = str(approval.get("id"));
        String projectId = str(approval.get("projectId"));
        String initiator = str(approval.get("initiator"));
        Node first = nodes.get(0);
        Approver assignee = candidate(users, projectId, first, initiator);
        approval.put("currentApprover", assignee.username());
        approval.put("approverName", assignee.name());
        dao.insertInstance(connection, approval, first, assignee.username());
        insertSubmission(connection, approval);
        for (Node node : nodes) {
            Approver user = node.equals(first) ? assignee : candidate(users, projectId, node, initiator);
            dao.insertTask(connection, approvalId, node.order(), node.name(), node.approverType(), node.approverValue(),
                    user.username(), user.name(), node.equals(first) ? "待审批" : "未开始",
                    node.equals(first) ? str(approval.get("createdAt")) : null, null, null, null, null);
        }
    }

    void complete(Connection connection, Map<String, Object> approval, ApprovalTask task, boolean pass,
                  boolean finished, String comment, Map<String, Object> user, String nextNode) throws SQLException {
        String approvalId = str(approval.get("id"));
        String taskId = approvalId + "-T" + task.order();
        String username = str(user.get("username"));
        String name = str(user.get("name"));
        dao.completeTask(connection, taskId, pass ? "已通过" : "已驳回", username, name, comment);
        dao.insertAction(connection, approvalId, taskId, task.order(), task.name(),
                pass ? "通过" : "驳回", username, name, comment);
        if (pass && !finished) {
            int nextOrder = task.order() + 1;
            dao.beginTask(connection, approvalId, nextOrder);
            Map<String, Object> nextTask = dao.task(connection, approvalId, nextOrder);
            approval.put("currentApprover", nextTask.get("assignee"));
            approval.put("approverName", nextTask.get("assigneeName"));
        } else {
            approval.put("currentApprover", finished ? "" : approval.get("initiator"));
        }
        dao.updateInstance(connection, approvalId, str(approval.get("status")), task.order() + (pass ? 1 : 0),
                nextNode, str(approval.get("currentApprover")), finished ? now() : null);
    }

    ApprovalTask requireApprovalTask(String approvalId, Map<String, Object> user) throws IOException {
        ApprovalTask task = dao.pendingTask(approvalId);
        if (!canApprove(task, user)) throw new SecurityException("您不是当前节点的候选人，或该任务已被处理");
        return task;
    }

    boolean canApprove(String approvalId, Map<String, Object> user) throws IOException {
        return canApprove(dao.pendingTask(approvalId), user);
    }

    private boolean canApprove(ApprovalTask task, Map<String, Object> user) {
        if (task == null) return false;
        if ("ORG_ROLE".equals(task.approverType())) {
            return access.canAssignRole(user, task.approverValue(), task.projectId());
        }
        if (BusinessService.isAdmin(user)) return true;
        if (!str(user.get("projectId")).equals(str(task.projectId()))) return false;
        if (str(user.get("username")).equals(str(task.assignee()))) return true;
        return switch (task.approverType()) {
            case "ROLE" -> task.approverValue().equals(str(user.get("role")));
            case "PROJECT_POSITION" -> task.approverValue().equals(str(user.get("position")));
            default -> false;
        };
    }

    Set<String> visibleIds(Map<String, Object> user) throws IOException {
        return dao.visibleIds(str(user.get("username")), BusinessService.isAdmin(user));
    }

    Map<String, Object> detail(String module, String recordId, String approvalId) throws IOException {
        Map<String, Object> result = new LinkedHashMap<>(dao.instanceDetail(module, recordId, approvalId));
        result.put("flowName", flowName(module));
        result.put("nodes", dao.nodes(module).stream().map(node -> Map.<String, Object>of(
                "order", node.order(), "name", node.name(), "approverType", node.approverType(),
                "approverValue", node.approverValue(), "timeLimit", node.timeLimit())).toList());
        return result;
    }

    List<Map<String, Object>> definitions() throws IOException {
        List<Map<String, Object>> definitions = dao.definitions();
        for (var flow : definitions) {
            if (!(flow.get("nodes") instanceof List<?> nodes)) continue;
            for (Object value : nodes) {
                if (value instanceof Map<?, ?> node && "ORG_ROLE".equals(node.get("approverType"))) {
                    // DAO returns the mutable maps used by the response.
                    @SuppressWarnings("unchecked") var response = (Map<String, Object>) node;
                    response.put("approverValue", roleName(str(node.get("approverValue"))));
                }
            }
        }
        return definitions;
    }

    List<Map<String, Object>> configurableNodes() throws IOException {
        List<Map<String, Object>> nodes = dao.configurableNodes();
        for (var node : nodes) {
            String value = str(node.get("approverValue"));
            boolean configured = "ORG_ROLE".equals(node.get("approverType"));
            node.put("roleId", configured ? value : "");
            node.put("approverRole", configured ? roleName(value) : value);
        }
        return nodes;
    }

    private String roleName(String id) {
        return access.role(id).map(role -> str(role.get("name"))).orElse(id);
    }

    Node defaultNode(String module, int order) {
        return builtInFlows().stream().filter(flow -> module.equals(flow.module())).flatMap(flow -> flow.nodes().stream())
                .filter(node -> node.order() == order).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("该节点没有内置审批规则"));
    }

    void bindRole(Connection connection, String id, String type, String value) throws SQLException {
        dao.updateApprover(connection, id, type, value);
    }

    void validateRoleCandidates(List<Node> nodes, String projectId, List<Map<String, Object>> users) {
        nodes.stream().filter(node -> "ORG_ROLE".equals(node.approverType()))
                .forEach(node -> candidate(users, projectId, node, ""));
    }

    void deleteByRecord(Connection connection, String module, String recordId) throws SQLException {
        dao.deleteByRecord(connection, module, recordId);
    }

    private void migrateLegacy(BusinessService service) throws IOException {
        Set<String> existing = dao.existingIds();
        List<Map<String, Object>> pending = service.table("workflowApprovals").stream()
                .filter(row -> !existing.contains(str(row.get("id")))).toList();
        if (pending.isEmpty()) return;
        List<Map<String, Object>> users = service.table("users");
        dao.inTransaction(connection -> {
            for (Map<String, Object> approval : pending) migrateOne(connection, approval, users);
        });
    }

    @SuppressWarnings("unchecked")
    private void migrateOne(Connection connection, Map<String, Object> approval, List<Map<String, Object>> users)
            throws SQLException {
        String module = str(approval.get("module"));
        String id = str(approval.get("id"));
        List<Node> nodes = dao.nodes(connection, module);
        if (nodes.isEmpty()) return;
        String current = str(approval.get("currentNode"));
        Node currentNode = nodes.stream().filter(node -> node.name().equals(current)).findFirst().orElse(nodes.get(0));
        String projectId = str(approval.get("projectId"));
        String initiator = str(approval.get("initiator"));
        Approver assignee = candidate(users, projectId, currentNode, initiator);
        dao.insertInstance(connection, approval, currentNode, assignee.username());
        insertSubmission(connection, approval);
        boolean approved = "已通过".equals(str(approval.get("status")));
        boolean rejected = "已驳回".equals(str(approval.get("status")));
        List<Map<String, Object>> history = (List<Map<String, Object>>) approval.getOrDefault("history", List.of());
        for (Node node : nodes) {
            String status = legacyTaskStatus(node, currentNode, approved, rejected);
            Approver user = candidate(users, projectId, node, initiator);
            Map<String, Object> event = history.stream()
                    .filter(item -> node.name().equals(str(item.get("node")))).findFirst().orElse(Map.of());
            dao.insertTask(connection, id, node.order(), node.name(), node.approverType(), node.approverValue(),
                    user.username(), user.name(), status,
                    node.order() <= currentNode.order() ? str(approval.get("createdAt")) : null,
                    str(event.get("approver")), str(event.get("approverName")),
                    str(event.get("createdAt")), str(event.get("comment")));
        }
        for (Map<String, Object> event : history) {
            dao.insertAction(connection, id, null, 0, str(event.get("node")), str(event.get("action")),
                    str(event.get("approver")), str(event.get("approverName")), str(event.get("comment")));
        }
        dao.updateInstance(connection, id, str(approval.get("status")), approved ? nodes.size() + 1 : currentNode.order(),
                current, assignee.username(), approved ? str(approval.getOrDefault("updatedAt", now())) : null);
    }

    private static String legacyTaskStatus(Node node, Node current, boolean approved, boolean rejected) {
        if (approved || node.order() < current.order()) return "已通过";
        if (!node.equals(current)) return "未开始";
        return rejected ? "已驳回" : "待审批";
    }

    private void insertSubmission(Connection connection, Map<String, Object> approval) throws SQLException {
        String id = str(approval.get("id"));
        String initiator = str(approval.get("initiator"));
        String name = str(approval.get("initiatorName"));
        String createdAt = str(approval.get("createdAt"));
        dao.insertTask(connection, id, 0, "发起", "INITIATOR", initiator, initiator, name, "已通过",
                createdAt, initiator, name, createdAt, "提交审批");
        dao.insertAction(connection, id, id + "-T0", 0, "发起", "提交", initiator, name, "提交审批");
    }

    private Approver candidate(List<Map<String, Object>> users, String projectId, Node node, String initiator) {
        var match = users.stream()
                .filter(user -> !"停用".equals(str(user.get("status"))) && matches(user, projectId, node))
                .min(Comparator.comparing((Map<String, Object> user) -> initiator.equals(str(user.get("username"))))
                        .thenComparing(user -> str(user.get("username"))));
        if (!"ORG_ROLE".equals(node.approverType())) {
            match = match.or(() -> users.stream().filter(BusinessService::isAdmin)
                    .filter(user -> !"停用".equals(str(user.get("status")))).findFirst());
        }
        return match
                .map(user -> new Approver(str(user.get("username")), str(user.get("name"))))
                .orElseThrow(() -> new IllegalStateException("审批节点未找到可用的审批人：" + node.name()));
    }

    private boolean matches(Map<String, Object> user, String projectId, Node node) {
        return switch (node.approverType()) {
            case "ORG_ROLE" -> access.canAssignRole(user, node.approverValue(), projectId);
            case "USER" -> node.approverValue().equals(str(user.get("username")));
            case "ROLE" -> node.approverValue().equals(str(user.get("role")));
            case "PROJECT_POSITION" -> node.approverValue().equals(str(user.get("position")))
                    && (projectId.isEmpty() || projectId.equals(str(user.get("projectId"))));
            default -> false;
        };
    }

    private record Approver(String username, String name) {}
}

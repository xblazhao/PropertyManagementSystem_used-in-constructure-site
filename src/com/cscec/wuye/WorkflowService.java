package com.cscec.wuye;

import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Database-driven workflow definitions, node authorization, instances, tasks and audit trail. */
final class WorkflowService {
    private final Database database;

    WorkflowService(Database database) {
        this.database = database;
    }

    record Node(int order, String name, String approverType, String approverValue, int timeLimit) {}
    private record Flow(String module, String name, List<Node> nodes) {}

    void initialize(Store store) throws IOException {
        ensureDefinitions(store);
        migrateLegacy(store);
    }

    private void ensureDefinitions(Store store) throws IOException {
        List<Flow> flows = new ArrayList<>();
        flows.add(new Flow("purchases", "采购申请审批流程", List.of(
                new Node(1, "项目后勤管理员审批", "PROJECT_POSITION", "项目后勤管理员", 24),
                new Node(2, "项目书记审批", "PROJECT_POSITION", "项目书记", 24),
                new Node(3, "供货商知会", "USER", "supplier", 24))));
        for (String module : Store.PAYMENT_MODULES) {
            flows.add(new Flow(module, Store.moduleName(module) + "审批流程", List.of(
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
        for (String module : Store.WORKFLOW_MODULES) {
            if (flows.stream().noneMatch(flow -> flow.module.equals(module))) {
                flows.add(new Flow(module, Store.moduleName(module) + "审批流程",
                        List.of(new Node(1, "项目后勤负责人审批", "PROJECT_POSITION", "项目后勤管理员", 24))));
            }
        }
        try (Connection connection = database.connection()) {
            connection.setAutoCommit(false);
            try {
                for (Flow flow : flows) {
                    String flowId = "FD-" + flow.module;
                    try (PreparedStatement statement = connection.prepareStatement("""
                            INSERT INTO wuye_wf_definition(id, flow_code, module, flow_name, version, enabled)
                            VALUES (?, ?, ?, ?, 1, 1) ON DUPLICATE KEY UPDATE flow_name = VALUES(flow_name)
                            """)) {
                        statement.setString(1, flowId);
                        statement.setString(2, "FLOW_" + flow.module.toUpperCase());
                        statement.setString(3, flow.module);
                        statement.setString(4, flow.name);
                        statement.executeUpdate();
                    }
                    for (Node node : flow.nodes) {
                        try (PreparedStatement statement = connection.prepareStatement("""
                                INSERT INTO wuye_wf_node(id, flow_id, node_order, node_name, approver_type, approver_value, time_limit_hours)
                                VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE
                                node_name = VALUES(node_name), approver_type = VALUES(approver_type),
                                approver_value = VALUES(approver_value), time_limit_hours = VALUES(time_limit_hours)
                                """)) {
                            statement.setString(1, "FN-" + flow.module + "-" + node.order);
                            statement.setString(2, flowId);
                            statement.setInt(3, node.order);
                            statement.setString(4, node.name);
                            statement.setString(5, node.approverType);
                            statement.setString(6, node.approverValue);
                            statement.setInt(7, node.timeLimit);
                            statement.executeUpdate();
                        }
                    }
                }
                connection.commit();
            } catch (SQLException e) {
                connection.rollback();
                throw e;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException e) {
            throw new IOException("初始化审批流程定义失败：" + e.getMessage(), e);
        }
    }

    List<Node> nodes(String module) throws IOException {
        List<Node> nodes = new ArrayList<>();
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("""
                     SELECT n.node_order, n.node_name, n.approver_type, n.approver_value, n.time_limit_hours
                     FROM wuye_wf_node n JOIN wuye_wf_definition d ON d.id = n.flow_id
                     WHERE d.module = ? AND d.enabled = 1 ORDER BY n.node_order
                     """)) {
            statement.setString(1, module);
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) nodes.add(new Node(result.getInt(1), result.getString(2),
                        result.getString(3), result.getString(4), result.getInt(5)));
            }
            return nodes;
        } catch (SQLException e) {
            throw new IOException("读取审批节点失败：" + e.getMessage(), e);
        }
    }

    List<String> nodeNames(String module) throws IOException {
        return nodes(module).stream().map(Node::name).toList();
    }

    String firstNode(String module) throws IOException {
        List<String> nodes = nodeNames(module);
        if (nodes.isEmpty()) throw new IllegalStateException("模块 " + module + " 未配置审批流程");
        return nodes.get(0);
    }

    String flowName(String module) throws IOException {
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("SELECT flow_name FROM wuye_wf_definition WHERE module = ?")) {
            statement.setString(1, module);
            try (ResultSet result = statement.executeQuery()) {
                if (result.next()) return result.getString(1);
            }
            return Store.moduleName(module) + "审批流程";
        } catch (SQLException e) {
            throw new IOException("读取审批流程名称失败：" + e.getMessage(), e);
        }
    }

    void start(Connection connection, Map<String, Object> approval, Store store) throws Exception {
        String module = Store.str(approval.get("module"));
        String approvalId = Store.str(approval.get("id"));
        List<Node> nodes = nodes(module);
        if (nodes.isEmpty()) throw new IllegalStateException("未配置审批节点");
        Node first = nodes.get(0);
        String[] assignee = candidate(store, Store.str(approval.get("projectId")), first,
                Store.str(approval.get("initiator")));
        approval.put("currentNode", first.name);
        approval.put("currentApprover", assignee[0]);
        approval.put("approverName", assignee[1]);
        insertInstance(connection, approval, first, assignee[0]);
        insertTask(connection, approvalId, 0, "发起", "INITIATOR", Store.str(approval.get("initiator")),
                Store.str(approval.get("initiator")), Store.str(approval.get("initiatorName")), "已通过",
                Store.str(approval.get("createdAt")), Store.str(approval.get("initiator")),
                Store.str(approval.get("initiatorName")), Store.str(approval.get("createdAt")), "提交审批");
        for (Node node : nodes) {
            String[] user = candidate(store, Store.str(approval.get("projectId")), node, Store.str(approval.get("initiator")));
            insertTask(connection, approvalId, node.order, node.name, node.approverType, node.approverValue,
                    user[0], user[1], node.order == 1 ? "待审批" : "未开始",
                    node.order == 1 ? Store.str(approval.get("createdAt")) : null, null, null, null, null);
        }
        insertAction(connection, approvalId, approvalId + "-T0", 0, "发起", "提交",
                Store.str(approval.get("initiator")), Store.str(approval.get("initiatorName")), "提交审批");
    }

    void complete(Connection connection, Map<String, Object> approval, String nodeName, String action,
                  String comment, Map<String, Object> user, String nextNode, boolean finished, Store store) throws Exception {
        String approvalId = Store.str(approval.get("id"));
        String taskId = approvalId + "-T" + currentTaskOrder(connection, approvalId, nodeName);
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_task SET status = ?, approved_by = ?, approved_by_name = ?, approved_at = ?, comment = ?
                WHERE id = ? AND status = '待审批'
                """)) {
            statement.setString(1, "pass".equals(action) ? "已通过" : "已驳回");
            statement.setString(2, Store.str(user.get("username")));
            statement.setString(3, Store.str(user.get("name")));
            statement.setTimestamp(4, Timestamp.valueOf(Store.now()));
            statement.setString(5, comment);
            statement.setString(6, taskId);
            if (statement.executeUpdate() == 0) throw new IllegalStateException("审批任务已处理或当前节点不匹配");
        }
        insertAction(connection, approvalId, taskId, currentTaskOrder(connection, approvalId, nodeName), nodeName,
                "pass".equals(action) ? "通过" : "驳回", Store.str(user.get("username")), Store.str(user.get("name")), comment);
        if ("pass".equals(action) && !finished) {
            int nextOrder = currentTaskOrder(connection, approvalId, nodeName) + 1;
            try (PreparedStatement statement = connection.prepareStatement("""
                    UPDATE wuye_wf_task SET status = '待审批', received_at = ? WHERE instance_id = ? AND node_order = ?
                    """)) {
                statement.setTimestamp(1, Timestamp.valueOf(Store.now()));
                statement.setString(2, approvalId);
                statement.setInt(3, nextOrder);
                statement.executeUpdate();
            }
            Map<String, Object> nextTask = task(connection, approvalId, nextOrder);
            approval.put("currentApprover", nextTask.get("assignee"));
            approval.put("approverName", nextTask.get("assigneeName"));
        } else {
            approval.put("currentApprover", finished ? "" : approval.get("initiator"));
        }
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_instance SET status = ?, current_node_order = ?, current_node_name = ?,
                    current_assignee = ?, updated_at = ?, finished_at = ? WHERE id = ?
                """)) {
            int currentOrder = currentTaskOrder(connection, approvalId, nodeName);
            statement.setString(1, "pass".equals(action) ? (finished ? "已通过" : "待审批") : "已驳回");
            statement.setInt(2, finished ? currentOrder + 1 : currentOrder + ("pass".equals(action) ? 1 : 0));
            statement.setString(3, nextNode);
            statement.setString(4, Store.str(approval.get("currentApprover")));
            statement.setTimestamp(5, Timestamp.valueOf(Store.now()));
            statement.setTimestamp(6, finished ? Timestamp.valueOf(Store.now()) : null);
            statement.setString(7, approvalId);
            statement.executeUpdate();
        }
    }

    boolean canApprove(String approvalId, Map<String, Object> user) throws IOException {
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("""
                     SELECT i.project_id, t.assignee, t.approver_type, t.approver_value
                     FROM wuye_wf_instance i JOIN wuye_wf_task t ON t.instance_id = i.id
                     WHERE i.id = ? AND i.status = '待审批' AND t.status = '待审批' AND t.node_order = i.current_node_order
                     """)) {
            statement.setString(1, approvalId);
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) return false;
                if (Store.isAdmin(user)) return true;
                String projectId = Store.str(result.getString(1));
                if (!Store.str(user.get("projectId")).equals(projectId)) return false;
                String assignee = Store.str(result.getString(2));
                if (Store.str(user.get("username")).equals(assignee)) return true;
                String type = Store.str(result.getString(3));
                String value = Store.str(result.getString(4));
                if ("ROLE".equals(type)) return value.equals(Store.str(user.get("role")));
                if ("PROJECT_POSITION".equals(type)) return value.equals(Store.str(user.get("position")));
                return false;
            }
        } catch (SQLException e) {
            throw new IOException("校验节点审批权限失败：" + e.getMessage(), e);
        }
    }

    Set<String> visibleIds(Map<String, Object> user) throws IOException {
        Set<String> ids = new LinkedHashSet<>();
        String sql = Store.isAdmin(user) ? "SELECT id FROM wuye_wf_instance" : """
                SELECT DISTINCT i.id FROM wuye_wf_instance i
                LEFT JOIN wuye_wf_task t ON t.instance_id = i.id
                LEFT JOIN wuye_wf_action a ON a.instance_id = i.id
                WHERE i.initiator = ? OR t.assignee = ? OR a.operator = ?
                """;
        try (Connection connection = database.connection(); PreparedStatement statement = connection.prepareStatement(sql)) {
            if (!Store.isAdmin(user)) {
                String username = Store.str(user.get("username"));
                statement.setString(1, username);
                statement.setString(2, username);
                statement.setString(3, username);
            }
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) ids.add(result.getString(1));
            }
            return ids;
        } catch (SQLException e) {
            throw new IOException("读取用户可见审批流程失败：" + e.getMessage(), e);
        }
    }

    Map<String, Object> detail(String module, String recordId) throws IOException {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("flowName", flowName(module));
        result.put("nodes", nodes(module).stream().map(node -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("order", node.order);
            item.put("name", node.name);
            item.put("approverType", node.approverType);
            item.put("approverValue", node.approverValue);
            item.put("timeLimit", node.timeLimit);
            return item;
        }).toList());
        try (Connection connection = database.connection()) {
            Map<String, Object> instance = single(connection, "SELECT * FROM wuye_wf_instance WHERE module = ? AND record_id = ?", module, recordId);
            result.put("exists", !instance.isEmpty());
            result.put("instance", instance);
            if (!instance.isEmpty()) {
                String id = Store.str(instance.get("id"));
                result.put("tasks", list(connection, "SELECT * FROM wuye_wf_task WHERE instance_id = ? ORDER BY node_order", id));
                result.put("actions", list(connection, "SELECT * FROM wuye_wf_action WHERE instance_id = ? ORDER BY created_at, node_order", id));
            } else {
                result.put("tasks", List.of());
                result.put("actions", List.of());
            }
            return result;
        } catch (SQLException e) {
            throw new IOException("读取审批详情失败：" + e.getMessage(), e);
        }
    }

    List<Map<String, Object>> definitions() throws IOException {
        try (Connection connection = database.connection()) {
            List<Map<String, Object>> flows = list(connection,
                    "SELECT id, flow_code, module, flow_name, version, enabled FROM wuye_wf_definition ORDER BY flow_name");
            for (Map<String, Object> flow : flows) {
                flow.put("nodes", list(connection,
                        "SELECT node_order, node_name, approver_type, approver_value, time_limit_hours FROM wuye_wf_node WHERE flow_id = ? ORDER BY node_order",
                        Store.str(flow.get("id"))));
            }
            return flows;
        } catch (SQLException e) {
            throw new IOException("读取流程定义失败：" + e.getMessage(), e);
        }
    }

    void deleteByRecord(Connection connection, String module, String recordId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("DELETE FROM wuye_wf_instance WHERE module = ? AND record_id = ?")) {
            statement.setString(1, module);
            statement.setString(2, recordId);
            statement.executeUpdate();
        }
    }

    private void migrateLegacy(Store store) throws IOException {
        Set<String> existing = new LinkedHashSet<>();
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("SELECT id FROM wuye_wf_instance");
             ResultSet result = statement.executeQuery()) {
            while (result.next()) existing.add(result.getString(1));
        } catch (SQLException e) {
            throw new IOException("检查历史审批实例失败：" + e.getMessage(), e);
        }
        List<Map<String, Object>> pending = store.table("workflowApprovals").stream()
                .filter(row -> !existing.contains(Store.str(row.get("id")))).toList();
        if (pending.isEmpty()) return;
        try (Connection connection = database.connection()) {
            connection.setAutoCommit(false);
            try {
                for (Map<String, Object> approval : pending) migrateOne(connection, approval, store);
                connection.commit();
            } catch (Exception e) {
                connection.rollback();
                throw new IOException("迁移历史审批实例失败：" + e.getMessage(), e);
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException e) {
            throw new IOException("迁移历史审批实例失败：" + e.getMessage(), e);
        }
    }

    @SuppressWarnings("unchecked")
    private void migrateOne(Connection connection, Map<String, Object> approval, Store store) throws Exception {
        String module = Store.str(approval.get("module"));
        String id = Store.str(approval.get("id"));
        List<Node> nodes = nodes(module);
        if (nodes.isEmpty()) return;
        String current = Store.str(approval.get("currentNode"));
        int currentIndex = Math.max(0, nodes.indexOf(nodes.stream().filter(node -> node.name.equals(current)).findFirst().orElse(nodes.get(0))));
        Node currentNode = nodes.get(currentIndex);
        String[] assignee = candidate(store, Store.str(approval.get("projectId")), currentNode, Store.str(approval.get("initiator")));
        insertInstance(connection, approval, currentNode, assignee[0]);
        insertTask(connection, id, 0, "发起", "INITIATOR", Store.str(approval.get("initiator")),
                Store.str(approval.get("initiator")), Store.str(approval.get("initiatorName")), "已通过",
                Store.str(approval.get("createdAt")), Store.str(approval.get("initiator")),
                Store.str(approval.get("initiatorName")), Store.str(approval.get("createdAt")), "提交审批");
        boolean approved = "已通过".equals(Store.str(approval.get("status")));
        boolean rejected = "已驳回".equals(Store.str(approval.get("status")));
        List<Map<String, Object>> history = (List<Map<String, Object>>) approval.getOrDefault("history", List.of());
        for (Node node : nodes) {
            String status = approved || node.order < currentNode.order ? "已通过"
                    : rejected && node.order == currentNode.order ? "已驳回"
                    : node.order == currentNode.order ? "待审批" : "未开始";
            String[] user = candidate(store, Store.str(approval.get("projectId")), node, Store.str(approval.get("initiator")));
            Map<String, Object> event = history.stream().filter(item -> node.name.equals(Store.str(item.get("node")))).findFirst().orElse(null);
            insertTask(connection, id, node.order, node.name, node.approverType, node.approverValue,
                    user[0], user[1], status,
                    node.order <= currentNode.order ? Store.str(approval.get("createdAt")) : null,
                    event == null ? null : Store.str(event.get("approverName")),
                    event == null ? null : Store.str(event.get("approverName")),
                    event == null ? null : Store.str(event.get("createdAt")),
                    event == null ? null : Store.str(event.get("comment")));
        }
        insertAction(connection, id, id + "-T0", 0, "发起", "提交", Store.str(approval.get("initiator")),
                Store.str(approval.get("initiatorName")), "提交审批");
        for (Map<String, Object> event : history) {
            insertAction(connection, id, null, 0, Store.str(event.get("node")), Store.str(event.get("action")),
                    Store.str(event.get("approverName")), Store.str(event.get("approverName")), Store.str(event.get("comment")));
        }
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_instance SET status = ?, current_node_order = ?, current_node_name = ?,
                    current_assignee = ?, finished_at = ? WHERE id = ?
                """)) {
            statement.setString(1, Store.str(approval.get("status")));
            statement.setInt(2, approved ? nodes.size() + 1 : currentNode.order);
            statement.setString(3, current);
            statement.setString(4, assignee[0]);
            statement.setTimestamp(5, approved ? Timestamp.valueOf(Store.str(approval.getOrDefault("updatedAt", Store.now()))) : null);
            statement.setString(6, id);
            statement.executeUpdate();
        }
    }

    private void insertInstance(Connection connection, Map<String, Object> approval, Node node, String assignee) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO wuye_wf_instance(id, flow_id, module, record_id, project_id, bill_no, title, amount, status,
                    current_node_order, current_node_name, current_assignee, initiator, initiator_name, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setString(1, Store.str(approval.get("id")));
            statement.setString(2, "FD-" + Store.str(approval.get("module")));
            statement.setString(3, Store.str(approval.get("module")));
            statement.setString(4, Store.str(approval.get("recordId")));
            statement.setString(5, Store.str(approval.get("projectId")));
            statement.setString(6, Store.str(approval.get("billNo")));
            statement.setString(7, Store.str(approval.get("title")));
            statement.setDouble(8, Store.number(approval.get("amount")));
            statement.setString(9, Store.str(approval.get("status")));
            statement.setInt(10, node.order);
            statement.setString(11, node.name);
            statement.setString(12, assignee);
            statement.setString(13, Store.str(approval.get("initiator")));
            statement.setString(14, Store.str(approval.get("initiatorName")));
            statement.setTimestamp(15, timestamp(Store.str(approval.get("createdAt"))));
            statement.setTimestamp(16, timestamp(Store.str(approval.getOrDefault("updatedAt", approval.get("createdAt")))));
            statement.executeUpdate();
        }
    }

    private void insertTask(Connection connection, String instanceId, int order, String name, String type, String value,
                            String assignee, String assigneeName, String status, String receivedAt, String approvedBy,
                            String approvedByName, String approvedAt, String comment) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO wuye_wf_task(id, instance_id, node_order, node_name, approver_type, approver_value,
                    assignee, assignee_name, status, received_at, approved_by, approved_by_name, approved_at, comment)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setString(1, instanceId + "-T" + order);
            statement.setString(2, instanceId);
            statement.setInt(3, order);
            statement.setString(4, name);
            statement.setString(5, type);
            statement.setString(6, value);
            statement.setString(7, assignee);
            statement.setString(8, assigneeName);
            statement.setString(9, status);
            statement.setTimestamp(10, timestamp(receivedAt));
            statement.setString(11, approvedBy);
            statement.setString(12, approvedByName);
            statement.setTimestamp(13, timestamp(approvedAt));
            statement.setString(14, comment);
            statement.executeUpdate();
        }
    }

    private void insertAction(Connection connection, String instanceId, String taskId, int order, String node,
                              String action, String operator, String operatorName, String comment) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO wuye_wf_action(id, instance_id, task_id, node_order, node_name, action, operator, operator_name, comment, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setString(1, UUID.randomUUID().toString().substring(0, 12));
            statement.setString(2, instanceId);
            statement.setString(3, taskId);
            statement.setInt(4, order);
            statement.setString(5, node);
            statement.setString(6, action);
            statement.setString(7, operator);
            statement.setString(8, operatorName);
            statement.setString(9, comment);
            statement.setTimestamp(10, Timestamp.valueOf(Store.now()));
            statement.executeUpdate();
        }
    }

    private String[] candidate(Store store, String projectId, Node node, String initiator) {
        List<Map<String, Object>> users = new ArrayList<>(store.table("users"));
        users.sort(Comparator.comparing(row -> Store.str(row.get("username")).equals(initiator)));
        if ("INITIATOR".equals(node.approverType)) {
            return users.stream().filter(row -> Store.str(row.get("username")).equals(initiator)).findFirst()
                    .map(row -> new String[]{initiator, Store.str(row.get("name"))}).orElse(new String[]{initiator, initiator});
        }
        List<Map<String, Object>> candidates = users.stream().filter(row -> {
            if ("停用".equals(Store.str(row.get("status")))) return false;
            if ("USER".equals(node.approverType)) return node.approverValue.equals(Store.str(row.get("username")));
            if ("ROLE".equals(node.approverType)) return node.approverValue.equals(Store.str(row.get("role")));
            if ("PROJECT_POSITION".equals(node.approverType)) {
                return node.approverValue.equals(Store.str(row.get("position")))
                        && (projectId.isEmpty() || projectId.equals(Store.str(row.get("projectId"))));
            }
            return false;
        }).toList();
        if (!candidates.isEmpty()) {
            Map<String, Object> user = candidates.get(0);
            return new String[]{Store.str(user.get("username")), Store.str(user.get("name"))};
        }
        return new String[]{"manager", "管理员"};
    }

    private int currentTaskOrder(Connection connection, String instanceId, String nodeName) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "SELECT node_order FROM wuye_wf_task WHERE instance_id = ? AND node_name = ?")) {
            statement.setString(1, instanceId);
            statement.setString(2, nodeName);
            try (ResultSet result = statement.executeQuery()) {
                if (result.next()) return result.getInt(1);
            }
            throw new IllegalStateException("当前审批节点不存在：" + nodeName);
        }
    }

    private Map<String, Object> task(Connection connection, String instanceId, int order) throws SQLException {
        return single(connection, "SELECT * FROM wuye_wf_task WHERE instance_id = ? AND node_order = ?", instanceId, order);
    }

    private Map<String, Object> single(Connection connection, String sql, Object... params) throws SQLException {
        List<Map<String, Object>> rows = list(connection, sql, params);
        return rows.isEmpty() ? new LinkedHashMap<>() : rows.get(0);
    }

    private List<Map<String, Object>> list(Connection connection, String sql, Object... params) throws SQLException {
        List<Map<String, Object>> rows = new ArrayList<>();
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            for (int i = 0; i < params.length; i++) statement.setObject(i + 1, params[i]);
            try (ResultSet result = statement.executeQuery()) {
                int count = result.getMetaData().getColumnCount();
                while (result.next()) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (int i = 1; i <= count; i++) {
                        String name = result.getMetaData().getColumnLabel(i);
                        String camel = toCamel(name);
                        Object value = result.getObject(i);
                        if (value instanceof Timestamp timestamp) value = timestamp.toLocalDateTime().toString().replace('T', ' ');
                        else if (value instanceof java.time.LocalDateTime localDateTime) value = localDateTime.toString().replace('T', ' ');
                        row.put(camel, value);
                    }
                    rows.add(row);
                }
            }
        }
        return rows;
    }

    private static String toCamel(String value) {
        StringBuilder result = new StringBuilder();
        boolean upper = false;
        for (char c : value.toCharArray()) {
            if (c == '_') upper = true;
            else { result.append(upper ? Character.toUpperCase(c) : c); upper = false; }
        }
        return result.toString();
    }

    private static Timestamp timestamp(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            String text = value.replace('T', ' ');
            if (text.length() == 16) text += ":00";
            if (text.length() > 19) text = text.substring(0, 19);
            return Timestamp.valueOf(text);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}

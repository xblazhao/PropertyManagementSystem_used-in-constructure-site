package com.cscec.wuye.dao;

import com.cscec.wuye.util.RecordValues;

import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** SQL operations for approval definitions, instances, tasks and actions. */
public final class WorkflowDao {
    private final BusinessRecordDao database;

    public WorkflowDao(BusinessRecordDao database) {
        this.database = database;
    }

    public record Node(int order, String name, String approverType, String approverValue, int timeLimit) {}
    public record Flow(String module, String name, List<Node> nodes) {}
    public record ApprovalTask(String projectId, String assignee, String approverType, String approverValue,
                               int order, String name, String nextNodeName) {}

    public void inTransaction(BusinessRecordDao.SqlWork work) throws IOException {
        database.inTransaction(work);
    }

    public void saveDefinitions(List<Flow> flows) throws IOException {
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
                        statement.setString(2, "FLOW_" + flow.module.toUpperCase(Locale.ROOT));
                        statement.setString(3, flow.module);
                        statement.setString(4, flow.name);
                        statement.executeUpdate();
                    }
                    for (Node node : flow.nodes) {
                        try (PreparedStatement statement = connection.prepareStatement("""
                                INSERT INTO wuye_wf_node(id, flow_id, node_order, node_name, approver_type, approver_value, time_limit_hours)
                                VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id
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

    public List<Node> nodes(String module) throws IOException {
        try (Connection connection = database.connection()) {
            return nodes(connection, module);
        } catch (SQLException e) {
            throw new IOException("读取审批节点失败：" + e.getMessage(), e);
        }
    }

    public List<Node> nodes(Connection connection, String module) throws SQLException {
        List<Node> nodes = new ArrayList<>();
        try (PreparedStatement statement = connection.prepareStatement("""
                     SELECT n.node_order, n.node_name, n.approver_type, n.approver_value, n.time_limit_hours
                     FROM wuye_wf_node n JOIN wuye_wf_definition d ON d.id = n.flow_id
                     WHERE d.module = ? AND d.enabled = 1 ORDER BY n.node_order
                     """)) {
            statement.setString(1, module);
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) {
                    nodes.add(new Node(result.getInt(1), result.getString(2), result.getString(3),
                            result.getString(4), result.getInt(5)));
                }
            }
        }
        return nodes;
    }

    public String flowName(String module) throws IOException {
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("SELECT flow_name FROM wuye_wf_definition WHERE module = ?")) {
            statement.setString(1, module);
            try (ResultSet result = statement.executeQuery()) {
                if (result.next()) return result.getString(1);
            }
            return null;
        } catch (SQLException e) {
            throw new IOException("读取审批流程名称失败：" + e.getMessage(), e);
        }
    }

    public void completeTask(Connection connection, String taskId, String status, String approvedBy,
                             String approvedByName, String comment) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_task SET status = ?, approved_by = ?, approved_by_name = ?, approved_at = ?, comment = ?
                WHERE id = ? AND status = '待审批'
                """)) {
            statement.setString(1, status);
            statement.setString(2, approvedBy);
            statement.setString(3, approvedByName);
            statement.setTimestamp(4, timestamp(RecordValues.now()));
            statement.setString(5, comment);
            statement.setString(6, taskId);
            if (statement.executeUpdate() == 0) {
                throw new IllegalStateException("审批任务已处理或当前节点不匹配");
            }
        }
    }

    public void beginTask(Connection connection, String instanceId, int order) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_task SET status = '待审批', received_at = ?
                WHERE instance_id = ? AND node_order = ? AND status = '未开始'
                """)) {
            statement.setTimestamp(1, timestamp(RecordValues.now()));
            statement.setString(2, instanceId);
            statement.setInt(3, order);
            if (statement.executeUpdate() == 0) {
                throw new IllegalStateException("下一审批节点不存在或已处理");
            }
        }
    }

    public void updateInstance(Connection connection, String instanceId, String status, int order, String nodeName,
                               String assignee, String finishedAt) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                UPDATE wuye_wf_instance SET status = ?, current_node_order = ?, current_node_name = ?,
                    current_assignee = ?, updated_at = ?, finished_at = ? WHERE id = ?
                """)) {
            statement.setString(1, status);
            statement.setInt(2, order);
            statement.setString(3, nodeName);
            statement.setString(4, assignee);
            statement.setTimestamp(5, timestamp(RecordValues.now()));
            statement.setTimestamp(6, timestamp(finishedAt));
            statement.setString(7, instanceId);
            statement.executeUpdate();
        }
    }

    public ApprovalTask pendingTask(String approvalId) throws IOException {
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("""
                     SELECT i.project_id, t.assignee, t.approver_type, t.approver_value,
                         t.node_order, t.node_name, next_task.node_name
                     FROM wuye_wf_instance i JOIN wuye_wf_task t ON t.instance_id = i.id
                     LEFT JOIN wuye_wf_task next_task
                         ON next_task.instance_id = i.id AND next_task.node_order = t.node_order + 1
                     WHERE i.id = ? AND i.status = '待审批' AND t.status = '待审批' AND t.node_order = i.current_node_order
                     """)) {
            statement.setString(1, approvalId);
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) {
                    return null;
                }
                return new ApprovalTask(RecordValues.str(result.getString(1)), RecordValues.str(result.getString(2)),
                        RecordValues.str(result.getString(3)), RecordValues.str(result.getString(4)),
                        result.getInt(5), result.getString(6), result.getString(7));
            }
        } catch (SQLException e) {
            throw new IOException("读取当前审批任务失败：" + e.getMessage(), e);
        }
    }

    public Set<String> visibleIds(String username, boolean admin) throws IOException {
        Set<String> ids = new LinkedHashSet<>();
        String sql = admin ? "SELECT id FROM wuye_wf_instance" : """
                SELECT DISTINCT i.id FROM wuye_wf_instance i
                LEFT JOIN wuye_wf_task t ON t.instance_id = i.id
                LEFT JOIN wuye_wf_action a ON a.instance_id = i.id
                WHERE i.initiator = ? OR t.assignee = ? OR a.operator = ?
                """;
        try (Connection connection = database.connection(); PreparedStatement statement = connection.prepareStatement(sql)) {
            if (!admin) {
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

    public Map<String, Object> instanceDetail(String module, String recordId, String approvalId) throws IOException {
        Map<String, Object> result = new LinkedHashMap<>();
        try (Connection connection = database.connection()) {
            Map<String, Object> instance;
            if (approvalId == null || approvalId.isBlank()) {
                instance = single(connection, """
                        SELECT * FROM wuye_wf_instance WHERE module = ? AND record_id = ?
                        ORDER BY created_at DESC, id DESC LIMIT 1
                        """, module, recordId);
            } else {
                instance = single(connection, """
                        SELECT * FROM wuye_wf_instance WHERE module = ? AND record_id = ? AND id = ?
                        """, module, recordId, approvalId);
            }
            result.put("exists", !instance.isEmpty());
            result.put("instance", instance);
            if (instance.isEmpty()) {
                result.put("tasks", List.of());
                result.put("actions", List.of());
            } else {
                String id = RecordValues.str(instance.get("id"));
                result.put("tasks", list(connection,
                        "SELECT * FROM wuye_wf_task WHERE instance_id = ? ORDER BY node_order", id));
                result.put("actions", list(connection,
                        "SELECT * FROM wuye_wf_action WHERE instance_id = ? ORDER BY created_at, node_order", id));
            }
            return result;
        } catch (SQLException e) {
            throw new IOException("读取审批详情失败：" + e.getMessage(), e);
        }
    }

    public List<Map<String, Object>> definitions() throws IOException {
        try (Connection connection = database.connection()) {
            List<Map<String, Object>> flows = list(connection,
                    "SELECT id, flow_code, module, flow_name, version, enabled FROM wuye_wf_definition ORDER BY flow_name");
            for (Map<String, Object> flow : flows) {
                flow.put("nodes", list(connection,
                        "SELECT node_order, node_name, approver_type, approver_value, time_limit_hours FROM wuye_wf_node WHERE flow_id = ? ORDER BY node_order",
                        RecordValues.str(flow.get("id"))));
            }
            return flows;
        } catch (SQLException e) {
            throw new IOException("读取流程定义失败：" + e.getMessage(), e);
        }
    }

    public List<Map<String, Object>> configurableNodes() throws IOException {
        try (Connection connection = database.connection()) {
            return list(connection, """
                    SELECT n.id, d.module, d.flow_name, n.node_order, n.node_name, n.approver_type,
                           n.approver_value, n.time_limit_hours
                    FROM wuye_wf_node n JOIN wuye_wf_definition d ON d.id = n.flow_id
                    ORDER BY d.flow_name, n.node_order
                    """);
        } catch (SQLException e) {
            throw new IOException("读取审批节点配置失败", e);
        }
    }

    public void updateApprover(Connection connection, String id, String type, String value) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "UPDATE wuye_wf_node SET approver_type = ?, approver_value = ? WHERE id = ?")) {
            statement.setString(1, type);
            statement.setString(2, value);
            statement.setString(3, id);
            statement.executeUpdate();
        }
    }

    public void deleteByRecord(Connection connection, String module, String recordId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("DELETE FROM wuye_wf_instance WHERE module = ? AND record_id = ?")) {
            statement.setString(1, module);
            statement.setString(2, recordId);
            statement.executeUpdate();
        }
    }

    public Set<String> existingIds() throws IOException {
        Set<String> ids = new LinkedHashSet<>();
        try (Connection connection = database.connection();
             PreparedStatement statement = connection.prepareStatement("SELECT id FROM wuye_wf_instance");
             ResultSet result = statement.executeQuery()) {
            while (result.next()) {
                ids.add(result.getString(1));
            }
        } catch (SQLException e) {
            throw new IOException("检查历史审批实例失败：" + e.getMessage(), e);
        }
        return ids;
    }

    public void insertInstance(Connection connection, Map<String, Object> approval, Node node, String assignee) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO wuye_wf_instance(id, flow_id, module, record_id, project_id, bill_no, title, amount, status,
                    current_node_order, current_node_name, current_assignee, initiator, initiator_name, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setString(1, RecordValues.str(approval.get("id")));
            statement.setString(2, "FD-" + RecordValues.str(approval.get("module")));
            statement.setString(3, RecordValues.str(approval.get("module")));
            statement.setString(4, RecordValues.str(approval.get("recordId")));
            statement.setString(5, RecordValues.str(approval.get("projectId")));
            statement.setString(6, RecordValues.str(approval.get("billNo")));
            statement.setString(7, RecordValues.str(approval.get("title")));
            statement.setDouble(8, RecordValues.number(approval.get("amount")));
            statement.setString(9, RecordValues.str(approval.get("status")));
            statement.setInt(10, node.order);
            statement.setString(11, node.name);
            statement.setString(12, assignee);
            statement.setString(13, RecordValues.str(approval.get("initiator")));
            statement.setString(14, RecordValues.str(approval.get("initiatorName")));
            statement.setTimestamp(15, timestamp(RecordValues.str(approval.get("createdAt"))));
            statement.setTimestamp(16, timestamp(RecordValues.str(approval.getOrDefault("updatedAt", approval.get("createdAt")))));
            statement.executeUpdate();
        }
    }

    public void insertTask(Connection connection, String instanceId, int order, String name, String type, String value,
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

    public void insertAction(Connection connection, String instanceId, String taskId, int order, String node,
                              String action, String operator, String operatorName, String comment) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO wuye_wf_action(id, instance_id, task_id, node_order, node_name, action, operator, operator_name, comment, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setString(1, UUID.randomUUID().toString());
            statement.setString(2, instanceId);
            statement.setString(3, taskId);
            statement.setInt(4, order);
            statement.setString(5, node);
            statement.setString(6, action);
            statement.setString(7, operator);
            statement.setString(8, operatorName);
            statement.setString(9, comment);
            statement.setTimestamp(10, Timestamp.valueOf(RecordValues.now()));
            statement.executeUpdate();
        }
    }

    public Map<String, Object> task(Connection connection, String instanceId, int order) throws SQLException {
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

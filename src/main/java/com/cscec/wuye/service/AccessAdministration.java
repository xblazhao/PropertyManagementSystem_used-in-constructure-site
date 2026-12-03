package com.cscec.wuye.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;

import static com.cscec.wuye.util.RecordValues.str;

/** Validates account, role and position configuration and resolves active role assignments. */
final class AccessAdministration {
    private static final Set<String> STATUS = Set.of("启用", "停用");
    private final BusinessService store;

    AccessAdministration(BusinessService store) {
        this.store = store;
    }

    OrganizationAccess organizations() {
        return new OrganizationAccess(store.table("organizations"));
    }

    Set<String> roleIds(Map<String, Object> user, String projectId, OrganizationAccess organizations) {
        Set<String> result = new TreeSet<>();
        String home = organizations.accountOrganization(user);
        if (!organizations.isActive(home)) return result;
        for (var position : store.table("positions")) {
            if (!user.get("id").equals(position.get("userId")) || "停用".equals(position.get("status"))) continue;
            String scope = str(position.get("organizationId"));
            if (!organizations.contains(home, scope) || !organizations.isActive(scope)) continue;
            if (projectId != null && !organizations.contains(scope, projectId)) continue;
            String roleId = str(position.get("roleId"));
            if (role(roleId).filter(AccessAdministration::enabled).isPresent()) result.add(roleId);
        }
        return result;
    }

    Optional<Map<String, Object>> role(String id) {
        return store.table("roles").stream().filter(row -> id.equals(row.get("id"))).findFirst();
    }

    boolean legacyAccess(Map<String, Object> account) {
        return !account.containsKey("organizationId") && !Boolean.TRUE.equals(account.get("managedAccess"));
    }

    static boolean enabled(Map<String, Object> row) {
        return !"停用".equals(row.get("status"));
    }

    void validate(String module, Map<String, Object> row, Map<String, Object> previous) {
        switch (module) {
            case "organizations", "projects" -> validateOrganization(module, row, previous);
            case "users" -> validateUser(row, previous);
            case "roles" -> validateRole(row, previous);
            case "positions" -> validatePosition(row);
            default -> { }
        }
    }

    private void validateOrganization(String module, Map<String, Object> row, Map<String, Object> previous) {
        if ("projects".equals(module)) row.put("type", OrganizationAccess.PROJECT);
        String type = str(row.get("type"));
        String id = str(row.get("id"));
        String name = required(row, "name", "机构名称");
        if (!OrganizationAccess.TYPES.contains(type)) throw new IllegalArgumentException("请选择有效的机构类型");
        if (previous != null && !type.equals(previous.get("type"))) throw new IllegalArgumentException("已建立的机构不能变更机构类型");
        var hierarchy = organizations();
        String parentId = hierarchy.parentId(row);
        var parent = hierarchy.get(parentId);
        if (!OrganizationAccess.COMPANY.equals(type)
                && (id.equals(parentId) || !OrganizationAccess.validParent(type, str(parent.get("type"))))) {
            throw new IllegalArgumentException("分公司须选择所属公司，项目须选择所属公司或分公司");
        }
        for (var other : store.table("organizations")) {
            if (!id.equals(other.get("id")) && name.equalsIgnoreCase(str(other.get("name")))) {
                throw new IllegalArgumentException("机构名称已存在");
            }
        }
        row.put("parentId", parentId);
        row.put("parentName", str(parent.get("name")));
        validateStatus(row);
    }

    private void validateUser(Map<String, Object> row, Map<String, Object> previous) {
        String username = required(row, "username", "用户名");
        required(row, "name", "姓名");
        String phone = str(row.get("phone")).trim();
        row.put("phone", phone);
        for (var account : store.table("users")) {
            if (Objects.equals(row.get("id"), account.get("id"))) continue;
            String otherUsername = str(account.get("username"));
            String otherPhone = str(account.get("phone"));
            if (username.equalsIgnoreCase(otherUsername) || username.equalsIgnoreCase(otherPhone)
                    || !phone.isEmpty() && (phone.equals(otherPhone) || phone.equalsIgnoreCase(otherUsername))) {
                throw new IllegalArgumentException("用户名或手机号已被其他账号使用");
            }
        }
        // Application administrators are an existing system privilege, separate from business roles.
        row.put("role", previous != null && BusinessService.isAdmin(previous) ? "ADMIN" : "USER");
        if (BusinessService.isAdmin(row) && (!username.equals(previous.get("username")) || "停用".equals(row.get("status")))) {
            throw new IllegalArgumentException("内置管理员的登录名和启用状态不可修改");
        }
        var hierarchy = organizations();
        String home = hierarchy.accountOrganization(row);
        if ((!home.isEmpty() || !BusinessService.isAdmin(row)) && !hierarchy.isActive(home)
                && (previous == null || !home.equals(hierarchy.accountOrganization(previous)))) {
            throw new IllegalArgumentException("请选择有效且启用的所属组织");
        }
        if (home.isEmpty() && !BusinessService.isAdmin(row)) throw new IllegalArgumentException("请选择所属组织");
        boolean incompatible = store.table("positions").stream()
                .anyMatch(position -> Objects.equals(row.get("id"), position.get("userId"))
                        && !hierarchy.contains(home, str(position.get("organizationId"))));
        if (incompatible) throw new IllegalArgumentException("请先调整该账号在原组织的岗位");
        if (previous != null && !previous.containsKey("organizationId")
                && home.equals(hierarchy.accountOrganization(previous))) {
            row.remove("organizationId");
        } else if (previous == null || row.containsKey("organizationId")) {
            row.put("organizationId", home);
            row.put("projectId", OrganizationAccess.PROJECT.equals(hierarchy.get(home).get("type")) ? home : "");
        }
        validateStatus(row);
    }

    private void validateRole(Map<String, Object> row, Map<String, Object> previous) {
        String code = required(row, "roleCode", "角色编码").toUpperCase(java.util.Locale.ROOT);
        required(row, "name", "角色名称");
        if (!code.matches("[A-Z][A-Z0-9_]{0,39}")) throw new IllegalArgumentException("角色编码由字母、数字、下划线组成，以字母开头");
        if (Set.of("ADMIN", "USER").contains(code)) throw new IllegalArgumentException("不能使用内置角色编码");
        if (previous != null && builtInRole(previous)) throw new IllegalArgumentException("内置角色由系统管理");
        if (store.table("roles").stream().anyMatch(role -> !Objects.equals(row.get("id"), role.get("id")) && code.equalsIgnoreCase(str(role.get("roleCode"))))) {
            throw new IllegalArgumentException("角色编码已存在");
        }
        row.put("roleCode", code);
        String level = str(row.get("organizationType"));
        if (!OrganizationAccess.TYPES.contains(level)) throw new IllegalArgumentException("请选择角色适用的组织级别");
        if (previous != null && !level.equals(previous.get("organizationType"))
                && store.table("positions").stream().anyMatch(position -> row.get("id").equals(position.get("roleId")))) {
            throw new IllegalArgumentException("请先移除已有岗位后再变更角色级别");
        }
        validateStatus(row);
    }

    private void validatePosition(Map<String, Object> row) {
        String userId = required(row, "userId", "账号");
        String roleId = required(row, "roleId", "角色");
        String scope = required(row, "organizationId", "组织机构");
        var hierarchy = organizations();
        var user = store.mutable("users", userId);
        var role = role(roleId).orElseThrow(() -> new NoSuchElementException("角色不存在"));
        if (builtInRole(role) || !enabled(role)) throw new IllegalArgumentException("请选择已启用的业务角色");
        if (!hierarchy.isActive(scope) || !hierarchy.contains(hierarchy.accountOrganization(user), scope)) {
            throw new IllegalArgumentException("任职组织应属于账号所在组织，并处于启用状态");
        }
        if (!role.get("organizationType").equals(hierarchy.get(scope).get("type"))) {
            throw new IllegalArgumentException("角色适用级别与任职组织类型不一致");
        }
        if (store.table("positions").stream().anyMatch(position -> !Objects.equals(row.get("id"), position.get("id"))
                && userId.equals(position.get("userId")) && roleId.equals(position.get("roleId"))
                && scope.equals(position.get("organizationId")))) throw new IllegalArgumentException("该账号已绑定此组织和角色");
        validateStatus(row);
    }

    void markManaged(Map<String, Object> position) {
        store.mutable("users", str(position.get("userId"))).put("managedAccess", true);
    }

    boolean canAssignRole(Map<String, Object> user, String roleId, String projectId) {
        return enabled(user) && !projectId.isEmpty() && roleIds(user, projectId, organizations()).contains(roleId);
    }

    static boolean builtInRole(Map<String, Object> row) {
        return Set.of("ADMIN", "USER").contains(str(row.get("roleCode")));
    }

    private static String required(Map<String, Object> row, String field, String label) {
        String value = str(row.get(field)).trim();
        if (value.isEmpty()) throw new IllegalArgumentException(label + "不能为空");
        row.put(field, value);
        return value;
    }

    private static void validateStatus(Map<String, Object> row) {
        if (!STATUS.contains(str(row.get("status")))) throw new IllegalArgumentException("请选择有效的启用状态");
    }

}

package com.cscec.wuye.service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.cscec.wuye.util.RecordValues.str;

/** Resolves the organizational hierarchy, including data written before parent IDs were introduced. */
final class OrganizationAccess {
    static final String COMPANY = "公司";
    static final String BRANCH = "分公司";
    static final String PROJECT = "项目";
    static final Set<String> TYPES = Set.of(COMPANY, BRANCH, PROJECT);

    private final Map<String, Map<String, Object>> organizations = new LinkedHashMap<>();
    private final Map<String, List<Map<String, Object>>> byName = new HashMap<>();
    private final Map<String, Set<String>> projectsByScope = new HashMap<>();

    OrganizationAccess(List<Map<String, Object>> rows) {
        for (var row : rows) {
            organizations.put(str(row.get("id")), row);
            byName.computeIfAbsent(str(row.get("name")), name -> new ArrayList<>()).add(row);
        }
    }

    Map<String, Object> get(String id) {
        return organizations.getOrDefault(id, Map.of());
    }

    String parentId(Map<String, Object> row) {
        String type = str(row.get("type"));
        if (COMPANY.equals(type)) return "";
        if (row.containsKey("parentId")) return str(row.get("parentId"));
        String name = str(row.get("parentName"));
        if (name.isEmpty()) name = str(row.get("branch"));
        List<String> candidates = byName.getOrDefault(name, List.of()).stream()
                .filter(parent -> validParent(type, str(parent.get("type"))))
                .map(parent -> str(parent.get("id"))).toList();
        return candidates.size() == 1 ? candidates.get(0) : "";
    }

    static boolean validParent(String type, String parentType) {
        return COMPANY.equals(parentType) && (BRANCH.equals(type) || PROJECT.equals(type))
                || BRANCH.equals(parentType) && PROJECT.equals(type);
    }

    String accountOrganization(Map<String, Object> account) {
        return str(account.getOrDefault("organizationId", account.get("projectId")));
    }

    boolean contains(String scope, String id) {
        return !scope.isEmpty() && ancestors(id).contains(scope);
    }

    boolean isActive(String id) {
        return organizations.containsKey(id)
                && ancestors(id).stream().noneMatch(key -> "停用".equals(get(key).get("status")));
    }

    Set<String> projectIds(String scope) {
        return new LinkedHashSet<>(projectsByScope.computeIfAbsent(scope, this::resolveProjects));
    }

    private Set<String> resolveProjects(String scope) {
        Set<String> projects = new LinkedHashSet<>();
        for (var row : organizations.values()) {
            String id = str(row.get("id"));
            if (PROJECT.equals(row.get("type")) && contains(scope, id) && isActive(id)) projects.add(id);
        }
        return projects;
    }

    Map<String, Object> describe(Map<String, Object> row) {
        Map<String, Object> result = new LinkedHashMap<>(row);
        String id = str(row.get("id"));
        String parent = parentId(row);
        result.put("parentId", parent);
        result.put("parentName", str(get(parent).getOrDefault("name", row.get("parentName"))));
        result.put("branch", ancestorName(id, BRANCH, str(row.get("branch"))));
        result.put("companyName", ancestorName(id, COMPANY, ""));
        return result;
    }

    private String ancestorName(String id, String type, String fallback) {
        return ancestors(id).stream().map(this::get)
                .filter(row -> type.equals(row.get("type"))).map(row -> str(row.get("name")))
                .findFirst().orElse(fallback);
    }

    private Set<String> ancestors(String id) {
        Set<String> result = new LinkedHashSet<>();
        for (String cursor = id; organizations.containsKey(cursor) && result.add(cursor); cursor = parentId(get(cursor))) {
            // Each iteration adds the current organization before walking to its parent.
        }
        return result;
    }
}

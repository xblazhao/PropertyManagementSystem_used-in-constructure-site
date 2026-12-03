package com.cscec.wuye.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OrganizationAccessTest {
    @Test
    void resolvesCompanyAndBranchProjectsIncludingLegacyParentNames() {
        var branch = Map.<String, Object>of("id", "east", "type", "分公司", "name", "华东", "parentName", "总部");
        var project = Map.<String, Object>of("id", "P1", "type", "项目", "parentId", "east");
        var hierarchy = new OrganizationAccess(List.of(
                Map.of("id", "hq", "type", "公司", "name", "总部"), branch, project,
                Map.of("id", "P2", "type", "项目", "parentId", "hq"),
                Map.of("id", "P3", "type", "项目", "parentId", "east", "status", "停用"),
                Map.of("id", "P4", "type", "项目", "parentName", "其他公司")));

        assertEquals(Set.of("P1", "P2"), hierarchy.projectIds("hq"));
        assertEquals(Set.of("P1"), hierarchy.projectIds("east"));
        assertEquals(Set.of("P1"), hierarchy.projectIds("P1"));
        assertEquals("总部", hierarchy.describe(project).get("companyName"));
        assertEquals("华东", hierarchy.describe(project).get("branch"));
        assertTrue(hierarchy.contains("hq", "P1"));
        assertFalse(hierarchy.contains("east", "P2"));
        assertFalse(hierarchy.isActive("P3"));
    }
}

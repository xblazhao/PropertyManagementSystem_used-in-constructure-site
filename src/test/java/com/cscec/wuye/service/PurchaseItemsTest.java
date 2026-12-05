package com.cscec.wuye.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PurchaseItemsTest {
    private static Map<String, Object> line(String name, String unit, double quantity, double price) {
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("materialName", name);
        line.put("unit", unit);
        line.put("quantity", quantity);
        line.put("price", price);
        return line;
    }

    @Test
    void sumsMultiLinePurchaseIntoHeaderFields() {
        Map<String, Object> row = new LinkedHashMap<>();
        List<Map<String, Object>> items = List.of(line("猪肉", "斤", 50, 12), line("白菜", "斤", 100, 2.5));
        BusinessRules.calculatePurchaseItems(row, items);

        assertEquals(850.0, row.get("amount"));
        assertEquals(150.0, row.get("quantity"));
        assertEquals("斤", row.get("unit"));
        assertEquals("猪肉、白菜", row.get("materialName"));
        assertEquals("未收货", row.get("receiptStatus"));
    }

    @Test
    void marksMixedUnitsAsBatch() {
        Map<String, Object> row = new LinkedHashMap<>();
        BusinessRules.calculatePurchaseItems(row, List.of(line("猪肉", "斤", 2, 10), line("饮用水", "箱", 3, 20)));
        assertEquals("批", row.get("unit"));
    }

    @Test
    void rejectsLinesWithoutNameOrQuantity() {
        Map<String, Object> row = new LinkedHashMap<>();
        assertThrows(IllegalArgumentException.class, () -> BusinessRules.calculatePurchaseItems(row, List.of(line("", "斤", 1, 1))));
        assertThrows(IllegalArgumentException.class, () -> BusinessRules.calculatePurchaseItems(row, List.of(line("猪肉", "斤", 0, 1))));
    }

    @Test
    void receivingUpdatesLinesAndHeaderTotal() {
        Map<String, Object> row = new LinkedHashMap<>();
        BusinessRules.calculatePurchaseItems(row, List.of(line("猪肉", "斤", 50, 12), line("白菜", "斤", 100, 2.5)));

        List<Map<String, Object>> received = new ArrayList<>();
        received.add(Map.of("actualQuantity", 48, "actualPrice", 12));
        received.add(Map.of("actualQuantity", 100, "actualPrice", 2.4));
        double total = BusinessRules.receiveItems(row, received);

        assertEquals(816.0, total);
        assertEquals(816.0, row.get("actualAmount"));
        assertEquals(148.0, row.get("actualQuantity"));
    }

    @Test
    void purchaseIdsPrefersListAndFallsBackToSingleId() {
        assertEquals(List.of("A", "B"), BusinessRules.purchaseIds(Map.of("purchaseIds", List.of("A", "B", "A"))));
        assertEquals(List.of("C"), BusinessRules.purchaseIds(Map.of("purchaseId", "C")));
        assertTrue(BusinessRules.purchaseIds(Map.of()).isEmpty());
    }

    @Test
    void genericFiltersMatchByOperator() {
        Map<String, Object> row = Map.of("name", "绍兴民生医药项目", "amount", "850", "purchaseDate", "2026-12-01", "category", "工人食堂");
        assertTrue(BusinessService.fieldMatches(row, "eq_category", "工人食堂"));
        assertTrue(BusinessService.fieldMatches(row, "like_name", "民生"));
        assertTrue(BusinessService.fieldMatches(row, "from_purchaseDate", "2026-11-01"));
        assertTrue(BusinessService.fieldMatches(row, "to_purchaseDate", "2026-12-31"));
        assertTrue(BusinessService.fieldMatches(row, "in_category", "超市,工人食堂"));
        assertTrue(!BusinessService.fieldMatches(row, "eq_category", "超市"));
    }

    @Test
    void sortOrderComparesNumbersNumerically() {
        List<Map<String, Object>> rows = new ArrayList<>(List.of(
                Map.of("amount", 90, "createdAt", "2026-01-01"),
                Map.of("amount", 800, "createdAt", "2026-01-02")));
        rows.sort(BusinessService.sortOrder("amount:desc"));
        assertEquals(800, rows.get(0).get("amount"));
        rows.sort(BusinessService.sortOrder("amount:asc"));
        assertEquals(90, rows.get(0).get("amount"));

    }
}

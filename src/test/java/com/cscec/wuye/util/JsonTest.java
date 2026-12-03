package com.cscec.wuye.util;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class JsonTest {
    @Test
    void preservesUnicodeNumbersAndNestedValues() {
        Map<String, Object> source = Map.of("项目", "绍兴民生医药项目", "金额", 125.50,
                "明细", List.of(Map.of("数量", 2, "已审批", true)));
        Map<String, Object> parsed = Json.parseObject(Json.stringify(source));
        assertEquals("绍兴民生医药项目", parsed.get("项目"));
        assertEquals(125.50, ((Number) parsed.get("金额")).doubleValue());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> details = (List<Map<String, Object>>) parsed.get("明细");
        assertEquals(2, ((Number) details.get(0).get("数量")).intValue());
        assertEquals(true, details.get(0).get("已审批"));
    }
}

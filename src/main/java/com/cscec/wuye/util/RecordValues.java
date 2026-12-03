package com.cscec.wuye.util;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

/** Shared conversions for the module records stored as JSON. */
public final class RecordValues {
    private static final DateTimeFormatter TIMESTAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final List<String> MONTH_FIELDS = List.of("month", "date", "period", "paymentDate", "createdAt");

    private RecordValues() {
    }

    public static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    public static double number(Object value) {
        if (value instanceof Number number) {
            return number.doubleValue();
        }
        String text = str(value);
        if (text.isEmpty()) {
            return 0;
        }
        try {
            return Double.parseDouble(text);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    public static String now() {
        return formatTimestamp(LocalDateTime.now());
    }

    public static String formatTimestamp(LocalDateTime timestamp) {
        return TIMESTAMP.format(timestamp);
    }

    public static String month(Map<String, Object> row) {
        for (String key : MONTH_FIELDS) {
            String value = str(row.get(key));
            if (value.length() >= 7) {
                return value.substring(0, 7);
            }
        }
        return "";
    }
}

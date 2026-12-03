package com.cscec.wuye.service;

import java.util.Map;

/** Filters shared by business record lists and exports. */
public record RecordFilter(String projectId, String status, String month, String keyword, Map<String, String> fields) {
    public static final RecordFilter NONE = new RecordFilter("", "", "", "", Map.of());
}

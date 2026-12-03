package com.cscec.wuye.service;

/** Filters shared by business record lists and exports. */
public record RecordFilter(String projectId, String status, String month, String keyword) {
    public static final RecordFilter NONE = new RecordFilter("", "", "", "");
}

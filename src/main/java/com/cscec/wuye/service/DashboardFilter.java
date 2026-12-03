package com.cscec.wuye.service;

/** Scope and period used to calculate dashboard metrics. */
public record DashboardFilter(String year, String projectId, String branch, String mode, String scope) {
}

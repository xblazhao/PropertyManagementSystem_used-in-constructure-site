package com.cscec.wuye;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** Cross-module calculations and rules from the property management guide and training. */
final class BusinessRules {
    private BusinessRules() {}

    static void calculate(Store store, String module, Map<String, Object> row) {
        if ("purchases".equals(module)) {
            double quantity = Store.number(row.get("quantity"));
            double price = Store.number(row.get("price"));
            if (quantity <= 0 || price < 0) throw new IllegalArgumentException("采购数量必须大于 0，价格不能为负数");
            row.put("amount", Store.round(quantity * price));
            row.putIfAbsent("receiptStatus", "未收货");
            row.putIfAbsent("actualQuantity", quantity);
            row.putIfAbsent("actualPrice", price);
            row.putIfAbsent("actualAmount", 0);
            row.putIfAbsent("paidAmount", 0);
        }
        if ("subcontractFees".equals(module)) {
            double payable = Store.number(row.get("payableAmount"));
            double received = Store.number(row.get("receivedAmount"));
            if (payable < 0 || received < 0 || received > payable) throw new IllegalArgumentException("实收金额应在 0 与应收金额之间");
            row.put("arrears", Store.round(payable - received));
        }
        if (Set.of("revenueNew", "revenueOld").contains(module)) {
            double income = Store.number(row.get("income"));
            long diners = longNumber(row.get("diners"));
            row.put("averageSpend", diners == 0 ? 0 : Store.round(income / diners));
            row.put("mode", "revenueNew".equals(module) ? "新模式" : "老模式");
        }
        if ("cashierRecords".equals(module)) {
            double income = Store.number(row.get("income"));
            long transactions = longNumber(row.get("transactions"));
            row.put("averageSpend", transactions == 0 ? 0 : Store.round(income / transactions));
        }
        if ("stocktakes".equals(module)) {
            double variance = Store.number(row.get("actualQuantity")) - Store.number(row.get("bookQuantity"));
            row.put("variance", Store.round(variance));
            row.put("varianceAmount", Store.round(variance * Store.number(row.get("price"))));
        }
        if (Set.of("propertyContracts", "ciContracts", "securityContracts").contains(module)) {
            row.put("estimatedProfit", Store.round(Store.number(row.get("contractAmount")) * Store.number(row.get("profitRatio")) / 100));
        }
        if ("qualityChecks".equals(module)) {
            row.put("totalScore", Store.round(Store.number(row.get("inspectionScore")) * 0.7
                    + Store.number(row.get("surveyScore")) * 0.3));
        }
        if ("tenders".equals(module)) {
            row.put("estimatedSaving", Store.round(Store.number(row.get("budget")) - Store.number(row.get("bidAmount"))));
        }
        if ("profitDistributions".equals(module)) {
            row.put("distributionAmount", Store.round(Store.number(row.get("profit")) * Store.number(row.get("companyRatio")) / 100));
        }
        if ("subcontractFees".equals(module)) {
            row.put("status", Store.number(row.get("receivedAmount")) == 0 ? "未缴纳"
                    : Store.number(row.get("arrears")) == 0 ? "已缴清" : "部分缴纳");
        }
        if ("users".equals(module)) validateUser(store, row);
        if ("projectLocations".equals(module)) {
            Map<String, Object> project = store.mutable("organizations", Store.str(row.get("projectId")));
            project.put("longitude", Store.number(row.get("longitude")));
            project.put("latitude", Store.number(row.get("latitude")));
            project.put("radius", Store.number(row.get("radius")));
        }
        if (Store.PAYMENT_MODULES.contains(module)) validatePayment(store, module, row);
        if ("attendance".equals(module)) validateAttendance(store, row);
    }

    private static void validatePayment(Store store, String module, Map<String, Object> row) {
        double amount = Store.number(row.get("amount"));
        if (amount <= 0) throw new IllegalArgumentException("付款金额必须大于 0");
        String accountId = Store.str(row.get("accountId"));
        if (!accountId.isEmpty()) requireSameProject(row, store.find("accounts", accountId), "共管账户");
        if ("materialPayments".equals(module)) {
            String purchaseId = Store.str(row.get("purchaseId"));
            if (purchaseId.isEmpty()) throw new IllegalArgumentException("物资付款必须关联采购订单和收货单");
            Map<String, Object> purchase = store.find("purchases", purchaseId);
            requireSameProject(row, purchase, "采购订单");
            if (!"已收货".equals(Store.str(purchase.get("receiptStatus")))) {
                throw new IllegalArgumentException("关联采购订单尚未收货，禁止提交付款");
            }
            double available = Store.number(purchase.get("actualAmount")) - Store.number(purchase.get("paidAmount"));
            if (amount > available + 0.001) {
                throw new IllegalArgumentException("付款金额超过订单未付余额，当前最多可付 " + Store.round(available) + " 元");
            }
            row.put("orderNo", purchase.get("orderNo"));
            row.put("receiptNo", purchase.get("receiptNo"));
            row.put("supplierId", purchase.get("supplierId"));
            String month = Store.str(row.getOrDefault("month", YearMonth.now().toString()));
            String category = Store.str(purchase.get("category"));
            double revenue = 0;
            for (String revenueModule : List.of("revenueNew", "revenueOld")) {
                for (Map<String, Object> item : store.table(revenueModule)) {
                    if (month.equals(month(item)) && category.equals(Store.str(item.get("businessType")))
                            && Store.str(row.get("projectId")).equals(Store.str(item.get("projectId")))) {
                        revenue += Store.number(item.get("income"));
                    }
                }
            }
            double cap = revenue * (category.contains("超市") ? 0.80 : 0.75);
            double used = 0;
            for (Map<String, Object> item : store.table("materialPayments")) {
                if (!Store.str(item.get("id")).equals(Store.str(row.get("id"))) && month.equals(month(item))
                        && !"已驳回".equals(Store.str(item.get("status")))
                        && Store.str(row.get("projectId")).equals(Store.str(item.get("projectId")))) {
                    used += Store.number(item.get("amount"));
                }
            }
            if (revenue <= 0 || used + amount > cap + 0.001) {
                throw new IllegalArgumentException("超过当月支付上限。本月该类营收 " + Store.round(revenue) + " 元，支付上限 "
                        + Store.round(cap) + " 元，已申请 " + Store.round(used) + " 元");
            }
            row.put("paymentCap", Store.round(cap));
        }
        if ("salaryPayments".equals(module)) {
            if (Store.str(row.get("employeeId")).isEmpty()) throw new IllegalArgumentException("工资付款必须关联工勤人员");
            requireSameProject(row, store.find("employees", Store.str(row.get("employeeId"))), "工勤人员");
        }
    }

    static void onPaymentApproved(Store store, String module, Map<String, Object> row) {
        String accountId = Store.str(row.get("accountId"));
        if (!accountId.isEmpty()) {
            Map<String, Object> account = store.mutable("accounts", accountId);
            double balance = Store.number(account.get("balance")) - Store.number(row.get("amount"));
            if (balance < 0) throw new IllegalStateException("共管账户余额不足，不能完成支付");
            account.put("balance", Store.round(balance));
            account.put("lastTransactionAt", Store.now());
        }
        if ("materialPayments".equals(module)) {
            Map<String, Object> purchase = store.mutable("purchases", Store.str(row.get("purchaseId")));
            double available = Store.number(purchase.get("actualAmount")) - Store.number(purchase.get("paidAmount"));
            if (Store.number(row.get("amount")) > available + 0.001) {
                throw new IllegalStateException("订单未付余额已变化，当前付款不能完成");
            }
            purchase.put("paidAmount", Store.round(Store.number(purchase.get("paidAmount")) + Store.number(row.get("amount"))));
        }
        row.put("paidAt", Store.now());
    }

    private static void requireSameProject(Map<String, Object> row, Map<String, Object> related, String label) {
        if (!Store.str(row.get("projectId")).equals(Store.str(related.get("projectId")))) {
            throw new IllegalArgumentException(label + "与当前业务所属项目不一致");
        }
    }

    private static void validateUser(Store store, Map<String, Object> row) {
        String username = Store.str(row.get("username")).trim();
        if (username.isEmpty()) throw new IllegalArgumentException("登录账号不能为空");
        boolean duplicate = store.table("users").stream().anyMatch(user -> username.equalsIgnoreCase(Store.str(user.get("username")))
                && !Store.str(row.get("id")).equals(Store.str(user.get("id"))));
        if (duplicate) throw new IllegalArgumentException("登录账号已存在");
        if (!Set.of("ADMIN", "USER").contains(Store.str(row.get("role")))) throw new IllegalArgumentException("账户角色无效");
        if ("USER".equals(Store.str(row.get("role"))) && Store.str(row.get("projectId")).isEmpty()) {
            throw new IllegalArgumentException("普通用户必须分配所属项目");
        }
    }

    private static void validateAttendance(Store store, Map<String, Object> row) {
        String projectId = Store.str(row.get("projectId"));
        Map<String, Object> project = store.find("organizations", projectId);
        requireSameProject(row, store.find("employees", Store.str(row.get("employeeId"))), "考勤人员");
        double longitude = Store.number(row.get("longitude"));
        double latitude = Store.number(row.get("latitude"));
        if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90 || longitude == 0 || latitude == 0) {
            throw new IllegalArgumentException("请填写有效的打卡经纬度");
        }
        double distance = distance(latitude, longitude, Store.number(project.get("latitude")), Store.number(project.get("longitude")));
        double radius = Store.number(project.getOrDefault("radius", 500));
        row.put("distance", Store.round(distance));
        if (distance > radius) throw new IllegalArgumentException("打卡位置超出项目考勤范围（约 " + Math.round(distance) + " 米）");
        row.putIfAbsent("status", "正常");
    }

    static void validateSubmit(String module, Map<String, Object> row) {
        if ("qualityChecks".equals(module) && Store.str(row.get("fileName")).isEmpty()) {
            throw new IllegalStateException("请上传检查得分扫描件后再提交");
        }
        if (Set.of("propertyAssessments", "securityAssessments", "unitAssessments").contains(module)) {
            String period = Store.str(row.get("period"));
            String scoreDate = Store.str(row.get("scoreDate"));
            if (!period.isEmpty() && !scoreDate.startsWith(period)) {
                throw new IllegalStateException("评分时间必须与月度考核周期一致，禁止跨期突击补录");
            }
        }
        if ("ciAssessments".equals(module)) {
            String period = Store.str(row.get("period"));
            String scoreDate = Store.str(row.get("scoreDate"));
            if (!period.isEmpty() && !scoreDate.isEmpty() && !quarter(scoreDate).equals(period)) {
                throw new IllegalStateException("CI 单位评分时间必须与季度考核周期一致");
            }
        }
    }

    private static String quarter(String date) {
        try {
            LocalDate value = LocalDate.parse(date.substring(0, 10));
            return value.getYear() + "-Q" + ((value.getMonthValue() - 1) / 3 + 1);
        } catch (Exception e) {
            return "";
        }
    }

    static Map<String, Object> dashboard(Store store, Map<String, Object> user, String year, String projectId, String branch, String mode) throws java.io.IOException {
        Set<String> allowedProjects = store.table("organizations").stream()
                .filter(row -> "项目".equals(Store.str(row.get("type"))))
                .filter(row -> branch.isEmpty() || branch.equals(Store.str(row.get("branch"))))
                .map(row -> Store.str(row.get("id"))).collect(Collectors.toSet());
        List<Map<String, Object>> revenues = new ArrayList<>();
        revenues.addAll(store.table("revenueNew"));
        revenues.addAll(store.table("revenueOld"));
        revenues = revenues.stream().filter(row -> matches(row, year, projectId, mode)
                && (projectId.isEmpty() || projectId.equals(Store.str(row.get("projectId"))))
                && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId"))))).toList();
        double income = revenues.stream().mapToDouble(row -> Store.number(row.get("income"))).sum();
        double cost = 0;
        Map<String, Double> monthlyCost = new HashMap<>();
        for (String module : Store.PAYMENT_MODULES) {
            for (Map<String, Object> row : store.table(module)) {
                if (matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId"))))
                        && "已审批".equals(Store.str(row.get("status")))) {
                    double value = Store.number(row.get("amount"));
                    cost += value;
                    monthlyCost.merge(month(row), value, Double::sum);
                }
            }
        }
        double receivable = store.table("subcontractFees").stream().filter(row -> matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId")))))
                .mapToDouble(row -> Store.number(row.get("arrears"))).sum();
        Map<String, Double> feeCollections = new LinkedHashMap<>();
        store.table("subcontractFees").stream().filter(row -> matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId")))))
                .forEach(row -> feeCollections.merge(Store.str(row.getOrDefault("feeType", "其他费用")),
                        Store.number(row.get("receivedAmount")), Double::sum));
        List<Map<String, Object>> subcontractCollections = feeCollections.entrySet().stream()
                .map(entry -> Map.<String, Object>of("name", entry.getKey(), "value", Store.round(entry.getValue())))
                .sorted((a, b) -> Double.compare(Store.number(b.get("value")), Store.number(a.get("value")))).toList();
        double subcontractCollected = feeCollections.values().stream().mapToDouble(Double::doubleValue).sum();
        double ciSaving = store.table("ciSavings").stream().filter(row -> matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId")))))
                .mapToDouble(row -> Store.number(row.get("actualSaving"))).sum();
        double securitySaving = store.table("securityCosts").stream().filter(row -> matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId")))))
                .mapToDouble(row -> Store.number(row.get("layoutSaving")) + Store.number(row.get("managerSaving"))
                        + Store.number(row.get("otherSaving"))).sum();
        double managementSaving = store.table("plans").stream().filter(row -> matches(row, year, projectId, mode)
                        && (branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId")))))
                .mapToDouble(row -> Store.number(row.get("valueCreation"))).sum();
        double balance = store.table("accounts").stream()
                .filter(row -> projectId.isEmpty() || projectId.equals(Store.str(row.get("projectId"))))
                .filter(row -> branch.isEmpty() || allowedProjects.contains(Store.str(row.get("projectId"))))
                .mapToDouble(row -> Store.number(row.get("balance"))).sum();
        Map<String, Double> monthlyIncome = new HashMap<>();
        revenues.forEach(row -> monthlyIncome.merge(month(row), Store.number(row.get("income")), Double::sum));
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int i = 1; i <= 12; i++) {
            String key = String.format("%s-%02d", year, i);
            double monthIncome = monthlyIncome.getOrDefault(key, 0.0);
            double monthCost = monthlyCost.getOrDefault(key, 0.0);
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("month", i + "月");
            point.put("income", Store.round(monthIncome));
            point.put("cost", Store.round(monthCost));
            point.put("profit", Store.round(monthIncome - monthCost));
            trend.add(point);
        }
        Map<String, Double> categories = new HashMap<>();
        revenues.forEach(row -> categories.merge(Store.str(row.getOrDefault("businessType", "食堂")),
                Store.number(row.get("income")), Double::sum));
        List<Map<String, Object>> business = new ArrayList<>();
        categories.forEach((name, value) -> business.add(Map.of("name", name, "value", Store.round(value))));
        List<Map<String, Object>> projects = new ArrayList<>();
        for (Map<String, Object> project : store.table("organizations")) {
            if (!"项目".equals(Store.str(project.get("type")))) continue;
            String id = Store.str(project.get("id"));
            if (!projectId.isEmpty() && !projectId.equals(id)) continue;
            if (!branch.isEmpty() && !allowedProjects.contains(id)) continue;
            double projectIncome = revenues.stream().filter(row -> id.equals(Store.str(row.get("projectId"))))
                    .mapToDouble(row -> Store.number(row.get("income"))).sum();
            double projectCost = 0;
            for (String module : Store.PAYMENT_MODULES) {
                projectCost += store.table(module).stream().filter(row -> id.equals(Store.str(row.get("projectId")))
                                && "已审批".equals(Store.str(row.get("status"))) && month(row).startsWith(year))
                        .mapToDouble(row -> Store.number(row.get("amount"))).sum();
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("projectId", id);
            item.put("name", project.get("name"));
            item.put("branch", project.get("branch"));
            item.put("income", Store.round(projectIncome));
            item.put("cost", Store.round(projectCost));
            item.put("profit", Store.round(projectIncome - projectCost));
            projects.add(item);
        }
        projects.sort((a, b) -> Double.compare(Store.number(b.get("profit")), Store.number(a.get("profit"))));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("income", Store.round(income));
        result.put("cost", Store.round(cost));
        result.put("profit", Store.round(income - cost));
        result.put("profitRate", income == 0 ? 0 : Store.round((income - cost) / income * 100));
        result.put("receivable", Store.round(receivable));
        result.put("accountBalance", Store.round(balance));
        result.put("projectCount", projects.size());
        result.put("propertySaving", Store.round(income - cost));
        result.put("managementSaving", Store.round(managementSaving));
        result.put("subcontractCollected", Store.round(subcontractCollected));
        result.put("subcontractCollections", subcontractCollections);
        result.put("ciSaving", Store.round(ciSaving));
        result.put("securitySaving", Store.round(securitySaving));
        result.put("trend", trend);
        result.put("business", business);
        result.put("projects", projects);
        result.put("pending", store.todos(user, "todo").size());
        return result;
    }

    private static boolean matches(Map<String, Object> row, String year, String projectId, String mode) {
        boolean modeMatches = mode.isEmpty() || Store.str(row.get("mode")).isEmpty() || mode.equals(Store.str(row.get("mode")));
        return month(row).startsWith(year) && (projectId.isEmpty() || projectId.equals(Store.str(row.get("projectId")))) && modeMatches;
    }

    static String month(Map<String, Object> row) {
        for (String key : List.of("month", "date", "period", "paymentDate", "createdAt")) {
            String value = Store.str(row.get(key));
            if (value.length() >= 7) return value.substring(0, 7);
        }
        return "";
    }

    private static long longNumber(Object value) {
        return Math.round(Store.number(value));
    }

    static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static double distance(double lat1, double lon1, double lat2, double lon2) {
        double rad = Math.PI / 180;
        double a = Math.sin((lat2 - lat1) * rad / 2) * Math.sin((lat2 - lat1) * rad / 2)
                + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2)
                * Math.sin((lon2 - lon1) * rad / 2);
        return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}

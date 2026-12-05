package com.cscec.wuye.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static com.cscec.wuye.util.RecordValues.now;
import static com.cscec.wuye.util.RecordValues.number;
import static com.cscec.wuye.util.RecordValues.str;

/** Cross-module calculations and rules from the property management guide and training. */
final class BusinessRules {
    private BusinessRules() {}

    static void calculate(BusinessService store, String module, Map<String, Object> row) {
        if ("purchases".equals(module) && row.get("items") instanceof List<?> items && !items.isEmpty()) {
            calculatePurchaseItems(row, items);
        } else if ("purchases".equals(module)) {
            double quantity = number(row.get("quantity"));
            double price = number(row.get("price"));
            if (!Double.isFinite(quantity * price) || quantity <= 0 || price < 0) {
                throw new IllegalArgumentException("采购数量必须大于 0，价格不能为负数");
            }
            row.put("amount", round(quantity * price));
            row.putIfAbsent("receiptStatus", "未收货");
            row.putIfAbsent("actualQuantity", quantity);
            row.putIfAbsent("actualPrice", price);
            row.putIfAbsent("actualAmount", 0);
            row.putIfAbsent("paidAmount", 0);
        }
        if ("subcontractFees".equals(module)) {
            double payable = number(row.get("payableAmount"));
            double received = number(row.get("receivedAmount"));
            if (payable < 0 || received < 0 || received > payable) throw new IllegalArgumentException("实收金额应在 0 与应收金额之间");
            row.put("arrears", round(payable - received));
        }
        if (Set.of("revenueNew", "revenueOld").contains(module)) {
            double income = number(row.get("income"));
            long diners = longNumber(row.get("diners"));
            row.put("averageSpend", diners == 0 ? 0 : round(income / diners));
            row.put("mode", "revenueNew".equals(module) ? "新模式" : "老模式");
        }
        if ("cashierRecords".equals(module)) {
            double income = number(row.get("income"));
            long transactions = longNumber(row.get("transactions"));
            row.put("averageSpend", transactions == 0 ? 0 : round(income / transactions));
        }
        if ("stocktakes".equals(module)) {
            double variance = number(row.get("actualQuantity")) - number(row.get("bookQuantity"));
            row.put("variance", round(variance));
            row.put("varianceAmount", round(variance * number(row.get("price"))));
        }
        if (Set.of("propertyContracts", "ciContracts", "securityContracts").contains(module)) {
            row.put("estimatedProfit", round(number(row.get("contractAmount")) * number(row.get("profitRatio")) / 100));
        }
        if ("qualityChecks".equals(module)) {
            row.put("totalScore", round(number(row.get("inspectionScore")) * 0.7
                    + number(row.get("surveyScore")) * 0.3));
        }
        if ("tenders".equals(module)) {
            row.put("estimatedSaving", round(number(row.get("budget")) - number(row.get("bidAmount"))));
        }
        if ("profitDistributions".equals(module)) {
            row.put("distributionAmount", round(number(row.get("profit")) * number(row.get("companyRatio")) / 100));
        }
        if ("subcontractFees".equals(module)) {
            row.put("status", number(row.get("receivedAmount")) == 0 ? "未缴纳"
                    : number(row.get("arrears")) == 0 ? "已缴清" : "部分缴纳");
        }
        if (BusinessService.PAYMENT_MODULES.contains(module)) validatePayment(store, module, row);
        if ("attendance".equals(module)) validateAttendance(store, row);
    }

    private static final List<String> PURCHASE_ITEM_FIELDS = List.of("category", "materialName", "spec", "unit",
            "quantity", "price", "actualQuantity", "actualPrice");

    /** Multi-line purchase list (物资清单): normalises lines and keeps the legacy single-line fields in sync. */
    static void calculatePurchaseItems(Map<String, Object> row, List<?> items) {
        if (items.size() > 500) throw new IllegalArgumentException("物资清单最多 500 行");
        List<Map<String, Object>> lines = new ArrayList<>();
        List<String> names = new ArrayList<>();
        Set<String> units = new java.util.LinkedHashSet<>();
        double quantityTotal = 0, amountTotal = 0;
        for (Object raw : items) {
            if (!(raw instanceof Map<?, ?> source)) throw new IllegalArgumentException("物资清单格式不正确");
            Map<String, Object> line = new LinkedHashMap<>();
            for (String key : PURCHASE_ITEM_FIELDS) if (source.get(key) != null) line.put(key, source.get(key));
            String name = str(line.get("materialName")).trim();
            double quantity = number(line.get("quantity"));
            double price = number(line.get("price"));
            if (name.isEmpty()) throw new IllegalArgumentException("物资清单第 " + (lines.size() + 1) + " 行请填写物资名称");
            if (!Double.isFinite(quantity * price) || quantity <= 0 || price < 0) {
                throw new IllegalArgumentException("物资清单第 " + (lines.size() + 1) + " 行采购数量必须大于 0，价格不能为负数");
            }
            double actualQuantity = line.containsKey("actualQuantity") && !str(line.get("actualQuantity")).isBlank()
                    ? number(line.get("actualQuantity")) : quantity;
            double actualPrice = line.containsKey("actualPrice") && !str(line.get("actualPrice")).isBlank()
                    ? number(line.get("actualPrice")) : price;
            if (!Double.isFinite(actualQuantity * actualPrice) || actualQuantity < 0 || actualPrice < 0) {
                throw new IllegalArgumentException("物资清单第 " + (lines.size() + 1) + " 行收货数量和价格不能为负数");
            }
            line.put("materialName", name);
            line.put("quantity", quantity);
            line.put("price", price);
            line.put("amount", round(quantity * price));
            line.put("actualQuantity", actualQuantity);
            line.put("actualPrice", actualPrice);
            line.put("actualAmount", round(actualQuantity * actualPrice));
            lines.add(line);
            names.add(name);
            if (!str(line.get("unit")).isBlank()) units.add(str(line.get("unit")));
            quantityTotal += quantity;
            amountTotal += quantity * price;
        }
        String joined = String.join("、", names);
        row.put("items", lines);
        row.put("materialName", joined.length() > 120 ? joined.substring(0, 120) + "…" : joined);
        row.put("quantity", round(quantityTotal));
        row.put("unit", units.size() == 1 ? units.iterator().next() : "批");
        row.put("price", quantityTotal == 0 ? 0 : round(amountTotal / quantityTotal));
        row.put("amount", round(amountTotal));
        row.putIfAbsent("receiptStatus", "未收货");
        row.putIfAbsent("actualQuantity", round(quantityTotal));
        row.putIfAbsent("actualPrice", row.get("price"));
        row.putIfAbsent("actualAmount", 0);
        row.putIfAbsent("paidAmount", 0);
    }

    /** Applies receipt quantities/prices to a multi-line purchase and returns the received total. */
    @SuppressWarnings("unchecked")
    static double receiveItems(Map<String, Object> row, Object received) {
        List<Map<String, Object>> lines = (List<Map<String, Object>>) row.get("items");
        List<?> updates = received instanceof List<?> list ? list : List.of();
        double quantityTotal = 0, total = 0;
        for (int i = 0; i < lines.size(); i++) {
            Map<String, Object> line = lines.get(i);
            if (i < updates.size() && updates.get(i) instanceof Map<?, ?> update) {
                if (update.get("actualQuantity") != null) line.put("actualQuantity", number(update.get("actualQuantity")));
                if (update.get("actualPrice") != null) line.put("actualPrice", number(update.get("actualPrice")));
            }
            double quantity = number(line.get("actualQuantity"));
            double price = number(line.get("actualPrice"));
            if (!Double.isFinite(quantity * price) || quantity < 0 || price < 0) {
                throw new IllegalArgumentException("物资清单第 " + (i + 1) + " 行收货数量和价格必须有效");
            }
            line.put("actualAmount", round(quantity * price));
            quantityTotal += quantity;
            total += quantity * price;
        }
        if (total <= 0) throw new IllegalArgumentException("收货总价必须大于 0");
        row.put("actualQuantity", round(quantityTotal));
        row.put("actualPrice", quantityTotal == 0 ? 0 : round(total / quantityTotal));
        row.put("actualAmount", round(total));
        return round(total);
    }

    /** Purchase orders a material payment settles: purchaseIds (结算多张收货单) or the legacy single purchaseId. */
    static List<String> purchaseIds(Map<String, Object> row) {
        List<String> ids = new ArrayList<>();
        if (row.get("purchaseIds") instanceof List<?> list) {
            for (Object id : list) if (!str(id).isBlank() && !ids.contains(str(id))) ids.add(str(id));
        }
        if (ids.isEmpty() && !str(row.get("purchaseId")).isBlank()) ids.add(str(row.get("purchaseId")));
        return ids;
    }

    static void applyProjectLocation(BusinessService store, String module, Map<String, Object> row) {
        if (!"projectLocations".equals(module)) return;
        Map<String, Object> project = store.mutable("organizations", str(row.get("projectId")));
        project.put("longitude", number(row.get("longitude")));
        project.put("latitude", number(row.get("latitude")));
        project.put("radius", number(row.get("radius")));
        project.put("updatedAt", now());
    }

    private static void validatePayment(BusinessService store, String module, Map<String, Object> row) {
        double amount = money(row.get("amount")).doubleValue();
        if (!Double.isFinite(amount) || amount <= 0) throw new IllegalArgumentException("付款金额必须大于 0");
        row.put("amount", amount);
        String accountId = str(row.get("accountId"));
        if (!accountId.isEmpty()) requireSameProject(row, store.find("accounts", accountId), "共管账户");
        if ("materialPayments".equals(module)) {
            List<String> ids = purchaseIds(row);
            if (ids.isEmpty()) throw new IllegalArgumentException("物资付款必须关联采购订单和收货单");
            Map<String, Object> purchase = null;
            double available = 0, receiptTotal = 0;
            List<String> orderNos = new ArrayList<>(), receiptNos = new ArrayList<>(), dates = new ArrayList<>();
            for (String id : ids) {
                Map<String, Object> current = store.find("purchases", id);
                requireSameProject(row, current, "采购订单");
                if (!"已收货".equals(str(current.get("receiptStatus")))) {
                    throw new IllegalArgumentException("关联采购订单 " + str(current.get("orderNo")) + " 尚未收货，禁止提交付款");
                }
                if (purchase != null && !str(purchase.get("supplierId")).equals(str(current.get("supplierId")))) {
                    throw new IllegalArgumentException("同一付款单只能结算同一供应商的收货单");
                }
                if (purchase == null) purchase = current;
                available += number(current.get("actualAmount")) - number(current.get("paidAmount"));
                receiptTotal += number(current.get("actualAmount"));
                orderNos.add(str(current.get("orderNo")));
                if (!str(current.get("receiptNo")).isBlank()) receiptNos.add(str(current.get("receiptNo")));
                String date = str(current.get("purchaseDate")).isBlank() ? str(current.get("receivedAt")) : str(current.get("purchaseDate"));
                if (date.length() >= 10) dates.add(date.substring(0, 10));
            }
            if (amount > available + 0.001) {
                throw new IllegalArgumentException("付款金额超过订单未付余额，当前最多可付 " + round(available) + " 元");
            }
            dates.sort(String::compareTo);
            row.put("purchaseId", ids.get(0));
            if (ids.size() > 1) row.put("purchaseIds", ids); else row.remove("purchaseIds");
            row.put("orderNo", String.join("、", orderNos));
            row.put("receiptNo", String.join("、", receiptNos));
            row.put("supplierId", purchase.get("supplierId"));
            row.put("receiptTotal", round(receiptTotal));
            if (str(row.get("receiptStart")).isBlank() && !dates.isEmpty()) row.put("receiptStart", dates.get(0));
            if (str(row.get("receiptEnd")).isBlank() && !dates.isEmpty()) row.put("receiptEnd", dates.get(dates.size() - 1));
            String month = str(row.getOrDefault("month", YearMonth.now().toString()));
            String category = str(purchase.get("category"));
            double revenue = 0;
            for (String revenueModule : List.of("revenueNew", "revenueOld")) {
                for (Map<String, Object> item : store.table(revenueModule)) {
                    if (month.equals(month(item)) && category.equals(str(item.get("businessType")))
                            && str(row.get("projectId")).equals(str(item.get("projectId")))) {
                        revenue += number(item.get("income"));
                    }
                }
            }
            double cap = revenue * (category.contains("超市") ? 0.80 : 0.75);
            double used = 0;
            for (Map<String, Object> item : store.table("materialPayments")) {
                if (!str(item.get("id")).equals(str(row.get("id"))) && month.equals(month(item))
                        && !"已驳回".equals(str(item.get("status")))
                        && str(row.get("projectId")).equals(str(item.get("projectId")))) {
                    used += number(item.get("amount"));
                }
            }
            if (revenue <= 0 || used + amount > cap + 0.001) {
                throw new IllegalArgumentException("超过当月支付上限。本月该类营收 " + round(revenue) + " 元，支付上限 "
                        + round(cap) + " 元，已申请 " + round(used) + " 元");
            }
            row.put("paymentCap", round(cap));
        }
        if ("salaryPayments".equals(module)) {
            if (str(row.get("employeeId")).isEmpty()) throw new IllegalArgumentException("工资付款必须关联工勤人员");
            requireSameProject(row, store.find("employees", str(row.get("employeeId"))), "工勤人员");
        }
    }

    static void onPaymentApproved(BusinessService store, String module, Map<String, Object> row) {
        String accountId = str(row.get("accountId"));
        Map<String, Object> account = accountId.isEmpty() ? null : store.mutable("accounts", accountId);
        List<String> ids = "materialPayments".equals(module) ? purchaseIds(row) : List.of();
        if (ids.size() <= 1) {
            Map<String, Object> purchase = ids.isEmpty() ? null : store.mutable("purchases", ids.get(0));
            settlePayment(row, account, purchase);
            return;
        }
        // 结算多张收货单：按收货单顺序分摊付款金额，先全部校验再写入。
        BigDecimal remaining = money(row.get("amount"));
        List<Map<String, Object>> purchases = new ArrayList<>();
        List<BigDecimal> allocations = new ArrayList<>();
        for (String id : ids) {
            Map<String, Object> purchase = store.mutable("purchases", id);
            requireSameProject(row, purchase, "采购订单");
            if (!"已收货".equals(str(purchase.get("receiptStatus")))) throw new IllegalStateException("关联采购订单尚未收货");
            BigDecimal open = money(purchase.get("actualAmount")).subtract(money(purchase.get("paidAmount"))).max(BigDecimal.ZERO);
            BigDecimal take = open.min(remaining);
            purchases.add(purchase);
            allocations.add(take);
            remaining = remaining.subtract(take);
        }
        if (remaining.signum() > 0) throw new IllegalStateException("订单未付余额已变化，当前付款不能完成");
        settlePayment(row, account, null);
        for (int i = 0; i < purchases.size(); i++) {
            Map<String, Object> purchase = purchases.get(i);
            purchase.put("paidAmount", money(purchase.get("paidAmount")).add(allocations.get(i)).doubleValue());
        }
    }

    static void settlePayment(Map<String, Object> payment, Map<String, Object> account, Map<String, Object> purchase) {
        BigDecimal amount = money(payment.get("amount"));
        if (amount.signum() <= 0) throw new IllegalStateException("付款金额必须大于 0");
        BigDecimal remainingBalance = null;
        BigDecimal paidAmount = null;
        if (account != null) {
            requireSameProject(payment, account, "共管账户");
            remainingBalance = money(account.get("balance")).subtract(amount);
            if (remainingBalance.signum() < 0) throw new IllegalStateException("共管账户余额不足，不能完成支付");
        }
        if (purchase != null) {
            requireSameProject(payment, purchase, "采购订单");
            if (!"已收货".equals(str(purchase.get("receiptStatus")))) throw new IllegalStateException("关联采购订单尚未收货");
            paidAmount = money(purchase.get("paidAmount")).add(amount);
            if (paidAmount.compareTo(money(purchase.get("actualAmount"))) > 0) {
                throw new IllegalStateException("订单未付余额已变化，当前付款不能完成");
            }
        }
        String time = now();
        if (account != null) {
            account.put("balance", remainingBalance.doubleValue());
            account.put("lastTransactionAt", time);
        }
        if (purchase != null) purchase.put("paidAmount", paidAmount.doubleValue());
        payment.put("paidAt", time);
    }

    private static BigDecimal money(Object value) {
        return new BigDecimal(str(value).isBlank() ? "0" : str(value)).setScale(2, RoundingMode.HALF_UP);
    }

    private static void requireSameProject(Map<String, Object> row, Map<String, Object> related, String label) {
        if (!str(row.get("projectId")).equals(str(related.get("projectId")))) {
            throw new IllegalArgumentException(label + "与当前业务所属项目不一致");
        }
    }

    private static void validateAttendance(BusinessService store, Map<String, Object> row) {
        String projectId = str(row.get("projectId"));
        Map<String, Object> project = store.find("organizations", projectId);
        requireSameProject(row, store.find("employees", str(row.get("employeeId"))), "考勤人员");
        double longitude = number(row.get("longitude"));
        double latitude = number(row.get("latitude"));
        if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90 || longitude == 0 || latitude == 0) {
            throw new IllegalArgumentException("请填写有效的打卡经纬度");
        }
        double distance = distance(latitude, longitude, number(project.get("latitude")), number(project.get("longitude")));
        double radius = number(project.getOrDefault("radius", 500));
        row.put("distance", round(distance));
        if (distance > radius) throw new IllegalArgumentException("打卡位置超出项目考勤范围（约 " + Math.round(distance) + " 米）");
        row.putIfAbsent("status", "正常");
    }

    static void validateSubmit(String module, Map<String, Object> row) {
        if ("qualityChecks".equals(module) && str(row.get("filePath")).isEmpty()) {
            throw new IllegalStateException("请上传检查得分扫描件后再提交");
        }
        if (Set.of("propertyAssessments", "securityAssessments", "unitAssessments").contains(module)) {
            String period = str(row.get("period"));
            String scoreDate = str(row.get("scoreDate"));
            if (!period.isEmpty() && !scoreDate.startsWith(period)) {
                throw new IllegalStateException("评分时间必须与月度考核周期一致，禁止跨期突击补录");
            }
        }
        if ("ciAssessments".equals(module)) {
            String period = str(row.get("period"));
            String scoreDate = str(row.get("scoreDate"));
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

    static Map<String, Object> dashboard(BusinessService store, Map<String, Object> user, String year, String projectId,
                                         String branch, String mode, Set<String> projectScope) throws java.io.IOException {
        Set<String> allowedProjects = store.table("organizations").stream()
                .filter(row -> "项目".equals(str(row.get("type"))))
                .map(new OrganizationAccess(store.table("organizations"))::describe)
                .filter(row -> branch.isEmpty() || branch.equals(str(row.get("branch"))))
                .map(row -> str(row.get("id")))
                .filter(id -> projectScope == null || projectScope.contains(id)).collect(Collectors.toSet());
        boolean restricted = projectScope != null || !branch.isEmpty();
        List<Map<String, Object>> revenues = new ArrayList<>();
        revenues.addAll(store.table("revenueNew"));
        revenues.addAll(store.table("revenueOld"));
        revenues = revenues.stream().filter(row -> matches(row, year, projectId, mode)
                && (projectId.isEmpty() || projectId.equals(str(row.get("projectId"))))
                && (!restricted || allowedProjects.contains(str(row.get("projectId"))))).toList();
        double income = revenues.stream().mapToDouble(row -> number(row.get("income"))).sum();
        double cost = 0;
        Map<String, Double> monthlyCost = new HashMap<>();
        for (String module : BusinessService.PAYMENT_MODULES) {
            for (Map<String, Object> row : store.table(module)) {
                if (matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId"))))
                        && "已审批".equals(str(row.get("status")))) {
                    double value = number(row.get("amount"));
                    cost += value;
                    monthlyCost.merge(month(row), value, Double::sum);
                }
            }
        }
        double receivable = store.table("subcontractFees").stream().filter(row -> matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId")))))
                .mapToDouble(row -> number(row.get("arrears"))).sum();
        Map<String, Double> feeCollections = new LinkedHashMap<>();
        store.table("subcontractFees").stream().filter(row -> matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId")))))
                .forEach(row -> feeCollections.merge(str(row.getOrDefault("feeType", "其他费用")),
                        number(row.get("receivedAmount")), Double::sum));
        List<Map<String, Object>> subcontractCollections = feeCollections.entrySet().stream()
                .map(entry -> Map.<String, Object>of("name", entry.getKey(), "value", round(entry.getValue())))
                .sorted((a, b) -> Double.compare(number(b.get("value")), number(a.get("value")))).toList();
        double subcontractCollected = feeCollections.values().stream().mapToDouble(Double::doubleValue).sum();
        double ciSaving = store.table("ciSavings").stream().filter(row -> matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId")))))
                .mapToDouble(row -> number(row.get("actualSaving"))).sum();
        double securitySaving = store.table("securityCosts").stream().filter(row -> matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId")))))
                .mapToDouble(row -> number(row.get("layoutSaving")) + number(row.get("managerSaving"))
                        + number(row.get("otherSaving"))).sum();
        double managementSaving = store.table("plans").stream().filter(row -> matches(row, year, projectId, mode)
                        && (!restricted || allowedProjects.contains(str(row.get("projectId")))))
                .mapToDouble(row -> number(row.get("valueCreation"))).sum();
        double balance = store.table("accounts").stream()
                .filter(row -> projectId.isEmpty() || projectId.equals(str(row.get("projectId"))))
                .filter(row -> branch.isEmpty() || allowedProjects.contains(str(row.get("projectId"))))
                .mapToDouble(row -> number(row.get("balance"))).sum();
        Map<String, Double> monthlyIncome = new HashMap<>();
        revenues.forEach(row -> monthlyIncome.merge(month(row), number(row.get("income")), Double::sum));
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int i = 1; i <= 12; i++) {
            String key = String.format("%s-%02d", year, i);
            double monthIncome = monthlyIncome.getOrDefault(key, 0.0);
            double monthCost = monthlyCost.getOrDefault(key, 0.0);
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("month", i + "月");
            point.put("income", round(monthIncome));
            point.put("cost", round(monthCost));
            point.put("profit", round(monthIncome - monthCost));
            trend.add(point);
        }
        Map<String, Double> categories = new HashMap<>();
        revenues.forEach(row -> categories.merge(str(row.getOrDefault("businessType", "食堂")),
                number(row.get("income")), Double::sum));
        List<Map<String, Object>> business = new ArrayList<>();
        categories.forEach((name, value) -> business.add(Map.of("name", name, "value", round(value))));
        List<Map<String, Object>> projects = new ArrayList<>();
        for (Map<String, Object> project : store.table("organizations")) {
            if (!"项目".equals(str(project.get("type")))) continue;
            String id = str(project.get("id"));
            if (!projectId.isEmpty() && !projectId.equals(id)) continue;
            if (restricted && !allowedProjects.contains(id)) continue;
            double projectIncome = revenues.stream().filter(row -> id.equals(str(row.get("projectId"))))
                    .mapToDouble(row -> number(row.get("income"))).sum();
            double projectCost = 0;
            for (String module : BusinessService.PAYMENT_MODULES) {
                projectCost += store.table(module).stream().filter(row -> id.equals(str(row.get("projectId")))
                                && "已审批".equals(str(row.get("status"))) && month(row).startsWith(year))
                        .mapToDouble(row -> number(row.get("amount"))).sum();
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("projectId", id);
            item.put("name", project.get("name"));
            item.put("branch", project.get("branch"));
            item.put("income", round(projectIncome));
            item.put("cost", round(projectCost));
            item.put("profit", round(projectIncome - projectCost));
            projects.add(item);
        }
        projects.sort((a, b) -> Double.compare(number(b.get("profit")), number(a.get("profit"))));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("income", round(income));
        result.put("cost", round(cost));
        result.put("profit", round(income - cost));
        result.put("profitRate", income == 0 ? 0 : round((income - cost) / income * 100));
        result.put("receivable", round(receivable));
        result.put("accountBalance", round(balance));
        result.put("projectCount", projects.size());
        result.put("propertySaving", round(income - cost));
        result.put("managementSaving", round(managementSaving));
        result.put("subcontractCollected", round(subcontractCollected));
        result.put("subcontractCollections", subcontractCollections);
        result.put("ciSaving", round(ciSaving));
        result.put("securitySaving", round(securitySaving));
        result.put("trend", trend);
        result.put("business", business);
        result.put("projects", projects);
        result.put("pending", store.todos(user, "todo").size());
        return result;
    }

    private static boolean matches(Map<String, Object> row, String year, String projectId, String mode) {
        boolean modeMatches = mode.isEmpty() || str(row.get("mode")).isEmpty() || mode.equals(str(row.get("mode")));
        return month(row).startsWith(year) && (projectId.isEmpty() || projectId.equals(str(row.get("projectId")))) && modeMatches;
    }

    static String month(Map<String, Object> row) {
        return com.cscec.wuye.util.RecordValues.month(row);
    }

    private static long longNumber(Object value) {
        return Math.round(number(value));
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

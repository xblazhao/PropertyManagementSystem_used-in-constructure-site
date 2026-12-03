package com.cscec.wuye.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.cscec.wuye.util.RecordValues.now;

/** Realistic construction-site back-office property data for first startup. */
final class SeedData {
    private SeedData() {}

    static void seed(Map<String, List<Map<String, Object>>> tables) {
        add(tables, "organizations", row("id", "C001", "name", "中建三局三公司", "type", "公司", "parentName", "—", "branch", "公司总部", "manager", "周明", "phone", "13800000001", "status", "启用"));
        add(tables, "organizations", row("id", "B001", "name", "华东经理部", "type", "分公司", "parentName", "中建三局三公司", "branch", "华东经理部", "manager", "李强", "phone", "13800000002", "status", "启用"));
        add(tables, "organizations", row("id", "B002", "name", "华中分公司", "type", "分公司", "parentName", "中建三局三公司", "branch", "华中分公司", "manager", "王敏", "phone", "13800000003", "status", "启用"));
        add(tables, "organizations", row("id", "P001", "name", "绍兴民生医药项目", "projectCode", "XM-HD-2026-001", "type", "项目", "parentName", "华东经理部", "branch", "华东经理部", "scale", "大型", "manager", "陈建国", "phone", "13800000011", "longitude", 120.5821, "latitude", 30.0503, "radius", 800, "mode", "新模式", "status", "启用"));
        add(tables, "organizations", row("id", "P002", "name", "武汉光谷中心项目", "projectCode", "XM-HZ-2026-002", "type", "项目", "parentName", "华中分公司", "branch", "华中分公司", "scale", "特大型", "manager", "刘洋", "phone", "13800000012", "longitude", 114.4055, "latitude", 30.5058, "radius", 800, "mode", "新模式", "status", "启用"));
        add(tables, "organizations", row("id", "P003", "name", "北京大兴临空项目", "projectCode", "XM-BJ-2026-003", "type", "项目", "parentName", "北京分公司", "branch", "北京分公司", "scale", "中型", "manager", "赵磊", "phone", "13800000013", "longitude", 116.3412, "latitude", 39.5267, "radius", 600, "mode", "老模式", "status", "启用"));

        add(tables, "users", row("id", "U001", "username", "manager", "passwordHash", PasswordHasher.hash("123456"), "name", "管理员", "phone", "13800000000", "role", "ADMIN", "projectId", "", "position", "公司物业专班负责人", "status", "启用"));
        add(tables, "users", row("id", "U002", "username", "user", "passwordHash", PasswordHasher.hash("123456"), "name", "项目后勤员", "phone", "13900000000", "role", "USER", "projectId", "P001", "position", "项目后勤管理员", "status", "启用"));
        seedRoles(tables);
        add(tables, "positions", row("id", "POS01", "name", "项目后勤管理员", "department", "项目部", "responsibilities", "运营数据登记、采购付款发起、人员考勤管理"));
        add(tables, "positions", row("id", "POS02", "name", "项目书记", "department", "项目部", "responsibilities", "采购及付款初审"));
        add(tables, "positions", row("id", "POS03", "name", "分公司后勤负责人", "department", "分公司", "responsibilities", "付款终审及运营数据复核"));

        add(tables, "materialSuppliers", row("id", "S001", "code", "GYS-001", "name", "绍兴鲜达农副产品有限公司", "category", "食材调料", "contact", "孙师傅", "phone", "13711112222", "paymentCycle", "月结", "qualification", "已审核", "rating", "A", "status", "合作中"));
        add(tables, "materialSuppliers", row("id", "S002", "code", "GYS-002", "name", "华东粮油供应链有限公司", "category", "米面油", "contact", "吴经理", "phone", "13733334444", "paymentCycle", "月结", "qualification", "已审核", "rating", "A", "status", "合作中"));
        add(tables, "materialSuppliers", row("id", "S003", "code", "GYS-003", "name", "惠生活超市配送有限公司", "category", "超市物资", "contact", "郑经理", "phone", "13755556666", "paymentCycle", "半月结", "qualification", "已审核", "rating", "B", "status", "合作中"));
        add(tables, "suppliers", row("id", "LS01", "name", "安居后勤物业服务有限公司", "serviceType", "物业/食堂/超市", "contact", "钱总", "phone", "13600001111", "qualification", "营业执照、食品经营许可证", "rating", "A"));
        add(tables, "cloudSuppliers", row("id", "YS01", "cloudCode", "YZW100238", "name", "中安保安服务有限公司", "serviceType", "安保服务", "syncTime", "2026-11-15 08:30:00", "qualification", "云筑网已认证", "status", "已同步"));
        add(tables, "supplierMatches", row("id", "SP01", "projectId", "P001", "supplierId", "S001", "serviceType", "工人食堂食材配送", "startDate", "2026-01-01", "endDate", "2026-12-31", "status", "适配中"));

        add(tables, "accounts", row("id", "A001", "projectId", "P001", "accountName", "绍兴项目后勤共管账户", "bank", "中国建设银行绍兴分行", "accountNo", "33050161688800001234", "legalPerson", "钱建国", "supervisor", "李强", "balance", 286500.00, "deposit", 80000.00, "openedAt", "2026-01-10", "status", "正常"));
        add(tables, "accounts", row("id", "A002", "projectId", "P002", "accountName", "光谷项目后勤共管账户", "bank", "中国建设银行武汉光谷支行", "accountNo", "42050161688800005678", "legalPerson", "周伟", "supervisor", "王敏", "balance", 198200.00, "deposit", 100000.00, "openedAt", "2026-02-16", "status", "正常"));

        add(tables, "employees", row("id", "E001", "projectId", "P001", "name", "张远", "gender", "男", "category", "物业经理", "phone", "13500001001", "idCard", "330602198203126518", "entryDate", "2026-01-05", "salary", 8500, "healthCertificate", "有效", "employmentStatus", "在职"));
        add(tables, "employees", row("id", "E002", "projectId", "P001", "name", "鲁敏芳", "gender", "女", "category", "保洁", "phone", "13500001002", "idCard", "330602197103086542", "entryDate", "2026-01-05", "salary", 4000, "healthCertificate", "有效", "employmentStatus", "在职"));
        add(tables, "employees", row("id", "E003", "projectId", "P001", "name", "范成康", "gender", "男", "category", "厨师", "phone", "13500001003", "idCard", "330602198504176537", "entryDate", "2026-01-06", "salary", 7000, "healthCertificate", "有效", "employmentStatus", "在职"));
        add(tables, "employees", row("id", "E004", "projectId", "P001", "name", "李芳", "gender", "女", "category", "收银员", "phone", "13500001004", "idCard", "330602199206126524", "entryDate", "2026-01-06", "salary", 4500, "healthCertificate", "有效", "employmentStatus", "在职"));
        add(tables, "employees", row("id", "E005", "projectId", "P002", "name", "王厨师", "gender", "男", "category", "厨师", "phone", "13500002001", "entryDate", "2026-02-01", "salary", 7500, "healthCertificate", "有效", "employmentStatus", "在职"));
        add(tables, "workers", row("id", "W001", "projectId", "P001", "name", "马军", "subcontractor", "华中劳务有限公司", "trade", "钢筋工", "phone", "13400001001", "roomNo", "A-201", "bedNo", "01", "entryDate", "2026-03-01", "status", "在场"));
        add(tables, "workers", row("id", "W002", "projectId", "P001", "name", "杨波", "subcontractor", "华中劳务有限公司", "trade", "木工", "phone", "13400001002", "roomNo", "A-201", "bedNo", "02", "entryDate", "2026-03-01", "status", "在场"));

        for (int month = 1; month <= 11; month++) {
            String m = String.format("2026-%02d", month);
            double canteen = month == 11 ? 52000 : 68000 + month * 1200;
            double supermarket = month == 11 ? 26000 : 31000 + month * 600;
            add(tables, "revenueNew", row("id", "RN" + month + "1", "projectId", "P001", "date", m + "-15", "month", m, "businessType", "工人食堂", "income", canteen, "diners", Math.round(canteen / 14), "averageSpend", 14, "remark", "每日收银数据月度汇总", "createdAt", m + "-15 18:00:00", "status", "已确认"));
            add(tables, "revenueNew", row("id", "RN" + month + "2", "projectId", "P001", "date", m + "-15", "month", m, "businessType", "超市", "income", supermarket, "diners", Math.round(supermarket / 22), "averageSpend", 22, "remark", "超市营业汇总", "createdAt", m + "-15 18:10:00", "status", "已确认"));
        }
        add(tables, "revenueOld", row("id", "RO01", "projectId", "P003", "date", "2026-10-31", "month", "2026-10", "businessType", "管理人员食堂", "income", 42000, "diners", 2800, "mode", "老模式", "status", "已确认"));
        add(tables, "cashierRecords", row("id", "CR01", "projectId", "P001", "date", "2026-11-14", "businessType", "工人食堂", "income", 1860.5, "transactions", 132, "averageSpend", 14.1, "source", "收银系统", "status", "已同步"));
        add(tables, "cashierRecords", row("id", "CR02", "projectId", "P001", "date", "2026-11-14", "businessType", "超市", "income", 986, "transactions", 45, "averageSpend", 21.91, "source", "手工填报", "status", "已确认"));

        add(tables, "purchases", row("id", "PO001", "projectId", "P001", "orderNo", "CG202611100001", "billNo", "CG202611100001", "category", "工人食堂", "supplierId", "S001", "materialName", "新鲜蔬菜及肉蛋禽", "quantity", 1200, "unit", "公斤", "price", 8.5, "amount", 10200, "actualQuantity", 1198, "actualPrice", 8.5, "actualAmount", 10183, "receiptStatus", "已收货", "receiptNo", "SH202611110001", "paidAmount", 0, "purchaseDate", "2026-11-10", "status", "已审批", "createdAt", "2026-11-10 09:00:00"));
        add(tables, "purchases", row("id", "PO002", "projectId", "P001", "orderNo", "CG202611120002", "billNo", "CG202611120002", "category", "工人食堂", "supplierId", "S002", "materialName", "大米、面粉及食用油", "quantity", 80, "unit", "袋", "price", 115, "amount", 9200, "actualQuantity", 80, "actualPrice", 115, "actualAmount", 0, "receiptStatus", "未收货", "paidAmount", 0, "purchaseDate", "2026-11-12", "status", "已审批", "createdAt", "2026-11-12 10:00:00"));
        add(tables, "purchases", row("id", "PO003", "projectId", "P001", "orderNo", "CG202611150003", "billNo", "CG202611150003", "category", "超市", "supplierId", "S003", "materialName", "饮用水及方便食品", "quantity", 200, "unit", "箱", "price", 32, "amount", 6400, "actualQuantity", 200, "actualPrice", 32, "actualAmount", 0, "receiptStatus", "未收货", "paidAmount", 0, "purchaseDate", "2026-11-15", "status", "待审批", "currentNode", "项目书记审批", "createdAt", "2026-11-15 09:20:00"));
        add(tables, "workflowApprovals", row("id", "AP001", "recordId", "PO003", "module", "purchases", "moduleName", "采购收货", "flowName", "采购申请审批流程", "billNo", "CG202611150003", "projectId", "P001", "title", "饮用水及方便食品采购申请", "amount", 6400, "status", "待审批", "currentNode", "项目书记审批", "currentApprover", "manager", "initiator", "user", "initiatorName", "项目后勤员", "createdAt", "2026-11-15 09:20:00", "history", new java.util.ArrayList<>()));
        add(tables, "materialPayments", row("id", "PAY01", "projectId", "P001", "billNo", "FK202610050001", "purchaseId", "PO001", "orderNo", "CG202610030008", "receiptNo", "SH202610040008", "supplierId", "S001", "accountId", "A001", "month", "2026-10", "amount", 9800, "paymentDate", "2026-10-08", "status", "已审批", "createdAt", "2026-10-05 09:00:00"));
        add(tables, "salaryPayments", row("id", "PAY02", "projectId", "P001", "billNo", "FK202610050002", "employeeId", "E003", "accountId", "A001", "month", "2026-10", "amount", 7000, "paymentDate", "2026-10-10", "status", "已审批", "createdAt", "2026-10-05 10:00:00"));
        add(tables, "stocktakes", row("id", "ST01", "projectId", "P001", "month", "2026-10", "category", "工人食堂", "materialName", "大米", "unit", "袋", "bookQuantity", 36, "actualQuantity", 35, "price", 115, "variance", -1, "varianceAmount", -115, "stocktakeDate", "2026-11-01", "remark", "损耗一袋，已登记"));

        String[] contractors = {"华中劳务有限公司", "华东机电安装有限公司"};
        String[] fees = {"临建费", "水费", "电费", "空调费", "卫生费"};
        double[] amounts = {12000, 1850, 3260, 2400, 1600};
        for (int c = 0; c < contractors.length; c++) {
            for (int f = 0; f < fees.length; f++) {
                double payable = amounts[f] * (c + 1);
                double received = f == 2 ? payable * 0.7 : payable;
                add(tables, "subcontractFees", row("id", "SF" + c + f, "projectId", "P001", "month", "2026-10", "subcontractor", contractors[c], "feeType", fees[f], "payableAmount", payable, "receivedAmount", received, "arrears", BusinessRules.round(payable - received), "collectedAt", "2026-11-08", "status", received == payable ? "已缴清" : "部分缴纳"));
            }
        }

        add(tables, "plans", row("id", "PL01", "projectId", "P001", "billNo", "FA202601150001", "title", "绍兴项目后勤物业专项方案", "planType", "全周期运营策划", "targetProfit", 180000, "valueCreation", 220000, "submittedAt", "2026-01-15", "status", "已审批", "currentNode", "完成", "createdAt", "2026-01-15 09:00:00"));
        add(tables, "tenders", row("id", "TD01", "projectId", "P001", "title", "绍兴项目物业服务招标", "tenderType", "物业运营", "budget", 680000, "bidAmount", 652000, "bidderCount", 3, "winner", "安居后勤物业服务有限公司", "bidDate", "2026-01-22", "status", "已定标"));
        add(tables, "propertyContracts", row("id", "CT01", "projectId", "P001", "contractNo", "HT-WY-2026-001", "name", "绍兴项目物业服务合同", "supplierName", "安居后勤物业服务有限公司", "contractAmount", 652000, "laborCost", 328000, "profitRatio", 12, "estimatedProfit", 78240, "signedAt", "2026-02-01", "startDate", "2026-02-01", "endDate", "2027-01-31", "status", "履约中"));
        add(tables, "securityContracts", row("id", "CT02", "projectId", "P001", "contractNo", "HT-AB-2026-001", "name", "绍兴项目安保服务合同", "supplierName", "中安保安服务有限公司", "contractAmount", 360000, "profitRatio", 8, "estimatedProfit", 28800, "signedAt", "2026-02-01", "status", "履约中"));
        add(tables, "responsibilities", row("id", "RT01", "projectId", "P001", "name", "2026年度后勤物业目标责任状", "year", "2026", "targetIncome", 1180000, "targetCost", 820000, "targetProfit", 360000, "signedAt", "2026-02-05", "status", "已签订"));
        add(tables, "ciSavings", row("id", "CI01", "projectId", "P001", "month", "2026-10", "strategy", "CI 设施调拨复用", "targetSaving", 12000, "actualSaving", 13500, "remark", "活动板房标识调拨", "status", "已确认"));
        add(tables, "securityCosts", row("id", "SC01", "projectId", "P001", "month", "2026-10", "postCount", 4, "guardCount", 8, "contractAmount", 360000, "actualAmount", 28500, "cumulativeSettlement", 228000, "cumulativePayment", 198000, "layoutSaving", 2800, "managerSaving", 4500, "status", "已确认"));
        add(tables, "propertyAssessments", row("id", "AS01", "projectId", "P001", "period", "2026-10", "unitName", "安居后勤物业服务有限公司", "scoreDate", "2026-11-08", "score", 92, "grade", "优秀", "status", "已审批"));
        add(tables, "ciAssessments", row("id", "AS02", "projectId", "P001", "period", "2026-Q3", "unitName", "安居后勤物业服务有限公司", "scoreDate", "2026-09-30", "score", 90, "grade", "优秀", "status", "已审批"));
        add(tables, "securityAssessments", row("id", "AS03", "projectId", "P001", "period", "2026-10", "unitName", "中安保安服务有限公司", "scoreDate", "2026-11-08", "score", 89, "grade", "良好", "status", "已审批"));
        add(tables, "attendance", row("id", "AT01", "projectId", "P001", "employeeId", "E002", "date", "2026-11-14", "checkIn", "07:28", "checkOut", "17:32", "longitude", 120.5821, "latitude", 30.0503, "distance", 0, "status", "正常"));
        add(tables, "attendanceCorrections", row("id", "AC01", "projectId", "P001", "billNo", "SP202611140001", "employeeId", "E002", "date", "2026-11-13", "correctionType", "下班补卡", "correctTime", "17:30", "reason", "现场检查结束后忘记打卡", "status", "已审批"));
        add(tables, "projectLocations", row("id", "LOC01", "projectId", "P001", "name", "绍兴项目生活区", "longitude", 120.5821, "latitude", 30.0503, "radius", 800, "address", "浙江省绍兴市越城区项目生活区", "status", "启用"));
        add(tables, "qualityChecks", row("id", "QC01", "projectId", "P001", "billNo", "PZ202610300001", "period", "2026-10", "area", "工人生活区", "inspectionScore", 94, "surveyScore", 90, "totalScore", 92.8, "issueDescription", "个别区域垃圾分类标识不清", "responsibleDepartment", "物业部", "rectificationDeadline", "2026-11-05", "reviewResult", "已整改复查", "status", "已审批"));
        add(tables, "profitDistributions", row("id", "PD01", "projectId", "P001", "billNo", "SP202611050001", "month", "2026-10", "income", 110600, "cost", 78500, "profit", 32100, "companyRatio", 40, "distributionAmount", 12840, "status", "已审批"));
        add(tables, "library", row("id", "LIB01", "title", "中建三局三公司项目后勤物业管理指南", "category", "制度文件", "projectId", "", "version", "V1.0", "publishDate", "2026-01-01", "keywords", "后勤 物业 指南 分包 采购", "content", "涵盖资源、策划、运营、绩效及分包收费等项目后勤物业管理要求。", "visibility", "全员可见", "createdBy", "manager", "createdName", "管理员"));
        add(tables, "library", row("id", "LIB02", "title", "项目后勤物业管理平台培训（面向专班）", "category", "培训资料", "projectId", "", "version", "2025.06", "publishDate", "2025-06-01", "keywords", "培训 采购 收货 付款 数据看板", "content", "采购申请→项目书记审批→供应商接单→收货验收→入库登记→付款审批→库存盘点→成本核算。", "visibility", "全员可见", "createdBy", "manager", "createdName", "管理员"));

        add(tables, "permissionLibrary", row("id", "PER01", "code", "business:read", "name", "业务数据查看", "type", "菜单权限", "description", "查看所属权限范围内的业务台账"));
        add(tables, "permissionLibrary", row("id", "PER02", "code", "business:write", "name", "业务数据录入", "type", "操作权限", "description", "新增及编辑未提交数据"));
        add(tables, "permissionLibrary", row("id", "PER03", "code", "workflow:approve", "name", "流程审批", "type", "操作权限", "description", "通过或驳回待办流程"));
        add(tables, "permissionLibrary", row("id", "PER04", "code", "system:admin", "name", "系统管理", "type", "菜单权限", "description", "账户、组织、流程及基础配置"));
        add(tables, "permissionSettings", row("id", "PS01", "role", "管理员", "dataScope", "全部项目", "permissions", "全部菜单、录入、删除、审批、系统配置"));
        add(tables, "permissionSettings", row("id", "PS02", "role", "普通用户", "dataScope", "所属项目", "permissions", "业务查看、录入、草稿编辑、提交审批；不可删除、审批或系统配置"));
        add(tables, "workflowDefinitions", row("id", "WF01", "name", "专项方案策划审批", "nodes", "后勤管理员 → 项目书记 → 项目经理 → 分公司后勤管理员 → 分公司后勤负责人 → 公司策划岗 → 公司专班负责人", "timeLimit", "每节点 24 小时", "status", "启用"));
        add(tables, "workflowDefinitions", row("id", "WF02", "name", "采购申请审批", "nodes", "项目后勤管理员 → 项目书记 → 供货商知会", "timeLimit", "每节点 24 小时", "status", "启用"));
        add(tables, "workflowDefinitions", row("id", "WF03", "name", "共管账户付款审批", "nodes", "后勤管理员 → 项目书记初审 → 项目经理复核 → 分公司后勤负责人终审 → 公司物业专班审批", "timeLimit", "每节点 24 小时", "status", "启用"));
        add(tables, "workflowNodes", row("id", "WN01", "flowName", "采购申请审批", "nodeOrder", 1, "nodeName", "项目书记审批", "approverRole", "管理员", "timeLimit", 24, "timeoutAction", "自动催办"));
        add(tables, "workflowNodes", row("id", "WN02", "flowName", "共管账户付款审批", "nodeOrder", 1, "nodeName", "项目书记初审", "approverRole", "管理员", "timeLimit", 24, "timeoutAction", "自动催办"));
        add(tables, "ciStrategies", row("id", "CIS01", "name", "CI 设施调拨复用", "category", "调拨降本", "calculation", "新购成本－调拨运输及翻新成本", "enabled", "是"));
        add(tables, "securityTargets", row("id", "SET01", "projectScale", "大型", "monthlyCap", 32000, "maxPostCount", 5, "maxGuardCount", 10, "remark", "超出目标须会议决议"));
        add(tables, "assessmentTemplates", row("id", "TMP01", "name", "工勤人员季度考核模板", "cycle", "季度", "items", "岗位履职 40%；服务质量 30%；考勤纪律 20%；安全卫生 10%", "passScore", 80));
        add(tables, "materialPrices", row("id", "MP01", "category", "米面油", "materialName", "粳米", "unit", "袋", "price", 115, "region", "华东", "effectiveDate", "2026-11-01", "supplierId", "S002"));
        add(tables, "dictionaries", row("id", "DIC01", "type", "费用类型", "code", "ROOM", "name", "临建费", "sort", 1, "status", "启用"));
        add(tables, "dictionaries", row("id", "DIC02", "type", "项目规模", "code", "LARGE", "name", "大型", "sort", 2, "status", "启用"));
    }

    static void seedRoles(Map<String, List<Map<String, Object>>> tables) {
        add(tables, "roles", row("id", "R001", "roleCode", "ADMIN", "name", "管理员", "description", "全部项目数据、审批、删除及系统管理权限", "status", "启用"));
        add(tables, "roles", row("id", "R002", "roleCode", "USER", "name", "普通用户", "description", "所属项目业务录入、编辑草稿、提交审批及查看权限", "status", "启用"));
    }

    static void add(Map<String, List<Map<String, Object>>> tables, String module, Map<String, Object> row) {
        row.putIfAbsent("id", UUID.randomUUID().toString());
        row.putIfAbsent("createdAt", now());
        row.putIfAbsent("status", "草稿");
        tables.computeIfAbsent(module, key -> new ArrayList<>()).add(row);
    }

    private static Map<String, Object> row(Object... values) {
        Map<String, Object> row = new LinkedHashMap<>();
        for (int i = 0; i < values.length; i += 2) row.put(String.valueOf(values[i]), values[i + 1]);
        return row;
    }
}

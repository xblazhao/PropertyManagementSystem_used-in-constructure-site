(() => {
  const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
  const project = (required = true) => f('projectId', '所属项目', 'project', { required });
  const month = (required = true) => f('month', '所属月份', 'month', { required });
  const date = (label = '日期', required = true) => f('date', label, 'date', { required });
  const money = (key, label, required = false) => f(key, label, 'number', { required, money: true, min: 0 });
  const remark = f('remark', '备注', 'textarea', { full: true, list: false });
  const schemas = {};
  const define = (key, title, fields, extra = {}) => {
    schemas[key] = { key, title, fields: [...(extra.noProject ? [] : [project(extra.projectRequired !== false)]), ...fields], ...extra };
  };
  const item = (key, title, icon = 'file') => ({ key, title, icon });
  const group = (title, icon, children, extra = {}) => ({ title, icon, children, ...extra });
  const menus = [
    item('todo', '待办中心', 'todo'),
    group('数据看板', 'dashboard', [
      item('companyDashboard', '公司看板'), item('branchDashboard', '分公司看板'), item('projectDashboard', '项目看板')
    ]),
    group('品质管理', 'quality', [
      item('qualityChecks', '品质检查考核'), item('redBlackList', '后勤品质红黑榜')
    ]),
    group('项目管理', 'project', [item('projects', '项目目录'), item('qualityProjects', '项目档案')]),
    group('资源管理', 'resource', [
      item('suppliers', '后勤供应商信息库'), item('cloudSuppliers', '云筑网供应商资源库'),
      item('materialSuppliers', '运营物资供应商资源库'), item('supplierMatches', '项目供应商适配表')
    ]),
    group('策划管理', 'plan', [item('tenders', '物业运营招标测算'), item('plans', '专项方案策划')]),
    group('人员管理', 'people', [
      item('employees', '工勤人员信息'), item('workers', '工人信息'),
      group('考勤管理', 'attendance', [
        item('attendance', '工勤人员考勤'), item('attendanceCorrections', '考勤补卡管理'),
        item('leaves', '请假管理'), item('projectLocations', '项目打卡坐标'), item('attendanceStats', '考勤统计')
      ], { nested: true }),
      group('绩效考核', 'assessment', [
        item('unitAssessments', '后勤单位考核'), item('pointsAssessments', '管理人员考核')
      ], { nested: true })
    ]),
    group('物业运营', 'operation', [
      group('运营汇总', 'summary', [
        item('operationSummary', '项目运营汇总'), item('purchaseSummary', '物资采购汇总表'),
        item('receiptSummary', '收货统计汇总'), item('paymentSummary', '付款统计汇总')
      ], { nested: true }),
      group('共管账户', 'account', [item('accounts', '共管账户基本信息')], { nested: true }),
      group('采购管理', 'purchase', [item('purchases', '采购收货'), item('stocktakes', '物资盘点')], { nested: true }),
      group('资金管理', 'money', [
        item('materialPayments', '物资付款'), item('salaryPayments', '工资付款'), item('utilityPayments', '水电费付款'),
        item('wastePayments', '垃圾清运费付款'), item('miscPayments', '杂项费付款'), item('bonusRequests', '奖金提单申请'),
        item('cashierPayments', '收银系统付款')
      ], { nested: true }),
      group('营收管理', 'revenue', [
        item('revenueNew', '营收数据明细(新模式)'), item('revenueOld', '营收数据明细(老模式)'),
        item('canteenSummary', '食堂收费汇总'), item('supermarketSummary', '超市收费汇总'),
        item('cashierRecords', '收银数据'), item('propertyAssessments', '物业单位考核'),
        item('profitDistributions', '完工项目利润分配')
      ], { nested: true })
    ]),
    group('分包管理', 'subcontract', [
      group('应收管理', 'receivable', [
        item('subcontractSummary', '应收费用汇总'), item('subcontractFees', '应收费用明细')
      ], { nested: true })
    ]),
    group('CI管理', 'ci', [item('ciSummary', 'CI创效汇总'), item('ciSavings', 'CI管理创效'), item('ciAssessments', 'CI单位考核')]),
    group('安保管理', 'security', [item('securitySummary', '安保创效汇总'), item('securityCosts', '安保管理创效'), item('securityAssessments', '安保单位考核')]),
    group('合同管理', 'contract', [
      item('propertyContracts', '物业合同管理'), item('ciContracts', 'CI合同管理'),
      item('securityContracts', '安保合同管理'), item('responsibilities', '责任状列表')
    ]),
    item('library', '资料库', 'library'),
    group('系统管理', 'system', [
      group('用户管理', 'users', [
        item('organizations', '组织机构'), item('users', '账户管理'), item('roles', '角色管理'), item('positions', '岗位管理')
      ], { nested: true }),
      group('权限管理', 'permission', [item('permissionLibrary', '权限库'), item('permissionSettings', '权限设置')], { nested: true }),
      group('流程管理', 'workflow', [item('workflowFlow', '流程图'), item('workflowNodes', '流程节点'), item('approvalRecords', '流程审批记录')], { nested: true }),
      item('dictionaries', '数据字典'), item('logs', '日志管理'), item('ciStrategies', 'CI策略项配置'),
      item('securityTargets', '安保成本目标配置'), item('assessmentTemplates', '工勤考核模板'), item('materialPrices', '物资价格库')
    ], { admin: true })
  ];
  const fieldHelpers = { f, project, month, date, money, remark };
  window.WuyeConfig = { menus, schemas, define, ...fieldHelpers };
})();

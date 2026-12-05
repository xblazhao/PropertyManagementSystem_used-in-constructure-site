(() => {
  const C = window.WuyeConfig, { f, project, money } = C, D = C.define;
  const { select, text, area, file } = C.runtime;
  const levels = ['公司', '分公司', '项目'];
  const enabled = (label = '启用状态') => select('status', label, ['启用', '停用'], true);
  const organization = (key, label, extra = {}) => f(key, label, 'organization', extra);
  const role = (key, label, extra = {}) => f(key, label, 'role', extra);
  const account = (key, label, extra = {}) => f(key, label, 'userAccount', extra);
  const orgFields = [
    text('name', '机构名称', true),
    select('type', '机构类别', levels, true),
    organization('parentId', '上级机构'),
    text('projectCode', '外部编号'),
    text('manager', '负责人'),
    text('phone', '联系电话'),
    enabled(),
    C.remark
  ];
  const orgFilters = [
    select('type', '机构类别', levels),
    organization('parentId', '所属上级'),
    text('name', '机构名称')
  ];
  D('organizations', '组织机构', orgFields, { noProject: true, filters: orgFilters });
  D('projects', '项目管理', [
    text('name', '项目简称', true),
    organization('parentId', '所属上级', { required: true }),
    text('cloudLaborCode', '云筑劳务项目编号'),
    text('contractName', '项目合同名称'),
    select('scale', '项目规模', ['小型', '中型', '大型', '特大型']),
    f('buildingArea', '建筑面积（㎡）', 'number', { min: 0 }),
    f('workerAverage', '工人平均数', 'number', { min: 0 }),
    f('contractDuration', '合同工期（天）', 'number', { min: 0 }),
    money('contractAmount', '合同金额（元）'),
    select('mode', '物业模式', ['新模式', '老模式']),
    f('entryDate', '进场日期', 'date'),
    f('companyName', '所属公司', 'text', { readonly: true }),
    f('branch', '所属分公司', 'text', { readonly: true }),
    text('projectCode', '项目编号'),
    text('manager', '项目负责人'),
    f('longitude', '项目经度', 'number'),
    f('latitude', '项目纬度', 'number'),
    f('radius', '考勤半径(米)', 'number', { min: 50 }),
    enabled(), C.remark
  ], {
    noProject: true, adminWrite: true, importable: true, idColumn: '项目ID',
    columns: ['cloudLaborCode', 'parentId', 'contractName', 'name', 'scale', 'buildingArea', 'workerAverage', 'contractDuration', 'contractAmount', 'mode', 'entryDate', 'status'],
    filters: [organization('parentId', '所属上级'), f('id', '项目', 'projectPick'), text('cloudLaborCode', '云筑劳务项目编号'),
      select('mode', '物业模式', ['新模式', '老模式']), select('scale', '项目规模', ['小型', '中型', '大型', '特大型']), f('entryDate', '进场日期', 'dateRange')]
  });
  D('users', '账户管理', [
    text('username', '用户名', true), text('name', '姓名', true), text('phone', '手机号'),
    enabled('启用标记'),
    organization('organizationId', '所属组织'),
    f('password', '登录密码', 'password', { requiredOnCreate: true, list: false, placeholder: '编辑时留空保留原密码' })
  ], { noProject: true, filters: [text('username', '用户名'), text('name', '姓名'), text('phone', '手机号'), enabled('启用标记')] });
  D('roles', '角色管理', [
    text('roleCode', '角色编码', true), text('name', '角色名称', true),
    select('organizationType', '适用级别', levels, true), enabled(), area('description', '角色说明')
  ], { noProject: true, filters: [text('name', '角色名称'), select('organizationType', '适用级别', levels), enabled()] });
  D('positions', '岗位管理', [
    f('organizationType', '机构类型', 'select', { options: C.runtime.opts(levels), transient: true, list: false }),
    organization('organizationId', '组织机构', { required: true }),
    account('userId', '账号', { required: true, list: false }),
    role('roleId', '角色', { required: true }),
    f('accountName', '姓名', 'text', { readonly: true }),
    f('username', '用户名', 'text', { readonly: true }),
    enabled()
  ], { noProject: true, filters: [select('organizationType', '机构类别', levels), organization('organizationId', '组织机构'), role('roleId', '角色'), account('userId', '账号')] });
  D('permissionLibrary', '权限库', [text('code', '模块编码'), f('module', '模块名称', 'moduleName')], { noProject: true, readonly: true });
  D('permissionSettings', '权限设置', [
    f('name', '角色名称', 'text', { readonly: true }),
    f('organizationType', '适用级别', 'text', { readonly: true }),
    f('modules', '可见模块', 'moduleSelection', { full: true, list: false })
  ], { noProject: true, editOnly: true, help: '新账号通过岗位获得角色权限。勾选模块后，账号只能访问该岗位组织及下级项目的数据。待办中心始终可打开。' });
  D('workflowNodes', '流程节点', [
    f('flowName', '所属流程', 'text', { readonly: true }),
    f('nodeOrder', '节点顺序', 'number', { readonly: true }),
    f('nodeName', '节点名称', 'text', { readonly: true }),
    f('approverRole', '当前审批规则', 'text', { readonly: true }),
    f('timeLimitHours', '审批时限(小时)', 'number', { readonly: true }),
    role('roleId', '绑定角色', { list: false })
  ], { noProject: true, editOnly: true, help: '绑定角色前请授予对应模块权限，并为人员配置岗位。清空角色可恢复内置规则。变更应用于后续提交的单据。' });
  D('dictionaries', '数据字典', [text('type', '字典类型', true), text('code', '字典编码', true), text('name', '显示名称', true), f('sort', '排序', 'number'), select('status', '状态', ['启用', '停用'])], { noProject: true });
  D('logs', '日志管理', [project(false), text('moduleName', '业务模块'), text('action', '操作类型'), text('operator', '操作人'), text('username', '操作账号'), text('createdAt', '操作时间'), area('detail', '操作详情')], { noProject: true, readonly: true });
  D('ciStrategies', 'CI策略项配置', [text('name', '策略项名称', true), select('category', '策略分类', ['调拨降本', '优化降本', '复用降本', '其他']), area('calculation', '创效计算口径', true), select('enabled', '是否启用', ['是', '否'])], { noProject: true });
  D('securityTargets', '安保成本目标配置', [select('projectScale', '项目规模', ['小型', '中型', '大型', '特大型'], true), money('monthlyCap', '月度成本上限', true), f('maxPostCount', '岗位数量上限', 'number', { min: 0 }), f('maxGuardCount', '保安人数上限', 'number', { min: 0 }), C.remark], { noProject: true });
  D('assessmentTemplates', '工勤考核模板', [text('name', '模板名称', true), select('cycle', '考核周期', ['月度', '季度', '年度']), area('items', '考核项及权重', true), f('passScore', '合格分数线', 'number', { min: 0, max: 100 }), file('file', '模板附件')], { noProject: true });
  D('materialPrices', '物资价格库', [select('category', '物资分类', ['米面油', '肉蛋禽', '蔬菜', '食材调料', '超市物资'], true), text('materialName', '物资名称', true), text('unit', '计量单位', true), money('price', '指导单价', true), text('region', '适用区域'), f('effectiveDate', '生效日期', 'date'), f('supplierId', '参考供应商', 'supplier'), C.remark], { noProject: true, importable: true });
  D('workflowDefinitions', '流程定义', [text('name', '流程名称'), area('nodes', '审批节点'), text('timeLimit', '节点时限'), text('status', '状态')], { noProject: true, readonly: true });
})();

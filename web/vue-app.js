(() => {
  const C = window.WuyeConfig;
  const { createApp, reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } = Vue;
  const { ElMessage, ElMessageBox } = ElementPlus;

  const state = reactive({
    token: sessionStorage.getItem('wuye_token') || '',
    user: null,
    data: {},
    tabs: [{ key: 'todo', title: '待办中心' }],
    active: 'todo',
    todoBox: 'todo',
    collapsed: window.innerWidth <= 720,
    loading: 0,
    passwordDialog: false
  });

  const client = axios.create({ timeout: 30000 });
  client.interceptors.request.use(config => {
    if (state.token) config.headers.Authorization = `Bearer ${state.token}`;
    return config;
  });
  client.interceptors.response.use(
    response => response.data,
    error => {
      const data = error.response?.data;
      if (error.response?.status === 401 && !String(error.config?.url || '').includes('/login')) {
        showLogin();
      }
      return Promise.reject(new Error(data?.error || data?.message || `请求失败（${error.response?.status || '网络异常'}）`));
    }
  );

  const withLoading = async action => {
    state.loading++;
    try { return await action(); }
    finally { state.loading = Math.max(0, state.loading - 1); }
  };
  const api = (url, options = {}) => withLoading(async () => {
    try {
      return await client.request({ url, method: options.method || 'GET', data: options.body, responseType: options.responseType || 'json' });
    } catch (error) {
      if (error.response?.data instanceof Blob) error.message = '请求返回内容无法解析';
      throw error;
    }
  });

  const num = value => Number(value || 0);
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  const money = value => num(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const serverDate = () => String(state.data.serverTime || new Date().toISOString()).slice(0, 10);
  const serverMonth = () => serverDate().slice(0, 7);
  const isAdmin = () => state.user?.role === 'ADMIN';
  const canView = key => state.data.allowedModules?.includes(key) ?? (key === 'todo' || isAdmin());
  const referenceSources = {
    project: 'projects', supplier: 'suppliers', employee: 'employees', account: 'accounts',
    purchase: 'purchases', organization: 'organizations', role: 'roleDirectory', userAccount: 'userDirectory'
  };
  const menuTitles = {};
  const registerMenuTitles = items => items.forEach(item => {
    if (item.children) registerMenuTitles(item.children);
    else menuTitles[item.key] = item.title;
  });
  registerMenuTitles(C.menus);

  const projectName = id => state.data.projects?.find(item => item.id === id)?.name || id || '全公司';
  const relationName = (type, id) => {
    const source = referenceSources[type];
    const row = (state.data[source] || []).find(item => item.id === id);
    if (!row) return id || '';
    return row.name || row.accountName || row.orderNo || row.materialName || id;
  };
  const statusType = status => ({
    '已审批': 'success', '已通过': 'success', '已签订': 'success', '已缴清': 'success', '正常': 'success',
    '启用': 'success', '在职': 'success', '合作中': 'success', '在建': 'success', '已确认': 'success', '已同步': 'success',
    '待审批': 'warning', '审批中': 'warning', '部分缴纳': 'warning', '未收货': 'warning', '待核对': 'warning', '待签订': 'warning',
    '已驳回': 'danger', '停用': 'danger', '离职': 'danger', '停工': 'danger', '已过期': 'danger', '淘汰': 'danger'
  }[status] || 'info');
  const isMoneyField = field => field.money || (field.type === 'number' && /amount|income|cost|price|balance|profit|saving|cap|salary|budget|deposit|payable|received|arrears/i.test(field.key));
  const displayText = (row, field) => {
    const value = row?.[field.key];
    if (field.type === 'moduleName') return menuTitles[value] || value || '—';
    if (field.key === 'parentId' && row?.parentName && row.parentName !== '—') return row.parentName;
    if (value == null || value === '') return '—';
    if (field.type in referenceSources) return relationName(field.type, value);
    if (field.key === 'projectId') return projectName(value);
    if (isMoneyField(field)) return money(value);
    return String(value);
  };
  const isStatusValue = value => statusType(value) !== 'info' || ['草稿', '未提交', '争议审议中'].includes(value);

  const iconMap = {
    todo: 'Finished', dashboard: 'TrendCharts', quality: 'Sunny', project: 'Share', resource: 'Box',
    plan: 'Opportunity', people: 'UserFilled', attendance: 'Calendar', assessment: 'Trophy', operation: 'OfficeBuilding',
    summary: 'TrendCharts', account: 'CreditCard', purchase: 'ShoppingCart', money: 'Money', revenue: 'DataLine',
    receivable: 'Wallet', subcontract: 'Avatar', ci: 'Postcard', security: 'Lock', contract: 'Document',
    library: 'FolderOpened', system: 'Tools', users: 'User', permission: 'Key', workflow: 'Connection',
    purchases: 'Van', stocktakes: 'Notebook', materialPayments: 'Tickets', salaryPayments: 'Coin',
    utilityPayments: 'Odometer', wastePayments: 'Delete', miscPayments: 'MoreFilled', bonusRequests: 'Present',
    cashierPayments: 'Monitor', propertyAssessments: 'Money', profitDistributions: 'Download',
    accounts: 'CreditCard', operationSummary: 'DataAnalysis'
  };
  const iconComponent = (name, key) => iconMap[key] || iconMap[name] || 'Document';
  const projectBranch = id => state.data.projects?.find(item => item.id === id)?.branch || '';
  const branchNames = () => [...new Set((state.data.organizations || []).filter(row => row.type === '分公司').map(row => row.name)
    .concat((state.data.projects || []).map(row => row.branch)).filter(Boolean))];

  // 分页条：« 页码 » 跳转到第 [ ] 页 [跳转] 每页 [20] 条 共 N 条 [排序]
  const PagerBar = {
    name: 'PagerBar',
    props: { total: { type: Number, default: 0 }, page: { type: Number, default: 1 }, size: { type: Number, default: 20 },
      sort: { type: String, default: '' }, sortOptions: { type: Array, default: () => [] }, sortPlaceholder: { type: String, default: '选择排序字段' } },
    emits: ['update:page', 'update:size', 'update:sort', 'change'],
    setup(props, { emit }) {
      const jump = ref(props.page);
      watch(() => props.page, value => { jump.value = value; });
      const pages = computed(() => Math.max(1, Math.ceil(props.total / props.size)));
      const visible = computed(() => {
        const start = Math.max(1, Math.min(props.page - 2, pages.value - 4));
        return Array.from({ length: Math.min(5, pages.value) }, (_, index) => start + index);
      });
      const go = target => {
        const next = Math.min(pages.value, Math.max(1, Number(target) || 1));
        jump.value = next;
        if (next !== props.page) { emit('update:page', next); emit('change'); }
      };
      const changeSize = value => { emit('update:size', Number(value)); emit('update:page', 1); emit('change'); };
      const changeSort = value => { emit('update:sort', value || ''); emit('update:page', 1); emit('change'); };
      return { jump, pages, visible, go, changeSize, changeSort };
    },
    template: `
      <div class="pager-bar">
        <button type="button" class="pager-box" :disabled="page <= 1" aria-label="上一页" @click="go(page - 1)">«</button>
        <button v-for="number in visible" :key="number" type="button" class="pager-box" :class="{ active: number === page }" @click="go(number)">{{ number }}</button>
        <button type="button" class="pager-box" :disabled="page >= pages" aria-label="下一页" @click="go(page + 1)">»</button>
        <span class="pager-text">跳转到第</span>
        <input v-model="jump" class="pager-input" type="number" min="1" :max="pages" aria-label="跳转页码" @keyup.enter="go(jump)">
        <span class="pager-text">页</span>
        <button type="button" class="pager-jump" @click="go(jump)">跳转</button>
        <span class="pager-text">每页</span>
        <select class="pager-size" :value="size" aria-label="每页条数" @change="changeSize($event.target.value)">
          <option v-for="option in [10, 20, 50, 100]" :key="option" :value="option">{{ option }}</option>
        </select>
        <span class="pager-text">条</span>
        <span class="pager-text">共 {{ total }} 条</span>
        <el-select v-if="sortOptions.length" :model-value="sort || undefined" class="pager-sort" :placeholder="sortPlaceholder" clearable @change="changeSort">
          <el-option v-for="option in sortOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </div>
    `
  };

  const findMenu = key => {
    let found = null;
    const walk = items => items.forEach(entry => {
      if (entry.key === key) found = entry;
      if (entry.children) walk(entry.children);
    });
    walk(visibleMenus());
    return found;
  };
  const visibleMenus = () => {
    const walk = items => items.filter(item => !item.admin || isAdmin())
      .map(item => item.children ? { ...item, children: walk(item.children) } : item)
      .filter(item => item.children ? item.children.length : canView(item.key));
    return walk(C.menus);
  };
  const openPage = key => {
    const schema = C.schemas[key];
    const menu = findMenu(key);
    if (!menu) return;
    if (!state.tabs.some(tab => tab.key === key)) state.tabs.push({ key, title: schema?.title || menu.title });
    state.active = key;
    if (window.innerWidth <= 720) state.collapsed = true;
  };
  const openDocument = (kind, module, row, options = {}) => {
    const id = options.approvalId || row?.id || 'new';
    const key = `${kind}/${module}/${id}`;
    const action = kind === 'edit' ? (row?.id ? '编辑' : '新增') : (options.editable ? '审核' : '查看');
    const title = C.schemas[module]?.title || module;
    const existing = state.tabs.find(tab => tab.key === key);
    if (!existing) {
      state.tabs.push({
        key, title: `${action}${title}`, kind, module, row,
        returnTo: state.active, ...options
      });
    } else if (options.editable) {
      existing.editable = true;
      existing.title = `审核${title}`;
    }
    state.active = key;
  };
  const closeTab = key => {
    if (key === 'todo') return;
    const index = state.tabs.findIndex(tab => tab.key === key);
    const returnTo = state.tabs[index]?.returnTo;
    state.tabs = state.tabs.filter(tab => tab.key !== key);
    if (state.active === key) {
      state.active = state.tabs.find(tab => tab.key === returnTo)?.key || state.tabs[Math.max(0, index - 1)]?.key || 'todo';
    }
  };
  const closeOtherTabs = () => {
    state.tabs = state.tabs.filter(tab => tab.key === 'todo' || tab.key === state.active);
  };
  const showLogin = () => {
    state.token = '';
    state.user = null;
    state.tabs = [{ key: 'todo', title: '待办中心' }];
    state.active = 'todo';
    state.todoBox = 'todo';
    sessionStorage.removeItem('wuye_token');
    refreshCaptcha();
  };
  const refreshBootstrap = async () => {
    state.data = await api('/api/bootstrap');
    state.user = state.data.user;
    state.tabs = state.tabs.filter(tab => canView(tab.module || tab.key));
    if (!state.tabs.some(tab => tab.key === state.active)) state.active = 'todo';
    return state.data;
  };
  const refreshCaptcha = async () => {
    try {
      const data = await api('/api/captcha');
      state.captcha = { svg: data.svg, id: data.id, value: '' };
    } catch (error) { ElMessage.error(error.message); }
  };

  const ChartBox = {
    name: 'ChartBox',
    props: { option: { type: Object, required: true }, height: { type: Number, default: 300 } },
    setup(props) {
      const el = ref(null);
      let chart = null, resizeObserver;
      const render = () => {
        if (!el.value) return;
        chart = chart || echarts.init(el.value);
        chart.setOption({ ...props.option, animationDuration: 350 }, { notMerge: true });
        chart.resize();
      };
      onMounted(() => {
        render();
        resizeObserver = new ResizeObserver(() => chart?.resize());
        resizeObserver.observe(el.value);
      });
      onBeforeUnmount(() => { resizeObserver?.disconnect(); chart?.dispose(); });
      watch(() => props.option, render, { deep: true });
      return () => Vue.h('div', { ref: el, class: 'chart-box', style: { height: `${props.height}px` } });
    }
  };

  const NavItem = {
    name: 'NavItem',
    props: { entry: { type: Object, required: true } },
    setup(props) {
      return () => props.entry.children ? Vue.h(Vue.resolveComponent('el-sub-menu'), { index: props.entry.key || props.entry.title }, {
        title: () => [
          Vue.h(Vue.resolveComponent("el-icon"), { class: "menu-icon" }, () => Vue.h(Vue.resolveComponent(iconComponent(props.entry.icon, props.entry.key)))),
          Vue.h('span', { class: 'menu-label' }, props.entry.title)
        ],
        default: () => props.entry.children.map(child => Vue.h(NavItem, { entry: child }))
      }) : Vue.h(Vue.resolveComponent('el-menu-item'), { index: props.entry.key }, () => [
        Vue.h(Vue.resolveComponent("el-icon"), { class: "menu-icon" }, () => Vue.h(Vue.resolveComponent(iconComponent(props.entry.icon, props.entry.key)))),
        Vue.h('span', { class: 'menu-label' }, props.entry.title),
        props.entry.key === 'todo' && state.data.unread ? Vue.h('span', { class: 'menu-badge' }, state.data.unread) : null
      ]);
    }
  };

  const ApprovalDiagram = {
    props: { nodes: { type: Array, required: true } },
    setup() {
      const tone = status => ({
        '已通过': 'passed', '已审批': 'passed', '待审批': 'pending',
        '已驳回': 'rejected', '已配置': 'configured'
      })[status] || 'waiting';
      return { tone };
    },
    template: `
      <ol class="approval-flowchart" aria-label="审批流程节点">
        <li v-for="(node, index) in nodes" :key="index" class="approval-flow-step">
          <div class="approval-flow-node" :class="tone(node.status)">
            <strong>{{ node.nodeName }}</strong>
            <small v-if="node.assigneeName">{{ node.assigneeName }}</small>
            <span v-if="node.status">{{ node.status }}</span>
          </div>
          <span v-if="index < nodes.length - 1" class="approval-flow-arrow" aria-hidden="true"></span>
        </li>
      </ol>
    `
  };

  // 单据详情：只读表单 + 物资清单 + 照片 + 审批记录，底部 打印 / 返回（审核时含 通过 / 驳回）。
  const legacyItems = row => Array.isArray(row?.items) && row.items.length ? row.items
    : row?.materialName ? [{ category: row.category || '其他', materialName: row.materialName, spec: '', unit: row.unit, quantity: row.quantity, price: row.price,
      actualQuantity: row.receiptStatus === '已收货' ? row.actualQuantity : row.quantity, actualPrice: row.receiptStatus === '已收货' ? row.actualPrice : row.price }] : [];
  const lineTotal = line => Math.round(num(line.actualQuantity ?? line.quantity) * num(line.actualPrice ?? line.price) * 100) / 100;
  const fileUrl = (module, id, kind) => `/api/file?module=${encodeURIComponent(module)}&id=${encodeURIComponent(id)}&kind=${kind}`;
  const downloadAttachment = async (module, id, kind, name) => {
    try {
      const file = await api(fileUrl(module, id, kind), { responseType: 'blob' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url; link.download = name || '附件'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { ElMessage.error(error.message); }
  };

  const WorkflowDetail = {
    name: 'WorkflowDetail',
    props: { module: { type: String, required: true }, recordId: { type: String, required: true }, approvalId: { type: String, default: '' }, editable: { type: Boolean, default: false }, snapshot: { type: Object, default: null } },
    emits: ['close'],
    setup(props, { emit }) {
      const flowVisible = ref(false), loading = ref(false), acting = ref(false);
      const detail = ref({}), comment = ref('');
      const schema = computed(() => C.schemas[props.module] || { title: props.module, fields: [] });
      const record = computed(() => props.snapshot || detail.value.record || {});
      const documentStatus = computed(() => (props.approvalId && detail.value.instance?.status) || record.value.status);
      const mainFields = computed(() => schema.value.fields.filter(field => !field.section && !['password', 'file', 'items', 'purchaseMulti', 'moduleSelection'].includes(field.type)
        && !(field.auto && record.value[field.key] == null) && !(props.module === 'purchases' && ['materialName', 'amount', 'actualAmount', 'paidAmount', 'receiptNo', 'receiptStatus'].includes(field.key))));
      const fileFields = computed(() => schema.value.fields.filter(field => field.type === 'file'));
      const items = computed(() => props.module === 'purchases' ? legacyItems(record.value) : []);
      const itemsTotal = computed(() => items.value.reduce((sum, line) => sum + lineTotal(line), 0));
      const linkedPurchases = computed(() => {
        if (props.module !== 'materialPayments') return [];
        const ids = Array.isArray(record.value.purchaseIds) && record.value.purchaseIds.length ? record.value.purchaseIds : [record.value.purchaseId].filter(Boolean);
        return ids.map(id => state.data.purchases?.find(row => row.id === id) || { id, orderNo: id });
      });
      const attachmentName = field => record.value[field.key === 'photos' ? 'photoName' : 'fileName'];
      const load = async () => {
        if (props.snapshot) return;
        loading.value = true;
        const params = new URLSearchParams({ module: props.module, recordId: props.recordId });
        if (props.approvalId) params.set('approvalId', props.approvalId);
        try { detail.value = await api(`/api/workflow-detail?${params}`); }
        catch (error) { ElMessage.error(error.message); }
        finally { loading.value = false; }
      };
      const taskRows = computed(() => detail.value.tasks || []);
      const diagramNodes = computed(() => {
        const rows = taskRows.value.length ? taskRows.value : [
          { nodeName: '发起', assigneeName: record.value.createdName || '', status: record.value.createdAt ? '已通过' : '' },
          ...(detail.value.nodes || []).map(node => ({ nodeName: node.name, status: '' }))
        ];
        return detail.value.instance?.status === '已通过' ? [...rows, { nodeName: '流程完成', status: '已通过' }] : rows;
      });
      const review = async action => {
        if (action === 'reject' && !comment.value.trim()) return ElMessage.warning('驳回时请填写审批意见');
        acting.value = true;
        try {
          await api(`/api/approvals/${props.approvalId || detail.value.instance?.id}`, { method: 'POST', body: JSON.stringify({ action, comment: comment.value }) });
          await refreshBootstrap();
          ElMessage.success(action === 'pass' ? '审批已通过，业务数据已联动更新' : '已驳回，发起人可修改后重新提交');
          emit('close');
        } catch (error) { ElMessage.error(error.message); }
        finally { acting.value = false; }
      };
      const print = () => {
        document.body.classList.add('print-workflow');
        window.print();
        setTimeout(() => document.body.classList.remove('print-workflow'), 300);
      };
      const isLocked = field => field.auto || field.readonly || ['billNo', 'orderNo'].includes(field.key);
      const fieldValue = field => {
        if (props.module === 'purchases' && field.key === 'projectId') return '';
        return displayText(record.value, field);
      };
      onMounted(load);
      return { flowVisible, loading, acting, detail, comment, schema, record, documentStatus, mainFields, fileFields, items, itemsTotal,
        linkedPurchases, attachmentName, taskRows, diagramNodes, review, print, close: () => emit('close'), displayText, money, statusType,
        lineTotal, isLocked, fieldValue, projectName, projectBranch, relationName, downloadAttachment, num };
    },
    template: `
      <article class="workspace-document" v-loading="loading">
        <div v-if="record.id" class="workflow-print-area document-body">
          <div class="section-bar">{{ schema.sectionTitle || '基本信息' }}<el-tag v-if="documentStatus" :type="statusType(documentStatus)" size="small" class="section-status">{{ documentStatus }}</el-tag></div>
          <div class="ro-grid">
            <div v-for="field in mainFields" :key="field.key" class="ro-item" :class="{ 'full-field': field.full || field.type === 'textarea' }">
              <label :class="{ required: field.required }">{{ field.label }}:</label>
              <div v-if="field.key === 'projectId'" class="ro-pair">
                <div class="ro-value select">{{ projectBranch(record.projectId) || '—' }}</div>
                <div class="ro-value select">{{ projectName(record.projectId) }}</div>
              </div>
              <div v-else class="ro-value" :class="{ locked: isLocked(field), select: ['select','supplier','employee','account','organization','role','userAccount'].includes(field.type), area: field.type === 'textarea' }">{{ fieldValue(field) === '—' && field.type === 'textarea' ? '' : fieldValue(field) }}</div>
            </div>
          </div>

          <template v-if="module === 'purchases'">
            <div class="section-bar">物资清单</div>
            <el-table :data="items" class="enterprise-table" border show-summary :summary-method="() => ['', '合计', '', '', '', '', '', '', '', '', money(itemsTotal)]">
              <el-table-column type="selection" width="46" />
              <el-table-column type="index" label="序号" width="70" />
              <el-table-column prop="category" label="物资分类" min-width="120"><template #default="{ row }">{{ row.category || '其他' }}</template></el-table-column>
              <el-table-column prop="materialName" label="物资名称" min-width="120" />
              <el-table-column prop="spec" label="规格型号" min-width="100" />
              <el-table-column prop="unit" label="单位" min-width="80" />
              <el-table-column label="采购数量" min-width="100"><template #default="{ row }">{{ money(row.quantity) }}</template></el-table-column>
              <el-table-column label="采购单价(元)" min-width="110"><template #default="{ row }">{{ money(row.price) }}</template></el-table-column>
              <el-table-column label="收货数量" min-width="100"><template #default="{ row }">{{ money(row.actualQuantity ?? row.quantity) }}</template></el-table-column>
              <el-table-column label="收货价格(元)" min-width="110"><template #default="{ row }">{{ money(row.actualPrice ?? row.price) }}</template></el-table-column>
              <el-table-column label="收货总价(元)" min-width="120"><template #default="{ row }">{{ money(lineTotal(row)) }}</template></el-table-column>
            </el-table>
          </template>

          <template v-if="module === 'materialPayments'">
            <div class="section-bar">结算收货单</div>
            <el-table :data="linkedPurchases" class="enterprise-table" border>
              <el-table-column type="index" label="序号" width="70" />
              <el-table-column prop="orderNo" label="收货单编号" min-width="170" />
              <el-table-column label="供应商" min-width="160"><template #default="{ row }">{{ relationName('supplier', row.supplierId) || '—' }}</template></el-table-column>
              <el-table-column prop="category" label="食堂/超市" min-width="100" />
              <el-table-column prop="purchaseDate" label="收货日期" min-width="110" />
              <el-table-column label="收货总价" min-width="110"><template #default="{ row }">{{ money(row.actualAmount) }}</template></el-table-column>
              <el-table-column label="已付金额" min-width="110"><template #default="{ row }">{{ money(row.paidAmount) }}</template></el-table-column>
            </el-table>
          </template>

          <template v-if="fileFields.length">
            <div class="section-bar">{{ fileFields[0].section || '附件' }}</div>
            <div class="ro-grid">
              <div v-for="field in fileFields" :key="field.key" class="ro-item">
                <label :class="{ required: field.required }">{{ field.label }}:</label>
                <div class="ro-attachment">
                  <el-button v-if="attachmentName(field)" link type="primary" @click="downloadAttachment(module, record.id, field.key === 'photos' ? 'photo' : 'file', attachmentName(field))">{{ attachmentName(field) }}</el-button>
                  <span v-else class="file-help">{{ field.help || '暂无附件' }}</span>
                </div>
              </div>
            </div>
          </template>

          <template v-if="!snapshot">
            <div class="section-bar">审批记录</div>
            <el-button class="flow-button outline-dark" @click="flowVisible = true"><el-icon><Share /></el-icon>查看流程图</el-button>
            <el-table :data="taskRows" class="enterprise-table approval-table" border aria-label="审批记录">
              <el-table-column type="index" label="序号" width="70" />
              <el-table-column prop="nodeName" label="流程节点" min-width="150" />
              <el-table-column label="节点审批人" min-width="110"><template #default="{ row }">{{ row.assigneeName || '待分配' }}</template></el-table-column>
              <el-table-column label="接收时间" min-width="150"><template #default="{ row }">{{ row.receivedAt || '—' }}</template></el-table-column>
              <el-table-column label="实际审批人" min-width="110"><template #default="{ row }">{{ row.approvedByName || '—' }}</template></el-table-column>
              <el-table-column label="审批时间" min-width="150"><template #default="{ row }">{{ row.approvedAt || '—' }}</template></el-table-column>
              <el-table-column label="审批意见" min-width="200" show-overflow-tooltip><template #default="{ row }">{{ row.comment || '—' }}</template></el-table-column>
              <el-table-column label="审批状态" width="110"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status }}</el-tag></template></el-table-column>
            </el-table>
            <el-form v-if="editable" class="approval-comment-form" label-width="100px"><el-form-item label="审批意见:"><el-input v-model="comment" type="textarea" :rows="3" placeholder="请输入审批意见，驳回时必填" /></el-form-item></el-form>
          </template>
        </div>
        <el-empty v-else-if="!loading" description="无法读取该单据" />
        <footer class="document-footer">
          <el-button v-if="editable && record.id" type="primary" class="btn-lg" :loading="acting" @click="review('pass')">通过</el-button>
          <el-button v-if="editable && record.id" type="danger" class="btn-lg" :disabled="acting" @click="review('reject')">驳回</el-button>
          <el-button class="btn-print btn-lg" :disabled="!record.id" @click="print">打印</el-button>
          <el-button class="btn-back btn-lg" @click="close">返回</el-button>
        </footer>
        <el-dialog v-model="flowVisible" :title="detail.flowName || '审批流程图'" class="diagram-dialog" width="min(620px, calc(100vw - 32px))" top="5vh" append-to-body>
          <approval-diagram :nodes="diagramNodes" />
        </el-dialog>
      </article>
    `
  };

  const GenericList = {
    name: 'GenericList',
    props: { schemaKey: { type: String, required: true }, editorTab: { type: Object, default: null } },
    setup(props) {
      const schema = computed(() => C.schemas[props.schemaKey] || { fields: [] });
      const filters = reactive({});
      const page = ref(1), size = ref(20), total = ref(0), rows = ref([]), totals = ref({}), sort = ref('');
      const selected = ref([]);
      const dialog = reactive({ saving: false, row: null });
      const form = reactive({});
      const uploads = reactive({});
      const formRef = ref(null);
      const flowDialog = reactive({ visible: false, nodes: [], name: '' });
      const canEdit = computed(() => !schema.value.readonly && !schema.value.summary && (!schema.value.adminWrite || isAdmin()));
      const projectOptions = computed(() => (state.data.projects || []).filter(project => {
        const scope = state.data.moduleProjects?.[props.schemaKey];
        return !scope || scope.includes(project.id);
      }));
      const showProjectFilter = computed(() => isAdmin() || projectOptions.value.length > 1);

      // ---------- 筛选条件 ----------
      const filterFields = computed(() => schema.value.filters || [
        { key: 'keyword', label: '关联信息', type: 'keyword' },
        ...(showProjectFilter.value ? [{ key: 'projectId', label: '所属项目', type: 'project' }] : []),
        ...(schema.value.summary ? [] : [{ key: 'status', label: '状态', type: 'select', options: ['草稿', '待审批', '已审批', '已驳回', '启用', '停用', '已确认', '在建'].map(value => ({ value, label: value })) }]),
        { key: 'month', label: '所属月份', type: 'month' }
      ]);
      const resetState = () => {
        Object.keys(filters).forEach(key => delete filters[key]);
        filterFields.value.forEach(field => { filters[field.key] = field.type === 'dateRange' ? ['', ''] : ''; });
        page.value = 1; selected.value = []; sort.value = '';
      };
      const recordParams = () => {
        const params = {};
        filterFields.value.forEach(field => {
          const value = filters[field.key];
          if (field.type === 'dateRange') {
            if (value?.[0]) params[`from_${field.key}`] = value[0];
            if (value?.[1]) params[`to_${field.key}`] = value[1];
            return;
          }
          if (value == null || value === '') return;
          if (['keyword', 'month', 'project'].includes(field.type) || (!schema.value.filters && field.key === 'status')) params[field.type === 'project' ? 'projectId' : field.key] = value;
          else if (field.type === 'text') params[`like_${field.key}`] = value;
          else if (field.type === 'branch') params.in_projectId = (state.data.projects || []).filter(row => row.branch === value).map(row => row.id).join(',') || '__none__';
          else if (field.type === 'paymentStatus') {
            if (value === '已付款') params.eq_status = '已审批';
            else params.in_status = '草稿,待审批,已驳回,未提交,';
          } else params[`eq_${field.key}`] = value;
        });
        if (sort.value) params.sort = sort.value;
        return params;
      };
      const filterOptions = field => {
        if (field.type === 'branch') return branchNames().map(name => ({ value: name, label: name }));
        if (field.type === 'projectPick') return projectOptions.value.map(row => ({ value: row.id, label: row.name }));
        if (field.type === 'paymentStatus') return ['已付款', '未付款'].map(value => ({ value, label: value }));
        return optionsFor(field, filters, false);
      };

      // ---------- 列 ----------
      const virtualColumns = {
        createdAt: { key: 'createdAt', label: '创建时间', width: 165, text: row => row.createdAt || '—' },
        branch: { key: 'branch', label: '分公司', width: 150, text: row => projectBranch(row.projectId) || '—' },
        receiptRange: { key: 'receiptRange', label: '收货时间区间', width: 200, text: row => row.receiptStart || row.receiptEnd ? `${row.receiptStart || '—'} ~ ${row.receiptEnd || '—'}` : '—' },
        paymentStatus: { key: 'paymentStatus', label: '付款状态', width: 100, text: row => row.status === '已审批' ? '已付款' : '未付款', tag: true },
        status: { key: 'status', label: props.schemaKey === 'purchases' ? '收货申请状态' : '审批状态', width: 120, text: row => row.status || '草稿', tag: true }
      };
      const columns = computed(() => {
        const fieldMap = Object.fromEntries(schema.value.fields.map(field => [field.key, field]));
        const keys = schema.value.columns || schema.value.fields.filter(field => field.list !== false && !['textarea', 'file', 'password', 'items', 'purchaseMulti', 'moduleSelection'].includes(field.type)).slice(0, 13).map(field => field.key);
        const result = keys.map(key => {
          const field = fieldMap[key];
          if (field && !(key === 'status' && schema.value.workflow)) {
            return { key, label: field.label, field, money: isMoneyField(field), tag: ['status', 'receiptStatus', 'employmentStatus', 'qualification'].includes(key), link: key === schema.value.linkColumn,
              text: row => displayText(row, field) };
          }
          return virtualColumns[key];
        }).filter(Boolean);
        if (!schema.value.columns && schema.value.workflow && !keys.includes('status')) result.push(virtualColumns.status);
        return result;
      });
      const sumFields = computed(() => schema.value.sum || []);
      const sortOptions = computed(() => [
        { value: 'createdAt:desc', label: '创建时间倒序' }, { value: 'createdAt:asc', label: '创建时间正序' },
        ...columns.value.filter(column => column.field).flatMap(column => [
          { value: `${column.key}:asc`, label: `${column.label}升序` }, { value: `${column.key}:desc`, label: `${column.label}降序` }])
      ]);
      const summaryMethod = ({ columns: tableColumns }) => tableColumns.map((column, index) => {
        if (index === 1) return '合计';
        const key = column.property;
        return key && sumFields.value.includes(key) && totals.value[key] != null ? money(totals.value[key]) : '';
      });

      // ---------- 行权限 ----------
      const canEditRow = row => canEdit.value && !['已审批', '待审批', '已签订'].includes(row.status)
        && (isAdmin() || row.projectId)
        && !(schema.value.key === 'roles' && ['ADMIN', 'USER'].includes(row.roleCode));
      const moduleGroups = computed(() => {
        const choices = new Set(state.data.grantableModules || []);
        return C.menus.map(group => ({
          title: group.children ? group.title : '其他模块',
          items: (group.children || [group]).flatMap(function leaves(item) {
            return item.children ? item.children.flatMap(leaves) : [item];
          }).filter(item => choices.has(item.key))
        })).filter(group => group.items.length);
      });
      const belongsTo = (id, root) => {
        const organizations = state.data.organizations || [];
        const visited = new Set();
        for (let current = id; current && !visited.has(current); current = organizations.find(item => item.id === current)?.parentId) {
          if (current === root) return true;
          visited.add(current);
        }
        return false;
      };
      const optionsFor = (field, values, editing) => {
        if (field.type === 'select') return (field.options || []).map(option => typeof option === 'object' ? option : { value: option, label: option });
        if (field.type === 'project') return projectOptions.value.map(row => ({ value: row.id, label: row.name }));
        let rows = state.data[referenceSources[field.type]] || [];
        if (field.type === 'organization') {
          if (field.key === 'parentId') rows = rows.filter(row =>
            row.type === '公司' || row.type === '分公司' && (!editing || props.schemaKey === 'projects' || values.type === '项目'));
          else if (values.organizationType) rows = rows.filter(row => row.type === values.organizationType);
        } else if (field.type === 'role') {
          rows = rows.filter(row => !['ADMIN', 'USER'].includes(row.roleCode)
            && (!editing || row.status !== '停用' || row.id === values[field.key])
            && (!editing || props.schemaKey !== 'positions' || !values.organizationId
              || row.organizationType === (state.data.organizations || []).find(org => org.id === values.organizationId)?.type)
            && (!editing || props.schemaKey !== 'workflowNodes' || row.modules?.includes(dialog.row?.module) || row.id === values[field.key]));
        } else if (field.type === 'userAccount' && editing && values.organizationId) {
          rows = rows.filter(row => belongsTo(values.organizationId, row.organizationId));
        }
        return rows.map(row => ({
          value: row.id,
          label: field.type === 'purchase' ? [row.orderNo, row.materialName].filter(Boolean).join('｜')
            : field.type === 'account' ? row.accountName
              : field.type === 'userAccount' ? `${row.name} · ${row.username}`
                : field.type === 'organization' ? [row.name, row.type].filter(Boolean).join(' · ') : row.name
        }));
      };

      // ---------- 加载 ----------
      const monthOf = row => String(row.month || row.date || row.period || row.paymentDate || row.createdAt || '').slice(0, 7);
      const loadSummarySource = async source => {
        const pageSize = 10000;
        const records = [];
        let current = 1, count;
        do {
          const result = await api(`/api/records?module=${encodeURIComponent(source)}&page=${current}&size=${pageSize}`);
          records.push(...result.records);
          count ??= result.total;
          if (result.records.length < pageSize) break;
          current++;
        } while (records.length < count);
        return records;
      };
      const loadSummary = async () => {
        const config = schema.value.summary;
        const responses = await Promise.all(config.sources.map(loadSummarySource));
        const groups = new Map();
        const scope = state.data.moduleProjects?.[props.schemaKey];
        responses.forEach((records, sourceIndex) => {
          const source = config.sources[sourceIndex];
          records.forEach(row => {
            if (scope && row.projectId && !scope.includes(row.projectId)) return;
            if (config.approvedOnly && row.status !== '已审批') return;
            if (C.runtime.paymentModules.includes(source) && row.status !== '已审批') return;
            if (config.onlyReceived && row.receiptStatus !== '已收货') return;
            if (config.contains && Object.entries(config.contains).some(([key, value]) => !String(row[key] || '').includes(value))) return;
            const normalized = { ...row, month: monthOf(row) };
            const values = config.group.map(key => normalized[key] || '');
            const id = values.join('|');
            if (!groups.has(id)) {
              const base = { id, _count: 0, _avg: {} };
              config.group.forEach((key, index) => base[key] = values[index]);
              groups.set(id, base);
            }
            const target = groups.get(id);
            target._count++;
            schema.value.fields.forEach(field => {
              if (config.group.includes(field.key) || field.key === 'rank') return;
              if (config.avg?.includes(field.key)) {
                const bucket = target._avg[field.key] || { sum: 0, count: 0 };
                bucket.sum += num(row[field.key]); bucket.count++;
                target._avg[field.key] = bucket;
              } else if (field.key !== 'count') target[field.key] = num(target[field.key]) + num(row[field.key]);
            });
          });
        });
        const result = [...groups.values()];
        result.forEach(row => {
          if (config.count) row.count = row._count;
          Object.entries(row._avg).forEach(([key, value]) => row[key] = value.count ? Math.round(value.sum / value.count * 100) / 100 : 0);
          delete row._avg; delete row._count;
        });
        if (config.ranking) {
          result.sort((a, b) => num(b.totalScore) - num(a.totalScore));
          result.forEach((row, index) => {
            row.rank = `${index + 1}${index < Math.max(1, Math.ceil(result.length * .2)) ? ' · 红榜'
              : num(row.totalScore) < 80 && index >= Math.floor(result.length * .8) ? ' · 黑榜' : ''}`;
          });
        }
        return result;
      };
      const load = async () => {
        try {
          if (schema.value.summary) {
            if (schema.value.summary.sources.some(source => !canView(source))) { rows.value = []; total.value = 0; return; }
            const all = (await loadSummary()).filter(row => {
              const keyword = (filters.keyword || '').toLowerCase();
              return (!filters.projectId || row.projectId === filters.projectId)
                && (!filters.month || monthOf(row).startsWith(filters.month) || String(row.period || '').startsWith(filters.month))
                && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword) || projectName(row.projectId).toLowerCase().includes(keyword)));
            });
            total.value = all.length;
            rows.value = all.slice((page.value - 1) * size.value, page.value * size.value);
          } else {
            const params = new URLSearchParams({ module: props.schemaKey, page: page.value, size: size.value, ...recordParams() });
            if (sumFields.value.length) params.set('sum', sumFields.value.join(','));
            const data = await api(`/api/records?${params}`);
            rows.value = data.records;
            total.value = data.total;
            totals.value = data.totals || {};
          }
        } catch (error) {
          rows.value = []; total.value = 0;
          ElMessage.error(error.message);
        }
      };
      const reset = () => { resetState(); load(); };
      const search = () => { page.value = 1; load(); };

      // ---------- 表单 ----------
      const editableFields = computed(() => {
        const fields = schema.value.fields.filter(field => !field.auto && (!field.readonly || schema.value.editOnly));
        if (!isAdmin() && schema.value.noProject && !schema.value.readonly && !schema.value.adminWrite && !schema.value.summary && projectOptions.value.length > 1) {
          return [C.project(), ...fields];
        }
        return fields;
      });
      const formSections = computed(() => {
        const groups = [];
        editableFields.value.forEach(field => {
          const title = field.section || schema.value.sectionTitle || '基本信息';
          const group = groups.find(item => item.title === title) || (groups.push({ title, fields: [] }), groups[groups.length - 1]);
          group.fields.push(field);
        });
        return groups;
      });
      const rules = computed(() => {
        const result = {};
        editableFields.value.forEach(field => {
          const accountOrganization = props.schemaKey === 'users' && field.key === 'organizationId' && dialog.row?.role !== 'ADMIN';
          const parent = props.schemaKey === 'organizations' && field.key === 'parentId' && !!form.type && form.type !== '公司';
          const required = field.required || (!dialog.row && field.requiredOnCreate) || accountOrganization || parent;
          if (required) result[field.key] = [{ required: true, message: `${field.label}不能为空`, trigger: ['blur', 'change'] }];
        });
        return result;
      });
      const changeRelation = field => {
        if (props.schemaKey === 'organizations' && field.key === 'type') form.parentId = '';
        if (props.schemaKey === 'purchases' && field.key === 'supplierId') {
          const supplier = (state.data.suppliers || []).find(row => row.id === form.supplierId);
          if (supplier) { form.supplierContact = supplier.contact || form.supplierContact; form.supplierPhone = supplier.phone || form.supplierPhone; }
        }
        if (props.schemaKey !== 'positions') return;
        if (field.key === 'organizationType') form.organizationId = '';
        if (['organizationType', 'organizationId'].includes(field.key)) { form.roleId = ''; form.userId = ''; }
      };
      const generatePassword = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        form.password = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
      };
      const storedAttachmentName = field => dialog.row?.[field.key === 'photos' ? 'photoName' : 'fileName'] || '';
      const openForm = row => openDocument('edit', props.schemaKey, row);
      const initForm = row => {
        dialog.row = row || null;
        Object.keys(form).forEach(key => delete form[key]);
        Object.keys(uploads).forEach(key => delete uploads[key]);
        editableFields.value.forEach(field => {
          const value = row?.[field.key];
          if (field.type === 'file') form[field.key] = storedAttachmentName(field);
          else if (field.type === 'items') form[field.key] = Array.isArray(value) && value.length ? value.map(line => ({ ...line })) : [emptyItem()];
          else if (field.type === 'purchaseMulti') form[field.key] = Array.isArray(row?.purchaseIds) && row.purchaseIds.length ? [...row.purchaseIds] : [row?.purchaseId].filter(Boolean);
          else if (value != null) form[field.key] = value;
          else if (field.key === 'projectId') form[field.key] = projectOptions.value.find(item => item.id === state.user.projectId)?.id || projectOptions.value[0]?.id || '';
          else if (field.type === 'moduleSelection') form[field.key] = [];
          else if (field.type === 'month') form[field.key] = serverMonth();
          else if (field.type === 'date' || ['purchaseDate', 'paymentDate', 'scoreDate', 'recordDate'].includes(field.key)) form[field.key] = serverDate();
          else if (['longitude', 'latitude', 'radius'].includes(field.key)) {
            const project = state.data.projects.find(item => item.id === (row?.projectId || state.user.projectId)) || state.data.projects[0];
            form[field.key] = project?.[field.key] ?? undefined;
          } else if (field.type === 'select' && !schema.value.workflow && field.key === 'status') {
            const option = field.options?.[0];
            form[field.key] = typeof option === 'object' ? option.value : option || '';
          } else if (field.type === 'number') form[field.key] = undefined;
          else form[field.key] = '';
        });
      };
      const emptyItem = () => ({ category: '其他', materialName: '', spec: '', unit: '', quantity: undefined, price: undefined });
      const addItem = key => form[key].push(emptyItem());
      const removeItem = (key, index) => { form[key].splice(index, 1); if (!form[key].length) form[key].push(emptyItem()); };
      const itemAmount = line => Math.round(num(line.quantity) * num(line.price) * 100) / 100;
      const itemsTotal = key => (form[key] || []).reduce((sum, line) => sum + itemAmount(line), 0);
      const purchaseChoices = computed(() => (state.data.purchases || []).filter(row => row.receiptStatus === '已收货'
        && (!form.projectId || row.projectId === form.projectId) && num(row.actualAmount) - num(row.paidAmount) > 0.001));
      const settlementTotal = computed(() => (form.purchaseIds || []).reduce((sum, id) => {
        const row = (state.data.purchases || []).find(item => item.id === id);
        return sum + (row ? num(row.actualAmount) - num(row.paidAmount) : 0);
      }, 0));
      watch(() => form.purchaseIds, ids => {
        if (!ids?.length || props.schemaKey !== 'materialPayments') return;
        const first = (state.data.purchases || []).find(row => row.id === ids[0]);
        if (first && !form.projectId) form.projectId = first.projectId;
        if (!dialog.row?.id || !num(form.amount)) form.amount = Math.round(settlementTotal.value * 100) / 100;
      }, { deep: true });

      const onFileChange = (field, event) => {
        const file = event.target.files?.[0];
        delete uploads[field.key];
        form[field.key] = storedAttachmentName(field);
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) { ElMessage.error(`附件 ${file.name} 超过 10MB`); event.target.value = ''; return; }
        uploads[field.key] = file;
        form[field.key] = file.name;
      };
      const readAsDataUrl = file => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('附件读取失败'));
        reader.readAsDataURL(file);
      });
      const save = async submit => {
        try { await formRef.value.validate(); } catch { return; }
        dialog.saving = true;
        try {
          const values = { ...form };
          editableFields.value.forEach(field => {
            if (field.transient || field.readonly) { delete values[field.key]; return; }
            if (field.type === 'number') values[field.key] = values[field.key] == null || values[field.key] === '' ? 0 : Number(values[field.key]);
            if (field.type === 'items') values[field.key] = (values[field.key] || []).filter(line => String(line.materialName || '').trim());
          });
          for (const field of editableFields.value.filter(item => item.type === 'file')) {
            delete values[field.key];
            const file = uploads[field.key];
            if (!file) continue;
            const content = await readAsDataUrl(file);
            if (field.key === 'photos') { values.photoName = file.name; values.photoContent = content; }
            else { values.fileName = file.name; values.fileContent = content; }
          }
          if (props.schemaKey === 'users' && dialog.row && !values.password) delete values.password;
          const editing = Boolean(dialog.row?.id);
          const saved = await api(editing ? `/api/records/${props.schemaKey}/${dialog.row.id}` : `/api/records/${props.schemaKey}/new`, {
            method: editing ? 'PUT' : 'POST', body: JSON.stringify(values)
          });
          dialog.row = saved;
          Object.keys(uploads).forEach(key => delete uploads[key]);
          if (submit) await api(`/api/records/${props.schemaKey}/${saved.id}/submit`, { method: 'POST' });
          await refreshBootstrap();
          ElMessage.success(submit ? '保存成功，已提交审批' : '保存成功');
          closeTab(props.editorTab.key);
        } catch (error) { ElMessage.error(error.message); }
        finally { dialog.saving = false; }
      };

      // ---------- 行操作 ----------
      const viewRecord = row => openDocument('view', props.schemaKey, row, { recordId: row.id, snapshot: schema.value.workflow ? null : row });
      const resetAccountPassword = async row => {
        try {
          const { value } = await ElMessageBox.prompt('请输入至少 6 位的新密码', '重置登录密码', {
            inputType: 'password', inputValidator: value => value?.length >= 6 || '密码至少 6 位'
          });
          await api(`/api/records/users/${encodeURIComponent(row.id)}`, { method: 'PUT', body: JSON.stringify({ password: value }) });
          ElMessage.success('密码已重置');
        } catch (error) { if (error instanceof Error) ElMessage.error(error.message); }
      };
      const downloadFile = row => downloadAttachment(props.schemaKey, row.id, 'file', row.fileName);
      const submitRecord = row => {
        ElMessageBox.confirm('确定提交该记录进入审批流程吗？提交后审批期间不可修改。', '提交确认', { type: 'warning' })
          .then(async () => { await api(`/api/records/${props.schemaKey}/${row.id}/submit`, { method: 'POST' }); await refreshBootstrap(); ElMessage.success('已提交审批'); load(); })
          .catch(() => {});
      };
      const deleteRecord = row => {
        ElMessageBox.confirm('删除后不可恢复，确定删除这条记录吗？', '删除确认', { type: 'error', confirmButtonText: '删除' })
          .then(async () => { await api(`/api/records/${props.schemaKey}/${row.id}`, { method: 'DELETE' }); ElMessage.success('删除成功'); load(); })
          .catch(() => {});
      };
      const receive = row => {
        if (Array.isArray(row.items) && row.items.length) return openDocument('receive', props.schemaKey, row, { recordId: row.id });
        ElMessageBox.prompt('请输入实收数量和实收单价，格式：数量,单价', '采购收货验收', {
          inputValue: `${row.actualQuantity || row.quantity},${row.actualPrice || row.price}`,
          inputPattern: /^\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?\s*$/, inputErrorMessage: '请输入数量,单价'
        }).then(async ({ value }) => {
          const [actualQuantity, actualPrice] = value.split(',').map(Number);
          await api(`/api/records/purchases/${row.id}/receive`, { method: 'POST', body: JSON.stringify({ actualQuantity, actualPrice, receiptRemark: '现场验收入库' }) });
          await refreshBootstrap(); ElMessage.success('收货成功，已生成收货单号'); load();
        }).catch(() => {});
      };
      const repeatPurchase = row => openForm({ ...row, id: undefined, orderNo: '', billNo: '', status: '草稿', receiptStatus: '未收货', actualQuantity: 0, actualPrice: 0, actualAmount: 0, paidAmount: 0 });
      // 结算：把选中的已收货单据带入物资付款新增页。
      const settle = () => {
        const chosen = selected.value.filter(row => row.receiptStatus === '已收货' && num(row.actualAmount) - num(row.paidAmount) > 0.001);
        if (!chosen.length) return ElMessage.warning('请选择已收货且仍有未付余额的收货单');
        if (new Set(chosen.map(row => row.supplierId)).size > 1) return ElMessage.warning('同一付款单只能结算同一供应商的收货单');
        if (!canView('materialPayments')) return ElMessage.warning('没有物资付款模块的权限');
        const dates = chosen.map(row => row.purchaseDate).filter(Boolean).sort();
        openDocument('edit', 'materialPayments', {
          projectId: chosen[0].projectId, supplierId: chosen[0].supplierId, purchaseIds: chosen.map(row => row.id),
          receiptStart: dates[0] || '', receiptEnd: dates[dates.length - 1] || '',
          amount: Math.round(chosen.reduce((sum, row) => sum + num(row.actualAmount) - num(row.paidAmount), 0) * 100) / 100
        });
      };
      const showFlow = async () => {
        try {
          const definitions = await api('/api/workflow-definitions');
          const flow = definitions.find(item => item.module === props.schemaKey) || definitions.find(item => item.flowName?.includes(schema.value.title));
          if (!flow) return ElMessage.info('该模块暂无流程定义');
          flowDialog.name = flow.flowName;
          flowDialog.nodes = [{ nodeName: '发起', assigneeName: '业务发起人', status: '已配置' },
            ...(flow.nodes || []).map(node => ({ nodeName: node.nodeName, assigneeName: node.approverValue, status: '已配置' })),
            { nodeName: '流程完成', status: '已配置' }];
          flowDialog.visible = true;
        } catch (error) { ElMessage.error(error.message); }
      };
      const batchDelete = () => {
        if (!selected.value.length) return ElMessage.warning('请先选择要删除的记录');
        ElMessageBox.confirm(`确定删除选中的 ${selected.value.length} 条记录吗？已审批数据将被跳过。`, '批量删除', { type: 'error' })
          .then(async () => {
            let success = 0, errors = 0;
            for (const row of selected.value) {
              if (['已审批', '待审批', '已签订'].includes(row.status)) continue;
              try { await api(`/api/records/${props.schemaKey}/${row.id}`, { method: 'DELETE' }); success++; } catch { errors++; }
            }
            selected.value = [];
            ElMessage[errors ? 'warning' : 'success'](`删除完成：成功 ${success} 条${errors ? `，失败 ${errors} 条` : ''}`);
            load();
          }).catch(() => {});
      };
      // ---------- 导入导出 Excel ----------
      const exportExcel = async () => {
        try {
          const params = new URLSearchParams({ module: props.schemaKey, page: 1, size: 10000, ...recordParams() });
          const data = schema.value.summary ? { records: await loadSummary() } : await api(`/api/records?${params}`);
          const exportColumns = columns.value.filter(column => column.key !== 'operation');
          const headers = [...(schema.value.idColumn ? [schema.value.idColumn] : []), '序号', ...exportColumns.map(column => column.label)];
          const body = data.records.map((row, index) => [...(schema.value.idColumn ? [row.id] : []), index + 1,
            ...exportColumns.map(column => column.money || sumFields.value.includes(column.key) ? num(row[column.key]) : column.text(row))]);
          const blob = window.WuyeExcel.writeXlsx(schema.value.title, headers, body);
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = `${schema.value.title}.xlsx`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 2000);
          ElMessage.success(`已导出 ${body.length} 条`);
        } catch (error) { ElMessage.error(error.message || '导出失败'); }
      };
      const importExcel = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.xlsx,.csv';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          try {
            const data = await window.WuyeExcel.readSheet(file);
            if (data.length < 2) return ElMessage.warning('文件中没有可导入数据');
            const headers = data[0].map(header => schema.value.fields.find(field => field.label === String(header).trim())?.key || String(header).trim());
            let success = 0, failures = 0;
            for (let i = 1; i < data.length; i++) {
              const record = {};
              headers.forEach((key, index) => { if (key && data[i][index] !== '' && data[i][index] != null) record[key] = data[i][index]; });
              if (!Object.keys(record).length) continue;
              try { await api(`/api/records/${props.schemaKey}/new`, { method: 'POST', body: JSON.stringify(record) }); success++; }
              catch { failures++; }
            }
            ElMessage[failures ? 'warning' : 'success'](`导入完成：成功 ${success} 条，失败 ${failures} 条`);
            load();
          } catch (error) { ElMessage.error(error.message || '导入失败'); }
        };
        input.click();
      };

      if (props.editorTab) initForm(props.editorTab.row);
      else watch(() => props.schemaKey, () => { resetState(); nextTick(load); }, { immediate: true });

      return { state, schema, filters, filterFields, filterOptions, page, size, total, totals, sort, sortOptions, rows, selected, dialog, form, formRef,
        rules, columns, sumFields, summaryMethod, editableFields, formSections, canEdit, canEditRow, projectOptions, showProjectFilter, moduleGroups,
        optionsFor, changeRelation, generatePassword, flowDialog, isAdmin, canView, money, displayText, isStatusValue, statusType, isMoneyField, num,
        load, search, reset, openForm, onFileChange, storedAttachmentName, save, closeTab, viewRecord, resetAccountPassword, downloadFile, submitRecord,
        deleteRecord, receive, repeatPurchase, settle, showFlow, batchDelete, exportExcel, importExcel,
        addItem, removeItem, itemAmount, itemsTotal, purchaseChoices, settlementTotal, projectName, projectBranch, relationName };
    },
    template: `
      <section v-if="!editorTab" class="list-page" v-loading="state.loading">
        <form class="filter-bar" @submit.prevent="search">
          <div v-for="field in filterFields" :key="field.key" class="filter-item">
            <label>{{ field.label }}:</label>
            <el-input v-if="['keyword', 'text'].includes(field.type)" v-model="filters[field.key]" :placeholder="'请输入' + field.label" clearable />
            <el-date-picker v-else-if="field.type === 'month'" v-model="filters[field.key]" type="month" value-format="YYYY-MM" placeholder="选择月份" />
            <el-date-picker v-else-if="field.type === 'dateRange'" v-model="filters[field.key]" type="daterange" value-format="YYYY-MM-DD" start-placeholder="年/月/日" end-placeholder="年/月/日" class="range-picker" />
            <el-select v-else v-model="filters[field.key]" :placeholder="field.any || '请选择'" clearable filterable>
              <el-option v-for="option in filterOptions(field)" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </div>
          <div class="filter-actions">
            <el-button native-type="submit" type="primary"><el-icon><Search /></el-icon>搜索</el-button>
            <el-button @click="reset"><el-icon><RefreshLeft /></el-icon>重置</el-button>
            <el-button v-if="schema.settle" class="outline-dark" @click="settle"><el-icon><Tickets /></el-icon>结算</el-button>
          </div>
        </form>
        <div class="table-toolbar">
          <el-button v-if="canEdit && !schema.editOnly" class="btn-add" @click="openForm(null)"><el-icon><Plus /></el-icon>新增</el-button>
          <el-button v-if="isAdmin() && canEdit && !schema.editOnly" class="btn-delete" @click="batchDelete"><el-icon><Delete /></el-icon>删除</el-button>
          <el-button class="btn-export" @click="exportExcel"><el-icon><Download /></el-icon>导出Excel</el-button>
          <el-button v-if="schema.importable && !schema.summary && canEdit" class="btn-import" @click="importExcel"><el-icon><Upload /></el-icon>导入Excel</el-button>
          <el-button v-if="schema.flowChange" class="outline-dark" @click="showFlow"><el-icon><CircleCheck /></el-icon>流程变更</el-button>
          <span v-if="schema.summary" class="toolbar-note">数据由业务明细自动汇总，不可直接修改</span>
        </div>
        <div class="table-wrap">
          <el-table :data="rows" row-key="id" class="enterprise-table" border height="100%"
            :show-summary="sumFields.length > 0" :summary-method="summaryMethod" @selection-change="selected = $event">
            <el-table-column type="selection" width="46" :selectable="row => !schema.summary" />
            <el-table-column type="index" label="序号" width="70" :index="index => (page - 1) * size + index + 1" />
            <el-table-column v-if="schema.idColumn" prop="id" :label="schema.idColumn" min-width="110"><template #default="{ row }"><el-button link type="primary" @click="viewRecord(row)">{{ row.id }}</el-button></template></el-table-column>
            <el-table-column v-for="column in columns" :key="column.key" :prop="column.key" :label="column.label"
              :min-width="column.width || 140" show-overflow-tooltip>
              <template #default="{ row }">
                <el-button v-if="column.link" link type="primary" class="table-link" @click="viewRecord(row)">{{ column.text(row) }}</el-button>
                <el-tag v-else-if="column.tag && isStatusValue(column.text(row))" :type="statusType(column.text(row))" size="small">{{ column.text(row) }}</el-tag>
                <span v-else-if="column.tag" class="plain-tag">{{ column.text(row) }}</span>
                <span v-else :class="{ money: column.money }">{{ column.text(row) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" fixed="right" :width="schema.viewOnlyAction ? 100 : 190">
              <template #default="{ row }">
                <el-button v-if="schema.viewOnlyAction" link type="primary" @click="viewRecord(row)"><el-icon><InfoFilled /></el-icon>详情</el-button>
                <template v-else>
                  <el-button v-if="canEditRow(row)" link type="primary" @click="openForm(row)"><el-icon><EditPen /></el-icon>编辑</el-button>
                  <el-button v-else link type="primary" @click="viewRecord(row)"><el-icon><View /></el-icon>查看</el-button>
                  <el-button v-if="schema.key === 'purchases' && row.status === '已审批' && row.receiptStatus !== '已收货'" link type="success" @click="receive(row)">收货</el-button>
                  <el-button v-if="schema.key === 'users'" link type="primary" @click="resetAccountPassword(row)">重置密码</el-button>
                  <el-button v-if="schema.workflow && ['草稿','已驳回',undefined,''].includes(row.status)" link type="warning" @click="submitRecord(row)">提交</el-button>
                  <el-button v-if="schema.key === 'library' && row.fileName" link type="success" @click="downloadFile(row)">下载</el-button>
                  <el-button v-if="isAdmin() && canEditRow(row) && !schema.editOnly && !(schema.key === 'users' && row.role === 'ADMIN')" link type="danger" @click="deleteRecord(row)">删除</el-button>
                </template>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <el-alert v-if="schema.summary && schema.summary.sources.some(source => !canView(source))" title="查看此汇总需要源台账的访问权限" type="info" :closable="false" />
        <pager-bar v-model:page="page" v-model:size="size" v-model:sort="sort" :total="total" :sort-options="sortOptions" @change="load" />
        <el-dialog v-model="flowDialog.visible" :title="flowDialog.name" class="diagram-dialog" width="min(620px, calc(100vw - 32px))" top="5vh" append-to-body>
          <approval-diagram :nodes="flowDialog.nodes" />
        </el-dialog>
      </section>

      <article v-else class="workspace-document">
        <el-form ref="formRef" :model="form" :rules="rules" label-width="140px" class="document-body enterprise-form">
          <template v-for="section in formSections" :key="section.title">
            <div class="section-bar">{{ section.title }}</div>
            <div class="enterprise-form-grid">
              <div v-for="field in section.fields" :key="field.key" :class="{ 'full-field': field.full || ['textarea', 'items', 'purchaseMulti', 'moduleSelection'].includes(field.type) }">
                <el-form-item :label="field.label + ':'" :prop="field.key">
                  <!-- 物资清单 -->
                  <div v-if="field.type === 'items'" class="items-editor">
                    <el-table :data="form[field.key]" class="enterprise-table" border>
                      <el-table-column type="index" label="序号" width="70" />
                      <el-table-column label="物资分类" min-width="140"><template #default="{ row }"><el-select v-model="row.category" filterable allow-create><el-option v-for="option in ['米面油','肉蛋禽','蔬菜','食材调料','超市物资','设备设施','其他']" :key="option" :value="option" :label="option" /></el-select></template></el-table-column>
                      <el-table-column label="物资名称" min-width="150"><template #default="{ row }"><el-input v-model="row.materialName" placeholder="请输入" /></template></el-table-column>
                      <el-table-column label="规格型号" min-width="120"><template #default="{ row }"><el-input v-model="row.spec" placeholder="请输入" /></template></el-table-column>
                      <el-table-column label="单位" width="100"><template #default="{ row }"><el-input v-model="row.unit" placeholder="斤/件" /></template></el-table-column>
                      <el-table-column label="采购数量" width="130"><template #default="{ row }"><el-input-number v-model="row.quantity" :min="0" :controls="false" :precision="2" /></template></el-table-column>
                      <el-table-column label="采购单价(元)" width="140"><template #default="{ row }"><el-input-number v-model="row.price" :min="0" :controls="false" :precision="2" /></template></el-table-column>
                      <el-table-column label="金额(元)" width="130"><template #default="{ row }"><span class="money">{{ money(itemAmount(row)) }}</span></template></el-table-column>
                      <el-table-column label="操作" width="80" fixed="right"><template #default="{ $index }"><el-button link type="danger" @click="removeItem(field.key, $index)">删除</el-button></template></el-table-column>
                    </el-table>
                    <div class="items-footer">
                      <el-button class="btn-add" @click="addItem(field.key)"><el-icon><Plus /></el-icon>添加物资</el-button>
                      <span class="items-total">合计：<b class="money">{{ money(itemsTotal(field.key)) }}</b> 元</span>
                    </div>
                  </div>
                  <!-- 结算收货单 -->
                  <div v-else-if="field.type === 'purchaseMulti'" class="settle-field">
                    <el-select v-model="form[field.key]" multiple filterable placeholder="请选择已收货且有未付余额的收货单">
                      <el-option v-for="option in purchaseChoices" :key="option.id" :value="option.id"
                        :label="option.orderNo + '｜' + (relationName('supplier', option.supplierId) || '') + '｜未付 ' + money(num(option.actualAmount) - num(option.paidAmount)) + ' 元'" />
                    </el-select>
                    <span v-if="form[field.key]?.length" class="file-help">已选 {{ form[field.key].length }} 张，未付余额合计 {{ money(settlementTotal) }} 元</span>
                  </div>
                  <el-input v-else-if="field.readonly" :model-value="displayText(dialog.row, field)" readonly />
                  <el-checkbox-group v-else-if="field.type === 'moduleSelection'" v-model="form[field.key]" class="module-permissions">
                    <fieldset v-for="(group, index) in moduleGroups" :key="index" class="module-permission-group">
                      <legend>{{ group.title === '其他模块' && group.items.length === 1 ? group.items[0].title : group.title }}</legend>
                      <el-checkbox v-for="option in group.items" :key="option.key" :value="option.key">{{ option.title }}</el-checkbox>
                    </fieldset>
                  </el-checkbox-group>
                  <el-select v-else-if="['select','project','supplier','employee','account','purchase','organization','role','userAccount'].includes(field.type)" v-model="form[field.key]"
                    :disabled="(field.type === 'project' && !isAdmin() && projectOptions.length <= 1) || (schema.key === 'organizations' && ((field.key === 'type' && !!dialog.row?.id) || (field.key === 'parentId' && form.type === '公司')))"
                    clearable filterable @change="changeRelation(field)">
                    <el-option v-for="option in optionsFor(field, form, true)" :key="option.value" :value="option.value" :label="option.label" />
                  </el-select>
                  <el-input-number v-else-if="field.type === 'number'" v-model="form[field.key]" :min="field.min" :max="field.max" :precision="field.money ? 2 : undefined" :controls="false" />
                  <el-input v-else-if="field.type === 'textarea'" v-model="form[field.key]" type="textarea" :rows="4" />
                  <div v-else-if="field.type === 'password'" class="password-entry">
                    <el-input v-model="form[field.key]" type="password" :placeholder="field.placeholder || '请输入密码'" autocomplete="new-password" show-password />
                    <el-button v-if="schema.key === 'users'" @click="generatePassword">生成随机密码</el-button>
                  </div>
                  <el-date-picker v-else-if="field.type === 'date'" v-model="form[field.key]" type="date" value-format="YYYY-MM-DD" placeholder="年/月/日" />
                  <el-date-picker v-else-if="field.type === 'month'" v-model="form[field.key]" type="month" value-format="YYYY-MM" />
                  <el-date-picker v-else-if="field.type === 'datetime-local'" v-model="form[field.key]" type="datetime" value-format="YYYY-MM-DD HH:mm:00" />
                  <div v-else-if="field.type === 'file'" class="file-field">
                    <input type="file" :aria-label="field.label" @change="event => onFileChange(field, event)" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg">
                    <span class="file-help">{{ field.help || '支持 PDF、Office 文档及图片，单个附件不超过 10MB' }}</span>
                    <span v-if="storedAttachmentName(field)" class="file-current">当前附件：{{ storedAttachmentName(field) }}</span>
                  </div>
                  <el-input v-else v-model="form[field.key]" :placeholder="field.placeholder || '请输入' + field.label" />
                </el-form-item>
              </div>
            </div>
          </template>
        </el-form>
        <footer class="document-footer">
          <el-button type="primary" class="btn-lg" :loading="dialog.saving" @click="save(schema.workflow)">{{ schema.workflow ? '保存并提交' : '保存' }}</el-button>
          <el-button v-if="schema.workflow" class="btn-lg outline-dark" :disabled="dialog.saving" @click="save(false)">保存草稿</el-button>
          <el-button class="btn-back btn-lg" :disabled="dialog.saving" @click="closeTab(editorTab.key)">返回</el-button>
        </footer>
      </article>
    `
  };

  const TodoPage = {
    name: 'TodoPage',
    props: { forcedBox: { type: String, default: 'todo' } },
    setup(props) {
      const box = ref(props.forcedBox === 'todo' ? state.todoBox : props.forcedBox);
      const filters = reactive({ keyword: '', flowName: '', billNo: '', projectId: '', branch: '' });
      const rows = ref([]);
      const page = ref(1), size = ref(20), sort = ref('createdAt:desc');
      const selected = ref([]);
      const availableFlows = ref([]);
      const batchRunning = ref(false);
      const visibleRows = computed(() => {
        const ordered = [...rows.value].sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
        if (sort.value === 'createdAt:asc') ordered.reverse();
        return ordered.slice((page.value - 1) * size.value, page.value * size.value);
      });
      const load = async () => {
        const requestedBox = box.value;
        try {
          const data = await api(`/api/todos?box=${requestedBox}`);
          if (box.value !== requestedBox) return;
          availableFlows.value = [...new Set(data.map(row => row.flowName).filter(Boolean))];
          const keyword = (filters.keyword || '').toLowerCase();
          rows.value = data.filter(row => (!filters.projectId || row.projectId === filters.projectId)
            && (!filters.flowName || row.flowName === filters.flowName)
            && (!filters.billNo || String(row.billNo || '').includes(filters.billNo))
            && (!filters.branch || projectBranch(row.projectId) === filters.branch)
            && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword))));
          page.value = 1;
          selected.value = [];
        } catch (error) { ElMessage.error(error.message); }
      };
      const view = (row, editable = false) => openDocument('view', row.module, row, { recordId: row.recordId, approvalId: row.id, editable });
      // 批量通过 / 批量驳回 / 批量选择性驳回（逐条填写驳回意见）
      const batch = async (action, selective = false) => {
        const tasks = selected.value.filter(row => row.canApprove);
        if (!tasks.length) return ElMessage.warning('请选择您有权审批的待办任务');
        const comments = new Map();
        if (action === 'reject' && selective) {
          for (const row of tasks) {
            try {
              const result = await ElMessageBox.prompt(`请输入 ${row.flowName}（${row.billNo || row.title || ''}）的驳回意见`, '选择性驳回',
                { inputPattern: /\S/, inputErrorMessage: '请填写驳回意见', distinguishCancelAndClose: true });
              comments.set(row.id, result.value);
            } catch (reason) { if (reason === 'cancel') continue; return; }
          }
          if (!comments.size) return;
        } else if (action === 'reject') {
          try {
            const result = await ElMessageBox.prompt('请输入所选单据的驳回意见', '批量驳回', { inputPattern: /\S/, inputErrorMessage: '请填写驳回意见' });
            tasks.forEach(row => comments.set(row.id, result.value));
          } catch { return; }
        } else tasks.forEach(row => comments.set(row.id, '批量通过'));
        batchRunning.value = true;
        let passed = 0, errorMessage = '';
        try {
          for (const row of tasks) {
            if (!comments.has(row.id)) continue;
            try {
              await api(`/api/approvals/${row.id}`, { method: 'POST', body: JSON.stringify({ action, comment: comments.get(row.id) }) });
              passed++;
            } catch (error) { errorMessage ||= error.message; }
          }
          const failed = comments.size - passed;
          if (failed) ElMessage.warning(`成功 ${passed} 条，失败 ${failed} 条。 ${errorMessage}`);
          else ElMessage.success(`已处理 ${passed} 条单据`);
          await refreshBootstrap();
          await load();
        } catch (error) { ElMessage.error(error.message); }
        finally { batchRunning.value = false; }
      };
      const branches = computed(() => branchNames());
      const reset = () => { Object.assign(filters, { keyword: '', flowName: '', billNo: '', projectId: '', branch: '' }); load(); };
      watch(() => props.forcedBox, value => { box.value = value === 'todo' ? state.todoBox : value; load(); }, { immediate: true });
      watch(box, value => { if (props.forcedBox === 'todo') state.todoBox = value; });
      return { state, box, filters, rows, selected, page, size, sort, visibleRows, batchRunning, projectName, projectBranch,
        statusType, availableFlows, branches, load, view, batch, reset };
    },
    template: `
      <section class="list-page todo-page" v-loading="state.loading">
        <el-tabs v-model="box" class="box-tabs" @tab-change="load">
          <el-tab-pane label="待办" name="todo" /><el-tab-pane label="已办" name="done" /><el-tab-pane label="历史" name="history" />
        </el-tabs>
        <form class="filter-bar" @submit.prevent="load">
          <div class="filter-item"><label>关联信息:</label><el-input v-model="filters.keyword" placeholder="请输入关联信息" clearable /></div>
          <div class="filter-item"><label>流程:</label><el-select v-model="filters.flowName" placeholder="请选择流程" clearable filterable><el-option v-for="name in availableFlows" :key="name" :value="name" :label="name" /></el-select></div>
          <div class="filter-item"><label>数据编号:</label><el-input v-model="filters.billNo" placeholder="请输入数据编号" clearable /></div>
          <div class="filter-item"><label>单据上级机构:</label><el-select v-model="filters.branch" placeholder="请选择" clearable><el-option v-for="name in branches" :key="name" :value="name" :label="name" /></el-select></div>
          <div class="filter-item"><label>单据所属机构:</label><el-select v-model="filters.projectId" placeholder="请选择" clearable filterable><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></div>
          <div class="filter-actions">
            <el-button native-type="submit" type="primary"><el-icon><Search /></el-icon>搜索</el-button>
            <el-button @click="reset"><el-icon><RefreshLeft /></el-icon>重置</el-button>
          </div>
        </form>
        <div v-if="box === 'todo'" class="table-toolbar">
          <el-button class="btn-pass" :disabled="batchRunning || !selected.length" @click="batch('pass')"><el-icon><Check /></el-icon>批量通过</el-button>
          <el-button class="btn-reject" :disabled="batchRunning || !selected.length" @click="batch('reject')"><el-icon><Close /></el-icon>批量驳回</el-button>
          <el-button class="btn-reject" :disabled="batchRunning || !selected.length" @click="batch('reject', true)"><el-icon><Close /></el-icon>批量选择性驳回</el-button>
        </div>
        <div class="table-wrap">
          <el-table :data="visibleRows" row-key="id" class="enterprise-table" border height="100%" @selection-change="selected = $event">
            <el-table-column v-if="box === 'todo'" type="selection" width="46" :selectable="row => row.canApprove" />
            <el-table-column type="index" label="序号" width="70" :index="index => (page - 1) * size + index + 1" />
            <el-table-column label="流程名称" min-width="130"><template #default="{ row }"><el-button class="table-link" type="primary" link @click="view(row)">{{ row.flowName }}</el-button></template></el-table-column>
            <el-table-column prop="billNo" label="数据编号" min-width="120" show-overflow-tooltip />
            <el-table-column label="单据上级机构" min-width="140"><template #default="{ row }">{{ projectBranch(row.projectId) || '公司专班' }}</template></el-table-column>
            <el-table-column label="单据所属机构" min-width="140"><template #default="{ row }">{{ projectName(row.projectId) }}</template></el-table-column>
            <el-table-column prop="title" label="标题/备注" min-width="220" show-overflow-tooltip />
            <el-table-column prop="currentNode" label="流程节点" min-width="120" />
            <el-table-column prop="approverName" label="节点审批人" min-width="120" />
            <el-table-column prop="createdAt" label="接收时间" min-width="160" />
            <el-table-column v-if="box !== 'todo'" prop="status" label="状态" width="100"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status }}</el-tag></template></el-table-column>
            <el-table-column label="操作" fixed="right" width="90">
              <template #default="{ row }">
                <el-button v-if="box === 'todo' && row.canApprove" link type="success" @click="view(row, true)"><el-icon><DocumentChecked /></el-icon>审核</el-button>
                <el-button v-else link type="primary" @click="view(row)"><el-icon><View /></el-icon>查看</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <pager-bar v-model:page="page" v-model:size="size" v-model:sort="sort" :total="rows.length"
          sort-placeholder="创建时间倒序" :sort-options="[{ value: 'createdAt:desc', label: '创建时间倒序' }, { value: 'createdAt:asc', label: '创建时间正序' }]" />
      </section>
    `
  };

  const WorkflowPage = {
    setup() {
      const rows = ref([]);
      const selected = ref('');
      const flow = computed(() => rows.value.find(row => row.id === selected.value));
      const nodes = computed(() => [
        { nodeName: '发起', assigneeName: '业务发起人', status: '已配置' },
        ...(flow.value?.nodes || []).map(node => ({
          nodeName: node.nodeName, assigneeName: node.approverValue,
          status: node.timeLimitHours ? `限时 ${node.timeLimitHours} 小时` : '已配置'
        })),
        { nodeName: '流程完成', status: '已配置' }
      ]);
      const load = async () => {
        try {
          rows.value = await api('/api/workflow-definitions');
          selected.value = rows.value[0]?.id || '';
        } catch (error) { ElMessage.error(error.message); }
      };
      onMounted(load);
      return { state, rows, selected, flow, nodes };
    },
    template: `
      <el-card class="page-card" shadow="never" v-loading="state.loading">
        <div class="page-heading"><h2>审批流程图</h2></div>
        <div class="filter-bar definition-filter">
          <label for="flow-definition">流程</label>
          <el-select id="flow-definition" v-model="selected" placeholder="请选择流程" filterable>
            <el-option v-for="item in rows" :key="item.id" :label="item.flowName" :value="item.id" />
          </el-select>
        </div>
        <div v-if="flow" class="workflow-card">
          <approval-diagram :nodes="nodes" />
        </div>
        <el-empty v-else-if="!state.loading" description="暂无流程定义" />
      </el-card>
    `
  };

  const DashboardPage = {
    name: 'DashboardPage',
    props: { scope: { type: String, required: true } },
    setup(props) {
      const currentYear = () => String(new Date().getFullYear());
      const filters = reactive({ year: currentYear(), branch: '', projectId: '', mode: '' });
      const branches = computed(() => (state.data.organizations || []).filter(row => row.type === '分公司'));
      const data = ref({});
      const title = computed(() => ({ company: '公司看板', branch: '分公司看板', project: '项目看板' }[props.scope]));
      const projects = computed(() => {
        const scope = state.data.moduleProjects?.[`${props.scope}Dashboard`];
        return (state.data.projects || []).filter(project => !scope || scope.includes(project.id));
      });
      const load = async () => {
        try {
          if (props.scope === 'project' && !filters.projectId) filters.projectId = projects.value[0]?.id || '';
          const params = new URLSearchParams({ ...filters, scope: props.scope });
          data.value = await api(`/api/dashboard?${params}`);
        } catch (error) { ElMessage.error(error.message); }
      };
      const heroValue = computed(() => {
        const item = data.value;
        return num(item.propertySaving) + num(item.subcontractCollected) + num(item.ciSaving) + num(item.securitySaving);
      });
      const trendOption = computed(() => ({
        grid: { left: 58, right: 22, top: 45, bottom: 34 },
        tooltip: { trigger: 'axis', valueFormatter: value => `${money(value)} 元` },
        legend: { data: ['收入', '成本', '利润'], right: 0, top: 0, textStyle: { color: '#64748b', fontSize: 11 } },
        xAxis: { type: 'category', data: (data.value.trend || []).map(item => item.month), axisLine: { lineStyle: { color: '#cbd5e1' } } },
        yAxis: { type: 'value', axisLabel: { color: '#7a869a' }, splitLine: { lineStyle: { color: '#e2e8f0' } } },
        series: [
          { name: '收入', type: 'line', smooth: true, symbolSize: 7, lineStyle: { width: 3, color: '#2a90db' }, itemStyle: { color: '#2a90db' }, areaStyle: { color: 'rgba(42,144,219,.12)' }, data: (data.value.trend || []).map(item => item.income) },
          { name: '成本', type: 'line', smooth: true, symbolSize: 7, lineStyle: { width: 3, color: '#e6a348' }, itemStyle: { color: '#e6a348' }, data: (data.value.trend || []).map(item => item.cost) },
          { name: '利润', type: 'line', smooth: true, symbolSize: 7, lineStyle: { width: 3, color: '#21a675' }, itemStyle: { color: '#21a675' }, data: (data.value.trend || []).map(item => item.profit) }
        ]
      }));
      const doughnutOption = items => ({
        tooltip: { trigger: 'item', formatter: item => `${esc(item.name)}<br/>${money(item.value)} 元（${item.percent}%）` },
        legend: { type: 'scroll', bottom: 0, textStyle: { color: '#526782', fontSize: 12 } },
        series: [{
          type: 'pie', radius: ['54%', '76%'], center: ['50%', '45%'],
          itemStyle: { borderColor: '#fff', borderWidth: 2 },
          label: { show: false }, stillShowZeroSum: false, data: items || [],
          color: ['#2463c9', '#4ca198', '#cc923b', '#8192be', '#6b7790']
        }]
      });
      const pieOption = computed(() => doughnutOption(data.value.business));
      const feeOption = computed(() => doughnutOption(data.value.subcontractCollections));
      const rankOption = computed(() => {
        const projects = (data.value.projects || []).slice(0, 10).reverse();
        return {
          grid: { left: 130, right: 28, top: 20, bottom: 30 },
          tooltip: { trigger: 'axis', valueFormatter: value => `${money(value)} 元` },
          xAxis: { type: 'value', axisLabel: { color: '#7a869a' }, splitLine: { lineStyle: { color: '#e2e8f0' } } },
          yAxis: { type: 'category', data: projects.map(item => item.name), axisLabel: { color: '#64748b', width: 120, overflow: 'truncate' } },
          series: [{ type: 'bar', barWidth: 14, itemStyle: { color: '#2a90db', borderRadius: 8 }, data: projects.map(item => item.profit) }]
        };
      });
      const reset = () => {
        filters.year = currentYear();
        filters.branch = '';
        filters.projectId = props.scope === 'project' ? (projects.value[0]?.id || '') : '';
        filters.mode = '';
        load();
      };
      watch(() => props.scope, reset, { immediate: true });
      return { state, filters, branches, projects, data, title, heroValue, trendOption, pieOption, feeOption, rankOption, money, load, reset, num };
    },
    template: `
      <el-card class="page-card dashboard-page" shadow="never" v-loading="state.loading">
        <div class="page-heading"><h2>{{ title }}</h2></div>
        <el-form inline class="dashboard-filter" @submit.prevent="load">
          <el-form-item label="分公司"><el-select v-model="filters.branch" placeholder="请选择" clearable style="width:170px"><el-option v-for="branch in branches" :key="branch.id" :value="branch.name" :label="branch.name" /></el-select></el-form-item>
          <el-form-item label="项目"><el-select v-model="filters.projectId" placeholder="请选择" clearable filterable style="width:210px"><el-option v-for="project in projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item label="模式"><el-select v-model="filters.mode" placeholder="请选择模式" clearable style="width:130px"><el-option value="新模式" label="新模式" /><el-option value="老模式" label="老模式" /></el-select></el-form-item>
          <el-form-item label="年度"><el-date-picker v-model="filters.year" type="year" value-format="YYYY" placeholder="选择年度" style="width:125px" /></el-form-item>
          <el-form-item><el-button @click="reset">重置</el-button><el-button type="primary" @click="load">搜索</el-button></el-form-item>
        </el-form>
        <div class="hero-card">
          <div><span>累计创效总额</span><strong>{{ money(heroValue) }}<small> 元</small></strong></div>
          <div><span>项目数量</span><strong>{{ data.projectCount || 0 }}</strong></div>
          <div><span>共管账户余额</span><strong>{{ money(data.accountBalance || 0) }}<small> 元</small></strong></div>
        </div>
        <div class="dashboard-grid">
          <div class="metric-card orange"><div class="card-title">物业运营创效</div><div class="card-value">{{ money(data.propertySaving || 0) }}<small> 元</small></div><div class="mini-list"><div><span>我方可分配利润</span><b>{{ money(data.profit || 0) }}</b></div><div><span>管理人员工资降本</span><b>{{ money(data.managementSaving || 0) }}</b></div></div></div>
          <div class="metric-card teal"><div class="card-title">分包费用累计收取</div><div class="card-value">{{ money(data.subcontractCollected || 0) }}<small> 元</small></div><div class="mini-list"><div v-for="item in data.subcontractCollections || []" :key="item.name"><span>{{ item.name }}</span><b>{{ money(item.value) }}</b></div></div></div>
          <div class="metric-card purple"><div class="card-title">降本创效管理</div><div class="card-value">{{ money(num(data.ciSaving) + num(data.securitySaving)) }}<small> 元</small></div><div class="mini-list"><div><span>CI降本创效</span><b>{{ money(data.ciSaving || 0) }}</b></div><div><span>安保降本创效</span><b>{{ money(data.securitySaving || 0) }}</b></div></div></div>
        </div>
        <div class="chart-grid">
          <el-card class="chart-card" shadow="never"><div class="chart-title"><h3>月度收入、成本与利润趋势</h3></div><chart-box :option="trendOption" :height="310" /></el-card>
          <el-card class="chart-card" shadow="never"><div class="chart-title"><h3>业务板块收入贡献</h3></div><chart-box :option="pieOption" :height="310" /></el-card>
          <el-card class="chart-card" shadow="never"><div class="chart-title"><h3>分包费用累计收缴</h3></div><chart-box :option="feeOption" :height="290" /></el-card>
          <el-card class="chart-card" shadow="never"><div class="chart-title"><h3>项目运营利润排行</h3></div><chart-box :option="rankOption" :height="290" /></el-card>
          <el-card class="chart-card full" shadow="never">
            <div class="chart-title"><h3>项目运营明细</h3></div>
            <el-table :data="data.projects || []" class="enterprise-table" border>
              <el-table-column type="index" label="排名" width="70" />
              <el-table-column prop="name" label="项目名称" min-width="210" show-overflow-tooltip />
              <el-table-column prop="branch" label="所属分公司" min-width="130" />
              <el-table-column prop="income" label="运营收入" min-width="130"><template #default="{ row }">{{ money(row.income) }}</template></el-table-column>
              <el-table-column prop="cost" label="运营成本" min-width="130"><template #default="{ row }">{{ money(row.cost) }}</template></el-table-column>
              <el-table-column prop="profit" label="运营利润" min-width="130"><template #default="{ row }"><span :class="num(row.profit) < 0 ? 'negative' : 'positive'">{{ money(row.profit) }}</span></template></el-table-column>
              <el-table-column label="利润率" width="100"><template #default="{ row }">{{ num(row.income) ? ((num(row.profit) / num(row.income)) * 100).toFixed(2) : '0.00' }}%</template></el-table-column>
            </el-table>
          </el-card>
        </div>
      </el-card>
    `
  };

  const Root = {
    name: 'WuyeApp',
    setup() {
      const loginFormRef = ref(null);
      const login = reactive({ username: '', password: '', captcha: '', error: '', loading: false });
      const passwordForm = reactive({ oldPassword: '', newPassword: '', confirmPassword: '' });
      const passwordRef = ref(null);
      const filteredMenus = computed(() => visibleMenus());
      const currentTab = computed(() => state.tabs.find(tab => tab.key === state.active));
      const editorTabs = computed(() => state.tabs.filter(tab => tab.kind === 'edit'));
      const pageContent = ref(null);
      watch(() => state.active, () => { if (pageContent.value) pageContent.value.scrollTop = 0; }, { flush: 'post' });
      const pageMeta = computed(() => ({ schema: C.schemas[state.active], menu: findMenu(state.active) }));
      const dashboardScopes = { companyDashboard: 'company', branchDashboard: 'branch', projectDashboard: 'project' };
      const refreshAll = async () => {
        await refreshBootstrap();
        state.tabs = [{ key: 'todo', title: '待办中心' }];
        state.active = 'todo';
      };
      const submitLogin = async () => {
        if (login.loading) return;
        login.error = '';
        if (!login.username.trim() || !login.password || !login.captcha) {
          login.error = '请填写账号、密码和验证码';
          return;
        }
        login.loading = true;
        try {
          const result = await api('/api/login', {
            method: 'POST',
            body: JSON.stringify({ username: login.username, password: login.password, captcha: login.captcha, captchaId: state.captcha?.id })
          });
          state.token = result.token;
          sessionStorage.setItem('wuye_token', result.token);
          await refreshAll();
          ElMessage.success('登录成功');
        } catch (error) { login.error = error.message; login.captcha = ''; refreshCaptcha(); }
        finally { login.loading = false; }
      };
      const reloadCaptcha = () => { login.captcha = ''; refreshCaptcha(); };
      const changePassword = async () => {
        await passwordRef.value.validate();
        if (passwordForm.newPassword !== passwordForm.confirmPassword) throw new Error('两次输入的新密码不一致');
        await api('/api/password', { method: 'POST', body: JSON.stringify({ oldPassword: passwordForm.oldPassword, newPassword: passwordForm.newPassword }) });
        state.passwordDialog = false;
        ElMessage.success('密码修改成功，下次登录请使用新密码');
      };
      const openPasswordDialog = () => { state.passwordDialog = true; };
      const logout = async () => { try { await api('/api/logout', { method: 'POST' }); } catch {} showLogin(); };
      const forgot = () => ElMessageBox.alert('请联系公司物业专班管理员核实身份后重置密码。系统不会通过短信或邮件发送您的现有密码。', '找回密码', { confirmButtonText: '我知道了' });
      onMounted(async () => {
        if (state.token) {
          try { await refreshBootstrap(); } catch { showLogin(); }
        } else refreshCaptcha();
      });
      const accountDialog = ref(false);
      const accountInfo = computed(() => {
        const user = state.user || {};
        return [
          { label: '姓名', value: user.name },
          { label: '用户名', value: user.username },
          { label: '所属组织', value: user.organizationId ? relationName('organization', user.organizationId) : '系统管理员' },
          { label: '手机号', value: user.phone || '—' },
          { label: '角色', value: user.role === 'ADMIN' ? '系统管理员' : (user.roleName || '业务用户') }
        ];
      });
      const tabsRef = ref(null);
      const scrollTabs = step => { if (tabsRef.value) tabsRef.value.scrollBy({ left: step, behavior: 'smooth' }); };
      return {
        state, login, loginFormRef, submitLogin, reloadCaptcha, filteredMenus, currentTab, editorTabs, pageMeta, pageContent,
        dashboardScopes, passwordForm, passwordRef, changePassword, openPasswordDialog, logout, forgot,
        openPage, closeTab, closeOtherTabs, iconComponent, serverDate, isAdmin, relationName, num,
        accountDialog, accountInfo, tabsRef, scrollTabs
      };
    },
    template: `
      <section v-if="!state.user" class="login-page">
        <h1 class="login-brand">项目物业管理系统</h1>
        <div class="login-card">
          <h2>欢迎登录</h2>
          <form @submit.prevent="submitLogin">
            <label class="login-label" for="login-user">用户名/手机号</label>
            <el-input id="login-user" v-model="login.username" placeholder="请输入用户名或手机号" autocomplete="username" />
            <label class="login-label" for="login-pass">密码</label>
            <el-input id="login-pass" v-model="login.password" type="password" placeholder="请输入密码" autocomplete="current-password" show-password />
            <label class="login-label" for="login-captcha">验证码</label>
            <div class="captcha-row">
              <el-input id="login-captcha" v-model="login.captcha" placeholder="请输入验证码" maxlength="4" />
              <button type="button" class="captcha-image" aria-label="刷新验证码" title="点击刷新验证码" @click="reloadCaptcha" v-html="state.captcha?.svg || ''"></button>
            </div>
            <p v-if="login.error" role="alert" class="login-error">{{ login.error }}</p>
            <el-button class="login-button" native-type="submit" type="primary" :loading="login.loading">登录</el-button>
            <button type="button" class="forgot" @click="forgot">忘记密码?</button>
          </form>
        </div>
        <p class="login-version">Version 1.0.1</p>
      </section>

      <div v-else class="app-shell">
        <header class="app-header">
          <div class="header-left">
            <button class="icon-button" type="button" aria-label="展开或收起导航" :aria-expanded="!state.collapsed" @click="state.collapsed = !state.collapsed"><el-icon><Expand /></el-icon></button>
            <div class="brand"><el-icon class="brand-mark"><Setting /></el-icon><strong>项目物业管理系统</strong></div>
          </div>
          <div class="header-actions">
            <el-badge :value="state.data.unread || 0" :hidden="!state.data.unread">
              <button class="header-link" type="button" @click="openPage('todo')"><el-icon><Bell /></el-icon><span>消息</span></button>
            </el-badge>
            <el-dropdown>
              <button class="user-chip" type="button"><el-icon><User /></el-icon><span>{{ state.user.name }}@{{ state.user.username }}</span><el-icon class="chip-caret"><ArrowUp /></el-icon></button>
              <template #dropdown>
                <el-dropdown-menu class="account-menu">
                  <el-dropdown-item @click="accountDialog = true"><el-icon><User /></el-icon>账户信息</el-dropdown-item>
                  <el-dropdown-item @click="openPasswordDialog"><el-icon><Key /></el-icon>修改密码</el-dropdown-item>
                  <el-dropdown-item @click="logout"><el-icon><SwitchButton /></el-icon>退出</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </header>
        <div class="app-body">
          <button v-if="!state.collapsed" class="navigation-scrim" aria-label="关闭导航" @click="state.collapsed = true"></button>
          <aside v-show="!state.collapsed" class="sidebar">
            <el-menu class="main-menu" :default-active="currentTab?.returnTo || state.active" unique-opened @select="openPage">
              <nav-item v-for="entry in filteredMenus" :key="entry.key || entry.title" :entry="entry" />
            </el-menu>
          </aside>
          <main class="main-area">
            <div class="workspace-tabs-wrap">
              <button class="tab-arrow" type="button" aria-label="左移" @click="scrollTabs(-240)"><el-icon><ArrowLeftBold /></el-icon></button>
              <div ref="tabsRef" class="workspace-tabs">
                <button v-for="tab in state.tabs" :key="tab.key" type="button" class="workspace-tab" :class="{ active: state.active === tab.key }" @click="state.active = tab.key">
                  <span>{{ tab.title }}</span>
                  <el-icon v-if="tab.key !== 'todo'" class="tab-close" @click.stop="closeTab(tab.key)"><Close /></el-icon>
                </button>
              </div>
              <button class="tab-arrow" type="button" aria-label="右移" @click="scrollTabs(240)"><el-icon><ArrowRightBold /></el-icon></button>
              <el-dropdown trigger="click">
                <button class="tab-arrow" type="button" aria-label="标签页操作"><el-icon><MoreFilled /></el-icon></button>
                <template #dropdown><el-dropdown-menu><el-dropdown-item @click="closeOtherTabs">关闭其他标签页</el-dropdown-item></el-dropdown-menu></template>
              </el-dropdown>
            </div>
            <div ref="pageContent" class="page-content">
              <generic-list v-for="tab in editorTabs" v-show="state.active === tab.key" :key="tab.key" :schema-key="tab.module" :editor-tab="tab" />
              <workflow-detail v-if="currentTab?.kind === 'view'" :key="currentTab.key" :module="currentTab.module" :record-id="currentTab.recordId" :approval-id="currentTab.approvalId" :snapshot="currentTab.snapshot" :editable="currentTab.editable" @close="closeTab(currentTab.key)" />
              <generic-list v-else-if="pageMeta.schema" :key="state.active" :schema-key="state.active" />
              <dashboard-page v-else-if="dashboardScopes[state.active]" :key="state.active" :scope="dashboardScopes[state.active]" />
              <todo-page v-else-if="state.active === 'todo'" :forced-box="'todo'" />
              <todo-page v-else-if="state.active === 'approvalRecords'" :forced-box="'history'" />
              <workflow-page v-else-if="state.active === 'workflowFlow'" />
              <el-empty v-else-if="currentTab?.kind !== 'edit'" description="页面不存在" />
            </div>
          </main>
        </div>
        <el-dialog v-model="accountDialog" title="账户信息" width="460px">
          <div class="account-grid"><template v-for="item in accountInfo" :key="item.label"><span>{{ item.label }}</span><strong>{{ item.value }}</strong></template></div>
          <template #footer><el-button type="primary" @click="accountDialog = false">关闭</el-button></template>
        </el-dialog>
        <el-dialog v-model="state.passwordDialog" title="修改密码" width="520px">
          <el-form ref="passwordRef" :model="passwordForm" label-width="100px">
            <el-form-item label="当前密码" required><el-input v-model="passwordForm.oldPassword" type="password" show-password autocomplete="current-password" /></el-form-item>
            <el-form-item label="新密码" required><el-input v-model="passwordForm.newPassword" type="password" show-password autocomplete="new-password" /></el-form-item>
            <el-form-item label="确认新密码" required><el-input v-model="passwordForm.confirmPassword" type="password" show-password autocomplete="new-password" /></el-form-item>
          </el-form>
          <template #footer><el-button @click="state.passwordDialog = false">取消</el-button><el-button type="primary" @click="changePassword">确认修改</el-button></template>
        </el-dialog>
      </div>
    `
  };


  const app = createApp(Root);
  app.use(ElementPlus, { locale: ElementPlusLocaleZhCn, zIndex: 3000 });
  for (const [name, component] of Object.entries(ElementPlusIconsVue)) app.component(name, component);
  app.component('chart-box', ChartBox);
  app.component('pager-bar', PagerBar);
  app.component('nav-item', NavItem);
  app.component('workflow-detail', WorkflowDetail);
  app.component('approval-diagram', ApprovalDiagram);
  app.component('generic-list', GenericList);
  app.component('todo-page', TodoPage);
  app.component('workflow-page', WorkflowPage);
  app.component('dashboard-page', DashboardPage);
  document.addEventListener('DOMContentLoaded', () => app.mount('#app'));
})();

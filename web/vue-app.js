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
    todo: 'List', dashboard: 'DataAnalysis', quality: 'Medal', project: 'OfficeBuilding', resource: 'Goods',
    plan: 'Notebook', people: 'UserFilled', attendance: 'Calendar', assessment: 'Trophy', operation: 'Shop',
    summary: 'PieChart', account: 'Wallet', purchase: 'ShoppingCart', money: 'Money', revenue: 'TrendCharts',
    receivable: 'CreditCard', subcontract: 'Box', ci: 'DataLine', security: 'Lock', contract: 'Document',
    library: 'Files', system: 'Setting', users: 'Avatar', permission: 'Key', workflow: 'Connection'
  };
  const iconComponent = name => iconMap[name] || 'Document';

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
          Vue.h(Vue.resolveComponent(iconComponent(props.entry.icon)), { style: { width: '15px', height: '15px' } }),
          Vue.h('span', { class: 'menu-label' }, props.entry.title)
        ],
        default: () => props.entry.children.map(child => Vue.h(NavItem, { entry: child }))
      }) : Vue.h(Vue.resolveComponent('el-menu-item'), { index: props.entry.key }, () => [
        Vue.h(Vue.resolveComponent(iconComponent(props.entry.icon)), { style: { width: '15px', height: '15px' } }),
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
      const fields = computed(() => schema.value.fields.filter(field => field.type !== 'password' && field.type !== 'file'));
      const attachmentNames = computed(() => [record.value.fileName, record.value.photoName].filter(Boolean));
      const purchase = computed(() => {
        if (props.module === 'purchases') return record.value;
        if (props.module === 'materialPayments') return state.data.purchases?.find(row => row.id === record.value.purchaseId);
        return null;
      });
      const load = async () => {
        if (props.snapshot) return;
        loading.value = true;
        const params = new URLSearchParams({ module: props.module, recordId: props.recordId });
        if (props.approvalId) params.set('approvalId', props.approvalId);
        try { detail.value = await api(`/api/workflow-detail?${params}`); }
        catch (error) { ElMessage.error(error.message); }
        finally { loading.value = false; }
      };
      const taskRows = computed(() => {
        const tasks = detail.value.tasks || [];
        if (tasks.length) return tasks;
        return [
          { nodeOrder: 0, nodeName: '发起', assigneeName: record.value.createdName || detail.value.instance?.initiatorName || '', receivedAt: record.value.createdAt || '', approvedByName: record.value.createdName || '', approvedAt: record.value.createdAt || '', status: record.value.createdAt ? '已通过' : '未开始', comment: '保存草稿' },
          ...(detail.value.nodes || []).map(node => ({ nodeOrder: node.order, nodeName: node.name, status: '未开始' }))
        ];
      });
      const diagramNodes = computed(() => detail.value.instance?.status === '已通过'
        ? [...taskRows.value, { nodeName: '流程完成', status: '已通过' }]
        : taskRows.value);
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
      const close = () => emit('close');
      onMounted(load);
      return { flowVisible, loading, acting, detail, comment, schema, record, documentStatus, fields, attachmentNames, purchase, taskRows, diagramNodes, review, print, close, displayText, money, statusType };
    },
    template: `
      <article class="workspace-document" v-loading="loading">
        <header class="document-header">
          <el-button text class="back-button" @click="close"><el-icon><ArrowLeft /></el-icon>返回</el-button>
          <div><h2>{{ editable ? '审核' : '查看' }}{{ schema.title }}</h2><span v-if="record.billNo || record.orderNo" class="document-number">{{ record.billNo || record.orderNo }}</span></div>
          <el-tag v-if="documentStatus" :type="statusType(documentStatus)" effect="light">{{ documentStatus }}</el-tag>
          <el-button class="document-print" @click="print" :disabled="!record.id"><el-icon><Printer /></el-icon>打印</el-button>
        </header>
        <div v-if="record.id" class="workflow-print-area document-body">
          <div class="workflow-section-title">业务信息</div>
          <div class="detail-grid">
            <div v-for="field in fields" :key="field.key" class="detail-item" :class="{ 'full-field': field.full || field.type === 'textarea' }">
              <label>{{ field.label }}</label><span>{{ displayText(record, field) }}</span>
            </div>
            <div v-if="attachmentNames.length" class="detail-item full-field"><label>附件</label><span>{{ attachmentNames.join('、') }}</span></div>
          </div>
          <template v-if="purchase">
            <div class="workflow-section-title">{{ module === 'purchases' ? '采购清单' : '关联采购与收货明细' }}</div>
            <div class="document-table-scroll"><table class="purchase-lines">
              <thead><tr><th>序号</th><th>采购分类</th><th>物资名称</th><th>单位</th><th>采购数量</th><th>采购单价</th><th>实收数量</th><th>实收单价</th><th>实收金额</th></tr></thead>
              <tbody><tr><td>1</td><td>{{ purchase.category || '—' }}</td><td>{{ purchase.materialName || '—' }}</td><td>{{ purchase.unit || '—' }}</td><td>{{ purchase.quantity ?? '—' }}</td><td>{{ purchase.price == null ? '—' : money(purchase.price) }}</td><td>{{ purchase.receiptStatus === '已收货' ? purchase.actualQuantity : '—' }}</td><td>{{ purchase.receiptStatus === '已收货' ? money(purchase.actualPrice) : '—' }}</td><td>{{ purchase.receiptStatus === '已收货' ? money(purchase.actualAmount) : '—' }}</td></tr><tr v-if="purchase.receiptStatus === '已收货'" class="total-row"><td colspan="8">实收合计</td><td>{{ money(purchase.actualAmount) }}</td></tr></tbody>
            </table></div>
          </template>
          <template v-if="module === 'purchases'">
            <div class="workflow-section-title">收货及附件</div>
            <div class="receipt-grid"><div><label>收货状态</label><el-tag :type="record.receiptStatus === '已收货' ? 'success' : 'warning'" size="small">{{ record.receiptStatus || '未收货' }}</el-tag></div><div><label>收货单号</label><span>{{ record.receiptNo || '—' }}</span></div><div><label>验收备注</label><span>{{ record.receiptRemark || '—' }}</span></div><div><label>附件</label><span>{{ record.fileName || record.photoName || '暂无附件' }}</span></div></div>
          </template>
          <template v-if="!snapshot">
          <div class="workflow-section-title approval-title">审批记录<el-button class="flow-button" @click="flowVisible = true"><el-icon><Share /></el-icon>查看流程图</el-button></div>
          <el-table :data="taskRows" class="enterprise-table approval-table" border aria-label="审批记录">
            <el-table-column type="index" label="序号" width="62" />
            <el-table-column prop="nodeName" label="流程节点" min-width="155" />
            <el-table-column label="节点审批人" min-width="105"><template #default="{ row }">{{ row.assigneeName || '待分配' }}</template></el-table-column>
            <el-table-column prop="receivedAt" label="接收时间" min-width="155"><template #default="{ row }">{{ row.receivedAt || '—' }}</template></el-table-column>
            <el-table-column label="实际审批人" min-width="105"><template #default="{ row }">{{ row.approvedByName || '—' }}</template></el-table-column>
            <el-table-column prop="approvedAt" label="审批时间" min-width="155"><template #default="{ row }">{{ row.approvedAt || '—' }}</template></el-table-column>
            <el-table-column prop="comment" label="审批意见" min-width="150" show-overflow-tooltip><template #default="{ row }">{{ row.comment || '—' }}</template></el-table-column>
            <el-table-column label="审批状态" width="95"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status }}</el-tag></template></el-table-column>
          </el-table>
          <el-form v-if="editable" class="approval-comment-form"><el-form-item label="审批意见"><el-input v-model="comment" type="textarea" :rows="3" placeholder="请输入审批意见，驳回时必填" /></el-form-item></el-form>
          </template>
        </div>
        <el-empty v-else-if="!loading" description="无法读取该单据" />
        <footer v-if="editable && record.id" class="document-footer">
          <el-button @click="close">返回</el-button>
          <el-button type="danger" plain :disabled="acting" @click="review('reject')">驳回</el-button>
          <el-button type="primary" :loading="acting" @click="review('pass')">通过</el-button>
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
      const page = ref(1), size = ref(20), total = ref(0), rows = ref([]);
      const selected = ref([]);
      const dialog = reactive({ saving: false, row: null });
      const form = reactive({});
      const uploads = reactive({});
      const formRef = ref(null);
      const adminForm = computed(() => ['organizations', 'projects', 'users', 'roles', 'positions', 'permissionSettings', 'workflowNodes'].includes(schema.value.key));
      const canEdit = computed(() => !schema.value.readonly && !schema.value.summary && (!schema.value.adminWrite || isAdmin()));
      const projectOptions = computed(() => (state.data.projects || []).filter(project => {
        const scope = state.data.moduleProjects?.[props.schemaKey];
        return !scope || scope.includes(project.id);
      }));
      const listFields = computed(() => schema.value.fields.filter(field => field.list !== false && !['textarea', 'file', 'password'].includes(field.type)).slice(0, 13));
      const editableFields = computed(() => {
        const fields = schema.value.fields.filter(field => !field.auto && (!field.readonly || schema.value.editOnly));
        if (!isAdmin() && schema.value.noProject && !schema.value.readonly && !schema.value.adminWrite && !schema.value.summary && projectOptions.value.length > 1) {
          return [C.project(), ...fields];
        }
        return fields;
      });
      const hasStatusColumn = computed(() => Boolean(schema.value.workflow) && !listFields.value.some(field => field.key === 'status'));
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
      const changeRelation = field => {
        if (props.schemaKey === 'organizations' && field.key === 'type') form.parentId = '';
        if (props.schemaKey !== 'positions') return;
        if (field.key === 'organizationType') form.organizationId = '';
        if (['organizationType', 'organizationId'].includes(field.key)) {
          form.roleId = '';
          form.userId = '';
        }
      };
      const generatePassword = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        form.password = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
      };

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

      const resetState = () => {
        Object.keys(filters).forEach(key => delete filters[key]);
        Object.assign(filters, { keyword: '', projectId: '', status: '', month: '' });
        page.value = 1; selected.value = [];
      };
      const recordParams = () => Object.fromEntries(Object.entries(filters).filter(([, value]) => value != null && value !== ''));

      const monthOf = row => String(row.month || row.date || row.period || row.paymentDate || row.createdAt || '').slice(0, 7);
      const loadSummarySource = async source => {
        const pageSize = 10000;
        const records = [];
        let page = 1;
        let total;
        do {
          const result = await api(`/api/records?module=${encodeURIComponent(source)}&page=${page}&size=${pageSize}`);
          records.push(...result.records);
          total ??= result.total;
          if (result.records.length < pageSize) break;
          page++;
        } while (records.length < total);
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
            if (schema.value.summary.sources.some(source => !canView(source))) {
              rows.value = [];
              total.value = 0;
              return;
            }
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
            const data = await api(`/api/records?${params}`);
            rows.value = data.records;
            total.value = data.total;
          }
        } catch (error) {
          rows.value = [];
          total.value = 0;
          ElMessage.error(error.message);
        }
      };
      const reset = () => { resetState(); load(); };
      const search = () => { page.value = 1; load(); };

      const openForm = row => openDocument('edit', props.schemaKey, row);
      const storedAttachmentName = field => dialog.row?.[field.key === 'photos' ? 'photoName' : 'fileName'] || '';
      const initForm = row => {
        dialog.row = row || null;
        Object.keys(form).forEach(key => delete form[key]);
        Object.keys(uploads).forEach(key => delete uploads[key]);
        editableFields.value.forEach(field => {
          const value = row?.[field.key];
          if (field.type === 'file') form[field.key] = storedAttachmentName(field);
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
      const onFileChange = (field, event) => {
        const file = event.target.files?.[0];
        delete uploads[field.key];
        form[field.key] = storedAttachmentName(field);
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) {
          ElMessage.error(`附件 ${file.name} 超过 10MB`);
          event.target.value = '';
          return;
        }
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
        try {
          await formRef.value.validate();
        } catch { return; }
        dialog.saving = true;
        try {
          const values = { ...form };
          editableFields.value.forEach(field => {
            if (field.transient || field.readonly) { delete values[field.key]; return; }
            if (field.type === 'number') values[field.key] = values[field.key] == null || values[field.key] === '' ? 0 : Number(values[field.key]);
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
      const downloadFile = async row => {
        try {
          const file = await api(`/api/file?id=${encodeURIComponent(row.id)}`, { responseType: 'blob' });
          const url = URL.createObjectURL(file);
          const link = document.createElement('a');
          link.href = url;
          link.download = row.fileName;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) { ElMessage.error(error.message); }
      };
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
        ElMessageBox.prompt('请输入实收数量和实收单价，格式：数量,单价', '采购收货验收', {
          inputValue: `${row.actualQuantity || row.quantity},${row.actualPrice || row.price}`,
          inputPattern: /^\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?\s*$/,
          inputErrorMessage: '请输入数量,单价'
        }).then(async ({ value }) => {
          const [actualQuantity, actualPrice] = value.split(',').map(Number);
          await api(`/api/records/purchases/${row.id}/receive`, { method: 'POST', body: JSON.stringify({ actualQuantity, actualPrice, receiptRemark: '现场验收入库' }) });
          await refreshBootstrap(); ElMessage.success('收货成功，已生成收货单号'); load();
        }).catch(() => {});
      };
      const repeatPurchase = row => openForm({ ...row, id: undefined, orderNo: '', billNo: '', status: '草稿', receiptStatus: '未收货', actualQuantity: 0, actualPrice: 0, actualAmount: 0, paidAmount: 0 });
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
      const exportCsv = async () => {
        try {
          const params = new URLSearchParams({ module: props.schemaKey, ...recordParams() });
          const response = await axios.get(`/api/export?${params}`, { headers: { Authorization: `Bearer ${state.token}` }, responseType: 'blob' });
          const link = document.createElement('a');
          link.href = URL.createObjectURL(response.data);
          link.download = `${schema.value.title}.csv`;
          link.click();
          ElMessage.success('导出成功');
        } catch (error) { ElMessage.error('导出失败'); }
      };
      const parseCsv = text => {
        const result = []; let row = [], value = '', quoted = false;
        for (let i = 0; i < text.length; i++) {
          const char = text[i];
          if (char === '"') { if (quoted && text[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; }
          else if (char === ',' && !quoted) { row.push(value); value = ''; }
          else if ((char === '\n' || char === '\r') && !quoted) {
            if (char === '\r' && text[i + 1] === '\n') i++;
            row.push(value); if (row.some(item => item.trim())) result.push(row);
            row = []; value = '';
          } else value += char;
        }
        row.push(value); if (row.some(item => item.trim())) result.push(row);
        return result;
      };
      const importCsv = async () => {
        const input = document.createElement('input');
        input.type = 'file'; input.accept = '.csv';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) return;
          file.arrayBuffer().then(async buffer => {
            let text;
            try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
            catch { text = new TextDecoder('gb18030').decode(buffer); }
            const data = parseCsv(text.replace(/^﻿/, ''));
            if (data.length < 2) return ElMessage.warning('文件中没有可导入数据');
            let success = 0, failures = 0;
            const headers = data[0].map(header => schema.value.fields.find(field => field.label === header.trim())?.key || header.trim());
            for (let i = 1; i < data.length; i++) {
              const record = {};
              headers.forEach((key, index) => { if (key && data[i][index] !== '') record[key] = data[i][index]; });
              try { await api(`/api/records/${props.schemaKey}/new`, { method: 'POST', body: JSON.stringify(record) }); success++; }
              catch { failures++; }
            }
            ElMessage[failures ? 'warning' : 'success'](`导入完成：成功 ${success} 条，失败 ${failures} 条`);
            load();
          });
        };
        input.click();
      };

      if (props.editorTab) initForm(props.editorTab.row);
      else watch(() => props.schemaKey, () => { resetState(); nextTick(load); }, { immediate: true });

      return { state, schema, filters, page, size, total, rows, selected, dialog, form, formRef, rules, listFields, editableFields,
        hasStatusColumn, adminForm, canEdit, canEditRow, projectOptions, moduleGroups, optionsFor, changeRelation, generatePassword,
        isAdmin, canView, money, displayText, isStatusValue, statusType, isMoneyField, load, search, reset, openForm, onFileChange,
        storedAttachmentName, save, closeTab, viewRecord, resetAccountPassword, downloadFile, submitRecord, deleteRecord, receive, repeatPurchase, batchDelete, exportCsv, importCsv };
    },
    template: `
      <el-card v-if="!editorTab" class="page-card ledger-page" shadow="never" v-loading="state.loading">
        <div class="page-heading"><h2>{{ schema.title }}</h2><el-popover v-if="schema.help" trigger="click" width="320" :content="schema.help"><template #reference><el-button text aria-label="业务说明"><el-icon><InfoFilled /></el-icon></el-button></template></el-popover></div>
        <el-form v-if="schema.filters" inline class="filter-bar" @submit.prevent="search">
          <el-form-item v-for="field in schema.filters" :key="field.key" :label="field.label">
            <el-select v-if="field.type !== 'text'" v-model="filters[field.key]" :placeholder="'全部' + field.label" clearable filterable style="width:185px">
              <el-option v-for="option in optionsFor(field, filters, false)" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
            <el-input v-else v-model="filters[field.key]" :placeholder="'请输入' + field.label" clearable style="width:185px" />
          </el-form-item>
          <el-form-item><el-button native-type="submit" type="primary"><el-icon><Search /></el-icon>搜索</el-button><el-button @click="reset">重置</el-button></el-form-item>
        </el-form>
        <el-form v-else inline class="filter-bar" @submit.prevent="search">
          <el-form-item label="关联信息"><el-input v-model="filters.keyword" placeholder="请输入名称/编号/关键字" clearable @keyup.enter="search" style="width:200px" /></el-form-item>
          <el-form-item v-if="isAdmin() || projectOptions.length > 1" label="所属项目"><el-select v-model="filters.projectId" placeholder="全部项目" clearable style="width:190px"><el-option v-for="project in projectOptions" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item v-if="!schema.summary" label="状态"><el-select v-model="filters.status" placeholder="全部状态" clearable style="width:150px"><el-option v-for="item in ['草稿','待审批','已审批','已驳回','启用','停用','已确认','在建']" :key="item" :value="item" :label="item" /></el-select></el-form-item>
          <el-form-item label="所属月份"><el-date-picker v-model="filters.month" type="month" value-format="YYYY-MM" placeholder="选择月份" style="width:150px" /></el-form-item>
          <el-form-item><el-button type="primary" @click="search">搜索</el-button><el-button @click="reset">重置</el-button></el-form-item>
        </el-form>
        <div class="table-toolbar">
          <el-button v-if="canEdit && !schema.editOnly" type="primary" @click="openForm(null)"><el-icon><Plus /></el-icon>新增</el-button>
          <el-button v-if="isAdmin() && canEdit && !schema.editOnly" type="danger" plain @click="batchDelete">删除</el-button>
          <el-button @click="exportCsv">导出 CSV</el-button>
          <el-button v-if="schema.importable && !schema.summary" @click="importCsv">导入 CSV</el-button>
          <span class="toolbar-note">{{ schema.summary ? '数据由业务明细自动汇总，不可直接修改' : \`已选择 \${selected.length} 条\` }}</span>
        </div>
        <el-table :data="rows" row-key="id" class="enterprise-table workspace-table" border @selection-change="selected = $event">
          <el-table-column v-if="isAdmin() && canEdit && !schema.editOnly" type="selection" width="42" :selectable="canEditRow" />
          <el-table-column type="index" label="序号" width="70" :index="index => (page - 1) * size + index + 1" />
          <el-table-column v-if="['organizations', 'projects', 'users'].includes(schema.key)" prop="id" label="编号" min-width="95" show-overflow-tooltip />
          <el-table-column v-for="field in listFields" :key="field.key" :prop="field.key" :label="field.label" :min-width="adminForm ? 128 : 150" show-overflow-tooltip>
            <template #default="{ row }"><el-tag v-if="isStatusValue(row[field.key]) && ['status','receiptStatus','employmentStatus','qualification'].includes(field.key)" :type="statusType(row[field.key])" size="small">{{ displayText(row, field) }}</el-tag><span v-else :class="{ money: isMoneyField(field) }">{{ displayText(row, field) }}</span></template>
          </el-table-column>
          <el-table-column v-if="hasStatusColumn" prop="status" label="审批状态" width="105"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status || '草稿' }}</el-tag></template></el-table-column>
          <el-table-column label="操作" fixed="right" width="190">
            <template #default="{ row }">
              <el-button link type="primary" @click="viewRecord(row)">查看</el-button>
              <el-button v-if="schema.key === 'purchases' && row.status === '已审批' && row.receiptStatus !== '已收货'" link type="success" @click="receive(row)">收货</el-button>
              <el-button v-if="canEditRow(row)" link type="primary" @click="openForm(row)">编辑</el-button>
              <el-button v-if="schema.key === 'users'" link type="primary" @click="resetAccountPassword(row)">重置密码</el-button>
              <el-button v-if="schema.workflow && ['草稿','已驳回',undefined,''].includes(row.status)" link type="warning" @click="submitRecord(row)">提交</el-button>
              <el-button v-if="schema.key === 'purchases'" link type="primary" @click="repeatPurchase(row)">复购</el-button>
              <el-button v-if="schema.key === 'library' && row.fileName" link type="success" @click="downloadFile(row)">下载</el-button>
              <el-button v-if="isAdmin() && canEditRow(row) && !schema.editOnly && !(schema.key === 'users' && row.role === 'ADMIN')" link type="danger" @click="deleteRecord(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-alert v-if="schema.summary && schema.summary.sources.some(source => !canView(source))" title="查看此汇总需要源台账的访问权限" type="info" :closable="false" />
        <el-pagination class="table-pagination" v-model:current-page="page" v-model:page-size="size" :total="total" :page-sizes="[10,20,50,100]" layout="prev,pager,next,jumper,sizes,total" @current-change="load" @size-change="search" />
      </el-card>
      <article v-else class="workspace-document">
        <header class="document-header">
          <el-button text class="back-button" @click="closeTab(editorTab.key)" :disabled="dialog.saving"><el-icon><ArrowLeft /></el-icon>返回</el-button>
          <div><h2>{{ editorTab.title }}</h2><span v-if="dialog.row?.billNo" class="document-number">{{ dialog.row.billNo }}</span></div>
        </header>
        <div class="document-body">
          <div class="workflow-section-title">业务信息</div>
          <el-form ref="formRef" :model="form" :rules="rules" label-width="130px" class="enterprise-form">
            <div class="enterprise-form-grid">
              <div v-for="field in editableFields" :key="field.key" :class="{ 'full-field': field.full || ['textarea', 'file'].includes(field.type) }">
                <el-form-item :label="field.label" :prop="field.key">
                  <el-input v-if="field.readonly" :model-value="displayText(dialog.row, field)" readonly />
                  <el-checkbox-group v-else-if="field.type === 'moduleSelection'" v-model="form[field.key]" class="module-permissions">
                    <fieldset v-for="(group, index) in moduleGroups" :key="index" class="module-permission-group">
                      <legend>{{ group.title === '其他模块' && group.items.length === 1 ? group.items[0].title : group.title }}</legend>
                      <el-checkbox v-for="option in group.items" :key="option.key" :value="option.key">{{ option.title }}</el-checkbox>
                    </fieldset>
                  </el-checkbox-group>
                  <el-select v-else-if="['select','project','supplier','employee','account','purchase','organization','role','userAccount'].includes(field.type)" v-model="form[field.key]"
                    :disabled="(field.type === 'project' && !isAdmin() && projectOptions.length <= 1) || (schema.key === 'organizations' && ((field.key === 'type' && !!dialog.row?.id) || (field.key === 'parentId' && form.type === '公司')))"
                    clearable filterable style="width:100%" @change="changeRelation(field)">
                    <el-option v-for="option in optionsFor(field, form, true)" :key="option.value" :value="option.value" :label="option.label" />
                  </el-select>
                  <el-input-number v-else-if="field.type === 'number'" v-model="form[field.key]" :min="field.min" :max="field.max" :precision="field.money ? 2 : undefined" :controls="false" style="width:100%" />
                  <el-input v-else-if="field.type === 'textarea'" v-model="form[field.key]" type="textarea" :rows="3" />
                  <div v-else-if="field.type === 'password'" class="password-entry">
                    <el-input v-model="form[field.key]" type="password" :placeholder="field.placeholder || '请输入密码'" autocomplete="new-password" show-password />
                    <el-button v-if="schema.key === 'users'" @click="generatePassword">生成随机密码</el-button>
                  </div>
                  <el-date-picker v-else-if="field.type === 'date'" v-model="form[field.key]" type="date" value-format="YYYY-MM-DD" style="width:100%" />
                  <el-date-picker v-else-if="field.type === 'month'" v-model="form[field.key]" type="month" value-format="YYYY-MM" style="width:100%" />
                  <el-date-picker v-else-if="field.type === 'datetime-local'" v-model="form[field.key]" type="datetime" value-format="YYYY-MM-DD HH:mm:00" style="width:100%" />
                  <div v-else-if="field.type === 'file'" class="file-field">
                    <input type="file" :aria-label="field.label" @change="event => onFileChange(field, event)" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg">
                    <span class="file-help">支持 PDF、Office 文档及图片，单个附件不超过 10MB</span>
                    <span v-if="storedAttachmentName(field)" class="file-current">当前附件：{{ storedAttachmentName(field) }}</span>
                  </div>
                  <el-input v-else v-model="form[field.key]" :placeholder="field.placeholder || '请输入' + field.label" />
                </el-form-item>
              </div>
            </div>
          </el-form>
        </div>
        <footer class="document-footer">
            <el-button :disabled="dialog.saving" @click="closeTab(editorTab.key)">取消</el-button>
            <el-button v-if="schema.workflow" :disabled="dialog.saving" @click="save(false)">保存草稿</el-button>
            <el-button type="primary" :loading="dialog.saving" @click="save(schema.workflow)">{{ schema.workflow ? '保存并提交' : '保存' }}</el-button>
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
      const page = ref(1), size = ref(20), sort = ref('desc');
      const selected = ref([]);
      const availableFlows = ref([]);
      const batchRunning = ref(false);
      const visibleRows = computed(() => {
        const ordered = [...rows.value].sort((left, right) =>
          String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
        if (sort.value === 'asc') ordered.reverse();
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
            && (!filters.branch || (state.data.projects.find(item => item.id === row.projectId)?.branch || '') === filters.branch)
            && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword))));
          page.value = 1;
          selected.value = [];
        } catch (error) { ElMessage.error(error.message); }
      };
      const view = (row, editable = false) => openDocument('view', row.module, row, { recordId: row.recordId, approvalId: row.id, editable });
      const batch = async action => {
        const tasks = selected.value.filter(row => row.canApprove);
        if (!tasks.length) return ElMessage.warning('请选择您有权审批的待办任务');
        let comment = '批量通过';
        if (action === 'reject') {
          try {
            const result = await ElMessageBox.prompt('请输入所选单据的驳回意见', '批量驳回', { inputPattern: /\S/, inputErrorMessage: '请填写驳回意见' });
            comment = result.value;
          } catch { return; }
        }
        batchRunning.value = true;
        let passed = 0, errorMessage = '';
        try {
          for (const row of tasks) {
            try {
              await api(`/api/approvals/${row.id}`, { method: 'POST', body: JSON.stringify({ action, comment }) });
              passed++;
            } catch (error) { errorMessage ||= error.message; }
          }
          const failed = tasks.length - passed;
          if (failed) ElMessage.warning(`成功 ${passed} 条，失败 ${failed} 条。 ${errorMessage}`);
          else ElMessage.success(`已处理 ${passed} 条单据`);
          await refreshBootstrap();
          await load();
        } catch (error) { ElMessage.error(error.message); }
        finally { batchRunning.value = false; }
      };
      const branches = computed(() => [...new Set((state.data.projects || []).map(project => project.branch).filter(Boolean))]);
      watch(() => props.forcedBox, value => { box.value = value === 'todo' ? state.todoBox : value; load(); }, { immediate: true });
      watch(box, value => { if (props.forcedBox === 'todo') state.todoBox = value; });
      return { state, box, filters, rows, selected, page, size, sort, visibleRows, batchRunning, projectName, statusType, availableFlows, branches, load, view, batch };
    },
    template: `
      <el-card class="page-card todo-page" shadow="never" v-loading="state.loading">
        <div class="page-heading"><h2>{{ forcedBox === 'history' ? '流程审批记录' : '待办中心' }}</h2></div>
        <el-tabs v-model="box" @tab-change="load">
          <el-tab-pane label="待办" name="todo" /><el-tab-pane label="已办" name="done" /><el-tab-pane label="历史" name="history" />
        </el-tabs>
        <el-form inline class="filter-bar" @submit.prevent="load">
          <el-form-item label="关联信息"><el-input v-model="filters.keyword" placeholder="请输入关联信息" clearable style="width:165px" /></el-form-item>
          <el-form-item label="流程"><el-select v-model="filters.flowName" placeholder="请选择流程" clearable style="width:190px"><el-option v-for="name in availableFlows" :key="name" :value="name" :label="name" /></el-select></el-form-item>
          <el-form-item label="数据编号"><el-input v-model="filters.billNo" placeholder="请输入数据编号" clearable style="width:170px" /></el-form-item>
          <el-form-item label="单据上级机构"><el-select v-model="filters.branch" placeholder="请选择" clearable style="width:170px"><el-option v-for="name in branches" :key="name" :value="name" :label="name" /></el-select></el-form-item>
          <el-form-item label="单据所属机构"><el-select v-model="filters.projectId" placeholder="请选择" clearable style="width:180px"><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item><el-button native-type="submit" type="primary"><el-icon><Search /></el-icon>搜索</el-button><el-button @click="Object.assign(filters, { keyword: '', flowName: '', billNo: '', projectId: '', branch: '' }); load()">重置</el-button></el-form-item>
        </el-form>
        <div v-if="box === 'todo'" class="table-toolbar">
          <el-button type="primary" plain :disabled="batchRunning || !selected.length" @click="batch('pass')"><el-icon><Check /></el-icon>批量通过</el-button>
          <el-button type="danger" plain :disabled="batchRunning || !selected.length" @click="batch('reject')"><el-icon><Close /></el-icon>批量驳回</el-button>
          <span v-if="selected.length" class="toolbar-note">已选择 {{ selected.length }} 条</span>
        </div>
        <el-table :data="visibleRows" row-key="id" class="enterprise-table workspace-table" border @selection-change="selected = $event">
          <el-table-column v-if="box === 'todo'" type="selection" width="44" :selectable="row => row.canApprove" />
          <el-table-column type="index" label="序号" width="55" :index="index => (page - 1) * size + index + 1" />
          <el-table-column label="流程名称" min-width="125"><template #default="{ row }"><el-button class="table-link" type="primary" link @click="view(row)">{{ row.flowName }}</el-button></template></el-table-column>
          <el-table-column prop="billNo" label="数据编号" min-width="132" show-overflow-tooltip />
          <el-table-column label="单据上级机构" min-width="105"><template #default="{ row }">{{ state.data.projects.find(item => item.id === row.projectId)?.branch || '公司专班' }}</template></el-table-column>
          <el-table-column label="单据所属机构" min-width="114"><template #default="{ row }">{{ projectName(row.projectId) }}</template></el-table-column>
          <el-table-column prop="title" label="标题/备注" min-width="135" show-overflow-tooltip />
          <el-table-column prop="currentNode" label="流程节点" min-width="112" />
          <el-table-column prop="approverName" label="节点审批人" min-width="91" />
          <el-table-column prop="createdAt" label="接收时间" width="150" />
          <el-table-column v-if="box !== 'todo'" prop="status" label="状态" width="82"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status }}</el-tag></template></el-table-column>
          <el-table-column label="操作" fixed="right" width="76">
            <template #default="{ row }">
              <el-button v-if="box === 'todo' && row.canApprove" link type="success" @click="view(row, true)">审核</el-button>
              <el-button v-else link type="primary" @click="view(row)">查看</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="pagination-bar">
          <el-pagination class="table-pagination" v-model:current-page="page" v-model:page-size="size" :total="rows.length" :page-sizes="[10, 20, 50, 100]" layout="prev,pager,next,jumper,sizes,total" @size-change="page = 1" />
          <el-select v-model="sort" aria-label="排序" class="table-sort" @change="page = 1"><el-option label="时间从新到旧" value="desc" /><el-option label="时间从旧到新" value="asc" /></el-select>
        </div>
      </el-card>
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
      return {
        state, login, loginFormRef, submitLogin, reloadCaptcha, filteredMenus, currentTab, editorTabs, pageMeta, pageContent,
        dashboardScopes, passwordForm, passwordRef, changePassword, openPasswordDialog, logout, forgot,
        openPage, closeTab, closeOtherTabs, iconComponent, serverDate, isAdmin, relationName, num
      };
    },
    template: `
      <section v-if="!state.user" class="login-page">
        <h1 class="login-brand">项目后勤物业管理系统</h1>
        <el-card class="login-card" shadow="never">
          <template #header><h2>账号登录</h2></template>
          <el-form ref="loginFormRef" :model="login" @submit.prevent="submitLogin">
            <el-form-item label="用户名/手机号"><el-input v-model="login.username" placeholder="请输入用户名或手机号" autocomplete="username" /></el-form-item>
            <el-form-item label="密码"><el-input v-model="login.password" type="password" placeholder="请输入密码" autocomplete="current-password" show-password /></el-form-item>
            <el-form-item label="验证码">
              <div class="captcha-row">
                <el-input v-model="login.captcha" placeholder="请输入验证码" maxlength="4" />
                <button type="button" class="captcha-image" aria-label="刷新验证码" title="点击刷新验证码" @click="reloadCaptcha" v-html="state.captcha?.svg || ''"></button>
              </div>
            </el-form-item>
            <p v-if="login.error" role="alert" class="login-error">{{ login.error }}</p>
            <el-button class="login-button" native-type="submit" type="primary" :loading="login.loading">登录</el-button>
            <el-button class="forgot" link type="primary" @click="forgot">忘记密码？</el-button>
          </el-form>
        </el-card>
      </section>

      <el-container v-else class="app-shell">
        <el-header class="app-header">
          <div class="header-left">
            <el-button text aria-label="展开或收起导航" :aria-expanded="!state.collapsed" @click="state.collapsed = !state.collapsed"><el-icon><Menu /></el-icon></el-button>
            <div class="brand"><span class="brand-mark"><el-icon><OfficeBuilding /></el-icon></span><strong>中建三局三公司后勤物业管理系统</strong></div>
          </div>
          <div class="header-actions">
            <el-badge :value="state.data.unread || 0" :hidden="!state.data.unread" class="message-badge">
              <el-button text aria-label="消息" @click="openPage('todo')"><el-icon><Bell /></el-icon><span>消息</span></el-button>
            </el-badge>
            <el-dropdown>
              <button class="user-chip" type="button"><el-icon><User /></el-icon><span>{{ state.user.name }}</span><small>@{{ state.user.username }}</small><el-icon><ArrowDown /></el-icon></button>
              <template #dropdown>
                <el-dropdown-menu>
                  <div class="dropdown-user"><strong>{{ state.user.name }}</strong><span>{{ state.user.organizationId ? relationName('organization', state.user.organizationId) : '系统管理员' }}</span></div>
                  <el-dropdown-item @click="openPasswordDialog">修改密码</el-dropdown-item>
                  <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </el-header>
        <el-container class="app-body">
          <button v-if="!state.collapsed" class="navigation-scrim" aria-label="关闭导航" @click="state.collapsed = true"></button>
          <el-aside v-show="!state.collapsed" class="sidebar">
            <el-menu class="main-menu" :default-active="currentTab?.returnTo || state.active" unique-opened @select="openPage">
              <nav-item v-for="entry in filteredMenus" :key="entry.key || entry.title" :entry="entry" />
            </el-menu>
          </el-aside>
          <el-main class="main-area">
            <div class="workspace-tabs-wrap">
              <el-tabs v-model="state.active" type="card" @tab-remove="closeTab">
                <el-tab-pane v-for="tab in state.tabs" :key="tab.key" :name="tab.key" :closable="tab.key !== 'todo'"><template #label>{{ tab.title }}</template></el-tab-pane>
              </el-tabs>
              <el-dropdown trigger="click"><el-button class="tab-more" text aria-label="标签页操作"><el-icon><MoreFilled /></el-icon></el-button><template #dropdown><el-dropdown-menu><el-dropdown-item @click="closeOtherTabs">关闭其他标签页</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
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
          </el-main>
        </el-container>
        <el-dialog v-model="state.passwordDialog" title="修改密码" width="520px">
          <el-form ref="passwordRef" :model="passwordForm" label-width="100px">
            <el-form-item label="当前密码" required><el-input v-model="passwordForm.oldPassword" type="password" show-password autocomplete="current-password" /></el-form-item>
            <el-form-item label="新密码" required><el-input v-model="passwordForm.newPassword" type="password" show-password autocomplete="new-password" /></el-form-item>
            <el-form-item label="确认新密码" required><el-input v-model="passwordForm.confirmPassword" type="password" show-password autocomplete="new-password" /></el-form-item>
          </el-form>
          <template #footer><el-button @click="state.passwordDialog = false">取消</el-button><el-button type="primary" @click="changePassword">确认修改</el-button></template>
        </el-dialog>
      </el-container>
    `
  };

  const app = createApp(Root);
  app.use(ElementPlus, { locale: ElementPlusLocaleZhCn, zIndex: 3000 });
  for (const [name, component] of Object.entries(ElementPlusIconsVue)) app.component(name, component);
  app.component('chart-box', ChartBox);
  app.component('nav-item', NavItem);
  app.component('workflow-detail', WorkflowDetail);
  app.component('approval-diagram', ApprovalDiagram);
  app.component('generic-list', GenericList);
  app.component('todo-page', TodoPage);
  app.component('workflow-page', WorkflowPage);
  app.component('dashboard-page', DashboardPage);
  document.addEventListener('DOMContentLoaded', () => app.mount('#app'));
})();

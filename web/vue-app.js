(() => {
  const C = window.WuyeConfig;
  const { createApp, reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } = Vue;
  const { ElMessage, ElMessageBox } = ElementPlus;
  const { useRouter, useRoute } = VueRouter;

  const state = reactive({
    token: sessionStorage.getItem('wuye_token') || '',
    user: null,
    data: {},
    tabs: [{ key: 'todo', title: '待办中心' }],
    active: 'todo',
    collapsed: false,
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

  const projectName = id => state.data.projects?.find(item => item.id === id)?.name || id || '全公司';
  const relationName = (type, id) => {
    const source = { project: 'projects', supplier: 'suppliers', employee: 'employees', account: 'accounts', purchase: 'purchases' }[type];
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
    if (value == null || value === '') return '—';
    if (['project', 'supplier', 'employee', 'account', 'purchase'].includes(field.type)) return relationName(field.type, value);
    if (field.key === 'projectId') return projectName(value);
    if (isMoneyField(field)) return money(value);
    return String(value);
  };
  const isStatusValue = value => statusType(value) !== 'info' || ['草稿', '未提交', '争议审议中'].includes(value);

  const iconMap = {
    todo: 'Bell', dashboard: 'DataAnalysis', quality: 'Medal', project: 'OfficeBuilding', resource: 'Goods',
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
    const walk = items => items.filter(item => !item.admin || isAdmin()).map(item => item.children ? { ...item, children: walk(item.children) } : item);
    return walk(C.menus);
  };
  const menuPath = key => {
    const path = [];
    const walk = (items, trail) => items.forEach(entry => {
      if (entry.key === key) path.push(...trail);
      if (entry.children) walk(entry.children, [...trail, entry.title]);
    });
    walk(C.menus, []);
    return path;
  };
  const openPage = key => {
    const schema = C.schemas[key];
    const menu = findMenu(key);
    if (!schema && !menu) return;
    if (!state.tabs.some(tab => tab.key === key)) state.tabs.push({ key, title: schema?.title || menu.title });
    state.active = key;
    if (window.innerWidth <= 760) state.collapsed = true;
  };
  const closeTab = key => {
    const index = state.tabs.findIndex(tab => tab.key === key);
    state.tabs = state.tabs.filter(tab => tab.key !== key);
    if (state.active === key) state.active = state.tabs[Math.max(0, index - 1)]?.key || 'todo';
  };
  const closeOtherTabs = () => {
    state.tabs = state.tabs.filter(tab => tab.key === state.active);
    if (!state.tabs.length) state.tabs = [{ key: state.active, title: findMenu(state.active)?.title || '当前页面' }];
  };
  const showLogin = () => {
    state.token = '';
    state.user = null;
    sessionStorage.removeItem('wuye_token');
    refreshCaptcha();
  };
  const refreshBootstrap = async () => {
    state.data = await api('/api/bootstrap');
    state.user = state.data.user;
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
      let chart = null;
      const render = () => {
        if (!el.value) return;
        chart = chart || echarts.init(el.value);
        chart.setOption({ ...props.option, animationDuration: 550 });
        chart.resize();
      };
      const resize = () => chart?.resize();
      onMounted(() => { render(); window.addEventListener('resize', resize); });
      onBeforeUnmount(() => { window.removeEventListener('resize', resize); chart?.dispose(); });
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

  const WorkflowDetail = {
    name: 'WorkflowDetail',
    props: { module: { type: String, required: true }, recordId: { type: String, required: true }, approvalId: { type: String, default: '' }, editable: { type: Boolean, default: false } },
    emits: ['close', 'reviewed'],
    setup(props, { emit }) {
      const visible = ref(true), flowVisible = ref(false), loading = ref(false), acting = ref(false);
      const detail = ref({}), comment = ref('');
      const schema = computed(() => C.schemas[props.module] || { title: props.module, fields: [] });
      const record = computed(() => detail.value.record || {});
      const load = async () => {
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
      const flowOption = computed(() => {
        const tasks = taskRows.value;
        const width = Math.max(0, (tasks.length - 1) * 190);
        const colors = { '已通过': '#35b995', '待审批': '#e6a348', '已驳回': '#e45c61', '未开始': '#b9c4cf' };
        return {
          grid: { left: 30, right: 30, top: 30, bottom: 30 },
          xAxis: { show: false, min: -100, max: width + 100 },
          yAxis: { show: false, min: 0, max: 180 },
          tooltip: { formatter: params => {
            const task = tasks[params.dataIndex];
            if (!task) return '';
            return `<b>${esc(task.nodeName)}</b><br/>节点审批人：${esc(task.assigneeName || '待分配')}<br/>接收时间：${esc(task.receivedAt || '—')}<br/>实际审批人：${esc(task.approvedByName || '—')}<br/>审批时间：${esc(task.approvedAt || '—')}<br/>状态：${esc(task.status)}`;
          } },
          series: [{
            type: 'graph', layout: 'none', coordinateSystem: 'cartesian2d', roam: false,
            symbol: 'roundRect', symbolSize: [138, 50],
            label: { show: true, color: '#fff', fontSize: 12, formatter: params => params.data.name },
            edgeSymbol: ['none', 'arrow'], edgeSymbolSize: [0, 9],
            lineStyle: { color: '#9fb7cb', width: 1.5 },
            data: tasks.map((task, index) => ({
              name: task.nodeName, x: index * 190, y: 80,
              itemStyle: { color: colors[task.status] || '#8ba3b8', borderColor: '#fff', borderWidth: 1, shadowBlur: 6, shadowColor: '#00000016' }
            })),
            links: tasks.slice(1).map((task, index) => ({ source: index, target: index + 1 }))
          }]
        };
      });
      const review = async action => {
        if (action === 'reject' && !comment.value.trim()) return ElMessage.warning('驳回时请填写审批意见');
        acting.value = true;
        try {
          await api(`/api/approvals/${props.approvalId || detail.value.instance?.id}`, { method: 'POST', body: JSON.stringify({ action, comment: comment.value }) });
          await refreshBootstrap();
          ElMessage.success(action === 'pass' ? '审批已通过，业务数据已联动更新' : '已驳回，发起人可修改后重新提交');
          visible.value = false;
          emit('reviewed');
          emit('close');
        } catch (error) { ElMessage.error(error.message); }
        finally { acting.value = false; }
      };
      const print = () => {
        document.body.classList.add('print-workflow');
        window.print();
        setTimeout(() => document.body.classList.remove('print-workflow'), 300);
      };
      const close = () => { visible.value = false; emit('close'); };
      onMounted(load);
      return { visible, flowVisible, loading, acting, detail, comment, schema, record, taskRows, flowOption, review, print, close, displayText, money, esc, statusType, isAdmin };
    },
    template: `
      <el-dialog v-model="visible" class="workflow-detail-dialog" width="1120px" top="3vh" :close-on-click-modal="false" @close="close">
        <template #header><div class="workflow-dialog-title">查看{{ schema.title }}<span v-if="record.billNo || record.orderNo">（{{ record.billNo || record.orderNo }}）</span></div></template>
        <div v-loading="loading" class="workflow-print-area">
          <div class="workflow-section-title">业务信息</div>
          <div class="detail-grid">
            <div v-for="field in schema.fields.filter(field => field.type !== 'password' && field.list !== false).slice(0, 16)" :key="field.key" class="detail-item"><label>{{ field.label }}</label><span>{{ displayText(record, field) }}</span></div>
          </div>
          <template v-if="module === 'purchases'">
            <div class="workflow-section-title">采购清单</div>
            <table class="purchase-lines">
              <thead><tr><th>序号</th><th>采购分类</th><th>物资名称</th><th>单位</th><th>采购数量</th><th>采购单价</th><th>实收数量</th><th>实收单价</th><th>实收金额</th></tr></thead>
              <tbody><tr><td>1</td><td>{{ record.category }}</td><td>{{ record.materialName }}</td><td>{{ record.unit }}</td><td>{{ record.quantity }}</td><td>{{ money(record.price) }}</td><td>{{ record.actualQuantity }}</td><td>{{ money(record.actualPrice) }}</td><td>{{ money(record.actualAmount) }}</td></tr><tr class="total-row"><td colspan="8">合计</td><td>{{ money(record.actualAmount || record.amount) }}</td></tr></tbody>
            </table>
            <div class="workflow-section-title">收货及附件</div>
            <div class="receipt-grid"><div><label>收货状态</label><el-tag :type="record.receiptStatus === '已收货' ? 'success' : 'warning'" size="small">{{ record.receiptStatus || '未收货' }}</el-tag></div><div><label>收货单号</label><span>{{ record.receiptNo || '—' }}</span></div><div><label>验收备注</label><span>{{ record.receiptRemark || '—' }}</span></div><div><label>附件</label><span>{{ record.fileName || record.photoName || '暂无附件' }}</span></div></div>
          </template>
          <div class="workflow-section-title approval-title">审批记录<el-button class="flow-button" size="small" @click="flowVisible = true"><el-icon><Share /></el-icon>查看流程图</el-button></div>
          <el-table :data="taskRows" class="enterprise-table approval-table" border>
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
        </div>
        <template #footer>
          <el-button class="flow-button" type="success" @click="print">打印</el-button>
          <el-button @click="close">返回</el-button>
          <template v-if="editable"><el-button type="danger" :loading="acting" @click="review('reject')">驳回</el-button><el-button type="primary" :loading="acting" @click="review('pass')">通过</el-button></template>
        </template>
        <el-dialog v-model="flowVisible" title="审批流程图" width="1050px" append-to-body>
          <div class="flowchart-caption">{{ detail.flowName }}<span>绿色：已通过　黄色：待审批　红色：已驳回　灰色：未开始</span></div>
          <div class="approval-flowchart">
            <template v-for="(task,index) in taskRows" :key="task.nodeOrder">
              <div class="approval-flow-node" :class="{ passed: task.status === '已通过', pending: task.status === '待审批', rejected: task.status === '已驳回' }">
                <span>{{ index + 1 }}</span><strong>{{ task.nodeName }}</strong><small>{{ task.assigneeName || '待分配' }}</small><em>{{ task.status }}</em>
              </div><div v-if="index < taskRows.length - 1" class="approval-flow-arrow">→</div>
            </template>
          </div>
          <div class="flow-node-legend"><div v-for="task in taskRows" :key="task.nodeOrder"><b>{{ Number(task.nodeOrder) + 1 }}. {{ task.nodeName }}</b><span>{{ task.assigneeName || '待分配' }} · {{ task.status }}</span></div></div>
        </el-dialog>
      </el-dialog>
    `
  };

  const GenericList = {
    name: 'GenericList',
    props: { schemaKey: { type: String, required: true } },
    setup(props) {
      const schema = computed(() => C.schemas[props.schemaKey] || { fields: [] });
      const filters = reactive({ keyword: '', projectId: '', status: '', month: '' });
      const page = ref(1), size = ref(20), total = ref(0), rows = ref([]);
      const selected = ref([]);
      const dialog = reactive({ visible: false, saving: false, row: null });
      const workflowDialog = reactive({ visible: false, recordId: '' });
      const form = reactive({});
      const uploads = reactive({});
      const formRef = ref(null);
      const listFields = computed(() => schema.value.fields.filter(field => field.list !== false && !['textarea', 'file', 'password'].includes(field.type)).slice(0, 13));
      const editableFields = computed(() => schema.value.fields.filter(field => !field.auto && !field.readonly));
      const hasStatusColumn = computed(() => Boolean(schema.value.workflow) && !listFields.value.some(field => field.key === 'status'));

      const rules = computed(() => {
        const result = {};
        editableFields.value.forEach(field => {
          const required = field.required || (!dialog.row && field.requiredOnCreate);
          if (required) result[field.key] = [{ required: true, message: `${field.label}不能为空`, trigger: ['blur', 'change'] }];
        });
        return result;
      });

      const resetState = () => {
        Object.assign(filters, { keyword: '', projectId: '', status: '', month: '' });
        page.value = 1; selected.value = [];
      };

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
        responses.forEach((records, sourceIndex) => {
          const source = config.sources[sourceIndex];
          records.forEach(row => {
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
            const all = (await loadSummary()).filter(row => {
              const keyword = (filters.keyword || '').toLowerCase();
              return (!filters.projectId || row.projectId === filters.projectId)
                && (!filters.month || monthOf(row).startsWith(filters.month) || String(row.period || '').startsWith(filters.month))
                && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword) || projectName(row.projectId).toLowerCase().includes(keyword)));
            });
            total.value = all.length;
            rows.value = all.slice((page.value - 1) * size.value, page.value * size.value);
          } else {
            const params = new URLSearchParams({ module: props.schemaKey, page: page.value, size: size.value, ...filters });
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

      const openForm = row => {
        dialog.row = row || null;
        dialog.visible = true;
        Object.keys(form).forEach(key => delete form[key]);
        Object.keys(uploads).forEach(key => delete uploads[key]);
        editableFields.value.forEach(field => {
          const value = row?.[field.key];
          if (value != null) form[field.key] = value;
          else if (field.key === 'projectId') form[field.key] = state.user.projectId || state.data.projects[0]?.id || '';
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
        if (!file) { delete uploads[field.key]; return; }
        if (file.size > 10 * 1024 * 1024) {
          ElMessage.error(`附件 ${file.name} 超过 10MB`);
          event.target.value = '';
          delete uploads[field.key];
          return;
        }
        uploads[field.key] = file;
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
            if (field.type === 'number') values[field.key] = values[field.key] == null || values[field.key] === '' ? 0 : Number(values[field.key]);
          });
          for (const field of editableFields.value.filter(item => item.type === 'file')) {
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
          if (submit) await api(`/api/records/${props.schemaKey}/${saved.id}/submit`, { method: 'POST' });
          dialog.visible = false;
          await refreshBootstrap();
          ElMessage.success(submit ? '保存成功，已提交审批' : '保存成功');
          await load();
        } catch (error) { ElMessage.error(error.message); }
        finally { dialog.saving = false; }
      };
      const viewRecord = row => {
        if (schema.value.workflow) {
          workflowDialog.recordId = row.id;
          workflowDialog.visible = true;
          return;
        }
        const fields = [...schema.value.fields.filter(field => field.type !== 'password'), { key: 'createdName', label: '创建人' }, { key: 'createdAt', label: '创建时间' }, { key: 'approverName', label: '审批人' }, { key: 'approvalComment', label: '审批意见' }];
        ElMessageBox.alert(
          `<div class="detail-grid">${fields.filter(field => row[field.key] != null && row[field.key] !== '').map(field =>
            `<div class="detail-item"><label>${esc(field.label)}</label><span>${esc(displayText(row, field))}</span></div>`).join('')}
            ${row.fileName ? `<div class="detail-item"><label>附件</label><span>${esc(row.fileName)}</span></div>` : ''}</div>`,
          `${schema.value.title}详情`, { dangerouslyUseHTMLString: true, confirmButtonText: '关闭' }
        ).catch(() => {});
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
            for (const id of selected.value) {
              try { await api(`/api/records/${props.schemaKey}/${id}`, { method: 'DELETE' }); success++; } catch { errors++; }
            }
            selected.value = [];
            ElMessage[errors ? 'warning' : 'success'](`删除完成：成功 ${success} 条${errors ? `，失败 ${errors} 条` : ''}`);
            load();
          }).catch(() => {});
      };
      const exportCsv = async () => {
        try {
          const params = new URLSearchParams({ module: props.schemaKey, ...filters });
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

      watch(() => props.schemaKey, () => { resetState(); nextTick(load); }, { immediate: true });

      return { state, schema, filters, page, size, total, rows, selected, dialog, workflowDialog, form, uploads, formRef, rules, listFields, editableFields, hasStatusColumn, isAdmin, money, displayText, isStatusValue, statusType, isMoneyField, load, search, reset, openForm, onFileChange, save, viewRecord, submitRecord, deleteRecord, receive, repeatPurchase, batchDelete, exportCsv, importCsv };
    },
    template: `
      <el-card class="page-card" shadow="never" v-loading="state.loading">
        <div class="page-heading"><div><h2>{{ schema.title }}</h2><p>项目后勤物业全周期业务台账</p></div></div>
        <el-alert v-if="schema.help" :title="schema.help" type="info" show-icon :closable="false" class="page-help" />
        <el-form inline class="filter-bar" @submit.prevent="search">
          <el-form-item label="关联信息"><el-input v-model="filters.keyword" placeholder="请输入名称/编号/关键字" clearable @keyup.enter="search" style="width:200px" /></el-form-item>
          <el-form-item v-if="isAdmin()" label="所属项目"><el-select v-model="filters.projectId" placeholder="全部项目" clearable style="width:190px"><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item v-if="!schema.summary" label="状态"><el-select v-model="filters.status" placeholder="全部状态" clearable style="width:150px"><el-option v-for="item in ['草稿','待审批','已审批','已驳回','启用','停用','已确认','在建']" :key="item" :value="item" :label="item" /></el-select></el-form-item>
          <el-form-item label="所属月份"><el-date-picker v-model="filters.month" type="month" value-format="YYYY-MM" placeholder="选择月份" style="width:150px" /></el-form-item>
          <el-form-item><el-button type="primary" @click="search">搜索</el-button><el-button @click="reset">重置</el-button></el-form-item>
        </el-form>
        <div class="table-toolbar">
          <el-button v-if="!schema.readonly && !schema.summary" type="success" @click="openForm(null)">新增</el-button>
          <el-button v-if="isAdmin() && !schema.readonly && !schema.summary" type="danger" plain @click="batchDelete">删除</el-button>
          <el-button type="primary" plain @click="exportCsv">导出 Excel</el-button>
          <el-button v-if="schema.importable && !schema.summary" type="primary" plain @click="importCsv">导入 Excel</el-button>
          <span class="toolbar-note">{{ schema.summary ? '数据由业务明细自动汇总，不可直接修改' : \`已选择 \${selected.length} 条\` }}</span>
        </div>
        <el-table :data="rows" class="enterprise-table" border @selection-change="selected = $event">
          <el-table-column type="selection" width="42" />
          <el-table-column type="index" label="序号" width="70" :index="index => (page - 1) * size + index + 1" />
          <el-table-column v-for="field in listFields" :key="field.key" :prop="field.key" :label="field.label" min-width="150" show-overflow-tooltip>
            <template #default="{ row }"><el-tag v-if="isStatusValue(row[field.key]) && ['status','receiptStatus','employmentStatus','qualification'].includes(field.key)" :type="statusType(row[field.key])" size="small">{{ displayText(row, field) }}</el-tag><span v-else :class="{ money: isMoneyField(field) }">{{ displayText(row, field) }}</span></template>
          </el-table-column>
          <el-table-column v-if="hasStatusColumn" prop="status" label="审批状态" width="105"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status || '草稿' }}</el-tag></template></el-table-column>
          <el-table-column label="操作" fixed="right" width="190">
            <template #default="{ row }">
              <el-button link type="primary" @click="viewRecord(row)">查看</el-button>
              <el-button v-if="schema.key === 'purchases' && row.status === '已审批' && row.receiptStatus !== '已收货'" link type="success" @click="receive(row)">收货</el-button>
              <el-button v-if="!schema.readonly && !schema.summary && !['已审批','待审批','已签订'].includes(row.status)" link type="primary" @click="openForm(row)">编辑</el-button>
              <el-button v-if="schema.workflow && ['草稿','已驳回',undefined,''].includes(row.status)" link type="warning" @click="submitRecord(row)">提交</el-button>
              <el-button v-if="schema.key === 'purchases'" link type="primary" @click="repeatPurchase(row)">复购</el-button>
              <el-button v-if="schema.key === 'library' && row.fileName" link type="success" @click="viewRecord(row)">下载</el-button>
              <el-button v-if="isAdmin() && !schema.readonly && !schema.summary && !['已审批','待审批','已签订'].includes(row.status)" link type="danger" @click="deleteRecord(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination class="table-pagination" v-model:current-page="page" v-model:page-size="size" :total="total" :page-sizes="[10,20,50,100]" layout="prev,pager,next,jumper,sizes,total" @current-change="load" @size-change="search" />
        <el-dialog v-model="dialog.visible" :title="(dialog.row ? '编辑' : '新增') + schema.title" width="920px" destroy-on-close>
          <el-form ref="formRef" :model="form" :rules="rules" label-width="130px" class="enterprise-form">
            <el-row :gutter="18">
              <el-col v-for="field in editableFields" :key="field.key" :span="field.full || ['textarea','file'].includes(field.type) ? 24 : 12">
                <el-form-item :label="field.label" :prop="field.key">
                  <el-select v-if="['select','project','supplier','employee','account','purchase'].includes(field.type)" v-model="form[field.key]" :disabled="field.type === 'project' && !isAdmin()" clearable filterable style="width:100%">
                    <el-option v-if="field.type === 'project'" value="" label="请选择所属项目" />
                    <template v-if="field.type === 'project'"><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></template>
                    <template v-else-if="['supplier','employee','account','purchase'].includes(field.type)">
                      <el-option v-for="row in (state.data[{supplier:'suppliers',employee:'employees',account:'accounts',purchase:'purchases'}[field.type]] || [])" :key="row.id" :value="row.id" :label="field.type === 'purchase' ? \`\${row.orderNo}｜\${row.materialName}\` : field.type === 'account' ? \`\${row.accountName}｜余额 \${money(row.balance)}\` : row.name" />
                    </template>
                    <template v-else><el-option v-for="option in field.options" :key="typeof option === 'object' ? option.value : option" :value="typeof option === 'object' ? option.value : option" :label="typeof option === 'object' ? option.label : option" /></template>
                  </el-select>
                  <el-input-number v-else-if="field.type === 'number'" v-model="form[field.key]" :min="field.min" :max="field.max" :precision="field.money ? 2 : undefined" :controls="false" style="width:100%" />
                  <el-input v-else-if="field.type === 'textarea'" v-model="form[field.key]" type="textarea" :rows="3" />
                  <el-input v-else-if="field.type === 'password'" v-model="form[field.key]" type="password" :placeholder="field.placeholder || '请输入密码'" show-password />
                  <el-date-picker v-else-if="field.type === 'date'" v-model="form[field.key]" type="date" value-format="YYYY-MM-DD" style="width:100%" />
                  <el-date-picker v-else-if="field.type === 'month'" v-model="form[field.key]" type="month" value-format="YYYY-MM" style="width:100%" />
                  <el-date-picker v-else-if="field.type === 'datetime-local'" v-model="form[field.key]" type="datetime" value-format="YYYY-MM-DD HH:mm:00" style="width:100%" />
                  <div v-else-if="field.type === 'file'" class="file-field">
                    <input type="file" @change="event => onFileChange(field, event)" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg">
                    <span class="file-help">支持 PDF、Office 文档及图片，单个附件不超过 10MB</span>
                    <span v-if="dialog.row?.fileName" class="file-current">当前附件：{{ dialog.row.fileName }}</span>
                  </div>
                  <el-input v-else v-model="form[field.key]" :placeholder="field.placeholder || '请输入' + field.label" />
                </el-form-item>
              </el-col>
            </el-row>
          </el-form>
          <template #footer>
            <el-button @click="dialog.visible = false">取消</el-button>
            <el-button v-if="schema.workflow" :disabled="dialog.saving" @click="save(false)">保存草稿</el-button>
            <el-button type="primary" :loading="dialog.saving" @click="save(schema.workflow)">{{ schema.workflow ? '保存并提交' : '保存' }}</el-button>
          </template>
        </el-dialog>
        <workflow-detail v-if="workflowDialog.visible" :module="schemaKey" :record-id="workflowDialog.recordId" @close="workflowDialog.visible = false" @reviewed="load" />
      </el-card>
    `
  };

  const TodoPage = {
    name: 'TodoPage',
    props: { forcedBox: { type: String, default: 'todo' } },
    setup(props) {
      const box = ref(props.forcedBox || 'todo');
      const filters = reactive({ keyword: '', flowName: '', billNo: '', projectId: '', branch: '' });
      const rows = ref([]);
      const selected = ref([]);
      const workflowDialog = reactive({ visible: false, row: null, editable: false });
      const load = async () => {
        try {
          const data = await api(`/api/todos?box=${box.value}`);
          const keyword = (filters.keyword || '').toLowerCase();
          rows.value = data.filter(row => (!filters.projectId || row.projectId === filters.projectId)
            && (!filters.flowName || row.flowName === filters.flowName)
            && (!filters.billNo || String(row.billNo || '').includes(filters.billNo))
            && (!filters.branch || (state.data.projects.find(item => item.id === row.projectId)?.branch || '') === filters.branch)
            && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword))));
        } catch (error) { ElMessage.error(error.message); }
      };
      const view = (row, editable = false) => {
        workflowDialog.row = row;
        workflowDialog.editable = editable;
        workflowDialog.visible = true;
      };
      const approve = async row => {
        try { await api(`/api/approvals/${row.id}`, { method: 'POST', body: JSON.stringify({ action: 'pass', comment: '' }) }); await refreshBootstrap(); ElMessage.success('审批通过'); load(); }
        catch (error) { ElMessage.error(error.message); }
      };
      const reject = async row => {
        try { await api(`/api/approvals/${row.id}`, { method: 'POST', body: JSON.stringify({ action: 'reject', comment: '驳回，请修改后重新提交' }) }); await refreshBootstrap(); ElMessage.success('已驳回'); load(); }
        catch (error) { ElMessage.error(error.message); }
      };
      const batch = async action => {
        const tasks = selected.value.filter(row => row.canApprove);
        if (!tasks.length) return ElMessage.warning('请选择您有权审批的待办任务');
        for (const row of tasks) await api(`/api/approvals/${row.id}`, { method: 'POST', body: JSON.stringify({ action, comment: action === 'pass' ? '批量通过' : '批量驳回' }) });
        selected.value = []; await refreshBootstrap(); ElMessage.success('批量审批完成'); load();
      };
      const hasApprovable = computed(() => box.value === 'todo' && rows.value.some(row => row.canApprove));
      const flowNames = computed(() => [...new Set(rows.value.map(row => row.flowName).filter(Boolean))]);
      const branches = computed(() => [...new Set(state.data.projects.map(project => project.branch).filter(Boolean))]);
      watch(() => props.forcedBox, value => { box.value = value; load(); }, { immediate: true });
      return { state, box, filters, rows, selected, workflowDialog, projectName, money, statusType, isAdmin, hasApprovable, flowNames, branches, load, view, approve, reject, batch };
    },
    template: `
      <el-card class="page-card todo-page" shadow="never" v-loading="state.loading">
        <el-tabs v-model="box" @tab-change="load">
          <el-tab-pane label="待办" name="todo" /><el-tab-pane label="已办" name="done" /><el-tab-pane label="历史" name="history" />
        </el-tabs>
        <el-form inline class="filter-bar" @submit.prevent="load">
          <el-form-item label="关联信息"><el-input v-model="filters.keyword" placeholder="请输入关联信息" clearable style="width:165px" /></el-form-item>
          <el-form-item label="流程"><el-select v-model="filters.flowName" placeholder="请选择流程" clearable style="width:190px"><el-option v-for="name in flowNames" :key="name" :value="name" :label="name" /></el-select></el-form-item>
          <el-form-item label="数据编号"><el-input v-model="filters.billNo" placeholder="请输入数据编号" clearable style="width:170px" /></el-form-item>
          <el-form-item label="单据上级机构"><el-select v-model="filters.branch" placeholder="请选择" clearable style="width:170px"><el-option v-for="name in branches" :key="name" :value="name" :label="name" /></el-select></el-form-item>
          <el-form-item label="单据所属机构"><el-select v-model="filters.projectId" placeholder="请选择" clearable style="width:180px"><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item><el-button type="primary" @click="load">搜索</el-button><el-button @click="Object.assign(filters, { keyword: '', flowName: '', billNo: '', projectId: '', branch: '' }); load()">重置</el-button></el-form-item>
        </el-form>
        <div v-if="hasApprovable" class="table-toolbar">
          <el-button type="success" plain @click="batch('pass')">✓ 批量通过</el-button>
          <el-button type="danger" plain @click="batch('reject')">× 批量驳回</el-button>
          <el-button type="danger" plain @click="batch('reject')">× 批量选择性驳回</el-button>
          <span class="toolbar-note">已选择 {{ selected.length }} 条</span>
        </div>
        <el-table :data="rows" class="enterprise-table" border @selection-change="selected = $event">
          <el-table-column v-if="hasApprovable" type="selection" width="42" />
          <el-table-column type="index" label="序号" width="70" />
          <el-table-column prop="flowName" label="流程名称" min-width="160" show-overflow-tooltip />
          <el-table-column prop="billNo" label="数据编号" min-width="150" show-overflow-tooltip />
          <el-table-column label="单据上级机构" min-width="130"><template #default="{ row }">{{ state.data.projects.find(item => item.id === row.projectId)?.branch || '公司专班' }}</template></el-table-column>
          <el-table-column label="单据所属机构" min-width="150"><template #default="{ row }">{{ projectName(row.projectId) }}</template></el-table-column>
          <el-table-column prop="title" label="标题/备注" min-width="220" show-overflow-tooltip />
          <el-table-column prop="currentNode" label="流程节点" min-width="130" />
          <el-table-column prop="approverName" label="节点审批人" min-width="110" />
          <el-table-column prop="createdAt" label="接收时间" width="165" />
          <el-table-column prop="status" label="状态" width="100"><template #default="{ row }"><el-tag :type="statusType(row.status)" size="small">{{ row.status }}</el-tag></template></el-table-column>
          <el-table-column label="操作" fixed="right" width="160">
            <template #default="{ row }">
              <el-button v-if="box === 'todo' && row.canApprove" link type="success" @click="view(row, true)">审核</el-button>
              <el-button v-if="box === 'todo' && row.canApprove" link type="danger" @click="reject(row)">驳回</el-button>
              <el-button v-else link type="primary" @click="view(row)">查看</el-button>
            </template>
          </el-table-column>
        </el-table>
        <workflow-detail v-if="workflowDialog.visible && workflowDialog.row" :module="workflowDialog.row.module" :record-id="workflowDialog.row.recordId" :approval-id="workflowDialog.row.id" :editable="workflowDialog.editable" @close="workflowDialog.visible = false" @reviewed="load" />
      </el-card>
    `
  };

  const WorkflowPage = {
    setup() {
      const rows = ref([]);
      const load = async () => { rows.value = await api('/api/workflow-definitions'); };
      const option = flow => {
        const nodes = [{ nodeName: '发起', approverValue: '业务发起人' }, ...(flow.nodes || [])];
        return {
          xAxis: { show: false, min: -90, max: Math.max(300, (nodes.length - 1) * 190 + 90) },
          yAxis: { show: false, min: 0, max: 160 },
          tooltip: { formatter: params => `${params.data.name}<br/>审批规则：${nodes[params.dataIndex].approverValue}` },
          series: [{ type: 'graph', layout: 'none', coordinateSystem: 'cartesian2d', symbol: 'roundRect', symbolSize: [140, 48],
            label: { show: true, color: '#fff', fontSize: 11 }, edgeSymbol: ['none', 'arrow'], edgeSymbolSize: [0, 8],
            lineStyle: { color: '#a6b8c8', width: 1.5 },
            data: nodes.map((node, index) => ({ name: node.nodeName, x: index * 190, y: 70, itemStyle: { color: index === 0 ? '#35b995' : '#2a90db' } })),
            links: nodes.slice(1).map((node, index) => ({ source: index, target: index + 1 }))
          }]
        };
      };
      onMounted(load);
      return { state, rows, option };
    },
    template: `
      <el-card class="page-card" shadow="never" v-loading="state.loading">
        <div class="page-heading"><div><h2>审批流程图</h2><p>流程定义、节点顺序、候选人规则与时限均来自 MySQL</p></div></div>
        <div v-for="flow in rows" :key="flow.id" class="workflow-card">
          <div class="chart-title"><h3>{{ flow.flowName }}</h3><el-tag type="success" size="small">数据库流程 V{{ flow.version }}</el-tag></div>
          <div class="approval-flowchart definition-flowchart">
            <div class="approval-flow-node passed"><span>1</span><strong>发起</strong><small>业务发起人</small><em>开始</em></div><div class="approval-flow-arrow">→</div>
            <template v-for="(node,index) in flow.nodes" :key="node.nodeOrder">
              <div class="approval-flow-node definition-node"><span>{{ index + 2 }}</span><strong>{{ node.nodeName }}</strong><small>{{ node.approverValue }}</small><em>{{ node.timeLimit }} 小时</em></div><div v-if="index < flow.nodes.length - 1" class="approval-flow-arrow">→</div>
            </template>
          </div>
          <div class="flow-node-legend"><div v-for="node in flow.nodes" :key="node.nodeOrder"><b>{{ node.nodeOrder }}. {{ node.nodeName }}</b><span>{{ node.approverValue }} · 限时 {{ node.timeLimit }} 小时</span></div></div>
        </div>
        <el-alert title="采购业务闭环：发起 → 项目后勤管理员审批 → 项目书记审批 → 供货商知会 → 收货验收 → 入库登记 → 付款审批 → 库存盘点 → 成本核算。" type="info" :closable="false" class="page-help" />
      </el-card>
    `
  };

  const DashboardPage = {
    name: 'DashboardPage',
    props: { scope: { type: String, required: true } },
    setup(props) {
      const currentYear = () => String(new Date().getFullYear());
      const filters = reactive({ year: currentYear(), branch: '', projectId: '', mode: '' });
      const branches = ref([]);
      const data = ref({});
      const title = computed(() => ({ company: '公司看板', branch: '分公司看板', project: '项目看板' }[props.scope]));
      const loadBranches = async () => {
        const response = await api('/api/records?module=organizations&page=1&size=200');
        branches.value = response.records.filter(row => row.type === '分公司');
      };
      const load = async () => {
        try {
          if (props.scope === 'project' && !filters.projectId && state.user.projectId) filters.projectId = state.user.projectId;
          if (props.scope === 'project' && !filters.projectId && isAdmin()) filters.projectId = state.data.projects[0]?.id || '';
          const params = new URLSearchParams({ ...filters });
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
      const pieOption = computed(() => ({
        tooltip: { trigger: 'item', formatter: item => `${item.name}<br/>${money(item.value)} 元（${item.percent}%）` },
        legend: { bottom: 0, textStyle: { color: '#64748b', fontSize: 11 } },
        series: [{ type: 'pie', radius: ['48%', '72%'], center: ['50%', '46%'], label: { show: false }, data: (data.value.business || []).map(item => ({ name: item.name, value: item.value })), color: ['#2a90db', '#35b995', '#e7a447', '#8c78d0'] }]
      }));
      const feeOption = computed(() => ({
        tooltip: { trigger: 'item', formatter: item => `${item.name}<br/>${money(item.value)} 元（${item.percent}%）` },
        legend: { bottom: 0, textStyle: { color: '#64748b', fontSize: 11 } },
        series: [{ type: 'pie', radius: ['45%', '70%'], center: ['50%', '45%'], label: { show: false }, data: (data.value.subcontractCollections || []), color: ['#f59e0b', '#10b981', '#6366f1', '#ef4444', '#14b8a6'] }]
      }));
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
        filters.projectId = props.scope === 'project' ? (state.user.projectId || state.data.projects[0]?.id || '') : '';
        filters.mode = '';
        load();
      };
      watch(() => props.scope, async () => {
        await loadBranches();
        filters.branch = ''; filters.projectId = props.scope === 'project' ? (state.user.projectId || state.data.projects[0]?.id || '') : '';
        load();
      }, { immediate: true });
      return { state, filters, branches, data, title, heroValue, trendOption, pieOption, feeOption, rankOption, money, isAdmin, load, reset, num };
    },
    template: `
      <el-card class="page-card dashboard-page" shadow="never" v-loading="state.loading">
        <div class="page-heading"><div><h2>{{ title }}</h2><p>公司 → 分公司 → 项目三级数据穿透</p></div></div>
        <el-form inline class="dashboard-filter" @submit.prevent="load">
          <el-form-item label="分公司"><el-select v-model="filters.branch" placeholder="请选择" clearable style="width:170px"><el-option v-for="branch in branches" :key="branch.id" :value="branch.name" :label="branch.name" /></el-select></el-form-item>
          <el-form-item label="项目"><el-select v-model="filters.projectId" placeholder="请选择" clearable filterable style="width:210px"><el-option v-for="project in state.data.projects" :key="project.id" :value="project.id" :label="project.name" /></el-select></el-form-item>
          <el-form-item label="模式"><el-select v-model="filters.mode" placeholder="请选择模式" clearable style="width:130px"><el-option value="新模式" label="新模式" /><el-option value="老模式" label="老模式" /></el-select></el-form-item>
          <el-form-item label="年月"><el-date-picker v-model="filters.year" type="year" value-format="YYYY" placeholder="选择年度" style="width:125px" /></el-form-item>
          <el-form-item><el-button @click="reset">重置</el-button><el-button type="primary" @click="load">搜索</el-button></el-form-item>
        </el-form>
        <div class="hero-card">
          <div class="hero-title">累计创效总额<span class="hero-unit">元</span></div>
          <div class="hero-metrics">
            <div><span>项目数量</span><strong>{{ data.projectCount || 0 }}</strong></div>
            <div><span>共管账户余额</span><strong>{{ money(data.accountBalance || 0) }}<small> 元</small></strong></div>
          </div>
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
      const defaultOpenMenus = computed(() => ['数据看板', '品质管理']);
      const pageMeta = computed(() => ({ schema: C.schemas[state.active], menu: findMenu(state.active) }));
      const dashboardScopes = { companyDashboard: 'company', branchDashboard: 'branch', projectDashboard: 'project' };
      const refreshAll = async () => {
        await refreshBootstrap();
        state.tabs = [{ key: 'todo', title: '待办中心' }];
        state.active = 'todo';
      };
      const submitLogin = async () => {
        login.error = '';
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
        } catch (error) { login.error = error.message; refreshCaptcha(); }
        finally { login.loading = false; }
      };
      const fillAccount = account => { login.username = account; login.password = '123456'; };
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
        state, login, loginFormRef, submitLogin, fillAccount, refreshCaptcha, filteredMenus, defaultOpenMenus, pageMeta,
        dashboardScopes, passwordForm, passwordRef, changePassword, openPasswordDialog, logout, forgot,
        openPage, closeTab, closeOtherTabs, iconComponent, serverDate, isAdmin, projectName, num
      };
    },
    template: `
      <section v-if="!state.user" class="login-page">
        <div class="login-backdrop"></div>
        <h1 class="login-brand">中建三局三公司后勤物业管理系统</h1>
        <el-card class="login-card" shadow="always">
          <template #header><h2>欢迎登录</h2></template>
          <el-form ref="loginFormRef" :model="login" @submit.prevent="submitLogin">
            <el-form-item label="用户名/手机号"><el-input v-model="login.username" placeholder="请输入用户名或手机号" autocomplete="username" /></el-form-item>
            <el-form-item label="密码"><el-input v-model="login.password" type="password" placeholder="请输入密码" autocomplete="current-password" show-password /></el-form-item>
            <el-form-item label="验证码">
              <div class="captcha-row">
                <el-input v-model="login.captcha" placeholder="请输入验证码" maxlength="4" />
                <button type="button" class="captcha-image" @click="refreshCaptcha" v-html="state.captcha?.svg || ''"></button>
              </div>
            </el-form-item>
            <p class="login-error">{{ login.error }}</p>
            <el-button class="login-button" type="primary" :loading="login.loading" @click="submitLogin">登录</el-button>
            <el-button class="forgot" link type="primary" @click="forgot">忘记密码？</el-button>
          </el-form>
          <div class="demo-account"><span>演示账号</span><el-button size="small" @click="fillAccount('manager')">管理员 manager</el-button><el-button size="small" @click="fillAccount('user')">普通用户 user</el-button><small>密码均为 123456</small></div>
        </el-card>
        <footer class="login-footer">Version 1.0.1</footer>
      </section>

      <el-container v-else class="app-shell">
        <el-header class="app-header" height="48px">
          <div class="header-left">
            <el-button text @click="state.collapsed = !state.collapsed"><el-icon><Menu /></el-icon></el-button>
            <div class="brand"><el-icon><Setting /></el-icon><strong>中建三局三公司后勤物业管理系统</strong></div>
          </div>
          <div class="header-actions">
            <el-badge :value="state.data.unread || 0" :hidden="!state.data.unread" class="message-badge">
              <el-button text @click="openPage('todo')"><el-icon><Bell /></el-icon><span>消息</span></el-button>
            </el-badge>
            <el-dropdown>
              <span class="user-chip"><el-icon><Avatar /></el-icon>{{ state.user.name }}@{{ state.user.username }}<el-icon><ArrowDown /></el-icon></span>
              <template #dropdown>
                <el-dropdown-menu>
                  <div class="dropdown-user"><strong>{{ state.user.name }}</strong><span>{{ isAdmin() ? '管理员' : '普通用户' }} · {{ state.user.projectId ? projectName(state.user.projectId) : '全部项目' }}</span></div>
                  <el-dropdown-item @click="openPasswordDialog">修改密码</el-dropdown-item>
                  <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </el-header>
        <el-container class="app-body">
          <el-aside :width="state.collapsed ? '0px' : '170px'" class="sidebar">
            <el-menu class="main-menu" :default-active="state.active" :default-openeds="defaultOpenMenus" :collapse="state.collapsed" unique-opened @select="openPage">
              <nav-item v-for="entry in filteredMenus" :key="entry.key || entry.title" :entry="entry" />
            </el-menu>
            <div class="sidebar-footer">项目后勤 · 全周期管理</div>
          </el-aside>
          <el-main class="main-area">
            <div class="workspace-tabs-wrap">
              <el-tabs v-model="state.active" type="card" closable @tab-remove="closeTab">
                <el-tab-pane v-for="tab in state.tabs" :key="tab.key" :name="tab.key"><template #label>{{ tab.title }}</template></el-tab-pane>
              </el-tabs>
              <el-button class="tab-more" text @click="closeOtherTabs"><el-icon><ArrowRight /></el-icon></el-button>
            </div>
            <div class="page-content">
              <generic-list v-if="pageMeta.schema" :key="state.active" :schema-key="state.active" />
              <dashboard-page v-else-if="dashboardScopes[state.active]" :key="state.active" :scope="dashboardScopes[state.active]" />
              <todo-page v-else-if="state.active === 'todo'" :forced-box="'todo'" />
              <todo-page v-else-if="state.active === 'approvalRecords'" :forced-box="'history'" />
              <workflow-page v-else-if="state.active === 'workflowFlow'" />
              <el-empty v-else description="页面不存在" />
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
  app.use(ElementPlus, { locale: ElementPlusLocaleZhCn, size: 'small', zIndex: 3000 });
  for (const [name, component] of Object.entries(ElementPlusIconsVue)) app.component(name, component);
  app.component('chart-box', ChartBox);
  app.component('nav-item', NavItem);
  app.component('workflow-detail', WorkflowDetail);
  app.component('generic-list', GenericList);
  app.component('todo-page', TodoPage);
  app.component('workflow-page', WorkflowPage);
  app.component('dashboard-page', DashboardPage);
  document.addEventListener('DOMContentLoaded', () => app.mount('#app'));
})();

(() => {
  const A = window.App, { state, C, $, $$, esc, money, num, icon, api, isAdmin } = A;
  const paymentModules = C.runtime.paymentModules;
  const pageTitle = schema => `<div class="page-heading"><div><h2>${esc(schema.title)}</h2><p>项目后勤物业全周期业务台账</p></div></div>`;
  const projectOptions = (value = '', includeAll = true) => `${includeAll && isAdmin() ? '<option value="">全部项目</option>' : ''}${(state.data.projects || []).map(p => `<option value="${esc(p.id)}" ${p.id === value ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`;
  const filterBar = (schema = null) => `<form id="filterForm" class="filter-bar">
    <div class="filter-item"><label>关联信息</label><input name="keyword" value="${esc(state.filters.keyword || '')}" placeholder="请输入名称/编号/关键字"></div>
    ${isAdmin() ? `<div class="filter-item"><label>所属项目</label><select name="projectId">${projectOptions(state.filters.projectId || '')}</select></div>` : ''}
    ${!schema?.summary ? `<div class="filter-item"><label>状态</label><select name="status"><option value="">全部状态</option>${['草稿', '待审批', '已审批', '已驳回', '启用', '停用', '已确认'].map(v => `<option ${state.filters.status === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>` : ''}
    <div class="filter-item"><label>所属月份</label><input name="month" type="month" value="${esc(state.filters.month || '')}"></div>
    <div class="search-buttons"><button class="primary" type="submit">${icon('search')}搜索</button><button class="plain-button" type="button" id="resetFilters">${icon('reset')}重置</button></div>
  </form>`;
  const bindFilter = () => {
    $('#filterForm')?.addEventListener('submit', event => { event.preventDefault(); const data = new FormData(event.target); state.filters = Object.fromEntries(data.entries()); state.page = 1; A.renderPage(); });
    $('#resetFilters')?.addEventListener('click', () => { state.filters = {}; state.page = 1; A.renderPage(); });
  };
  const emptyRow = colspan => `<tr><td colspan="${colspan}"><div class="empty-state">${icon('empty')}<p>暂无符合条件的数据</p><p>可调整筛选条件或新增一条记录</p></div></td></tr>`;
  const pagination = (total, page, size) => {
    const pages = Math.max(1, Math.ceil(total / size)); let numbers = '';
    const start = Math.max(1, Math.min(page - 2, pages - 4)), end = Math.min(pages, Math.max(5, page + 2));
    for (let i = start; i <= end; i++) numbers += `<button class="page-button ${i === page ? 'active' : ''}" data-page-number="${i}">${i}</button>`;
    return `<div class="pagination"><button class="page-button" data-page-number="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹</button>${numbers}<button class="page-button" data-page-number="${page + 1}" ${page >= pages ? 'disabled' : ''}>›</button><span>跳转到第</span><input id="jumpPage" type="number" min="1" max="${pages}" value="${page}"><span>页</span><button id="jumpButton" class="page-button">跳转</button><span>每页</span><select id="pageSize">${[10, 20, 50, 100].map(n => `<option value="${n}" ${n === size ? 'selected' : ''}>${n}</option>`).join('')}</select><span>条</span><span class="pagination-summary">共 ${total} 条 · 创建时间倒序</span></div>`;
  };
  const bindPagination = () => {
    $('#pageSize')?.addEventListener('change', event => { state.size = Number(event.target.value); state.page = 1; A.renderPage(); });
    $('#jumpButton')?.addEventListener('click', () => { state.page = Math.max(1, Number($('#jumpPage').value || 1)); A.renderPage(); });
  };
  const toolbar = schema => `<div class="toolbar">
    ${!schema.readonly && !schema.summary ? `<button class="success-button" data-action="new" data-module="${schema.key}">${icon('plus')} 新增</button>` : ''}
    ${isAdmin() && !schema.readonly && !schema.summary ? `<button class="danger-button" data-action="batch-delete" data-module="${schema.key}">${icon('trash')} 删除</button>` : ''}
    <button class="plain-button" data-action="export" data-module="${schema.key}">${icon('export')} 导出 Excel</button>
    ${schema.importable && !schema.summary ? `<button class="plain-button" data-action="import" data-module="${schema.key}">${icon('import')} 导入 Excel</button>` : ''}
    <span class="spacer"></span><span class="toolbar-note">${schema.summary ? '数据由业务明细自动汇总，不可直接修改' : '已选择 <b id="selectedCount">0</b> 条'}</span>
  </div>`;
  const listFields = schema => schema.fields.filter(field => field.list !== false && !['textarea', 'file', 'password'].includes(field.type)).slice(0, 13);
  const renderRows = (schema, rows) => {
    const fields = listFields(schema), statusColumn = schema.workflow && !fields.some(f => f.key === 'status');
    return rows.map((row, index) => `<tr>
      <td class="checkbox-cell"><input type="checkbox" data-select-row="${esc(row.id)}" ${state.selected.has(row.id) ? 'checked' : ''}></td>
      <td class="index-cell">${(state.page - 1) * state.size + index + 1}</td>
      ${fields.map(field => `<td title="${esc(row[field.key] ?? '')}">${A.display(row, field)}</td>`).join('')}
      ${statusColumn ? `<td><span class="status ${A.statusClass(row.status)}">${esc(row.status || '草稿')}</span></td>` : ''}
      <td class="operation-cell"><div class="row-actions">${A.rowActions(schema, row)}</div></td>
    </tr>`).join('');
  };
  const bindSelection = () => {
    $$('[data-select-row]').forEach(box => box.addEventListener('change', () => { box.checked ? state.selected.add(box.dataset.selectRow) : state.selected.delete(box.dataset.selectRow); updateSelected(); }));
    $('#selectAll')?.addEventListener('change', event => { $$('[data-select-row]').forEach(box => { box.checked = event.target.checked; box.dispatchEvent(new Event('change')); }); }); updateSelected();
  };
  const updateSelected = () => { const node = $('#selectedCount'); if (node) node.textContent = state.selected.size; };
  const renderListContent = (schema, rows, total) => {
    const fields = listFields(schema), statusColumn = schema.workflow && !fields.some(f => f.key === 'status');
    $('#listContainer').innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th class="checkbox-cell"><input id="selectAll" type="checkbox" aria-label="全选"></th><th class="index-cell">序号</th>${fields.map(field => `<th>${esc(field.label)}</th>`).join('')}${statusColumn ? '<th>审批状态</th>' : ''}<th class="operation-cell">操作</th></tr></thead><tbody>${rows.length ? renderRows(schema, rows) : emptyRow(fields.length + 4 + (statusColumn ? 1 : 0))}</tbody></table></div>${pagination(total, state.page, state.size)}`;
    bindSelection(); bindPagination();
  };
  const monthOf = row => String(row.month || row.date || row.period || row.paymentDate || row.createdAt || '').slice(0, 7);
  const loadSummary = async schema => {
    const config = schema.summary;
    const responses = await Promise.all(config.sources.map(source => api(`/api/records?module=${source}&page=1&size=10000`).then(data => ({ source, rows: data.records }))));
    const groups = new Map();
    responses.forEach(({ source, rows }) => rows.forEach(row => {
      if (config.approvedOnly && row.status !== '已审批') return;
      if (paymentModules.includes(source) && row.status !== '已审批') return;
      if (config.onlyReceived && row.receiptStatus !== '已收货') return;
      if (config.contains && Object.entries(config.contains).some(([key, value]) => !String(row[key] || '').includes(value))) return;
      const normalized = { ...row, month: monthOf(row) };
      const values = config.group.map(key => normalized[key] || ''); const id = values.join('|');
      if (!groups.has(id)) { const base = { id, _count: 0, _avg: {} }; config.group.forEach((key, i) => base[key] = values[i]); groups.set(id, base); }
      const target = groups.get(id); target._count++;
      schema.fields.forEach(field => {
        if (config.group.includes(field.key) || field.key === 'rank') return;
        if (config.avg?.includes(field.key)) {
          const bucket = target._avg[field.key] || { sum: 0, count: 0 }; bucket.sum += num(row[field.key]); bucket.count++; target._avg[field.key] = bucket;
        } else if (field.key !== 'count') target[field.key] = num(target[field.key]) + num(row[field.key]);
      });
    }));
    const rows = [...groups.values()];
    rows.forEach(row => { if (config.count) row.count = row._count; Object.entries(row._avg).forEach(([key, value]) => row[key] = value.count ? Math.round(value.sum / value.count * 100) / 100 : 0); delete row._avg; delete row._count; });
    if (config.ranking) { rows.sort((a, b) => num(b.totalScore) - num(a.totalScore)); rows.forEach((row, i) => { row.rank = `${i + 1}${i < Math.max(1, Math.ceil(rows.length * .2)) ? ' · 红榜' : num(row.totalScore) < 80 && i >= Math.floor(rows.length * .8) ? ' · 黑榜' : ''}`; }); }
    return rows;
  };
  const filterSummary = rows => rows.filter(row => {
    const f = state.filters, keyword = (f.keyword || '').toLowerCase();
    return (!f.projectId || row.projectId === f.projectId) && (!f.month || monthOf(row).startsWith(f.month) || String(row.period || '').startsWith(f.month))
      && (!keyword || Object.values(row).some(value => String(value).toLowerCase().includes(keyword) || A.projectName(row.projectId).toLowerCase().includes(keyword)));
  });
  A.renderList = async (schema, renderId) => {
    state.selected.clear();
    $('#pageContent').innerHTML = `<section class="panel">${pageTitle(schema)}${schema.help ? `<div class="help-card">${esc(schema.help)}</div>` : ''}${filterBar(schema)}${toolbar(schema)}<div id="listContainer"><div class="empty-state">数据加载中...</div></div></section>`;
    bindFilter();
    try {
      let rows, total;
      if (schema.summary) {
        const all = filterSummary(await loadSummary(schema)); total = all.length; rows = all.slice((state.page - 1) * state.size, state.page * state.size);
      } else {
        const params = new URLSearchParams({ module: schema.key, page: state.page, size: state.size, ...state.filters });
        const data = await api(`/api/records?${params}`); rows = data.records; total = data.total;
      }
      if (renderId !== state.renderId) return;
      state.records = rows; renderListContent(schema, rows, total);
    } catch (e) { if (renderId === state.renderId) $('#listContainer').innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p></div>`; }
  };
  const renderTodo = async (renderId, forcedBox = null) => {
    if (forcedBox) state.todoBox = forcedBox;
    const box = state.todoBox;
    $('#pageContent').innerHTML = `<section class="panel"><div class="panel-tabs">${[['todo', '待办'], ['done', '已办'], ['history', '历史']].map(([key, label]) => `<button class="panel-tab ${box === key ? 'active' : ''}" data-todo-box="${key}">${label}</button>`).join('')}</div><form id="todoFilter" class="filter-bar"><div class="filter-item"><label>关联信息</label><input name="keyword" placeholder="请输入流程/单据/标题" value="${esc(state.filters.keyword || '')}"></div>${isAdmin() ? `<div class="filter-item"><label>单据所属机构</label><select name="projectId">${projectOptions(state.filters.projectId || '')}</select></div>` : ''}<div class="search-buttons"><button class="primary" type="submit">${icon('search')}搜索</button><button id="resetTodo" class="plain-button" type="button">${icon('reset')}重置</button></div></form>${box === 'todo' && isAdmin() ? `<div class="toolbar"><button class="success-button" data-action="batch-pass">✓ 批量通过</button><button class="danger-button" data-action="batch-reject">× 批量驳回</button><span class="toolbar-note">已选择 <b id="selectedCount">0</b> 条</span></div>` : ''}<div id="todoTable"><div class="empty-state">待办加载中...</div></div></section>`;
    $$('[data-todo-box]').forEach(button => button.addEventListener('click', () => { state.todoBox = button.dataset.todoBox; state.selected.clear(); A.renderPage(); }));
    $('#todoFilter').addEventListener('submit', event => { event.preventDefault(); state.filters = Object.fromEntries(new FormData(event.target).entries()); A.renderPage(); });
    $('#resetTodo').addEventListener('click', () => { state.filters = {}; A.renderPage(); });
    try {
      let rows = await api(`/api/todos?box=${box}`), keyword = (state.filters.keyword || '').toLowerCase();
      rows = rows.filter(row => (!state.filters.projectId || row.projectId === state.filters.projectId) && (!keyword || Object.values(row).some(v => String(v).toLowerCase().includes(keyword))));
      if (renderId !== state.renderId) return; state.records = rows;
      $('#todoTable').innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th class="checkbox-cell"><input id="selectAll" type="checkbox"></th><th>序号</th><th>流程名称</th><th>数据编号</th><th>单据上级机构</th><th>单据所属机构</th><th>标题/备注</th><th>流程节点</th><th>节点审批人</th><th>接收时间</th><th>状态</th><th class="operation-cell">操作</th></tr></thead><tbody>${rows.length ? rows.map((row, i) => {
        const project = state.data.projects.find(p => p.id === row.projectId);
        return `<tr><td class="checkbox-cell"><input type="checkbox" data-select-row="${row.id}"></td><td class="index-cell">${i + 1}</td><td>${esc(row.flowName)}</td><td>${esc(row.billNo)}</td><td>${esc(project?.branch || '公司专班')}</td><td>${esc(A.projectName(row.projectId))}</td><td title="${esc(row.title)}">${esc(row.title)}</td><td>${esc(row.currentNode || '完成')}</td><td>${esc(row.approverName || (isAdmin() ? state.user.name : '管理员'))}</td><td>${esc(row.createdAt)}</td><td><span class="status ${A.statusClass(row.status)}">${esc(row.status)}</span></td><td class="operation-cell"><div class="row-actions">${box === 'todo' && isAdmin() ? `<button class="row-action green" data-action="approve" data-id="${row.id}">审核</button>` : `<button class="row-action" data-action="approval-view" data-id="${row.id}">查看</button>`}</div></td></tr>`;
      }).join('') : emptyRow(12)}</tbody></table></div><div class="pagination"><span class="pagination-summary">共 ${rows.length} 条 · 每页 20 条 · 创建时间倒序</span></div>`;
      state.selected.clear(); bindSelection();
    } catch (e) { $('#todoTable').innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  };
  const lineChart = trend => {
    const w = 760, h = 245, left = 58, right = 18, top = 15, bottom = 35, max = Math.max(1000, ...trend.flatMap(p => [num(p.income), num(p.cost), num(p.profit)])) * 1.12;
    const x = i => left + i * (w - left - right) / 11, y = value => top + (max - value) * (h - top - bottom) / max;
    const path = key => trend.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(num(p[key])).toFixed(1)}`).join(' ');
    let grid = ''; for (let i = 0; i <= 4; i++) { const value = max * (4 - i) / 4, yy = top + i * (h - top - bottom) / 4; grid += `<line x1="${left}" y1="${yy}" x2="${w - right}" y2="${yy}" stroke="#edf0f3"/><text x="${left - 8}" y="${yy + 4}" text-anchor="end" font-size="10" fill="#98a1ab">${Math.round(value / 1000)}k</text>`; }
    const series = [['income', '#2b8ed6', '收入'], ['cost', '#e6a348', '成本'], ['profit', '#2bb38a', '利润']];
    return `<svg class="line-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${grid}${trend.map((p, i) => `<text x="${x(i)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#8a949f">${p.month}</text>`).join('')}${series.map(([key, color]) => `<path d="${path(key)}" fill="none" stroke="${color}" stroke-width="2.2"/>${trend.map((p, i) => `<circle cx="${x(i)}" cy="${y(num(p[key]))}" r="2.5" fill="#fff" stroke="${color}" stroke-width="1.5"><title>${p.month}${key}：${money(p[key])}元</title></circle>`).join('')}`).join('')}</svg>`;
  };
  const renderDashboard = async renderId => {
    const filters = { year: state.filters.year || '2026', projectId: state.filters.projectId || '', mode: state.filters.mode || '' };
    $('#pageContent').innerHTML = `<section class="panel"><div class="page-heading"><div><h2>后勤物业数据看板</h2><p>公司 → 分公司 → 项目三级数据实时汇总</p></div></div><form id="dashboardFilter" class="filter-bar"><div class="filter-item"><label>统计年度</label><select name="year">${['2026', '2025', '2024', '2023'].map(y => `<option ${filters.year === y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>${isAdmin() ? `<div class="filter-item"><label>项目</label><select name="projectId">${projectOptions(filters.projectId)}</select></div>` : ''}<div class="filter-item"><label>物业模式</label><select name="mode"><option value="">全部模式</option><option ${filters.mode === '新模式' ? 'selected' : ''}>新模式</option><option ${filters.mode === '老模式' ? 'selected' : ''}>老模式</option></select></div><div class="search-buttons"><button class="primary" type="submit">${icon('search')}查询</button><button type="button" class="plain-button" data-action="dashboard-export">${icon('export')}导出 Excel</button></div></form><div id="dashboardContent"><div class="empty-state">看板数据计算中...</div></div></section>`;
    $('#dashboardFilter').addEventListener('submit', event => { event.preventDefault(); state.filters = Object.fromEntries(new FormData(event.target).entries()); A.renderPage(); });
    try {
      const data = await api(`/api/dashboard?${new URLSearchParams(filters)}`); if (renderId !== state.renderId) return; state.dashboard = data;
      const cards = [['运营总收入', data.income, '收入较去年同期稳步归集', '#eaf4fd'], ['运营总成本', data.cost, '仅统计已审批付款', '#fff5e8'], ['运营总利润', data.profit, `利润率 ${data.profitRate}%`, '#eaf8f2'], ['分包欠缴金额', data.receivable, '五项分包费用欠缴', '#fff0f0'], ['共管账户余额', data.accountBalance, `${data.projectCount} 个统计项目`, '#f0efff'], ['待办审批', data.pending, '需要关注的流程任务', '#edf5fa']];
      const totalBusiness = data.business.reduce((sum, item) => sum + num(item.value), 0), colors = ['#2a90db', '#35b995', '#e7a447', '#8c78d0']; let cursor = 0;
      const gradient = data.business.map((item, i) => { const start = cursor; cursor += totalBusiness ? num(item.value) / totalBusiness * 100 : 0; return `${colors[i % 4]} ${start}% ${cursor}%`; }).join(',') || '#e8edf2 0 100%';
      $('#dashboardContent').innerHTML = `<div class="metric-grid">${cards.map(([label, value, foot, color], i) => `<div class="metric-card" style="--metric-color:${color}"><div class="metric-label">${label}</div><div class="metric-value ${label === '运营总利润' && num(value) < 0 ? 'negative' : ''}">${i === 5 ? value : money(value)}${i === 5 ? '<span class="metric-unit">项</span>' : '<span class="metric-unit">元</span>'}</div><div class="metric-foot">${foot}</div></div>`).join('')}</div><div class="dashboard-grid"><div class="chart-card"><div class="chart-title"><h3>月度收入、成本与利润趋势</h3><div class="chart-legend"><span><i style="background:#2b8ed6"></i>收入</span><span><i style="background:#e6a348"></i>成本</span><span><i style="background:#2bb38a"></i>利润</span></div></div>${lineChart(data.trend)}</div><div class="chart-card"><h3>业务板块收入贡献</h3><div class="donut-wrap"><div class="donut" style="background:conic-gradient(${gradient})"><div class="donut-center"><strong>${money(totalBusiness)}</strong><span>总收入（元）</span></div></div><div class="chart-list">${data.business.map((item, i) => `<span><i style="background:${colors[i % 4]}"></i>${esc(item.name)}<strong>${money(item.value)}</strong></span>`).join('') || '暂无营收数据'}</div></div></div><div class="chart-card dashboard-table"><h3>项目运营排行</h3><div class="table-wrap" style="margin:0;max-width:100%"><table class="data-table"><thead><tr><th>排名</th><th>项目名称</th><th>所属分公司</th><th>运营收入</th><th>运营成本</th><th>运营利润</th><th>利润率</th></tr></thead><tbody>${data.projects.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(p.branch)}</td><td>${money(p.income)}</td><td>${money(p.cost)}</td><td class="${num(p.profit) < 0 ? 'negative' : 'positive'}">${money(p.profit)}</td><td>${num(p.income) ? (num(p.profit) / num(p.income) * 100).toFixed(2) : '0.00'}%</td></tr>`).join('') || emptyRow(7)}</tbody></table></div></div></div>`;
    } catch (e) { $('#dashboardContent').innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  };
  const renderWorkflow = async renderId => {
    $('#pageContent').innerHTML = '<section class="panel"><div class="page-heading"><div><h2>审批流程图</h2><p>与培训教程一致的采购、付款和专项方案审批链</p></div></div><div id="workflowContent"><div class="empty-state">流程加载中...</div></div></section>';
    try {
      const data = await api('/api/records?module=workflowDefinitions&page=1&size=100'); if (renderId !== state.renderId) return;
      $('#workflowContent').innerHTML = data.records.map(flow => `<div class="chart-card" style="margin:12px 15px"><div class="chart-title"><h3>${esc(flow.name)}</h3><span class="status info">${esc(flow.timeLimit)}</span></div><div class="workflow-strip">${String(flow.nodes).split('→').map((node, i, all) => `<div class="workflow-step"><span class="workflow-node">${i + 1}</span><strong>${esc(node.trim())}</strong><p>${i === all.length - 1 ? '流程完成' : '限时审批，超时催办'}</p></div>`).join('')}</div></div>`).join('') + `<div class="help-card">采购业务闭环：采购申请 → 项目书记审批 → 供应商接单 → 发货/物流跟踪 → 收货验收 → 入库登记 → 付款审批 → 库存盘点 → 成本核算。</div>`;
    } catch (e) { $('#workflowContent').innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  };
  A.renderPage = () => {
    const key = state.active, renderId = ++state.renderId; $('#userDropdown').classList.add('hidden');
    if (key === 'dashboard') return renderDashboard(renderId);
    if (key === 'todo') return renderTodo(renderId);
    if (key === 'approvalRecords') return renderTodo(renderId, 'history');
    if (key === 'workflowFlow') return renderWorkflow(renderId);
    const schema = C.schemas[key]; if (schema) return A.renderList(schema, renderId);
    A.openPage('todo');
  };
  A.projectOptions = projectOptions;
  A.monthOf = monthOf;
})();

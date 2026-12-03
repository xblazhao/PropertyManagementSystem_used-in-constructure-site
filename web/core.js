(() => {
  const C = window.WuyeConfig;
  const state = { token: sessionStorage.getItem('wuye_token') || '', user: null, data: {}, tabs: [], active: 'todo', openGroups: new Set(['资源管理', '物业运营', '运营汇总']), page: 1, size: 20, filters: {}, todoBox: 'todo', records: [], selected: new Set(), loading: 0, renderId: 0 };
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  const num = value => Number(value || 0);
  const money = value => num(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateNow = () => (state.data.serverTime || '2026-11-15 12:00:00').slice(0, 10);
  const monthNow = () => dateNow().slice(0, 7);
  const isAdmin = () => state.user?.role === 'ADMIN';
  const paths = {
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>', more: '<path d="M9 6l6 6-6 6"/>', search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M16 16l5 5"/>',
    reset: '<path d="M4 4v6h6M5.5 15a7 7 0 1 0 .5-7L4 10"/>', plus: '<path d="M12 5v14M5 12h14"/>', trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    export: '<path d="M12 3v12M7 10l5 5 5-5M4 17v4h16v-4"/>', import: '<path d="M12 16V4M7 9l5-5 5 5M4 17v4h16v-4"/>', bell: '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 8h18c0-1-3-1-3-8M10 21h4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19 13.5v-3l-2-.7a7 7 0 0 0-.7-1.6l1-1.9-2.1-2.1-1.9 1a7 7 0 0 0-1.6-.7L10.5 2h-3l-.7 2a7 7 0 0 0-1.6.7l-1.9-1-2.1 2.1 1 1.9a7 7 0 0 0-.7 1.6l-2 .7v3l2 .7a7 7 0 0 0 .7 1.6l-1 1.9 2.1 2.1 1.9-1a7 7 0 0 0 1.6.7l.7 2h3l.7-2a7 7 0 0 0 1.6-.7l1.9 1 2.1-2.1-1-1.9a7 7 0 0 0 .7-1.6z" transform="translate(3) scale(.75)"/>',
    todo: '<path d="M9 5h11M9 12h11M9 19h11M3 5l1 1 2-2M3 12l1 1 2-2M3 19l1 1 2-2"/>', dashboard: '<path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M2 20h20"/>',
    quality: '<path d="M12 3l2.5 5 5.5.8-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-.8z"/>', resource: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    plan: '<path d="M5 3h14v18H5zM8 7h8M8 11h8M8 15h5"/>', people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M3 20c0-4 2-7 6-7s6 3 6 7M15 14c3 0 5 2 5 5"/>',
    attendance: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 15l2 2 5-5"/>', assessment: '<path d="M12 3l2.5 5 5.5.8-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-.8zM4 21h16"/>',
    operation: '<path d="M3 21h18M5 18V8l7-5 7 5v10M9 18v-5h6v5"/>', summary: '<path d="M4 4h16v16H4zM8 15v-3M12 15V8M16 15v-5"/>', account: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
    purchase: '<path d="M3 4h2l2 11h11l3-8H6M9 20h.01M17 20h.01"/>', money: '<circle cx="12" cy="12" r="9"/><path d="M8 8l4 4 4-4M12 12v7M8 14h8M8 17h8"/>',
    revenue: '<path d="M4 19V5M4 19h16M7 15l4-5 3 3 5-7"/>', subcontract: '<path d="M4 7h16v12H4zM8 7V4h8v3M4 12h16M10 12v2h4v-2"/>', ci: '<path d="M4 20l5-5 4 3 7-10M15 8h5v5"/>',
    security: '<path d="M12 3l8 3v6c0 5-3 8-8 10-5-2-8-5-8-10V6zM8 12l3 3 5-6"/>', contract: '<path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h6M9 16h6"/>', library: '<path d="M4 4h6v16H4zM10 4h5v16h-5zM16 5l4-1 3 15-4 1z"/>',
    system: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', users: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8"/>', permission: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
    workflow: '<circle cx="6" cy="5" r="2"/><circle cx="18" cy="12" r="2"/><circle cx="6" cy="19" r="2"/><path d="M8 5h4a4 4 0 0 1 4 4v1M16 14v1a4 4 0 0 1-4 4H8"/>', file: '<path d="M6 3h9l4 4v14H6zM15 3v5h4"/>', empty: '<path d="M4 7h16v13H4zM8 7V4h8v3M9 12h6"/>'
  };
  const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.file}</svg>`;
  const toast = (message, type = 'success') => {
    const node = document.createElement('div'); node.className = `toast ${type}`; node.textContent = message;
    $('#toastContainer').appendChild(node); setTimeout(() => node.remove(), type === 'error' ? 5200 : 2800);
  };
  const loading = start => { state.loading += start ? 1 : -1; if (state.loading < 0) state.loading = 0; $('#globalLoading').classList.toggle('hidden', state.loading === 0); };
  const api = async (url, options = {}) => {
    loading(true);
    try {
      const headers = { ...(options.headers || {}) };
      if (state.token) headers.Authorization = `Bearer ${state.token}`;
      if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
      const response = await fetch(url, { ...options, headers });
      const type = response.headers.get('content-type') || '';
      const data = type.includes('json') ? await response.json() : await response.text();
      if (!response.ok) {
        if (response.status === 401 && !url.includes('/login')) showLogin();
        throw new Error(data.error || data.message || `请求失败（${response.status}）`);
      }
      return data;
    } finally { loading(false); }
  };
  const showModal = (title, body, buttons = [], size = '') => {
    $('#modalTitle').textContent = title; $('#modalBody').innerHTML = body; $('#modal').className = `modal ${size}`;
    const footer = $('#modalFooter'); footer.innerHTML = '';
    buttons.forEach(config => {
      const button = document.createElement('button'); button.type = 'button'; button.className = config.className || 'plain-button'; button.textContent = config.label;
      button.addEventListener('click', async () => { if (button.disabled) return; try { const result = await config.onClick?.(button); if (result !== false && config.close !== false) closeModal(); } catch (e) { toast(e.message, 'error'); } });
      footer.appendChild(button);
    });
    footer.classList.toggle('hidden', buttons.length === 0); $('#modalBackdrop').classList.remove('hidden');
  };
  const closeModal = () => $('#modalBackdrop').classList.add('hidden');
  const confirmBox = (message, action, danger = false) => showModal('操作确认', `<p style="line-height:1.8;margin:0">${esc(message)}</p>`, [
    { label: '取消', className: 'plain-button' }, { label: '确定', className: danger ? 'danger-button' : 'primary', onClick: action }
  ], 'small');
  const projectName = id => state.data.projects?.find(p => p.id === id)?.name || id || '全公司';
  const relationName = (type, id) => {
    const source = { project: 'projects', supplier: 'suppliers', employee: 'employees', account: 'accounts', purchase: 'purchases' }[type];
    const row = state.data[source]?.find(item => item.id === id); if (!row) return id || '';
    return row.name || row.accountName || row.orderNo || row.materialName || id;
  };
  const statusClass = status => ({ '已审批': 'approved', '已通过': 'approved', '已签订': 'approved', '已缴清': 'success', '正常': 'success', '启用': 'success', '在职': 'success', '合作中': 'success', '待审批': 'pending', '审批中': 'pending', '部分缴纳': 'warning', '已驳回': 'rejected', '停用': 'danger', '离职': 'danger', '草稿': 'info', '未提交': 'info', '已收货': 'success', '未收货': 'warning' }[status] || 'info');
  const display = (row, field) => {
    const value = row?.[field.key]; if (value == null || value === '') return '<span style="color:#b1b7be">—</span>';
    if (['project', 'supplier', 'employee', 'account', 'purchase'].includes(field.type)) return esc(relationName(field.type, value));
    if (field.key === 'projectId') return esc(projectName(value));
    if (field.money || (field.type === 'number' && /amount|income|cost|price|balance|profit|saving|cap|salary|budget|deposit|payable|received|arrears/i.test(field.key))) return `<span class="money">${money(value)}</span>`;
    if (['status', 'receiptStatus', 'employmentStatus', 'qualification'].includes(field.key)) return `<span class="status ${statusClass(value)}">${esc(value)}</span>`;
    return esc(value);
  };
  const showLogin = () => {
    closeModal();
    state.token = ''; state.user = null; sessionStorage.removeItem('wuye_token'); $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden'); loadCaptcha();
  };
  const loadCaptcha = async () => { try { const data = await api('/api/captcha'); $('#captchaImage').innerHTML = data.svg; $('#captchaImage').dataset.id = data.id; $('#captcha').value = ''; } catch (e) { $('#loginError').textContent = e.message; } };
  const refreshBootstrap = async () => { state.data = await api('/api/bootstrap'); state.user = state.data.user; renderUser(); return state.data; };
  const renderUser = () => {
    $('#currentUser').textContent = `${state.user.name}@${state.user.username}`; $('#userAvatar').innerHTML = icon('user');
    $('#dropdownName').textContent = state.user.name; $('#dropdownRole').textContent = `${isAdmin() ? '管理员' : '普通用户'} · ${state.user.projectId ? projectName(state.user.projectId) : '全部项目'}`;
    $('#messageCount').textContent = state.data.unread || 0; $('#messageCount').classList.toggle('hidden', !state.data.unread);
  };
  const findMenu = key => {
    let found = null; const walk = items => items.forEach(entry => { if (entry.key === key) found = entry; if (entry.children) walk(entry.children); }); walk(C.menus); return found;
  };
  const renderNav = () => {
    const renderItems = items => items.map(entry => {
      if (entry.admin && !isAdmin()) return '';
      if (entry.children) {
        const open = state.openGroups.has(entry.title) || entry.children.some(child => child.key === state.active);
        return `<div class="nav-group ${entry.nested ? 'nested' : ''} ${open ? 'open' : ''}"><button class="nav-group-title" data-group="${esc(entry.title)}">${icon(entry.icon)}<span>${esc(entry.title)}</span><span class="nav-arrow">›</span></button><div class="nav-children">${renderItems(entry.children)}</div></div>`;
      }
      return `<button class="nav-item ${state.active === entry.key ? 'active' : ''}" data-page="${entry.key}">${icon(entry.icon)}<span>${esc(entry.title)}</span></button>`;
    }).join('');
    $('#mainNav').innerHTML = renderItems(C.menus);
  };
  const renderTabs = () => {
    $('#workspaceTabs').innerHTML = state.tabs.map(tab => `<button class="workspace-tab ${tab.key === state.active ? 'active' : ''}" data-tab="${tab.key}"><span>${esc(tab.title)}</span>${state.tabs.length > 1 ? '<span class="tab-close" data-close="' + tab.key + '">×</span>' : ''}</button>`).join('');
  };
  const openPage = key => {
    const schema = C.schemas[key], menu = findMenu(key); if (!schema && !menu) return;
    if (!state.tabs.some(tab => tab.key === key)) state.tabs.push({ key, title: schema?.title || menu.title });
    state.active = key; state.page = 1; state.filters = {}; state.selected.clear();
    if (window.innerWidth <= 760) $('#sidebar').classList.add('collapsed');
    renderNav(); renderTabs(); App.renderPage();
  };
  const activatePage = key => { state.active = key; state.page = 1; state.filters = {}; state.selected.clear(); renderNav(); renderTabs(); App.renderPage(); };
  const bindShell = () => {
    $('#mainNav').addEventListener('click', event => { const page = event.target.closest('[data-page]'), group = event.target.closest('[data-group]'); if (page) openPage(page.dataset.page); if (group) { const title = group.dataset.group; state.openGroups.has(title) ? state.openGroups.delete(title) : state.openGroups.add(title); renderNav(); } });
    $('#workspaceTabs').addEventListener('click', event => {
      const close = event.target.closest('[data-close]'); if (close) { event.stopPropagation(); const key = close.dataset.close, index = state.tabs.findIndex(t => t.key === key); state.tabs = state.tabs.filter(t => t.key !== key); if (state.active === key) activatePage(state.tabs[Math.max(0, index - 1)]?.key || 'todo'); else renderTabs(); return; }
      const tab = event.target.closest('[data-tab]'); if (tab) activatePage(tab.dataset.tab);
    });
    $('#collapseSidebar').addEventListener('click', () => $('#sidebar').classList.toggle('collapsed'));
    $('#closeOtherTabs').addEventListener('click', () => { const current = state.tabs.find(t => t.key === state.active) || { key: 'todo', title: '待办中心' }; state.tabs = [current]; renderTabs(); });
    $('#messageButton').addEventListener('click', () => openPage('todo'));
    $('#userMenuButton').addEventListener('click', () => $('#userDropdown').classList.toggle('hidden'));
    $('#logoutButton').addEventListener('click', async () => { try { await api('/api/logout', { method: 'POST' }); } catch {} showLogin(); });
    $('#forgotPassword').addEventListener('click', () => showModal('找回密码', '<p style="line-height:1.9;margin:0">请联系公司物业专班管理员核实身份后重置密码。<br>管理员账户：<strong>manager</strong><br>系统不会通过短信或邮件发送您的现有密码。</p>', [{ label: '我知道了', className: 'primary' }], 'small'));
    $('#changePasswordButton').addEventListener('click', () => App.changePassword?.());
  };
  const init = async () => {
    if (window.innerWidth <= 760) $('#sidebar').classList.add('collapsed');
    $('#togglePassword').innerHTML = icon('eye'); $('#brandMark').innerHTML = icon('gear'); $('#bellIcon').innerHTML = icon('bell'); $('#collapseSidebar').innerHTML = icon('menu'); $('#closeOtherTabs').innerHTML = icon('more'); $('#closeModal').innerHTML = icon('close');
    bindShell(); $('#closeModal').addEventListener('click', closeModal); $('#modalBackdrop').addEventListener('click', e => { if (e.target === $('#modalBackdrop')) closeModal(); });
    $('#captchaImage').addEventListener('click', loadCaptcha);
    $('#togglePassword').addEventListener('click', () => { const input = $('#password'); input.type = input.type === 'password' ? 'text' : 'password'; });
    $$('.demo-account [data-account]').forEach(button => button.addEventListener('click', () => { $('#username').value = button.dataset.account; $('#password').value = '123456'; $('#captcha').focus(); }));
    $('#loginForm').addEventListener('submit', async event => {
      event.preventDefault(); $('#loginError').textContent = ''; const button = $('#loginButton'); button.disabled = true; button.textContent = '登录中...';
      try {
        const result = await api('/api/login', { method: 'POST', body: JSON.stringify({ username: $('#username').value, password: $('#password').value, captcha: $('#captcha').value, captchaId: $('#captchaImage').dataset.id }) });
        state.token = result.token; sessionStorage.setItem('wuye_token', result.token); await refreshBootstrap(); state.tabs = [{ key: 'todo', title: '待办中心' }]; state.active = 'todo';
        $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden'); renderNav(); renderTabs(); App.renderPage();
      } catch (e) { $('#loginError').textContent = e.message; loadCaptcha(); } finally { button.disabled = false; button.textContent = '登录'; }
    });
    $('#pageContent').addEventListener('click', event => {
      const page = event.target.closest('[data-goto]'); if (page) return openPage(page.dataset.goto);
      const action = event.target.closest('[data-action]'); if (action) return App.handleAction?.(action);
      const pageButton = event.target.closest('[data-page-number]'); if (pageButton && !pageButton.disabled) { state.page = Number(pageButton.dataset.pageNumber); App.renderPage(); }
    });
    if (state.token) {
      try { await refreshBootstrap(); $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden'); state.tabs = [{ key: 'todo', title: '待办中心' }]; renderNav(); renderTabs(); App.renderPage(); }
      catch { showLogin(); }
    } else loadCaptcha();
  };
  window.App = { state, C, $, $$, esc, num, money, dateNow, monthNow, isAdmin, icon, toast, api, showModal, closeModal, confirmBox, projectName, relationName, statusClass, display, showLogin, refreshBootstrap, renderNav, renderTabs, openPage, activatePage, init, findMenu };
})();

(() => {
  const A = window.App, { state, C, $, $$, esc, money, num, icon, api, isAdmin } = A;
  const editable = field => !field.auto && !field.readonly;
  const fieldOptions = (field, value) => {
    if (field.type === 'project') return A.projectOptions(value, false);
    const source = { supplier: 'suppliers', employee: 'employees', account: 'accounts', purchase: 'purchases' }[field.type];
    if (source) {
      let rows = state.data[source] || [];
      if (field.type === 'purchase') rows = rows.filter(row => row.receiptStatus === '已收货' && num(row.actualAmount) > num(row.paidAmount));
      return `<option value="">请选择${esc(field.label)}</option>` + rows.map(row => {
        const label = field.type === 'purchase' ? `${row.orderNo}｜${row.materialName}｜可付 ${money(num(row.actualAmount) - num(row.paidAmount))} 元` : field.type === 'account' ? `${row.accountName}｜余额 ${money(row.balance)} 元` : field.type === 'employee' ? `${row.name}｜${row.category}` : row.name;
        return `<option value="${esc(row.id)}" ${row.id === value ? 'selected' : ''}>${esc(label)}</option>`;
      }).join('');
    }
    return '<option value="">请选择</option>' + (field.options || []).map(option => {
      const val = typeof option === 'object' ? option.value : option, label = typeof option === 'object' ? option.label : option;
      return `<option value="${esc(val)}" ${String(val) === String(value ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('');
  };
  const defaultValue = (field, row) => {
    if (row && row[field.key] != null) return row[field.key];
    if (field.key === 'projectId') return state.user.projectId || state.data.projects[0]?.id || '';
    if (field.type === 'month') return A.monthNow();
    if (field.type === 'date') return A.dateNow();
    if (field.key === 'purchaseDate' || field.key === 'paymentDate' || field.key === 'scoreDate') return A.dateNow();
    if (field.key === 'longitude' || field.key === 'latitude' || field.key === 'radius') { const p = state.data.projects.find(p => p.id === (row?.projectId || state.user.projectId) ) || state.data.projects[0]; return p?.[field.key] ?? ''; }
    if (field.key === 'status' && !C.schemas[state.active]?.workflow) return field.options?.[0]?.value || field.options?.[0] || '';
    return '';
  };
  const inputHtml = (field, row) => {
    const value = defaultValue(field, row), required = field.required || (!row && field.requiredOnCreate);
    const attrs = `${required ? 'required' : ''} ${field.min != null ? `min="${field.min}"` : ''} ${field.max != null ? `max="${field.max}"` : ''} ${field.step ? `step="${field.step}"` : field.type === 'number' ? 'step="any"' : ''} placeholder="${esc(field.placeholder || '请输入' + field.label)}"`;
    let control;
    if (['select', 'project', 'supplier', 'employee', 'account', 'purchase'].includes(field.type)) {
      const disabled = field.type === 'project' && !isAdmin() ? 'disabled' : '';
      control = `<select name="${field.key}" ${required ? 'required' : ''} ${disabled}>${fieldOptions(field, value)}</select>`;
    } else if (field.type === 'textarea') control = `<textarea name="${field.key}" ${attrs}>${esc(value)}</textarea>`;
    else if (field.type === 'file') {
      control = `<input name="${field.key}" type="file" ${required && !row?.fileName ? 'required' : ''} accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg"><span class="field-help">支持 PDF、Office 文档及图片，单个附件不超过 10MB</span>${row?.fileName ? `<span class="file-current">当前附件：${esc(row.fileName)}</span>` : ''}`;
    } else {
      const type = field.type === 'datetime-local' ? 'datetime-local' : field.type;
      const formatted = type === 'datetime-local' ? String(value).replace(' ', 'T').slice(0, 16) : value;
      control = `<input name="${field.key}" type="${type}" value="${esc(formatted)}" ${attrs}>`;
    }
    return `<div class="form-field ${field.full || field.type === 'textarea' || field.type === 'file' ? 'full' : ''}"><label class="${required ? 'required' : ''}">${esc(field.label)}</label>${control}${field.help ? `<span class="field-help">${esc(field.help)}</span>` : ''}</div>`;
  };
  const readAsDataUrl = file => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('附件读取失败')); reader.readAsDataURL(file); });
  const collect = async (schema, form, row) => {
    if (!form.reportValidity()) throw new Error('请完整填写必填项');
    const result = {};
    for (const field of schema.fields.filter(editable)) {
      const input = form.elements.namedItem(field.key); if (!input) continue;
      if (field.type === 'file') {
        const selected = input.files?.[0]; if (!selected) continue;
        if (selected.size > 10 * 1024 * 1024) throw new Error(`附件 ${selected.name} 超过 10MB`);
        if (field.key === 'photos') { result.photoName = selected.name; result.photoContent = await readAsDataUrl(selected); }
        else { result.fileName = selected.name; result.fileContent = await readAsDataUrl(selected); }
      } else if (field.type === 'number') result[field.key] = input.value === '' ? 0 : Number(input.value);
      else result[field.key] = input.value;
    }
    if (schema.key === 'users' && row && !result.password) delete result.password;
    return result;
  };
  const openForm = (schema, row = null) => {
    const fields = schema.fields.filter(editable);
    const saveButtons = schema.workflow ? [
      { label: '保存草稿', className: 'plain-button', onClick: button => save(schema, row, false, button) },
      { label: '保存并提交', className: 'primary', onClick: button => save(schema, row, true, button) }
    ] : [{ label: '保存', className: 'primary', onClick: button => save(schema, row, false, button) }];
    A.showModal(`${row?.id ? '编辑' : '新增'}${schema.title}`, `<form id="recordForm" class="form-grid">${fields.map(field => inputHtml(field, row)).join('')}</form>${schema.workflow ? '<div class="help-card" style="margin:15px 0 0">保存草稿后可继续编辑；保存并提交后进入审批流程，审批中不可修改。</div>' : ''}`, [
      { label: '取消', className: 'plain-button' }, ...saveButtons
    ], 'large');
    const form = $('#recordForm');
    form.addEventListener('submit', event => event.preventDefault());
    if (schema.key === 'attendance' || schema.key === 'projectLocations') {
      form.elements.projectId?.addEventListener('change', event => { const project = state.data.projects.find(p => p.id === event.target.value); if (project) ['longitude', 'latitude', 'radius'].forEach(key => { if (form.elements[key]) form.elements[key].value = project[key] || ''; }); });
    }
    if (schema.key === 'purchases') {
      const amountNote = document.createElement('div'); amountNote.className = 'help-card computed-amount'; amountNote.style.gridColumn = '1/-1'; form.appendChild(amountNote);
      const update = () => { amountNote.textContent = `订单金额自动计算：${money(num(form.elements.quantity.value) * num(form.elements.price.value))} 元`; }; form.elements.quantity.addEventListener('input', update); form.elements.price.addEventListener('input', update); update();
    }
  };
  const save = async (schema, row, submit, button) => {
    button.disabled = true; button.textContent = '保存中...';
    try {
      const values = await collect(schema, $('#recordForm'), row);
      const editing = Boolean(row?.id);
      const saved = await api(editing ? `/api/records/${schema.key}/${row.id}` : `/api/records/${schema.key}/new`, { method: editing ? 'PUT' : 'POST', body: JSON.stringify(values) });
      if (submit) await api(`/api/records/${schema.key}/${saved.id}/submit`, { method: 'POST' });
      await A.refreshBootstrap(); A.toast(submit ? '保存成功，已提交审批' : '保存成功'); A.renderPage();
    } finally { button.disabled = false; button.textContent = submit ? '保存并提交' : schema.workflow ? '保存草稿' : '保存'; }
  };
  const viewRecord = (schema, row) => {
    const fields = schema.fields.filter(field => field.type !== 'password');
    const extras = [{ key: 'createdName', label: '创建人' }, { key: 'createdAt', label: '创建时间' }, { key: 'approverName', label: '审批人' }, { key: 'approvalComment', label: '审批意见' }];
    A.showModal(`${schema.title}详情`, `<div class="detail-grid">${[...fields, ...extras].filter(field => row[field.key] != null && row[field.key] !== '').map(field => `<div class="detail-item"><label>${esc(field.label)}</label><span>${A.display(row, field)}</span></div>`).join('')}${row.fileName ? `<div class="detail-item"><label>附件</label><span>${esc(row.fileName)}（${Math.ceil(num(row.fileSize) / 1024)} KB）</span></div>` : ''}</div>`, [{ label: '关闭', className: 'primary' }], 'large');
  };
  A.rowActions = (schema, row) => {
    const buttons = [`<button class="row-action" data-action="view" data-module="${schema.key}" data-id="${esc(row.id)}">查看</button>`];
    const locked = ['已审批', '待审批', '已签订'].includes(row.status);
    if (schema.key === 'purchases' && row.status === '已审批' && row.receiptStatus !== '已收货') buttons.push(`<button class="row-action green" data-action="receive" data-id="${row.id}">收货</button>`);
    if (!schema.readonly && !schema.summary && !locked) buttons.push(`<button class="row-action" data-action="edit" data-module="${schema.key}" data-id="${esc(row.id)}">编辑</button>`);
    if (schema.workflow && ['草稿', '已驳回', undefined, ''].includes(row.status)) buttons.push(`<button class="row-action orange" data-action="submit" data-module="${schema.key}" data-id="${esc(row.id)}">提交</button>`);
    if (schema.key === 'purchases') buttons.push(`<button class="row-action" data-action="repeat" data-id="${row.id}">复购</button>`);
    if (schema.key === 'library' && row.fileName) buttons.push(`<button class="row-action green" data-action="download" data-id="${row.id}">下载</button>`);
    if (isAdmin() && !schema.readonly && !schema.summary && !locked) buttons.push(`<button class="row-action red" data-action="delete" data-module="${schema.key}" data-id="${esc(row.id)}">删除</button>`);
    return buttons.join('');
  };
  const findRow = (module, id) => state.records.find(row => String(row.id) === String(id));
  const submitRecord = (module, id) => A.confirmBox('确定提交该记录进入审批流程吗？提交后审批期间不可修改。', async () => { await api(`/api/records/${module}/${id}/submit`, { method: 'POST' }); await A.refreshBootstrap(); A.toast('已提交审批'); A.renderPage(); });
  const deleteRecord = (module, id) => A.confirmBox('删除后不可恢复，确定删除这条记录吗？', async () => { await api(`/api/records/${module}/${id}`, { method: 'DELETE' }); A.toast('删除成功'); A.renderPage(); }, true);
  const receive = row => {
    A.showModal('采购收货验收', `<form id="receiveForm" class="form-grid"><div class="form-field full"><div class="help-card" style="margin:0">订单 ${esc(row.orderNo)}｜${esc(row.materialName)}｜订单金额 ${money(row.amount)} 元</div></div><div class="form-field"><label class="required">实收数量</label><input name="actualQuantity" type="number" min="0.01" step="any" value="${esc(row.actualQuantity || row.quantity)}" required></div><div class="form-field"><label class="required">实收单价</label><input name="actualPrice" type="number" min="0" step="any" value="${esc(row.actualPrice || row.price)}" required></div><div class="form-field full"><label>验收备注</label><textarea name="receiptRemark" placeholder="可记录数量、质量等异常情况"></textarea></div></form>`, [
      { label: '取消', className: 'plain-button' }, { label: '确认收货并入库', className: 'primary', onClick: async () => {
        const form = $('#receiveForm'); if (!form.reportValidity()) return false; const values = Object.fromEntries(new FormData(form).entries()); values.actualQuantity = Number(values.actualQuantity); values.actualPrice = Number(values.actualPrice);
        await api(`/api/records/purchases/${row.id}/receive`, { method: 'POST', body: JSON.stringify(values) }); await A.refreshBootstrap(); A.toast('收货成功，已生成收货单号'); A.renderPage();
      } }
    ]);
  };
  const approvalView = (approval, editable = false) => {
    const history = Array.isArray(approval.history) ? approval.history : [];
    A.showModal(editable ? '流程审核' : '流程审批详情', `<div class="detail-grid"><div class="detail-item"><label>流程名称</label><span>${esc(approval.flowName)}</span></div><div class="detail-item"><label>数据编号</label><span>${esc(approval.billNo)}</span></div><div class="detail-item"><label>所属项目</label><span>${esc(A.projectName(approval.projectId))}</span></div><div class="detail-item"><label>当前节点</label><span>${esc(approval.currentNode)}</span></div><div class="detail-item"><label>发起人</label><span>${esc(approval.initiatorName)}</span></div><div class="detail-item"><label>发起时间</label><span>${esc(approval.createdAt)}</span></div><div class="detail-item"><label>审批标题</label><span>${esc(approval.title)}</span></div><div class="detail-item"><label>金额/得分</label><span>${money(approval.amount)}</span></div></div>${history.length ? `<h4>审批记录</h4><div class="timeline">${history.map(item => `<div class="timeline-item"><strong>${esc(item.node)} · ${esc(item.action)}</strong><p>${esc(item.approverName)}｜${esc(item.createdAt)}</p><p>${esc(item.comment || '无意见')}</p></div>`).join('')}</div>` : ''}${editable ? '<div style="margin-top:15px"><label>审批意见</label><textarea id="approvalComment" class="approval-comment" placeholder="请输入审批意见（驳回时建议填写原因）"></textarea></div>' : approval.comment ? `<div class="help-card">审批意见：${esc(approval.comment)}</div>` : ''}`, editable ? [
      { label: '取消', className: 'plain-button' }, { label: '驳回', className: 'danger-button', onClick: () => approve(approval.id, 'reject') }, { label: '通过', className: 'primary', onClick: () => approve(approval.id, 'pass') }
    ] : [{ label: '关闭', className: 'primary' }], 'large');
  };
  const approve = async (id, action) => { await api(`/api/approvals/${id}`, { method: 'POST', body: JSON.stringify({ action, comment: $('#approvalComment')?.value || '' }) }); await A.refreshBootstrap(); A.toast(action === 'pass' ? '审批已通过，业务数据已联动更新' : '已驳回，发起人可修改后重新提交'); A.renderPage(); };
  const batchApprove = action => {
    if (!state.selected.size) return A.toast('请先选择要处理的待办', 'error');
    A.showModal(action === 'pass' ? '批量通过' : '批量驳回', '<textarea id="batchComment" class="approval-comment" placeholder="请输入统一审批意见"></textarea>', [{ label: '取消', className: 'plain-button' }, { label: '确定', className: action === 'pass' ? 'primary' : 'danger-button', onClick: async () => {
      for (const id of state.selected) await api(`/api/approvals/${id}`, { method: 'POST', body: JSON.stringify({ action, comment: $('#batchComment').value }) });
      state.selected.clear(); await A.refreshBootstrap(); A.toast('批量审批完成'); A.renderPage();
    } }], 'small');
  };
  const downloadBlob = async (url, filename) => {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${state.token}` } }); if (!response.ok) { const data = await response.json(); throw new Error(data.error || '下载失败'); }
    const blob = await response.blob(), link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const csvText = (schema, rows) => {
    const fields = schema.fields.filter(f => f.list !== false && f.type !== 'file' && f.type !== 'password');
    const safe = value => { let text = String(value ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; };
    return '﻿' + [fields.map(f => safe(f.label)).join(','), ...rows.map(row => fields.map(f => safe(f.type === 'project' || f.key === 'projectId' ? A.projectName(row[f.key]) : ['supplier', 'employee', 'account', 'purchase'].includes(f.type) ? A.relationName(f.type, row[f.key]) : row[f.key])).join(','))].join('\r\n');
  };
  const saveText = (text, name) => { const blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); };
  const exportModule = async schema => {
    if (schema.summary) return saveText(csvText(schema, state.records), `${schema.title}.csv`);
    await downloadBlob(`/api/export?${new URLSearchParams({ module: schema.key, ...state.filters })}`, `${schema.title}.csv`); A.toast('导出成功');
  };
  const parseCsv = text => {
    const rows = []; let row = [], value = '', quoted = false;
    for (let i = 0; i < text.length; i++) { const char = text[i]; if (char === '"') { if (quoted && text[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; } else if (char === ',' && !quoted) { row.push(value); value = ''; } else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[i + 1] === '\n') i++; row.push(value); if (row.some(v => v.trim())) rows.push(row); row = []; value = ''; } else value += char; }
    row.push(value); if (row.some(v => v.trim())) rows.push(row); return rows;
  };
  const importModule = schema => {
    A.showModal(`导入${schema.title}`, `<div class="help-card" style="margin:0 0 14px">请先导出模板，保留首行字段名称。支持 UTF-8/GBK 编码 CSV 文件（Excel 可另存为 CSV），单次最多 500 条。项目、供应商等关联字段请填写系统 ID。</div><input id="importFile" type="file" accept=".csv" class="control" style="width:100%;padding:7px"><div id="importProgress" class="field-help" style="margin-top:12px"></div>`, [
      { label: '取消', className: 'plain-button' }, { label: '开始导入', className: 'primary', onClick: async button => {
        const file = $('#importFile').files[0]; if (!file) throw new Error('请选择 CSV 文件');
        const buffer = await file.arrayBuffer(); let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('gb18030').decode(buffer); }
        const rows = parseCsv(text.replace(/^﻿/, '')); if (rows.length < 2) throw new Error('文件中没有可导入数据'); if (rows.length > 501) throw new Error('单次最多导入 500 条');
        const headers = rows[0].map(header => schema.fields.find(field => field.label === header.trim())?.key || header.trim()); let success = 0, errors = [];
        button.disabled = true;
        for (let i = 1; i < rows.length; i++) {
          const record = {}; headers.forEach((key, index) => { if (key && rows[i][index] !== '') record[key] = rows[i][index]; });
          try { await api(`/api/records/${schema.key}/new`, { method: 'POST', body: JSON.stringify(record) }); success++; } catch (e) { errors.push(`第 ${i + 1} 行：${e.message}`); }
          $('#importProgress').textContent = `已处理 ${i}/${rows.length - 1} 条，成功 ${success} 条`;
        }
        await A.refreshBootstrap(); A.renderPage(); if (errors.length) { A.toast(`成功 ${success} 条，失败 ${errors.length} 条。${errors[0]}`, 'error'); return false; } A.toast(`成功导入 ${success} 条数据`);
      } }
    ]);
  };
  const batchDelete = module => {
    if (!state.selected.size) return A.toast('请先选择要删除的记录', 'error');
    A.confirmBox(`确定删除选中的 ${state.selected.size} 条记录吗？已审批数据将被跳过。`, async () => {
      let success = 0, errors = 0; for (const id of state.selected) { try { await api(`/api/records/${module}/${id}`, { method: 'DELETE' }); success++; } catch { errors++; } }
      state.selected.clear(); A.toast(`删除完成：成功 ${success} 条${errors ? `，失败 ${errors} 条` : ''}`, errors ? 'error' : 'success'); A.renderPage();
    }, true);
  };
  A.changePassword = () => A.showModal('修改密码', '<form id="passwordForm" class="form-grid"><div class="form-field full"><label class="required">当前密码</label><input name="oldPassword" type="password" required autocomplete="current-password"></div><div class="form-field full"><label class="required">新密码</label><input name="newPassword" type="password" minlength="6" required autocomplete="new-password"></div><div class="form-field full"><label class="required">确认新密码</label><input name="confirmPassword" type="password" minlength="6" required autocomplete="new-password"></div></form>', [{ label: '取消', className: 'plain-button' }, { label: '确认修改', className: 'primary', onClick: async () => {
    const form = $('#passwordForm'); if (!form.reportValidity()) return false; const values = Object.fromEntries(new FormData(form).entries()); if (values.newPassword !== values.confirmPassword) throw new Error('两次输入的新密码不一致');
    await api('/api/password', { method: 'POST', body: JSON.stringify(values) }); A.toast('密码修改成功，下次登录请使用新密码');
  } }], 'small');
  A.handleAction = async element => {
    const action = element.dataset.action, module = element.dataset.module, id = element.dataset.id, schema = C.schemas[module], row = module && id ? findRow(module, id) : null;
    try {
      if (action === 'new') return openForm(schema);
      if (action === 'view') return viewRecord(schema, row);
      if (action === 'edit') return openForm(schema, row);
      if (action === 'repeat') { const copy = { ...row, status: '草稿', receiptStatus: '未收货', actualAmount: 0, paidAmount: 0 }; delete copy.id; delete copy.billNo; delete copy.orderNo; return openForm(C.schemas.purchases, copy); }
      if (action === 'submit') return submitRecord(module, id);
      if (action === 'delete') return deleteRecord(module, id);
      if (action === 'batch-delete') return batchDelete(module);
      if (action === 'receive') return receive(row);
      if (action === 'approve') return approvalView(findRow('workflowApprovals', id), true);
      if (action === 'approval-view') return approvalView(findRow('workflowApprovals', id));
      if (action === 'batch-pass') return batchApprove('pass');
      if (action === 'batch-reject') return batchApprove('reject');
      if (action === 'export') return await exportModule(schema);
      if (action === 'import') return importModule(schema);
      if (action === 'download') return await downloadBlob(`/api/file?id=${id}`, `${row.fileName || '附件'}`);
      if (action === 'dashboard-export') {
        const pseudo = { fields: [{ key: 'name', label: '项目名称' }, { key: 'branch', label: '所属分公司' }, { key: 'income', label: '运营收入' }, { key: 'cost', label: '运营成本' }, { key: 'profit', label: '运营利润' }] };
        return saveText(csvText(pseudo, state.dashboard?.projects || []), '数据看板.csv');
      }
    } catch (e) { A.toast(e.message, 'error'); }
  };
})();

/* ==========================================================================
   ui-modals.js — 账户/投资/互转/项目/记一笔/流水编辑/极速悬浮球弹窗及备份管理
   ========================================================================== */
function selectAccountType(type) {
  document.getElementById('accTypeInput').value = type;
  document.getElementById('pillAsset').className = type === 'asset' ? 'radio-pill active-green' : 'radio-pill';
  document.getElementById('pillLiability').className = type === 'liability' ? 'radio-pill active-red' : 'radio-pill';
}

let pendingAddAccountCategory = 'bank';

function openAddAccountModal(presetCategory = 'bank') {
  const cat = VALID_ACCOUNT_CATEGORIES.includes(presetCategory) ? presetCategory : 'bank';
  if (cat === 'invest') {
    openInvestModal();
    return;
  }
  pendingAddAccountCategory = cat;
  const titleMap = {
    bank: '添加银行账户',
    fd: '添加定期存款',
    epf: '添加 EPF 账户'
  };
  document.getElementById('accountModalTitle').textContent = titleMap[cat] || '添加账户';
  document.getElementById('editAccountId').value = '';
  document.getElementById('accNameInput').value = '';
  document.getElementById('accInitialInput').value = '0';
  document.getElementById('accTypeGroup').classList.toggle('hidden', cat !== 'bank');
  document.getElementById('accBalanceLabel').textContent = '起始金额 (默认为 0)';
  document.getElementById('accBalanceHint').classList.toggle('hidden', cat !== 'bank');
  document.getElementById('accCalibrateGroup').classList.add('hidden');
  const invRedirAdd = document.getElementById('accInvestRedirectGroup');
  if (invRedirAdd) invRedirAdd.classList.add('hidden');
  const epfGrpAdd = document.getElementById('epfUpdateGroup');
  if (epfGrpAdd) epfGrpAdd.classList.add('hidden');
  const epfUnlockAdd = document.getElementById('epfUnlockInitBtn');
  if (epfUnlockAdd) epfUnlockAdd.classList.add('hidden');
  document.getElementById('accInitialInput').readOnly = false;
  const fdGroup = document.getElementById('fdFieldsGroup');
  if (fdGroup) {
    fdGroup.classList.toggle('hidden', cat !== 'fd');
    if (cat === 'fd') {
      document.getElementById('fdRateInput').value = '';
      document.getElementById('fdTenureInput').value = '';
      document.getElementById('fdStartDateInput').value = getTodayISO();
      document.getElementById('fdMaturityDateInput').value = '';
      updateFdInterestPreview();
    }
  }
  toggleModalDeleteBtn('accountForm', false);
  selectAccountType('asset');
  openModal('accountModal');
}

function openEditAccountModal(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  const currentBal = calculateAccountBalance(acc.id, null);

  const isInvestAcc = getAccountCategory(acc) === 'invest' || Boolean(acc.isInvestment);
  const isEpfAcc = getAccountCategory(acc) === 'epf';
  document.getElementById('accountModalTitle').textContent = isInvestAcc
    ? '设置投资账户与本金'
    : (isEpfAcc ? 'EPF 账户与派息' : '设置账户与起始金额');
  document.getElementById('editAccountId').value = acc.id;
  document.getElementById('accNameInput').value = acc.name;
  document.getElementById('accTypeInput').value = acc.type;
  document.getElementById('accTypeGroup').classList.add('hidden');

  document.getElementById('accBalanceLabel').textContent = isInvestAcc
    ? '起始投入本金 (开账初始本金)'
    : (isEpfAcc ? '起始本金 (开户时锁定)' : '起始金额 (开账初始余额)');
  const initInputEl = document.getElementById('accInitialInput');
  initInputEl.value = Number(acc.initialBalance || 0).toFixed(2);
  initInputEl.readOnly = isEpfAcc;
  const epfUnlockBtn = document.getElementById('epfUnlockInitBtn');
  if (epfUnlockBtn) {
    epfUnlockBtn.classList.toggle('hidden', !isEpfAcc);
    epfUnlockBtn.textContent = '解锁修改';
  }
  document.getElementById('accBalanceHint').classList.add('hidden');

  const calGroup = document.getElementById('accCalibrateGroup');
  const invRedir = document.getElementById('accInvestRedirectGroup');
  const epfGroup = document.getElementById('epfUpdateGroup');
  if (epfGroup) epfGroup.classList.toggle('hidden', !isEpfAcc);
  if (isEpfAcc) {
    calGroup.classList.add('hidden');
    if (invRedir) invRedir.classList.add('hidden');
    const epfInt = getEpfInterestTotal(acc, null);
    const epfTotalNow = Number((currentBal + epfInt).toFixed(2));
    const costSumEl = document.getElementById('epfCostSummary');
    const intSumEl = document.getElementById('epfInterestSummary');
    if (costSumEl) costSumEl.textContent = formatMoney(currentBal);
    if (intSumEl) {
      intSumEl.textContent = `${epfInt >= 0 ? '+' : '-'}${formatMoney(Math.abs(epfInt))}`;
      intSumEl.style.color = epfInt >= 0 ? '#34D399' : '#F87171';
    }
    const newTotalEl = document.getElementById('epfNewTotalInput');
    if (newTotalEl) newTotalEl.value = '';
    const dateEl = document.getElementById('epfDateInput');
    if (dateEl) dateEl.value = formatDateISO(new Date());
    renderEpfHistoryInModal(acc);
    updateEpfLivePreview();
  } else if (isInvestAcc) {
    // 投资账户隐藏“反算起始金额”输入框，避免误把持仓现值填进这里覆盖初始本金
    calGroup.classList.add('hidden');
    if (invRedir) {
      invRedir.classList.remove('hidden');
      const netCostEl = document.getElementById('accInvestNetCostText');
      if (netCostEl) netCostEl.textContent = `当前累计净投入本金：${formatMoney(currentBal)}`;
      const trBtn = document.getElementById('accGoInvestTransferBtn');
      if (trBtn) {
        trBtn.onclick = function () {
          closeModal('accountModal');
          openTransferModal(acc.id);
        };
      }
      const goBtn = document.getElementById('accGoInvestValBtn');
      if (goBtn) {
        goBtn.onclick = function () {
          closeModal('accountModal');
          openInvestModal(acc.id);
        };
      }
    }
  } else {
    calGroup.classList.remove('hidden');
    if (invRedir) invRedir.classList.add('hidden');
    const calLabel = document.querySelector('#accCalibrateGroup .form-label');
    if (calLabel) {
      calLabel.textContent = '当前最新实际余额 (可选：输入后自动反算起始金额)';
    }
  }
  document.getElementById('accCalibrateCurrentInput').value = currentBal.toFixed(2);
  const fdGroup = document.getElementById('fdFieldsGroup');
  const isFdAcc = getAccountCategory(acc) === 'fd';
  if (fdGroup) {
    fdGroup.classList.toggle('hidden', !isFdAcc);
    if (isFdAcc) {
      document.getElementById('fdRateInput').value = Number(acc.fdRate) > 0 ? String(acc.fdRate) : '';
      document.getElementById('fdTenureInput').value = Number(acc.fdTenureMonths) > 0 ? String(acc.fdTenureMonths) : '';
      document.getElementById('fdStartDateInput').value = acc.fdStartDate || '';
      document.getElementById('fdMaturityDateInput').value = acc.fdMaturityDate || '';
      updateFdInterestPreview();
    }
  }
  toggleModalDeleteBtn('accountForm', true, '删除此账户', function () {
    closeModal('accountModal');
    openDeleteAccountModal(acc.id);
  });

  openModal('accountModal');
}

function bindAccountBalanceSync() {
  const initInput = document.getElementById('accInitialInput');
  const currInput = document.getElementById('accCalibrateCurrentInput');

  initInput.addEventListener('input', function () {
    const editId = document.getElementById('editAccountId').value;
    if (!editId) return;
    const acc = appState.accounts.find(a => a.id === editId);
    if (!acc) return;
    const oldCurrent = calculateAccountBalance(editId, null);
    const oldInit = Number(acc.initialBalance) || 0;
    const txDelta = oldCurrent - oldInit;
    const newInit = parseFloat(initInput.value) || 0;
    const nextBal = newInit + txDelta;
    currInput.value = nextBal.toFixed(2);
    if (getAccountCategory(acc) === 'invest' || acc.isInvestment) {
      const netCostEl = document.getElementById('accInvestNetCostText');
      if (netCostEl) netCostEl.textContent = `当前累计净投入本金：${formatMoney(nextBal)}`;
    }
    updateFdInterestPreview();
  });

  currInput.addEventListener('input', function () {
    const editId = document.getElementById('editAccountId').value;
    if (!editId) return;
    const acc = appState.accounts.find(a => a.id === editId);
    if (!acc) return;
    // 防呆保护：投资账户与 EPF 账户不允许通过校准余额反算并覆盖 initialBalance
    const cat = getAccountCategory(acc);
    if (cat === 'invest' || cat === 'epf' || acc.isInvestment) return;
    const oldCurrent = calculateAccountBalance(editId, null);
    const oldInit = Number(acc.initialBalance) || 0;
    const txDelta = oldCurrent - oldInit;
    const targetCurrent = parseFloat(currInput.value) || 0;
    initInput.value = (targetCurrent - txDelta).toFixed(2);
    updateFdInterestPreview();
  });
}


function setFdTenureQuick(months) {
  const tenEl = document.getElementById('fdTenureInput');
  const startEl = document.getElementById('fdStartDateInput');
  if (tenEl) tenEl.value = String(months);
  if (startEl && !startEl.value) startEl.value = getTodayISO();
  onFdTenureOrStartChange();
}

function onFdTenureOrStartChange() {
  const startStr = (document.getElementById('fdStartDateInput')?.value || '').trim();
  const tenure = Number(document.getElementById('fdTenureInput')?.value) || 0;
  const matEl = document.getElementById('fdMaturityDateInput');
  if (startStr && tenure > 0 && matEl) {
    const computed = addMonthsISO(startStr, tenure);
    if (computed) matEl.value = computed;
  }
  updateFdInterestPreview();
}

function updateFdInterestPreview() {
  const previewEl = document.getElementById('fdInterestPreview');
  if (!previewEl) return;

  const editId = document.getElementById('editAccountId')?.value || '';
  const principal = editId
    ? (parseFloat(document.getElementById('accCalibrateCurrentInput')?.value) || parseFloat(document.getElementById('accInitialInput')?.value) || 0)
    : (parseFloat(document.getElementById('accInitialInput')?.value) || 0);

  const mockAcc = {
    currentBalance: Math.abs(principal),
    fdRate: parseFloat(document.getElementById('fdRateInput')?.value) || 0,
    fdTenureMonths: parseInt(document.getElementById('fdTenureInput')?.value, 10) || 0,
    fdStartDate: document.getElementById('fdStartDateInput')?.value || '',
    fdMaturityDate: document.getElementById('fdMaturityDateInput')?.value || ''
  };
  const m = computeFdMetrics(mockAcc);

  if (m.rate <= 0 && !m.maturityDate) {
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    return;
  }

  previewEl.classList.remove('hidden');
  const parts = [];
  if (m.expectedInterest > 0) {
    parts.push(`<span>预计利息 <strong style="color: #6EE7B7;">+${formatMoney(m.expectedInterest)}</strong></span>`);
    parts.push(`<span>到期本息 <strong style="color: #FDE68A;">${formatMoney(m.maturityTotal)}</strong></span>`);
  }
  if (m.daysRemaining !== null) {
    const dText = m.daysRemaining <= 0 ? '已到期' : `剩余 ${m.daysRemaining} 天`;
    parts.push(`<span>${dText}</span>`);
  }
  if (parts.length === 0) {
    parts.push(`<span>请补充本金与存期/到期日以估算利息</span>`);
  }
  previewEl.innerHTML = parts.join('<span class="fd-preview-sep">·</span>');
}

function readFdFieldsFromForm() {
  const rateRaw = parseFloat(document.getElementById('fdRateInput')?.value);
  const tenureRaw = parseInt(document.getElementById('fdTenureInput')?.value, 10);
  return {
    fdRate: isFinite(rateRaw) && rateRaw > 0 ? Number(rateRaw.toFixed(2)) : 0,
    fdTenureMonths: isFinite(tenureRaw) && tenureRaw > 0 ? tenureRaw : 0,
    fdStartDate: (document.getElementById('fdStartDateInput')?.value || '').trim(),
    fdMaturityDate: (document.getElementById('fdMaturityDateInput')?.value || '').trim()
  };
}

function saveAccountForm(e) {
  e.preventDefault();
  const editId = document.getElementById('editAccountId').value;
  const name = document.getElementById('accNameInput').value.trim();
  const type = document.getElementById('accTypeInput').value;
  const inputInitVal = parseFloat(document.getElementById('accInitialInput').value) || 0;

  if (!name) return;

  if (!editId) {
    const targetCat = pendingAddAccountCategory || 'bank';
    const finalPool = (targetCat === 'fd' || targetCat === 'epf') ? 'locked' : 'liquid';
    const newAcc = {
      id: generateId('acc'),
      name,
      type,
      accountCategory: targetCat,
      poolType: finalPool,
      initialBalance: Number(Math.abs(inputInitVal).toFixed(2))
    };
    if (targetCat === 'fd') {
      const fdData = readFdFieldsFromForm();
      if (fdData.fdRate > 0) newAcc.fdRate = fdData.fdRate;
      if (fdData.fdTenureMonths > 0) newAcc.fdTenureMonths = fdData.fdTenureMonths;
      if (fdData.fdStartDate) newAcc.fdStartDate = fdData.fdStartDate;
      if (fdData.fdMaturityDate) newAcc.fdMaturityDate = fdData.fdMaturityDate;
    }
    appState.accounts.push(newAcc);
    showToast(`已创建账户「${name}」`);
  } else {
    const acc = appState.accounts.find(a => a.id === editId);
    if (acc) {
      acc.name = name;
      const editCat = getAccountCategory(acc);
      if (editCat === 'epf') {
        const initEl = document.getElementById('accInitialInput');
        if (initEl && !initEl.readOnly) {
          acc.initialBalance = Number(inputInitVal.toFixed(2));
        }
        const newTotalStr = (document.getElementById('epfNewTotalInput')?.value || '').trim();
        if (newTotalStr !== '') {
          const newTotal = parseFloat(newTotalStr);
          if (isNaN(newTotal) || newTotal < 0) {
            showToast('请输入有效的 EPF 最新总额');
            return;
          }
          const costNow = calculateAccountBalance(acc.id, null);
          const dateVal = (document.getElementById('epfDateInput')?.value || '').trim() || formatDateISO(new Date());
          const res = addEpfDividendSnapshot(acc, dateVal, newTotal, costNow);
          if (res) {
            const dSign = res.interestDelta >= 0 ? '+' : '-';
            const tSign = res.totalInterest >= 0 ? '+' : '-';
            saveState();
            closeModal('accountModal');
            renderAll();
            showToast(`已更新「${name}」｜本次派息 ${dSign}${formatMoney(Math.abs(res.interestDelta))}｜累计派息 ${tSign}${formatMoney(Math.abs(res.totalInterest))}`);
            return;
          }
        }
      } else {
        acc.initialBalance = Number(inputInitVal.toFixed(2));
      }
      if (editCat === 'fd') {
        const fdData = readFdFieldsFromForm();
        if (fdData.fdRate > 0) acc.fdRate = fdData.fdRate; else delete acc.fdRate;
        if (fdData.fdTenureMonths > 0) acc.fdTenureMonths = fdData.fdTenureMonths; else delete acc.fdTenureMonths;
        if (fdData.fdStartDate) acc.fdStartDate = fdData.fdStartDate; else delete acc.fdStartDate;
        if (fdData.fdMaturityDate) acc.fdMaturityDate = fdData.fdMaturityDate; else delete acc.fdMaturityDate;
      }
      showToast(`已更新账户「${name}」`);
    }
  }

  saveState();
  closeModal('accountModal');
  renderAll();
}

function openDeleteAccountModal(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  pendingDeleteAccountId = accId;

  const bal = calculateAccountBalance(accId, null);
  const txCount = appState.transactions.filter(t => t.accountId === accId || t.fromAccountId === accId).length;
  const trCount = appState.transfers.filter(t => t.fromAccountId === accId || t.toAccountId === accId).length;
  const balLabel = acc.type === 'liability' ? '当前欠款' : '当前余额';

  document.getElementById('delAccIntro').innerHTML =
    `您正在删除账户 <strong style="color: var(--text-primary);">「${escapeHtml(acc.name)}」</strong>` +
    `（${balLabel} ${formatMoney(bal)}，相关流水 ${txCount} 笔、互转 ${trCount} 笔）。请选择如何处理这些历史记录：`;
  openModal('deleteAccountModal');
}

function confirmDeleteAccount(deleteHistory) {
  const id = pendingDeleteAccountId;
  if (!id) return;
  const targetAccObj = appState.accounts.find(a => a.id === id);
  const accNameSnap = targetAccObj ? targetAccObj.name : '';

  if (deleteHistory) {
    appState.transactions = appState.transactions.filter(t => t.accountId !== id && t.fromAccountId !== id);
    appState.transfers = appState.transfers.filter(t => t.fromAccountId !== id && t.toAccountId !== id);
  } else if (accNameSnap) {
    appState.transactions.forEach(t => {
      if (t.accountId === id) t.accountNameSnapshot = accNameSnap;
      if (t.fromAccountId === id) t.fromAccountNameSnapshot = accNameSnap;
    });
    appState.transfers.forEach(tr => {
      if (tr.fromAccountId === id) tr.fromAccountNameSnapshot = accNameSnap;
      if (tr.toAccountId === id) tr.toAccountNameSnapshot = accNameSnap;
    });
  }

  appState.categories.forEach(c => {
    if (c.defaultAccountId === id) c.defaultAccountId = '';
    if (c.fromAccountId === id) c.fromAccountId = null;
  });

  appState.accounts = appState.accounts.filter(a => a.id !== id);
  pendingDeleteAccountId = null;

  saveState();
  closeModal('deleteAccountModal');
  renderAll();
  showToast(deleteHistory ? '已删除账户及相关记录，余额已重算' : '已仅删除账户本身，历史记录已保留');
}

function fillInvestFields() {
  const id = document.getElementById('invAccSelect').value;
  const acc = appState.accounts.find(a => a.id === id);
  if (!acc) return;

  const isInv = getAccountCategory(acc) === 'invest' || Boolean(acc.isInvestment);
  document.getElementById('investModalTitle').textContent = isInv ? '更新现值' : '设为投资账户';

  const cost = calculateAccountBalance(id, null);
  const history = getInvestValuationHistory(acc);
  const latest = history.length > 0 ? history[history.length - 1] : null;
  const dateHint = latest ? ` · 上次现值日期 ${latest.date}` : '';
  document.getElementById('invCostHint').textContent = `投入本金（累计净投入）：${formatMoney(cost)}${dateHint}`;

  const hasValue = hasInvestValuation(acc);
  const latestVal = latest ? latest.value : Number(acc.marketValue);
  document.getElementById('invValueInput').value = hasValue && isFinite(latestVal) ? latestVal.toFixed(2) : cost.toFixed(2);

  toggleModalDeleteBtn('investForm', isInv, '取消投资账户标记', function () {
    const selectedId = document.getElementById('invAccSelect').value;
    closeModal('investModal');
    removeInvestFlag(selectedId);
  });

  renderInvestHistoryInModal(acc);
  updateInvestLivePreview();
}

function updateInvestLivePreview() {
  const previewEl = document.getElementById('invLivePreview');
  const sel = document.getElementById('invAccSelect');
  if (!previewEl || !sel) return;
  const acc = appState.accounts.find(a => a.id === sel.value);
  const val = parseFloat(document.getElementById('invValueInput')?.value);
  if (!acc || isNaN(val) || val < 0) {
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    return;
  }

  const cost = calculateAccountBalance(acc.id, null);
  const gain = Number((val - cost).toFixed(2));
  const rate = cost > 0 ? (gain / cost * 100) : null;
  const gainColor = gain >= 0 ? '#34D399' : '#F87171';
  const gainSign = gain >= 0 ? '+' : '-';

  const history = getInvestValuationHistory(acc);
  const dateStr = (document.getElementById('invDateInput')?.value || '').trim();
  // 找出与本次日期不同的上一条参考快照（同日编辑则比对更早一条）
  let prevEntry = null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].date !== dateStr) {
      prevEntry = history[i];
      break;
    }
  }
  const deltaHtml = prevEntry
    ? (() => {
        const diff = Number((val - prevEntry.value).toFixed(2));
        const dColor = diff >= 0 ? '#34D399' : '#F87171';
        const dSign = diff >= 0 ? '+' : '-';
        return `<span>较上次 (${prevEntry.date.slice(5)}) <strong style="color: ${dColor};">${dSign}${formatMoney(Math.abs(diff))}</strong></span>`;
      })()
    : '';

  previewEl.classList.remove('hidden');
  previewEl.innerHTML = `
    <span>累计盈亏 <strong style="color: ${gainColor};">${gainSign}${formatMoney(Math.abs(gain))}${rate !== null ? ` (${rate >= 0 ? '+' : ''}${rate.toFixed(1)}%)` : ''}</strong></span>
    ${deltaHtml}
  `;
}

function renderInvestHistoryInModal(acc) {
  const wrapEl = document.getElementById('invHistoryWrap');
  const listEl = document.getElementById('invHistoryList');
  if (!wrapEl || !listEl) return;
  const hist = getInvestValuationHistory(acc);
  if (hist.length === 0) {
    wrapEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }

  wrapEl.classList.remove('hidden');
  const recent = hist.slice(-5).reverse();
  listEl.innerHTML = recent.map((item, idx) => {
    const older = recent[idx + 1] || (hist.length > recent.length ? hist[hist.length - recent.length - 1] : null);
    let diffHtml = `<span style="color: var(--text-muted);">首次记录</span>`;
    if (older) {
      const diff = Number((item.value - older.value).toFixed(2));
      const dCls = diff >= 0 ? 'is-gain' : 'is-loss';
      diffHtml = `<span class="${dCls}">${diff >= 0 ? '+' : '-'}${formatMoney(Math.abs(diff))}</span>`;
    }
    return `
      <div class="inv-history-row">
        <span class="inv-history-date">${item.date}</span>
        <span class="inv-history-val">${formatMoney(item.value)}</span>
        <span class="inv-history-delta">${diffHtml}</span>
      </div>
    `;
  }).join('');
}

function openInvestModal(accId = null) {
  if (!accId) {
    document.getElementById('invNewName').value = '';
    document.getElementById('invNewCost').value = '0';
    document.getElementById('invNewValue').value = '';
    document.getElementById('invNewDate').value = formatDateISO(new Date());
    openModal('investNewModal');
    return;
  }

  // 仅允许选择投资账户或银行资产账户（防止误把定存/EPF改为投资账户）
  const assets = appState.accounts.filter(a => {
    if (a.type === 'liability') return false;
    if (a.id === accId) return true;
    const cat = getAccountCategory(a);
    return cat === 'invest' || cat === 'bank';
  });
  if (assets.length === 0) {
    showToast('请先添加一个资产类账户');
    return;
  }
  const sel = document.getElementById('invAccSelect');
  sel.innerHTML = assets.map(a => {
    const cat = getAccountCategory(a);
    const suffix = (cat === 'invest' || a.isInvestment) ? '（投资账户）' : '';
    return `<option value="${a.id}">${escapeHtml(a.name)}${suffix}</option>`;
  }).join('');
  sel.value = accId;
  document.getElementById('invDateInput').value = formatDateISO(new Date());
  fillInvestFields();
  openModal('investModal');
}

function saveNewInvest(e) {
  e.preventDefault();
  const name = document.getElementById('invNewName').value.trim();
  const cost = parseFloat(document.getElementById('invNewCost').value) || 0;
  const valueStr = document.getElementById('invNewValue').value;
  const date = document.getElementById('invNewDate').value;
  if (!name) return;
  if (cost < 0) {
    showToast('本金不能为负数');
    return;
  }

  const acc = {
    id: generateId('acc'),
    name,
    type: 'asset',
    accountCategory: 'invest',
    initialBalance: Number(cost.toFixed(2)),
    isInvestment: true
  };
  if (valueStr !== '') {
    const value = parseFloat(valueStr);
    if (isNaN(value) || value < 0) {
      showToast('请输入有效的现值');
      return;
    }
    upsertInvestValuation(acc, date, value, Date.now());
  }

  appState.accounts.push(acc);
  saveState();
  closeModal('investNewModal');
  renderAll();
  showToast(`已创建投资账户「${name}」`);
}

function saveInvestForm(e) {
  e.preventDefault();
  const acc = appState.accounts.find(a => a.id === document.getElementById('invAccSelect').value);
  const value = parseFloat(document.getElementById('invValueInput').value);
  const date = document.getElementById('invDateInput').value;
  if (!acc || isNaN(value) || value < 0) {
    showToast('请输入有效的现值');
    return;
  }
  const currentCat = getAccountCategory(acc);
  if (currentCat !== 'invest' && !acc.isInvestment) {
    acc.prevAccountCategory = currentCat;
  }
  acc.accountCategory = 'invest';
  acc.isInvestment = true;
  const prevHist = getInvestValuationHistory(acc);
  let prevEntry = null;
  for (let i = prevHist.length - 1; i >= 0; i--) {
    if (prevHist[i].date !== date) {
      prevEntry = prevHist[i];
      break;
    }
  }
  upsertInvestValuation(acc, date, value, Date.now());
  const cost = calculateAccountBalance(acc.id, null);
  const gain = Number((value - cost).toFixed(2));
  const rateStr = cost > 0 ? ` (${gain >= 0 ? '+' : ''}${(gain / cost * 100).toFixed(1)}%)` : '';
  const deltaPart = prevEntry
    ? (() => {
        const diff = Number((value - prevEntry.value).toFixed(2));
        return `｜较上次 ${diff >= 0 ? '+' : '-'}${formatMoney(Math.abs(diff))}`;
      })()
    : '';
  saveState();
  closeModal('investModal');
  renderAll();
  showToast(`已更新「${acc.name}」${deltaPart}｜累计 ${gain >= 0 ? '+' : '-'}${formatMoney(Math.abs(gain))}${rateStr}`);
}

function removeInvestFlag(accId = null) {
  const targetId = accId || document.getElementById('invAccSelect').value;
  const acc = appState.accounts.find(a => a.id === targetId);
  if (!acc) return;
  showConfirmModal(
    '取消投资账户标记',
    `只取消「${acc.name}」的投资标记并清除现值记录，账户和本金余额都不会被删除。`,
    function () {
      const restoreCat = (acc.prevAccountCategory && VALID_ACCOUNT_CATEGORIES.includes(acc.prevAccountCategory) && acc.prevAccountCategory !== 'invest')
        ? acc.prevAccountCategory
        : 'bank';
      acc.accountCategory = restoreCat;
      acc.isInvestment = false;
      delete acc.prevAccountCategory;
      delete acc.marketValue;
      delete acc.valueDate;
      delete acc.valueUpdatedAt;
      delete acc.valuationHistory;
      saveState();
      renderAll();
      showToast('已取消投资账户标记');
    }
  );
}

function setTransferDateOffset(daysOffset) {
  const iso = getDateOffsetISO(daysOffset);
  const input = document.getElementById('transferDateInput');
  if (input) input.value = iso;
  syncTransferDateChips(iso);
}

function onTransferDateChange() {
  const input = document.getElementById('transferDateInput');
  if (input) syncTransferDateChips(input.value);
}

function syncTransferDateChips(dateStr) {
  const today = getDateOffsetISO(0);
  const yesterday = getDateOffsetISO(-1);
  const before = getDateOffsetISO(-2);
  const tBtn = document.getElementById('trDateToday');
  const yBtn = document.getElementById('trDateYesterday');
  const bBtn = document.getElementById('trDateBefore');
  if (tBtn) tBtn.classList.toggle('active', dateStr === today);
  if (yBtn) yBtn.classList.toggle('active', dateStr === yesterday);
  if (bBtn) bBtn.classList.toggle('active', dateStr === before);
}

function renderTransferQuickRoutes() {
  const host = document.getElementById('transferQuickRoutes');
  if (!host) return;
  const sorted = [...(appState.transfers || [])].sort(compareRecordsDesc);
  const seen = new Set();
  const routes = [];
  for (const tr of sorted) {
    const key = `${tr.fromAccountId}->${tr.toAccountId}`;
    if (seen.has(key)) continue;
    const fAcc = appState.accounts.find(a => a.id === tr.fromAccountId);
    const tAcc = appState.accounts.find(a => a.id === tr.toAccountId);
    if (!fAcc || !tAcc) continue;
    seen.add(key);
    routes.push({ fromId: fAcc.id, toId: tAcc.id, label: `${fAcc.name} → ${tAcc.name}` });
    if (routes.length >= 3) break;
  }
  if (routes.length === 0) {
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }
  host.classList.remove('hidden');
  host.innerHTML = routes.map(r =>
    `<button type="button" class="transfer-route-chip" onclick="applyTransferRoute('${r.fromId}', '${r.toId}')">${escapeHtml(r.label)}</button>`
  ).join('');
}

function applyTransferRoute(fromId, toId) {
  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');
  if (fromSel) fromSel.value = fromId;
  if (toSel) toSel.value = toId;
  updateTransferBalanceHint();
}

function swapTransferAccounts() {
  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');
  if (!fromSel || !toSel) return;
  const oldFrom = fromSel.value;
  fromSel.value = toSel.value;
  toSel.value = oldFrom;
  updateTransferBalanceHint();
}

function updateTransferBalanceHint() {
  const hintEl = document.getElementById('transferBalanceHint');
  const fromSel = document.getElementById('transferFromSelect');
  const amtEl = document.getElementById('transferAmountInput');
  if (!hintEl || !fromSel) return;

  const fromAcc = appState.accounts.find(a => a.id === fromSel.value);
  if (!fromAcc) {
    hintEl.innerHTML = '';
    return;
  }

  const bal = calculateAccountBalance(fromAcc.id, null);
  const inputAmt = parseFloat(amtEl ? amtEl.value : '') || 0;
  const isDebt = fromAcc.type === 'liability';

  if (isDebt) {
    hintEl.innerHTML = `<span>当前欠款: ${formatMoney(bal)}</span>`;
    return;
  }

  const warnHtml = (inputAmt > bal && bal >= 0)
    ? `<span style="color: #FBBF24; font-weight: 600;">提示：超出当前余额</span>`
    : `<span>转出账户余额: <strong>${formatMoney(bal)}</strong></span>`;
  const fillBtn = bal > 0
    ? `<button type="button" class="transfer-all-btn" onclick="fillAllTransferAmount(${bal.toFixed(2)})">全部转出</button>`
    : '';
  hintEl.innerHTML = `${warnHtml}${fillBtn}`;
}

function fillAllTransferAmount(val) {
  const amtEl = document.getElementById('transferAmountInput');
  if (amtEl) {
    amtEl.value = Number(val).toFixed(2);
    updateTransferBalanceHint();
  }
}

function switchFabToTransfer() {
  const amtEl = document.getElementById('fabAmountInput');
  const presetAmt = amtEl ? amtEl.value : '';
  closeModal('fabQuickModal');
  openTransferModal(null, presetAmt);
}

function openTransferModal(presetFromId = null, presetAmount = '') {
  if (appState.accounts.length < 2) {
    showToast('请至少创建两个账户后再进行互转');
    return;
  }
  document.getElementById('transferModalTitle').textContent = '账户自由互转';
  document.getElementById('editTransferId').value = '';
  const histBtn = document.getElementById('btnTransferHistoryEntry');
  if (histBtn) histBtn.classList.remove('hidden');

  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');
  const optionsHtml = buildGroupedAccountOptionsHtml(true);

  fromSel.innerHTML = optionsHtml;
  toSel.innerHTML = optionsHtml;

  if (presetFromId) {
    fromSel.value = presetFromId;
  }
  const otherAcc = appState.accounts.find(a => a.id !== fromSel.value);
  if (otherAcc) toSel.value = otherAcc.id;

  document.getElementById('transferAmountInput').value = presetAmount || '';
  setTransferDateOffset(0);
  document.getElementById('transferNoteInput').value = '';
  renderTransferQuickRoutes();
  updateTransferBalanceHint();
  toggleModalDeleteBtn('transferForm', false);
  openModal('transferModal');
}

function openEditTransferModal(trId) {
  const tr = appState.transfers.find(t => t.id === trId);
  if (!tr) return;

  document.getElementById('transferModalTitle').textContent = '修改账户互转';
  document.getElementById('editTransferId').value = tr.id;
  const histBtn = document.getElementById('btnTransferHistoryEntry');
  if (histBtn) histBtn.classList.add('hidden');

  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');
  const optionsHtml = buildGroupedAccountOptionsHtml(true);

  fromSel.innerHTML = optionsHtml;
  toSel.innerHTML = optionsHtml;

  if (tr.fromAccountId && !appState.accounts.some(a => a.id === tr.fromAccountId)) {
    fromSel.insertAdjacentHTML('afterbegin', `<option value="${escapeHtml(tr.fromAccountId)}">原账户: ${escapeHtml(tr.fromAccountNameSnapshot || '已删除账户')} (已删除)</option>`);
  }
  if (tr.toAccountId && !appState.accounts.some(a => a.id === tr.toAccountId)) {
    toSel.insertAdjacentHTML('afterbegin', `<option value="${escapeHtml(tr.toAccountId)}">原账户: ${escapeHtml(tr.toAccountNameSnapshot || '已删除账户')} (已删除)</option>`);
  }

  fromSel.value = tr.fromAccountId;
  toSel.value = tr.toAccountId;
  document.getElementById('transferAmountInput').value = tr.amount;
  document.getElementById('transferDateInput').value = tr.date;
  syncTransferDateChips(tr.date);
  document.getElementById('transferNoteInput').value = tr.note || '';
  const routesHost = document.getElementById('transferQuickRoutes');
  if (routesHost) routesHost.classList.add('hidden');
  updateTransferBalanceHint();

  toggleModalDeleteBtn('transferForm', true, '撤销此笔互转', function () {
    closeModal('transferModal');
    deleteTransferFromDetail(tr.id);
  });

  openModal('transferModal');
}

function saveTransferForm(e) {
  e.preventDefault();
  const editId = document.getElementById('editTransferId').value;
  const amount = parseFloat(document.getElementById('transferAmountInput').value);
  const fromId = document.getElementById('transferFromSelect').value;
  const toId = document.getElementById('transferToSelect').value;
  const date = document.getElementById('transferDateInput').value;
  const note = document.getElementById('transferNoteInput').value.trim();

  if (!amount || amount <= 0) {
    showToast('请输入有效的转账金额');
    return;
  }
  if (fromId === toId) {
    showToast('转出账户与转入账户不能相同');
    return;
  }

  const fromAccObj = appState.accounts.find(a => a.id === fromId);
  const toAccObj = appState.accounts.find(a => a.id === toId);

  if (editId) {
    const tr = appState.transfers.find(t => t.id === editId);
    if (tr) {
      tr.fromAccountId = fromId;
      if (fromAccObj) tr.fromAccountNameSnapshot = fromAccObj.name;
      tr.toAccountId = toId;
      if (toAccObj) tr.toAccountNameSnapshot = toAccObj.name;
      tr.amount = Number(amount.toFixed(2));
      tr.date = date;
      tr.note = note;
      saveState();
      closeModal('transferModal');
      renderAll();
      showToast('已更新该笔账户互转');
      return;
    }
  }

  const newTrId = generateId('tr');
  appState.transfers.push({
    id: newTrId,
    fromAccountId: fromId,
    fromAccountNameSnapshot: fromAccObj ? fromAccObj.name : '',
    toAccountId: toId,
    toAccountNameSnapshot: toAccObj ? toAccObj.name : '',
    amount: Number(amount.toFixed(2)),
    date,
    note,
    createdAt: Date.now()
  });

  saveState();
  closeModal('transferModal');
  renderAll();
  showToast('账户互转成功，总净资产保持平衡', () => {
    appState.transfers = appState.transfers.filter(t => t.id !== newTrId);
    saveState();
    renderAll();
    showToast('已撤销刚才的账户互转');
  });
}

function openTransferHistoryModal() {
  const mKey = getMonthKey(homeYear, homeMonth);
  document.getElementById('thMonthLabel').textContent = `${homeYear}年${homeMonth}月`;
  const listEl = document.getElementById('transferHistoryList');
  const monthTransfers = appState.transfers
    .filter(t => t.date && t.date.startsWith(mKey))
    .sort(compareRecordsDesc);

  if (monthTransfers.length === 0) {
    listEl.innerHTML = `<div class="empty-state">本月暂无账户互转记录</div>`;
  } else {
    listEl.innerHTML = monthTransfers.map(tr => {
      const fromAcc = appState.accounts.find(a => a.id === tr.fromAccountId);
      const toAcc = appState.accounts.find(a => a.id === tr.toAccountId);
      return `
        <div class="tx-row">
          <div>
            <div style="font-size: 14px; font-weight: 700;">
              ${escapeHtml(fromAcc ? fromAcc.name : (tr.fromAccountNameSnapshot || '已删账户'))} → ${escapeHtml(toAcc ? toAcc.name : (tr.toAccountNameSnapshot || '已删账户'))}
            </div>
            <div class="tx-meta">${tr.date} ${tr.note ? '· ' + escapeHtml(tr.note) : ''}</div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span class="tabular-nums" style="font-weight: 700; margin-right: 4px;">${formatMoney(tr.amount)}</span>
            <button class="btn btn-sm btn-secondary" onclick="closeModal('transferHistoryModal'); openEditTransferModal('${tr.id}')">修改</button>
            <button class="btn btn-sm btn-danger" onclick="deleteTransfer('${tr.id}')">撤销</button>
          </div>
        </div>
      `;
    }).join('');
  }
  openModal('transferHistoryModal');
}

function deleteTransfer(trId) {
  showConfirmModal(
    '撤销账户互转',
    '确定要撤销这笔账户互转记录吗？撤销后对应转出与转入账户余额将自动恢复。',
    function () {
      appState.transfers = appState.transfers.filter(t => t.id !== trId);
      saveState();
      openTransferHistoryModal();
      renderAll();
      showToast('已撤销该笔账户互转');
    }
  );
}

/* ==========================================================================
   交互逻辑：创建/编辑/删除记账项目
   ========================================================================== */
function getAccountCategoryLabel(acc) {
  if (!acc) return '账户';
  if (acc.type === 'liability') return '负债';
  const cat = getAccountCategory(acc);
  if (cat === 'invest') return '投资';
  if (cat === 'fd') return '定期';
  if (cat === 'epf') return 'EPF';
  return '银行';
}

function buildGroupedAccountOptionsHtml(withBalance = false) {
  const groups = [
    { key: 'bank', label: '银行账户' },
    { key: 'invest', label: '投资账户' },
    { key: 'fd', label: '定期存款' },
    { key: 'epf', label: 'EPF' }
  ];
  return groups.map(g => {
    const items = appState.accounts.filter(a => getAccountCategory(a) === g.key);
    if (items.length === 0) return '';
    const opts = items.map(a => {
      const tag = getAccountCategoryLabel(a);
      if (withBalance) {
        const bal = calculateAccountBalance(a.id, null);
        return `<option value="${a.id}">${escapeHtml(a.name)} (${tag}: ${formatMoney(bal)})</option>`;
      }
      return `<option value="${a.id}">${escapeHtml(a.name)} (${tag})</option>`;
    }).join('');
    return `<optgroup label="${g.label}">${opts}</optgroup>`;
  }).join('');
}

function populateAccountSelect(selectId, selectedId = null, missingSnapshotName = '') {
  const el = document.getElementById(selectId);
  if (!el) return;
  if (appState.accounts.length === 0 && !selectedId) {
    el.innerHTML = `<option value="">请先添加账户</option>`;
    return;
  }
  el.innerHTML = buildGroupedAccountOptionsHtml(false);
  if (selectedId && appState.accounts.some(a => a.id === selectedId)) {
    el.value = selectedId;
  } else if (selectedId) {
    const snapLabel = missingSnapshotName ? `原账户: ${escapeHtml(missingSnapshotName)} (已删除)` : '原账户 (已删除)';
    el.insertAdjacentHTML('afterbegin', `<option value="${escapeHtml(selectedId)}">${snapLabel}</option>`);
    el.value = selectedId;
  } else {
    const firstBank = appState.accounts.find(a => getAccountCategory(a) === 'bank' && a.type !== 'liability')
      || appState.accounts.find(a => getAccountCategory(a) === 'bank');
    if (firstBank) el.value = firstBank.id;
  }
}

function selectCategoryKind(kind) {
  document.getElementById('catKindInput').value = kind;
  document.getElementById('catKindExpense').className = kind === 'expense' ? 'radio-pill active-red' : 'radio-pill';
  document.getElementById('catKindIncome').className = kind === 'income' ? 'radio-pill active-green' : 'radio-pill';
  document.getElementById('catKindDeposit').className = kind === 'deposit' ? 'radio-pill active-indigo' : 'radio-pill';
  document.getElementById('catKindRepay').className = kind === 'repay' ? 'radio-pill active-indigo' : 'radio-pill';

  document.getElementById('expenseConfigArea').classList.toggle('hidden', kind !== 'expense');
  document.getElementById('incomeConfigArea').classList.toggle('hidden', kind !== 'income');
  document.getElementById('depositConfigArea').classList.toggle('hidden', kind !== 'deposit');
  document.getElementById('repayConfigArea').classList.toggle('hidden', kind !== 'repay');
}

function selectExpenseSubType(sub) {
  document.getElementById('expSubTypeInput').value = sub;
  document.getElementById('expSubEssential').className = sub === 'essential' ? 'radio-pill active' : 'radio-pill';
  document.getElementById('expSubDiscretionary').className = sub === 'discretionary' ? 'radio-pill active' : 'radio-pill';
}

function selectDepositSourceMode(mode) {
  document.getElementById('depSourceModeInput').value = mode;
  document.getElementById('depSrcExternal').className = mode === 'external' ? 'radio-pill active-indigo' : 'radio-pill';
  document.getElementById('depSrcInternal').className = mode === 'internal' ? 'radio-pill active-indigo' : 'radio-pill';
  document.getElementById('depFromAccountGroup').classList.toggle('hidden', mode !== 'internal');
}

function openCategoryModal(catId = null) {
  if (appState.accounts.length === 0) {
    showToast('请先在上方至少添加一个账户');
    return;
  }
  populateAccountSelect('expDefaultAccountSelect');
  populateAccountSelect('incDefaultAccountSelect');
  populateAccountSelect('depTargetAccountSelect');
  populateAccountSelect('depFromAccountSelect');
  populateAccountSelect('repayLiabilityAccountSelect');
  populateAccountSelect('repayFromAccountSelect');

  const repayFromEl = document.getElementById('repayFromAccountSelect');
  repayFromEl.insertAdjacentHTML('afterbegin', '<option value="">不指定扣款账户 (仅减少欠债)</option>');
  repayFromEl.value = '';

  if (!catId) {
    document.getElementById('categoryModalTitle').textContent = '新增记账项目';
    document.getElementById('editCategoryId').value = '';
    document.getElementById('catNameInput').value = '';
    document.getElementById('incSourceNoteInput').value = '';
    selectCategoryKind('expense');
    selectExpenseSubType('essential');
    selectDepositSourceMode('external');
    const firstDebt = appState.accounts.find(a => a.type === 'liability');
    if (firstDebt) document.getElementById('repayLiabilityAccountSelect').value = firstDebt.id;
    toggleModalDeleteBtn('#categoryModal form', false);
  } else {
    const cat = appState.categories.find(c => c.id === catId);
    if (!cat) return;
    document.getElementById('categoryModalTitle').textContent = '修改记账项目';
    document.getElementById('editCategoryId').value = cat.id;
    document.getElementById('catNameInput').value = cat.name;
    selectCategoryKind(cat.kind);

    if (cat.kind === 'expense') {
      selectExpenseSubType(cat.subType || 'essential');
      populateAccountSelect('expDefaultAccountSelect', cat.defaultAccountId);
    } else if (cat.kind === 'income') {
      populateAccountSelect('incDefaultAccountSelect', cat.defaultAccountId);
      document.getElementById('incSourceNoteInput').value = cat.sourceNote || '';
    } else if (cat.kind === 'deposit') {
      populateAccountSelect('depTargetAccountSelect', cat.defaultAccountId);
      selectDepositSourceMode(cat.sourceMode || 'external');
      populateAccountSelect('depFromAccountSelect', cat.fromAccountId);
    } else if (cat.kind === 'repay') {
      populateAccountSelect('repayLiabilityAccountSelect', cat.defaultAccountId);
      if (cat.fromAccountId) repayFromEl.value = cat.fromAccountId;
    }
    toggleModalDeleteBtn('#categoryModal form', true, '删除此项目', function () {
      closeModal('categoryModal');
      openDeleteCategoryModal(cat.id);
    });
  }
  openModal('categoryModal');
}

function saveCategoryForm(e) {
  e.preventDefault();
  const editId = document.getElementById('editCategoryId').value;
  const name = document.getElementById('catNameInput').value.trim();
  const kind = document.getElementById('catKindInput').value;

  if (!name) return;

  const payload = { name, kind };
  if (kind === 'expense') {
    payload.subType = document.getElementById('expSubTypeInput').value;
    payload.defaultAccountId = document.getElementById('expDefaultAccountSelect').value;
  } else if (kind === 'income') {
    payload.defaultAccountId = document.getElementById('incDefaultAccountSelect').value;
    payload.sourceNote = document.getElementById('incSourceNoteInput').value.trim();
  } else if (kind === 'deposit') {
    payload.defaultAccountId = document.getElementById('depTargetAccountSelect').value;
    payload.sourceMode = document.getElementById('depSourceModeInput').value;
    payload.fromAccountId = payload.sourceMode === 'internal' ? document.getElementById('depFromAccountSelect').value : null;
    if (payload.sourceMode === 'internal' && payload.defaultAccountId === payload.fromAccountId) {
      showToast('存入目标账户与扣款来源账户不能相同');
      return;
    }
  } else if (kind === 'repay') {
    payload.defaultAccountId = document.getElementById('repayLiabilityAccountSelect').value;
    payload.fromAccountId = document.getElementById('repayFromAccountSelect').value || null;
    if (payload.fromAccountId && payload.defaultAccountId === payload.fromAccountId) {
      showToast('还款负债账户与扣款账户不能相同');
      return;
    }
  }

  if (!editId) {
    appState.categories.push({ id: generateId('cat'), ...payload });
    showToast(`已创建项目「${name}」`);
  } else {
    const idx = appState.categories.findIndex(c => c.id === editId);
    if (idx !== -1) {
      appState.categories[idx] = { ...appState.categories[idx], ...payload };
      appState.transactions.forEach(tx => {
        if (tx.categoryId === editId) {
          tx.categoryNameSnapshot = name;
          if (kind === 'expense') tx.subType = payload.subType;
        }
      });
      showToast(`已更新项目「${name}」`);
    }
  }

  saveState();
  closeModal('categoryModal');
  renderAll();
}

function openDeleteCategoryModal(catId) {
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;
  pendingDeleteCategoryId = catId;
  document.getElementById('delCatTargetName').textContent = `「${cat.name}」`;
  openModal('deleteCategoryModal');
}

function confirmDeleteCategory(deleteHistory) {
  if (!pendingDeleteCategoryId) return;
  const cat = appState.categories.find(c => c.id === pendingDeleteCategoryId);
  const catName = cat ? cat.name : '已删除项目';

  appState.categories = appState.categories.filter(c => c.id !== pendingDeleteCategoryId);
  if (cat && cat.kind) {
    const cleanedOrder = getSortedCategoriesForKind(cat.kind)
      .filter(c => c.id !== pendingDeleteCategoryId)
      .map(c => c.id);
    saveCategoryOrderForKind(cat.kind, cleanedOrder);
  }

  if (deleteHistory) {
    appState.transactions = appState.transactions.filter(t => t.categoryId !== pendingDeleteCategoryId);
    showToast('已删除项目及所有历史账单，余额已重算');
  } else {
    appState.transactions.forEach(t => {
      if (t.categoryId === pendingDeleteCategoryId) {
        t.categoryNameSnapshot = catName;
      }
    });
    showToast('已仅删除项目本身，历史数据已保留在报表中');
  }

  pendingDeleteCategoryId = null;
  saveState();
  closeModal('deleteCategoryModal');
  renderAll();
}

/* ==========================================================================
   交互逻辑：日常极速记账 & 明细查改撤销
   ========================================================================== */
function setQrDateOffset(daysOffset) {
  const iso = getDateOffsetISO(daysOffset);
  const input = document.getElementById('qrDateInput');
  if (input) input.value = iso;
  syncQrDateChips(iso);
}

function onQrDateInputChange() {
  const input = document.getElementById('qrDateInput');
  if (input) syncQrDateChips(input.value);
}

function syncQrDateChips(dateStr) {
  const today = getDateOffsetISO(0);
  const yesterday = getDateOffsetISO(-1);
  const before = getDateOffsetISO(-2);
  const tBtn = document.getElementById('qrDateToday');
  const yBtn = document.getElementById('qrDateYesterday');
  const bBtn = document.getElementById('qrDateBefore');
  if (tBtn) tBtn.classList.toggle('active', dateStr === today);
  if (yBtn) yBtn.classList.toggle('active', dateStr === yesterday);
  if (bBtn) bBtn.classList.toggle('active', dateStr === before);
}

function openQuickRecordModal(catId) {
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;

  document.getElementById('qrCategoryId').value = cat.id;
  document.getElementById('qrCategoryTitle').textContent = cat.name;

  const badgeEl = document.getElementById('qrCategoryBadge');
  const primaryLabel = document.getElementById('qrPrimaryAccountLabel');
  const depFromGroup = document.getElementById('qrDepositFromGroup');

  if (cat.kind === 'expense') {
    badgeEl.textContent = cat.subType === 'discretionary' ? '非必要支出' : '维持性支出';
    badgeEl.className = 'tag-pill ' + (cat.subType === 'discretionary' ? 'badge-discretionary' : 'badge-essential');
    primaryLabel.textContent = '扣款账户 (默认带出，点击可临时切换)';
    depFromGroup.classList.add('hidden');
  } else if (cat.kind === 'income') {
    badgeEl.textContent = '收入入账';
    badgeEl.className = 'tag-pill badge-income';
    primaryLabel.textContent = '入账账户 (默认带出，点击可临时切换)';
    depFromGroup.classList.add('hidden');
  } else if (cat.kind === 'deposit') {
    badgeEl.textContent = cat.sourceMode === 'internal' ? '存入 (从账户扣款转入)' : '存入 (外部直接存入)';
    badgeEl.className = 'tag-pill badge-deposit';
    primaryLabel.textContent = '存入目标账户 (点击可临时切换)';
    if (cat.sourceMode === 'internal') {
      depFromGroup.classList.remove('hidden');
      document.getElementById('qrDepositFromLabel').textContent = '扣款来源账户 (可临时切换)';
      populateAccountSelect('qrDepositFromSelect', cat.fromAccountId);
    } else {
      depFromGroup.classList.add('hidden');
    }
  } else if (cat.kind === 'repay') {
    badgeEl.textContent = '还债 (欠债账户同步减少)';
    badgeEl.className = 'tag-pill badge-deposit';
    primaryLabel.textContent = '偿还目标负债账户 (点击可临时切换)';
    depFromGroup.classList.remove('hidden');
    document.getElementById('qrDepositFromLabel').textContent = '扣款资产账户 (可选)';
    populateAccountSelect('qrDepositFromSelect', cat.fromAccountId);
    const fromSel = document.getElementById('qrDepositFromSelect');
    fromSel.insertAdjacentHTML('afterbegin', '<option value="">不扣减资产账户 (仅减少欠债)</option>');
    fromSel.value = cat.fromAccountId || '';
  }

  populateAccountSelect('qrPrimaryAccountSelect', cat.defaultAccountId);
  document.getElementById('qrAmountInput').value = '';
  syncCalcDisplay('qr');
  closeCalcKeypad('qr');
  setQrDateOffset(0);
  document.getElementById('qrNoteInput').value = '';
  syncNoteClearBtn('qr');
  renderCategoryQuickFills('qr', cat.id);

  openModal('quickRecordModal');
}

function saveQuickRecordForm(e, keepOpen = false) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  const catId = document.getElementById('qrCategoryId').value;
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;

  const rawExpr = (document.getElementById('qrAmountInput').value || '').trim();
  const amount = evaluateCalcExpr(rawExpr);
  const date = document.getElementById('qrDateInput').value;
  const primaryAccountId = document.getElementById('qrPrimaryAccountSelect').value;
  const note = document.getElementById('qrNoteInput').value.trim();

  if (!amount || amount <= 0) {
    showToast('请输入有效金额');
    triggerInputShake('qrAmountInput');
    openCalcKeypad('qr');
    return;
  }

  let fromAccountId = null;
  if (cat.kind === 'deposit' && cat.sourceMode === 'internal') {
    fromAccountId = document.getElementById('qrDepositFromSelect').value;
    if (fromAccountId === primaryAccountId) {
      showToast('存入目标账户与扣款账户不能相同');
      return;
    }
  } else if (cat.kind === 'repay') {
    fromAccountId = document.getElementById('qrDepositFromSelect').value || null;
    if (fromAccountId && fromAccountId === primaryAccountId) {
      showToast('还款目标与扣款账户不能相同');
      return;
    }
  }

  if (!canAcquireQuickSubmitLock()) return;

  const priAccObj = appState.accounts.find(a => a.id === primaryAccountId);
  const fromAccObj = fromAccountId ? appState.accounts.find(a => a.id === fromAccountId) : null;
  if (!cat.defaultAccountId || !appState.accounts.some(a => a.id === cat.defaultAccountId)) {
    cat.defaultAccountId = primaryAccountId;
  }

  const newTxId = generateId('tx');
  appState.transactions.push({
    id: newTxId,
    categoryId: cat.id,
    categoryNameSnapshot: cat.name,
    kind: cat.kind,
    subType: cat.subType || null,
    amount: Number(amount.toFixed(2)),
    date,
    accountId: primaryAccountId,
    accountNameSnapshot: priAccObj ? priAccObj.name : '',
    sourceMode: cat.sourceMode || 'external',
    fromAccountId,
    fromAccountNameSnapshot: fromAccObj ? fromAccObj.name : '',
    note,
    createdAt: Date.now()
  });

  saveState();
  renderAll();

  const undoFn = () => {
    appState.transactions = appState.transactions.filter(t => t.id !== newTxId);
    saveState();
    renderAll();
    showToast(`已撤销「${cat.name}」 ${formatMoney(amount)}`);
  };

  triggerTapHaptic(12);
  showToast(`已记录「${cat.name}」 ${formatMoney(amount)}`, undoFn);

  if (keepOpen) {
    document.getElementById('qrAmountInput').value = '';
    syncCalcDisplay('qr');
    triggerSaveFlash('qrAmountInput');
    document.getElementById('qrNoteInput').value = '';
  syncNoteClearBtn('qr');
    renderCategoryQuickFills('qr', cat.id);
  } else {
    closeCalcKeypad('qr');
    closeModal('quickRecordModal');
  }
}

function switchQuickRecordToHistory() {
  const catId = document.getElementById('qrCategoryId').value;
  closeModal('quickRecordModal');
  openTxHistoryModal(catId);
}

function switchQuickRecordToEdit() {
  const catId = document.getElementById('qrCategoryId').value;
  closeModal('quickRecordModal');
  openCategoryModal(catId);
}

let activeHistoryMonthKey = null;

function openTxHistoryModal(catId, targetMonthKey = null) {
  activeHistoryCategoryId = catId;
  const cat = appState.categories.find(c => c.id === catId);
  const mKey = targetMonthKey || getMonthKey(homeYear, homeMonth);
  activeHistoryMonthKey = mKey;
  const [dispY, dispM] = mKey.split('-').map(Number);

  document.getElementById('txHistoryTitle').textContent = `${cat ? cat.name : '项目'} · 明细`;
  document.getElementById('txHistorySub').textContent = `${dispY}年${dispM}月`;
  cancelEditSingleTx();

  const txs = appState.transactions
    .filter(t => t.categoryId === catId && t.date && t.date.startsWith(mKey))
    .sort(compareRecordsDesc);

  const listEl = document.getElementById('txHistoryList');
  if (txs.length === 0) {
    listEl.innerHTML = `<div class="empty-state">本月该项目暂无流水记录</div>`;
  } else {
    listEl.innerHTML = txs.map(tx => {
      const acc = appState.accounts.find(a => a.id === tx.accountId);
      let accDesc = acc ? acc.name : (tx.accountNameSnapshot || '未知账户');
      if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
        const fAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
        accDesc = `${fAcc ? fAcc.name : (tx.fromAccountNameSnapshot || '未知')} → ${accDesc}`;
      }
      return `
        <div class="tx-row">
          <div>
            <div class="tabular-nums" style="font-size: 15px; font-weight: 700;">${formatMoney(tx.amount)}</div>
            <div class="tx-meta">${tx.date} · ${escapeHtml(accDesc)} ${tx.note ? '· ' + escapeHtml(tx.note) : ''}</div>
          </div>
          <div style="display: flex; gap: 6px;">
            <button class="btn btn-sm btn-secondary" onclick="startEditSingleTx('${tx.id}')">修改</button>
          </div>
        </div>
      `;
    }).join('');
  }
  openModal('txHistoryModal');
}

function startEditSingleTx(txId) {
  const tx = appState.transactions.find(t => t.id === txId);
  if (!tx) return;
  document.getElementById('editTxId').value = tx.id;
  document.getElementById('editTxAmount').value = tx.amount;
  document.getElementById('editTxDate').value = tx.date;

  const catSel = document.getElementById('editTxCategory');
  if (catSel) {
    const sameKindCats = getSortedCategoriesForKind(tx.kind);
    catSel.innerHTML = sameKindCats.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    if (tx.categoryId && !sameKindCats.some(c => c.id === tx.categoryId)) {
      catSel.insertAdjacentHTML('afterbegin', `<option value="${escapeHtml(tx.categoryId)}">原项目: ${escapeHtml(tx.categoryNameSnapshot || '已删除项目')} (已删除)</option>`);
    }
    catSel.value = tx.categoryId;
  }

  populateAccountSelect('editTxAccount', tx.accountId, tx.accountNameSnapshot);
  document.getElementById('editTxNote').value = tx.note || '';

  const accLabelEl = document.getElementById('editTxAccountLabel');
  const fromGroupEl = document.getElementById('editTxFromGroup');
  const fromLabelEl = document.getElementById('editTxFromLabel');
  const fromSelEl = document.getElementById('editTxFromAccount');

  if (tx.kind === 'deposit' && tx.sourceMode === 'internal') {
    if (accLabelEl) accLabelEl.textContent = '存入目标账户';
    if (fromLabelEl) fromLabelEl.textContent = '扣款来源账户';
    populateAccountSelect('editTxFromAccount', tx.fromAccountId, tx.fromAccountNameSnapshot);
    if (fromGroupEl) fromGroupEl.classList.remove('hidden');
  } else if (tx.kind === 'repay') {
    if (accLabelEl) accLabelEl.textContent = '偿还负债账户';
    if (fromLabelEl) fromLabelEl.textContent = '扣款资产账户 (可选)';
    populateAccountSelect('editTxFromAccount', tx.fromAccountId, tx.fromAccountNameSnapshot);
    if (fromSelEl) {
      fromSelEl.insertAdjacentHTML('afterbegin', '<option value="">不扣减资产账户 (仅减少欠债)</option>');
      fromSelEl.value = tx.fromAccountId || '';
    }
    if (fromGroupEl) fromGroupEl.classList.remove('hidden');
  } else {
    if (accLabelEl) accLabelEl.textContent = '关联账户';
    if (fromGroupEl) fromGroupEl.classList.add('hidden');
  }

  const editBox = document.getElementById('editSingleTxBox');
  editBox.classList.remove('hidden');
  const actionRow = editBox.querySelector('div:last-child');
  if (actionRow) {
    actionRow.style.justifyContent = 'space-between';
    let delBtn = document.getElementById('editTxInlineDeleteBtn');
    if (!delBtn) {
      delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.id = 'editTxInlineDeleteBtn';
      delBtn.className = 'btn btn-sm btn-danger';
      delBtn.textContent = '删除此笔';
      actionRow.insertBefore(delBtn, actionRow.firstChild);
    }
    delBtn.onclick = function () {
      deleteSingleTx(tx.id);
    };
  }
}

function cancelEditSingleTx() {
  document.getElementById('editSingleTxBox').classList.add('hidden');
  document.getElementById('editTxId').value = '';
}

function saveEditSingleTx() {
  const txId = document.getElementById('editTxId').value;
  const tx = appState.transactions.find(t => t.id === txId);
  if (!tx) return;

  const newAmt = parseFloat(document.getElementById('editTxAmount').value);
  const newDate = document.getElementById('editTxDate').value;
  const newAccId = document.getElementById('editTxAccount').value;
  const newNote = document.getElementById('editTxNote').value.trim();
  const catSel = document.getElementById('editTxCategory');
  const newCatId = catSel ? catSel.value : tx.categoryId;

  if (!newAmt || newAmt <= 0) {
    showToast('金额必须大于 0');
    return;
  }

  let newFromAccId = tx.fromAccountId || null;
  if (tx.kind === 'deposit' && tx.sourceMode === 'internal') {
    newFromAccId = document.getElementById('editTxFromAccount').value;
    if (newFromAccId === newAccId) {
      showToast('存入目标账户与扣款来源账户不能相同');
      return;
    }
  } else if (tx.kind === 'repay') {
    newFromAccId = document.getElementById('editTxFromAccount').value || null;
    if (newFromAccId && newFromAccId === newAccId) {
      showToast('偿还负债账户与扣款账户不能相同');
      return;
    }
  }

  const newAccObj = appState.accounts.find(a => a.id === newAccId);
  const newFromObj = newFromAccId ? appState.accounts.find(a => a.id === newFromAccId) : null;

  if (newCatId && newCatId !== tx.categoryId) {
    const newCatObj = appState.categories.find(c => c.id === newCatId);
    if (newCatObj) {
      tx.categoryId = newCatObj.id;
      tx.categoryNameSnapshot = newCatObj.name;
      if (newCatObj.kind === 'expense') tx.subType = newCatObj.subType || 'essential';
      activeHistoryCategoryId = newCatObj.id;
    }
  }

  tx.amount = Number(newAmt.toFixed(2));
  tx.date = newDate;
  tx.accountId = newAccId;
  if (newAccObj) tx.accountNameSnapshot = newAccObj.name;
  tx.fromAccountId = newFromAccId;
  if (newFromObj) tx.fromAccountNameSnapshot = newFromObj.name;
  else if (!newFromAccId) tx.fromAccountNameSnapshot = '';
  tx.note = newNote;

  const parentCat = appState.categories.find(c => c.id === tx.categoryId);
  if (parentCat && (!parentCat.defaultAccountId || !appState.accounts.some(a => a.id === parentCat.defaultAccountId))) {
    parentCat.defaultAccountId = newAccId;
  }

  saveState();
  cancelEditSingleTx();
  const nextMKey = /^\d{4}-\d{2}$/.test((newDate || '').slice(0, 7)) ? newDate.slice(0, 7) : activeHistoryMonthKey;
  openTxHistoryModal(activeHistoryCategoryId, nextMKey);
  renderAll();
  showToast('已修改该笔流水，账户余额已自动同步重算');
}

function deleteSingleTx(txId) {
  showConfirmModal(
    '删除流水记录',
    '确定要删除这笔流水记录吗？删除后对应账户余额将自动退回。',
    function () {
      appState.transactions = appState.transactions.filter(t => t.id !== txId);
      saveState();
      openTxHistoryModal(activeHistoryCategoryId, activeHistoryMonthKey);
      renderAll();
      showToast('已删除该笔错账，对应账户余额已退回');
    }
  );
}

/* ==========================================================================
   数据安全：JSON 备份导出、导入恢复与清空重置
   ========================================================================== */
function exportBackupJSON() {
  const dataStr = JSON.stringify(appState, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `智简记账本备份_${getTodayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('已导出 JSON 备份文件');
}

function importBackupJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const imported = JSON.parse(e.target.result);
      if (!imported || !Array.isArray(imported.accounts) || !Array.isArray(imported.categories) || !Array.isArray(imported.transactions)) {
        showToast('备份文件格式无效，请选择正确的 JSON 备份');
        return;
      }
      appState = {
        accounts: imported.accounts,
        categories: imported.categories,
        transactions: imported.transactions,
        transfers: Array.isArray(imported.transfers) ? imported.transfers : []
      };
      saveState();
      renderAll();
      showToast('备份数据导入恢复成功！');
    } catch (err) {
      showToast('解析备份文件失败，请检查文件是否损坏');
    }
    event.target.value = '';
  };
  reader.readAsText(file);
}

function promptClearAllData() {
  showConfirmModal(
    '清空所有数据重置',
    '确定要清空当前所有账户、记账项目及历史流水吗？清空后所有数据将恢复为零且无法撤销。',
    function () {
      resetToEmptyState();
      renderAll();
      showToast('已清空所有数据，账本已恢复为零');
    }
  );
}

const FAB_LAST_CAT_KEY = 'zhijian_fab_last_cat_v1';

function getDateOffsetISO(daysOffset) {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  return formatDateISO(dt);
}

function setFabDateOffset(daysOffset) {
  const iso = getDateOffsetISO(daysOffset);
  const input = document.getElementById('fabDateInput');
  if (input) input.value = iso;
  syncFabDateChips(iso);
}

function onFabDateInputChange() {
  const input = document.getElementById('fabDateInput');
  if (input) syncFabDateChips(input.value);
}

function syncFabDateChips(dateStr) {
  const today = getDateOffsetISO(0);
  const yesterday = getDateOffsetISO(-1);
  const before = getDateOffsetISO(-2);
  const tBtn = document.getElementById('fabDateToday');
  const yBtn = document.getElementById('fabDateYesterday');
  const bBtn = document.getElementById('fabDateBefore');
  if (tBtn) tBtn.classList.toggle('active', dateStr === today);
  if (yBtn) yBtn.classList.toggle('active', dateStr === yesterday);
  if (bBtn) bBtn.classList.toggle('active', dateStr === before);
}

let fabCurrentKind = 'expense';
let fabSpeedDialOpen = false;

function toggleFabSpeedDial() {
  if (fabSpeedDialOpen) closeFabSpeedDial();
  else openFabSpeedDial();
}

function openFabSpeedDial() {
  fabSpeedDialOpen = true;
  const menu = document.getElementById('fabDialMenu');
  const backdrop = document.getElementById('fabDialBackdrop');
  const btn = document.getElementById('quickFabBtn');
  if (menu) {
    menu.classList.add('is-open');
    menu.setAttribute('aria-hidden', 'false');
  }
  if (backdrop) backdrop.classList.add('is-open');
  if (btn) {
    btn.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
  }
  if (navigator.vibrate) {
    try { navigator.vibrate(10); } catch (e) {}
  }
}

function closeFabSpeedDial() {
  fabSpeedDialOpen = false;
  const menu = document.getElementById('fabDialMenu');
  const backdrop = document.getElementById('fabDialBackdrop');
  const btn = document.getElementById('quickFabBtn');
  if (menu) {
    menu.classList.remove('is-open');
    menu.setAttribute('aria-hidden', 'true');
  }
  if (backdrop) backdrop.classList.remove('is-open');
  if (btn) {
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  }
}

function selectFabDialAction(action) {
  closeFabSpeedDial();
  if (action === 'transfer') {
    openTransferModal();
    return;
  }
  if (['expense', 'income', 'deposit', 'repay'].includes(action)) {
    openFabQuickModal(action);
  }
}

// ============================================================================
// 内置简易算术键盘（支持 + / - 表达式计算，避免手机系统键盘遮挡）
// ============================================================================
function evaluateCalcExpr(rawExpr) {
  const cleaned = String(rawExpr || '').replace(/−/g, '-').replace(/\s+/g, '');
  if (!cleaned) return 0;
  // 若仅包含数字、小数点与加减号，安全拆项计算
  if (!/^[0-9.+\-]+$/.test(cleaned)) return NaN;
  const tokens = cleaned.match(/[+\-]?[0-9]*\.?[0-9]+/g);
  if (!tokens || tokens.length === 0) return NaN;
  let sum = 0;
  for (const tk of tokens) {
    const num = parseFloat(tk);
    if (isNaN(num)) return NaN;
    sum += num;
  }
  return Number(sum.toFixed(2));
}

function hasCalcOperator(rawExpr) {
  const s = String(rawExpr || '').replace(/−/g, '-');
  return /\d[+\-]\d/.test(s);
}

function openCalcKeypad(target) {
  const pad = document.getElementById(target === 'qr' ? 'qrKeypad' : 'fabKeypad');
  const inp = document.getElementById(target === 'qr' ? 'qrAmountInput' : 'fabAmountInput');
  const wasHidden = pad && pad.classList.contains('hidden');
  if (pad) pad.classList.remove('hidden');
  if (inp) inp.classList.add('is-calc-active');
  if (wasHidden && pad) {
    requestAnimationFrame(() => {
      try { pad.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
    });
  }
}

function closeCalcKeypad(target) {
  const pad = document.getElementById(target === 'qr' ? 'qrKeypad' : 'fabKeypad');
  const inp = document.getElementById(target === 'qr' ? 'qrAmountInput' : 'fabAmountInput');
  if (pad) pad.classList.add('hidden');
  if (inp) inp.classList.remove('is-calc-active');
}

function syncCalcDisplay(target) {
  const inp = document.getElementById(target === 'qr' ? 'qrAmountInput' : 'fabAmountInput');
  const prevEl = document.getElementById(target === 'qr' ? 'qrExprPreview' : 'fabExprPreview');
  if (!inp || !prevEl) return;
  const val = (inp.value || '').trim();
  if (hasCalcOperator(val)) {
    const res = evaluateCalcExpr(val);
    if (isFinite(res)) {
      prevEl.textContent = `= ${formatMoney(res)}`;
      prevEl.classList.remove('hidden');
      return;
    }
  }
  prevEl.textContent = '';
  prevEl.classList.add('hidden');
}

function pressCalcKey(target, key) {
  const inp = document.getElementById(target === 'qr' ? 'qrAmountInput' : 'fabAmountInput');
  if (!inp) return;
  let val = String(inp.value || '');

  if (key === 'C') {
    val = '';
  } else if (key === 'BACK') {
    val = val.slice(0, -1);
  } else if (key === 'DONE') {
    if (val) {
      const res = evaluateCalcExpr(val);
      if (isFinite(res) && res > 0) {
        val = res.toFixed(2).replace(/\.00$/, '');
      }
    }
    inp.value = val;
    syncCalcDisplay(target);
    closeCalcKeypad(target);
    return;
  } else if (key === '+' || key === '-') {
    if (!val) return;
    if (/[+\-.]$/.test(val)) {
      val = val.slice(0, -1) + key;
    } else {
      val += key;
    }
  } else if (key === '.') {
    const parts = val.split(/[+\-]/);
    const curSeg = parts[parts.length - 1] || '';
    if (curSeg.includes('.')) return;
    val += curSeg === '' ? '0.' : '.';
  } else if (/^\d$/.test(key)) {
    const parts = val.split(/[+\-]/);
    const curSeg = parts[parts.length - 1] || '';
    if (curSeg === '0') {
      val = val.slice(0, -1) + key;
    } else if (curSeg.includes('.') && curSeg.split('.')[1].length >= 2) {
      return;
    } else {
      val += key;
    }
  }

  inp.value = val;
  syncCalcDisplay(target);
  if (navigator.vibrate) {
    try { navigator.vibrate(6); } catch (e) {}
  }
}

function fillQuickAmount(target, amtStr) {
  const inp = document.getElementById(target === 'qr' ? 'qrAmountInput' : 'fabAmountInput');
  if (!inp) return;
  inp.value = String(amtStr);
  syncCalcDisplay(target);
  triggerTapHaptic(6);
}

function fillQuickNote(target, noteText) {
  const inp = document.getElementById(target === 'qr' ? 'qrNoteInput' : 'fabNoteInput');
  if (!inp) return;
  inp.value = String(noteText);
  syncNoteClearBtn(target);
  triggerTapHaptic(6);
}

// ============================================================================
// 常用金额 / 常用短备注 / 高频常用分类统计
// ============================================================================
function getCategoryQuickSuggestions(catId) {
  const amtMap = new Map();
  const noteMap = new Map();
  const txs = (appState.transactions || []).filter(t => t && t.categoryId === catId);

  txs.forEach(t => {
    const ts = getItemSortTime(t);
    const amt = Number(t.amount);
    if (isFinite(amt) && amt > 0) {
      const key = amt.toFixed(2).replace(/\.00$/, '');
      const prev = amtMap.get(key) || { key, count: 0, lastTs: 0 };
      prev.count += 1;
      prev.lastTs = Math.max(prev.lastTs, ts);
      amtMap.set(key, prev);
    }
    const note = typeof t.note === 'string' ? t.note.trim() : '';
    if (note && note.length <= 20) {
      const prev = noteMap.get(note) || { note, count: 0, lastTs: 0 };
      prev.count += 1;
      prev.lastTs = Math.max(prev.lastTs, ts);
      noteMap.set(note, prev);
    }
  });

  const amounts = Array.from(amtMap.values())
    .sort((a, b) => (b.count - a.count) || (b.lastTs - a.lastTs))
    .slice(0, 4)
    .map(x => x.key);

  const notes = Array.from(noteMap.values())
    .sort((a, b) => (b.lastTs - a.lastTs) || (b.count - a.count))
    .slice(0, 3)
    .map(x => x.note);

  return { amounts, notes };
}

function renderCategoryQuickFills(target, catId) {
  const amtHost = document.getElementById(target === 'qr' ? 'qrQuickAmounts' : 'fabQuickAmounts');
  const noteHost = document.getElementById(target === 'qr' ? 'qrQuickNotes' : 'fabQuickNotes');
  if (!catId) {
    if (amtHost) { amtHost.innerHTML = ''; amtHost.classList.add('hidden'); }
    if (noteHost) { noteHost.innerHTML = ''; noteHost.classList.add('hidden'); }
    return;
  }

  const { amounts, notes } = getCategoryQuickSuggestions(catId);
  if (amtHost) {
    if (amounts.length > 0) {
      amtHost.innerHTML = amounts.map(a =>
        `<button type="button" class="quick-fill-chip tabular-nums" onclick="fillQuickAmount('${target}', '${a}')">${escapeHtml(a)}</button>`
      ).join('');
      amtHost.classList.remove('hidden');
    } else {
      amtHost.innerHTML = '';
      amtHost.classList.add('hidden');
    }
  }
  if (noteHost) {
    if (notes.length > 0) {
      noteHost.innerHTML = notes.map(n =>
        `<button type="button" class="quick-fill-chip is-note" onclick="fillQuickNote('${target}', ${JSON.stringify(n).replace(/"/g, '&quot;')})">${escapeHtml(n)}</button>`
      ).join('');
      noteHost.classList.remove('hidden');
    } else {
      noteHost.innerHTML = '';
      noteHost.classList.add('hidden');
    }
  }
}

function getRecentCategoriesForKind(kind, limit = 4) {
  const cats = getSortedCategoriesForKind(kind);
  if (cats.length <= 3) return [];
  const stats = new Map();
  (appState.transactions || []).forEach(t => {
    if (!t || t.kind !== kind || !t.categoryId) return;
    const prev = stats.get(t.categoryId) || { count: 0, lastTs: 0 };
    prev.count += 1;
    prev.lastTs = Math.max(prev.lastTs, getItemSortTime(t));
    stats.set(t.categoryId, prev);
  });
  return cats
    .filter(c => stats.has(c.id))
    .sort((a, b) => {
      const sa = stats.get(a.id);
      const sb = stats.get(b.id);
      return (sb.count - sa.count) || (sb.lastTs - sa.lastTs);
    })
    .slice(0, limit);
}

function openCategoryModalFromFab() {
  const presetKind = fabCurrentKind || 'expense';
  closeCalcKeypad('fab');
  closeModal('fabQuickModal');
  openCategoryModal();
  selectCategoryKind(presetKind);
}

function openFabQuickModal(presetKind = null) {
  if (appState.accounts.length === 0) {
    showToast('请先添加一个账户');
    return;
  }
  if (appState.categories.length === 0) {
    showToast('暂无记账项目，请先点「+ 项目」创建');
    openCategoryModal();
    if (presetKind && ['expense', 'income', 'deposit', 'repay'].includes(presetKind)) {
      selectCategoryKind(presetKind);
    }
    return;
  }

  let initialKind = 'expense';
  let lastCatId = '';
  try {
    lastCatId = localStorage.getItem(FAB_LAST_CAT_KEY) || '';
  } catch (e) {}

  const lastCat = lastCatId ? appState.categories.find(c => c.id === lastCatId) : null;
  if (presetKind && ['expense', 'income', 'deposit', 'repay'].includes(presetKind)) {
    initialKind = presetKind;
  } else if (lastCat) {
    initialKind = lastCat.kind;
  } else if (!appState.categories.some(c => c.kind === 'expense')) {
    initialKind = appState.categories[0].kind;
  }

  document.getElementById('fabAmountInput').value = '';
  syncCalcDisplay('fab');
  closeCalcKeypad('fab');
  document.getElementById('fabNoteInput').value = '';
  syncNoteClearBtn('fab');
  setFabDateOffset(0);

  const preferredCat = (lastCat && lastCat.kind === initialKind) ? lastCat.id : null;
  selectFabKind(initialKind, preferredCat);
  openModal('fabQuickModal');
}

function selectFabKind(kind, preferredCatId = null) {
  fabCurrentKind = kind;
  const titleMap = {
    expense: '记支出',
    income: '记收入',
    deposit: '记存入',
    repay: '记还债'
  };
  const titleEl = document.getElementById('fabModalTitle');
  if (titleEl) titleEl.textContent = titleMap[kind] || '记一笔';

  const list = getSortedCategoriesForKind(kind);
  const pillsHost = document.getElementById('fabCategoryPills');
  const recentWrap = document.getElementById('fabRecentCatsWrap');
  const recentHost = document.getElementById('fabRecentCats');
  const hiddenCatEl = document.getElementById('fabSelectedCatId');

  if (list.length === 0) {
    pillsHost.innerHTML = `<div class="fab-cat-empty">该大类暂无项目，可点右上「+ 新建」创建</div>`;
    if (recentWrap) recentWrap.classList.add('hidden');
    if (recentHost) recentHost.innerHTML = '';
    hiddenCatEl.value = '';
    document.getElementById('fabFromAccountGroup').classList.add('hidden');
    populateAccountSelect('fabPrimaryAccountSelect');
    renderCategoryQuickFills('fab', '');
    return;
  }

  const recentCats = getRecentCategoriesForKind(kind, 4);
  if (recentWrap && recentHost) {
    if (recentCats.length > 0) {
      recentHost.innerHTML = recentCats.map(cat =>
        `<button type="button" class="fab-recent-chip" data-fab-recent="${cat.id}" onclick="selectFabCategory('${cat.id}')">${escapeHtml(cat.name)}</button>`
      ).join('');
      recentWrap.classList.remove('hidden');
    } else {
      recentHost.innerHTML = '';
      recentWrap.classList.add('hidden');
    }
  }

  if (kind === 'expense') {
    const essentialList = list.filter(c => c.subType !== 'discretionary');
    const discretionaryList = list.filter(c => c.subType === 'discretionary');
    const renderCol = (title, items, colCls) => {
      if (items.length === 0) return '';
      const btns = items.map(cat => `
        <button type="button" class="fab-cat-pill fab-cat-col-btn ${colCls}" data-fab-cat="${cat.id}" onclick="selectFabCategory('${cat.id}')">
          <span>${escapeHtml(cat.name)}</span>
        </button>
      `).join('');
      return `
        <div class="fab-cat-col">
          <div class="fab-cat-col-title ${colCls}">${title}</div>
          <div class="fab-cat-col-list">${btns}</div>
        </div>
      `;
    };
    pillsHost.classList.add('is-expense-cols');
    pillsHost.innerHTML = `<div class="fab-cat-columns${(essentialList.length === 0 || discretionaryList.length === 0) ? ' is-single' : ''}">`
      + renderCol('维持性支出', essentialList, 'is-essential')
      + renderCol('非必要支出', discretionaryList, 'is-discretionary')
      + `</div>`;
  } else {
    pillsHost.classList.remove('is-expense-cols');
    pillsHost.innerHTML = list.map(cat => {
      let dotColor = '#38BDF8';
      if (cat.kind === 'income') dotColor = '#34D399';
      else if (cat.kind === 'deposit' || cat.kind === 'repay') dotColor = '#818CF8';
      return `
        <button type="button" class="fab-cat-pill" data-fab-cat="${cat.id}" onclick="selectFabCategory('${cat.id}')">
          <span class="fab-cat-dot" style="background: ${dotColor};"></span>
          <span>${escapeHtml(cat.name)}</span>
        </button>
      `;
    }).join('');
  }

  const targetCat = (preferredCatId && list.some(c => c.id === preferredCatId))
    ? preferredCatId
    : (recentCats.length > 0 ? recentCats[0].id : list[0].id);
  selectFabCategory(targetCat);
}

function selectFabCategory(catId) {
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;

  document.getElementById('fabSelectedCatId').value = cat.id;
  document.querySelectorAll('#fabCategoryPills .fab-cat-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-fab-cat') === cat.id);
  });
  document.querySelectorAll('#fabRecentCats .fab-recent-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-fab-recent') === cat.id);
  });

  renderCategoryQuickFills('fab', cat.id);

  const primaryLabel = document.getElementById('fabPrimaryAccountLabel');
  const fromGroup = document.getElementById('fabFromAccountGroup');
  const fromLabel = document.getElementById('fabFromAccountLabel');

  populateAccountSelect('fabPrimaryAccountSelect', cat.defaultAccountId);

  if (cat.kind === 'expense') {
    primaryLabel.textContent = '扣款账户';
    fromGroup.classList.add('hidden');
  } else if (cat.kind === 'income') {
    primaryLabel.textContent = '入账账户';
    fromGroup.classList.add('hidden');
  } else if (cat.kind === 'deposit') {
    primaryLabel.textContent = '存入目标账户';
    if (cat.sourceMode === 'internal') {
      fromGroup.classList.remove('hidden');
      fromLabel.textContent = '扣款来源账户';
      populateAccountSelect('fabFromAccountSelect', cat.fromAccountId);
    } else {
      fromGroup.classList.add('hidden');
    }
  } else if (cat.kind === 'repay') {
    primaryLabel.textContent = '偿还负债账户';
    fromGroup.classList.remove('hidden');
    fromLabel.textContent = '扣款资产账户 (可选)';
    populateAccountSelect('fabFromAccountSelect', cat.fromAccountId);
    const fromSel = document.getElementById('fabFromAccountSelect');
    fromSel.insertAdjacentHTML('afterbegin', '<option value="">不扣减资产账户 (仅减少欠债)</option>');
    fromSel.value = cat.fromAccountId || '';
  }
}

function submitFabQuickForm(e, keepOpen = false) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();

  const catId = document.getElementById('fabSelectedCatId').value;
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) {
    showToast('请先选择一个项目类别');
    return;
  }

  const rawExpr = (document.getElementById('fabAmountInput').value || '').trim();
  const amount = evaluateCalcExpr(rawExpr);
  const date = document.getElementById('fabDateInput').value;
  const primaryAccountId = document.getElementById('fabPrimaryAccountSelect').value;
  const note = document.getElementById('fabNoteInput').value.trim();

  if (!amount || amount <= 0) {
    showToast('请输入有效金额');
    triggerInputShake('fabAmountInput');
    openCalcKeypad('fab');
    return;
  }
  if (!primaryAccountId) {
    showToast('请选择关联账户');
    return;
  }

  let fromAccountId = null;
  if (cat.kind === 'deposit' && cat.sourceMode === 'internal') {
    fromAccountId = document.getElementById('fabFromAccountSelect').value;
    if (fromAccountId === primaryAccountId) {
      showToast('存入目标账户与扣款账户不能相同');
      return;
    }
  } else if (cat.kind === 'repay') {
    fromAccountId = document.getElementById('fabFromAccountSelect').value || null;
    if (fromAccountId && fromAccountId === primaryAccountId) {
      showToast('还款目标与扣款账户不能相同');
      return;
    }
  }

  if (!canAcquireQuickSubmitLock()) return;

  const priAccObj = appState.accounts.find(a => a.id === primaryAccountId);
  const fromAccObj = fromAccountId ? appState.accounts.find(a => a.id === fromAccountId) : null;
  if (!cat.defaultAccountId || !appState.accounts.some(a => a.id === cat.defaultAccountId)) {
    cat.defaultAccountId = primaryAccountId;
  }

  const newTxId = generateId('tx');
  appState.transactions.push({
    id: newTxId,
    categoryId: cat.id,
    categoryNameSnapshot: cat.name,
    kind: cat.kind,
    subType: cat.subType || null,
    amount: Number(amount.toFixed(2)),
    date,
    accountId: primaryAccountId,
    accountNameSnapshot: priAccObj ? priAccObj.name : '',
    sourceMode: cat.sourceMode || 'external',
    fromAccountId,
    fromAccountNameSnapshot: fromAccObj ? fromAccObj.name : '',
    note,
    createdAt: Date.now()
  });

  try {
    localStorage.setItem(FAB_LAST_CAT_KEY, cat.id);
  } catch (err) {}

  saveState();
  renderAll();

  const undoFn = () => {
    appState.transactions = appState.transactions.filter(t => t.id !== newTxId);
    saveState();
    renderAll();
    showToast(`已撤销「${cat.name}」 ${formatMoney(amount)}`);
  };

  triggerTapHaptic(12);
  showToast(`已记「${cat.name}」 ${formatMoney(amount)}`, undoFn);

  if (keepOpen) {
    document.getElementById('fabAmountInput').value = '';
    syncCalcDisplay('fab');
    triggerSaveFlash('fabAmountInput');
    document.getElementById('fabNoteInput').value = '';
  syncNoteClearBtn('fab');
    renderCategoryQuickFills('fab', cat.id);
  } else {
    closeCalcKeypad('fab');
    closeModal('fabQuickModal');
  }
}


function unlockEpfInitialInput() {
  const el = document.getElementById('accInitialInput');
  const btn = document.getElementById('epfUnlockInitBtn');
  if (!el) return;
  el.readOnly = false;
  if (btn) btn.classList.add('hidden');
  showToast('已解锁起始本金，请谨慎修改');
}

function updateEpfLivePreview() {
  const previewEl = document.getElementById('epfLivePreview');
  const editId = document.getElementById('editAccountId')?.value;
  if (!previewEl || !editId) return;
  const acc = appState.accounts.find(a => a.id === editId);
  const raw = (document.getElementById('epfNewTotalInput')?.value || '').trim();
  if (!acc || getAccountCategory(acc) !== 'epf' || raw === '') {
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    return;
  }
  const newTotal = parseFloat(raw);
  if (isNaN(newTotal) || newTotal < 0) {
    previewEl.classList.add('hidden');
    return;
  }
  const costNow = calculateAccountBalance(acc.id, null);
  const prevInt = getEpfInterestTotal(acc, null);
  const delta = Number((newTotal - (costNow + prevInt)).toFixed(2));
  const nextInt = Number((prevInt + delta).toFixed(2));
  const dColor = delta >= 0 ? '#34D399' : '#F87171';
  const tColor = nextInt >= 0 ? '#34D399' : '#F87171';
  previewEl.classList.remove('hidden');
  previewEl.innerHTML = `
    <span>本次派息 <strong style="color: ${dColor};">${delta >= 0 ? '+' : '-'}${formatMoney(Math.abs(delta))}</strong></span>
    <span>更新后累计 <strong style="color: ${tColor};">${nextInt >= 0 ? '+' : '-'}${formatMoney(Math.abs(nextInt))}</strong></span>
  `;
}

function renderEpfHistoryInModal(acc) {
  const wrapEl = document.getElementById('epfHistoryWrap');
  const listEl = document.getElementById('epfHistoryList');
  if (!wrapEl || !listEl) return;
  const hist = getEpfInterestHistory(acc);
  if (hist.length === 0) {
    wrapEl.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }
  wrapEl.classList.remove('hidden');
  const recent = hist.slice(-5).reverse();
  listEl.innerHTML = recent.map(item => {
    const cls = item.interestDelta >= 0 ? 'is-gain' : 'is-loss';
    const sign = item.interestDelta >= 0 ? '+' : '-';
    return `
      <div class="inv-history-row">
        <span class="inv-history-date">${item.date}</span>
        <span class="inv-history-val">${formatMoney(item.totalBalance)}</span>
        <span class="inv-history-delta"><span class="${cls}">${sign}${formatMoney(Math.abs(item.interestDelta))}</span></span>
      </div>
    `;
  }).join('');
}

let _quickSubmitLockedUntil = 0;

function triggerTapHaptic(ms = 8) {
  try {
    if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch (e) {}
}

function triggerInputShake(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('is-shake');
  void el.offsetWidth;
  el.classList.add('is-shake');
  setTimeout(() => el.classList.remove('is-shake'), 380);
}

function triggerSaveFlash(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('is-saved-flash');
  void el.offsetWidth;
  el.classList.add('is-saved-flash');
  setTimeout(() => el.classList.remove('is-saved-flash'), 480);
}

function syncNoteClearBtn(target) {
  const inp = document.getElementById(target === 'qr' ? 'qrNoteInput' : 'fabNoteInput');
  const btn = document.getElementById(target === 'qr' ? 'qrNoteClearBtn' : 'fabNoteClearBtn');
  if (!inp || !btn) return;
  if ((inp.value || '').length > 0) btn.classList.remove('hidden');
  else btn.classList.add('hidden');
}

function clearNoteInput(target) {
  const inp = document.getElementById(target === 'qr' ? 'qrNoteInput' : 'fabNoteInput');
  if (!inp) return;
  inp.value = '';
  syncNoteClearBtn(target);
  triggerTapHaptic(6);
  inp.focus();
}

function canAcquireQuickSubmitLock() {
  const now = Date.now();
  if (now < _quickSubmitLockedUntil) return false;
  _quickSubmitLockedUntil = now + 350;
  return true;
}

document.addEventListener('keydown', (e) => {
  const topModalId = typeof getTopOpenModalId === 'function' ? getTopOpenModalId() : null;
  if (topModalId !== 'fabQuickModal' && topModalId !== 'quickRecordModal') return;

  const active = document.activeElement;
  if (active && (
    active.id === 'fabNoteInput' ||
    active.id === 'qrNoteInput' ||
    active.tagName === 'SELECT' ||
    active.type === 'date' ||
    active.isContentEditable
  )) {
    return;
  }

  const target = topModalId === 'fabQuickModal' ? 'fab' : 'qr';
  if (/^[0-9]$/.test(e.key) || e.key === '+' || e.key === '-' || e.key === '.') {
    e.preventDefault();
    openCalcKeypad(target);
    pressCalcKey(target, e.key);
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    openCalcKeypad(target);
    pressCalcKey(target, 'BACK');
  } else if (e.key === 'Delete') {
    e.preventDefault();
    pressCalcKey(target, 'C');
  } else if (e.key === 'Enter' && active?.tagName !== 'BUTTON') {
    e.preventDefault();
    if (target === 'fab') submitFabQuickForm(null, false);
    else saveQuickRecordForm(null, false);
  }
});

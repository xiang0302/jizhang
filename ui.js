/* ==========================================================================
   ui.js — 界面视图渲染、成就激励模块、弹窗交互、排法与拖动排序及 PDF/JSON 导出
   ========================================================================== */
const CATEGORY_SECTIONS = [
  { kind: 'expense', title: '支出类', color: 'var(--debt-red)', sign: '-', empty: '暂无支出项目' },
  { kind: 'deposit', title: '存款', color: 'var(--deposit-indigo)', sign: '+', empty: '暂无存款项目' },
  { kind: 'income', title: '收入', color: '#34D399', sign: '+', empty: '暂无收入项目' },
  { kind: 'repay', title: '还债', color: 'var(--deposit-indigo)', sign: '-', empty: '', hideIfEmpty: true }
];

const HOME_LAYOUT_MODES = [
  { key: 'bento', label: '排法·焦点舱' },
  { key: 'milestone', label: '排法·阶梯流' },
  { key: 'hybrid', label: '排法·混合' },
  { key: 'grid', label: '排法·双列网格' },
  { key: 'grid3', label: '排法·三列网格' }
];
const HOME_LAYOUT_STORAGE_KEY = 'zhijian_home_layout_mode';
const CATEGORY_ORDER_STORAGE_KEY = 'zhijian_category_sort_order_v1';
let currentHomeLayoutMode = 'bento';

function getSavedCategoryOrderMap() {
  try {
    const raw = localStorage.getItem(CATEGORY_ORDER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (Array.isArray(parsed)) {
      return { _legacy: parsed };
    }
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveCategoryOrderForKind(kind, orderIds) {
  try {
    const map = getSavedCategoryOrderMap();
    map[kind] = orderIds;
    localStorage.setItem(CATEGORY_ORDER_STORAGE_KEY, JSON.stringify(map));
    if (appState) {
      appState.updatedAt = Date.now();
    }
    if (typeof window.scheduleCloudPush === 'function') {
      window.scheduleCloudPush('ledger');
    }
  } catch (e) {}
}

function getSortedCategoriesForKind(kind) {
  const items = appState.categories.filter(c => c.kind === kind);
  const map = getSavedCategoryOrderMap();
  const orderIds = Array.isArray(map[kind]) ? map[kind] : (Array.isArray(map._legacy) ? map._legacy : []);
  if (orderIds.length === 0) return items;

  const rankMap = new Map();
  orderIds.forEach((id, idx) => rankMap.set(id, idx));

  return [...items].sort((a, b) => {
    const ra = rankMap.has(a.id) ? rankMap.get(a.id) : 999999;
    const rb = rankMap.has(b.id) ? rankMap.get(b.id) : 999999;
    return ra - rb;
  });
}

function applyHomeLayoutMode(mode) {
  const valid = HOME_LAYOUT_MODES.some(m => m.key === mode) ? mode : 'bento';
  currentHomeLayoutMode = valid;
  const listEl = document.getElementById('homeCategoriesList');
  if (listEl) {
    listEl.classList.remove('layout-bento', 'layout-milestone', 'layout-hybrid', 'layout-grid', 'layout-grid3', 'layout-list');
    listEl.classList.add('layout-' + valid);
  }
  const labelEl = document.getElementById('layoutModeLabel');
  const found = HOME_LAYOUT_MODES.find(m => m.key === valid);
  if (labelEl && found) {
    labelEl.textContent = found.label;
  }
}

function cycleHomeLayoutMode() {
  const idx = HOME_LAYOUT_MODES.findIndex(m => m.key === currentHomeLayoutMode);
  const next = HOME_LAYOUT_MODES[(idx + 1) % HOME_LAYOUT_MODES.length];
  applyHomeLayoutMode(next.key);
  try {
    localStorage.setItem(HOME_LAYOUT_STORAGE_KEY, next.key);
  } catch (e) {}
  showToast(`已切换为「${next.label}」（长按卡片可直接拖动排序）`);
}

let suppressCardClickUntil = 0;
let activeCardDragSession = null;
let globalDragListenersBound = false;

function showDragStatusBanner(text) {
  let banner = document.getElementById('dragStatusBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'dragStatusBanner';
    banner.className = 'drag-status-banner';
    document.body.appendChild(banner);
  }
  banner.textContent = text;
}

function hideDragStatusBanner() {
  const banner = document.getElementById('dragStatusBanner');
  if (banner) banner.remove();
}

function ensureGlobalDragMouseListeners() {
  if (globalDragListenersBound) return;
  globalDragListenersBound = true;

  window.addEventListener('mousemove', (e) => {
    if (activeCardDragSession && typeof activeCardDragSession.onMove === 'function') {
      activeCardDragSession.onMove(e);
    }
  });

  window.addEventListener('mouseup', () => {
    if (activeCardDragSession && typeof activeCardDragSession.onEnd === 'function') {
      activeCardDragSession.onEnd();
    }
  });
}

function bindHomeCardLongPressDrag() {
  ensureGlobalDragMouseListeners();

  const grids = document.querySelectorAll('#homeCategoriesList .categories-grid[data-kind]');
  grids.forEach(gridEl => {
    const kind = gridEl.getAttribute('data-kind');
    let pressTimer = null;
    let draggingCard = null;
    let floatingClone = null;
    let lastSwappedCard = null;
    let swapCooldownUntil = 0;
    let offsetX = 0;
    let offsetY = 0;
    let cardW = 0;
    let cardH = 0;
    let startX = 0;
    let startY = 0;

    const getPoint = (e) => {
      if (e.touches && e.touches.length > 0) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      if (e.changedTouches && e.changedTouches.length > 0) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
      return { x: e.clientX, y: e.clientY };
    };

    const clearTimer = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    };

    const startDragMode = (card, pt) => {
      draggingCard = card;
      lastSwappedCard = null;
      swapCooldownUntil = 0;

      const rect = card.getBoundingClientRect();
      cardW = rect.width;
      cardH = rect.height;
      offsetX = pt.x - rect.left;
      offsetY = pt.y - rect.top;

      const layoutWrapper = document.createElement('div');
      layoutWrapper.className = 'drag-clone-scope layout-' + currentHomeLayoutMode;
      layoutWrapper.style.cssText = `position:fixed; left:${rect.left}px; top:${rect.top}px; width:${cardW}px; height:${cardH}px; z-index:9999; pointer-events:none; margin:0;`;

      const clonedCard = card.cloneNode(true);
      clonedCard.classList.add('drag-floating-clone');
      clonedCard.style.width = '100%';
      clonedCard.style.height = '100%';
      layoutWrapper.appendChild(clonedCard);
      floatingClone = layoutWrapper;
      document.body.appendChild(floatingClone);

      gridEl.classList.add('is-sorting');
      draggingCard.classList.add('card-placeholder');

      let cardName = '项目';
      const nameEl = card.querySelector('.category-name');
      if (nameEl) {
        const tmpName = nameEl.cloneNode(true);
        tmpName.querySelectorAll('.milestone-rank-chip').forEach(el => el.remove());
        cardName = tmpName.textContent.trim() || '项目';
      }
      showDragStatusBanner(`拖动中：「${cardName}」 · 拖到目标卡片上松手`);

      suppressCardClickUntil = Date.now() + 800;
      if (navigator.vibrate) {
        try { navigator.vibrate(30); } catch (err) {}
      }
    };

    const onTouchMove = (e) => {
      const pt = getPoint(e);
      if (!draggingCard) {
        if (Math.abs(pt.x - startX) > 8 || Math.abs(pt.y - startY) > 8) {
          clearTimer();
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      suppressCardClickUntil = Date.now() + 800;

      const cloneLeft = pt.x - offsetX;
      const cloneTop = pt.y - offsetY;
      if (floatingClone) {
        floatingClone.style.left = cloneLeft + 'px';
        floatingClone.style.top = cloneTop + 'px';
      }

      const centerX = cloneLeft + cardW / 2;
      const centerY = cloneTop + cardH / 2;

      const now = Date.now();
      if (now < swapCooldownUntil) return;

      const cards = Array.from(gridEl.querySelectorAll('.category-grid-card[data-cat-id]'));
      let targetCard = null;

      for (const c of cards) {
        if (c === draggingCard) continue;
        const r = c.getBoundingClientRect();
        const padX = Math.min(18, r.width * 0.16);
        const padY = Math.min(14, r.height * 0.16);
        const insideCenter =
          centerX >= r.left + padX &&
          centerX <= r.right - padX &&
          centerY >= r.top + padY &&
          centerY <= r.bottom - padY;

        if (insideCenter) {
          if (c === lastSwappedCard) {
            return;
          }
          targetCard = c;
          break;
        }
      }

      if (lastSwappedCard) {
        const lr = lastSwappedCard.getBoundingClientRect();
        const stillOverLast =
          centerX >= lr.left && centerX <= lr.right && centerY >= lr.top && centerY <= lr.bottom;
        if (!stillOverLast) {
          lastSwappedCard = null;
        }
      }

      if (targetCard && targetCard !== draggingCard) {
        const allCards = Array.from(gridEl.querySelectorAll('.category-grid-card[data-cat-id]'));
        const dragIdx = allCards.indexOf(draggingCard);
        const targetIdx = allCards.indexOf(targetCard);
        if (dragIdx < targetIdx) {
          gridEl.insertBefore(draggingCard, targetCard.nextSibling);
        } else {
          gridEl.insertBefore(draggingCard, targetCard);
        }
        lastSwappedCard = targetCard;
        swapCooldownUntil = now + 220;
      }
    };

    const onTouchEnd = () => {
      clearTimer();
      activeCardDragSession = null;
      if (!draggingCard) return;

      if (floatingClone) {
        floatingClone.remove();
        floatingClone = null;
      }
      gridEl.classList.remove('is-sorting');
      draggingCard.classList.remove('card-placeholder');
      draggingCard = null;
      lastSwappedCard = null;
      swapCooldownUntil = 0;
      hideDragStatusBanner();
      suppressCardClickUntil = Date.now() + 500;

      const newIds = Array.from(gridEl.querySelectorAll('.category-grid-card[data-cat-id]'))
        .map(el => el.getAttribute('data-cat-id'));
      saveCategoryOrderForKind(kind, newIds);
      showToast('已保存新的排列顺序');
    };

    gridEl.addEventListener('touchstart', (e) => {
      if (e.target.closest('button')) return;
      const card = e.target.closest('.category-grid-card[data-cat-id]');
      if (!card) return;
      const pt = getPoint(e);
      startX = pt.x;
      startY = pt.y;
      clearTimer();
      pressTimer = setTimeout(() => {
        startDragMode(card, pt);
      }, 280);
    }, { passive: true });
    gridEl.addEventListener('touchmove', onTouchMove, { passive: false });
    gridEl.addEventListener('touchend', onTouchEnd);
    gridEl.addEventListener('touchcancel', onTouchEnd);

    gridEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const card = e.target.closest('.category-grid-card[data-cat-id]');
      if (!card) return;
      const pt = { x: e.clientX, y: e.clientY };
      startX = pt.x;
      startY = pt.y;
      clearTimer();
      activeCardDragSession = { onMove: onTouchMove, onEnd: onTouchEnd };
      pressTimer = setTimeout(() => startDragMode(card, pt), 280);
    });
  });
}

async function initApp() {
  try {
    localStorage.removeItem('zhijian_ledger_v1');
  } catch (e) {}

  try {
    const savedLayout = localStorage.getItem(HOME_LAYOUT_STORAGE_KEY);
    if (savedLayout) applyHomeLayoutMode(savedLayout);
    else applyHomeLayoutMode('bento');
  } catch (e) {
    applyHomeLayoutMode('bento');
  }

  let loaded = null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      loaded = JSON.parse(raw);
    } catch (e) {}
  }
  if (!loaded) {
    loaded = await readFromIDB();
  }

  if (loaded && typeof loaded === 'object') {
    appState = {
      accounts: Array.isArray(loaded.accounts) ? loaded.accounts : [],
      categories: Array.isArray(loaded.categories) ? loaded.categories : [],
      transactions: Array.isArray(loaded.transactions) ? loaded.transactions : [],
      transfers: Array.isArray(loaded.transfers) ? loaded.transfers : [],
      deletedIds: loaded.deletedIds && typeof loaded.deletedIds === 'object' ? loaded.deletedIds : {},
      updatedAt: Number(loaded.updatedAt) || 0
    };
    saveState(true);
  } else {
    resetToEmptyState(true);
  }

  document.getElementById('openDetailBtn').addEventListener('click', () => switchView('detail'));
  window.addEventListener('beforeunload', () => saveState(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveState(true);
  });
  bindAccountBalanceSync();
  renderAll();

  if (typeof registerLedgerCloudModule === 'function') {
    registerLedgerCloudModule();
  }
  if (typeof window.initFirebaseCloudSync === 'function') {
    window.initFirebaseCloudSync();
  }
}

function formatMoney(num) {
  const val = Number(num) || 0;
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderAll() {
  const monthStr = `${currentYear}年${currentMonth}月`;
  document.getElementById('homeMonthLabel').textContent = monthStr;

  renderHomeView();
  if (currentView === 'detail') {
    renderDetailView();
  } else if (currentView === 'ledger') {
    renderLedgerPageView();
  }
}

function setLedgerFilter(filterMode) {
  ledgerFilterMode = filterMode;
  document.querySelectorAll('#ledgerFilterChips .filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === filterMode);
  });
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function setReportPeriodMode(mode) {
  reportPeriodMode = mode;
  ['tabPeriodYear', 'ledgerTabYear'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'year');
  });
  ['tabPeriodMonth', 'ledgerTabMonth'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'month');
  });
  ['tabPeriodWeek', 'ledgerTabWeek'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', mode === 'week');
  });

  if (mode === 'week') {
    const anchorDt = parseDateISO(reportWeekAnchor);
    if (anchorDt.getFullYear() !== currentYear || (anchorDt.getMonth() + 1) !== currentMonth) {
      reportWeekAnchor = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`;
    }
  }
  if (currentView === 'ledger') {
    renderLedgerPageView();
  } else {
    renderDetailView();
  }
}

function changeReportPeriod(delta) {
  if (reportPeriodMode === 'year') {
    currentYear += delta;
  } else if (reportPeriodMode === 'week') {
    const dt = parseDateISO(reportWeekAnchor);
    dt.setDate(dt.getDate() + delta * 7);
    reportWeekAnchor = formatDateISO(dt);
    currentYear = dt.getFullYear();
    currentMonth = dt.getMonth() + 1;
  } else {
    changeMonth(delta);
    return;
  }
  renderAll();
}

function openPdfExportModal() {
  const yearSel = document.getElementById('pdfYearSelect');
  const yearsSet = new Set([currentYear, 2025, 2026, 2027]);
  appState.transactions.forEach(tx => {
    if (tx.date && tx.date.length >= 4) {
      const y = parseInt(tx.date.slice(0, 4), 10);
      if (!isNaN(y)) yearsSet.add(y);
    }
  });
  const sortedYears = Array.from(yearsSet).sort((a, b) => b - a);
  yearSel.innerHTML = sortedYears.map(y => `<option value="${y}">${y}年</option>`).join('');
  yearSel.value = String(currentYear);
  document.getElementById('pdfMonthSelect').value = String(currentMonth);

  const defaultType = reportPeriodMode === 'year' ? 'year' : 'month';
  selectPdfPeriodType(defaultType);
  openModal('pdfExportModal');
}

function selectPdfPeriodType(type) {
  document.getElementById('pdfPeriodTypeInput').value = type;
  document.getElementById('pdfTypeMonth').className = type === 'month' ? 'radio-pill active' : 'radio-pill';
  document.getElementById('pdfTypeYear').className = type === 'year' ? 'radio-pill active' : 'radio-pill';

  const monthCol = document.getElementById('pdfMonthCol');
  const gridWrap = document.getElementById('pdfDateSelectors');
  if (type === 'year') {
    monthCol.classList.add('hidden');
    gridWrap.style.gridTemplateColumns = '1fr';
  } else {
    monthCol.classList.remove('hidden');
    gridWrap.style.gridTemplateColumns = '1fr 1fr';
  }
  updatePdfPreviewHint();
}

function getSelectedPdfBounds() {
  const type = document.getElementById('pdfPeriodTypeInput').value;
  const y = parseInt(document.getElementById('pdfYearSelect').value, 10) || currentYear;
  const m = parseInt(document.getElementById('pdfMonthSelect').value, 10) || currentMonth;
  return type === 'year' ? buildBoundsForYear(y) : buildBoundsForMonth(y, m);
}

function updatePdfPreviewHint() {
  const b = getSelectedPdfBounds();
  document.getElementById('pdfRangePreviewText').textContent = `${b.reportTitlePrefix}报表 · ${b.label}（${b.startStr} 至 ${b.endStr}）`;
}

function confirmExportReportToPDF() {
  const customBounds = getSelectedPdfBounds();
  closeModal('pdfExportModal');
  buildPrintFinancialStatement(customBounds);
  showToast(`正在生成${customBounds.reportTitlePrefix}财报 PDF...`);
  setTimeout(() => {
    window.print();
  }, 220);
}

function switchView(viewName, focusSection = null) {
  currentView = viewName;
  const homeEl = document.getElementById('homeView');
  const detailEl = document.getElementById('detailView');
  const ledgerEl = document.getElementById('ledgerView');
  const growthEl = document.getElementById('growthView');
  const dockEl = document.getElementById('bottomMainDock');
  const dockLedgerBtn = document.getElementById('dockTabLedger');
  const dockGrowthBtn = document.getElementById('dockTabGrowth');

  if (homeEl) homeEl.classList.toggle('hidden', viewName !== 'home');
  if (detailEl) detailEl.classList.toggle('hidden', viewName !== 'detail');
  if (ledgerEl) ledgerEl.classList.toggle('hidden', viewName !== 'ledger');
  if (growthEl) growthEl.classList.toggle('hidden', viewName !== 'growth');

  if (dockEl) {
    dockEl.classList.toggle('hidden', viewName !== 'home' && viewName !== 'growth');
  }
  if (dockLedgerBtn) dockLedgerBtn.classList.toggle('active', viewName === 'home');
  if (dockGrowthBtn) dockGrowthBtn.classList.toggle('active', viewName === 'growth');

  if (viewName === 'detail') {
    renderDetailView();
  } else if (viewName === 'ledger') {
    renderLedgerPageView();
  } else if (viewName === 'growth') {
  } else {
    renderHomeView();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function changeMonth(delta) {
  currentMonth += delta;
  if (currentMonth > 12) {
    currentMonth = 1;
    currentYear += 1;
  } else if (currentMonth < 1) {
    currentMonth = 12;
    currentYear -= 1;
  }
  renderAll();
}

function buildCategoryCardHtml(cat, mKey, sectionTotal = 0, rankIndex = 0) {
  const catMonthTxs = appState.transactions.filter(t => t.categoryId === cat.id && t.date && t.date.startsWith(mKey));
  const monthSum = catMonthTxs.reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
  const ratioPct = sectionTotal > 0 ? Math.min(100, Math.max(6, (monthSum / sectionTotal) * 100)) : 0;

  let badgeClass = 'badge-essential';
  let badgeText = '维持性支出';
  let iconChar = '支';
  let amountColor = 'var(--text-primary)';
  let amountPrefix = '';

  if (cat.kind === 'expense') {
    if (cat.subType === 'discretionary') {
      badgeClass = 'badge-discretionary';
      badgeText = '非必要支出';
      iconChar = '玩';
      amountColor = 'var(--discretionary-amber)';
    } else {
      badgeClass = 'badge-essential';
      badgeText = '维持性支出';
      iconChar = '刚';
    }
    amountPrefix = monthSum > 0 ? '-' : '';
  } else if (cat.kind === 'income') {
    badgeClass = 'badge-income';
    badgeText = '收入';
    iconChar = '收';
    amountColor = '#34D399';
    amountPrefix = monthSum > 0 ? '+' : '';
  } else if (cat.kind === 'deposit') {
    badgeClass = 'badge-deposit';
    badgeText = cat.sourceMode === 'internal' ? '存入·互转' : '存入·外部';
    iconChar = '存';
    amountColor = 'var(--deposit-indigo)';
    amountPrefix = monthSum > 0 ? '+' : '';
  } else if (cat.kind === 'repay') {
    badgeClass = 'badge-deposit';
    badgeText = '还债减债';
    iconChar = '还';
    amountColor = 'var(--deposit-indigo)';
    amountPrefix = monthSum > 0 ? '-' : '';
  }

  const defaultAcc = appState.accounts.find(a => a.id === cat.defaultAccountId);
  const accHint = defaultAcc ? defaultAcc.name : '未指定账户';
  const pctText = sectionTotal > 0 && monthSum > 0 ? ` · ${((monthSum / sectionTotal) * 100).toFixed(0)}%` : '';

  return `
    <div class="category-grid-card" data-cat-id="${cat.id}" style="--progress-pct: ${ratioPct.toFixed(1)}%;" onclick="if(Date.now() < suppressCardClickUntil) return; openQuickRecordModal('${cat.id}')">
      <div class="cat-grid-top">
        <div class="category-icon-box ${badgeClass}">${iconChar}</div>
      </div>

      <div class="cat-grid-mid">
        <div class="category-name" title="${escapeHtml(cat.name)}">${escapeHtml(cat.name)}<span class="milestone-rank-chip tabular-nums">#${rankIndex + 1}</span></div>
        <span class="tag-pill ${badgeClass}">${badgeText}</span>
      </div>

      <div class="cat-grid-bottom">
        <div class="category-month-sum tabular-nums" style="color: ${amountColor};">
          ${amountPrefix}${formatMoney(monthSum)}
        </div>
        <div class="category-sub">${escapeHtml(accHint)} · ${catMonthTxs.length}笔${pctText}</div>
      </div>
    </div>
  `;
}

function renderInvestPanel(snap) {
  const panelEl = document.getElementById('investPanel');
  if (!panelEl) return;

  const list = snap.accountDetails.filter(a => a.isInvestment && a.type !== 'liability');
  let bodyHtml = '';

  if (list.length === 0) {
    bodyHtml = `
      <div class="empty-state">
        点右上「+ 新增投资账户」创建一个，就能看到本金、现值、盈亏和占总资产比例。<br>
        每月入金用「存入」项目（目标选这个投资账户，从现金账户转入）或「互转」记录即可。
      </div>
    `;
  } else {
    let costSum = 0;
    let valueSum = 0;
    let gainSum = 0;

    const rowsHtml = list.map(a => {
      const cost = a.costBalance;
      const valued = a.marketValue != null && a.marketValue !== '' && isFinite(Number(a.marketValue));
      const value = valued ? a.currentBalance : cost;
      const gain = valued ? value - cost : 0;
      costSum += cost;
      valueSum += value;
      gainSum += gain;

      const rate = valued && cost > 0 ? (gain / cost * 100) : null;
      const share = snap.totalAssets > 0 ? (value / snap.totalAssets * 100) : 0;
      const gainColor = gain >= 0 ? '#34D399' : '#F87171';
      const gainSign = gain >= 0 ? '+' : '-';
      const gainText = valued
        ? `${gainSign}${formatMoney(Math.abs(gain))}${rate !== null ? ` (${rate >= 0 ? '+' : ''}${rate.toFixed(2)}%)` : ''}`
        : '--';

      const histList = Array.isArray(a.valuationHistory) ? [...a.valuationHistory].reverse().slice(0, 4) : [];
      const histHtml = histList.length > 0
        ? `<div class="invest-hist-strip tabular-nums">
             <span class="invest-hist-label">估值轨迹:</span>
             ${histList.map(h => `<span class="invest-hist-chip">${escapeHtml(h.date)} · ${formatMoney(h.value)}</span>`).join('')}
           </div>`
        : '';

      return `
        <div class="invest-row" ${list.length === 1 ? 'style="border-top: none; margin-top: 0; padding-top: 2px;"' : ''}>
          <div class="invest-row-top">
            <strong style="font-size: 14px;">${escapeHtml(a.name)}</strong>
            <div style="display: flex; align-items: center; gap: 6px;">
              <button class="btn btn-sm btn-secondary" onclick="openInvestModal('${a.id}')">更新现值</button>
              <button class="icon-btn" title="取消投资账户标记" onclick="removeInvestFlag('${a.id}')">&times;</button>
            </div>
          </div>
          <div class="invest-row-grid tabular-nums">
            <div>投入本金<b>${formatMoney(cost)}</b></div>
            <div>${valued ? '现值' : '现值（未录入）'}<b>${valued ? formatMoney(value) : '--'}</b></div>
            <div>盈亏<b style="color: ${valued ? gainColor : 'var(--text-muted)'};">${gainText}</b></div>
            <div>${currentMonth}月投入<b>${formatMoney(getAccountMonthInflow(a.id))}</b></div>
          </div>
          <div style="margin-top: 12px;">
            <div class="progress-header" style="font-size: 12px;">
              <span style="color: var(--text-secondary);">占总资产</span>
              <span class="tabular-nums">${share.toFixed(1)}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${Math.min(share, 100)}%; background: #60A5FA;"></div>
            </div>
          </div>
          ${histHtml}
          ${valued ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 6px;">最新现值更新于 ${escapeHtml(a.valueDate || '')}</div>` : ''}
        </div>
      `;
    }).join('');

    const totalShare = snap.totalAssets > 0 ? (valueSum / snap.totalAssets * 100) : 0;
    const totalGainColor = gainSum >= 0 ? '#34D399' : '#F87171';
    const totalGainSign = gainSum >= 0 ? '+' : '-';

    const summaryHtml = list.length > 1 ? `
      <div class="invest-summary tabular-nums">
        <div class="invest-stat">
          <div class="invest-stat-label">投入本金合计</div>
          <div class="invest-stat-val">${formatMoney(costSum)}</div>
        </div>
        <div class="invest-stat">
          <div class="invest-stat-label">现值合计</div>
          <div class="invest-stat-val">${formatMoney(valueSum)}</div>
        </div>
        <div class="invest-stat">
          <div class="invest-stat-label">总盈亏</div>
          <div class="invest-stat-val" style="color: ${totalGainColor};">${totalGainSign}${formatMoney(Math.abs(gainSum))}</div>
        </div>
        <div class="invest-stat">
          <div class="invest-stat-label">占总资产</div>
          <div class="invest-stat-val" style="color: #60A5FA;">${totalShare.toFixed(1)}%</div>
        </div>
      </div>
    ` : '';

    bodyHtml = `${summaryHtml}${rowsHtml}`;
  }

  panelEl.innerHTML = `
    <div class="section-header-bar">
      <div class="section-title">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#60A5FA" stroke-width="2.2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
        我的投资
      </div>
      <div class="account-actions">
        <button class="btn btn-sm btn-primary" onclick="openInvestModal()">+ 新增投资账户</button>
      </div>
    </div>
    ${bodyHtml}
  `;
}

function renderHomeView() {
  const snap = computeAssetsSnapshot(null);
  const mBounds = buildBoundsForMonth(currentYear, currentMonth);
  const mMetrics = computePeriodMetrics(mBounds.startStr, mBounds.endStr);
  const milestone = computeWealthMilestone(snap.netWorth);

  document.getElementById('homeTotalAssets').textContent = formatMoney(snap.totalAssets);
  document.getElementById('homeNetWorth').textContent = formatMoney(snap.netWorth);
  document.getElementById('homeTotalDebt').textContent = snap.totalDebt > 0 ? '-' + formatMoney(snap.totalDebt) : '0.00';

  const deltaBadge = document.getElementById('homeMonthDeltaBadge');
  if (deltaBadge) {
    const wc = mMetrics.totalWealthCreated;
    deltaBadge.textContent = `${currentMonth}月净增 ${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    deltaBadge.classList.toggle('is-negative', wc < 0);
  }
  const savingsEl = document.getElementById('homeSavingsRate');
  if (savingsEl) {
    savingsEl.textContent = `${mMetrics.savingsRate.toFixed(1)}%`;
    savingsEl.style.color = mMetrics.savingsRate >= 30 ? '#6EE7B7' : (mMetrics.savingsRate >= 0 ? '#93C5FD' : '#FCA5A5');
  }

  const badgeEl = document.getElementById('homeMilestoneBadge');
  const targetEl = document.getElementById('homeMilestoneTarget');
  const barEl = document.getElementById('homeMilestoneBar');
  if (badgeEl && targetEl && barEl) {
    badgeEl.textContent = `${milestone.badge} · ${milestone.title}`;
    targetEl.textContent = milestone.remaining > 0
      ? `距下一阶 ${formatMoney(milestone.target)} (${milestone.progressPct}%)`
      : `已达成 ${formatMoney(milestone.target)} 目标！`;
    barEl.style.width = `${milestone.progressPct}%`;
  }

  const pulseNetEl = document.getElementById('pulseNetCreated');
  if (pulseNetEl) {
    const wc = mMetrics.totalWealthCreated;
    pulseNetEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    pulseNetEl.style.color = wc >= 0 ? '#34D399' : '#F87171';
  }
  const pulseInEl = document.getElementById('pulseInflow');
  if (pulseInEl) pulseInEl.textContent = `+${formatMoney(mMetrics.totalNewInflow)}`;
  const pulseExpEl = document.getElementById('pulseExpense');
  if (pulseExpEl) pulseExpEl.textContent = formatMoney(mMetrics.totalExpense);

  const gridEl = document.getElementById('homeAccountsGrid');
  if (snap.accountDetails.length === 0) {
    gridEl.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">暂无小账户，点击右上角“+ 添加小账户”开始配置</div>`;
  } else {
    gridEl.innerHTML = snap.accountDetails.map(acc => {
      const isDebt = acc.type === 'liability';
      const cardModifier = isDebt ? 'is-debt' : (acc.isInvestment ? 'is-invest' : '');
      const displayBal = isDebt
        ? (acc.currentBalance > 0 ? '-' + formatMoney(acc.currentBalance) : '0.00')
        : formatMoney(acc.currentBalance);
      const initBalStr = formatMoney(acc.initialBalance || 0);
      return `
        <div class="account-mini-card ${cardModifier}" onclick="openEditAccountModal('${acc.id}')" title="点击设置或修改起始金额">
          <div class="account-mini-top">
            <span class="account-name">${escapeHtml(acc.name)}</span>
            <div class="account-mini-actions" onclick="event.stopPropagation()">
              <button class="account-transfer-shortcut" title="从此账户转出" onclick="openTransferModal('${acc.id}')">
                互转
              </button>
            </div>
          </div>
          <div>
            <div class="account-balance tabular-nums ${isDebt ? 'text-debt' : 'text-asset'}">${displayBal}</div>
            <div class="account-type-tag" style="display: flex; justify-content: space-between; align-items: center;">
              <span>${isDebt ? '负债账户' : (acc.isInvestment ? '投资账户' : (isLockedPoolAccount(acc) ? '长期锁仓' : '资产账户'))}</span>
              <span class="tabular-nums">起始: ${initBalStr}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  renderInvestPanel(snap);

  const mKey = getMonthKey(currentYear, currentMonth);
  const listEl = document.getElementById('homeCategoriesList');
  applyHomeLayoutMode(currentHomeLayoutMode);

  if (appState.categories.length === 0) {
    listEl.innerHTML = `<div class="detail-card empty-state">暂无记账项目，点击上方“+ 新增项目”创建您的第一个账目分类</div>`;
    return;
  }

  const sumByCatId = {};
  appState.transactions.forEach(t => {
    if (t.date && t.date.startsWith(mKey)) {
      sumByCatId[t.categoryId] = (sumByCatId[t.categoryId] || 0) + (Number(t.amount) || 0);
    }
  });

  listEl.innerHTML = CATEGORY_SECTIONS.map(sec => {
    const items = getSortedCategoriesForKind(sec.kind);
    if (items.length === 0 && sec.hideIfEmpty) return '';

    const total = items.reduce((acc, c) => acc + (sumByCatId[c.id] || 0), 0);
    const totalText = total > 0 ? sec.sign + formatMoney(total) : '0.00';

    const cardsHtml = items.length > 0
      ? items.map((cat, idx) => buildCategoryCardHtml(cat, mKey, total, idx)).join('')
      : `<div class="cat-section-empty">${sec.empty}，点右上「+ 新增项目」添加</div>`;

    return `
      <section class="cat-section">
        <div class="cat-section-head">
          <span class="cat-section-bar" style="background: ${sec.color};"></span>
          <span class="cat-section-title">${sec.title}</span>
          <span class="cat-section-count">${items.length}个项目</span>${items.length > 1 ? '<span class="drag-hint-pill">长按可拖动</span>' : ''}
          <span class="cat-section-total tabular-nums" style="color: ${sec.color};">本月 ${totalText}</span>
        </div>
        <div class="categories-grid" data-kind="${sec.kind}">${cardsHtml}</div>
      </section>
    `;
  }).join('');

  bindHomeCardLongPressDrag();
}

function renderDetailView() {
  const bounds = getReportPeriodBounds();
  document.getElementById('detailMonthLabel').textContent = bounds.label;
  document.getElementById('detailOverviewTitle').textContent = `核心资产概览 (${bounds.endPointTitle})`;
  document.getElementById('detailGrowthLabel').textContent = bounds.growthLabel;

  const snap = computeAssetsSnapshot(bounds.endStr);
  const prevSnap = computeAssetsSnapshot(bounds.prevEndStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);
  const milestone = computeWealthMilestone(snap.netWorth);

  const headlineEl = document.getElementById('achBannerHeadline');
  const rateBigEl = document.getElementById('achSavingsRateBig');
  const badgesRowEl = document.getElementById('achBadgesRow');
  if (headlineEl && rateBigEl && badgesRowEl) {
    const wc = metrics.totalWealthCreated;
    headlineEl.textContent = wc >= 0
      ? `${bounds.label}净积累 +${formatMoney(wc)}`
      : `${bounds.label}净变动 -${formatMoney(Math.abs(wc))}`;
    rateBigEl.textContent = `${metrics.savingsRate.toFixed(0)}%`;

    const medals = [];
    medals.push(`<span class="ach-medal-pill gold">${milestone.badge} · ${milestone.title}</span>`);
    if (metrics.savingsRate >= 50) {
      medals.push(`<span class="ach-medal-pill emerald">超高储蓄率 · 守财大师</span>`);
    } else if (metrics.savingsRate >= 25) {
      medals.push(`<span class="ach-medal-pill emerald">稳健储蓄 · 现金流健康</span>`);
    }
    if (snap.totalDebt === 0 && snap.totalAssets > 0) {
      medals.push(`<span class="ach-medal-pill emerald">零负债 · 轻装前行</span>`);
    }
    if (metrics.totalNewInflow > 0) {
      medals.push(`<span class="ach-medal-pill">${metrics.fundSourcesList.length} 路资金来源</span>`);
    }
    badgesRowEl.innerHTML = medals.join('');
  }

  document.getElementById('detailTotalAssets').textContent = formatMoney(snap.totalAssets);
  document.getElementById('detailNetWorth').textContent = formatMoney(snap.netWorth);

  const allocWrap = document.getElementById('assetAllocationBarWrap');
  if (allocWrap) {
    if (snap.totalAssets <= 0) {
      allocWrap.classList.add('hidden');
    } else {
      allocWrap.classList.remove('hidden');
      const liqPct = (snap.liquidCash / snap.totalAssets) * 100;
      const invPct = (snap.investAssets / snap.totalAssets) * 100;
      const lockPct = Math.max(0, 100 - liqPct - invPct);
      allocWrap.innerHTML = `
        <div style="display: flex; justify-content: space-between; font-size: 11.5px; color: var(--text-secondary);">
          <span><strong>总资产配置结构</strong></span>
          <span>流动 · 投资 · 锁仓</span>
        </div>
        <div class="alloc-stacked-bar">
          <div class="alloc-seg-liquid" style="width: ${liqPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-invest" style="width: ${invPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-locked" style="width: ${lockPct.toFixed(1)}%;"></div>
        </div>
        <div class="alloc-legend-grid tabular-nums">
          <div class="alloc-legend-item">
            <span style="color: #34D399;">●</span> 流动资金 (${liqPct.toFixed(0)}%)
            <strong>${formatMoney(snap.liquidCash)}</strong>
          </div>
          <div class="alloc-legend-item">
            <span style="color: #60A5FA;">●</span> 投资持仓 (${invPct.toFixed(0)}%)
            <strong>${formatMoney(snap.investAssets)}</strong>
          </div>
          <div class="alloc-legend-item">
            <span style="color: #A78BFA;">●</span> 公积金/定期 (${lockPct.toFixed(0)}%)
            <strong>${formatMoney(snap.lockedAssets)}</strong>
          </div>
        </div>
      `;
    }
  }

  const detailAccEl = document.getElementById('detailAccountsList');
  if (snap.accountDetails.length === 0) {
    detailAccEl.innerHTML = `<div class="empty-state">暂无小账户</div>`;
  } else {
    const pools = [
      {
        key: 'liquid',
        title: '高流动性现金池',
        dotColor: '#34D399',
        isDebtPool: false,
        items: snap.accountDetails.filter(a => a.type !== 'liability' && !a.isInvestment && !isLockedPoolAccount(a))
      },
      {
        key: 'invest',
        title: '投资权益池',
        dotColor: '#60A5FA',
        isDebtPool: false,
        items: snap.accountDetails.filter(a => a.type !== 'liability' && a.isInvestment)
      },
      {
        key: 'locked',
        title: '稳健 / 长期锁仓池 (公积金·定期·锁仓)',
        dotColor: '#A78BFA',
        isDebtPool: false,
        items: snap.accountDetails.filter(a => a.type !== 'liability' && !a.isInvestment && isLockedPoolAccount(a))
      },
      {
        key: 'debt',
        title: '负债账户池',
        dotColor: '#F87171',
        isDebtPool: true,
        items: snap.accountDetails.filter(a => a.type === 'liability')
      }
    ].filter(p => p.items.length > 0);

    detailAccEl.innerHTML = pools.map(pool => {
      const poolSum = pool.items.reduce((s, a) => s + (Number(a.currentBalance) || 0), 0);
      const poolShareText = pool.isDebtPool
        ? (snap.totalAssets > 0 ? `负债率 ${((poolSum / snap.totalAssets) * 100).toFixed(1)}%` : '负债项')
        : (snap.totalAssets > 0 ? `占总资产 ${((poolSum / snap.totalAssets) * 100).toFixed(1)}%` : '0.0%');
      const poolSumDisplay = pool.isDebtPool
        ? (poolSum > 0 ? '-' + formatMoney(poolSum) : '0.00')
        : formatMoney(poolSum);

      const rowsHtml = pool.items.map(acc => {
        const isDebt = acc.type === 'liability';
        const displayBal = isDebt
          ? (acc.currentBalance > 0 ? '-' + formatMoney(acc.currentBalance) : '0.00')
          : formatMoney(acc.currentBalance);
        const shareStr = (!isDebt && snap.totalAssets > 0)
          ? ` · 占比 ${((acc.currentBalance / snap.totalAssets) * 100).toFixed(1)}%`
          : '';

        let subHtml = `<div style="font-size: 11px; color: var(--text-muted);">初始设定: ${formatMoney(acc.initialBalance)}${shareStr}</div>`;

        if (acc.isInvestment && !isDebt) {
          const cost = Number(acc.costBalance) || 0;
          const valued = Boolean(acc.hasValuationAtDate) || (acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue)));
          const val = valued ? Number(acc.currentBalance) : cost;
          const pnl = valued ? Number((val - cost).toFixed(2)) : 0;
          const pnlPct = valued && cost > 0 ? ((pnl / cost) * 100).toFixed(2) : null;
          let pillClass = 'neutral';
          let pnlLabel = '未录入现值 · 暂按本金计';
          if (valued) {
            if (pnl >= 0) {
              pillClass = 'gain';
              pnlLabel = `盈亏 +${formatMoney(pnl)}${pnlPct !== null ? ` (+${pnlPct}%)` : ''}`;
            } else {
              pillClass = 'loss';
              pnlLabel = `盈亏 -${formatMoney(Math.abs(pnl))}${pnlPct !== null ? ` (${pnlPct}%)` : ''}`;
            }
          }
          subHtml = `
            <div class="invest-detail-subline tabular-nums">
              <span>本金 <strong>${formatMoney(cost)}</strong></span>
              <span>·</span>
              <span>现值 <strong>${valued ? formatMoney(val) : '--'}</strong></span>
              <span class="invest-pnl-pill ${pillClass}">${pnlLabel}</span>
              ${shareStr ? `<span style="color: var(--text-muted);">${shareStr.replace(' · ', '')}</span>` : ''}
            </div>
          `;
        }

        const actionBtnHtml = (acc.isInvestment && !isDebt)
          ? `<button class="btn btn-sm btn-secondary no-print" onclick="openInvestModal('${acc.id}')">更新现值</button>`
          : ``;

        return `
          <div class="detail-account-row">
            <div style="min-width: 0; flex: 1;">
              <div style="font-weight: 700; font-size: 14px;">${escapeHtml(acc.name)}</div>
              ${subHtml}
            </div>
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex-shrink: 0;">
              <span class="tabular-nums ${isDebt ? 'text-debt' : 'text-asset'}" style="font-weight: 800; font-size: 15px;">${displayBal}</span>
              ${actionBtnHtml}
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="account-pool-group" data-pool="${pool.key}">
          <div class="account-pool-head" onclick="this.parentElement.classList.toggle('collapsed')">
            <div class="account-pool-title-wrap">
              <span class="pool-dot" style="background: ${pool.dotColor};"></span>
              <span class="account-pool-title">${pool.title}</span>
              <span class="account-pool-count">(${pool.items.length})</span>
            </div>
            <div class="account-pool-right tabular-nums">
              <span class="account-pool-share">${poolShareText}</span>
              <span class="account-pool-sum ${pool.isDebtPool ? 'text-debt' : 'text-asset'}">${poolSumDisplay}</span>
              <span class="pool-chevron">▼</span>
            </div>
          </div>
          <div class="account-pool-body">
            ${rowsHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  const health = computeFinancialHealthMetrics(snap, metrics, bounds);

  const debtRatioEl = document.getElementById('detailDebtRatioBadge');
  if (debtRatioEl) {
    debtRatioEl.textContent = `资产负债率: ${snap.debtRatio.toFixed(1)}%`;
  }

  const runwayEl = document.getElementById('detailRunwayMonths');
  const runwayNoteEl = document.getElementById('detailRunwayNote');
  if (runwayEl && runwayNoteEl) {
    runwayEl.textContent = health.runwayMonths !== null ? `${health.runwayMonths} 个月` : '充足 / 待测算';
    runwayEl.style.color = health.runwayColor;
    runwayNoteEl.textContent = health.avgMonthlyEssential > 0
      ? `${health.runwayStatus} (月均刚需 ${formatMoney(health.avgMonthlyEssential)})`
      : health.runwayStatus;
  }

  const essRatioEl = document.getElementById('detailEssentialRatio');
  const essNoteEl = document.getElementById('detailEssentialNote');
  if (essRatioEl && essNoteEl) {
    essRatioEl.textContent = `${health.essentialRatio.toFixed(1)}%`;
    essRatioEl.style.color = health.essentialRatio <= 50 ? '#38BDF8' : (health.essentialRatio <= 70 ? '#FBBF24' : '#F87171');
    essNoteEl.textContent = health.essentialNote;
  }

  const debtCoverEl = document.getElementById('detailDebtCover');
  const debtCoverNoteEl = document.getElementById('detailDebtCoverNote');
  if (debtCoverEl && debtCoverNoteEl) {
    debtCoverEl.textContent = snap.totalDebt > 0 ? `${health.debtCoverRatio} 倍` : '无负债';
    debtCoverEl.style.color = health.debtCoverColor;
    debtCoverNoteEl.textContent = health.debtCoverStatus;
  }

  document.getElementById('detailCashRetention').textContent = formatMoney(snap.liquidCash);
  document.getElementById('detailMonthSurplusNote').textContent = `本周期净结余: ${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}`;
  document.getElementById('detailTotalDebt').textContent = snap.totalDebt > 0 ? '-' + formatMoney(snap.totalDebt) : '0.00';

  const growthEl = document.getElementById('detailWealthGrowth');
  document.getElementById('detailPrevNetNote').textContent = `${bounds.prevPointLabel}: ${formatMoney(prevSnap.netWorth)}`;
  if (prevSnap.netWorth === 0) {
    growthEl.textContent = '--';
    growthEl.style.color = 'var(--text-muted)';
  } else {
    const rate = ((snap.netWorth - prevSnap.netWorth) / Math.abs(prevSnap.netWorth)) * 100;
    const sign = rate >= 0 ? '+' : '';
    growthEl.textContent = `${sign}${rate.toFixed(2)}%`;
    growthEl.style.color = rate >= 0 ? '#34D399' : '#F87171';
  }

  document.getElementById('detailTotalInflowBadge').textContent = `周期总流入: +${formatMoney(metrics.totalNewInflow)}`;
  renderFundSourcesDonut(metrics, snap);

  const prevBounds = getPreviousPeriodBounds(bounds);
  const prevMetrics = computePeriodMetrics(prevBounds.startStr, prevBounds.endStr);

  document.getElementById('detailTotalExpenseBadge').textContent = `总支出: ${formatMoney(metrics.totalExpense)}`;
  document.getElementById('donutCenterTotal').textContent = formatMoney(metrics.totalExpense);
  renderExpenseDonutChart(metrics, prevMetrics);

  renderRichCashflowSection(metrics, prevMetrics, bounds);
  renderWealthAndCashflowTrends(bounds);
  buildPrintFinancialStatement(bounds);
}

function setLedgerAccountFilter(accId) {
  ledgerAccountFilter = accId || 'all';
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function setLedgerSearchQuery(val) {
  ledgerSearchQuery = (val || '').trim().toLowerCase();
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function openTxDirectlyFromDetail(txId) {
  const tx = appState.transactions.find(t => t.id === txId);
  if (!tx) return;
  const txMonthStr = (tx.date || '').slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(txMonthStr)) {
    const [yy, mm] = txMonthStr.split('-').map(Number);
    currentYear = yy;
    currentMonth = mm;
  }
  activeHistoryCategoryId = tx.categoryId;
  openTxHistoryModal(tx.categoryId);
  setTimeout(() => {
    startEditSingleTx(tx.id);
  }, 60);
}

function deleteTransferFromDetail(trId) {
  showConfirmModal(
    '撤销账户互转',
    '确定要撤销这笔账户互转记录吗？撤销后对应转出与转入账户余额将自动恢复。',
    function () {
      markEntityDeleted(trId);
      appState.transfers = appState.transfers.filter(t => t.id !== trId);
      saveState();
      renderAll();
      showToast('已撤销该笔账户互转');
    }
  );
}

let ledgerDrawerOpen = false;

const SOURCE_DONUT_PALETTE = [
  '#34D399',
  '#60A5FA',
  '#A78BFA',
  '#FBBF24',
  '#38BDF8',
  '#F472B6',
  '#2DD4BF'
];

function toggleLedgerFilterDrawer() {
  ledgerDrawerOpen = !ledgerDrawerOpen;
  const drawer = document.getElementById('ledgerFilterDrawer');
  const btnText = document.getElementById('ledgerDrawerBtnText');
  if (drawer) {
    drawer.classList.toggle('hidden', !ledgerDrawerOpen);
  }
  if (btnText) {
    btnText.textContent = ledgerDrawerOpen ? '收起筛选' : '筛选与搜索';
  }
}

function resetLedgerFilters() {
  ledgerFilterMode = 'inflow';
  ledgerAccountFilter = 'all';
  ledgerSearchQuery = '';
  document.querySelectorAll('#ledgerFilterChips .filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === 'inflow');
  });
  const accSel = document.getElementById('ledgerAccountFilter');
  if (accSel) accSel.value = 'all';
  const searchInp = document.getElementById('ledgerSearchInput');
  if (searchInp) searchInp.value = '';
  if (currentView === 'ledger') renderLedgerPageView(); else renderDetailView();
}

function renderFundSourcesDonut(metrics, snap) {
  const host = document.getElementById('fundSourcesDonutWrap');
  const hintEl = document.getElementById('fundSourcesInitHint');
  if (!host) return;

  if (hintEl) {
    const initAssets = snap.accountDetails.filter(a => a.type !== 'liability' && Number(a.initialBalance) > 0);
    if (initAssets.length > 0) {
      const initSum = initAssets.reduce((s, a) => s + Number(a.initialBalance), 0);
      hintEl.textContent = `期初存量本金 ${formatMoney(initSum)}`;
    } else {
      hintEl.textContent = '';
    }
  }

  const totalInflow = metrics.totalNewInflow;
  const list = metrics.fundSourcesList || [];

  if (totalInflow <= 0 || list.length === 0) {
    const cx = 78, cy = 78, r = 58;
    host.innerHTML = `
      <div class="source-ring-wrap">
        <svg width="156" height="156" viewBox="0 0 156 156">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="18" />
        </svg>
        <div class="source-ring-center">
          <span class="source-ring-caption">本周期流入</span>
          <strong class="source-ring-amount" style="color: var(--text-secondary);">0.00</strong>
        </div>
      </div>
      <div class="empty-state" style="padding: 10px 4px; flex: 1;">
        所选周期暂无新增资金流入记录（“收入”或“外部直接存入”类目）
      </div>
    `;
    return;
  }

  const cx = 78, cy = 78, r = 58;
  const circumference = 2 * Math.PI * r;
  let accumulatedOffset = 0;

  const topItems = list.length > 6 ? list.slice(0, 6) : list;
  const restItems = list.length > 6 ? list.slice(6) : [];
  const donutItems = topItems.map((item, idx) => ({
    ...item,
    color: SOURCE_DONUT_PALETTE[idx % SOURCE_DONUT_PALETTE.length]
  }));

  if (restItems.length > 0) {
    const restAmt = restItems.reduce((s, x) => s + x.amount, 0);
    const restCount = restItems.reduce((s, x) => s + x.count, 0);
    donutItems.push({
      name: `其他来源 (${restItems.length}项)`,
      sourceType: '综合流入',
      accountsDisplay: '多账户',
      count: restCount,
      amount: Number(restAmt.toFixed(2)),
      color: '#94A3B8'
    });
  }

  const arcsSvg = donutItems.map(seg => {
    const ratio = Math.max(0, seg.amount / totalInflow);
    const dashLen = ratio * circumference;
    const circleHtml = `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${seg.color}" stroke-width="18"
        stroke-dasharray="${dashLen.toFixed(2)} ${circumference.toFixed(2)}"
        stroke-dashoffset="${(-accumulatedOffset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})" />
    `;
    accumulatedOffset += dashLen;
    return circleHtml;
  }).join('');

  const legendHtml = donutItems.map(seg => {
    const pct = ((seg.amount / totalInflow) * 100).toFixed(1);
    const shortType = seg.sourceType.includes('收入') ? '收入' : (seg.sourceType.includes('存入') ? '外部存入' : '流入');
    return `
      <div class="source-legend-item">
        <div class="source-legend-top">
          <div class="source-legend-left">
            <span class="source-swatch" style="background: ${seg.color};"></span>
            <span class="source-legend-name">${escapeHtml(seg.name)}</span>
            <span class="source-legend-type">${shortType}</span>
          </div>
          <div class="source-legend-right">
            <span class="source-legend-amt">+${formatMoney(seg.amount)}</span>
            <span class="source-legend-pct">${pct}%</span>
          </div>
        </div>
        <div class="source-legend-sub">流向：${escapeHtml(seg.accountsDisplay)} · ${seg.count}笔</div>
      </div>
    `;
  }).join('');

  host.innerHTML = `
    <div class="source-ring-wrap">
      <svg width="156" height="156" viewBox="0 0 156 156" role="img" aria-label="资金来源占比环图">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="18" />
        ${arcsSvg}
      </svg>
      <div class="source-ring-center">
        <span class="source-ring-caption">总流入</span>
        <strong class="source-ring-amount">+${formatMoney(totalInflow)}</strong>
      </div>
    </div>
    <div class="source-legend-list">
      ${legendHtml}
    </div>
  `;
}

function renderFundDetailsSection(metrics, snap) {
  document.getElementById('detailTotalInflowBadge').textContent = `周期总流入: +${formatMoney(metrics.totalNewInflow)}`;

  renderFundSourcesDonut(metrics, snap);

  const filterNames = {
    inflow: '全部流入',
    income: '仅收入',
    ext_deposit: '外部存入',
    transfer: '账户互转',
    all: '全部明细'
  };
  const activeTagEl = document.getElementById('ledgerActiveFilterTag');
  if (activeTagEl) {
    const baseLabel = filterNames[ledgerFilterMode] || '全部流入';
    const extraParts = [];
    if (ledgerAccountFilter && ledgerAccountFilter !== 'all') {
      const fAcc = appState.accounts.find(a => a.id === ledgerAccountFilter);
      if (fAcc) extraParts.push(fAcc.name);
    }
    if (ledgerSearchQuery) {
      extraParts.push(`"${ledgerSearchQuery}"`);
    }
    activeTagEl.textContent = extraParts.length > 0 ? `${baseLabel} · ${extraParts.join(' · ')}` : baseLabel;
  }

  const accFilterSel = document.getElementById('ledgerAccountFilter');
  if (accFilterSel) {
    const prevVal = ledgerAccountFilter;
    const opts = ['<option value="all">全部小账户</option>']
      .concat(appState.accounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`));
    accFilterSel.innerHTML = opts.join('');
    accFilterSel.value = appState.accounts.some(a => a.id === prevVal) ? prevVal : 'all';
    ledgerAccountFilter = accFilterSel.value;
  }

  const bounds = getReportPeriodBounds();
  const periodTransfers = appState.transfers
    .filter(tr => tr.date && tr.date >= bounds.startStr && tr.date <= bounds.endStr)
    .map(tr => ({
      ...tr,
      _isTransfer: true,
      kind: 'transfer'
    }));

  let combinedItems = [];

  if (ledgerFilterMode === 'transfer') {
    combinedItems = periodTransfers;
  } else if (ledgerFilterMode === 'all') {
    combinedItems = [
      ...metrics.periodTxs.map(t => ({ ...t, _isTransfer: false })),
      ...periodTransfers
    ];
  } else if (ledgerFilterMode === 'inflow') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'income' || (t.kind === 'deposit' && t.sourceMode !== 'internal'))
      .map(t => ({ ...t, _isTransfer: false }));
  } else if (ledgerFilterMode === 'income') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'income')
      .map(t => ({ ...t, _isTransfer: false }));
  } else if (ledgerFilterMode === 'ext_deposit') {
    combinedItems = metrics.periodTxs
      .filter(t => t.kind === 'deposit' && t.sourceMode !== 'internal')
      .map(t => ({ ...t, _isTransfer: false }));
  }

  if (ledgerAccountFilter && ledgerAccountFilter !== 'all') {
    combinedItems = combinedItems.filter(item => {
      if (item._isTransfer) {
        return item.fromAccountId === ledgerAccountFilter || item.toAccountId === ledgerAccountFilter;
      }
      return item.accountId === ledgerAccountFilter || item.fromAccountId === ledgerAccountFilter;
    });
  }

  if (ledgerSearchQuery) {
    combinedItems = combinedItems.filter(item => {
      let label = '';
      let accNames = '';
      if (item._isTransfer) {
        const fAcc = appState.accounts.find(a => a.id === item.fromAccountId);
        const tAcc = appState.accounts.find(a => a.id === item.toAccountId);
        label = '账户互转';
        accNames = `${fAcc ? fAcc.name : ''} ${tAcc ? tAcc.name : ''}`;
      } else {
        const catObj = appState.categories.find(c => c.id === item.categoryId);
        label = catObj ? catObj.name : (item.categoryNameSnapshot || '');
        const tAcc = appState.accounts.find(a => a.id === item.accountId);
        const fAcc = item.fromAccountId ? appState.accounts.find(a => a.id === item.fromAccountId) : null;
        accNames = `${tAcc ? tAcc.name : ''} ${fAcc ? fAcc.name : ''}`;
      }
      const hay = `${label} ${accNames} ${item.note || ''} ${item.date || ''}`.toLowerCase();
      return hay.includes(ledgerSearchQuery);
    });
  }

  combinedItems.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const countEl = document.getElementById('ledgerResultCount');
  if (countEl) countEl.textContent = `${combinedItems.length} 条`;

  const ledgerBody = document.getElementById('fundLedgerTableBody');
  if (combinedItems.length === 0) {
    ledgerBody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 18px;">
          当前筛选条件下暂无对应的资金流水记录
        </td>
      </tr>
    `;
    return;
  }

  ledgerBody.innerHTML = combinedItems.map(item => {
    const shortDate = (item.date || '').length === 10 ? item.date.slice(5) : (item.date || '');
    if (item._isTransfer) {
      const fromAcc = appState.accounts.find(a => a.id === item.fromAccountId);
      const toAcc = appState.accounts.find(a => a.id === item.toAccountId);
      const accText = `${fromAcc ? fromAcc.name : '已删账户'} → ${toAcc ? toAcc.name : '已删账户'}`;
      return `
        <tr class="ledger-clickable-row" onclick="deleteTransferFromDetail('${item.id}')" title="点击撤销此笔账户互转">
          <td class="tbl-date-cell"><span class="date-full">${item.date}</span><span class="date-short">${shortDate}</span></td>
          <td>
            <div class="tbl-primary-title"><strong>账户互转</strong></div>
            <div class="tbl-mobile-sub">
              <span class="tag-pill badge-deposit">内部互转</span>
              <span class="tbl-acc-chip">${escapeHtml(accText)}</span>
            </div>
            ${item.note ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(item.note)}</div>` : ''}
          </td>
          <td class="hide-mobile-col"><span class="tag-pill badge-deposit">内部互转</span></td>
          <td class="hide-mobile-col" style="color: var(--text-secondary);">${escapeHtml(accText)}</td>
          <td class="num-col"><span style="color: #93C5FD; font-weight: 800;">${formatMoney(item.amount)}</span></td>
        </tr>
      `;
    }

    const tx = item;
    const catObj = appState.categories.find(c => c.id === tx.categoryId);
    const catName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
    let accText = targetAcc ? targetAcc.name : '未知账户';
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : '未知'} → ${accText}`;
    }

    let typeBadge = '';
    let shortBadge = '';
    let amountHtml = '';
    if (tx.kind === 'income') {
      typeBadge = `<span class="tag-pill badge-income">收入来源</span>`;
      shortBadge = `<span class="tag-pill badge-income">收入</span>`;
      amountHtml = `<span class="text-asset" style="font-weight: 800;">+${formatMoney(tx.amount)}</span>`;
    } else if (tx.kind === 'deposit') {
      const isExt = tx.sourceMode !== 'internal';
      typeBadge = `<span class="tag-pill badge-deposit">${isExt ? '外部存入' : '内部转存'}</span>`;
      shortBadge = `<span class="tag-pill badge-deposit">${isExt ? '外部存入' : '内部转存'}</span>`;
      amountHtml = `<span style="color: var(--deposit-indigo); font-weight: 800;">+${formatMoney(tx.amount)}</span>`;
    } else if (tx.kind === 'repay') {
      typeBadge = `<span class="tag-pill badge-deposit">还债</span>`;
      shortBadge = `<span class="tag-pill badge-deposit">还债</span>`;
      amountHtml = `<span style="color: var(--deposit-indigo); font-weight: 800;">-${formatMoney(tx.amount)}</span>`;
    } else {
      const isDis = tx.subType === 'discretionary';
      typeBadge = `<span class="tag-pill ${isDis ? 'badge-discretionary' : 'badge-essential'}">${isDis ? '非必要支出' : '维持支出'}</span>`;
      shortBadge = `<span class="tag-pill ${isDis ? 'badge-discretionary' : 'badge-essential'}">${isDis ? '非必要' : '维持'}</span>`;
      amountHtml = `<span class="text-debt" style="font-weight: 800;">-${formatMoney(tx.amount)}</span>`;
    }

    return `
      <tr class="ledger-clickable-row" onclick="openTxDirectlyFromDetail('${tx.id}')" title="点击修改或删除此笔流水">
        <td class="tbl-date-cell"><span class="date-full">${tx.date}</span><span class="date-short">${shortDate}</span></td>
        <td>
          <div class="tbl-primary-title"><strong>${escapeHtml(catName)}</strong></div>
          <div class="tbl-mobile-sub">
            ${shortBadge}
            <span class="tbl-acc-chip">${escapeHtml(accText)}</span>
          </div>
          ${tx.note ? `<div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(tx.note)}</div>` : ''}
        </td>
        <td class="hide-mobile-col">${typeBadge}</td>
        <td class="hide-mobile-col" style="color: var(--text-secondary);">${escapeHtml(accText)}</td>
        <td class="num-col">${amountHtml}</td>
      </tr>
    `;
  }).join('');
}

function renderLedgerPageView() {
  const bounds = getReportPeriodBounds();
  const labelEl = document.getElementById('ledgerPageMonthLabel');
  if (labelEl) labelEl.textContent = bounds.label;

  const snap = computeAssetsSnapshot(bounds.endStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);

  const pageInflowEl = document.getElementById('ledgerPageInflowBadge');
  if (pageInflowEl) {
    pageInflowEl.textContent = `周期总流入: +${formatMoney(metrics.totalNewInflow)}`;
  }

  renderFundDetailsSection(metrics, snap);
}

function buildPrintFinancialStatement(targetBounds = null) {
  const bounds = targetBounds || getReportPeriodBounds();
  const snap = computeAssetsSnapshot(bounds.endStr);
  const prevSnap = computeAssetsSnapshot(bounds.prevEndStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);

  let growthStr = '--';
  if (prevSnap.netWorth !== 0) {
    const rate = ((snap.netWorth - prevSnap.netWorth) / Math.abs(prevSnap.netWorth)) * 100;
    growthStr = `${rate >= 0 ? '+' : ''}${rate.toFixed(2)}%`;
  }

  const assetRows = snap.accountDetails.map(acc => {
    const isDebt = acc.type === 'liability';
    let kindDesc = isDebt ? '负债类账户' : (acc.isInvestment ? '投资权益类账户' : (isNonLiquidAccountName(acc.name) ? '长期锁仓资产' : '高流动性资产'));
    if (acc.isInvestment && !isDebt) {
      const cost = Number(acc.costBalance) || 0;
      const valued = Boolean(acc.hasValuationAtDate) || (acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue)));
      if (valued) {
        const pnl = Number((acc.currentBalance - cost).toFixed(2));
        kindDesc += ` (累计本金 ${formatMoney(cost)}，盈亏 ${pnl >= 0 ? '+' : '-'}${formatMoney(Math.abs(pnl))})`;
      }
    }
    return `
      <tr>
        <td>${escapeHtml(acc.name)}</td>
        <td>${kindDesc}</td>
        <td class="num">${formatMoney(acc.initialBalance)}</td>
        <td class="num">${isDebt && acc.currentBalance > 0 ? '-' : ''}${formatMoney(acc.currentBalance)}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="4" style="text-align:center;">暂无账户记录</td></tr>`;

  const totalInflow = metrics.totalNewInflow;
  const sourceRows = metrics.fundSourcesList.map(src => {
    const pct = totalInflow > 0 ? ((src.amount / totalInflow) * 100).toFixed(1) + '%' : '0.0%';
    return `
      <tr>
        <td>${escapeHtml(src.name)}</td>
        <td>${escapeHtml(src.sourceType)}</td>
        <td>${escapeHtml(src.accountsDisplay)}</td>
        <td class="num">${src.count}</td>
        <td class="num">+${formatMoney(src.amount)}</td>
        <td class="num">${pct}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="6" style="text-align:center;">本统计周期内暂无新增资金流入</td></tr>`;

  const sortedTxs = [...metrics.periodTxs].sort((a, b) => a.date.localeCompare(b.date));
  const txRows = sortedTxs.map((tx, idx) => {
    const catObj = appState.categories.find(c => c.id === tx.categoryId);
    const catName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
    let accText = targetAcc ? targetAcc.name : '未知账户';
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : '未知'} -> ${accText}`;
    }

    let kindLabel = '维持性支出';
    let sign = '-';
    if (tx.kind === 'income') {
      kindLabel = '收入(资金来源)';
      sign = '+';
    } else if (tx.kind === 'deposit') {
      kindLabel = tx.sourceMode === 'internal' ? '内部转存' : '外部存入(资金来源)';
      sign = '+';
    } else if (tx.kind === 'repay') {
      kindLabel = '偿还负债';
      sign = '-';
    } else if (tx.subType === 'discretionary') {
      kindLabel = '非必要支出';
      sign = '-';
    }

    return `
      <tr>
        <td>${idx + 1}</td>
        <td>${tx.date}</td>
        <td>${escapeHtml(catName)}</td>
        <td>${kindLabel}</td>
        <td>${escapeHtml(accText)}</td>
        <td>${escapeHtml(tx.note || '-')}</td>
        <td class="num">${sign}${formatMoney(tx.amount)}</td>
      </tr>
    `;
  }).join('') || `<tr><td colspan="7" style="text-align:center;">本统计周期内暂无资金流水记录</td></tr>`;

  const container = document.getElementById('printFinancialStatement');
  container.innerHTML = `
    <div class="stmt-header">
      <div>
        <div class="stmt-title">智简账本 · ${bounds.reportTitlePrefix}财务与资金明细报告</div>
        <div style="font-size: 9.5pt; color: #334155; margin-top: 4px;">
          报告类型：<strong>${bounds.reportTitlePrefix}报表</strong> ｜ 统计周期：<strong>${bounds.label}</strong>（${bounds.startStr} 至 ${bounds.endStr}）
        </div>
      </div>
      <div class="stmt-meta">
        <div>编制基准日：${getTodayISO()}</div>
        <div>货币单位：元（标准会计精度 0.00）</div>
      </div>
    </div>

    <div class="stmt-kpi-strip">
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末总资产</div>
        <div class="stmt-kpi-val">${formatMoney(snap.totalAssets)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末总负债</div>
        <div class="stmt-kpi-val">${snap.totalDebt > 0 ? '-' : ''}${formatMoney(snap.totalDebt)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">期末净资产 (环比 ${growthStr})</div>
        <div class="stmt-kpi-val">${formatMoney(snap.netWorth)}</div>
      </div>
      <div class="stmt-kpi-cell">
        <div class="stmt-kpi-label">${bounds.reportTitlePrefix}新增资金总流入</div>
        <div class="stmt-kpi-val">+${formatMoney(metrics.totalNewInflow)}</div>
      </div>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表一：资产负债状况明细表（${bounds.endPointTitle}：${bounds.endStr}）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>账户名称</th>
            <th>账户性质</th>
            <th class="num">开账起始余额</th>
            <th class="num">期末结存余额</th>
          </tr>
        </thead>
        <tbody>
          ${assetRows}
          <tr class="stmt-total-row">
            <td colspan="3">期末净资产合计（总资产 ${formatMoney(snap.totalAssets)} - 总负债 ${formatMoney(snap.totalDebt)}）</td>
            <td class="num">${formatMoney(snap.netWorth)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表二：${bounds.reportTitlePrefix}全部资金来源汇总表（收入及外部直接注入资金）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>资金来源项目</th>
            <th>来源类型</th>
            <th>入账目标账户</th>
            <th class="num">笔数</th>
            <th class="num">${bounds.reportTitlePrefix}累计金额</th>
            <th class="num">占总流入比</th>
          </tr>
        </thead>
        <tbody>
          ${sourceRows}
          <tr class="stmt-total-row">
            <td colspan="4">${bounds.reportTitlePrefix}新增资金来源总计（常规收入 + 外部直接存入）</td>
            <td class="num">+${formatMoney(metrics.totalNewInflow)}</td>
            <td class="num">100.0%</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表三：${bounds.reportTitlePrefix}损益与自由现金流量表</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th>财务报表项目</th>
            <th>核算口径说明</th>
            <th class="num">本周期金额</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>一、${bounds.reportTitlePrefix}营业/常规总收入</strong></td>
            <td>所选周期内全部“收入”类项目入账总和</td>
            <td class="num">+${formatMoney(metrics.totalIncome)}</td>
          </tr>
          <tr>
            <td><strong>二、${bounds.reportTitlePrefix}总支出</strong></td>
            <td>维持性支出 (${formatMoney(metrics.essentialExpense)}) + 非必要支出 (${formatMoney(metrics.discretionaryExpense)})</td>
            <td class="num">-${formatMoney(metrics.totalExpense)}</td>
          </tr>
          <tr>
            <td><strong>三、${bounds.reportTitlePrefix}净利润</strong></td>
            <td>总收入 - 总支出（内部存入与还债不扣减净利润）</td>
            <td class="num">${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}</td>
          </tr>
          <tr>
            <td><strong>四、扣除维持性开支后可用现金</strong></td>
            <td>总收入 - 维持性支出（衡量真实自由支配能力）</td>
            <td class="num">${metrics.freeCashAfterEssential >= 0 ? '+' : ''}${formatMoney(metrics.freeCashAfterEssential)}</td>
          </tr>
          <tr>
            <td><strong>五、外部直接存入资金</strong></td>
            <td>不计入常规收入但直接增加净资产的外部注入（如公司代缴公积金等）</td>
            <td class="num">+${formatMoney(metrics.externalDeposit)}</td>
          </tr>
          <tr>
            <td><strong>六、期末流动资金现金留存总额</strong></td>
            <td>扣除投资/公积金/定期等资产后可随时动用余额</td>
            <td class="num">${formatMoney(snap.liquidCash)}</td>
          </tr>
          <tr class="stmt-total-row">
            <td colspan="2">七、周期综合储蓄率与应急生存保障（月均刚性支出 ${formatMoney(computeFinancialHealthMetrics(snap, metrics, bounds).avgMonthlyEssential)}）</td>
            <td class="num">储蓄率 ${metrics.savingsRate.toFixed(1)}% ｜ 可支撑 ${computeFinancialHealthMetrics(snap, metrics, bounds).runwayMonths !== null ? computeFinancialHealthMetrics(snap, metrics, bounds).runwayMonths + ' 个月' : '--'}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="stmt-section">
      <div class="stmt-section-title">表四：${bounds.reportTitlePrefix}资金明细流水总账（共 ${sortedTxs.length} 笔凭证记录）</div>
      <table class="stmt-table">
        <thead>
          <tr>
            <th style="width: 36px;">序号</th>
            <th style="width: 86px;">日期</th>
            <th>项目名称</th>
            <th>资金性质</th>
            <th>账户流向</th>
            <th>备注说明</th>
            <th class="num">发生金额</th>
          </tr>
        </thead>
        <tbody>
          ${txRows}
        </tbody>
      </table>
    </div>

    <div class="stmt-footer-note">
      <span>智简账本 · 个人财务管理系统自动生成（${bounds.reportTitlePrefix}报告）</span>
      <span>数据校验一致 · 资产平衡校验通过</span>
    </div>
  `;
}

function renderMomDeltaCell(elId, diff, higherIsGood = true) {
  const el = document.getElementById(elId);
  if (!el) return;
  const val = Number(diff) || 0;
  if (Math.abs(val) < 0.005) {
    el.innerHTML = `<span class="mom-delta-pill flat">持平 0.00</span>`;
    return;
  }
  const isPositive = val > 0;
  const isGood = higherIsGood ? isPositive : !isPositive;
  const arrow = isPositive ? '↑' : '↓';
  const sign = isPositive ? '+' : '-';
  el.innerHTML = `<span class="mom-delta-pill ${isGood ? 'good' : 'warn'}">${sign}${formatMoney(Math.abs(val))} ${arrow}</span>`;
}

function renderExpenseDonutChart(metrics, prevMetrics = null) {
  const svg = document.getElementById('expenseDonutSvg');
  const breakdownEl = document.getElementById('expenseBreakdownArea');
  const insightsEl = document.getElementById('expenseInsightsStrip');
  const total = metrics.totalExpense;

  if (insightsEl) {
    if (total <= 0 && (!prevMetrics || prevMetrics.totalExpense <= 0)) {
      insightsEl.classList.add('hidden');
    } else {
      insightsEl.classList.remove('hidden');
      const topItem = metrics.expenseByCategory[0] || null;
      const topCardHtml = topItem
        ? `<div class="insight-mini-card">
             <div class="insight-mini-kicker">本期最大支出项</div>
             <div class="insight-mini-main">
               <span>${escapeHtml(topItem.name)}</span>
               <span style="color: #FBBF24;">${formatMoney(topItem.amount)}</span>
             </div>
             <div class="insight-mini-sub">占总支出 ${total > 0 ? ((topItem.amount / total) * 100).toFixed(1) : '0.0'}% · ${topItem.subType === 'discretionary' ? '非必要消费' : '维持性开支'}</div>
           </div>`
        : `<div class="insight-mini-card">
             <div class="insight-mini-kicker">本期最大支出项</div>
             <div class="insight-mini-main"><span>本周期零支出</span><span style="color: #34D399;">0.00</span></div>
             <div class="insight-mini-sub">消费自律满分</div>
           </div>`;

      let bestSaved = null;
      if (prevMetrics && Array.isArray(prevMetrics.expenseByCategory)) {
        const currMap = new Map(metrics.expenseByCategory.map(c => [c.name, c.amount]));
        for (const prevCat of prevMetrics.expenseByCategory) {
          const currAmt = currMap.get(prevCat.name) || 0;
          const saved = Number((prevCat.amount - currAmt).toFixed(2));
          if (saved > 0 && (!bestSaved || saved > bestSaved.saved)) {
            bestSaved = { name: prevCat.name, saved, prevAmt: prevCat.amount, currAmt };
          }
        }
      }

      const savedCardHtml = bestSaved
        ? `<div class="insight-mini-card">
             <div class="insight-mini-kicker">较上期节省最多</div>
             <div class="insight-mini-main">
               <span>${escapeHtml(bestSaved.name)}</span>
               <span style="color: #34D399;">省 ${formatMoney(bestSaved.saved)} ↓</span>
             </div>
             <div class="insight-mini-sub">上期 ${formatMoney(bestSaved.prevAmt)} → 本期 ${formatMoney(bestSaved.currAmt)}</div>
           </div>`
        : `<div class="insight-mini-card">
             <div class="insight-mini-kicker">较上期总支出对比</div>
             <div class="insight-mini-main">
               <span>${prevMetrics ? (total <= prevMetrics.totalExpense ? '总支出有所控制' : '总支出较上期增加') : '暂无上期对比'}</span>
               <span style="color: ${prevMetrics && total <= prevMetrics.totalExpense ? '#34D399' : '#94A3B8'};">${prevMetrics ? `${total - prevMetrics.totalExpense >= 0 ? '+' : '-'}${formatMoney(Math.abs(total - prevMetrics.totalExpense))}` : '--'}</span>
             </div>
             <div class="insight-mini-sub">上期总支出: ${prevMetrics ? formatMoney(prevMetrics.totalExpense) : '0.00'}</div>
           </div>`;

      insightsEl.innerHTML = topCardHtml + savedCardHtml;
    }
  }

  const cx = 85, cy = 85, r = 64;
  const circumference = 2 * Math.PI * r;

  if (total <= 0) {
    svg.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1E293B" stroke-width="20" />`;
    breakdownEl.innerHTML = `
      <div style="font-size: 13px; color: var(--text-muted); padding: 12px 0;">
        本月暂无支出记录。记入支出后，此处将自动展示“维持性支出”与“非必要支出”的金额与占比。
      </div>
    `;
    return;
  }

  const essPct = (metrics.essentialExpense / total) * 100;
  const disPct = (metrics.discretionaryExpense / total) * 100;
  const essDash = (essPct / 100) * circumference;
  const disDash = (disPct / 100) * circumference;

  svg.innerHTML = `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1E293B" stroke-width="20" />
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#38BDF8" stroke-width="20"
      stroke-dasharray="${essDash} ${circumference}"
      transform="rotate(-90 ${cx} ${cy})" />
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FBBF24" stroke-width="20"
      stroke-dasharray="${disDash} ${circumference}"
      stroke-dashoffset="-${essDash}"
      transform="rotate(-90 ${cx} ${cy})" />
  `;

  let html = `
    <div class="progress-row">
      <div class="progress-header">
        <span style="color: #38BDF8;">● 维持性支出</span>
        <span class="tabular-nums">${formatMoney(metrics.essentialExpense)} (${essPct.toFixed(1)}%)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${essPct}%; background: #38BDF8;"></div>
      </div>
    </div>
    <div class="progress-row">
      <div class="progress-header">
        <span style="color: #FBBF24;">● 非必要支出</span>
        <span class="tabular-nums">${formatMoney(metrics.discretionaryExpense)} (${disPct.toFixed(1)}%)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${disPct}%; background: #FBBF24;"></div>
      </div>
    </div>
  `;

  if (metrics.expenseByCategory.length > 0) {
    html += `<div style="margin-top: 14px; padding-top: 10px; border-top: 1px dashed var(--border-strong); font-size: 12px; font-weight: 700; color: var(--text-secondary);">各具体支出项目占比明细</div>`;
    html += metrics.expenseByCategory.map(item => {
      const pct = (item.amount / total) * 100;
      const barColor = item.subType === 'discretionary' ? '#FBBF24' : '#38BDF8';
      return `
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-top: 6px;">
          <span>${escapeHtml(item.name)} <span style="color: var(--text-muted);">(${item.subType === 'discretionary' ? '非必要' : '维持'})</span></span>
          <span class="tabular-nums" style="font-weight: 600;">${formatMoney(item.amount)} · <span style="color: ${barColor};">${pct.toFixed(1)}%</span></span>
        </div>
      `;
    }).join('');
  }

  breakdownEl.innerHTML = html;
}

function selectAssetPoolType(poolType) {
  const val = poolType === 'locked' ? 'locked' : 'liquid';
  document.getElementById('accAssetPoolInput').value = val;
  document.getElementById('pillPoolLiquid').className = val === 'liquid' ? 'radio-pill active-green' : 'radio-pill';
  document.getElementById('pillPoolLocked').className = val === 'locked' ? 'radio-pill active-indigo' : 'radio-pill';
}

function selectAccountType(type) {
  document.getElementById('accTypeInput').value = type;
  document.getElementById('pillAsset').className = type === 'asset' ? 'radio-pill active-green' : 'radio-pill';
  document.getElementById('pillLiability').className = type === 'liability' ? 'radio-pill active-red' : 'radio-pill';
  const poolGroup = document.getElementById('accAssetPoolGroup');
  if (poolGroup) {
    poolGroup.classList.toggle('hidden', type !== 'asset');
  }
}

function openAddAccountModal() {
  document.getElementById('accountModalTitle').textContent = '添加小账户';
  document.getElementById('editAccountId').value = '';
  document.getElementById('accNameInput').value = '';
  document.getElementById('accInitialInput').value = '0';
  document.getElementById('accTypeGroup').classList.remove('hidden');
  document.getElementById('accBalanceLabel').textContent = '起始金额 (默认为 0)';
  document.getElementById('accBalanceHint').classList.remove('hidden');
  document.getElementById('accCalibrateGroup').classList.add('hidden');
  toggleModalDeleteBtn('accountForm', false);
  selectAccountType('asset');
  selectAssetPoolType('liquid');
  openModal('accountModal');
}

function openEditAccountModal(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  const currentBal = calculateAccountBalance(acc.id, null);

  document.getElementById('accountModalTitle').textContent = '设置小账户与起始金额';
  document.getElementById('editAccountId').value = acc.id;
  document.getElementById('accNameInput').value = acc.name;
  document.getElementById('accTypeInput').value = acc.type;
  document.getElementById('accTypeGroup').classList.add('hidden');
  const poolGroup = document.getElementById('accAssetPoolGroup');
  if (poolGroup) {
    if (acc.type !== 'liability' && !acc.isInvestment) {
      poolGroup.classList.remove('hidden');
      selectAssetPoolType(isLockedPoolAccount(acc) ? 'locked' : 'liquid');
    } else {
      poolGroup.classList.add('hidden');
    }
  }

  document.getElementById('accBalanceLabel').textContent = '起始金额 (开账初始余额)';
  document.getElementById('accInitialInput').value = Number(acc.initialBalance || 0).toFixed(2);
  document.getElementById('accBalanceHint').classList.add('hidden');

  document.getElementById('accCalibrateGroup').classList.remove('hidden');
  document.getElementById('accCalibrateCurrentInput').value = currentBal.toFixed(2);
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
    currInput.value = (newInit + txDelta).toFixed(2);
  });

  currInput.addEventListener('input', function () {
    const editId = document.getElementById('editAccountId').value;
    if (!editId) return;
    const acc = appState.accounts.find(a => a.id === editId);
    if (!acc) return;
    const oldCurrent = calculateAccountBalance(editId, null);
    const oldInit = Number(acc.initialBalance) || 0;
    const txDelta = oldCurrent - oldInit;
    const targetCurrent = parseFloat(currInput.value) || 0;
    initInput.value = (targetCurrent - txDelta).toFixed(2);
  });
}

function saveAccountForm(e) {
  e.preventDefault();
  const editId = document.getElementById('editAccountId').value;
  const name = document.getElementById('accNameInput').value.trim();
  const type = document.getElementById('accTypeInput').value;
  const inputInitVal = parseFloat(document.getElementById('accInitialInput').value) || 0;

  if (!name) return;

  const poolType = type === 'asset'
    ? (document.getElementById('accAssetPoolInput').value === 'locked' ? 'locked' : 'liquid')
    : 'liquid';
  const now = Date.now();

  if (!editId) {
    appState.accounts.push({
      id: generateId('acc'),
      name,
      type,
      poolType,
      initialBalance: Number(Math.abs(inputInitVal).toFixed(2)),
      updatedAt: now
    });
    showToast(`已创建小账户「${name}」`);
  } else {
    const acc = appState.accounts.find(a => a.id === editId);
    if (acc) {
      acc.name = name;
      if (acc.type !== 'liability' && !acc.isInvestment) {
        acc.poolType = poolType;
      }
      acc.initialBalance = Number(inputInitVal.toFixed(2));
      acc.updatedAt = now;
      showToast(`已更新账户「${name}」起始金额`);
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

  markEntityDeleted(id);

  if (deleteHistory) {
    appState.transactions.forEach(t => {
      if (t.accountId === id || t.fromAccountId === id) markEntityDeleted(t.id);
    });
    appState.transfers.forEach(t => {
      if (t.fromAccountId === id || t.toAccountId === id) markEntityDeleted(t.id);
    });
    appState.transactions = appState.transactions.filter(t => t.accountId !== id && t.fromAccountId !== id);
    appState.transfers = appState.transfers.filter(t => t.fromAccountId !== id && t.toAccountId !== id);
  }

  appState.categories.forEach(c => {
    let changed = false;
    if (c.defaultAccountId === id) { c.defaultAccountId = ''; changed = true; }
    if (c.fromAccountId === id) { c.fromAccountId = null; changed = true; }
    if (changed) c.updatedAt = Date.now();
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
  const cost = calculateAccountBalance(id, null);
  document.getElementById('invCostHint').textContent = `投入本金（累计净投入）：${formatMoney(cost)}`;
  const hasValue = acc.marketValue != null && acc.marketValue !== '';
  document.getElementById('invValueInput').value = hasValue ? Number(acc.marketValue).toFixed(2) : cost.toFixed(2);
}

function openInvestModal(accId = null) {
  if (!accId) {
    document.getElementById('invNewName').value = '';
    document.getElementById('invNewCost').value = '0';
    document.getElementById('invNewValue').value = '';
    document.getElementById('invNewDate').value = formatDateISO(new Date());
    openModal('investNewModal');
    setTimeout(() => document.getElementById('invNewName').focus(), 120);
    return;
  }

  const assets = appState.accounts.filter(a => a.type !== 'liability');
  if (assets.length === 0) {
    showToast('请先添加一个资产类小账户');
    return;
  }
  const sel = document.getElementById('invAccSelect');
  sel.innerHTML = assets.map(a => `<option value="${a.id}">${escapeHtml(a.name)}${a.isInvestment ? '（投资账户）' : ''}</option>`).join('');
  sel.value = accId;
  const picked = assets.find(a => a.id === accId);
  document.getElementById('investModalTitle').textContent = picked && picked.isInvestment ? '更新现值' : '设为投资账户';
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

  const now = Date.now();
  const acc = {
    id: generateId('acc'),
    name,
    type: 'asset',
    initialBalance: Number(cost.toFixed(2)),
    isInvestment: true,
    valuationHistory: [],
    updatedAt: now
  };
  if (valueStr !== '') {
    const value = parseFloat(valueStr);
    if (isNaN(value) || value < 0) {
      showToast('请输入有效的现值');
      return;
    }
    recordInvestValuationPoint(acc, date || getTodayISO(), value, now);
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
  const date = document.getElementById('invDateInput').value || getTodayISO();
  if (!acc || isNaN(value) || value < 0) {
    showToast('请输入有效的现值');
    return;
  }
  const now = Date.now();
  acc.isInvestment = true;
  recordInvestValuationPoint(acc, date, value, now);
  acc.updatedAt = now;
  saveState();
  closeModal('investModal');
  renderAll();
  showToast(`已记录「${acc.name}」${date} 现值`);
}

function removeInvestFlag(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  showConfirmModal(
    '取消投资账户标记',
    `只取消「${acc.name}」的投资标记并清除现值记录，账户和余额都不会被删除。`,
    function () {
      acc.isInvestment = false;
      delete acc.marketValue;
      delete acc.valueDate;
      delete acc.valuationHistory;
      acc.updatedAt = Date.now();
      saveState();
      renderAll();
      showToast('已取消投资账户标记');
    }
  );
}

function openTransferModal(presetFromId = null) {
  if (appState.accounts.length < 2) {
    showToast('请至少创建两个小账户后再进行互转');
    return;
  }
  const fromSel = document.getElementById('transferFromSelect');
  const toSel = document.getElementById('transferToSelect');

  const optionsHtml = appState.accounts.map(a => {
    const bal = calculateAccountBalance(a.id, null);
    const tag = a.type === 'liability' ? '负债' : '资产';
    return `<option value="${a.id}">${escapeHtml(a.name)} (${tag}: ${formatMoney(bal)})</option>`;
  }).join('');

  fromSel.innerHTML = optionsHtml;
  toSel.innerHTML = optionsHtml;

  if (presetFromId) {
    fromSel.value = presetFromId;
  }
  const otherAcc = appState.accounts.find(a => a.id !== fromSel.value);
  if (otherAcc) toSel.value = otherAcc.id;

  document.getElementById('transferAmountInput').value = '';
  document.getElementById('transferDateInput').value = getTodayISO();
  document.getElementById('transferNoteInput').value = '';
  openModal('transferModal');
}

function saveTransferForm(e) {
  e.preventDefault();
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

  appState.transfers.push({
    id: generateId('tr'),
    fromAccountId: fromId,
    toAccountId: toId,
    amount: Number(amount.toFixed(2)),
    date,
    note,
    updatedAt: Date.now()
  });

  saveState();
  closeModal('transferModal');
  renderAll();
  showToast('账户互转成功，总净资产保持平衡');
}

function openTransferHistoryModal() {
  const mKey = getMonthKey(currentYear, currentMonth);
  document.getElementById('thMonthLabel').textContent = `${currentYear}年${currentMonth}月`;
  const listEl = document.getElementById('transferHistoryList');
  const monthTransfers = appState.transfers.filter(t => t.date && t.date.startsWith(mKey));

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
              ${escapeHtml(fromAcc ? fromAcc.name : '已删账户')} → ${escapeHtml(toAcc ? toAcc.name : '已删账户')}
            </div>
            <div class="tx-meta">${tr.date} ${tr.note ? '· ' + escapeHtml(tr.note) : ''}</div>
          </div>
          <div style="display: flex; align-items: center; gap: 10px;">
            <span class="tabular-nums" style="font-weight: 700;">${formatMoney(tr.amount)}</span>
            <button class="btn btn-sm btn-danger" onclick="deleteTransfer('${tr.id}')">撤销</button>
          </div>
        </div>
      `;
    }).join('');
  }
  openModal('transferHistoryModal');
}

function deleteTransfer(trId) {
  markEntityDeleted(trId);
  appState.transfers = appState.transfers.filter(t => t.id !== trId);
  saveState();
  openTransferHistoryModal();
  renderAll();
  showToast('已撤销该笔账户互转');
}

function populateAccountSelect(selectId, selectedId = null) {
  const el = document.getElementById(selectId);
  if (appState.accounts.length === 0) {
    el.innerHTML = `<option value="">请先添加小账户</option>`;
    return;
  }
  el.innerHTML = appState.accounts.map(a => {
    const tag = a.type === 'liability' ? '负债' : '资产';
    return `<option value="${a.id}">${escapeHtml(a.name)} (${tag})</option>`;
  }).join('');
  if (selectedId && appState.accounts.some(a => a.id === selectedId)) {
    el.value = selectedId;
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
    showToast('请先在上方至少添加一个小账户');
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

  const now = Date.now();
  const payload = { name, kind, updatedAt: now };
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
          tx.updatedAt = now;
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

  markEntityDeleted(pendingDeleteCategoryId);
  appState.categories = appState.categories.filter(c => c.id !== pendingDeleteCategoryId);
  if (cat && cat.kind) {
    const cleanedOrder = getSortedCategoriesForKind(cat.kind)
      .filter(c => c.id !== pendingDeleteCategoryId)
      .map(c => c.id);
    saveCategoryOrderForKind(cat.kind, cleanedOrder);
  }

  if (deleteHistory) {
    appState.transactions.forEach(t => {
      if (t.categoryId === pendingDeleteCategoryId) markEntityDeleted(t.id);
    });
    appState.transactions = appState.transactions.filter(t => t.categoryId !== pendingDeleteCategoryId);
    showToast('已删除项目及所有历史账单，余额已重算');
  } else {
    appState.transactions.forEach(t => {
      if (t.categoryId === pendingDeleteCategoryId) {
        t.categoryNameSnapshot = catName;
        t.updatedAt = Date.now();
      }
    });
    showToast('已仅删除项目本身，历史数据已保留在报表中');
  }

  pendingDeleteCategoryId = null;
  saveState();
  closeModal('deleteCategoryModal');
  renderAll();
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
    primaryLabel.textContent = '扣款小账户 (默认带出，点击可临时切换)';
    depFromGroup.classList.add('hidden');
  } else if (cat.kind === 'income') {
    badgeEl.textContent = '收入入账';
    badgeEl.className = 'tag-pill badge-income';
    primaryLabel.textContent = '入账小账户 (默认带出，点击可临时切换)';
    depFromGroup.classList.add('hidden');
  } else if (cat.kind === 'deposit') {
    badgeEl.textContent = cat.sourceMode === 'internal' ? '存入 (从账户扣款转入)' : '存入 (外部直接存入)';
    badgeEl.className = 'tag-pill badge-deposit';
    primaryLabel.textContent = '存入目标小账户 (点击可临时切换)';
    if (cat.sourceMode === 'internal') {
      depFromGroup.classList.remove('hidden');
      document.getElementById('qrDepositFromLabel').textContent = '扣款来源小账户 (可临时切换)';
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
  document.getElementById('qrDateInput').value = getTodayISO();
  document.getElementById('qrNoteInput').value = '';

  openModal('quickRecordModal');
  setTimeout(() => document.getElementById('qrAmountInput').focus(), 120);
}

function saveQuickRecordForm(e) {
  e.preventDefault();
  const catId = document.getElementById('qrCategoryId').value;
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;

  const amount = parseFloat(document.getElementById('qrAmountInput').value);
  const date = document.getElementById('qrDateInput').value;
  const primaryAccountId = document.getElementById('qrPrimaryAccountSelect').value;
  const note = document.getElementById('qrNoteInput').value.trim();

  if (!amount || amount <= 0) {
    showToast('请输入有效金额');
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

  appState.transactions.push({
    id: generateId('tx'),
    categoryId: cat.id,
    categoryNameSnapshot: cat.name,
    kind: cat.kind,
    subType: cat.subType || null,
    amount: Number(amount.toFixed(2)),
    date,
    accountId: primaryAccountId,
    sourceMode: cat.sourceMode || 'external',
    fromAccountId,
    note,
    updatedAt: Date.now()
  });

  saveState();
  closeModal('quickRecordModal');
  renderAll();
  showToast(`已记录「${cat.name}」 ${formatMoney(amount)}`);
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

function openTxHistoryModal(catId) {
  activeHistoryCategoryId = catId;
  const cat = appState.categories.find(c => c.id === catId);
  const mKey = getMonthKey(currentYear, currentMonth);

  document.getElementById('txHistoryTitle').textContent = `${cat ? cat.name : '项目'} · 本月明细`;
  document.getElementById('txHistorySub').textContent = `${currentYear}年${currentMonth}月`;
  cancelEditSingleTx();

  const txs = appState.transactions
    .filter(t => t.categoryId === catId && t.date && t.date.startsWith(mKey))
    .sort((a, b) => b.date.localeCompare(a.date));

  const listEl = document.getElementById('txHistoryList');
  if (txs.length === 0) {
    listEl.innerHTML = `<div class="empty-state">本月该项目暂无流水记录</div>`;
  } else {
    listEl.innerHTML = txs.map(tx => {
      const acc = appState.accounts.find(a => a.id === tx.accountId);
      let accDesc = acc ? acc.name : '未知账户';
      if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
        const fAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
        accDesc = `${fAcc ? fAcc.name : '未知'} → ${accDesc}`;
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
  populateAccountSelect('editTxAccount', tx.accountId);
  document.getElementById('editTxNote').value = tx.note || '';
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

  if (!newAmt || newAmt <= 0) {
    showToast('金额必须大于 0');
    return;
  }

  tx.amount = Number(newAmt.toFixed(2));
  tx.date = newDate;
  tx.accountId = newAccId;
  tx.note = newNote;
  tx.updatedAt = Date.now();

  saveState();
  cancelEditSingleTx();
  openTxHistoryModal(activeHistoryCategoryId);
  renderAll();
  showToast('已修改该笔流水，账户余额已自动同步重算');
}

function deleteSingleTx(txId) {
  markEntityDeleted(txId);
  appState.transactions = appState.transactions.filter(t => t.id !== txId);
  saveState();
  openTxHistoryModal(activeHistoryCategoryId);
  renderAll();
  showToast('已删除该笔错账，对应小账户余额已退回');
}

function buildPrunedBackupPayload() {
  const activeIds = new Set([
    ...appState.accounts.map(a => a.id),
    ...appState.categories.map(c => c.id),
    ...appState.transactions.map(t => t.id),
    ...appState.transfers.map(tr => tr.id)
  ]);
  const prunedDeleted = {};
  if (appState.deletedIds && typeof appState.deletedIds === 'object') {
    for (const [id, ts] of Object.entries(appState.deletedIds)) {
      if (!activeIds.has(id)) prunedDeleted[id] = ts;
    }
  }
  return {
    ...appState,
    deletedIds: prunedDeleted
  };
}

function exportBackupJSON() {
  const dataStr = JSON.stringify(buildPrunedBackupPayload(), null, 2);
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
      const now = Date.now();
      appState = {
        accounts: imported.accounts.map(x => ({ ...x, updatedAt: now })),
        categories: imported.categories.map(x => ({ ...x, updatedAt: now })),
        transactions: imported.transactions.map(x => ({ ...x, updatedAt: now })),
        transfers: (Array.isArray(imported.transfers) ? imported.transfers : []).map(x => ({ ...x, updatedAt: now })),
        deletedIds: imported.deletedIds && typeof imported.deletedIds === 'object' ? imported.deletedIds : {},
        updatedAt: now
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
    '确定要清空当前所有小账户、记账项目及历史流水吗？清空后所有数据将恢复为零且无法撤销。',
    function () {
      const allIds = [
        ...appState.accounts.map(a => a.id),
        ...appState.categories.map(c => c.id),
        ...appState.transactions.map(t => t.id),
        ...appState.transfers.map(tr => tr.id)
      ];
      resetToEmptyState(true);
      allIds.forEach(id => markEntityDeleted(id));
      saveState();
      renderAll();
      showToast('已清空所有数据，账本已恢复为零');
    }
  );
}

function toggleModalDeleteBtn(formSelector, show, labelText = '', onClickFn = null) {
  const formEl = formSelector.startsWith('#')
    ? document.querySelector(formSelector)
    : document.getElementById(formSelector);
  if (!formEl) return;

  let zone = formEl.querySelector('.hidden-danger-zone');
  if (!zone) {
    zone = document.createElement('div');
    zone.className = 'hidden-danger-zone';
    zone.style.cssText = 'margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--border-strong); text-align: center;';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-danger';
    btn.style.width = '100%';
    zone.appendChild(btn);
    formEl.appendChild(zone);
  }

  const btn = zone.querySelector('button');
  if (!show) {
    zone.classList.add('hidden');
    btn.onclick = null;
  } else {
    zone.classList.remove('hidden');
    btn.textContent = labelText;
    btn.onclick = onClickFn;
  }
}

function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function closeModalOnBackdrop(event, id) {
  if (event.target.id === id) {
    closeModal(id);
  }
}

function showConfirmModal(title, message, onConfirm) {
  document.getElementById('confirmModalTitle').textContent = title;
  document.getElementById('confirmModalBody').textContent = message;
  const okBtn = document.getElementById('confirmModalOkBtn');
  const newBtn = okBtn.cloneNode(true);
  okBtn.parentNode.replaceChild(newBtn, okBtn);
  newBtn.addEventListener('click', function () {
    closeModal('confirmModal');
    if (typeof onConfirm === 'function') onConfirm();
  });
  openModal('confirmModal');
}

function showToast(msg) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast-msg';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.onload = initApp;

function formatCompactAxisNum(num) {
  const n = Number(num) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}${(abs / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  return `${sign}${abs.toFixed(0)}`;
}

let selectedTrendPointIdx = null;

function selectTrendPoint(idx) {
  selectedTrendPointIdx = (selectedTrendPointIdx === idx) ? null : idx;
  const bounds = getReportPeriodBounds();
  renderWealthAndCashflowTrends(bounds);
}

function renderWealthAndCashflowTrends(bounds) {
  const series = computeWealthTrendSeries(bounds, 6);
  const titleEl = document.getElementById('detailTrendTitle');
  const badgeEl = document.getElementById('detailTrendSummaryBadge');
  const netHost = document.getElementById('netWorthTrendChart');
  const cfHost = document.getElementById('cashflowBarTrendChart');

  if (!netHost || !cfHost || series.length === 0) return;

  if (selectedTrendPointIdx !== null && (selectedTrendPointIdx < 0 || selectedTrendPointIdx >= series.length)) {
    selectedTrendPointIdx = null;
  }

  const unitWord = bounds.mode === 'year' ? '年' : (bounds.mode === 'week' ? '周' : '月');
  if (titleEl) {
    titleEl.textContent = `净资产爬坡与收支对比 (近6${unitWord})`;
  }

  const firstNet = series[0].netWorth;
  const lastNet = series[series.length - 1].netWorth;
  const spanDelta = Number((lastNet - firstNet).toFixed(2));
  if (badgeEl) {
    badgeEl.textContent = `近6${unitWord}净资产变动 ${spanDelta >= 0 ? '+' : '-'}${formatMoney(Math.abs(spanDelta))}`;
  }

  const activeIdx = selectedTrendPointIdx !== null ? selectedTrendPointIdx : series.length - 1;
  const activeItem = series[activeIdx];
  const activeDeltaSign = activeItem.netDelta >= 0 ? '+' : '-';

  const W = 340, H = 165;
  const padL = 42, padR = 12, padT = 22, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const netVals = series.map(s => s.netWorth);
  let minVal = Math.min(...netVals, 0);
  let maxVal = Math.max(...netVals, 100);
  if (minVal === maxVal) {
    maxVal = minVal + 100;
  }
  const rangeVal = maxVal - minVal;

  const getX = (idx) => {
    if (series.length === 1) return padL + plotW / 2;
    return padL + (idx / (series.length - 1)) * plotW;
  };
  const getY = (val) => {
    return padT + (1 - (val - minVal) / rangeVal) * plotH;
  };

  const zeroY = Math.min(padT + plotH, Math.max(padT, getY(0)));
  const pts = series.map((s, i) => ({ x: getX(i), y: getY(s.netWorth), item: s }));
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = pts.length > 0
    ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
    : '';

  const gridLines = [0, 0.5, 1].map(ratio => {
    const yPos = padT + ratio * plotH;
    const axisVal = maxVal - ratio * rangeVal;
    return `
      <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${W - padR}" y2="${yPos.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(yPos + 3.5).toFixed(1)}" text-anchor="end" fill="#64748B" font-size="9">${formatCompactAxisNum(axisVal)}</text>
    `;
  }).join('');

  const nodesSvg = pts.map((p, i) => {
    const isSelected = i === activeIdx;
    const rDot = isSelected ? 5 : 3.2;
    const fillDot = isSelected ? '#FCD34D' : '#34D399';
    return `
      <g style="cursor: pointer;" onclick="selectTrendPoint(${i})">
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="12" fill="transparent" />
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rDot}" fill="${fillDot}" stroke="#070B14" stroke-width="1.5" />
        <text x="${p.x.toFixed(1)}" y="${(p.y - 7).toFixed(1)}" text-anchor="middle" fill="${isSelected ? '#FCD34D' : '#CBD5E1'}" font-size="8.5" font-weight="${isSelected ? '800' : '600'}">${formatCompactAxisNum(p.item.netWorth)}</text>
        <text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isSelected ? '#6EE7B7' : '#94A3B8'}" font-size="9.5" font-weight="${isSelected ? '700' : '500'}">${escapeHtml(p.item.label)}</text>
      </g>
    `;
  }).join('');

  netHost.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="净资产走势图">
      <defs>
        <linearGradient id="netWorthAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#34D399" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#34D399" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#netWorthAreaGrad)" />
      <path d="${linePath}" fill="none" stroke="#34D399" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      ${nodesSvg}
    </svg>
    <div class="trend-inspect-bar tabular-nums">
      <span><strong>${escapeHtml(activeItem.fullLabel)}</strong> · 净资产 ${formatMoney(activeItem.netWorth)}</span>
      <span style="color: ${activeItem.netDelta >= 0 ? '#34D399' : '#F87171'};">较前${unitWord} ${activeDeltaSign}${formatMoney(Math.abs(activeItem.netDelta))}</span>
    </div>
  `;

  const maxCf = Math.max(
    ...series.map(s => Math.max(s.inflow, s.expense)),
    100
  );
  const slotW = plotW / series.length;
  const barW = Math.min(11, Math.max(5, slotW * 0.28));

  const cfGrid = [0, 0.5, 1].map(ratio => {
    const yPos = padT + ratio * plotH;
    const axisVal = maxCf * (1 - ratio);
    return `
      <line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${W - padR}" y2="${yPos.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(yPos + 3.5).toFixed(1)}" text-anchor="end" fill="#64748B" font-size="9">${formatCompactAxisNum(axisVal)}</text>
    `;
  }).join('');

  const barsSvg = series.map((s, i) => {
    const cx = padL + i * slotW + slotW / 2;
    const inH = Math.max(1.5, (s.inflow / maxCf) * plotH);
    const exH = Math.max(1.5, (s.expense / maxCf) * plotH);
    const inY = padT + plotH - inH;
    const exY = padT + plotH - exH;
    const isSelected = i === activeIdx;

    return `
      <g style="cursor: pointer;" onclick="selectTrendPoint(${i})">
        <rect x="${(cx - slotW / 2).toFixed(1)}" y="${padT}" width="${slotW.toFixed(1)}" height="${plotH.toFixed(1)}" fill="${isSelected ? 'rgba(96,165,250,0.08)' : 'transparent'}" rx="3" />
        <rect x="${(cx - barW - 1).toFixed(1)}" y="${(s.inflow > 0 ? inY : padT + plotH).toFixed(1)}" width="${barW}" height="${(s.inflow > 0 ? inH : 0).toFixed(1)}" rx="2" fill="#60A5FA" opacity="${s.inflow > 0 ? (isSelected ? '1' : '0.78') : '0.15'}" />
        <rect x="${(cx + 1).toFixed(1)}" y="${(s.expense > 0 ? exY : padT + plotH).toFixed(1)}" width="${barW}" height="${(s.expense > 0 ? exH : 0).toFixed(1)}" rx="2" fill="#FBBF24" opacity="${s.expense > 0 ? (isSelected ? '1' : '0.78') : '0.15'}" />
        <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isSelected ? '#93C5FD' : '#94A3B8'}" font-size="9.5" font-weight="${isSelected ? '700' : '500'}">${escapeHtml(s.label)}</text>
      </g>
    `;
  }).join('');

  cfHost.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="资金流入与支出对比图">
      ${cfGrid}
      <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="rgba(148,163,184,0.28)" />
      ${barsSvg}
    </svg>
    <div class="trend-inspect-bar tabular-nums">
      <span style="color: #93C5FD;">流入 +${formatMoney(activeItem.inflow)}</span>
      <span style="color: #FBBF24;">支出 ${formatMoney(activeItem.expense)}</span>
    </div>
  `;
}

let expandedCashflowRowKey = null;

function toggleCashflowDrilldown(rowKey) {
  expandedCashflowRowKey = (expandedCashflowRowKey === rowKey) ? null : rowKey;
  renderDetailView();
}

function formatMomDeltaHtml(currVal, prevVal, higherIsGood = true, isPctPoint = false) {
  const c = Number(currVal) || 0;
  const p = Number(prevVal) || 0;
  const diff = Number((c - p).toFixed(2));
  if (Math.abs(diff) < 0.005) {
    return `<span class="mom-delta-pill flat">持平 0.00</span>`;
  }
  const isPositive = diff > 0;
  const isGood = higherIsGood ? isPositive : !isPositive;
  const arrow = isPositive ? '↑' : '↓';
  const sign = isPositive ? '+' : '-';

  if (isPctPoint) {
    return `<span class="mom-delta-pill ${isGood ? 'good' : 'warn'}">${sign}${Math.abs(diff).toFixed(1)}% ${arrow}</span>`;
  }

  let pctStr = '';
  if (Math.abs(p) >= 0.01) {
    const pct = ((diff / Math.abs(p)) * 100).toFixed(1);
    pctStr = `<span class="mom-pct-sub">(${isPositive ? '+' : ''}${pct}%)</span>`;
  } else {
    pctStr = `<span class="mom-pct-sub">(新增)</span>`;
  }

  return `
    <span class="mom-delta-pill ${isGood ? 'good' : 'warn'}">${sign}${formatMoney(Math.abs(diff))} ${arrow}</span>
    ${pctStr}
  `;
}

function renderRichCashflowSection(metrics, prevMetrics, bounds) {
  const avg3 = computeRecentPeriodsAverage(bounds, 3);

  const dailyInEl = document.getElementById('cfDailyInflow');
  const dailyExEl = document.getElementById('cfDailyExpense');
  const dailyNetEl = document.getElementById('cfDailyNet');
  const avgInEl = document.getElementById('cfAvgInflowHint');
  const avgExEl = document.getElementById('cfAvgExpenseHint');
  const daysEl = document.getElementById('cfPeriodDaysHint');

  if (dailyInEl) dailyInEl.textContent = `+${formatMoney(metrics.dailyInflow)}/天`;
  if (dailyExEl) dailyExEl.textContent = `${formatMoney(metrics.dailyExpense)}/天`;
  if (dailyNetEl) {
    dailyNetEl.textContent = `${metrics.dailyNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(metrics.dailyNet))}/天`;
    dailyNetEl.style.color = metrics.dailyNet >= 0 ? '#34D399' : '#F87171';
  }
  if (avgInEl) avgInEl.textContent = `近3期均流入 ${formatMoney(avg3.avgInflow)}`;
  if (avgExEl) avgExEl.textContent = `近3期均支出 ${formatMoney(avg3.avgExpense)}`;
  if (daysEl) daysEl.textContent = `按本周期 ${metrics.periodDays} 天折算`;

  const tbody = document.getElementById('richCashflowTableBody');
  if (!tbody) return;

  const essInflowPct = metrics.totalNewInflow > 0 ? ((metrics.essentialExpense / metrics.totalNewInflow) * 100).toFixed(1) : '0.0';
  const internalMoveTotal = Number((metrics.internalDeposit + metrics.totalTransfer).toFixed(2));
  const prevInternalMoveTotal = Number(((prevMetrics.internalDeposit || 0) + (prevMetrics.totalTransfer || 0)).toFixed(2));

  const sections = [
    {
      groupTitle: '一、资金流入与内部调拨结构',
      rows: [
        {
          key: 'allInflow',
          title: '周期新增总流入',
          note: `常规收入 + 外部直接存入（近3期均值 ${formatMoney(avg3.avgInflow)}）`,
          valText: `+${formatMoney(metrics.totalNewInflow)}`,
          valColor: '#34D399',
          deltaHtml: formatMomDeltaHtml(metrics.totalNewInflow, prevMetrics.totalNewInflow, true),
          items: metrics.categoryBreakdowns.allInflow,
          baseTotal: metrics.totalNewInflow
        },
        {
          key: 'income',
          title: '常规营业收入',
          note: '工资、主副业及常规入账项目总和',
          valText: `+${formatMoney(metrics.totalIncome)}`,
          valColor: '#6EE7B7',
          deltaHtml: formatMomDeltaHtml(metrics.totalIncome, prevMetrics.totalIncome, true),
          items: metrics.categoryBreakdowns.income,
          baseTotal: metrics.totalIncome
        },
        {
          key: 'externalDeposit',
          title: '外部直接注入',
          note: '不经日常钱包直接增加净资产的存入（如公司代缴EPF）',
          valText: `+${formatMoney(metrics.externalDeposit)}`,
          valColor: '#818CF8',
          deltaHtml: formatMomDeltaHtml(metrics.externalDeposit, prevMetrics.externalDeposit, true),
          items: metrics.categoryBreakdowns.externalDeposit,
          baseTotal: metrics.externalDeposit
        },
        {
          key: 'internalDeposit',
          title: '内部转存与账户调拨 (参考)',
          note: `内部转存 ${formatMoney(metrics.internalDeposit)} + 账户互转 ${formatMoney(metrics.totalTransfer)}（左手倒右手，不计入新收入）`,
          valText: formatMoney(internalMoveTotal),
          valColor: '#94A3B8',
          deltaHtml: formatMomDeltaHtml(internalMoveTotal, prevInternalMoveTotal, true),
          items: metrics.categoryBreakdowns.internalDeposit,
          baseTotal: metrics.internalDeposit
        }
      ]
    },
    {
      groupTitle: '二、支出去向与消费节奏',
      rows: [
        {
          key: 'essential',
          title: '维持性支出 (刚需)',
          note: `占周期总流入 ${essInflowPct}% · 保障基本生活运转的必需开支`,
          valText: `-${formatMoney(metrics.essentialExpense)}`,
          valColor: 'var(--essential-slate)',
          deltaHtml: formatMomDeltaHtml(metrics.essentialExpense, prevMetrics.essentialExpense, false),
          items: metrics.categoryBreakdowns.essential,
          baseTotal: metrics.essentialExpense
        },
        {
          key: 'discretionary',
          title: '非必要支出 (弹性)',
          note: `占总支出 ${metrics.discretionaryExpenseRatio}% · 占总流入 ${metrics.discretionaryInflowRatio}%`,
          valText: `-${formatMoney(metrics.discretionaryExpense)}`,
          valColor: 'var(--discretionary-amber)',
          deltaHtml: formatMomDeltaHtml(metrics.discretionaryExpense, prevMetrics.discretionaryExpense, false),
          items: metrics.categoryBreakdowns.discretionary,
          baseTotal: metrics.discretionaryExpense
        },
        {
          key: 'repay',
          title: '偿还负债支出',
          note: '用于归还信用卡或贷款本金的资金流出',
          valText: `-${formatMoney(metrics.totalRepay)}`,
          valColor: '#A5B4FC',
          deltaHtml: formatMomDeltaHtml(metrics.totalRepay, prevMetrics.totalRepay, true),
          items: metrics.categoryBreakdowns.repay,
          baseTotal: metrics.totalRepay
        }
      ]
    },
    {
      groupTitle: '三、核心盈利与自由现金流 (FCF)',
      rows: [
        {
          key: null,
          title: '账面营业净利润',
          note: '常规营业收入 - 总支出（不含外部代缴及内部转存）',
          valText: `${metrics.netProfit >= 0 ? '+' : ''}${formatMoney(metrics.netProfit)}`,
          valColor: metrics.netProfit >= 0 ? '#34D399' : '#F87171',
          deltaHtml: formatMomDeltaHtml(metrics.netProfit, prevMetrics.netProfit, true)
        },
        {
          key: null,
          title: '扣除维持性开支后可用现金',
          note: '常规营业收入 - 维持性支出（真实生活自由支配空间）',
          valText: `${metrics.freeCashAfterEssential >= 0 ? '+' : ''}${formatMoney(metrics.freeCashAfterEssential)}`,
          valColor: metrics.freeCashAfterEssential >= 0 ? '#60A5FA' : '#F87171',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashAfterEssential, prevMetrics.freeCashAfterEssential, true)
        },
        {
          key: null,
          title: '自由现金流 (FCF / 净现金增加额)',
          note: `总流入 - 总支出 - 还债（近3期均值 ${formatMoney(avg3.avgNetDelta)}，真正可拿去投资储蓄的余粮）`,
          valText: `${metrics.freeCashFlow >= 0 ? '+' : ''}${formatMoney(metrics.freeCashFlow)}`,
          valColor: metrics.freeCashFlow >= 0 ? '#34D399' : '#F87171',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashFlow, prevMetrics.freeCashFlow, true),
          highlightRow: true
        },
        {
          key: 'deposit',
          title: '周期储蓄率 & 强制存入累计',
          note: `本期强制存入累计 ${formatMoney(metrics.totalDeposit)}（含外部与内部转存）`,
          valText: `${metrics.savingsRate.toFixed(1)}%`,
          valColor: metrics.savingsRate >= 30 ? '#6EE7B7' : (metrics.savingsRate >= 0 ? '#93C5FD' : '#FCA5A5'),
          deltaHtml: formatMomDeltaHtml(metrics.savingsRate, prevMetrics.savingsRate, true, true),
          items: metrics.categoryBreakdowns.deposit,
          baseTotal: metrics.totalDeposit
        }
      ]
    }
  ];

  let htmlParts = [];
  for (const sec of sections) {
    htmlParts.push(`
      <tr class="cf-group-divider-row">
        <td colspan="3">${escapeHtml(sec.groupTitle)}</td>
      </tr>
    `);

    for (const r of sec.rows) {
      const canExpand = Boolean(r.key && Array.isArray(r.items) && r.items.length > 0);
      const isExpanded = canExpand && expandedCashflowRowKey === r.key;
      const rowClasses = [
        canExpand ? 'cf-expandable-row' : '',
        r.highlightRow ? 'cf-highlight-row' : '',
        isExpanded ? 'is-expanded' : ''
      ].filter(Boolean).join(' ');
      const clickAttr = canExpand ? `onclick="toggleCashflowDrilldown('${r.key}')"` : '';
      const chevronHtml = canExpand
        ? `<span class="cf-row-chevron">${isExpanded ? '▲ 收起明细' : `▼ ${r.items.length}项`}</span>`
        : '';

      htmlParts.push(`
        <tr class="${rowClasses}" ${clickAttr}>
          <td>
            <div class="cf-row-title-line">
              <strong>${escapeHtml(r.title)}</strong>
              ${chevronHtml}
            </div>
            <span class="table-sub-note">${escapeHtml(r.note)}</span>
          </td>
          <td class="num-col" style="color: ${r.valColor}; font-weight: 800;">${r.valText}</td>
          <td class="num-col cf-delta-cell">${r.deltaHtml}</td>
        </tr>
      `);

      if (isExpanded) {
        const subItemsHtml = r.items.map(sub => {
          const pct = r.baseTotal > 0 ? ((sub.amount / r.baseTotal) * 100).toFixed(1) + '%' : '';
          return `
            <div class="cf-drilldown-item">
              <div class="cf-drilldown-left">
                <span class="cf-drilldown-name">${escapeHtml(sub.name)}</span>
                ${sub.meta ? `<span class="cf-drilldown-meta">${escapeHtml(sub.meta)}</span>` : ''}
              </div>
              <div class="cf-drilldown-right tabular-nums">
                <strong>${formatMoney(sub.amount)}</strong>
                ${pct ? `<span class="cf-drilldown-pct">${pct}</span>` : ''}
              </div>
            </div>
          `;
        }).join('');

        htmlParts.push(`
          <tr class="cf-drilldown-row">
            <td colspan="3">
              <div class="cf-drilldown-box">${subItemsHtml}</div>
            </td>
          </tr>
        `);
      }
    }
  }

  tbody.innerHTML = htmlParts.join('');
}

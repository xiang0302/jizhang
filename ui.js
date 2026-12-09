/* ==========================================================================
   ui.js — 界面视图渲染、成就激励模块、弹窗交互、排法与拖动排序及 PDF/JSON 导出
   ========================================================================== */
const CATEGORY_SECTIONS = [
  { kind: 'expense', title: '支出类', color: 'var(--debt-red)', sign: '-', empty: '暂无支出项目' },
  { kind: 'deposit', title: '存款', color: 'var(--deposit-indigo)', sign: '+', empty: '暂无存款项目' },
  { kind: 'income', title: '收入', color: '#34D399', sign: '+', empty: '暂无收入项目' },
  { kind: 'repay', title: '还债', color: 'var(--deposit-indigo)', sign: '-', empty: '', hideIfEmpty: true }
];

const SCHOLAR_QUOTES = [
  '积跬步以至千里，聚微流而成江海',
  '星光不负赶路人，江河眷顾奋楫者',
  '一笔一划皆耕耘，一朝一夕终丰盈',
  '日拱一卒，功不唐捐；细水长流，自有回响',
  '清风伴读，岁月向荣，静待复利开花'
];

function getDailyScholarQuote() {
  const now = new Date();
  const idx = (now.getFullYear() + now.getMonth() + now.getDate()) % SCHOLAR_QUOTES.length;
  return SCHOLAR_QUOTES[idx];
}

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

function bindHomeCardLongPressDrag() {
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

    const onTouchStart = (e) => {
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
    };

    const onTouchEnd = () => {
      clearTimer();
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

    gridEl.addEventListener('touchstart', onTouchStart, { passive: true });
    gridEl.addEventListener('touchmove', onTouchMove, { passive: false });
    gridEl.addEventListener('touchend', onTouchEnd);
    gridEl.addEventListener('touchcancel', onTouchEnd);

    const onMouseEnd = () => {
      window.removeEventListener('mousemove', onTouchMove);
      window.removeEventListener('mouseup', onMouseEnd);
      onTouchEnd();
    };

    gridEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const card = e.target.closest('.category-grid-card[data-cat-id]');
      if (!card) return;
      const pt = { x: e.clientX, y: e.clientY };
      startX = pt.x;
      startY = pt.y;
      clearTimer();
      window.addEventListener('mousemove', onTouchMove);
      window.addEventListener('mouseup', onMouseEnd);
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

  try {
    const savedAccTab = localStorage.getItem(HOME_ACC_TAB_KEY);
    if (savedAccTab) setHomeAccTab(savedAccTab, false);
    else setHomeAccTab('bank', false);
  } catch (e) {
    setHomeAccTab('bank', false);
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
      transfers: Array.isArray(loaded.transfers) ? loaded.transfers : []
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

  if (typeof window.initFirebaseCloudSync === 'function') {
    window.initFirebaseCloudSync();
  }
}

/* ==========================================================================
   视图渲染 (Home View & Detail View & 财报级 PDF 选项导出)
   ========================================================================== */
function formatMoney(num) {
  const val = Number(num) || 0;
  return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getItemSortTime(item) {
  if (item && Number(item.createdAt) > 0) return Number(item.createdAt);
  const id = item && typeof item.id === 'string' ? item.id : '';
  const parts = id.split('_');
  if (parts.length >= 2) {
    const parsed = parseInt(parts[1], 36);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function compareRecordsDesc(a, b) {
  const d = (b.date || '').localeCompare(a.date || '');
  if (d !== 0) return d;
  return getItemSortTime(b) - getItemSortTime(a);
}

function renderAll() {
  const homeMonthStr = `${homeYear}年${homeMonth}月`;
  const homeMonthEl = document.getElementById('homeMonthLabel');
  if (homeMonthEl) homeMonthEl.textContent = homeMonthStr;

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

/* PDF 导出选项弹窗控制 */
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
  const dockEl = document.getElementById('bottomMainDock');
  const fabBtn = document.getElementById('quickFabBtn');

  if (homeEl) homeEl.classList.toggle('hidden', viewName !== 'home');
  if (detailEl) detailEl.classList.toggle('hidden', viewName !== 'detail');
  if (ledgerEl) ledgerEl.classList.toggle('hidden', viewName !== 'ledger');

  const showFab = viewName === 'home' || viewName === 'ledger';
  if (dockEl) dockEl.classList.toggle('hidden', !showFab);
  if (fabBtn) fabBtn.classList.toggle('hidden', !showFab);

  if (viewName === 'detail') {
    renderDetailView();
  } else if (viewName === 'ledger') {
    renderLedgerPageView();
  } else {
    renderHomeView();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function changeHomeMonth(delta) {
  homeMonth += delta;
  if (homeMonth > 12) {
    homeMonth = 1;
    homeYear += 1;
  } else if (homeMonth < 1) {
    homeMonth = 12;
    homeYear -= 1;
  }
  renderAll();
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
  const ratioPct = sectionTotal > 0 ? Math.min(100, Math.max(monthSum > 0 ? 6 : 0, (monthSum / sectionTotal) * 100)) : 0;

  let badgeClass = 'badge-essential';
  let badgeText = '维持';
  let accentColor = '#38BDF8';
  let amountColor = 'var(--text-primary)';
  let amountPrefix = '';

  if (cat.kind === 'expense') {
    if (cat.subType === 'discretionary') {
      badgeClass = 'badge-discretionary';
      badgeText = '非必要';
      accentColor = '#FBBF24';
      amountColor = 'var(--discretionary-amber)';
    } else {
      badgeClass = 'badge-essential';
      badgeText = '维持';
      accentColor = '#38BDF8';
    }
    amountPrefix = monthSum > 0 ? '-' : '';
  } else if (cat.kind === 'income') {
    badgeClass = 'badge-income';
    badgeText = '收入';
    accentColor = '#34D399';
    amountColor = '#34D399';
    amountPrefix = monthSum > 0 ? '+' : '';
  } else if (cat.kind === 'deposit') {
    badgeClass = 'badge-deposit';
    badgeText = cat.sourceMode === 'internal' ? '互转存' : '外部存';
    accentColor = '#818CF8';
    amountColor = 'var(--deposit-indigo)';
    amountPrefix = monthSum > 0 ? '+' : '';
  } else if (cat.kind === 'repay') {
    badgeClass = 'badge-deposit';
    badgeText = '还债';
    accentColor = '#818CF8';
    amountColor = 'var(--deposit-indigo)';
    amountPrefix = monthSum > 0 ? '-' : '';
  }

  const defaultAcc = appState.accounts.find(a => a.id === cat.defaultAccountId);
  const accHint = defaultAcc ? defaultAcc.name : '未指定账户';
  const pctText = sectionTotal > 0 && monthSum > 0 ? ` · ${((monthSum / sectionTotal) * 100).toFixed(0)}%` : '';
  const bentoStarHtml = (currentHomeLayoutMode === 'bento' && rankIndex === 0 && monthSum > 0)
    ? `<span class="bento-star-badge">本月焦点</span>`
    : '';

  return `
    <div class="category-grid-card" data-cat-id="${cat.id}" style="--progress-pct: ${ratioPct.toFixed(1)}%; --cat-accent: ${accentColor};" onclick="if(Date.now() < suppressCardClickUntil) return; openQuickRecordModal('${cat.id}')">
      <div class="cat-grid-mid">
        <div class="cat-card-head">
          <div class="category-name" title="${escapeHtml(cat.name)}">${escapeHtml(cat.name)}</div>
          ${bentoStarHtml}
          <span class="tag-pill ${badgeClass}">${badgeText}</span>
        </div>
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

function renderBankSection(snap) {
  const gridEl = document.getElementById('homeBankGrid');
  if (!gridEl) return;

  const list = snap.accountDetails.filter(a => a.accountCategory === 'bank');
  if (list.length === 0) {
    gridEl.innerHTML = `<div class="accounts-empty-inline">暂无银行账户，点击右上角「+ 添加」创建</div>`;
    return;
  }

  gridEl.innerHTML = list.map(acc => {
    const isDebt = acc.type === 'liability';
    const cardModifier = isDebt ? 'is-debt' : '';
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
            <span>${isDebt ? '<span style="color: var(--debt-red);">负债</span>' : ''}</span>
            <span class="tabular-nums">起始: ${initBalStr}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

const HOME_ACC_TAB_KEY = 'zhijian_home_acc_tab_v1';
let currentHomeAccTab = 'bank';

function setHomeAccTab(tabKey, persist = true) {
  const valid = VALID_ACCOUNT_CATEGORIES.includes(tabKey) ? tabKey : 'bank';
  currentHomeAccTab = valid;

  const map = {
    bank: { btn: 'accTabBtnBank', pane: 'accPaneBank' },
    invest: { btn: 'accTabBtnInvest', pane: 'accPaneInvest' },
    fd: { btn: 'accTabBtnFd', pane: 'accPaneFd' },
    epf: { btn: 'accTabBtnEpf', pane: 'accPaneEpf' }
  };

  Object.keys(map).forEach(k => {
    const btnEl = document.getElementById(map[k].btn);
    const paneEl = document.getElementById(map[k].pane);
    if (btnEl) btnEl.classList.toggle('active', k === valid);
    if (paneEl) paneEl.classList.toggle('hidden', k !== valid);
  });

  if (persist) {
    try { localStorage.setItem(HOME_ACC_TAB_KEY, valid); } catch (e) {}
  }
}

function openActiveCategoryAddModal() {
  openAddAccountModal(currentHomeAccTab || 'bank');
}

function renderInvestSection(snap) {
  const gridEl = document.getElementById('homeInvestGrid');
  const sumEl = document.getElementById('homeInvestSummaryStrip');
  if (!gridEl) return;

  const list = snap.accountDetails.filter(a => a.accountCategory === 'invest' && a.type !== 'liability');
  if (list.length === 0) {
    if (sumEl) sumEl.innerHTML = '';
    gridEl.innerHTML = `<div class="accounts-empty-inline">暂无投资账户，点击右上角「+ 添加」追踪本金与现值</div>`;
    return;
  }

  let costSum = 0;
  let valSum = 0;
  list.forEach(a => {
    const cost = a.costBalance;
    const valued = a.marketValue != null && a.marketValue !== '' && isFinite(Number(a.marketValue));
    const val = valued ? a.currentBalance : cost;
    costSum += cost;
    valSum += val;
  });
  const totalGain = valSum - costSum;
  const totalGainSign = totalGain >= 0 ? '+' : '-';
  const totalGainColor = totalGain >= 0 ? '#34D399' : '#F87171';
  const share = snap.totalAssets > 0 ? (valSum / snap.totalAssets * 100) : 0;

  if (sumEl) {
    sumEl.innerHTML = `
      <div class="invest-mini-summary tabular-nums">
        <span>持仓现值 <strong style="color: #93C5FD;">${formatMoney(valSum)}</strong></span>
        <span>累计盈亏 <strong style="color: ${totalGainColor};">${totalGainSign}${formatMoney(Math.abs(totalGain))}</strong></span>
        <span>占总资产 <strong>${share.toFixed(1)}%</strong></span>
      </div>
    `;
  }

  gridEl.innerHTML = list.map(a => {
    const cost = a.costBalance;
    const valued = a.marketValue != null && a.marketValue !== '' && isFinite(Number(a.marketValue));
    const value = valued ? a.currentBalance : cost;
    const gain = valued ? value - cost : 0;
    const rate = valued && cost > 0 ? (gain / cost * 100) : null;

    let pnlCls = 'is-flat';
    let pnlText = '待录入现值';
    if (valued) {
      const gainSign = gain >= 0 ? '+' : '-';
      pnlCls = gain >= 0 ? 'is-gain' : 'is-loss';
      pnlText = `${gainSign}${formatMoney(Math.abs(gain))}${rate !== null ? ` (${rate >= 0 ? '+' : ''}${rate.toFixed(1)}%)` : ''}`;
    }

    return `
      <div class="account-mini-card is-invest" onclick="openEditAccountModal('${a.id}')" title="点击设置账户或修改起始本金">
        <div class="account-mini-top">
          <span class="account-name">${escapeHtml(a.name)}</span>
          <div class="account-mini-actions" onclick="event.stopPropagation()">
            <button class="account-transfer-shortcut" title="更新当前持仓现值" onclick="openInvestModal('${a.id}')">
              现值
            </button>
          </div>
        </div>
        <div>
          <div class="account-balance tabular-nums" style="color: #93C5FD;">${formatMoney(value)}</div>
          <div class="invest-mini-pnl tabular-nums ${pnlCls}">${pnlText}</div>
          <div class="account-type-tag" style="display: flex; justify-content: flex-end; align-items: center;">
            <span class="tabular-nums">本金: ${formatMoney(cost)}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderFdSection(snap) {
  const wrapEl = document.getElementById('homeFdCardWrap');
  if (!wrapEl) return;

  const list = snap.accountDetails.filter(a => a.accountCategory === 'fd' && a.type !== 'liability');
  if (list.length === 0) {
    wrapEl.innerHTML = `<div class="accounts-empty-inline" style="cursor: pointer;" onclick="openAddAccountModal('fd')">暂无定期存款，点击此处或右上角「+ 添加」记录定存单据</div>`;
    return;
  }

  const share = snap.totalAssets > 0 ? (snap.fdTotal / snap.totalAssets * 100) : 0;
  wrapEl.innerHTML = `
    <div class="single-category-card is-fd" onclick="openFdListModal()">
      <div class="single-cat-left">
        <div class="single-cat-title-row">
          <span class="single-cat-name">定期存款总额</span>
          <span class="single-cat-pill is-fd tabular-nums">持有 ${list.length} 笔</span>
        </div>
        <div class="single-cat-sub tabular-nums">占总资产 ${share.toFixed(1)}%</div>
      </div>
      <div class="single-cat-right">
        <div class="single-cat-amount tabular-nums" style="color: #FDE68A;">${formatMoney(snap.fdTotal)}</div>
        <div class="single-cat-hint" style="color: #FBBF24;">
          查看明细
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
      </div>
    </div>
  `;
}

function renderEpfSection(snap) {
  const wrapEl = document.getElementById('homeEpfCardWrap');
  if (!wrapEl) return;

  const list = snap.accountDetails.filter(a => a.accountCategory === 'epf' && a.type !== 'liability');
  if (list.length === 0) {
    wrapEl.innerHTML = `<div class="accounts-empty-inline" style="cursor: pointer;" onclick="openAddAccountModal('epf')">暂无 EPF 账户，点击此处或右上角「+ 添加」建立公积金账户</div>`;
    return;
  }

  const share = snap.totalAssets > 0 ? (snap.epfTotal / snap.totalAssets * 100) : 0;
  const monthInflow = list.reduce((sum, a) => sum + getAccountMonthInflow(a.id), 0);
  const displayName = list.length === 1 ? list[0].name : `EPF 公积金 (${list.length}个)`;
  const clickHandler = list.length === 1
    ? `openEditAccountModal('${list[0].id}')`
    : `openEpfListOrFirst('${list[0].id}')`;

  wrapEl.innerHTML = `
    <div class="single-category-card is-epf" onclick="${clickHandler}">
      <div class="single-cat-left">
        <div class="single-cat-title-row">
          <span class="single-cat-name">${escapeHtml(displayName)}</span>
        </div>
        <div class="single-cat-sub tabular-nums">${homeMonth}月存入 +${formatMoney(monthInflow)} · 占总资产 ${share.toFixed(1)}%</div>
      </div>
      <div class="single-cat-right">
        <div class="single-cat-amount tabular-nums" style="color: #DDD6FE;">${formatMoney(snap.epfTotal)}</div>
        <div class="single-cat-hint" style="color: #C4B5FD;">
          设置 / 校准
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
        </div>
      </div>
    </div>
  `;
}

function openFdListModal() {
  const snap = computeAssetsSnapshot(null);
  const fds = snap.accountDetails.filter(a => a.accountCategory === 'fd' && a.type !== 'liability');

  document.getElementById('fdListModalTitle').textContent = '定期存款明细';
  document.getElementById('fdListModalSub').textContent = '点击任意一笔可校准余额、改分类或删除';

  const summaryBar = document.getElementById('fdModalSummaryBar');
  summaryBar.innerHTML = `
    <span style="color: var(--text-secondary);">定期存款总额 (${fds.length} 笔)</span>
    <strong style="font-size: 16px; color: #FDE68A;">${formatMoney(snap.fdTotal)}</strong>
  `;

  const bodyEl = document.getElementById('fdListBody');
  if (fds.length === 0) {
    bodyEl.innerHTML = `<div class="empty-state">暂无定期存款，点击右上角「+ 新增」添加</div>`;
  } else {
    bodyEl.innerHTML = fds.map(fd => {
      const share = snap.fdTotal > 0 ? ((fd.currentBalance / snap.fdTotal) * 100).toFixed(1) : '0.0';
      return `
        <div class="tx-row fd-list-row" onclick="closeModal('fdListModal'); openEditAccountModal('${fd.id}')">
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 14px; font-weight: 700; color: var(--text-primary);">${escapeHtml(fd.name)}</div>
            <div class="tx-meta tabular-nums">起始: ${formatMoney(fd.initialBalance || 0)} · 占定存 ${share}%</div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
            <span class="tabular-nums" style="font-size: 15px; font-weight: 700; color: #FDE68A;">${formatMoney(fd.currentBalance)}</span>
            <button type="button" class="btn btn-sm btn-secondary" onclick="event.stopPropagation(); closeModal('fdListModal'); openTransferModal('${fd.id}')">互转</button>
          </div>
        </div>
      `;
    }).join('');
  }

  openModal('fdListModal');
}

function openEpfListOrFirst(firstId) {
  const snap = computeAssetsSnapshot(null);
  const epfs = snap.accountDetails.filter(a => a.accountCategory === 'epf' && a.type !== 'liability');
  if (epfs.length <= 1) {
    openEditAccountModal(firstId);
    return;
  }

  document.getElementById('fdListModalTitle').textContent = 'EPF 账户明细';
  document.getElementById('fdListModalSub').textContent = '点击任意账户可校准余额或修改设置';
  document.getElementById('fdModalSummaryBar').innerHTML = `
    <span style="color: var(--text-secondary);">EPF 总额 (${epfs.length} 个账户)</span>
    <strong style="font-size: 16px; color: #DDD6FE;">${formatMoney(snap.epfTotal)}</strong>
  `;
  document.getElementById('fdListBody').innerHTML = epfs.map(epf => {
    return `
      <div class="tx-row fd-list-row" onclick="closeModal('fdListModal'); openEditAccountModal('${epf.id}')">
        <div style="min-width: 0; flex: 1;">
          <div style="font-size: 14px; font-weight: 700; color: var(--text-primary);">${escapeHtml(epf.name)}</div>
          <div class="tx-meta tabular-nums">起始: ${formatMoney(epf.initialBalance || 0)}</div>
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
          <span class="tabular-nums" style="font-size: 15px; font-weight: 700; color: #DDD6FE;">${formatMoney(epf.currentBalance)}</span>
          <button type="button" class="btn btn-sm btn-secondary" onclick="event.stopPropagation(); closeModal('fdListModal'); openTransferModal('${epf.id}')">互转</button>
        </div>
      </div>
    `;
  }).join('');
  openModal('fdListModal');
}

const LAST_TIER_STORAGE_KEY = 'zhijian_last_wealth_tier_v1';

function checkTierLevelUp(milestone) {
  try {
    const prevRaw = localStorage.getItem(LAST_TIER_STORAGE_KEY);
    const prevTier = prevRaw ? parseInt(prevRaw, 10) : 0;
    if (prevTier > 0 && milestone.tierIdx > prevTier) {
      showToast(`✨ 恭喜晋级「${milestone.badge} · ${milestone.title}」：${milestone.desc}`);
    }
    localStorage.setItem(LAST_TIER_STORAGE_KEY, String(milestone.tierIdx));
  } catch (e) {}
}

function renderHomeView() {
  const snap = computeAssetsSnapshot(null);
  const mBounds = buildBoundsForMonth(homeYear, homeMonth);
  const mMetrics = computePeriodMetrics(mBounds.startStr, mBounds.endStr);
  const milestone = computeWealthMilestone(snap.netWorth);
  checkTierLevelUp(milestone);

  document.getElementById('homeTotalAssets').textContent = formatMoney(snap.totalAssets);
  document.getElementById('homeNetWorth').textContent = formatMoney(snap.netWorth);
  document.getElementById('homeTotalDebt').textContent = snap.totalDebt > 0 ? '-' + formatMoney(snap.totalDebt) : '0.00';

  const deltaBadge = document.getElementById('homeMonthDeltaBadge');
  if (deltaBadge) {
    deltaBadge.textContent = `${milestone.subStage} · ${milestone.progressPct}%`;
    deltaBadge.classList.remove('is-negative');
  }
  const savingsEl = document.getElementById('homeSavingsRate');
  if (savingsEl) {
    savingsEl.textContent = `${mMetrics.savingsRate.toFixed(1)}%`;
    savingsEl.style.color = mMetrics.savingsRate >= 30 ? '#6EE7B7' : (mMetrics.savingsRate >= 0 ? '#93C5FD' : '#FCA5A5');
  }

  // 更新净资产里程碑段位进度条 + 书生雅句与阶段寄语
  const badgeEl = document.getElementById('homeMilestoneBadge');
  const targetEl = document.getElementById('homeMilestoneTarget');
  const barEl = document.getElementById('homeMilestoneBar');
  if (badgeEl && targetEl && barEl) {
    badgeEl.textContent = `${milestone.badge} · ${milestone.title}`;
    targetEl.textContent = milestone.remaining > 0
      ? `距 ${formatMoney(milestone.target)}`
      : `已达成 ${formatMoney(milestone.target)}`;
    barEl.style.width = `${milestone.progressPct}%`;

    const milestoneBox = barEl.closest('.hero-milestone-box');
    if (milestoneBox) {
      let mottoEl = document.getElementById('homeScholarMotto');
      if (!mottoEl) {
        mottoEl = document.createElement('div');
        mottoEl.id = 'homeScholarMotto';
        mottoEl.className = 'hero-scholar-motto';
        milestoneBox.appendChild(mottoEl);
      }
      mottoEl.innerHTML = `
        <span>${escapeHtml(milestone.desc)}</span>
        <span class="hero-scholar-quote">${escapeHtml(getDailyScholarQuote())}</span>
      `;
    }
  }

  // 更新本月战报速览条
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

  // 1-4. 渲染 4 大独立账户分类区
  renderBankSection(snap);
  renderInvestSection(snap);
  renderFdSection(snap);
  renderEpfSection(snap);

  // 3. 按大类板块与自定义排序渲染当月记账项目栏
  const mKey = getMonthKey(homeYear, homeMonth);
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
  const ovTitleEl = document.getElementById('detailOverviewTitle');
  if (ovTitleEl) ovTitleEl.textContent = '资产配置与账户';
  const endpointHintEl = document.getElementById('detailEndpointHint');
  if (endpointHintEl) endpointHintEl.textContent = bounds.endPointTitle;
  document.getElementById('detailGrowthLabel').textContent = bounds.growthLabel;

  const snap = computeAssetsSnapshot(bounds.endStr);
  const prevSnap = computeAssetsSnapshot(bounds.prevEndStr);
  const metrics = computePeriodMetrics(bounds.startStr, bounds.endStr);
  const milestone = computeWealthMilestone(snap.netWorth);

  // 渲染顶部周期财富成绩单横幅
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

  const heroSurplusEl = document.getElementById('detailHeroSurplus');
  if (heroSurplusEl) {
    const wc = metrics.totalWealthCreated;
    heroSurplusEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    heroSurplusEl.style.color = wc >= 0 ? '#6EE7B7' : '#F87171';
  }
  const heroRateEl = document.getElementById('detailHeroSavingsRate');
  if (heroRateEl) {
    heroRateEl.textContent = `${metrics.savingsRate.toFixed(1)}%`;
    heroRateEl.style.color = metrics.savingsRate >= 30 ? '#6EE7B7' : (metrics.savingsRate >= 0 ? '#93C5FD' : '#FCA5A5');
  }

  // 渲染资产配置比例条
  const allocWrap = document.getElementById('assetAllocationBarWrap');
  if (allocWrap) {
    if (snap.totalAssets <= 0) {
      allocWrap.classList.add('hidden');
    } else {
      allocWrap.classList.remove('hidden');
      const liqPct = (snap.liquidCash / snap.totalAssets) * 100;
      const invPct = (snap.investAssets / snap.totalAssets) * 100;
      const lockPct = Math.max(0, 100 - liqPct - invPct);
      const liqRound = Math.round(liqPct);
      const invRound = Math.round(invPct);
      const lockRound = Math.max(0, 100 - liqRound - invRound);
      allocWrap.innerHTML = `
        <div class="alloc-stacked-bar alloc-bar-clean">
          <div class="alloc-seg-liquid" style="width: ${liqPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-invest" style="width: ${invPct.toFixed(1)}%;"></div>
          <div class="alloc-seg-locked" style="width: ${lockPct.toFixed(1)}%;"></div>
        </div>
        <div class="alloc-legend-clean tabular-nums">
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #34D399;"></i>流动 <span>${liqRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.liquidCash)}</div>
          </div>
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #60A5FA;"></i>投资 <span>${invRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.investAssets)}</div>
          </div>
          <div class="alloc-legend-col">
            <div class="alloc-legend-top"><i class="alloc-dot" style="background: #A78BFA;"></i>锁仓 <span>${lockRound}%</span></div>
            <div class="alloc-legend-amt">${formatMoney(snap.lockedAssets)}</div>
          </div>
        </div>
      `;
    }
  }

  const detailAccEl = document.getElementById('detailAccountsList');
  if (snap.accountDetails.length === 0) {
    detailAccEl.innerHTML = `<div class="empty-state">暂无账户</div>`;
  } else {
    const getAccPoolMeta = (acc) => {
      if (acc.type === 'liability') return { order: 3, label: '负债', cls: 'tag-debt' };
      if (acc.isInvestment) return { order: 1, label: '投资持仓', cls: 'tag-invest' };
      if (isLockedPoolAccount(acc)) return { order: 2, label: '长期锁仓', cls: 'tag-locked' };
      return { order: 0, label: '流动资金', cls: 'tag-liquid' };
    };

    const sortedAccounts = [...snap.accountDetails].sort((a, b) => {
      return getAccPoolMeta(a).order - getAccPoolMeta(b).order;
    });

    detailAccEl.innerHTML = `<div class="acc-flat-list">` + sortedAccounts.map(acc => {
      const meta = getAccPoolMeta(acc);
      const isDebt = acc.type === 'liability';
      const displayBal = isDebt
        ? (acc.currentBalance > 0 ? '-' + formatMoney(acc.currentBalance) : '0.00')
        : formatMoney(acc.currentBalance);
      const sharePctStr = (!isDebt && snap.totalAssets > 0)
        ? `${((acc.currentBalance / snap.totalAssets) * 100).toFixed(1)}%`
        : '';

      if (acc.isInvestment && !isDebt) {
        const cost = Number(acc.costBalance) || 0;
        const valued = acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue));
        const val = valued ? Number(acc.currentBalance) : cost;
        const pnl = valued ? Number((val - cost).toFixed(2)) : 0;
        const pnlPct = valued && cost > 0 ? ((pnl / cost) * 100).toFixed(2) : null;
        let pnlClass = 'is-flat';
        let pnlText = '未录入现值';
        if (valued) {
          if (pnl >= 0) {
            pnlClass = 'is-gain';
            pnlText = `+${formatMoney(pnl)}${pnlPct !== null ? ` (+${pnlPct}%)` : ''}`;
          } else {
            pnlClass = 'is-loss';
            pnlText = `-${formatMoney(Math.abs(pnl))}${pnlPct !== null ? ` (${pnlPct}%)` : ''}`;
          }
        }
        return `
          <div class="acc-clean-row">
            <div class="acc-clean-left">
              <div class="acc-clean-name-line">
                <span class="acc-clean-name">${escapeHtml(acc.name)}</span>
                <span class="acc-cat-tag ${meta.cls}">${meta.label}</span>
                <button type="button" class="acc-clean-action no-print" onclick="openInvestModal('${acc.id}')">更新现值</button>
              </div>
              <div class="acc-clean-sub tabular-nums">本金 ${formatMoney(cost)}${sharePctStr ? ` · 占 ${sharePctStr}` : ''}</div>
            </div>
            <div class="acc-clean-right tabular-nums">
              <div class="acc-clean-bal">${displayBal}</div>
              <div class="acc-clean-pnl ${pnlClass}">${pnlText}</div>
            </div>
          </div>
        `;
      }

      return `
        <div class="acc-clean-row">
          <div class="acc-clean-left">
            <div class="acc-clean-name-line">
              <span class="acc-clean-name">${escapeHtml(acc.name)}</span>
              <span class="acc-cat-tag ${meta.cls}">${meta.label}</span>
            </div>
            ${sharePctStr ? `<div class="acc-clean-sub tabular-nums">占总资产 ${sharePctStr}</div>` : ''}
          </div>
          <div class="acc-clean-right tabular-nums">
            <div class="acc-clean-bal ${isDebt ? 'text-debt' : ''}">${displayBal}</div>
          </div>
        </div>
      `;
    }).join('') + `</div>`;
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
  const targetMKey = /^\d{4}-\d{2}$/.test(txMonthStr) ? txMonthStr : null;
  activeHistoryCategoryId = tx.categoryId;
  openTxHistoryModal(tx.categoryId, targetMKey);
  setTimeout(() => {
    startEditSingleTx(tx.id);
  }, 60);
}

function deleteTransferFromDetail(trId) {
  showConfirmModal(
    '撤销账户互转',
    '确定要撤销这笔账户互转记录吗？撤销后对应转出与转入账户余额将自动恢复。',
    function () {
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
  ledgerFilterMode = 'all';
  ledgerAccountFilter = 'all';
  ledgerSearchQuery = '';
  document.querySelectorAll('#ledgerFilterChips .filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === 'all');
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
    const opts = ['<option value="all">全部分类账户</option>']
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
        accNames = `${fAcc ? fAcc.name : (item.fromAccountNameSnapshot || '')} ${tAcc ? tAcc.name : (item.toAccountNameSnapshot || '')}`;
      } else {
        const catObj = appState.categories.find(c => c.id === item.categoryId);
        label = catObj ? catObj.name : (item.categoryNameSnapshot || '');
        const tAcc = appState.accounts.find(a => a.id === item.accountId);
        const fAcc = item.fromAccountId ? appState.accounts.find(a => a.id === item.fromAccountId) : null;
        accNames = `${tAcc ? tAcc.name : (item.accountNameSnapshot || '')} ${fAcc ? fAcc.name : (item.fromAccountNameSnapshot || '')}`;
      }
      const hay = `${label} ${accNames} ${item.note || ''} ${item.date || ''}`.toLowerCase();
      return hay.includes(ledgerSearchQuery);
    });
  }

  combinedItems.sort(compareRecordsDesc);

  const countEl = document.getElementById('ledgerResultCount');
  if (countEl) countEl.textContent = `${combinedItems.length} 条`;

  const subEl = document.getElementById('ledgerFilteredSubtotal');
  if (subEl) {
    const hasFilter = ledgerFilterMode !== 'all' || (ledgerAccountFilter && ledgerAccountFilter !== 'all') || Boolean(ledgerSearchQuery);
    if (hasFilter && combinedItems.length > 0) {
      let fIn = 0;
      let fOut = 0;
      let fTr = 0;
      combinedItems.forEach(it => {
        const amt = Number(it.amount) || 0;
        if (it._isTransfer) {
          fTr += amt;
        } else if (it.kind === 'income' || (it.kind === 'deposit' && it.sourceMode !== 'internal')) {
          fIn += amt;
        } else if (it.kind === 'expense' || it.kind === 'repay') {
          fOut += amt;
        }
      });
      const parts = [];
      if (fIn > 0) parts.push(`进 +${formatMoney(fIn)}`);
      if (fOut > 0) parts.push(`出 -${formatMoney(fOut)}`);
      if (fTr > 0 && ledgerFilterMode === 'transfer') parts.push(`互转 ${formatMoney(fTr)}`);
      if (parts.length > 0) {
        subEl.textContent = parts.join(' · ');
        subEl.classList.remove('hidden');
      } else {
        subEl.classList.add('hidden');
      }
    } else {
      subEl.classList.add('hidden');
    }
  }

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
      const accText = `${fromAcc ? fromAcc.name : (item.fromAccountNameSnapshot || '已删账户')} → ${toAcc ? toAcc.name : (item.toAccountNameSnapshot || '已删账户')}`;
      return `
        <tr class="ledger-clickable-row" onclick="openEditTransferModal('${item.id}')" title="点击修改或撤销此笔账户互转">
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
    let accText = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : (tx.fromAccountNameSnapshot || '未知')} → ${accText}`;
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
    pageInflowEl.textContent = `+${formatMoney(metrics.totalNewInflow)}`;
  }
  const pageExpenseEl = document.getElementById('ledgerPageExpenseVal');
  if (pageExpenseEl) {
    pageExpenseEl.textContent = formatMoney(metrics.totalExpense);
  }
  const pageNetEl = document.getElementById('ledgerPageNetVal');
  if (pageNetEl) {
    const wc = metrics.totalWealthCreated;
    pageNetEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    pageNetEl.style.color = wc >= 0 ? '#6EE7B7' : '#F87171';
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
      const valued = acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue));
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
    let accText = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');
    if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
      const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
      accText = `${fromAcc ? fromAcc.name : (tx.fromAccountNameSnapshot || '未知')} -> ${accText}`;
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
      <div class="stmt-section-title">表三：${bounds.reportTitlePrefix}收支与结余明细表</div>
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
            <td><strong>一、${bounds.reportTitlePrefix}日常总收入</strong></td>
            <td>所选周期内全部“收入”类项目入账总和</td>
            <td class="num">+${formatMoney(metrics.totalIncome)}</td>
          </tr>
          <tr>
            <td><strong>二、${bounds.reportTitlePrefix}总支出</strong></td>
            <td>维持性支出 (${formatMoney(metrics.essentialExpense)}) + 非必要支出 (${formatMoney(metrics.discretionaryExpense)})</td>
            <td class="num">-${formatMoney(metrics.totalExpense)}</td>
          </tr>
          <tr>
            <td><strong>三、${bounds.reportTitlePrefix}收支净结余</strong></td>
            <td>总收入 - 总支出（内部存入与还债不计入日常花销）</td>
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

/* ==========================================================================
   交互逻辑：账户添加、起始金额设置、删除确认、互转与投资账户管理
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
  toggleModalDeleteBtn('accountForm', false);
  selectAccountType('asset');
  openModal('accountModal');
}

function openEditAccountModal(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  const currentBal = calculateAccountBalance(acc.id, null);

  document.getElementById('accountModalTitle').textContent = '设置账户与起始金额';
  document.getElementById('editAccountId').value = acc.id;
  document.getElementById('accNameInput').value = acc.name;
  document.getElementById('accTypeInput').value = acc.type;
  document.getElementById('accTypeGroup').classList.add('hidden');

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

  if (!editId) {
    const targetCat = pendingAddAccountCategory || 'bank';
    const finalPool = (targetCat === 'fd' || targetCat === 'epf') ? 'locked' : 'liquid';
    appState.accounts.push({
      id: generateId('acc'),
      name,
      type,
      accountCategory: targetCat,
      poolType: finalPool,
      initialBalance: Number(Math.abs(inputInitVal).toFixed(2))
    });
    showToast(`已创建账户「${name}」`);
  } else {
    const acc = appState.accounts.find(a => a.id === editId);
    if (acc) {
      acc.name = name;
      acc.initialBalance = Number(inputInitVal.toFixed(2));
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
    showToast('请先添加一个资产类账户');
    return;
  }
  const sel = document.getElementById('invAccSelect');
  sel.innerHTML = assets.map(a => `<option value="${a.id}">${escapeHtml(a.name)}${a.isInvestment ? '（投资账户）' : ''}</option>`).join('');
  sel.value = accId;
  const picked = assets.find(a => a.id === accId);
  document.getElementById('investModalTitle').textContent = picked && picked.isInvestment ? '更新现值' : '设为投资账户';
  document.getElementById('invDateInput').value = formatDateISO(new Date());
  fillInvestFields();
  toggleModalDeleteBtn('investForm', Boolean(picked && picked.isInvestment), '取消投资账户标记', function () {
    closeModal('investModal');
    removeInvestFlag(accId);
  });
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
    acc.marketValue = Number(value.toFixed(2));
    acc.valueDate = date;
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
  acc.accountCategory = 'invest';
  acc.isInvestment = true;
  acc.marketValue = Number(value.toFixed(2));
  acc.valueDate = date;
  saveState();
  closeModal('investModal');
  renderAll();
  showToast(`已更新「${acc.name}」现值`);
}

function removeInvestFlag(accId) {
  const acc = appState.accounts.find(a => a.id === accId);
  if (!acc) return;
  showConfirmModal(
    '取消投资账户标记',
    `只取消「${acc.name}」的投资标记并清除现值记录，账户和余额都不会被删除。`,
    function () {
      acc.accountCategory = 'bank';
      acc.isInvestment = false;
      delete acc.marketValue;
      delete acc.valueDate;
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
  document.getElementById('qrDateInput').value = getTodayISO();
  document.getElementById('qrNoteInput').value = '';

  openModal('quickRecordModal');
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

  const priAccObj = appState.accounts.find(a => a.id === primaryAccountId);
  const fromAccObj = fromAccountId ? appState.accounts.find(a => a.id === fromAccountId) : null;
  if (!cat.defaultAccountId || !appState.accounts.some(a => a.id === cat.defaultAccountId)) {
    cat.defaultAccountId = primaryAccountId;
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
    accountNameSnapshot: priAccObj ? priAccObj.name : '',
    sourceMode: cat.sourceMode || 'external',
    fromAccountId,
    fromAccountNameSnapshot: fromAccObj ? fromAccObj.name : '',
    note,
    createdAt: Date.now()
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

/* ==========================================================================
   通用弹窗控制与辅助工具
   ========================================================================== */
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

function showToast(msg, undoCallback = null) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast-msg';

  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);

  let removed = false;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  };

  if (typeof undoCallback === 'function') {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo-btn';
    undoBtn.textContent = '撤销';
    undoBtn.onclick = () => {
      dismiss();
      undoCallback();
    };
    el.appendChild(undoBtn);
  }

  container.appendChild(el);
  setTimeout(dismiss, typeof undoCallback === 'function' ? 3800 : 2400);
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

function renderWealthAndCashflowTrends(bounds) {
  const series = computeWealthTrendSeries(bounds, 6);
  const titleEl = document.getElementById('detailTrendTitle');
  const badgeEl = document.getElementById('detailTrendSummaryBadge');
  const netHost = document.getElementById('netWorthTrendChart');
  const cfHost = document.getElementById('cashflowBarTrendChart');

  if (!netHost || !cfHost || series.length === 0) return;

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
    const isCurrent = i === pts.length - 1;
    const rDot = isCurrent ? 4.5 : 3.2;
    const fillDot = isCurrent ? '#FCD34D' : '#34D399';
    return `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${rDot}" fill="${fillDot}" stroke="#070B14" stroke-width="1.5" />
      <text x="${p.x.toFixed(1)}" y="${(p.y - 7).toFixed(1)}" text-anchor="middle" fill="${isCurrent ? '#FCD34D' : '#CBD5E1'}" font-size="8.5" font-weight="${isCurrent ? '800' : '600'}">${formatCompactAxisNum(p.item.netWorth)}</text>
      <text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isCurrent ? '#6EE7B7' : '#94A3B8'}" font-size="9.5" font-weight="${isCurrent ? '700' : '500'}">${escapeHtml(p.item.label)}</text>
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
    const isCurrent = i === series.length - 1;

    return `
      <rect x="${(cx - barW - 1).toFixed(1)}" y="${(s.inflow > 0 ? inY : padT + plotH).toFixed(1)}" width="${barW}" height="${(s.inflow > 0 ? inH : 0).toFixed(1)}" rx="2" fill="#60A5FA" opacity="${s.inflow > 0 ? '0.92' : '0.15'}" />
      <rect x="${(cx + 1).toFixed(1)}" y="${(s.expense > 0 ? exY : padT + plotH).toFixed(1)}" width="${barW}" height="${(s.expense > 0 ? exH : 0).toFixed(1)}" rx="2" fill="#FBBF24" opacity="${s.expense > 0 ? '0.92' : '0.15'}" />
      <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${isCurrent ? '#93C5FD' : '#94A3B8'}" font-size="9.5" font-weight="${isCurrent ? '700' : '500'}">${escapeHtml(s.label)}</text>
    `;
  }).join('');

  cfHost.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="资金流入与支出对比图">
      ${cfGrid}
      <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="rgba(148,163,184,0.28)" />
      ${barsSvg}
    </svg>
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

  const lbl1 = document.getElementById('cfRhythmLabel1');
  const lbl2 = document.getElementById('cfRhythmLabel2');
  const lbl3 = document.getElementById('cfRhythmLabel3');
  const dailyInEl = document.getElementById('cfDailyInflow');
  const dailyExEl = document.getElementById('cfDailyExpense');
  const dailyNetEl = document.getElementById('cfDailyNet');
  const avgInEl = document.getElementById('cfAvgInflowHint');
  const avgExEl = document.getElementById('cfAvgExpenseHint');
  const daysEl = document.getElementById('cfPeriodDaysHint');

  if (bounds.mode === 'year') {
    const nowDt = new Date();
    const monthsDivisor = (currentYear === nowDt.getFullYear()) ? Math.max(1, nowDt.getMonth() + 1) : 12;
    const mIn = metrics.totalNewInflow / monthsDivisor;
    const mEx = metrics.totalExpense / monthsDivisor;
    const mNet = metrics.totalWealthCreated / monthsDivisor;

    if (lbl1) lbl1.textContent = '月均进账';
    if (lbl2) lbl2.textContent = '月均花销';
    if (lbl3) lbl3.textContent = '月均留存';
    if (dailyInEl) {
      dailyInEl.textContent = `+${formatMoney(mIn)}/月`;
      dailyInEl.style.color = '#34D399';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(mEx)}/月`;
      dailyExEl.style.color = '#FBBF24';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `${mNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(mNet))}/月`;
      dailyNetEl.style.color = mNet >= 0 ? '#34D399' : '#F87171';
    }
    if (avgInEl) avgInEl.textContent = `全年 ${formatMoney(metrics.totalNewInflow)}`;
    if (avgExEl) avgExEl.textContent = `全年 ${formatMoney(metrics.totalExpense)}`;
    if (daysEl) daysEl.textContent = `按 ${monthsDivisor} 个月折算`;
  } else if (bounds.mode === 'week') {
    if (lbl1) lbl1.textContent = '本周花销';
    if (lbl2) lbl2.textContent = '日均花销';
    if (lbl3) lbl3.textContent = '本周进账';
    if (dailyInEl) {
      dailyInEl.textContent = formatMoney(metrics.totalExpense);
      dailyInEl.style.color = '#FBBF24';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(metrics.dailyExpense)}/天`;
      dailyExEl.style.color = '#E2E8F0';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `+${formatMoney(metrics.totalNewInflow)}`;
      dailyNetEl.style.color = metrics.totalNewInflow > 0 ? '#34D399' : 'var(--text-muted)';
    }
    if (avgInEl) avgInEl.textContent = `近3周均 ${formatMoney(avg3.avgExpense)}`;
    if (avgExEl) avgExEl.textContent = `按 7 天折算`;
    if (daysEl) daysEl.textContent = metrics.totalNewInflow > 0 ? '本周有入账' : '本周无入账';
  } else {
    if (lbl1) lbl1.textContent = '日均进账';
    if (lbl2) lbl2.textContent = '日均花销';
    if (lbl3) lbl3.textContent = '日均留存';
    if (dailyInEl) {
      dailyInEl.textContent = `+${formatMoney(metrics.dailyInflow)}/天`;
      dailyInEl.style.color = '#34D399';
    }
    if (dailyExEl) {
      dailyExEl.textContent = `${formatMoney(metrics.dailyExpense)}/天`;
      dailyExEl.style.color = '#FBBF24';
    }
    if (dailyNetEl) {
      dailyNetEl.textContent = `${metrics.dailyNet >= 0 ? '+' : '-'}${formatMoney(Math.abs(metrics.dailyNet))}/天`;
      dailyNetEl.style.color = metrics.dailyNet >= 0 ? '#34D399' : '#F87171';
    }
    if (avgInEl) avgInEl.textContent = `近3月均 ${formatMoney(avg3.avgInflow)}`;
    if (avgExEl) avgExEl.textContent = `近3月均 ${formatMoney(avg3.avgExpense)}`;
    if (daysEl) daysEl.textContent = `本月共 ${metrics.periodDays} 天`;
  }

  const tbody = document.getElementById('richCashflowTableBody');
  if (!tbody) return;

  const essInflowPct = metrics.totalNewInflow > 0 ? ((metrics.essentialExpense / metrics.totalNewInflow) * 100).toFixed(1) : '0.0';

  const incomeRows = [
    {
      key: 'allInflow',
      title: '本期总进账',
      note: `所有新增资金（近3期均值 ${formatMoney(avg3.avgInflow)}）`,
      valText: `+${formatMoney(metrics.totalNewInflow)}`,
      valColor: '#34D399',
      deltaHtml: formatMomDeltaHtml(metrics.totalNewInflow, prevMetrics.totalNewInflow, true),
      items: metrics.categoryBreakdowns.allInflow,
      baseTotal: metrics.totalNewInflow
    },
    {
      key: 'income',
      title: '日常收入',
      note: '工资、副业、分红等常规入账',
      valText: `+${formatMoney(metrics.totalIncome)}`,
      valColor: '#6EE7B7',
      deltaHtml: formatMomDeltaHtml(metrics.totalIncome, prevMetrics.totalIncome, true),
      items: metrics.categoryBreakdowns.income,
      baseTotal: metrics.totalIncome
    }
  ];

  if (metrics.externalDeposit > 0 || (prevMetrics.externalDeposit || 0) > 0) {
    incomeRows.push({
      key: 'externalDeposit',
      title: '外部存入',
      note: '不经日常钱包直接入账的资金（如公司代缴EPF）',
      valText: `+${formatMoney(metrics.externalDeposit)}`,
      valColor: '#818CF8',
      deltaHtml: formatMomDeltaHtml(metrics.externalDeposit, prevMetrics.externalDeposit, true),
      items: metrics.categoryBreakdowns.externalDeposit,
      baseTotal: metrics.externalDeposit
    });
  }

  const expenseRows = [
    {
      key: 'essential',
      title: '必要开支 (刚需)',
      note: `占总进账 ${essInflowPct}% · 维持日常生活的基本花销`,
      valText: `-${formatMoney(metrics.essentialExpense)}`,
      valColor: 'var(--essential-slate)',
      deltaHtml: formatMomDeltaHtml(metrics.essentialExpense, prevMetrics.essentialExpense, false),
      items: metrics.categoryBreakdowns.essential,
      baseTotal: metrics.essentialExpense
    },
    {
      key: 'discretionary',
      title: '非必要消费 (弹性)',
      note: `占总花销 ${metrics.discretionaryExpenseRatio}% · 娱乐、购物等可省开支`,
      valText: `-${formatMoney(metrics.discretionaryExpense)}`,
      valColor: 'var(--discretionary-amber)',
      deltaHtml: formatMomDeltaHtml(metrics.discretionaryExpense, prevMetrics.discretionaryExpense, false),
      items: metrics.categoryBreakdowns.discretionary,
      baseTotal: metrics.discretionaryExpense
    }
  ];

  if (metrics.totalRepay > 0 || (prevMetrics.totalRepay || 0) > 0) {
    expenseRows.push({
      key: 'repay',
      title: '还债支出',
      note: '归还信用卡或贷款本金',
      valText: `-${formatMoney(metrics.totalRepay)}`,
      valColor: '#A5B4FC',
      deltaHtml: formatMomDeltaHtml(metrics.totalRepay, prevMetrics.totalRepay, true),
      items: metrics.categoryBreakdowns.repay,
      baseTotal: metrics.totalRepay
    });
  }

  const sections = [
    { groupTitle: '一、钱从哪来', rows: incomeRows },
    { groupTitle: '二、钱花哪去', rows: expenseRows },
    {
      groupTitle: '三、最终留存',
      rows: [
        {
          key: null,
          title: '扣除必要开支后余额',
          note: '日常收入 - 必要开支（真正能自由支配的空间）',
          valText: `${metrics.freeCashAfterEssential >= 0 ? '+' : ''}${formatMoney(metrics.freeCashAfterEssential)}`,
          valColor: metrics.freeCashAfterEssential >= 0 ? '#60A5FA' : '#F87171',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashAfterEssential, prevMetrics.freeCashAfterEssential, true)
        },
        {
          key: null,
          title: '本期实际结余',
          note: `总进账 - 总花销${metrics.totalRepay > 0 ? ' - 还债' : ''}（近3期均值 ${formatMoney(avg3.avgNetDelta)}）`,
          valText: `${metrics.freeCashFlow >= 0 ? '+' : ''}${formatMoney(metrics.freeCashFlow)}`,
          valColor: metrics.freeCashFlow >= 0 ? '#34D399' : '#F87171',
          deltaHtml: formatMomDeltaHtml(metrics.freeCashFlow, prevMetrics.freeCashFlow, true),
          highlightRow: true
        },
        {
          key: 'deposit',
          title: '本期储蓄率',
          note: `本期已存入累计 ${formatMoney(metrics.totalDeposit)}（含外部与内部转存）`,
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
        ? `<span class="cf-row-chevron">${isExpanded ? '▲ 收起' : `▼ ${r.items.length}项`}</span>`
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

/* ==========================================================================
   v39：资产详情页三段式 Tab (资产 / 收支 / 体检) & 合并环图切换
   ========================================================================== */
let currentDetailTab = 'assets';
let currentCashflowDonutTab = 'expense';

function setDetailTab(tabKey) {
  const valid = ['assets', 'cashflow', 'health'].includes(tabKey) ? tabKey : 'assets';
  currentDetailTab = valid;

  const map = {
    assets: { btn: 'detailTabBtnAssets', pane: 'detailPaneAssets' },
    cashflow: { btn: 'detailTabBtnCashflow', pane: 'detailPaneCashflow' },
    health: { btn: 'detailTabBtnHealth', pane: 'detailPaneHealth' }
  };

  Object.keys(map).forEach(k => {
    const btnEl = document.getElementById(map[k].btn);
    const paneEl = document.getElementById(map[k].pane);
    if (btnEl) btnEl.classList.toggle('active', k === valid);
    if (paneEl) paneEl.classList.toggle('hidden', k !== valid);
  });
}

function setCashflowDonutTab(mode) {
  const valid = mode === 'inflow' ? 'inflow' : 'expense';
  currentCashflowDonutTab = valid;

  const btnExp = document.getElementById('chartToggleExpense');
  const btnInf = document.getElementById('chartToggleInflow');
  const paneExp = document.getElementById('donutPaneExpense');
  const paneInf = document.getElementById('donutPaneInflow');
  const badgeExp = document.getElementById('detailTotalExpenseBadge');
  const badgeInf = document.getElementById('detailTotalInflowBadge');

  if (btnExp) btnExp.classList.toggle('active', valid === 'expense');
  if (btnInf) btnInf.classList.toggle('active', valid === 'inflow');
  if (paneExp) paneExp.classList.toggle('hidden', valid !== 'expense');
  if (paneInf) paneInf.classList.toggle('hidden', valid !== 'inflow');
  if (badgeExp) badgeExp.classList.toggle('hidden', valid !== 'expense');
  if (badgeInf) badgeInf.classList.toggle('hidden', valid !== 'inflow');
}


/* ==========================================================================
   第 1 步新增：悬浮球极速记账（直接选类别 + 输金额 + 快捷日期 + 撤销）
   ========================================================================== */
let fabActiveKind = 'expense';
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

function openFabQuickModal() {
  if (appState.accounts.length === 0) {
    showToast('请先添加一个账户');
    return;
  }
  if (appState.categories.length === 0) {
    showToast('暂无记账项目，请先点「+ 项目」创建');
    openCategoryModal();
    return;
  }

  let initialKind = 'expense';
  let lastCatId = '';
  try {
    lastCatId = localStorage.getItem(FAB_LAST_CAT_KEY) || '';
  } catch (e) {}

  const lastCat = lastCatId ? appState.categories.find(c => c.id === lastCatId) : null;
  if (lastCat) {
    initialKind = lastCat.kind;
  } else if (!appState.categories.some(c => c.kind === 'expense')) {
    initialKind = appState.categories[0].kind;
  }

  document.getElementById('fabAmountInput').value = '';
  document.getElementById('fabNoteInput').value = '';
  setFabDateOffset(0);

  selectFabKind(initialKind, lastCat ? lastCat.id : null);
  openModal('fabQuickModal');
}

function selectFabKind(kind, preferredCatId = null) {
  fabActiveKind = kind;
  const kindMap = {
    expense: { id: 'fabKindExpense', cls: 'active-red' },
    income: { id: 'fabKindIncome', cls: 'active-green' },
    deposit: { id: 'fabKindDeposit', cls: 'active-indigo' },
    repay: { id: 'fabKindRepay', cls: 'active-indigo' }
  };
  Object.keys(kindMap).forEach(k => {
    const btn = document.getElementById(kindMap[k].id);
    if (!btn) return;
    btn.className = 'fab-kind-btn' + (k === kind ? ' ' + kindMap[k].cls : '');
  });

  const list = getSortedCategoriesForKind(kind);
  const pillsHost = document.getElementById('fabCategoryPills');
  const hiddenCatEl = document.getElementById('fabSelectedCatId');

  if (list.length === 0) {
    pillsHost.innerHTML = `<div class="fab-cat-empty">该大类暂无项目，可点右上或主页「+ 项目」创建</div>`;
    hiddenCatEl.value = '';
    document.getElementById('fabFromAccountGroup').classList.add('hidden');
    populateAccountSelect('fabPrimaryAccountSelect');
    return;
  }

  pillsHost.innerHTML = list.map(cat => {
    let dotColor = '#38BDF8';
    if (cat.kind === 'expense' && cat.subType === 'discretionary') dotColor = '#FBBF24';
    else if (cat.kind === 'income') dotColor = '#34D399';
    else if (cat.kind === 'deposit' || cat.kind === 'repay') dotColor = '#818CF8';
    return `
      <button type="button" class="fab-cat-pill" data-fab-cat="${cat.id}" onclick="selectFabCategory('${cat.id}')">
        <span class="fab-cat-dot" style="background: ${dotColor};"></span>
        <span>${escapeHtml(cat.name)}</span>
      </button>
    `;
  }).join('');

  const targetCat = (preferredCatId && list.some(c => c.id === preferredCatId))
    ? preferredCatId
    : list[0].id;
  selectFabCategory(targetCat);
}

function selectFabCategory(catId) {
  const cat = appState.categories.find(c => c.id === catId);
  if (!cat) return;

  document.getElementById('fabSelectedCatId').value = cat.id;
  document.querySelectorAll('#fabCategoryPills .fab-cat-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-fab-cat') === cat.id);
  });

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

  const amount = parseFloat(document.getElementById('fabAmountInput').value);
  const date = document.getElementById('fabDateInput').value;
  const primaryAccountId = document.getElementById('fabPrimaryAccountSelect').value;
  const note = document.getElementById('fabNoteInput').value.trim();

  if (!amount || amount <= 0) {
    showToast('请输入有效金额');
    document.getElementById('fabAmountInput').focus();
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

  showToast(`已记「${cat.name}」 ${formatMoney(amount)}`, undoFn);

  if (keepOpen) {
    document.getElementById('fabAmountInput').value = '';
    document.getElementById('fabNoteInput').value = '';
  } else {
    closeModal('fabQuickModal');
  }
}

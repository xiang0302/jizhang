/* ==========================================================================
   ui-home.js — 主页视图渲染、4大账户区、排法切换、拖拽排序及全局通用 UI 工具
   ========================================================================== */
const CATEGORY_SECTIONS = [
  { kind: 'expense', title: '支出类', color: 'var(--debt-red)', sign: '-', empty: '暂无支出项目' },
  { kind: 'deposit', title: '存款', color: 'var(--deposit-indigo)', sign: '+', empty: '暂无存款项目' },
  { kind: 'income', title: '收入', color: '#34D399', sign: '+', empty: '暂无收入项目' },
  { kind: 'repay', title: '还债', color: 'var(--deposit-indigo)', sign: '-', empty: '', hideIfEmpty: true }
];


const THEME_MODE_KEY = 'zhijian_theme_mode';

function applyThemeMode(mode) {
  const valid = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', valid);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', valid === 'dark' ? '#131314' : '#F8F9FA');
  const sun = document.getElementById('themeIconSun');
  const moon = document.getElementById('themeIconMoon');
  if (sun && moon) {
    // Show moon icon in light mode (click to go dark), sun icon in dark mode (click to go light)
    sun.classList.toggle('hidden', valid === 'light');
    moon.classList.toggle('hidden', valid === 'dark');
  }
  try { localStorage.setItem(THEME_MODE_KEY, valid); } catch (e) {}
}

function toggleThemeMode() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyThemeMode(cur === 'dark' ? 'light' : 'dark');
}

const BUFFETT_QUOTES = [
  '第一条规则：永远不要亏钱。第二条规则：永远不要忘记第一条规则。',
  '风险来自于你不知道自己在做什么。',
  '价格是你付出的，价值是你得到的。',
  '只有退潮的时候，你才知道谁在裸泳。',
  '以合理的价格买入一家好公司，远比以便宜的价格买入一家平庸的公司好得多。',
  '投资必须是理性的。如果你不能理解它，就不要做。',
  '能力圈的大小并不重要，重要的是你要清楚自己的边界在哪里。',
  '不要把所有鸡蛋放在一个篮子里——但也不必多到照顾不过来；分散投资是对无知的保护。',
  '永远不要借钱去买你不理解的资产，也不要用你输不起的钱去冒险。',
  '我们宁愿大致正确，也不愿精确地错误。',
  '如果你不愿意持有一只股票十年，那就连十分钟也不要持有。',
  '复利就像滚雪球，最重要的是找到很湿的雪和很长的坡。',
  '时间是好公司的朋友，却是平庸公司的敌人。',
  '股票市场是一个把钱从没有耐心的人手里，转移到有耐心的人手里的工具。',
  '我最喜欢的持有期限是永远。',
  '投资不需要极高的智商，需要的是在别人冲动时保持克制的能力。',
  '伟大的投资机会很少出现；当天下掉金子时，要用桶去接，而不是用顶针。',
  '你不需要靠非常聪明的事情去赚大钱，只需一直做常识性的正确决定。',
  '在别人贪婪时恐惧，在别人恐惧时贪婪。',
  '坏消息是投资人最好的朋友，因为它让你有机会以折扣价买到未来的好资产。',
  '不要每天盯着股市的波动；市场是用来服务你的，不是用来指导你的。',
  '你不会因为别人同意你的看法就对了，也不会因为别人反对你就错了；唯有事实和逻辑能证明你是对的。',
  '预测雨没用，造好方舟才有用。',
  '习惯的枷锁轻到难以察觉，重到无法挣脱。',
  '最好的投资，就是投资你自己；这是唯一不会贬值、也永远不会被夺走的资产。',
  '建立声誉需要二十年，毁掉它只需要五分钟。如果想到这一点，你做事的方式会完全不同。',
  '如果你在睡觉时找不到赚钱的方法，那你就要一直工作到死。',
  '与比你更优秀的人为伍，你会不自觉地向他们看齐。',
  '真正的成功，是你希望爱你的人，真的爱你。',
  '人生中最重要的选择，往往不是你买了哪只股票，而是你和谁在一起、选择了什么样的生活节奏。'
];

let currentBuffettQuoteIdx = -1;

function pickRandomBuffettQuoteIdx(excludeIdx = -1) {
  if (BUFFETT_QUOTES.length <= 1) return 0;
  let idx = Math.floor(Math.random() * BUFFETT_QUOTES.length);
  if (idx === excludeIdx) idx = (idx + 1) % BUFFETT_QUOTES.length;
  return idx;
}

function renderHomeQuote(idx) {
  const textEl = document.getElementById('homeQuoteText');
  if (!textEl) return;
  textEl.textContent = BUFFETT_QUOTES[idx] || '';
}

function cycleHomeQuote() {
  const footer = document.getElementById('homeQuoteFooter');
  if (!footer) return;
  footer.classList.add('is-switching');
  setTimeout(() => {
    currentBuffettQuoteIdx = pickRandomBuffettQuoteIdx(currentBuffettQuoteIdx);
    renderHomeQuote(currentBuffettQuoteIdx);
    footer.classList.remove('is-switching');
  }, 140);
}

function syncToastTopOffset() {
  const banner = document.getElementById('openingQuoteBanner');
  if (banner && banner.classList.contains('is-visible')) {
    const safeTop = Math.max(Math.round(banner.offsetTop + banner.offsetHeight + 10), 18);
    document.documentElement.style.setProperty('--toast-top-offset', `${safeTop}px`);
  } else {
    document.documentElement.style.removeProperty('--toast-top-offset');
  }
}

function showOpeningQuoteBanner(quote) {
  if (!quote) return;
  const old = document.getElementById('openingQuoteBanner');
  if (old) old.remove();

  const banner = document.createElement('div');
  banner.id = 'openingQuoteBanner';
  banner.className = 'opening-quote-banner no-print';
  banner.setAttribute('role', 'status');
  banner.setAttribute('title', '点击关闭');
  banner.innerHTML = `
    <div class="opening-quote-text">${escapeHtml(quote)}</div>
    <div class="opening-quote-author">— 沃伦·巴菲特</div>
  `;

  let closed = false;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    banner.classList.remove('is-visible');
    syncToastTopOffset();
    setTimeout(() => {
      banner.remove();
      syncToastTopOffset();
    }, 280);
  };
  banner.addEventListener('click', dismiss);

  document.body.appendChild(banner);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      banner.classList.add('is-visible');
      syncToastTopOffset();
    });
  });
  setTimeout(dismiss, 3200);
}

function initBuffettQuotes() {
  currentBuffettQuoteIdx = pickRandomBuffettQuoteIdx(-1);
  renderHomeQuote(currentBuffettQuoteIdx);
  showOpeningQuoteBanner(BUFFETT_QUOTES[currentBuffettQuoteIdx]);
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
  const listEl = document.getElementById('categoriesList');
  if (listEl) {
    listEl.classList.remove('layout-bento', 'layout-milestone', 'layout-hybrid', 'layout-grid', 'layout-grid3');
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
  const grids = document.querySelectorAll('#categoriesList .categories-grid[data-kind]');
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
        cardName = nameEl.textContent.trim() || '项目';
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

  try {
    applyThemeMode(localStorage.getItem(THEME_MODE_KEY) || 'light');
  } catch (e) {
    applyThemeMode('light');
  }
  initBuffettQuotes();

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
  const catMonthEl = document.getElementById('categoriesMonthLabel');
  if (catMonthEl) catMonthEl.textContent = homeMonthStr;

  renderHomeView();
  renderAccountsView();
  if (currentView === 'detail') {
    renderDetailView();
  } else if (currentView === 'ledger') {
    renderLedgerPageView();
  } else if (currentView === 'categories') {
    renderCategoriesView();
  }
}


function renderAccountsView(preSnap = null) {
  const snap = preSnap || computeAssetsSnapshot(null);
  const taEl = document.getElementById('accViewTotalAssets');
  const nwEl = document.getElementById('accViewNetWorth');
  const tdEl = document.getElementById('accViewTotalDebt');
  if (taEl) taEl.textContent = formatMoney(snap.totalAssets);
  if (nwEl) nwEl.textContent = formatMoney(snap.netWorth);
  if (tdEl) tdEl.textContent = snap.totalDebt > 0 ? '-' + formatMoney(snap.totalDebt) : '0.00';

  renderBankSection(snap);
  renderInvestSection(snap);
  renderFdSection(snap);
  renderEpfSection(snap);
}

function syncBottomNavActive(viewName) {
  const navBar = document.getElementById('bottomNavBar');
  const showNav = viewName === 'home' || viewName === 'accounts' || viewName === 'categories';
  if (navBar) {
    navBar.classList.toggle('hidden', !showNav);
    navBar.querySelectorAll('.bottom-nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.nav === viewName);
    });
  }
  const dockEl = document.getElementById('bottomMainDock');
  if (dockEl) dockEl.classList.toggle('dock-no-nav', !showNav);
}

function switchView(viewName) {
  currentView = viewName;
  const homeEl = document.getElementById('homeView');
  const accountsEl = document.getElementById('accountsView');
  const detailEl = document.getElementById('detailView');
  const ledgerEl = document.getElementById('ledgerView');
  const categoriesEl = document.getElementById('categoriesView');
  const dockEl = document.getElementById('bottomMainDock');
  const fabBtn = document.getElementById('quickFabBtn');

  if (homeEl) homeEl.classList.toggle('hidden', viewName !== 'home');
  if (accountsEl) accountsEl.classList.toggle('hidden', viewName !== 'accounts');
  if (detailEl) detailEl.classList.toggle('hidden', viewName !== 'detail');
  if (ledgerEl) ledgerEl.classList.toggle('hidden', viewName !== 'ledger');
  if (categoriesEl) categoriesEl.classList.toggle('hidden', viewName !== 'categories');

  const showFab = viewName === 'home' || viewName === 'accounts' || viewName === 'ledger' || viewName === 'categories';
  if (typeof fabSpeedDialOpen !== 'undefined' && fabSpeedDialOpen && typeof closeFabSpeedDial === 'function') closeFabSpeedDial();
  if (dockEl) dockEl.classList.toggle('hidden', !showFab);
  if (fabBtn) fabBtn.classList.toggle('hidden', !showFab);
  syncBottomNavActive(viewName);

  const isMainTab = viewName === 'home' || viewName === 'accounts' || viewName === 'categories';
  const activeEl = viewName === 'home' ? homeEl : (viewName === 'accounts' ? accountsEl : (viewName === 'categories' ? categoriesEl : null));
  if (isMainTab && activeEl) {
    activeEl.classList.remove('tab-view-enter');
    void activeEl.offsetWidth;
    activeEl.classList.add('tab-view-enter');
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(6); } catch (e) {}
    }
  }

  if (viewName === 'detail') {
    renderDetailView();
  } else if (viewName === 'ledger') {
    renderLedgerPageView();
  } else if (viewName === 'accounts') {
    renderAccountsView();
  } else if (viewName === 'categories') {
    renderCategoriesView();
  } else {
    renderHomeView();
  }
  window.scrollTo({ top: 0, behavior: isMainTab ? 'auto' : 'smooth' });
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
    const valued = hasInvestValuation(a);
    const val = valued ? a.currentBalance : cost;
    costSum += cost;
    valSum += val;
  });
  const totalGain = valSum - costSum;
  const totalGainRate = costSum > 0 ? (totalGain / costSum * 100) : null;
  const totalGainSign = totalGain >= 0 ? '+' : '-';
  const totalGainColor = totalGain >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
  const share = snap.totalAssets > 0 ? (valSum / snap.totalAssets * 100) : 0;

  if (sumEl) {
    sumEl.innerHTML = `
      <div class="invest-mini-summary tabular-nums">
        <span>现值 <strong style="color: var(--brand-primary);">${formatMoney(valSum)}</strong></span>
        <span>盈亏 <strong style="color: ${totalGainColor};">${totalGainSign}${formatMoney(Math.abs(totalGain))}${totalGainRate !== null ? ` (${totalGainRate >= 0 ? '+' : ''}${totalGainRate.toFixed(1)}%)` : ''}</strong></span>
        <span>占比 <strong>${share.toFixed(1)}%</strong></span>
      </div>
    `;
  }

  gridEl.innerHTML = list.map(a => {
    const cost = a.costBalance;
    const valued = hasInvestValuation(a);
    const value = valued ? a.currentBalance : cost;
    const gain = valued ? value - cost : 0;
    const rate = valued && cost > 0 ? (gain / cost * 100) : null;
    const isStale = valued && hasInvestValueStale(a);
    let pnlCls = 'is-flat';
    let pnlText = '点击录入现值';
    if (valued) {
      const gainSign = gain >= 0 ? '+' : '-';
      pnlCls = gain >= 0 ? 'is-gain' : 'is-loss';
      pnlText = `${gainSign}${formatMoney(Math.abs(gain))}${rate !== null ? ` (${rate >= 0 ? '+' : ''}${rate.toFixed(1)}%)` : ''}`;
    }
    const staleDot = isStale ? `<span class="invest-stale-dot" title="本金变动后待更新现值"></span>` : '';

    return `
      <div class="account-mini-card is-invest" onclick="openInvestModal('${a.id}')" title="点击更新当前持仓现值">
        <div class="account-mini-top">
          <span class="account-name-wrap">
            <span class="account-name">${escapeHtml(a.name)}</span>${staleDot}
          </span>
          <button type="button" class="card-icon-btn" title="设置或互转" onclick="event.stopPropagation(); openEditAccountModal('${a.id}')" aria-label="设置账户">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
          </button>
        </div>
        <div class="invest-card-body">
          <div class="account-balance tabular-nums" style="color: var(--text-primary);">${formatMoney(value)}</div>
          <div class="invest-mini-pnl tabular-nums ${pnlCls}">${pnlText}</div>
          <div class="invest-mini-cost tabular-nums">本金 ${formatMoney(cost)}</div>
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
  const fdSum = computeFdPortfolioSummary(list);
  const subParts = [`${list.length} 笔`];
  if (fdSum.weightedRate > 0) {
    subParts.push(`均利 ${fdSum.weightedRate.toFixed(2)}%`);
  } else {
    subParts.push(`占总资产 ${share.toFixed(1)}%`);
  }
  if (fdSum.totalExpectedInterest > 0) {
    subParts.push(`预计 +${formatMoney(fdSum.totalExpectedInterest)}`);
  }
  if (fdSum.maturedCount > 0) {
    subParts.push(`${fdSum.maturedCount}笔已到期`);
  } else if (fdSum.soonCount > 0) {
    subParts.push(`${fdSum.soonCount}笔将到期`);
  }

  wrapEl.innerHTML = `
    <div class="single-category-card is-fd" onclick="openFdListModal()">
      <div class="single-cat-left">
        <div class="single-cat-title-row">
          <span class="single-cat-name">定期存款</span>
        </div>
        <div class="single-cat-sub tabular-nums">${subParts.join(' · ')}</div>
      </div>
      <div class="single-cat-right">
        <div class="single-cat-amount tabular-nums" >${formatMoney(snap.fdTotal)}</div>
        <div class="single-cat-hint" style="color: var(--gold-accent-text);" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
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
  const displayName = list.length === 1 ? list[0].name : 'EPF 公积金';
  const epfInterestSum = list.reduce((sum, a) => sum + getEpfInterestTotal(a, null), 0);
  const epfSubParts = [];
  if (list.length > 1) epfSubParts.push(`${list.length} 个账户`);
  if (epfInterestSum !== 0) {
    epfSubParts.push(`派息 ${epfInterestSum >= 0 ? '+' : '-'}${formatMoney(Math.abs(epfInterestSum))}`);
  } else {
    epfSubParts.push(`${homeMonth}月存入 +${formatMoney(monthInflow)}`);
  }
  epfSubParts.push(`${share.toFixed(1)}%`);
  const clickHandler = list.length === 1
    ? `openEditAccountModal('${list[0].id}')`
    : `openEpfListOrFirst('${list[0].id}')`;

  wrapEl.innerHTML = `
    <div class="single-category-card is-epf" onclick="${clickHandler}">
      <div class="single-cat-left">
        <div class="single-cat-title-row">
          <span class="single-cat-name">${escapeHtml(displayName)}</span>
        </div>
        <div class="single-cat-sub tabular-nums">${epfSubParts.join(' · ')}</div>
      </div>
      <div class="single-cat-right">
        <div class="single-cat-amount tabular-nums" >${formatMoney(snap.epfTotal)}</div>
        <div class="single-cat-hint" style="color: var(--epf-purple);" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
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

  const fdSum = computeFdPortfolioSummary(fds);
  const summaryBar = document.getElementById('fdModalSummaryBar');
  const rateBadge = fdSum.weightedRate > 0 ? ` · 均利 ${fdSum.weightedRate.toFixed(2)}%` : '';
  const intLine = fdSum.totalExpectedInterest > 0
    ? `<div class="fd-summary-sub">预计到期利息合计 <strong style="color: #6EE7B7;">+${formatMoney(fdSum.totalExpectedInterest)}</strong></div>`
    : '';
  summaryBar.innerHTML = `
    <div style="min-width: 0;">
      <div style="color: var(--text-secondary);">定期存款总额 (${fds.length} 笔${rateBadge})</div>
      ${intLine}
    </div>
    <strong style="font-size: 16px; color: #FDE68A;">${formatMoney(snap.fdTotal)}</strong>
  `;

  const bodyEl = document.getElementById('fdListBody');
  if (fds.length === 0) {
    bodyEl.innerHTML = `<div class="empty-state">暂无定期存款，点击右上角「+ 新增」添加</div>`;
  } else {
    // 按到期日升序排序（已到期和最先到期的排在最上面，未设到期日的排最后）
    const sortedFds = fds.map(fd => ({ fd, m: computeFdMetrics(fd) })).sort((a, b) => {
      const da = a.m.maturityDate || '9999-99-99';
      const db = b.m.maturityDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);
      return b.m.principal - a.m.principal;
    });

    bodyEl.innerHTML = sortedFds.map(({ fd, m }) => {
      const share = snap.fdTotal > 0 ? ((fd.currentBalance / snap.fdTotal) * 100).toFixed(1) : '0.0';
      const metaParts = [];
      if (m.rate > 0) metaParts.push(`${m.rate.toFixed(2)}%`);
      if (m.startDate && m.maturityDate) metaParts.push(`${m.startDate} ~ ${m.maturityDate}`);
      else if (m.maturityDate) metaParts.push(`到期 ${m.maturityDate}`);
      if (m.expectedInterest > 0) metaParts.push(`预计 +${formatMoney(m.expectedInterest)}`);
      if (m.status === 'matured') metaParts.push('已到期');
      else if (m.status === 'soon') metaParts.push(`${m.daysRemaining}天后到期`);
      if (metaParts.length === 0) metaParts.push(`${share}%`);

      return `
        <div class="tx-row fd-list-row" onclick="closeModal('fdListModal'); openEditAccountModal('${fd.id}')">
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 14px; font-weight: 700; color: var(--text-primary);">${escapeHtml(fd.name)}</div>
            <div class="tx-meta tabular-nums">${metaParts.join(' · ')}</div>
          </div>
          <span class="tabular-nums" style="font-size: 15px; font-weight: 700; color: #FDE68A; flex-shrink: 0;">${formatMoney(fd.currentBalance)}</span>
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
        <span class="tabular-nums" style="font-size: 15px; font-weight: 700; color: #DDD6FE; flex-shrink: 0;">${formatMoney(epf.currentBalance)}</span>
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
    if (prevTier > 0 && milestone.level > prevTier) {
      showToast(`净资产已升至 LV.${milestone.level}，下一目标 ${formatMoney(milestone.target)}`);
    }
    localStorage.setItem(LAST_TIER_STORAGE_KEY, String(milestone.level));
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
    deltaBadge.textContent = `${milestone.progressPct}%`;
    deltaBadge.classList.remove('is-negative');
  }
  const savingsEl = document.getElementById('homeSavingsRate');
  if (savingsEl) {
    savingsEl.textContent = `${mMetrics.savingsRate.toFixed(1)}%`;
    savingsEl.style.color = mMetrics.savingsRate >= 30 ? 'var(--asset-green)' : (mMetrics.savingsRate >= 0 ? 'var(--brand-primary)' : 'var(--debt-red)');
  }

  // 更新无上限净资产等级进度条
  const badgeEl = document.getElementById('homeMilestoneBadge');
  const targetEl = document.getElementById('homeMilestoneTarget');
  const barEl = document.getElementById('homeMilestoneBar');
  if (badgeEl && targetEl && barEl) {
    badgeEl.textContent = `LV.${milestone.level}`;
    targetEl.textContent = `距 LV.${milestone.nextLevel} 还差 ${formatMoney(milestone.remaining)}`;
    barEl.style.width = `${milestone.progressPct}%`;
  }

  // 更新本月战报速览条
  const pulseNetEl = document.getElementById('pulseNetCreated');
  if (pulseNetEl) {
    const wc = mMetrics.totalWealthCreated;
    pulseNetEl.textContent = `${wc >= 0 ? '+' : '-'}${formatMoney(Math.abs(wc))}`;
    pulseNetEl.style.color = wc >= 0 ? 'var(--asset-green)' : 'var(--debt-red)';
  }
  const pulseInEl = document.getElementById('pulseInflow');
  if (pulseInEl) pulseInEl.textContent = `+${formatMoney(mMetrics.totalNewInflow)}`;
  const pulseExpEl = document.getElementById('pulseExpense');
  if (pulseExpEl) pulseExpEl.textContent = formatMoney(mMetrics.totalExpense);

  // 渲染每日日历项目卡片流（仅呈现有记录的日期，倒序排列）
  renderHomeCalendarCards();
}

const WEEKDAY_NAMES_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function getCalendarDateMeta(dateStr) {
  const parts = (dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return { dayText: '--', monthText: '', weekdayText: '', relativeTag: '', isToday: false };
  }
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  const weekdayText = WEEKDAY_NAMES_ZH[dt.getDay()] || '';
  const todayStr = getTodayISO();
  const yestDt = new Date();
  yestDt.setDate(yestDt.getDate() - 1);
  const yesterdayStr = formatDateISO(yestDt);

  let relativeTag = '';
  let isToday = false;
  if (dateStr === todayStr) {
    relativeTag = '今天';
    isToday = true;
  } else if (dateStr === yesterdayStr) {
    relativeTag = '昨天';
  }
  return {
    dayText: String(d).padStart(2, '0'),
    monthText: `${m}月`,
    weekdayText,
    relativeTag,
    isToday
  };
}

function renderHomeCalendarCards() {
  const host = document.getElementById('homeCalendarList');
  if (!host) return;

  const mKey = getMonthKey(homeYear, homeMonth);
  const dayMap = new Map();

  const pushToDay = (dateStr, entry) => {
    if (!dateStr || !dateStr.startsWith(mKey)) return;
    if (!dayMap.has(dateStr)) dayMap.set(dateStr, []);
    dayMap.get(dateStr).push(entry);
  };

  (appState.transactions || []).forEach(tx => {
    if (tx && tx.date && tx.date.startsWith(mKey)) {
      pushToDay(tx.date, { ...tx, _isTransfer: false });
    }
  });

  (appState.transfers || []).forEach(tr => {
    if (tr && tr.date && tr.date.startsWith(mKey)) {
      pushToDay(tr.date, { ...tr, _isTransfer: true });
    }
  });

  if (dayMap.size === 0) {
    const emptyHint = appState.categories.length === 0
      ? '先创建一个记账项目，记下第一笔后这里会自动生成日期卡片'
      : '本月暂无记账记录，记一笔后这里会自动生成当天的日历项目卡片';
    host.innerHTML = `
      <div class="cal-empty-card">
        <div class="cal-empty-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </div>
        <div class="cal-empty-title">${homeYear}年${homeMonth}月还没有日历卡片</div>
        <div class="cal-empty-sub">${emptyHint}</div>
        <div class="cal-empty-actions">
          <button type="button" class="btn btn-sm btn-primary" onclick="openFabQuickModal()">+ 记一笔</button>
          <button type="button" class="btn btn-sm btn-secondary" onclick="switchView('categories')">前往项目栏</button>
        </div>
      </div>
    `;
    return;
  }

  const sortedDates = Array.from(dayMap.keys()).sort((a, b) => b.localeCompare(a));

  host.innerHTML = sortedDates.map(dateStr => {
    const items = dayMap.get(dateStr).sort(compareRecordsDesc);
    const meta = getCalendarDateMeta(dateStr);

    let dayInflow = 0;
    let dayExpense = 0;
    let dayRepay = 0;
    let dayInternal = 0;

    items.forEach(item => {
      const amt = Number(item.amount) || 0;
      if (item._isTransfer) {
        dayInternal += amt;
      } else if (item.kind === 'income' || (item.kind === 'deposit' && item.sourceMode !== 'internal')) {
        dayInflow += amt;
      } else if (item.kind === 'deposit' && item.sourceMode === 'internal') {
        dayInternal += amt;
      } else if (item.kind === 'repay') {
        dayRepay += amt;
      } else {
        dayExpense += amt;
      }
    });

    const summaryParts = [];
    if (dayInflow > 0) {
      summaryParts.push(`<span class="cal-sum-pill is-inflow">+${formatMoney(dayInflow)}</span>`);
    }
    if (dayExpense > 0) {
      summaryParts.push(`<span class="cal-sum-pill is-expense">-${formatMoney(dayExpense)}</span>`);
    }
    if (dayInflow === 0 && dayExpense === 0) {
      const neutralAmt = dayRepay > 0 ? dayRepay : dayInternal;
      const neutralLabel = dayRepay > 0 ? '还债' : '内部';
      if (neutralAmt > 0) {
        summaryParts.push(`<span class="cal-sum-pill is-neutral">${neutralLabel} ${formatMoney(neutralAmt)}</span>`);
      }
    }

    const rowsHtml = items.map(item => {
      if (item._isTransfer) {
        const fromAcc = appState.accounts.find(a => a.id === item.fromAccountId);
        const toAcc = appState.accounts.find(a => a.id === item.toAccountId);
        const accFlow = `${fromAcc ? fromAcc.name : (item.fromAccountNameSnapshot || '已删账户')} → ${toAcc ? toAcc.name : (item.toAccountNameSnapshot || '已删账户')}`;
        const subText = item.note ? `${accFlow} · ${item.note}` : accFlow;
        return `
          <div class="cal-tx-row" onclick="openEditTransferModal('${item.id}')" role="button" tabindex="0">
            <span class="cal-tx-accent" style="background: #60A5FA;"></span>
            <div class="cal-tx-main">
              <div class="cal-tx-title-line">
                <span class="cal-tx-name">账户互转</span>
                <span class="tag-pill badge-deposit">互转</span>
              </div>
              <div class="cal-tx-sub">${escapeHtml(subText)}</div>
            </div>
            <div class="cal-tx-amount tabular-nums" style="color: var(--brand-primary);">${formatMoney(item.amount)}</div>
          </div>
        `;
      }

      const tx = item;
      const catObj = appState.categories.find(c => c.id === tx.categoryId);
      const catName = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
      const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
      let accFlow = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');
      if ((tx.kind === 'deposit' && tx.sourceMode === 'internal') || (tx.kind === 'repay' && tx.fromAccountId)) {
        const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
        accFlow = `${fromAcc ? fromAcc.name : (tx.fromAccountNameSnapshot || '未知')} → ${accFlow}`;
      }
      const subText = tx.note ? `${accFlow} · ${tx.note}` : accFlow;

      let dotColor = '#38BDF8';
      let badgeCls = 'badge-essential';
      let badgeText = '维持';
      let amtColor = 'var(--text-primary)';
      let amtText = `-${formatMoney(tx.amount)}`;

      if (tx.kind === 'income') {
        dotColor = '#34D399';
        badgeCls = 'badge-income';
        badgeText = '收入';
        amtColor = '#34D399';
        amtText = `+${formatMoney(tx.amount)}`;
      } else if (tx.kind === 'deposit') {
        const isExt = tx.sourceMode !== 'internal';
        dotColor = '#818CF8';
        badgeCls = 'badge-deposit';
        badgeText = isExt ? '外部存' : '内部存';
        amtColor = isExt ? 'var(--deposit-indigo)' : '#A5B4FC';
        amtText = `${isExt ? '+' : ''}${formatMoney(tx.amount)}`;
      } else if (tx.kind === 'repay') {
        dotColor = '#818CF8';
        badgeCls = 'badge-deposit';
        badgeText = '还债';
        amtColor = 'var(--deposit-indigo)';
        amtText = `-${formatMoney(tx.amount)}`;
      } else if (tx.subType === 'discretionary') {
        dotColor = '#FBBF24';
        badgeCls = 'badge-discretionary';
        badgeText = '非必要';
        amtColor = 'var(--discretionary-amber)';
        amtText = `-${formatMoney(tx.amount)}`;
      }

      return `
        <div class="cal-tx-row" onclick="openTxDirectlyFromDetail('${tx.id}')" role="button" tabindex="0">
          <span class="cal-tx-accent" style="background: ${dotColor};"></span>
          <div class="cal-tx-main">
            <div class="cal-tx-title-line">
              <span class="cal-tx-name">${escapeHtml(catName)}</span>
              <span class="tag-pill ${badgeCls}">${badgeText}</span>
            </div>
            <div class="cal-tx-sub">${escapeHtml(subText)}</div>
          </div>
          <div class="cal-tx-amount tabular-nums" style="color: ${amtColor};">${amtText}</div>
        </div>
      `;
    }).join('');

    return `
      <article class="calendar-day-card${meta.isToday ? ' is-today' : ''}">
        <div class="cal-day-head">
          <div class="cal-date-group">
            <div class="cal-date-badge tabular-nums${meta.isToday ? ' is-today' : ''}">
              <span class="cal-date-day">${meta.dayText}</span>
            </div>
            <div class="cal-date-meta">
              <div class="cal-date-title-row">
                <span class="cal-date-weekday">${meta.monthText} · ${meta.weekdayText}</span>
                ${meta.relativeTag ? `<span class="cal-rel-tag${meta.isToday ? ' is-today' : ''}">${meta.relativeTag}</span>` : ''}
              </div>
              <div class="cal-date-count tabular-nums">共 ${items.length} 笔记录</div>
            </div>
          </div>
          <div class="cal-day-summary tabular-nums">${summaryParts.join('')}</div>
        </div>
        <div class="cal-day-items">${rowsHtml}</div>
      </article>
    `;
  }).join('');
}

function renderCategoriesView() {
  const mKey = getMonthKey(homeYear, homeMonth);
  const catMonthEl = document.getElementById('categoriesMonthLabel');
  if (catMonthEl) catMonthEl.textContent = `${homeYear}年${homeMonth}月`;

  const listEl = document.getElementById('categoriesList');
  if (!listEl) return;
  applyHomeLayoutMode(currentHomeLayoutMode);

  if (appState.categories.length === 0) {
    listEl.innerHTML = `<div class="detail-card empty-state">暂无记账项目，点击右上角「+ 项目」创建您的第一个账目分类</div>`;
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
      : `<div class="cat-section-empty">${sec.empty}，点右上「+ 项目」添加</div>`;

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

function resetModalDragState(backdrop) {
  if (!backdrop) return;
  backdrop.classList.remove('is-dragging');
  backdrop.style.opacity = '';
  const panel = backdrop.querySelector('.modal-panel');
  if (panel) {
    panel.classList.remove('is-dragging');
    panel.style.transform = '';
    panel.style.opacity = '';
  }
}

let openModalStack = [];

function getTopOpenModalId() {
  for (let i = openModalStack.length - 1; i >= 0; i--) {
    const id = openModalStack[i];
    const el = document.getElementById(id);
    if (el && el.classList.contains('open')) return id;
    openModalStack.splice(i, 1);
  }
  const fallback = Array.from(document.querySelectorAll('.modal-backdrop.open'));
  return fallback.length > 0 ? (fallback[fallback.length - 1].id || null) : null;
}

function openModal(id) {
  const backdrop = document.getElementById(id);
  if (!backdrop) return;
  resetModalDragState(backdrop);
  if (typeof fabSpeedDialOpen !== 'undefined' && fabSpeedDialOpen && typeof closeFabSpeedDial === 'function') {
    closeFabSpeedDial();
  }
  openModalStack = openModalStack.filter(item => item !== id);
  openModalStack.push(id);
  backdrop.classList.add('open');
}

function closeModal(id) {
  const backdrop = document.getElementById(id);
  if (!backdrop) return;
  resetModalDragState(backdrop);
  openModalStack = openModalStack.filter(item => item !== id);
  backdrop.classList.remove('open');
}

function closeModalOnBackdrop(event, id) {
  if (event.target.id === id) {
    closeModal(id);
  }
}

let _modalGesturesInitialized = false;
function initModalGestures() {
  if (_modalGesturesInitialized) return;
  _modalGesturesInitialized = true;

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    const panel = backdrop.querySelector('.modal-panel');
    if (!panel) return;

    if (!panel.querySelector('.modal-sheet-grabber')) {
      const grabber = document.createElement('div');
      grabber.className = 'modal-sheet-grabber';
      grabber.setAttribute('aria-hidden', 'true');
      panel.insertBefore(grabber, panel.firstChild);
    }

    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let currentDy = 0;
    let tracking = false;
    let dragging = false;
    let fromHandle = false;

    panel.addEventListener('touchstart', (e) => {
      if (window.innerWidth >= 600) return;
      if (!backdrop.classList.contains('open')) return;
      if (e.touches.length !== 1) return;

      const target = e.target;
      if (target && target.closest('input, textarea, select, [contenteditable="true"], .calc-keypad')) {
        return;
      }

      fromHandle = !!(target && target.closest('.modal-sheet-grabber, .modal-header'));
      if (!fromHandle && panel.scrollTop > 0) return;

      const t = e.touches[0];
      startY = t.clientY;
      startX = t.clientX;
      startTime = Date.now();
      currentDy = 0;
      tracking = true;
      dragging = false;
    }, { passive: true });

    panel.addEventListener('touchmove', (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;

      if (!dragging) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
          tracking = false;
          return;
        }
        if (dy < 0) {
          if (!fromHandle) {
            tracking = false;
            return;
          }
          return;
        }
        if (dy < 8) return;
        if (!fromHandle && panel.scrollTop > 0) {
          tracking = false;
          return;
        }
        dragging = true;
        panel.classList.add('is-dragging');
        backdrop.classList.add('is-dragging');
      }

      if (e.cancelable) e.preventDefault();
      currentDy = Math.max(0, dy);
      panel.style.transform = `translate3d(0, ${currentDy}px, 0)`;
      const fadeSpan = Math.max(window.innerHeight * 0.55, 280);
      const nextOpacity = Math.max(0.22, 1 - currentDy / fadeSpan);
      backdrop.style.opacity = nextOpacity.toFixed(3);
    }, { passive: false });

    const finishDrag = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;

      const dt = Math.max(Date.now() - startTime, 1);
      const vy = currentDy / dt;
      const shouldClose = currentDy > 90 || (currentDy > 40 && vy > 0.45);

      resetModalDragState(backdrop);
      if (shouldClose && backdrop.id) {
        closeModal(backdrop.id);
      }
      currentDy = 0;
    };

    panel.addEventListener('touchend', finishDrag, { passive: true });
    panel.addEventListener('touchcancel', finishDrag, { passive: true });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const topModalId = getTopOpenModalId();
    if (topModalId) {
      closeModal(topModalId);
      return;
    }
    if (typeof fabSpeedDialOpen !== 'undefined' && fabSpeedDialOpen && typeof closeFabSpeedDial === 'function') {
      closeFabSpeedDial();
    }
  });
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
  syncToastTopOffset();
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

window.onload = function () {
  initModalGestures();
  initApp();
};


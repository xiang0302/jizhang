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
        const insideCenter = centerX >= r.left + padX && centerX <= r.right - padX && centerY >= r.top + padY && centerY <= r.bottom - padY;

        if (insideCenter) {
          if (c === lastSwappedCard) return;
          targetCard = c;
          break;
        }
      }

      if (lastSwappedCard) {
        const lr = lastSwappedCard.getBoundingClientRect();
        const stillOverLast = centerX >= lr.left && centerX <= lr.right && centerY >= lr.top && centerY <= lr.bottom;
        if (!stillOverLast) lastSwappedCard = null;
      }

      if (targetCard && targetCard !== draggingCard) {
        const allCards = Array.from(gridEl.querySelectorAll('.category-grid-card[data-cat-id]'));
        const dragIdx = allCards.indexOf(draggingCard);
        const targetIdx = allCards.indexOf(targetCard);
        if (dragIdx < targetIdx) gridEl.insertBefore(draggingCard, targetCard.nextSibling);
        else gridEl.insertBefore(draggingCard, targetCard);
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
      pressTimer = setTimeout(() => startDragMode(card, pt), 280);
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

      const newIds = Array.from(gridEl.querySelectorAll('.category-grid-card[data-cat-id]')).map(el => el.getAttribute('data-cat-id'));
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
      updatedAt: Number(loaded.updatedAt) || 0
    };
    saveState(true);
  } else {
    resetToEmptyState(true);
  }

  document.getElementById('openDetailBtn').addEventListener('click', () => switchView('detail'));
  window.addEventListener('beforeunload', () => {
    saveState(true);
    if (typeof window.flushCloudPush === 'function') window.flushCloudPush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveState(true);
      if (typeof window.flushCloudPush === 'function') window.flushCloudPush();
    }
  });
  bindAccountBalanceSync();
  renderAll();

  window.__appInitialized = true;
  if (typeof window.initFirebaseCloudSync === 'function') {
    window.initFirebaseCloudSync();
  }
}

/* ========================================================================== 
   ... full ui.js contents omitted here unchanged ...
*/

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

/* ... rest of ui.js unchanged ... */

/* ==========================================================================
   finance.js — 核心数据状态、本地持久化存储、实时余额与财报/成就计算引擎
   ========================================================================== */
const STORAGE_KEY = 'zhijian_ledger_v1_clean';
function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const LIQUID_EXCLUDE_KEYWORDS = ['epf', '公积金', '定投', '定期'];

const _initNow = new Date();
let currentYear = _initNow.getFullYear();
let currentMonth = _initNow.getMonth() + 1; // 1 - 12
let currentView = 'home'; // 'home' | 'detail'
let reportPeriodMode = 'month'; // 'year' | 'month' | 'week'
let reportWeekAnchor = getTodayISO(); // 周视图基准日期 YYYY-MM-DD
let ledgerFilterMode = 'inflow'; // 'inflow' | 'income' | 'ext_deposit' | 'transfer' | 'all'
let ledgerAccountFilter = 'all';
let ledgerSearchQuery = '';
let activeHistoryCategoryId = null;
let pendingDeleteCategoryId = null;
let pendingDeleteAccountId = null;

let appState = {
  accounts: [],
  categories: [],
  transactions: [],
  transfers: [],
  deletedIds: {},
  updatedAt: 0
};

function markEntityDeleted(id) {
  if (!id) return;
  if (!appState.deletedIds || typeof appState.deletedIds !== 'object') {
    appState.deletedIds = {};
  }
  appState.deletedIds[id] = Date.now();
  const entries = Object.entries(appState.deletedIds);
  if (entries.length > 500) {
    entries.sort((a, b) => Number(b[1]) - Number(a[1]));
    appState.deletedIds = Object.fromEntries(entries.slice(0, 500));
  }
}

/* ==========================================================================
   财富里程碑段位阶梯（动态激励与阶段成就目标）
   ========================================================================== */
const WEALTH_TIERS = [
  { min: -Infinity, target: 1000, title: '起步启航期', badge: 'LV.1 启航', desc: '建立清晰账本，迈出第一笔正结余' },
  { min: 1000, target: 5000, title: '积微成著期', badge: 'LV.2 积微', desc: '应急备用金逐步成形，掌控现金流' },
  { min: 5000, target: 10000, title: '破万稳健期', badge: 'LV.3 稳健', desc: '抗风险护城河初具雏形' },
  { min: 10000, target: 30000, title: '三万蓄势期', badge: 'LV.4 蓄势', desc: '从存钱走向复利配置的关键跃迁' },
  { min: 30000, target: 50000, title: '五万进阶期', badge: 'LV.5 进阶', desc: '拥有坚实的财务底气与选择权' },
  { min: 50000, target: 100000, title: '十万里程碑', badge: 'LV.6 里程碑', desc: '迈入六位数净资产俱乐部' },
  { min: 100000, target: 250000, title: '复利加速期', badge: 'LV.7 复利', desc: '资产规模效应开始显现' },
  { min: 250000, target: 500000, title: '半百基石期', badge: 'LV.8 基石', desc: '构建长期被动收入的坚固底座' },
  { min: 500000, target: 1000000, title: '百万跨越期', badge: 'LV.9 跨越', desc: '向百万净资产巅峰全力冲刺' },
  { min: 1000000, target: 3000000, title: '百万财富自由者', badge: 'LV.MAX 自由', desc: '时间与资本的双重掌控者' }
];

function computeWealthMilestone(netWorth) {
  const nw = Number(netWorth) || 0;
  let tierIdx = 0;
  for (let i = 0; i < WEALTH_TIERS.length; i++) {
    if (nw >= WEALTH_TIERS[i].min) {
      tierIdx = i;
    }
  }
  const tier = WEALTH_TIERS[tierIdx];
  const baseFloor = tier.min === -Infinity ? 0 : tier.min;
  const span = Math.max(1, tier.target - baseFloor);
  const rawPct = nw <= baseFloor ? 0 : ((nw - baseFloor) / span) * 100;
  const progressPct = Math.min(100, Math.max(0, rawPct));
  const remaining = Math.max(0, tier.target - nw);

  return {
    tierIdx: tierIdx + 1,
    badge: tier.badge,
    title: tier.title,
    desc: tier.desc,
    target: tier.target,
    progressPct: Number(progressPct.toFixed(1)),
    remaining: Number(remaining.toFixed(2))
  };
}

/* ==========================================================================
   双引擎本地存储读写 (localStorage + IndexedDB + 云端增量合并桥接)
   ========================================================================== */
const IDB_NAME = 'ZhijianLedgerDB';
const IDB_STORE = 'ledger_store';

function readFromIDB() {
  return new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = (e) => {
        const db = e.target.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const getReq = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
        getReq.onsuccess = () => resolve(getReq.result || null);
        getReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

function writeToIDB(dataObj) {
  if (!window.indexedDB) return;
  try {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = (e) => {
      const db = e.target.result;
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataObj, STORAGE_KEY);
    };
  } catch (err) {}
}

function resetToEmptyState(skipCloud = false) {
  appState = {
    accounts: [],
    categories: [],
    transactions: [],
    transfers: [],
    deletedIds: {},
    updatedAt: skipCloud ? 0 : Date.now()
  };
  saveState(skipCloud);
}

function saveState(skipCloud = false) {
  if (!skipCloud) {
    appState.updatedAt = Date.now();
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {}
  writeToIDB(appState);

  if (!skipCloud && typeof window.scheduleCloudPush === 'function') {
    window.scheduleCloudPush('ledger');
  }
}

function getCategoryOrderMapSafe() {
  try {
    const raw = localStorage.getItem('zhijian_category_sort_order_v1');
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function setCategoryOrderMapSafe(map) {
  try {
    localStorage.setItem('zhijian_category_sort_order_v1', JSON.stringify(map || {}));
  } catch (e) {}
}

function getLedgerWithOrderSnapshot(st = appState) {
  return {
    accounts: Array.isArray(st?.accounts) ? st.accounts : [],
    categories: Array.isArray(st?.categories) ? st.categories : [],
    transactions: Array.isArray(st?.transactions) ? st.transactions : [],
    transfers: Array.isArray(st?.transfers) ? st.transfers : [],
    deletedIds: st?.deletedIds && typeof st.deletedIds === 'object' ? st.deletedIds : {},
    categoryOrder: getCategoryOrderMapSafe()
  };
}

function serializeLedgerForSync(st) {
  return JSON.stringify(getLedgerWithOrderSnapshot(st));
}

function mergeDeletedMaps(localDel = {}, remoteDel = {}) {
  const merged = {};
  const allKeys = new Set([
    ...Object.keys(localDel || {}),
    ...Object.keys(remoteDel || {})
  ]);
  for (const id of allKeys) {
    const t1 = Number(localDel?.[id]) || 0;
    const t2 = Number(remoteDel?.[id]) || 0;
    const maxT = Math.max(t1, t2);
    if (maxT > 0) merged[id] = maxT;
  }
  const entries = Object.entries(merged);
  if (entries.length > 500) {
    entries.sort((a, b) => Number(b[1]) - Number(a[1]));
    return Object.fromEntries(entries.slice(0, 500));
  }
  return merged;
}

function mergeValuationHistory(localHist = [], remoteHist = []) {
  const byDate = new Map();
  for (const h of (Array.isArray(remoteHist) ? remoteHist : [])) {
    if (!h || !h.date || !isFinite(Number(h.value))) continue;
    byDate.set(h.date, { date: h.date, value: Number(Number(h.value).toFixed(2)), updatedAt: Number(h.updatedAt) || 0 });
  }
  for (const h of (Array.isArray(localHist) ? localHist : [])) {
    if (!h || !h.date || !isFinite(Number(h.value))) continue;
    const prev = byDate.get(h.date);
    if (!prev || (Number(h.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
      byDate.set(h.date, { date: h.date, value: Number(Number(h.value).toFixed(2)), updatedAt: Number(h.updatedAt) || 0 });
    }
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function mergeArrayById(localArr = [], remoteArr = [], deletedMap = {}) {
  const map = new Map();

  for (const item of (Array.isArray(remoteArr) ? remoteArr : [])) {
    if (!item || !item.id) continue;
    const delTs = Number(deletedMap[item.id]) || 0;
    const itemTs = Number(item.updatedAt) || 0;
    if (delTs > 0 && delTs >= itemTs) continue;
    map.set(item.id, { ...item });
  }

  for (const item of (Array.isArray(localArr) ? localArr : [])) {
    if (!item || !item.id) continue;
    const delTs = Number(deletedMap[item.id]) || 0;
    const itemTs = Number(item.updatedAt) || 0;
    if (delTs > 0 && delTs >= itemTs) continue;

    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, { ...item });
    } else {
      const remoteTs = Number(existing.updatedAt) || 0;
      const mergedItem = itemTs >= remoteTs ? { ...existing, ...item } : { ...item, ...existing };
      if (Array.isArray(item.valuationHistory) || Array.isArray(existing.valuationHistory)) {
        mergedItem.valuationHistory = mergeValuationHistory(item.valuationHistory, existing.valuationHistory);
      }
      map.set(item.id, mergedItem);
    }
  }

  return Array.from(map.values());
}

function mergeOrderMap(localOrder = {}, remoteOrder = {}) {
  const merged = { ...(remoteOrder || {}) };
  for (const [kind, ids] of Object.entries(localOrder || {})) {
    if (!Array.isArray(ids) || ids.length === 0) continue;
    const base = Array.isArray(merged[kind]) ? merged[kind] : [];
    const combined = [...ids];
    for (const id of base) {
      if (!combined.includes(id)) combined.push(id);
    }
    merged[kind] = combined;
  }
  return merged;
}

function registerLedgerCloudModule() {
  if (typeof window.registerCloudModule !== 'function') return;
  window.registerCloudModule('ledger', {
    label: '资产账本',
    getState: () => appState,
    hasData: (st) => {
      const orderObj = getCategoryOrderMapSafe();
      const hasOrder = Object.values(orderObj).some(arr => Array.isArray(arr) && arr.length > 0);
      const hasDeleted = st?.deletedIds && Object.keys(st.deletedIds).length > 0;
      return Boolean(
        st && (
          (st.accounts && st.accounts.length > 0) ||
          (st.categories && st.categories.length > 0) ||
          (st.transactions && st.transactions.length > 0) ||
          (st.transfers && st.transfers.length > 0) ||
          hasOrder ||
          hasDeleted
        )
      );
    },
    getUpdatedAt: (st) => Number(st?.updatedAt) || 0,
    serialize: (st) => serializeLedgerForSync(st),
    buildPayload: (st, nowTs, deviceId) => {
      const snap = getLedgerWithOrderSnapshot(st);
      return {
        ...snap,
        updatedAt: nowTs,
        deviceId
      };
    },
    parseRemote: (raw) => ({
      accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
      categories: Array.isArray(raw.categories) ? raw.categories : [],
      transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
      transfers: Array.isArray(raw.transfers) ? raw.transfers : [],
      deletedIds: raw.deletedIds && typeof raw.deletedIds === 'object' ? raw.deletedIds : {},
      categoryOrder: raw.categoryOrder && typeof raw.categoryOrder === 'object' ? raw.categoryOrder : {},
      updatedAt: Number(raw.updatedAt) || 0
    }),
    mergeWithLocal: (localSt, remoteSt) => {
      const mergedDeleted = mergeDeletedMaps(localSt.deletedIds, remoteSt.deletedIds);
      const localOrder = getCategoryOrderMapSafe();
      const mergedOrder = mergeOrderMap(localOrder, remoteSt.categoryOrder);
      return {
        accounts: mergeArrayById(localSt.accounts, remoteSt.accounts, mergedDeleted),
        categories: mergeArrayById(localSt.categories, remoteSt.categories, mergedDeleted),
        transactions: mergeArrayById(localSt.transactions, remoteSt.transactions, mergedDeleted),
        transfers: mergeArrayById(localSt.transfers, remoteSt.transfers, mergedDeleted),
        deletedIds: mergedDeleted,
        categoryOrder: mergedOrder,
        updatedAt: Math.max(Number(localSt.updatedAt) || 0, Number(remoteSt.updatedAt) || 0)
      };
    },
    applyRemoteState: (remoteState, meta) => {
      appState = {
        accounts: Array.isArray(remoteState.accounts) ? remoteState.accounts : [],
        categories: Array.isArray(remoteState.categories) ? remoteState.categories : [],
        transactions: Array.isArray(remoteState.transactions) ? remoteState.transactions : [],
        transfers: Array.isArray(remoteState.transfers) ? remoteState.transfers : [],
        deletedIds: remoteState.deletedIds && typeof remoteState.deletedIds === 'object' ? remoteState.deletedIds : {},
        updatedAt: Number(meta?.updatedAt || remoteState.updatedAt || Date.now())
      };
      if (remoteState.categoryOrder && typeof remoteState.categoryOrder === 'object') {
        setCategoryOrderMapSafe(remoteState.categoryOrder);
      }
      saveState(true);
      if (typeof renderAll === 'function') {
        renderAll();
      }
    }
  });
}

function generateId(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

/* ==========================================================================
   实时余额与历史快照核心引擎 (Single Source of Truth)
   ========================================================================== */
function recordInvestValuationPoint(acc, dateStr, valueNum, ts = Date.now()) {
  if (!acc || !dateStr || !isFinite(Number(valueNum))) return;
  const cleanVal = Number(Number(valueNum).toFixed(2));
  const list = Array.isArray(acc.valuationHistory) ? [...acc.valuationHistory] : [];
  const idx = list.findIndex(item => item && item.date === dateStr);
  const entry = { date: dateStr, value: cleanVal, updatedAt: ts };
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.push(entry);
  }
  list.sort((a, b) => a.date.localeCompare(b.date));
  acc.valuationHistory = list;

  const latest = list[list.length - 1];
  if (latest) {
    acc.marketValue = latest.value;
    acc.valueDate = latest.date;
  }
}

function resolveInvestMarketValueAtDate(acc, upToDateStr = null) {
  if (!acc || !acc.isInvestment) return null;
  const hist = Array.isArray(acc.valuationHistory) ? acc.valuationHistory : [];

  if (!upToDateStr) {
    if (hist.length > 0) {
      const last = hist[hist.length - 1];
      if (last && isFinite(Number(last.value))) return Number(last.value);
    }
    if (acc.marketValue != null && acc.marketValue !== '' && isFinite(Number(acc.marketValue))) {
      return Number(acc.marketValue);
    }
    return null;
  }

  if (hist.length > 0) {
    let matched = null;
    for (const h of hist) {
      if (h && h.date && h.date <= upToDateStr && isFinite(Number(h.value))) {
        matched = Number(h.value);
      }
    }
    if (matched !== null) return matched;
  }

  const mv = Number(acc.marketValue);
  if (
    acc.marketValue != null &&
    acc.marketValue !== '' &&
    isFinite(mv) &&
    upToDateStr >= (acc.valueDate || '')
  ) {
    return mv;
  }
  return null;
}

function isLockedPoolAccount(accOrName) {
  if (!accOrName) return false;
  if (typeof accOrName === 'object') {
    if (accOrName.poolType === 'locked') return true;
    const lower = (accOrName.name || '').toLowerCase();
    return LIQUID_EXCLUDE_KEYWORDS.some(k => lower.includes(k));
  }
  const lower = String(accOrName).toLowerCase();
  return LIQUID_EXCLUDE_KEYWORDS.some(k => lower.includes(k));
}

function isNonLiquidAccountName(name) {
  return isLockedPoolAccount(name);
}

function getMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getMonthEndDate(year, month) {
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function formatDateISO(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateISO(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getWeekRange(anchorDateStr) {
  const dt = parseDateISO(anchorDateStr);
  const dayOfWeek = dt.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    startStr: formatDateISO(monday),
    endStr: formatDateISO(sunday),
    label: `${monday.getFullYear()}年${monday.getMonth() + 1}月${monday.getDate()}日 - ${sunday.getMonth() + 1}月${sunday.getDate()}日`
  };
}

function buildBoundsForYear(y) {
  const prevY = y - 1;
  return {
    mode: 'year',
    reportTitlePrefix: '年度',
    label: `${y}全年`,
    startStr: `${y}-01-01`,
    endStr: `${y}-12-31`,
    prevEndStr: `${prevY}-12-31`,
    endPointTitle: '截止该年末',
    prevPointLabel: '上年末净资产',
    growthLabel: '财富增加率 (较上年末净资产)'
  };
}

function buildBoundsForMonth(y, m) {
  let prevY = y;
  let prevM = m - 1;
  if (prevM < 1) {
    prevM = 12;
    prevY -= 1;
  }
  return {
    mode: 'month',
    reportTitlePrefix: '月度',
    label: `${y}年${m}月`,
    startStr: `${y}-${String(m).padStart(2, '0')}-01`,
    endStr: getMonthEndDate(y, m),
    prevEndStr: getMonthEndDate(prevY, prevM),
    endPointTitle: '截止该月末',
    prevPointLabel: '上月末净资产',
    growthLabel: '财富增加率 (环比上月净资产)'
  };
}

function getReportPeriodBounds() {
  if (reportPeriodMode === 'year') {
    return buildBoundsForYear(currentYear);
  }
  if (reportPeriodMode === 'week') {
    const currWeek = getWeekRange(reportWeekAnchor);
    const prevAnchorDt = parseDateISO(reportWeekAnchor);
    prevAnchorDt.setDate(prevAnchorDt.getDate() - 7);
    const prevWeek = getWeekRange(formatDateISO(prevAnchorDt));
    return {
      mode: 'week',
      reportTitlePrefix: '周度',
      label: currWeek.label,
      startStr: currWeek.startStr,
      endStr: currWeek.endStr,
      prevEndStr: prevWeek.endStr,
      endPointTitle: '截止该周日',
      prevPointLabel: '上周末净资产',
      growthLabel: '财富增加率 (环比上周净资产)'
    };
  }
  return buildBoundsForMonth(currentYear, currentMonth);
}

function calculateAccountBalance(accountId, upToDateStr = null) {
  const acc = appState.accounts.find(a => a.id === accountId);
  if (!acc) return 0;

  let balance = Number(acc.initialBalance) || 0;
  const isLiability = acc.type === 'liability';

  for (const tx of appState.transactions) {
    if (upToDateStr && tx.date > upToDateStr) continue;

    const amt = Number(tx.amount) || 0;
    if (tx.kind === 'income') {
      if (tx.accountId === accountId) {
        balance += isLiability ? -amt : amt;
      }
    } else if (tx.kind === 'expense') {
      if (tx.accountId === accountId) {
        balance += isLiability ? amt : -amt;
      }
    } else if (tx.kind === 'repay') {
      if (tx.accountId === accountId) {
        balance += isLiability ? -amt : amt;
      }
      if (tx.fromAccountId && tx.fromAccountId === accountId) {
        balance += isLiability ? amt : -amt;
      }
    } else if (tx.kind === 'deposit') {
      if (tx.accountId === accountId) {
        balance += isLiability ? -amt : amt;
      }
      if (tx.sourceMode === 'internal' && tx.fromAccountId === accountId) {
        const fromAcc = appState.accounts.find(a => a.id === tx.fromAccountId);
        if (fromAcc) {
          balance += (fromAcc.type === 'liability') ? amt : -amt;
        }
      }
    }
  }

  for (const tr of appState.transfers) {
    if (upToDateStr && tr.date > upToDateStr) continue;
    const amt = Number(tr.amount) || 0;
    if (tr.fromAccountId === accountId) {
      balance += isLiability ? amt : -amt;
    }
    if (tr.toAccountId === accountId) {
      balance += isLiability ? -amt : amt;
    }
  }

  return Number(balance.toFixed(2));
}

function computeAssetsSnapshot(upToDateStr = null) {
  let totalAssets = 0;
  let totalDebt = 0;
  let liquidCash = 0;
  let investAssets = 0;
  let lockedAssets = 0;

  const accountDetails = appState.accounts.map(acc => {
    const rawBal = calculateAccountBalance(acc.id, upToDateStr);
    let effectiveBal = rawBal;
    let costBalance = rawBal;
    let hasValuationAtDate = false;

    if (acc.type === 'liability') {
      totalDebt += rawBal;
    } else if (acc.isInvestment) {
      const resolvedMv = resolveInvestMarketValueAtDate(acc, upToDateStr);
      if (resolvedMv !== null && isFinite(resolvedMv)) {
        effectiveBal = Number(resolvedMv.toFixed(2));
        hasValuationAtDate = true;
      }
      totalAssets += effectiveBal;
      investAssets += effectiveBal;
    } else {
      totalAssets += rawBal;
      if (!isLockedPoolAccount(acc)) {
        liquidCash += rawBal;
      } else {
        lockedAssets += rawBal;
      }
    }

    return {
      ...acc,
      costBalance: Number(costBalance.toFixed(2)),
      currentBalance: Number(effectiveBal.toFixed(2)),
      hasValuationAtDate
    };
  });

  const netWorth = totalAssets - totalDebt;
  const debtRatio = totalAssets > 0 ? Number(((totalDebt / totalAssets) * 100).toFixed(1)) : 0;

  return {
    totalAssets: Number(totalAssets.toFixed(2)),
    totalDebt: Number(totalDebt.toFixed(2)),
    netWorth: Number(netWorth.toFixed(2)),
    liquidCash: Number(liquidCash.toFixed(2)),
    investAssets: Number(investAssets.toFixed(2)),
    lockedAssets: Number(lockedAssets.toFixed(2)),
    debtRatio,
    accountDetails
  };
}

function getAccountMonthInflow(accId) {
  const mKey = getMonthKey(currentYear, currentMonth);
  let sum = 0;
  appState.transactions.forEach(t => {
    if (t.kind === 'deposit' && t.accountId === accId && t.date && t.date.startsWith(mKey)) {
      sum += Number(t.amount) || 0;
    }
  });
  appState.transfers.forEach(t => {
    if (t.toAccountId === accId && t.date && t.date.startsWith(mKey)) {
      sum += Number(t.amount) || 0;
    }
  });
  return Number(sum.toFixed(2));
}

function computePeriodMetrics(startStr, endStr) {
  const periodTxs = appState.transactions.filter(tx => tx.date && tx.date >= startStr && tx.date <= endStr);
  const periodTransfers = appState.transfers.filter(tr => tr.date && tr.date >= startStr && tr.date <= endStr);

  const sDt = parseDateISO(startStr);
  const eDt = parseDateISO(endStr);
  const periodDays = Math.max(1, Math.round((eDt - sDt) / (1000 * 60 * 60 * 24)) + 1);

  let totalIncome = 0;
  let externalDeposit = 0;
  let internalDeposit = 0;
  let essentialExpense = 0;
  let discretionaryExpense = 0;
  let totalDeposit = 0;
  let totalRepay = 0;
  let totalTransfer = 0;

  for (const tr of periodTransfers) {
    totalTransfer += Number(tr.amount) || 0;
  }

  const expenseByCategory = {};
  const inflowBySource = {};
  const breakdownGroups = {
    income: {},
    externalDeposit: {},
    internalDeposit: {},
    essential: {},
    discretionary: {},
    deposit: {},
    repay: {}
  };

  const pushGroupItem = (groupKey, label, amt, meta = '') => {
    if (!breakdownGroups[groupKey][label]) {
      breakdownGroups[groupKey][label] = { name: label, amount: 0, count: 0, meta };
    }
    breakdownGroups[groupKey][label].amount += amt;
    breakdownGroups[groupKey][label].count += 1;
  };

  for (const tx of periodTxs) {
    const amt = Number(tx.amount) || 0;
    const catObj = appState.categories.find(c => c.id === tx.categoryId);
    const label = catObj ? catObj.name : (tx.categoryNameSnapshot || '已删除项目');
    const targetAcc = appState.accounts.find(a => a.id === tx.accountId);
    const targetAccName = targetAcc ? targetAcc.name : '未知账户';

    if (tx.kind === 'income') {
      totalIncome += amt;
      pushGroupItem('income', label, amt, targetAccName);
      const srcKey = `income_${label}`;
      if (!inflowBySource[srcKey]) {
        inflowBySource[srcKey] = {
          name: label,
          sourceType: '主营/常规收入',
          targetAccounts: new Set(),
          count: 0,
          amount: 0
        };
      }
      inflowBySource[srcKey].amount += amt;
      inflowBySource[srcKey].count += 1;
      inflowBySource[srcKey].targetAccounts.add(targetAccName);
    } else if (tx.kind === 'expense') {
      if (tx.subType === 'discretionary') {
        discretionaryExpense += amt;
        pushGroupItem('discretionary', label, amt, targetAccName);
      } else {
        essentialExpense += amt;
        pushGroupItem('essential', label, amt, targetAccName);
      }
      if (!expenseByCategory[label]) {
        expenseByCategory[label] = { name: label, amount: 0, subType: tx.subType || 'essential' };
      }
      expenseByCategory[label].amount += amt;
    } else if (tx.kind === 'deposit') {
      totalDeposit += amt;
      pushGroupItem('deposit', label, amt, tx.sourceMode === 'internal' ? '内部转存' : '外部存入');
      if (tx.sourceMode !== 'internal') {
        externalDeposit += amt;
        pushGroupItem('externalDeposit', label, amt, targetAccName);
        const srcKey = `ext_${label}`;
        if (!inflowBySource[srcKey]) {
          inflowBySource[srcKey] = {
            name: label,
            sourceType: '外部直接存入',
            targetAccounts: new Set(),
            count: 0,
            amount: 0
          };
        }
        inflowBySource[srcKey].amount += amt;
        inflowBySource[srcKey].count += 1;
        inflowBySource[srcKey].targetAccounts.add(targetAccName);
      } else {
        internalDeposit += amt;
        pushGroupItem('internalDeposit', label, amt, targetAccName);
      }
    } else if (tx.kind === 'repay') {
      totalRepay += amt;
      pushGroupItem('repay', label, amt, targetAccName);
    }
  }

  const totalNewInflow = totalIncome + externalDeposit;
  const totalExpense = essentialExpense + discretionaryExpense;
  const netProfit = totalIncome - totalExpense;
  const totalWealthCreated = totalNewInflow - totalExpense;
  const freeCashAfterEssential = totalIncome - essentialExpense;
  const freeCashFlow = totalNewInflow - totalExpense - totalRepay;
  const netCashFlow = totalNewInflow - totalExpense - totalRepay;

  const savingsRate = totalNewInflow > 0
    ? Number((((totalNewInflow - totalExpense) / totalNewInflow) * 100).toFixed(1))
    : 0;
  const discretionaryExpenseRatio = totalExpense > 0
    ? Number(((discretionaryExpense / totalExpense) * 100).toFixed(1))
    : 0;
  const discretionaryInflowRatio = totalNewInflow > 0
    ? Number(((discretionaryExpense / totalNewInflow) * 100).toFixed(1))
    : 0;

  const dailyInflow = Number((totalNewInflow / periodDays).toFixed(2));
  const dailyExpense = Number((totalExpense / periodDays).toFixed(2));
  const dailyNet = Number((totalWealthCreated / periodDays).toFixed(2));

  const sortGroup = (obj) => Object.values(obj)
    .map(item => ({ ...item, amount: Number(item.amount.toFixed(2)) }))
    .sort((a, b) => b.amount - a.amount);

  const fundSourcesList = Object.values(inflowBySource)
    .map(item => ({
      ...item,
      amount: Number(item.amount.toFixed(2)),
      accountsDisplay: Array.from(item.targetAccounts).join('、')
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    periodTxs,
    periodDays,
    totalIncome: Number(totalIncome.toFixed(2)),
    externalDeposit: Number(externalDeposit.toFixed(2)),
    internalDeposit: Number(internalDeposit.toFixed(2)),
    totalTransfer: Number(totalTransfer.toFixed(2)),
    totalNewInflow: Number(totalNewInflow.toFixed(2)),
    essentialExpense: Number(essentialExpense.toFixed(2)),
    discretionaryExpense: Number(discretionaryExpense.toFixed(2)),
    totalExpense: Number(totalExpense.toFixed(2)),
    totalDeposit: Number(totalDeposit.toFixed(2)),
    totalRepay: Number(totalRepay.toFixed(2)),
    netProfit: Number(netProfit.toFixed(2)),
    totalWealthCreated: Number(totalWealthCreated.toFixed(2)),
    freeCashAfterEssential: Number(freeCashAfterEssential.toFixed(2)),
    freeCashFlow: Number(freeCashFlow.toFixed(2)),
    netCashFlow: Number(netCashFlow.toFixed(2)),
    savingsRate,
    discretionaryExpenseRatio,
    discretionaryInflowRatio,
    dailyInflow,
    dailyExpense,
    dailyNet,
    expenseByCategory: Object.values(expenseByCategory).sort((a, b) => b.amount - a.amount),
    fundSourcesList,
    categoryBreakdowns: {
      income: sortGroup(breakdownGroups.income),
      externalDeposit: sortGroup(breakdownGroups.externalDeposit),
      internalDeposit: sortGroup(breakdownGroups.internalDeposit),
      essential: sortGroup(breakdownGroups.essential),
      discretionary: sortGroup(breakdownGroups.discretionary),
      deposit: sortGroup(breakdownGroups.deposit),
      repay: sortGroup(breakdownGroups.repay),
      allInflow: [...sortGroup(breakdownGroups.income), ...sortGroup(breakdownGroups.externalDeposit)].sort((a, b) => b.amount - a.amount),
      allExpense: Object.values(expenseByCategory).map(x => ({ name: x.name, amount: Number(x.amount.toFixed(2)), count: 0, meta: x.subType === 'discretionary' ? '非必要' : '维持' })).sort((a, b) => b.amount - a.amount)
    }
  };
}

function computeRecentPeriodsAverage(bounds, count = 3) {
  const series = computeWealthTrendSeries(bounds, count);
  if (!series || series.length === 0) {
    return { avgInflow: 0, avgExpense: 0, avgNetDelta: 0 };
  }
  const n = series.length;
  const sumIn = series.reduce((s, x) => s + (Number(x.inflow) || 0), 0);
  const sumEx = series.reduce((s, x) => s + (Number(x.expense) || 0), 0);
  const sumNet = series.reduce((s, x) => s + ((Number(x.inflow) || 0) - (Number(x.expense) || 0)), 0);
  return {
    avgInflow: Number((sumIn / n).toFixed(2)),
    avgExpense: Number((sumEx / n).toFixed(2)),
    avgNetDelta: Number((sumNet / n).toFixed(2))
  };
}

function computeFinancialHealthMetrics(snap, metrics, bounds) {
  let total3mEssential = 0;
  let activeMonths = 0;
  for (let i = 0; i < 3; i++) {
    let y = currentYear;
    let m = currentMonth - i;
    while (m < 1) {
      m += 12;
      y -= 1;
    }
    const mb = buildBoundsForMonth(y, m);
    const mm = computePeriodMetrics(mb.startStr, mb.endStr);
    if (mm.essentialExpense > 0) {
      total3mEssential += mm.essentialExpense;
      activeMonths += 1;
    }
  }

  let avgMonthlyEssential = activeMonths > 0 ? total3mEssential / activeMonths : 0;
  if (avgMonthlyEssential <= 0 && metrics.essentialExpense > 0) {
    avgMonthlyEssential = bounds.mode === 'year'
      ? metrics.essentialExpense / 12
      : (bounds.mode === 'week' ? metrics.essentialExpense * 4.33 : metrics.essentialExpense);
  }

  const runwayMonths = avgMonthlyEssential > 0
    ? Number((snap.liquidCash / avgMonthlyEssential).toFixed(1))
    : null;

  let runwayStatus = '待积累基础开支数据';
  let runwayColor = 'var(--text-secondary)';
  if (runwayMonths !== null) {
    if (runwayMonths >= 6) {
      runwayStatus = '护城河充足 (≥6个月安全线)';
      runwayColor = '#34D399';
    } else if (runwayMonths >= 3) {
      runwayStatus = '稳健安全 (建议冲刺6个月)';
      runwayColor = '#60A5FA';
    } else if (runwayMonths >= 1) {
      runwayStatus = '起步储备 (需持续补充现金池)';
      runwayColor = '#FBBF24';
    } else {
      runwayStatus = '防御偏薄 (建议优先留存应急金)';
      runwayColor = '#F87171';
    }
  }

  const totalInflow = metrics.totalNewInflow;
  const essentialRatio = totalInflow > 0
    ? Number(((metrics.essentialExpense / totalInflow) * 100).toFixed(1))
    : 0;
  const discretionaryRatio = totalInflow > 0
    ? Number(((metrics.discretionaryExpense / totalInflow) * 100).toFixed(1))
    : 0;

  let essentialNote = '本周期暂无新增资金流入';
  if (totalInflow > 0) {
    if (essentialRatio <= 40) {
      essentialNote = `自律极佳 · 弹性消费占 ${discretionaryRatio}%`;
    } else if (essentialRatio <= 65) {
      essentialNote = `结构健康 · 弹性消费占 ${discretionaryRatio}%`;
    } else {
      essentialNote = `刚性成本偏高 · 弹性占 ${discretionaryRatio}%`;
    }
  }

  const debtCoverRatio = snap.totalDebt > 0
    ? Number((snap.liquidCash / snap.totalDebt).toFixed(2))
    : null;

  let debtCoverStatus = '零负债状态 · 财务完全无债一身轻';
  let debtCoverColor = '#34D399';
  if (snap.totalDebt > 0) {
    if (debtCoverRatio >= 2) {
      debtCoverStatus = `流动资金可 ${debtCoverRatio} 倍覆盖负债`;
      debtCoverColor = '#34D399';
    } else if (debtCoverRatio >= 1) {
      debtCoverStatus = `流动资金可 ${debtCoverRatio} 倍全额覆盖`;
      debtCoverColor = '#60A5FA';
    } else {
      debtCoverStatus = `流动资金覆盖 ${Math.round(debtCoverRatio * 100)}% 负债`;
      debtCoverColor = '#FBBF24';
    }
  }

  return {
    avgMonthlyEssential: Number(avgMonthlyEssential.toFixed(2)),
    runwayMonths,
    runwayStatus,
    runwayColor,
    essentialRatio,
    discretionaryRatio,
    essentialNote,
    debtCoverRatio,
    debtCoverStatus,
    debtCoverColor
  };
}

function computeWealthTrendSeries(bounds, pointsCount = 6) {
  const series = [];

  if (bounds.mode === 'year') {
    const startYear = currentYear - (pointsCount - 1);
    for (let i = 0; i < pointsCount; i++) {
      const y = startYear + i;
      const yb = buildBoundsForYear(y);
      const snapEnd = computeAssetsSnapshot(yb.endStr);
      const snapPrev = computeAssetsSnapshot(yb.prevEndStr);
      const metrics = computePeriodMetrics(yb.startStr, yb.endStr);
      series.push({
        label: `${String(y).slice(-2)}年`,
        fullLabel: `${y}全年`,
        netWorth: snapEnd.netWorth,
        prevNetWorth: snapPrev.netWorth,
        netDelta: Number((snapEnd.netWorth - snapPrev.netWorth).toFixed(2)),
        inflow: metrics.totalNewInflow,
        expense: metrics.totalExpense
      });
    }
    return series;
  }

  if (bounds.mode === 'week') {
    const anchorDt = parseDateISO(reportWeekAnchor);
    for (let i = pointsCount - 1; i >= 0; i--) {
      const dt = new Date(anchorDt);
      dt.setDate(anchorDt.getDate() - i * 7);
      const wk = getWeekRange(formatDateISO(dt));
      const prevDt = new Date(dt);
      prevDt.setDate(dt.getDate() - 7);
      const prevWk = getWeekRange(formatDateISO(prevDt));
      const snapEnd = computeAssetsSnapshot(wk.endStr);
      const snapPrev = computeAssetsSnapshot(prevWk.endStr);
      const metrics = computePeriodMetrics(wk.startStr, wk.endStr);
      const parts = wk.endStr.split('-');
      series.push({
        label: `${Number(parts[1])}/${Number(parts[2])}`,
        fullLabel: wk.label,
        netWorth: snapEnd.netWorth,
        prevNetWorth: snapPrev.netWorth,
        netDelta: Number((snapEnd.netWorth - snapPrev.netWorth).toFixed(2)),
        inflow: metrics.totalNewInflow,
        expense: metrics.totalExpense
      });
    }
    return series;
  }

  for (let i = pointsCount - 1; i >= 0; i--) {
    let y = currentYear;
    let m = currentMonth - i;
    while (m < 1) {
      m += 12;
      y -= 1;
    }
    const mb = buildBoundsForMonth(y, m);
    const snapEnd = computeAssetsSnapshot(mb.endStr);
    const snapPrev = computeAssetsSnapshot(mb.prevEndStr);
    const metrics = computePeriodMetrics(mb.startStr, mb.endStr);
    series.push({
      label: `${m}月`,
      fullLabel: `${y}年${m}月`,
      netWorth: snapEnd.netWorth,
      prevNetWorth: snapPrev.netWorth,
      netDelta: Number((snapEnd.netWorth - snapPrev.netWorth).toFixed(2)),
      inflow: metrics.totalNewInflow,
      expense: metrics.totalExpense
    });
  }

  return series;
}

function getPreviousPeriodBounds(bounds) {
  if (bounds.mode === 'year') {
    return buildBoundsForYear(currentYear - 1);
  }
  if (bounds.mode === 'week') {
    const prevAnchorDt = parseDateISO(reportWeekAnchor);
    prevAnchorDt.setDate(prevAnchorDt.getDate() - 7);
    const prevWeek = getWeekRange(formatDateISO(prevAnchorDt));
    return {
      mode: 'week',
      label: prevWeek.label,
      startStr: prevWeek.startStr,
      endStr: prevWeek.endStr
    };
  }
  let prevY = currentYear;
  let prevM = currentMonth - 1;
  if (prevM < 1) {
    prevM = 12;
    prevY -= 1;
  }
  return buildBoundsForMonth(prevY, prevM);
}

/* ==========================================================================
   finance.js — 核心数据状态、本地持久化存储、实时余额与财报/成就计算引擎
   ========================================================================== */
const STORAGE_KEY = 'zhijian_ledger_v1_clean';
const LOCAL_META_KEY = 'zhijian_ledger_sync_meta_v1';

function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const LIQUID_EXCLUDE_KEYWORDS = ['epf', '公积金', '定投', '定期'];

const _initNow = new Date();
let homeYear = _initNow.getFullYear();
let homeMonth = _initNow.getMonth() + 1; // 主页独立月份状态 1 - 12
let currentYear = _initNow.getFullYear();
let currentMonth = _initNow.getMonth() + 1; // 报告与流水页周期状态 1 - 12
let currentView = 'home'; // 'home' | 'detail' | 'ledger'
let reportPeriodMode = 'month'; // 'year' | 'month' | 'week'
let reportWeekAnchor = getTodayISO(); // 周视图基准日期 YYYY-MM-DD
let ledgerFilterMode = 'all'; // 'all' | 'inflow' | 'income' | 'ext_deposit' | 'transfer'
let ledgerAccountFilter = 'all';
let ledgerSearchQuery = '';
let activeHistoryCategoryId = null;
let pendingDeleteCategoryId = null;
let pendingDeleteAccountId = null;

let appState = {
  accounts: [],
  categories: [],
  transactions: [],
  transfers: []
};

/* ==========================================================================
   本地同步元数据（时间戳 + 未同步脏标记，防止云端旧数据覆盖本地新账）
   ========================================================================== */
function getLocalSyncMeta() {
  try {
    const raw = localStorage.getItem(LOCAL_META_KEY);
    if (!raw) return { updatedAt: 0, dirty: false };
    const parsed = JSON.parse(raw);
    return {
      updatedAt: Number(parsed?.updatedAt) || 0,
      dirty: Boolean(parsed?.dirty)
    };
  } catch (e) {
    return { updatedAt: 0, dirty: false };
  }
}

function setLocalSyncMeta(meta) {
  try {
    localStorage.setItem(LOCAL_META_KEY, JSON.stringify({
      updatedAt: Number(meta?.updatedAt) || 0,
      dirty: Boolean(meta?.dirty)
    }));
  } catch (e) {}
}

function markLocalSynced(remoteUpdatedAt = Date.now()) {
  setLocalSyncMeta({
    updatedAt: Number(remoteUpdatedAt) || Date.now(),
    dirty: false
  });
}

function replaceAppState(nextState) {
  appState = {
    accounts: Array.isArray(nextState?.accounts) ? nextState.accounts : [],
    categories: Array.isArray(nextState?.categories) ? nextState.categories : [],
    transactions: Array.isArray(nextState?.transactions) ? nextState.transactions : [],
    transfers: Array.isArray(nextState?.transfers) ? nextState.transfers : []
  };
}

window.getLocalSyncMeta = getLocalSyncMeta;
window.setLocalSyncMeta = setLocalSyncMeta;
window.markLocalSynced = markLocalSynced;
window.replaceAppState = replaceAppState;

/* ==========================================================================
   财富里程碑段位阶梯（动态激励与阶段成就目标）
   ========================================================================== */
const WEALTH_TIERS = [
  { min: -Infinity, target: 1000, title: '初砚启明', badge: '一阶·启明', desc: '建立清晰账本，迈出第一笔正结余' },
  { min: 1000, target: 3000, title: '积微成溪', badge: '二阶·积微', desc: '涓滴成流，应急备用金初见雏形' },
  { min: 3000, target: 6000, title: '清流蓄水', badge: '三阶·蓄水', desc: '日常现金流稳健可控，心中不慌' },
  { min: 6000, target: 10000, title: '破万立基', badge: '四阶·立基', desc: '抗风险护城河成形，稳步迈向五位数' },
  { min: 10000, target: 20000, title: '青云蓄势', badge: '五阶·蓄势', desc: '从存钱走向复利配置的关键跃迁' },
  { min: 20000, target: 35000, title: '行健致远', badge: '六阶·行健', desc: '自律与积累开始产生从容底气' },
  { min: 35000, target: 50000, title: '磐石守心', badge: '七阶·磐石', desc: '拥有坚实的财务底气与生活选择权' },
  { min: 50000, target: 100000, title: '星河十万', badge: '八阶·星河', desc: '向六位数净资产里程碑稳步进发' },
  { min: 100000, target: 200000, title: '复利乘风', badge: '九阶·乘风', desc: '资产规模效应显现，复利开始发力' },
  { min: 200000, target: 500000, title: '沧溟聚势', badge: '十阶·沧溟', desc: '构建长期被动收入的坚固底座' },
  { min: 500000, target: 1000000, title: '凌云揽月', badge: '十一阶·揽月', desc: '向百万净资产巅峰从容冲刺' },
  { min: 1000000, target: 3000000, title: '扶摇自在', badge: '至境·自在', desc: '时间与资本的双重掌控者' }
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

  // 境位细分（初境 / 进境 / 圆满），让长区间也有清晰的阶段突破感
  let subStage = '初境';
  if (progressPct >= 66.7) subStage = '圆满冲刺';
  else if (progressPct >= 33.4) subStage = '进境';

  return {
    tierIdx: tierIdx + 1,
    badge: tier.badge,
    subStage,
    title: tier.title,
    desc: tier.desc,
    target: tier.target,
    progressPct: Number(progressPct.toFixed(1)),
    remaining: Number(remaining.toFixed(2))
  };
}

/* ==========================================================================
   双引擎本地存储读写 (localStorage + IndexedDB + 云端桥接)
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
    transfers: []
  };
  saveState(skipCloud);
}

function saveState(skipCloud = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {}
  writeToIDB(appState);

  if (!skipCloud) {
    setLocalSyncMeta({ updatedAt: Date.now(), dirty: true });
    if (typeof window.scheduleCloudPush === 'function') {
      window.scheduleCloudPush();
    }
  }
}

function generateId(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

/* ==========================================================================
   实时余额与历史快照核心引擎 (Single Source of Truth)
   ========================================================================== */
const VALID_ACCOUNT_CATEGORIES = ['bank', 'invest', 'fd', 'epf'];

function getAccountCategory(acc) {
  if (!acc || typeof acc !== 'object') return 'bank';
  if (VALID_ACCOUNT_CATEGORIES.includes(acc.accountCategory)) {
    return acc.accountCategory;
  }
  if (acc.isInvestment) return 'invest';
  return 'bank';
}

function isLockedPoolAccount(accOrName) {
  if (!accOrName) return false;
  if (typeof accOrName === 'object') {
    const cat = getAccountCategory(accOrName);
    if (cat === 'fd' || cat === 'epf') return true;
    if (accOrName.poolType === 'locked') return true;
    if (VALID_ACCOUNT_CATEGORIES.includes(accOrName.accountCategory)) {
      return false;
    }
    if (accOrName.poolType === 'liquid') return false;
    const lower = (accOrName.name || '').toLowerCase();
    return LIQUID_EXCLUDE_KEYWORDS.some(k => lower.includes(k));
  }
  const lower = String(accOrName).toLowerCase();
  return LIQUID_EXCLUDE_KEYWORDS.some(k => lower.includes(k));
}

function isNonLiquidAccountName(name) {
  return isLockedPoolAccount(name);
}

function hasInvestValuation(acc) {
  if (!acc || typeof acc !== 'object') return false;
  if (Array.isArray(acc.valuationHistory) && acc.valuationHistory.some(h => h && h.date && isFinite(Number(h.value)))) {
    return true;
  }
  const mv = Number(acc.marketValue);
  return acc.marketValue != null && acc.marketValue !== '' && isFinite(mv);
}

function getInvestValuationHistory(acc) {
  const list = [];
  if (!acc || typeof acc !== 'object') return list;
  if (Array.isArray(acc.valuationHistory)) {
    for (const item of acc.valuationHistory) {
      const val = Number(item?.value);
      const dt = typeof item?.date === 'string' ? item.date.trim() : '';
      if (dt && isFinite(val) && val >= 0) {
        list.push({
          date: dt,
          value: Number(val.toFixed(2)),
          updatedAt: Number(item?.updatedAt) || 0
        });
      }
    }
  }
  // 兼容旧数据：若仅有 marketValue + valueDate，补入内存视图
  const mv = Number(acc.marketValue);
  const vd = typeof acc.valueDate === 'string' ? acc.valueDate.trim() : '';
  if (vd && acc.marketValue != null && acc.marketValue !== '' && isFinite(mv) && mv >= 0) {
    if (!list.some(h => h.date === vd)) {
      list.push({
        date: vd,
        value: Number(mv.toFixed(2)),
        updatedAt: Number(acc.valueUpdatedAt) || 0
      });
    }
  }
  list.sort((a, b) => a.date.localeCompare(b.date));
  return list;
}

function upsertInvestValuation(acc, dateStr, valueNum, updatedAt = Date.now()) {
  if (!acc || typeof acc !== 'object') return;
  const cleanDate = typeof dateStr === 'string' ? dateStr.trim() : '';
  const cleanVal = Number(Number(valueNum).toFixed(2));
  if (!cleanDate || !isFinite(cleanVal) || cleanVal < 0) return;

  const history = getInvestValuationHistory(acc);
  const idx = history.findIndex(h => h.date === cleanDate);
  if (idx !== -1) {
    history[idx] = { date: cleanDate, value: cleanVal, updatedAt };
  } else {
    history.push({ date: cleanDate, value: cleanVal, updatedAt });
  }
  history.sort((a, b) => a.date.localeCompare(b.date));
  acc.valuationHistory = history;

  // 始终以日期最新的一条快照作为当前 marketValue / valueDate，防止补录历史市值覆盖最新现值
  const latest = history[history.length - 1];
  acc.marketValue = latest.value;
  acc.valueDate = latest.date;
  acc.valueUpdatedAt = Math.max(Number(latest.updatedAt) || 0, Number(updatedAt) || 0);
}

function getInvestEffectiveValue(acc, costBalance, upToDateStr = null) {
  const fallback = Number((Number(costBalance) || 0).toFixed(2));
  if (!acc || typeof acc !== 'object') return fallback;

  const history = getInvestValuationHistory(acc);
  if (history.length > 0) {
    if (!upToDateStr) {
      return history[history.length - 1].value;
    }
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].date <= upToDateStr) {
        return history[i].value;
      }
    }
    return fallback;
  }

  // 旧数据无 valueDate 时，仅在当前实时视图(!upToDateStr)使用 marketValue，防止穿越到历史月份
  const mv = Number(acc.marketValue);
  if (acc.marketValue != null && acc.marketValue !== '' && isFinite(mv)) {
    const vd = typeof acc.valueDate === 'string' ? acc.valueDate.trim() : '';
    if (!upToDateStr || (vd && upToDateStr >= vd)) {
      return Number(mv.toFixed(2));
    }
  }
  return fallback;
}

function hasInvestValueStale(acc) {
  if (!acc || typeof acc !== 'object') return false;
  if (!hasInvestValuation(acc)) return false;

  const history = getInvestValuationHistory(acc);
  const latest = history.length > 0 ? history[history.length - 1] : null;
  const valDate = latest ? latest.date : (typeof acc.valueDate === 'string' ? acc.valueDate.trim() : '');
  const valUpdatedAt = Number(latest?.updatedAt) || Number(acc.valueUpdatedAt) || 0;
  if (!valDate) return false;

  const isAfterSnapshot = (rec) => {
    if (!rec || !rec.date) return false;
    if (rec.date > valDate) return true;
    if (rec.date === valDate) {
      const recTs = Number(rec.createdAt) || 0;
      if (valUpdatedAt > 0 && recTs > 0 && recTs > valUpdatedAt) {
        return true;
      }
    }
    return false;
  };

  for (const t of appState.transactions) {
    if (!t) continue;
    if ((t.accountId === acc.id || t.fromAccountId === acc.id) && isAfterSnapshot(t)) {
      return true;
    }
  }
  for (const tr of appState.transfers) {
    if (!tr) continue;
    if ((tr.toAccountId === acc.id || tr.fromAccountId === acc.id) && isAfterSnapshot(tr)) {
      return true;
    }
  }
  return false;
}



/* ==========================================================================
   定存 (FD) 利息与到期计算引擎（单利按日/365，无日期时按月数/12，兼容旧账户）
   ========================================================================== */
function parseDateUTC(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function daysBetweenISO(fromStr, toStr) {
  const a = parseDateUTC(fromStr);
  const b = parseDateUTC(toStr);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86400000);
}

function addMonthsISO(dateStr, months) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  const addM = Number(months);
  if (!m || !isFinite(addM) || addM <= 0) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + Math.round(addM);
  const d = Number(m[3]);
  const targetYear = y + Math.floor(mo / 12);
  const targetMonth = ((mo % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function computeFdMetrics(acc, todayStr = getTodayISO()) {
  const principal = Number((acc && acc.currentBalance != null ? Number(acc.currentBalance) : calculateAccountBalance(acc?.id, null)).toFixed(2));
  const rate = Number(acc?.fdRate) > 0 ? Number(acc.fdRate) : 0;
  const startDate = typeof acc?.fdStartDate === 'string' ? acc.fdStartDate.trim() : '';
  const maturityDate = typeof acc?.fdMaturityDate === 'string' ? acc.fdMaturityDate.trim() : '';
  const tenureMonths = Number(acc?.fdTenureMonths) > 0 ? Math.round(Number(acc.fdTenureMonths)) : 0;

  let expectedInterest = 0;
  let durationDays = null;
  if (startDate && maturityDate) {
    const diff = daysBetweenISO(startDate, maturityDate);
    if (diff !== null && diff > 0) {
      durationDays = diff;
      if (rate > 0 && principal > 0) {
        expectedInterest = Number((principal * (rate / 100) * (diff / 365)).toFixed(2));
      }
    }
  } else if (tenureMonths > 0 && rate > 0 && principal > 0) {
    expectedInterest = Number((principal * (rate / 100) * (tenureMonths / 12)).toFixed(2));
  }

  const maturityTotal = Number((principal + expectedInterest).toFixed(2));
  const daysRemaining = maturityDate ? daysBetweenISO(todayStr, maturityDate) : null;

  let status = 'unset';
  if (daysRemaining !== null) {
    if (daysRemaining <= 0) status = 'matured';
    else if (daysRemaining <= 30) status = 'soon';
    else status = 'active';
  }

  return {
    principal,
    rate,
    startDate,
    maturityDate,
    tenureMonths,
    durationDays,
    expectedInterest,
    maturityTotal,
    daysRemaining,
    status
  };
}

function computeFdPortfolioSummary(fdAccounts, todayStr = getTodayISO()) {
  let totalPrincipal = 0;
  let totalExpectedInterest = 0;
  let weightedRateNum = 0;
  let weightedRateDen = 0;
  let maturedCount = 0;
  let soonCount = 0;
  let nearestFd = null;

  for (const acc of (fdAccounts || [])) {
    const m = computeFdMetrics(acc, todayStr);
    totalPrincipal += m.principal;
    totalExpectedInterest += m.expectedInterest;
    if (m.rate > 0 && m.principal > 0) {
      weightedRateNum += m.rate * m.principal;
      weightedRateDen += m.principal;
    }
    if (m.status === 'matured') maturedCount += 1;
    else if (m.status === 'soon') soonCount += 1;
    if (m.maturityDate && m.daysRemaining !== null) {
      if (!nearestFd || m.daysRemaining < nearestFd.daysRemaining) {
        nearestFd = { acc, ...m };
      }
    }
  }

  return {
    totalPrincipal: Number(totalPrincipal.toFixed(2)),
    totalExpectedInterest: Number(totalExpectedInterest.toFixed(2)),
    weightedRate: weightedRateDen > 0 ? Number((weightedRateNum / weightedRateDen).toFixed(2)) : 0,
    maturedCount,
    soonCount,
    nearestFd
  };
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
        const fromAcc = appState.accounts.find(a => a.id === accountId);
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


// ---- EPF 独立派息记录（本金与收入/互转严格分离，仅手动更新现值才计入派息） ----
function getEpfInterestHistory(acc) {
  if (!acc || !Array.isArray(acc.epfInterestHistory)) return [];
  return acc.epfInterestHistory
    .filter(item => item && item.date && isFinite(Number(item.interestDelta)))
    .map(item => ({
      date: String(item.date).trim(),
      totalBalance: Number(Number(item.totalBalance || 0).toFixed(2)),
      costAtUpdate: Number(Number(item.costAtUpdate || 0).toFixed(2)),
      interestDelta: Number(Number(item.interestDelta || 0).toFixed(2)),
      updatedAt: Number(item.updatedAt || 0)
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.updatedAt - b.updatedAt));
}

function getEpfInterestTotal(acc, upToDateStr = null) {
  const hist = getEpfInterestHistory(acc);
  let sum = 0;
  for (const item of hist) {
    if (upToDateStr && item.date > upToDateStr) continue;
    sum += item.interestDelta;
  }
  return Number(sum.toFixed(2));
}

function addEpfDividendSnapshot(acc, dateStr, newTotalBalance, costBalanceAtUpdate) {
  if (!acc || typeof acc !== 'object') return null;
  const cleanDate = (typeof dateStr === 'string' && dateStr.trim()) ? dateStr.trim() : formatDateISO(new Date());
  const cleanTotal = Number(Number(newTotalBalance).toFixed(2));
  const cleanCost = Number(Number(costBalanceAtUpdate).toFixed(2));
  if (!isFinite(cleanTotal) || cleanTotal < 0) return null;

  const prevInterest = getEpfInterestTotal(acc, null);
  const expectedBefore = Number((cleanCost + prevInterest).toFixed(2));
  const interestDelta = Number((cleanTotal - expectedBefore).toFixed(2));

  if (!Array.isArray(acc.epfInterestHistory)) {
    acc.epfInterestHistory = [];
  }
  acc.epfInterestHistory.push({
    date: cleanDate,
    totalBalance: cleanTotal,
    costAtUpdate: cleanCost,
    interestDelta,
    updatedAt: Date.now()
  });
  acc.epfInterestHistory.sort((a, b) => String(a.date).localeCompare(String(b.date)) || ((Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0)));

  return {
    interestDelta,
    totalInterest: Number((prevInterest + interestDelta).toFixed(2))
  };
}

function computeAssetsSnapshot(upToDateStr = null) {
  let totalAssets = 0;
  let totalDebt = 0;
  let liquidCash = 0;
  let investAssets = 0;
  let lockedAssets = 0;
  let bankTotal = 0;
  let bankDebt = 0;
  let fdTotal = 0;
  let fdCount = 0;
  let epfTotal = 0;
  let epfCount = 0;

  // 单次遍历初始化各账户余额，避免每个账户重复扫描全量流水
  const balanceMap = new Map();
  const typeMap = new Map();
  for (const acc of appState.accounts) {
    balanceMap.set(acc.id, Number(acc.initialBalance) || 0);
    typeMap.set(acc.id, acc.type === 'liability');
  }

  for (const tx of appState.transactions) {
    if (upToDateStr && tx.date > upToDateStr) continue;
    const amt = Number(tx.amount) || 0;
    if (tx.kind === 'income') {
      if (balanceMap.has(tx.accountId)) {
        const isLiab = typeMap.get(tx.accountId);
        balanceMap.set(tx.accountId, balanceMap.get(tx.accountId) + (isLiab ? -amt : amt));
      }
    } else if (tx.kind === 'expense') {
      if (balanceMap.has(tx.accountId)) {
        const isLiab = typeMap.get(tx.accountId);
        balanceMap.set(tx.accountId, balanceMap.get(tx.accountId) + (isLiab ? amt : -amt));
      }
    } else if (tx.kind === 'repay') {
      if (balanceMap.has(tx.accountId)) {
        const isLiab = typeMap.get(tx.accountId);
        balanceMap.set(tx.accountId, balanceMap.get(tx.accountId) + (isLiab ? -amt : amt));
      }
      if (tx.fromAccountId && balanceMap.has(tx.fromAccountId)) {
        const isFromLiab = typeMap.get(tx.fromAccountId);
        balanceMap.set(tx.fromAccountId, balanceMap.get(tx.fromAccountId) + (isFromLiab ? amt : -amt));
      }
    } else if (tx.kind === 'deposit') {
      if (balanceMap.has(tx.accountId)) {
        const isLiab = typeMap.get(tx.accountId);
        balanceMap.set(tx.accountId, balanceMap.get(tx.accountId) + (isLiab ? -amt : amt));
      }
      if (tx.sourceMode === 'internal' && tx.fromAccountId && balanceMap.has(tx.fromAccountId)) {
        const isFromLiab = typeMap.get(tx.fromAccountId);
        balanceMap.set(tx.fromAccountId, balanceMap.get(tx.fromAccountId) + (isFromLiab ? amt : -amt));
      }
    }
  }

  for (const tr of appState.transfers) {
    if (upToDateStr && tr.date > upToDateStr) continue;
    const amt = Number(tr.amount) || 0;
    if (balanceMap.has(tr.fromAccountId)) {
      const isLiab = typeMap.get(tr.fromAccountId);
      balanceMap.set(tr.fromAccountId, balanceMap.get(tr.fromAccountId) + (isLiab ? amt : -amt));
    }
    if (balanceMap.has(tr.toAccountId)) {
      const isLiab = typeMap.get(tr.toAccountId);
      balanceMap.set(tr.toAccountId, balanceMap.get(tr.toAccountId) + (isLiab ? -amt : amt));
    }
  }

  const accountDetails = appState.accounts.map(acc => {
    const rawBal = Number((balanceMap.get(acc.id) || 0).toFixed(2));
    const accountCategory = getAccountCategory(acc);
    let effectiveBal = rawBal;
    let costBalance = rawBal;

    if (acc.type === 'liability') {
      totalDebt += rawBal;
      bankDebt += rawBal;
    } else if (accountCategory === 'invest' || acc.isInvestment) {
      effectiveBal = getInvestEffectiveValue(acc, rawBal, upToDateStr);
      totalAssets += effectiveBal;
      investAssets += effectiveBal;
    } else if (accountCategory === 'epf') {
      const epfInterest = getEpfInterestTotal(acc, upToDateStr);
      effectiveBal = Number((rawBal + epfInterest).toFixed(2));
      totalAssets += effectiveBal;
      epfTotal += effectiveBal;
      epfCount += 1;
      if (!isLockedPoolAccount(acc)) {
        liquidCash += effectiveBal;
      } else {
        lockedAssets += effectiveBal;
      }
    } else {
      totalAssets += rawBal;
      if (accountCategory === 'fd') {
        fdTotal += rawBal;
        fdCount += 1;
      } else {
        bankTotal += rawBal;
      }

      if (!isLockedPoolAccount(acc)) {
        liquidCash += rawBal;
      } else {
        lockedAssets += rawBal;
      }
    }

    return {
      ...acc,
      accountCategory,
      costBalance: Number(costBalance.toFixed(2)),
      currentBalance: Number(effectiveBal.toFixed(2))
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
    bankTotal: Number(bankTotal.toFixed(2)),
    bankDebt: Number(bankDebt.toFixed(2)),
    fdTotal: Number(fdTotal.toFixed(2)),
    fdCount,
    epfTotal: Number(epfTotal.toFixed(2)),
    epfCount,
    debtRatio,
    accountDetails
  };
}

function getAccountMonthInflow(accId) {
  const mKey = getMonthKey(homeYear, homeMonth);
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
    const targetAccName = targetAcc ? targetAcc.name : (tx.accountNameSnapshot || '未知账户');

    if (tx.kind === 'income') {
      totalIncome += amt;
      pushGroupItem('income', label, amt, targetAccName);
      const srcKey = `income_${label}`;
      if (!inflowBySource[srcKey]) {
        inflowBySource[srcKey] = {
          name: label,
          sourceType: '日常收入',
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
  // 自由现金流（扣除全部消费与偿债支出后真正可自由支配的余粮）
  const freeCashFlow = totalNewInflow - totalExpense - totalRepay;
  // 实际流动现金池净变动（不计入锁定/外部未进流动池的差异，直观反映真实余粮）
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
  // 1. 计算近3个月（含当前基准月）月均维持性支出，用于精确估算应急生存月数 (Runway)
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

  // 2. 刚性消费比 (维持性支出 / 周期新增总流入) & 弹性消费占比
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

  // 3. 债务覆盖倍数 (流动资金 / 总负债)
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

  // 默认月度模式：回溯最近 pointsCount 个自然月（含当前选定月份）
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

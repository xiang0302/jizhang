/* ==========================================================================
   cloud.js — Firebase Google 登录与按年份分片自动云同步引擎 (突破 1MB 单文档上限)
   架构：
     - users/{uid}/ledger/main        存储 accounts, categories, yearsIndex, schemaVersion: 2
     - users/{uid}/ledger/year_YYYY   按年份分片存储各年 transactions, transfers
     - 自动兼容并无感迁移旧版单文档 (schemaVersion < 2) 中的历史数据
   ========================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDoc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAVmYu103CWL6xqDEAUrLvCRuiD75rMJAI",
  authDomain: "zhijian-ledger.firebaseapp.com",
  projectId: "zhijian-ledger",
  storageBucket: "zhijian-ledger.firebasestorage.app",
  messagingSenderId: "165693740515",
  appId: "1:165693740515:web:bef0e3017cd52977e3fcd6"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (e) {
  db = getFirestore(app);
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let currentCloudUser = null;
let unsubscribeMain = null;
let unsubscribeYearMap = new Map(); // yearKey -> unsubscribe fn
let cloudPushTimer = null;
let isApplyingRemoteUpdate = false;
let hasPendingLocalPush = false;
let isPushingNow = false;

// 分别缓存最近一次与云端一致的快照指纹，用于增量按年推送，避免每次全量上传
let lastKnownMainJson = '';
let lastKnownYearJsonMap = new Map(); // yearKey -> json string
let lastKnownYearsIndex = [];

function safeToast(msg) {
  if (typeof window.showToast === 'function') {
    window.showToast(msg);
  }
}

function safeRenderAll() {
  if (typeof window.renderAll === 'function') {
    window.renderAll();
  }
}

function getLocalMetaSafe() {
  if (typeof window.getLocalSyncMeta === 'function') {
    return window.getLocalSyncMeta();
  }
  return { updatedAt: 0, dirty: false };
}

function markSyncedSafe(ts) {
  if (typeof window.markLocalSynced === 'function') {
    window.markLocalSynced(ts);
  }
}

function getRecordYearKey(rec) {
  const d = rec && typeof rec.date === 'string' ? rec.date.trim() : '';
  if (/^\d{4}/.test(d)) return d.slice(0, 4);
  return 'misc';
}

function groupRecordsByYear(transactions = [], transfers = []) {
  const buckets = new Map();
  const ensure = (y) => {
    if (!buckets.has(y)) buckets.set(y, { transactions: [], transfers: [] });
    return buckets.get(y);
  };
  for (const tx of transactions) {
    if (tx) ensure(getRecordYearKey(tx)).transactions.push(tx);
  }
  for (const tr of transfers) {
    if (tr) ensure(getRecordYearKey(tr)).transfers.push(tr);
  }
  return buckets;
}

function getYearsFromState(state) {
  const buckets = groupRecordsByYear(state?.transactions || [], state?.transfers || []);
  return Array.from(buckets.keys()).sort();
}

function serializeMainPart(state, yearsIndex) {
  return JSON.stringify({
    accounts: Array.isArray(state?.accounts) ? state.accounts : [],
    categories: Array.isArray(state?.categories) ? state.categories : [],
    yearsIndex: Array.isArray(yearsIndex) ? yearsIndex : []
  });
}

function serializeYearPart(transactions = [], transfers = []) {
  return JSON.stringify({
    transactions: Array.isArray(transactions) ? transactions : [],
    transfers: Array.isArray(transfers) ? transfers : []
  });
}

function serializeFullState(state) {
  return JSON.stringify({
    accounts: Array.isArray(state?.accounts) ? state.accounts : [],
    categories: Array.isArray(state?.categories) ? state.categories : [],
    transactions: Array.isArray(state?.transactions) ? state.transactions : [],
    transfers: Array.isArray(state?.transfers) ? state.transfers : []
  });
}

function hasAnyData(state) {
  if (!state) return false;
  return (
    (state.accounts && state.accounts.length > 0) ||
    (state.categories && state.categories.length > 0) ||
    (state.transactions && state.transactions.length > 0) ||
    (state.transfers && state.transfers.length > 0)
  );
}

function mergeArrayById(localArr = [], remoteArr = [], preferLocal = true) {
  const map = new Map();
  const first = preferLocal ? remoteArr : localArr;
  const second = preferLocal ? localArr : remoteArr;

  for (const item of first) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of second) {
    if (item && item.id) map.set(item.id, item);
  }
  return Array.from(map.values());
}

function mergeLedgerStates(localState, remoteState, preferLocal = true) {
  return {
    accounts: mergeArrayById(localState?.accounts, remoteState?.accounts, preferLocal),
    categories: mergeArrayById(localState?.categories, remoteState?.categories, preferLocal),
    transactions: mergeArrayById(localState?.transactions, remoteState?.transactions, preferLocal),
    transfers: mergeArrayById(localState?.transfers, remoteState?.transfers, preferLocal)
  };
}

function updateSnapshotCachesFromState(state) {
  const years = getYearsFromState(state);
  lastKnownYearsIndex = years;
  lastKnownMainJson = serializeMainPart(state, years);
  lastKnownYearJsonMap.clear();
  const buckets = groupRecordsByYear(state?.transactions || [], state?.transfers || []);
  for (const [y, data] of buckets.entries()) {
    lastKnownYearJsonMap.set(y, serializeYearPart(data.transactions, data.transfers));
  }
}

function applyStateLocally(nextState, remoteUpdatedAt = Date.now(), updateCaches = true) {
  isApplyingRemoteUpdate = true;
  try {
    if (typeof window.replaceAppState === 'function') {
      window.replaceAppState(nextState);
    } else {
      appState = nextState;
    }
    if (updateCaches) {
      updateSnapshotCachesFromState(nextState);
    }
    if (typeof window.saveState === 'function') {
      window.saveState(true);
    }
    markSyncedSafe(remoteUpdatedAt);
    safeRenderAll();
  } finally {
    isApplyingRemoteUpdate = false;
  }
}

function updateCloudUI(state, text, user = null) {
  const dot = document.getElementById('cloudSyncDot');
  const label = document.getElementById('cloudSyncLabel');
  const nameEl = document.getElementById('cloudUserName');
  const avatarImg = document.getElementById('cloudUserAvatar');
  const avatarFallback = document.getElementById('cloudAvatarFallback');
  const signInBtn = document.getElementById('btnGoogleSignIn');
  const signOutBtn = document.getElementById('btnGoogleSignOut');

  if (dot) dot.className = 'sync-dot ' + (state || '');
  if (label) label.textContent = text;

  if (user) {
    if (nameEl) nameEl.textContent = user.displayName || user.email || '已登录用户';
    if (user.photoURL && avatarImg) {
      avatarImg.src = user.photoURL;
      avatarImg.classList.remove('hidden');
      if (avatarFallback) avatarFallback.classList.add('hidden');
    } else {
      if (avatarImg) avatarImg.classList.add('hidden');
      if (avatarFallback) avatarFallback.classList.remove('hidden');
    }
    if (signInBtn) signInBtn.classList.add('hidden');
    if (signOutBtn) signOutBtn.classList.remove('hidden');
  } else {
    if (nameEl) nameEl.textContent = '本地离线记账模式';
    if (avatarImg) avatarImg.classList.add('hidden');
    if (avatarFallback) avatarFallback.classList.remove('hidden');
    if (signInBtn) {
      signInBtn.classList.remove('hidden');
      signInBtn.disabled = false;
      signInBtn.style.opacity = '1';
    }
    if (signOutBtn) signOutBtn.classList.add('hidden');
  }
}

function hasLocalData() {
  return hasAnyData(appState);
}

function clearAllListeners() {
  if (unsubscribeMain) {
    unsubscribeMain();
    unsubscribeMain = null;
  }
  for (const unsub of unsubscribeYearMap.values()) {
    try { unsub(); } catch (e) {}
  }
  unsubscribeYearMap.clear();
}

function getMainDocRef(uid) {
  return doc(db, 'users', uid, 'ledger', 'main');
}

function getYearDocRef(uid, yearKey) {
  return doc(db, 'users', uid, 'ledger', `year_${yearKey}`);
}

async function fetchYearBuckets(uid, yearsIndex = []) {
  const txAll = [];
  const trAll = [];
  const loadedYearsMap = new Map();

  if (!Array.isArray(yearsIndex) || yearsIndex.length === 0) {
    return { transactions: txAll, transfers: trAll, loadedYearsMap };
  }

  const snaps = await Promise.all(
    yearsIndex.map(y => getDoc(getYearDocRef(uid, y)))
  );

  yearsIndex.forEach((y, idx) => {
    const snap = snaps[idx];
    if (snap.exists()) {
      const d = snap.data();
      const txs = Array.isArray(d.transactions) ? d.transactions : [];
      const trs = Array.isArray(d.transfers) ? d.transfers : [];
      txAll.push(...txs);
      trAll.push(...trs);
      loadedYearsMap.set(String(y), serializeYearPart(txs, trs));
    }
  });

  return { transactions: txAll, transfers: trAll, loadedYearsMap };
}

function ensureYearListeners(uid, yearsList) {
  const targetSet = new Set((yearsList || []).map(String));
  // 始终确保当前自然年也在监听列表中
  targetSet.add(String(new Date().getFullYear()));

  // 移除不再需要的监听
  for (const [y, unsub] of unsubscribeYearMap.entries()) {
    if (!targetSet.has(y)) {
      try { unsub(); } catch (e) {}
      unsubscribeYearMap.delete(y);
    }
  }

  // 为新增年份挂载监听
  for (const y of targetSet) {
    if (unsubscribeYearMap.has(y)) continue;
    const yRef = getYearDocRef(uid, y);
    const unsub = onSnapshot(yRef, (docSnap) => {
      if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
      const d = docSnap.data();
      const remoteUpdatedAt = Number(d.updatedAt) || 0;
      const incomingTxs = Array.isArray(d.transactions) ? d.transactions : [];
      const incomingTrs = Array.isArray(d.transfers) ? d.transfers : [];
      const incomingJson = serializeYearPart(incomingTxs, incomingTrs);

      if (incomingJson === lastKnownYearJsonMap.get(y)) return;

      const currentBuckets = groupRecordsByYear(appState.transactions, appState.transfers);
      const localYearData = currentBuckets.get(y) || { transactions: [], transfers: [] };

      if (hasPendingLocalPush || getLocalMetaSafe().dirty) {
        const mergedTxs = mergeArrayById(localYearData.transactions, incomingTxs, true);
        const mergedTrs = mergeArrayById(localYearData.transfers, incomingTrs, true);
        const nextBuckets = new Map(currentBuckets);
        nextBuckets.set(y, { transactions: mergedTxs, transfers: mergedTrs });

        const rebuiltTxs = [];
        const rebuiltTrs = [];
        for (const val of nextBuckets.values()) {
          rebuiltTxs.push(...val.transactions);
          rebuiltTrs.push(...val.transfers);
        }
        const nextState = {
          accounts: appState.accounts || [],
          categories: appState.categories || [],
          transactions: rebuiltTxs,
          transfers: rebuiltTrs
        };
        if (serializeFullState(nextState) !== serializeFullState(appState)) {
          applyStateLocally(nextState, Math.max(Date.now(), remoteUpdatedAt), false);
          lastKnownYearJsonMap.set(y, incomingJson);
          window.scheduleCloudPush();
          updateCloudUI('synced', `已合并 ${y} 年云端与本地账目`, currentCloudUser);
        }
        return;
      }

      // 无本地未提交改动：仅替换该年份数据
      const nextTxs = (appState.transactions || []).filter(t => getRecordYearKey(t) !== y).concat(incomingTxs);
      const nextTrs = (appState.transfers || []).filter(t => getRecordYearKey(t) !== y).concat(incomingTrs);
      const nextState = {
        accounts: appState.accounts || [],
        categories: appState.categories || [],
        transactions: nextTxs,
        transfers: nextTrs
      };
      lastKnownYearJsonMap.set(y, incomingJson);
      applyStateLocally(nextState, remoteUpdatedAt, false);
      updateCloudUI('synced', `已接收 ${y} 年云端最新账目`, currentCloudUser);
    });
    unsubscribeYearMap.set(y, unsub);
  }
}

async function pushStateToCloud(immediate = false) {
  if (!currentCloudUser || isApplyingRemoteUpdate) return;
  if (isPushingNow && !immediate) return;

  const uid = currentCloudUser.uid;
  const nowTs = Date.now();
  const buckets = groupRecordsByYear(appState.transactions || [], appState.transfers || []);
  const currentYears = Array.from(buckets.keys()).sort();
  const allYearsToCheck = Array.from(new Set([...lastKnownYearsIndex, ...currentYears])).sort();

  const mainJson = serializeMainPart(appState, currentYears);
  const mainChanged = mainJson !== lastKnownMainJson;

  const changedYears = [];
  for (const y of allYearsToCheck) {
    const data = buckets.get(y) || { transactions: [], transfers: [] };
    const yJson = serializeYearPart(data.transactions, data.transfers);
    if (yJson !== lastKnownYearJsonMap.get(y)) {
      changedYears.push({ y, data, yJson });
    }
  }

  if (!mainChanged && changedYears.length === 0 && !immediate && !getLocalMetaSafe().dirty) {
    hasPendingLocalPush = false;
    return;
  }

  isPushingNow = true;
  updateCloudUI('syncing', '正在分片同步至云端...', currentCloudUser);

  try {
    // 1. 先写入所有有变动的年份分片文档
    await Promise.all(
      changedYears.map(({ y, data }) =>
        setDoc(getYearDocRef(uid, y), {
          year: y,
          transactions: data.transactions,
          transfers: data.transfers,
          updatedAt: nowTs
        })
      )
    );

    // 2. 再写入/更新主文档元数据（schemaVersion: 2，不再塞入流水明细，彻底规避 1MB 上限）
    if (mainChanged || immediate || changedYears.length > 0) {
      await setDoc(getMainDocRef(uid), {
        schemaVersion: 2,
        accounts: appState.accounts || [],
        categories: appState.categories || [],
        yearsIndex: currentYears,
        transactions: [],
        transfers: [],
        updatedAt: nowTs
      }, { merge: true });
    }

    // 3. 更新本地快照缓存
    lastKnownYearsIndex = currentYears;
    lastKnownMainJson = mainJson;
    for (const { y, data, yJson } of changedYears) {
      if (data.transactions.length === 0 && data.transfers.length === 0 && !currentYears.includes(y)) {
        lastKnownYearJsonMap.delete(y);
      } else {
        lastKnownYearJsonMap.set(y, yJson);
      }
    }

    ensureYearListeners(uid, currentYears);

    hasPendingLocalPush = false;
    markSyncedSafe(nowTs);

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    updateCloudUI('synced', `云端已同步 (${hh}:${mm})`, currentCloudUser);
  } catch (err) {
    hasPendingLocalPush = true;
    updateCloudUI('error', '待补传 (网络异常: ' + (err.code || err.message) + ')', currentCloudUser);
  } finally {
    isPushingNow = false;
  }
}

function flushPendingCloudPush() {
  if (!currentCloudUser || isApplyingRemoteUpdate) return;
  if (cloudPushTimer) {
    clearTimeout(cloudPushTimer);
    cloudPushTimer = null;
  }
  if (hasPendingLocalPush || getLocalMetaSafe().dirty) {
    pushStateToCloud(true);
  }
}

window.scheduleCloudPush = function () {
  if (!currentCloudUser || isApplyingRemoteUpdate) return;
  hasPendingLocalPush = true;
  updateCloudUI('syncing', '正在保存更改...', currentCloudUser);
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => {
    cloudPushTimer = null;
    pushStateToCloud(false);
  }, 350);
};

async function setupUserCloudSync(user) {
  currentCloudUser = user;
  updateCloudUI('syncing', '正在连接云端账本...', user);
  clearAllListeners();

  const uid = user.uid;
  const userDocRef = getMainDocRef(uid);
  const localMeta = getLocalMetaSafe();

  try {
    const snap = await getDoc(userDocRef);
    if (!snap.exists()) {
      if (hasLocalData()) {
        await pushStateToCloud(true);
        safeToast('已将本地账本按年份分片迁移至云端！');
      } else {
        updateSnapshotCachesFromState(appState);
        markSyncedSafe(Date.now());
        ensureYearListeners(uid, []);
        updateCloudUI('synced', '云端已就绪 (暂无记录)', user);
      }
    } else {
      const data = snap.data();
      const remoteUpdatedAt = Number(data.updatedAt) || 0;
      const schemaVersion = Number(data.schemaVersion) || 1;
      const legacyTxs = Array.isArray(data.transactions) ? data.transactions : [];
      const legacyTrs = Array.isArray(data.transfers) ? data.transfers : [];
      const remoteYearsIndex = Array.isArray(data.yearsIndex) ? data.yearsIndex.map(String) : [];

      let remoteTxs = [];
      let remoteTrs = [];
      let needsLegacyMigration = false;

      if (schemaVersion >= 2) {
        const fetched = await fetchYearBuckets(uid, remoteYearsIndex);
        remoteTxs = fetched.transactions;
        remoteTrs = fetched.transfers;
        // 兜底：若 main 中仍有残留旧流水，一并合并并触发清理迁移
        if (legacyTxs.length > 0 || legacyTrs.length > 0) {
          remoteTxs = mergeArrayById(remoteTxs, legacyTxs, true);
          remoteTrs = mergeArrayById(remoteTrs, legacyTrs, true);
          needsLegacyMigration = true;
        }
      } else {
        // 旧版单文档 v1：读取后自动升级拆分到按年份分片
        remoteTxs = legacyTxs;
        remoteTrs = legacyTrs;
        if (remoteYearsIndex.length > 0) {
          const fetched = await fetchYearBuckets(uid, remoteYearsIndex);
          remoteTxs = mergeArrayById(remoteTxs, fetched.transactions, false);
          remoteTrs = mergeArrayById(remoteTrs, fetched.transfers, false);
        }
        if (legacyTxs.length > 0 || legacyTrs.length > 0) {
          needsLegacyMigration = true;
        }
      }

      const remoteState = {
        accounts: Array.isArray(data.accounts) ? data.accounts : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        transactions: remoteTxs,
        transfers: remoteTrs
      };

      const remoteHasData = hasAnyData(remoteState);
      const localHasData = hasLocalData();

      if (!remoteHasData && localHasData) {
        await pushStateToCloud(true);
        safeToast('已将本地账本按年份分片同步至云端！');
      } else if (localMeta.dirty && localHasData) {
        const preferLocal = (localMeta.updatedAt || 0) >= remoteUpdatedAt;
        const merged = mergeLedgerStates(appState, remoteState, preferLocal);
        applyStateLocally(merged, Math.max(Date.now(), remoteUpdatedAt), false);
        await pushStateToCloud(true);
        safeToast('已自动合并本地离线改动与云端账本');
      } else if (!localMeta.dirty && localHasData && !lastKnownMainJson && serializeFullState(appState) !== serializeFullState(remoteState)) {
        const merged = mergeLedgerStates(appState, remoteState, true);
        applyStateLocally(merged, Math.max(Date.now(), remoteUpdatedAt), false);
        await pushStateToCloud(true);
        safeToast('已将本地账目与云端账本合并同步');
      } else {
        applyStateLocally(remoteState, remoteUpdatedAt, true);
        if (needsLegacyMigration) {
          // 清空旧 caches 以强制把 v1 流水写入 year_YYYY 并升级 main 为 v2
          lastKnownMainJson = '';
          lastKnownYearJsonMap.clear();
          await pushStateToCloud(true);
          safeToast('已自动升级为按年分片云存储（突破 1MB 上限）');
        } else {
          ensureYearListeners(uid, remoteYearsIndex);
          updateCloudUI('synced', '已与云端保持同步 (分片)', user);
        }
      }
    }
  } catch (err) {
    updateCloudUI('error', '读取云端失败: ' + (err.code || err.message), user);
  }

  // 监听主文档元数据变化（账户、分类、年份索引）
  unsubscribeMain = onSnapshot(userDocRef, async (docSnap) => {
    if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
    const data = docSnap.data();
    const remoteUpdatedAt = Number(data.updatedAt) || 0;
    const remoteAccounts = Array.isArray(data.accounts) ? data.accounts : [];
    const remoteCategories = Array.isArray(data.categories) ? data.categories : [];
    const remoteYears = Array.isArray(data.yearsIndex) ? data.yearsIndex.map(String) : [];

    const incomingMainJson = serializeMainPart({ accounts: remoteAccounts, categories: remoteCategories }, remoteYears);
    if (incomingMainJson === lastKnownMainJson) return;

    // 若云端新增了本地尚未监听的新年份，补拉该年份分片
    const missingYears = remoteYears.filter(y => !lastKnownYearJsonMap.has(y));
    let addedTxs = [];
    let addedTrs = [];
    if (missingYears.length > 0) {
      try {
        const extra = await fetchYearBuckets(uid, missingYears);
        addedTxs = extra.transactions;
        addedTrs = extra.transfers;
      } catch (e) {}
    }

    if (hasPendingLocalPush || getLocalMetaSafe().dirty) {
      const nextState = {
        accounts: mergeArrayById(appState.accounts, remoteAccounts, true),
        categories: mergeArrayById(appState.categories, remoteCategories, true),
        transactions: mergeArrayById(appState.transactions, addedTxs, true),
        transfers: mergeArrayById(appState.transfers, addedTrs, true)
      };
      if (serializeFullState(nextState) !== serializeFullState(appState)) {
        applyStateLocally(nextState, Math.max(Date.now(), remoteUpdatedAt), false);
        lastKnownMainJson = incomingMainJson;
        lastKnownYearsIndex = remoteYears;
        ensureYearListeners(uid, remoteYears);
        window.scheduleCloudPush();
        updateCloudUI('synced', '已合并云端与本地最新配置', user);
      }
      return;
    }

    const nextState = {
      accounts: remoteAccounts,
      categories: remoteCategories,
      transactions: addedTxs.length > 0 ? mergeArrayById(appState.transactions, addedTxs, false) : (appState.transactions || []),
      transfers: addedTrs.length > 0 ? mergeArrayById(appState.transfers, addedTrs, false) : (appState.transfers || [])
    };
    lastKnownMainJson = incomingMainJson;
    lastKnownYearsIndex = remoteYears;
    ensureYearListeners(uid, remoteYears);
    applyStateLocally(nextState, remoteUpdatedAt, false);
    updateCloudUI('synced', '已接收云端最新账户与分类', user);
  });
}

window.handleGoogleSignIn = async function () {
  const btn = document.getElementById('btnGoogleSignIn');
  if (btn) {
    btn.disabled = true;
    btn.style.opacity = '0.6';
  }
  updateCloudUI('syncing', '正在打开 Google 登录窗口...', null);

  try {
    await signInWithPopup(auth, provider);
    safeToast('Google 登录成功！');
  } catch (popErr) {
    const code = popErr?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      updateCloudUI('syncing', '弹窗受限，正在跳转 Google 登录页...', null);
      safeToast('正在跳转至 Google 账号选择页...');
      try {
        await signInWithRedirect(auth, provider);
      } catch (redirErr) {
        updateCloudUI('', '登录失败: ' + (redirErr.code || redirErr.message), null);
        safeToast('登录失败: ' + (redirErr.code || redirErr.message));
      }
      return;
    }

    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      updateCloudUI('', '已取消 Google 登录', null);
      safeToast('已取消登录');
      return;
    }

    updateCloudUI('', '登录失败: ' + (code || popErr.message), null);
    safeToast('登录失败: ' + (code || popErr.message));
  }
};

window.handleGoogleSignOut = function () {
  const doSignOut = async function () {
    if (cloudPushTimer) {
      clearTimeout(cloudPushTimer);
      cloudPushTimer = null;
    }
    hasPendingLocalPush = false;
    clearAllListeners();
    await signOut(auth);
    currentCloudUser = null;
    lastKnownMainJson = '';
    lastKnownYearJsonMap.clear();
    lastKnownYearsIndex = [];
    updateCloudUI('', '已退出登录，当前为本地模式', null);
    safeToast('已安全退出 Google 账号');
  };

  if (typeof window.showConfirmModal === 'function') {
    window.showConfirmModal(
      '退出 Google 账号',
      '退出后将切换回本地离线模式（云端数据已安全保存，下次登录随时恢复）。确定要退出吗？',
      doSignOut
    );
  } else {
    doSignOut();
  }
};

let isCloudSyncInitialized = false;

window.initFirebaseCloudSync = function () {
  if (isCloudSyncInitialized) return;
  isCloudSyncInitialized = true;

  getRedirectResult(auth)
    .then((result) => {
      if (result && result.user) {
        safeToast('Google 登录成功！');
      }
    })
    .catch((err) => {
      if (err && err.code) {
        updateCloudUI('error', '授权返回异常: ' + err.code, null);
        safeToast('授权异常: ' + err.code);
      }
    });

  onAuthStateChanged(auth, (user) => {
    if (user) {
      setupUserCloudSync(user);
    } else {
      currentCloudUser = null;
      hasPendingLocalPush = false;
      if (cloudPushTimer) {
        clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
      }
      clearAllListeners();
      updateCloudUI('', '登录 Google 账号即可开启跨设备云同步', null);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingCloudPush();
    }
  });
  window.addEventListener('pagehide', flushPendingCloudPush);

  window.addEventListener('online', () => {
    if (currentCloudUser && (hasPendingLocalPush || getLocalMetaSafe().dirty)) {
      pushStateToCloud(true);
    }
  });
};

window.initFirebaseCloudSync();

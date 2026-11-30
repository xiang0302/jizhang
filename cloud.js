/* ==========================================================================
   cloud.js — Firebase Google 登录与多用户自动云同步引擎 (防丢防覆盖增强版)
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

// 优先启用 Firestore 离线持久化缓存，不支持时安全回退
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
let unsubscribeSnapshot = null;
let cloudPushTimer = null;
let isApplyingRemoteUpdate = false;
let hasPendingLocalPush = false;
let isPushingNow = false;
let lastKnownCloudJson = '';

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

function applyStateLocally(nextState, remoteUpdatedAt = Date.now()) {
  isApplyingRemoteUpdate = true;
  try {
    if (typeof window.replaceAppState === 'function') {
      window.replaceAppState(nextState);
    } else {
      appState = nextState;
    }
    lastKnownCloudJson = serializeState(nextState);
    if (typeof window.saveState === 'function') {
      window.saveState(true);
    }
    markSyncedSafe(remoteUpdatedAt);
    safeRenderAll();
  } finally {
    isApplyingRemoteUpdate = false;
  }
}

function serializeState(state) {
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

// 按 id 对四张核心表做并集合并，防止离线/多端并发时互相覆盖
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

async function pushStateToCloud(immediate = false) {
  if (!currentCloudUser || isApplyingRemoteUpdate) return;
  if (isPushingNow && !immediate) return;

  const userDocRef = doc(db, 'users', currentCloudUser.uid, 'ledger', 'main');
  const nowTs = Date.now();
  const payload = {
    accounts: appState.accounts || [],
    categories: appState.categories || [],
    transactions: appState.transactions || [],
    transfers: appState.transfers || [],
    updatedAt: nowTs
  };
  const serialized = serializeState(payload);

  if (serialized === lastKnownCloudJson && !immediate && !getLocalMetaSafe().dirty) {
    hasPendingLocalPush = false;
    return;
  }

  isPushingNow = true;
  updateCloudUI('syncing', '正在同步至云端...', currentCloudUser);
  try {
    await setDoc(userDocRef, payload, { merge: true });
    lastKnownCloudJson = serialized;
    hasPendingLocalPush = false;
    markSyncedSafe(nowTs);

    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    updateCloudUI('synced', `云端已同步 (${hh}:${mm})`, currentCloudUser);
  } catch (err) {
    // 保留 dirty 标记与 hasPendingLocalPush，等待网络恢复或下次操作自动补传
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

  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }

  const userDocRef = doc(db, 'users', user.uid, 'ledger', 'main');
  const localMeta = getLocalMetaSafe();

  try {
    const snap = await getDoc(userDocRef);
    if (!snap.exists()) {
      if (hasLocalData()) {
        await pushStateToCloud(true);
        safeToast('已将本地现有账本自动迁移至云端！');
      } else {
        lastKnownCloudJson = serializeState(appState);
        markSyncedSafe(Date.now());
        updateCloudUI('synced', '云端已就绪 (暂无记录)', user);
      }
    } else {
      const data = snap.data();
      const remoteUpdatedAt = Number(data.updatedAt) || 0;
      const remoteState = {
        accounts: Array.isArray(data.accounts) ? data.accounts : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        transfers: Array.isArray(data.transfers) ? data.transfers : []
      };
      const remoteHasData = hasAnyData(remoteState);
      const localHasData = hasLocalData();

      if (!remoteHasData && localHasData) {
        await pushStateToCloud(true);
        safeToast('已将本地账本同步至云端！');
      } else if (localMeta.dirty && localHasData) {
        // 本地存在未推上云端的新改动：与云端合并后再回推，绝不静默丢数据
        const preferLocal = (localMeta.updatedAt || 0) >= remoteUpdatedAt;
        const merged = mergeLedgerStates(appState, remoteState, preferLocal);
        applyStateLocally(merged, Math.max(Date.now(), remoteUpdatedAt));
        await pushStateToCloud(true);
        safeToast('已自动合并本地离线改动与云端账本');
      } else if (!localMeta.dirty && localHasData && !lastKnownCloudJson && serializeState(appState) !== serializeState(remoteState)) {
        // 首次在本设备登录且本地已有离线账目：自动合并双端记录，避免覆盖本地账本
        const merged = mergeLedgerStates(appState, remoteState, true);
        applyStateLocally(merged, Math.max(Date.now(), remoteUpdatedAt));
        await pushStateToCloud(true);
        safeToast('已将本地账目与云端账本合并同步');
      } else {
        applyStateLocally(remoteState, remoteUpdatedAt);
        updateCloudUI('synced', '已与云端保持同步', user);
      }
    }
  } catch (err) {
    updateCloudUI('error', '读取云端失败: ' + (err.code || err.message), user);
  }

  unsubscribeSnapshot = onSnapshot(userDocRef, (docSnap) => {
    if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
    const data = docSnap.data();
    const remoteUpdatedAt = Number(data.updatedAt) || 0;
    const incoming = {
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
      categories: Array.isArray(data.categories) ? data.categories : [],
      transactions: Array.isArray(data.transactions) ? data.transactions : [],
      transfers: Array.isArray(data.transfers) ? data.transfers : []
    };
    const incomingJson = serializeState(incoming);
    if (incomingJson === lastKnownCloudJson) return;

    // 防抖期 / 断网待补传期间收到云端推送：合并而非直接覆盖本地新记的账
    if (hasPendingLocalPush || getLocalMetaSafe().dirty) {
      const merged = mergeLedgerStates(appState, incoming, true);
      if (serializeState(merged) !== serializeState(appState)) {
        applyStateLocally(merged, Math.max(Date.now(), remoteUpdatedAt));
        window.scheduleCloudPush();
        updateCloudUI('synced', '已合并云端与本地最新账目', user);
      }
      return;
    }

    applyStateLocally(incoming, remoteUpdatedAt);
    updateCloudUI('synced', '已接收云端最新账目', user);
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
    // 现代浏览器与 PWA 优先使用弹窗登录，规避跨站第三方存储限制导致 redirect 跳回丢失登录态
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
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    await signOut(auth);
    currentCloudUser = null;
    lastKnownCloudJson = '';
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
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
      }
      updateCloudUI('', '登录 Google 账号即可开启跨设备云同步', null);
    }
  });

  // 切后台/关闭页面前立即冲刷未发送的同步任务
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingCloudPush();
    }
  });
  window.addEventListener('pagehide', flushPendingCloudPush);

  // 恢复联网时自动补传离线期间的改动
  window.addEventListener('online', () => {
    if (currentCloudUser && (hasPendingLocalPush || getLocalMetaSafe().dirty)) {
      pushStateToCloud(true);
    }
  });
};

window.initFirebaseCloudSync();

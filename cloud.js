/* ==========================================================================
   cloud.js — 多模块 Google 云同步引擎 (双向删除同步 + 增量合并 + 防抖补推)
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
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const DEVICE_ID_KEY = 'zhijian_device_id_v1';

function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch (e) {
    return 'dev_default';
  }
}

const DEVICE_ID = getDeviceId();

const registeredModules = new Map();
const moduleRuntime = new Map();

let currentCloudUser = null;
let isAuthBusy = false;
let firebaseInitialized = false;

function formatHHMM(ts = Date.now()) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getModuleDocRef(uid, moduleKey, modCfg) {
  if (Array.isArray(modCfg.docPath) && modCfg.docPath.length > 0) {
    const resolved = modCfg.docPath.map(seg => (seg === '{uid}' ? uid : seg));
    return doc(db, resolved[0], ...resolved.slice(1));
  }
  return doc(db, 'users', uid, moduleKey, 'main');
}

function getOrCreateRuntime(moduleKey) {
  if (!moduleRuntime.has(moduleKey)) {
    moduleRuntime.set(moduleKey, {
      unsubscribe: null,
      pushTimer: null,
      lastSyncedJson: '',
      pendingPush: false,
      isPushing: false,
      applyingRemote: false,
      status: { state: 'idle', text: '本地模式', updatedAt: 0 }
    });
  }
  return moduleRuntime.get(moduleKey);
}

function setSignInButtonBusy(busy) {
  isAuthBusy = busy;
  const btn = document.getElementById('btnGoogleSignIn');
  if (btn) {
    btn.disabled = busy;
    btn.style.opacity = busy ? '0.65' : '1';
  }
}

function updateCloudUI(state, text, user = currentCloudUser) {
  const dot = document.getElementById('cloudSyncDot');
  const label = document.getElementById('cloudSyncLabel');
  const nameEl = document.getElementById('cloudUserName');
  const avatarImg = document.getElementById('cloudUserAvatar');
  const avatarFallback = document.getElementById('cloudAvatarFallback');
  const signInBtn = document.getElementById('btnGoogleSignIn');
  const signOutBtn = document.getElementById('btnGoogleSignOut');

  if (dot) dot.className = 'sync-dot ' + (state || '');
  if (label) {
    label.textContent = text;
    label.style.cursor = (state === 'error' && user) ? 'pointer' : 'default';
    label.onclick = (state === 'error' && user) ? () => window.retryCloudSyncNow() : null;
  }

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
      setSignInButtonBusy(false);
    }
    if (signOutBtn) signOutBtn.classList.add('hidden');
  }
}

function refreshAggregateCloudBar() {
  if (!currentCloudUser) return;
  let hasError = false;
  let errorText = '';
  let isSyncing = false;
  let hasPending = false;
  let latestSyncedAt = 0;

  for (const [, rt] of moduleRuntime.entries()) {
    if (rt.status.state === 'error') {
      hasError = true;
      errorText = rt.status.text;
    } else if (rt.status.state === 'syncing' || rt.isPushing) {
      isSyncing = true;
    }
    if (rt.pendingPush) hasPending = true;
    if (rt.status.updatedAt > latestSyncedAt) {
      latestSyncedAt = rt.status.updatedAt;
    }
  }

  if (hasError) {
    updateCloudUI('error', (errorText || '云同步异常') + '（点此重试）', currentCloudUser);
  } else if (isSyncing) {
    updateCloudUI('syncing', '正在同步至云端...', currentCloudUser);
  } else if (hasPending) {
    updateCloudUI('syncing', '等待连网后自动同步...', currentCloudUser);
  } else {
    const timeSuffix = latestSyncedAt > 0 ? ` (${formatHHMM(latestSyncedAt)})` : '';
    updateCloudUI('synced', `云端已同步${timeSuffix}`, currentCloudUser);
  }
}

function notifyModuleStatus(moduleKey, state, text) {
  const rt = getOrCreateRuntime(moduleKey);
  const now = Date.now();
  rt.status = {
    state,
    text,
    updatedAt: state === 'synced' ? now : rt.status.updatedAt
  };
  const cfg = registeredModules.get(moduleKey);
  if (cfg && typeof cfg.onStatusChange === 'function') {
    try {
      cfg.onStatusChange(rt.status);
    } catch (e) {}
  }
  refreshAggregateCloudBar();
}

function serializeModuleData(moduleKey, rawState) {
  const cfg = registeredModules.get(moduleKey);
  if (cfg && typeof cfg.serialize === 'function') {
    return cfg.serialize(rawState);
  }
  return JSON.stringify(rawState || {});
}

function extractModuleUpdatedAt(moduleKey, rawState) {
  const cfg = registeredModules.get(moduleKey);
  if (cfg && typeof cfg.getUpdatedAt === 'function') {
    const ts = Number(cfg.getUpdatedAt(rawState));
    if (isFinite(ts) && ts > 0) return ts;
  }
  if (rawState && typeof rawState.updatedAt === 'number' && isFinite(rawState.updatedAt)) {
    return rawState.updatedAt;
  }
  return 0;
}

function checkModuleHasData(moduleKey, rawState) {
  const cfg = registeredModules.get(moduleKey);
  if (cfg && typeof cfg.hasData === 'function') {
    return Boolean(cfg.hasData(rawState));
  }
  if (!rawState || typeof rawState !== 'object') return false;
  return Object.values(rawState).some(v => Array.isArray(v) && v.length > 0);
}

async function pushModuleToCloud(moduleKey, immediate = false) {
  const cfg = registeredModules.get(moduleKey);
  if (!cfg || !currentCloudUser) return;

  const rt = getOrCreateRuntime(moduleKey);
  if (rt.applyingRemote) {
    rt.pendingPush = true;
    return;
  }

  if (rt.isPushing) {
    rt.pendingPush = true;
    return;
  }

  const stateObj = cfg.getState ? cfg.getState() : null;
  if (!stateObj) return;

  const serialized = serializeModuleData(moduleKey, stateObj);
  if (!immediate && !rt.pendingPush && serialized === rt.lastSyncedJson) {
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    rt.pendingPush = true;
    notifyModuleStatus(moduleKey, 'syncing', '当前离线，联网后自动同步');
    return;
  }

  rt.isPushing = true;
  rt.pendingPush = false;
  const nowTs = Date.now();
  const docRef = getModuleDocRef(currentCloudUser.uid, moduleKey, cfg);

  const basePayload = (typeof cfg.buildPayload === 'function')
    ? cfg.buildPayload(stateObj, nowTs, DEVICE_ID)
    : { ...stateObj, updatedAt: nowTs, deviceId: DEVICE_ID };

  notifyModuleStatus(moduleKey, 'syncing', '正在同步至云端...');

  try {
    await setDoc(docRef, basePayload, { merge: true });
    rt.lastSyncedJson = serialized;
    notifyModuleStatus(moduleKey, 'synced', `云端已同步 (${formatHHMM(nowTs)})`);
  } catch (err) {
    rt.pendingPush = true;
    const msg = `云同步异常: ${err.code || err.message || '写入失败'}`;
    notifyModuleStatus(moduleKey, 'error', msg);
  } finally {
    rt.isPushing = false;
    if (rt.pendingPush && !rt.applyingRemote && navigator.onLine !== false) {
      setTimeout(() => pushModuleToCloud(moduleKey, false), 150);
    }
  }
}

async function connectModuleWithUser(moduleKey, user) {
  const cfg = registeredModules.get(moduleKey);
  if (!cfg || !user) return;

  const rt = getOrCreateRuntime(moduleKey);
  if (rt.unsubscribe) {
    rt.unsubscribe();
    rt.unsubscribe = null;
  }

  const docRef = getModuleDocRef(user.uid, moduleKey, cfg);
  const localState = cfg.getState ? cfg.getState() : {};
  const localHasData = checkModuleHasData(moduleKey, localState);
  const localJson = serializeModuleData(moduleKey, localState);

  notifyModuleStatus(moduleKey, 'syncing', '正在比对云端与本地数据...');

  try {
    const snap = await getDoc(docRef);

    if (!snap.exists()) {
      if (localHasData) {
        rt.pendingPush = true;
        await pushModuleToCloud(moduleKey, true);
        if (typeof window.showToast === 'function') {
          window.showToast(`已将本地「${cfg.label || moduleKey}」数据同步至云端`);
        }
      } else {
        rt.lastSyncedJson = localJson;
        notifyModuleStatus(moduleKey, 'synced', '已连接云端');
      }
    } else {
      const rawDoc = snap.data() || {};
      const remoteData = (typeof cfg.parseRemote === 'function')
        ? cfg.parseRemote(rawDoc)
        : rawDoc;
      const remoteHasData = checkModuleHasData(moduleKey, remoteData);
      const remoteUpdatedAt = Number(rawDoc.updatedAt) || extractModuleUpdatedAt(moduleKey, remoteData) || 0;
      const remoteJson = serializeModuleData(moduleKey, remoteData);

      if ((remoteHasData || localHasData) && typeof cfg.mergeWithLocal === 'function') {
        const merged = cfg.mergeWithLocal(localState, remoteData);
        const mergedJson = serializeModuleData(moduleKey, merged);

        if (mergedJson !== localJson) {
          rt.applyingRemote = true;
          try {
            if (typeof cfg.applyRemoteState === 'function') {
              cfg.applyRemoteState(merged, { updatedAt: Math.max(remoteUpdatedAt, Date.now()), source: 'merged_pull' });
            }
          } finally {
            rt.applyingRemote = false;
          }
        }

        if (mergedJson !== remoteJson) {
          rt.pendingPush = true;
          await pushModuleToCloud(moduleKey, true);
        } else {
          rt.lastSyncedJson = mergedJson;
          rt.pendingPush = false;
          notifyModuleStatus(moduleKey, 'synced', '已与云端保持同步');
        }
      } else if (!remoteHasData && localHasData) {
        rt.pendingPush = true;
        await pushModuleToCloud(moduleKey, true);
      } else if (remoteHasData && remoteJson !== localJson) {
        rt.applyingRemote = true;
        try {
          if (typeof cfg.applyRemoteState === 'function') {
            cfg.applyRemoteState(remoteData, { updatedAt: remoteUpdatedAt, source: 'initial_pull' });
          }
          rt.lastSyncedJson = remoteJson;
          rt.pendingPush = false;
          notifyModuleStatus(moduleKey, 'synced', '已与云端保持同步');
        } finally {
          rt.applyingRemote = false;
        }
      } else {
        rt.lastSyncedJson = remoteJson || localJson;
        if (rt.pendingPush) {
          await pushModuleToCloud(moduleKey, true);
        } else {
          notifyModuleStatus(moduleKey, 'synced', '已与云端保持同步');
        }
      }
    }
  } catch (err) {
    const msg = `读取云端失败: ${err.code || err.message || '网络异常'}`;
    notifyModuleStatus(moduleKey, 'error', msg);
  }

  rt.unsubscribe = onSnapshot(docRef, (docSnap) => {
    if (!docSnap.exists() || docSnap.metadata.hasPendingWrites) return;
    if (rt.applyingRemote || rt.isPushing) return;

    const rawDoc = docSnap.data() || {};
    const incoming = (typeof cfg.parseRemote === 'function')
      ? cfg.parseRemote(rawDoc)
      : rawDoc;
    const incomingJson = serializeModuleData(moduleKey, incoming);

    if (rawDoc.deviceId && rawDoc.deviceId === DEVICE_ID) {
      rt.lastSyncedJson = incomingJson;
      return;
    }

    if (incomingJson === rt.lastSyncedJson) return;

    const currentLocal = cfg.getState ? cfg.getState() : {};
    const currentLocalJson = serializeModuleData(moduleKey, currentLocal);
    if (incomingJson === currentLocalJson) {
      rt.lastSyncedJson = incomingJson;
      return;
    }

    const finalState = (typeof cfg.mergeWithLocal === 'function')
      ? cfg.mergeWithLocal(currentLocal, incoming)
      : incoming;
    const finalJson = serializeModuleData(moduleKey, finalState);

    rt.applyingRemote = true;
    try {
      if (typeof cfg.applyRemoteState === 'function') {
        cfg.applyRemoteState(finalState, {
          updatedAt: Number(rawDoc.updatedAt) || Date.now(),
          source: 'snapshot'
        });
      }
      rt.lastSyncedJson = finalJson;
      rt.pendingPush = false;
      notifyModuleStatus(moduleKey, 'synced', `已接收云端更新 (${formatHHMM()})`);
    } finally {
      rt.applyingRemote = false;
    }
  }, (err) => {
    notifyModuleStatus(moduleKey, 'error', `实时监听断开: ${err.code || err.message}`);
  });
}

function disconnectModule(moduleKey) {
  const rt = getOrCreateRuntime(moduleKey);
  if (rt.unsubscribe) {
    rt.unsubscribe();
    rt.unsubscribe = null;
  }
  if (rt.pushTimer) {
    clearTimeout(rt.pushTimer);
    rt.pushTimer = null;
  }
  rt.lastSyncedJson = '';
  rt.pendingPush = false;
  rt.isPushing = false;
  rt.applyingRemote = false;
  rt.status = { state: 'idle', text: '本地离线模式', updatedAt: 0 };
}

window.registerCloudModule = function (moduleKey, config) {
  if (!moduleKey || !config) return;
  registeredModules.set(moduleKey, config);
  getOrCreateRuntime(moduleKey);

  if (currentCloudUser) {
    connectModuleWithUser(moduleKey, currentCloudUser);
  }
};

window.scheduleCloudPush = function (moduleKey = 'ledger') {
  const rt = getOrCreateRuntime(moduleKey);
  rt.pendingPush = true;

  if (!currentCloudUser) {
    updateCloudUI('', '已保存在本地（登录 Google 账号后可云同步）', null);
    return;
  }

  if (rt.status.state !== 'syncing') {
    notifyModuleStatus(moduleKey, 'syncing', '正在保存更改...');
  }
  clearTimeout(rt.pushTimer);
  rt.pushTimer = setTimeout(() => {
    pushModuleToCloud(moduleKey, false);
  }, 500);
};

window.retryCloudSyncNow = async function () {
  if (!currentCloudUser) return;
  for (const key of registeredModules.keys()) {
    const rt = getOrCreateRuntime(key);
    rt.pendingPush = true;
    await pushModuleToCloud(key, true);
  }
};

window.getCloudSyncInfo = function () {
  return {
    user: currentCloudUser,
    deviceId: DEVICE_ID,
    modules: Array.from(registeredModules.keys())
  };
};

window.handleGoogleSignIn = async function () {
  if (isAuthBusy) return;
  setSignInButtonBusy(true);
  updateCloudUI('syncing', '正在拉起 Google 登录...', null);

  try {
    await signInWithPopup(auth, provider);
    setSignInButtonBusy(false);
  } catch (popErr) {
    const code = popErr && popErr.code ? popErr.code : '';
    const shouldFallbackRedirect =
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported' ||
      code === 'auth/popup-closed-by-user';

    if (shouldFallbackRedirect && code !== 'auth/cancelled-popup-request') {
      try {
        updateCloudUI('syncing', '正在跳转至 Google 登录页...', null);
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirErr) {
        setSignInButtonBusy(false);
        const rMsg = redirErr.code || redirErr.message || '登录失败';
        updateCloudUI('error', '登录失败: ' + rMsg, null);
        if (typeof window.showToast === 'function') window.showToast('登录失败: ' + rMsg);
        return;
      }
    }

    setSignInButtonBusy(false);
    if (code === 'auth/cancelled-popup-request') {
      updateCloudUI('', '已取消 Google 登录', null);
      return;
    }

    const msg = code || popErr.message || '未知错误';
    updateCloudUI('error', '登录失败: ' + msg, null);
    if (typeof window.showToast === 'function') window.showToast('登录失败: ' + msg);
  }
};

window.handleGoogleSignOut = function () {
  const doSignOut = async () => {
    for (const key of registeredModules.keys()) {
      disconnectModule(key);
    }
    await signOut(auth);
    currentCloudUser = null;
    updateCloudUI('', '已退出登录，当前为本地模式', null);
    if (typeof window.showToast === 'function') window.showToast('已安全退出 Google 账号');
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

function flushPendingModulesOnReconnect() {
  if (!currentCloudUser) return;
  for (const key of registeredModules.keys()) {
    const rt = getOrCreateRuntime(key);
    if (rt.pendingPush) {
      pushModuleToCloud(key, true);
    }
  }
}

window.initFirebaseCloudSync = function () {
  if (firebaseInitialized) return;
  firebaseInitialized = true;

  getRedirectResult(auth)
    .then((result) => {
      setSignInButtonBusy(false);
      if (result && result.user && typeof window.showToast === 'function') {
        window.showToast('Google 登录成功！');
      }
    })
    .catch((err) => {
      setSignInButtonBusy(false);
      if (err && err.code && err.code !== 'auth/no-auth-event') {
        updateCloudUI('error', '授权返回异常: ' + err.code, null);
      }
    });

  onAuthStateChanged(auth, async (user) => {
    setSignInButtonBusy(false);
    if (user) {
      currentCloudUser = user;
      updateCloudUI('syncing', '正在连接云端模块...', user);
      for (const moduleKey of registeredModules.keys()) {
        await connectModuleWithUser(moduleKey, user);
      }
      refreshAggregateCloudBar();
    } else {
      currentCloudUser = null;
      for (const moduleKey of registeredModules.keys()) {
        disconnectModule(moduleKey);
      }
      updateCloudUI('', '登录 Google 账号即可开启跨设备云同步', null);
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('online', flushPendingModulesOnReconnect);
    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentCloudUser) {
        flushPendingModulesOnReconnect();
      }
    });
  }
};

window.initFirebaseCloudSync();

/**
 * 雲端登入與跨裝置存檔同步引擎（Firebase Auth + Cloud Firestore + LocalStorage 離線優先）
 */
(function (root) {
  'use strict';

  const CURRENT_SCHEMA_VERSION = 1;
  const SYNC_META_KEY = 'freecell_sync_meta_v1';
  const LOCAL_GAME_KEY = 'freecell_current_game_v1';
  const DEBOUNCE_MS = 3500;

  let fb = null; // { app, auth, db, modules }
  let currentUser = null;
  let syncStatus = 'guest'; // 'unconfigured' | 'guest' | 'syncing' | 'synced' | 'offline' | 'conflict'
  let debounceTimerId = null;
  let activeSlot = 'freecell_slot1';

  let callbacks = {
    onStatusChange: () => {},
    onApplyRemoteSave: () => {},
    onConflictDetected: () => {},
    onAskUploadGuestSave: () => {},
  };

  function loadSyncMeta() {
    try {
      const raw = localStorage.getItem(SYNC_META_KEY);
      if (!raw) {
        return { syncedRevision: 0, hasLocalChanges: false, localUpdatedAt: 0 };
      }
      return { syncedRevision: 0, hasLocalChanges: false, localUpdatedAt: 0, ...JSON.parse(raw) };
    } catch (_) {
      return { syncedRevision: 0, hasLocalChanges: false, localUpdatedAt: 0 };
    }
  }

  function saveSyncMeta(meta) {
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch (_) {}
  }

  function loadLocalGameSnapshot() {
    try {
      const raw = localStorage.getItem(LOCAL_GAME_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveLocalGameSnapshot(snapshot) {
    try {
      if (snapshot) {
        localStorage.setItem(LOCAL_GAME_KEY, JSON.stringify(snapshot));
      } else {
        localStorage.removeItem(LOCAL_GAME_KEY);
      }
    } catch (_) {}
  }

  /**
   * 存檔版本遷移函式（確保未來遊戲改版時能安全轉換舊存檔）
   */
  function migrateSave(raw) {
    if (!raw || typeof raw !== 'object') {
      return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        revision: 0,
        updatedAt: Date.now(),
        stats: root.FreeCellStats ? root.FreeCellStats.loadStats() : {},
        appearance: root.FreeCellThemes ? root.FreeCellThemes.loadAppearance() : {},
        currentGame: null,
      };
    }

    const data = { ...raw };
    const version = Number(data.schemaVersion || 0);

    // 預留未來 v1 -> v2 遷移位置
    if (version < 1) {
      data.schemaVersion = 1;
      data.revision = Number(data.revision || 1);
      data.updatedAt = Number(data.updatedAt || Date.now());
    }

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      revision: Number(data.revision || 1),
      updatedAt: Number(data.updatedAt || Date.now()),
      stats: data.stats || {},
      appearance: data.appearance || {},
      currentGame: data.currentGame || null,
    };
  }

  function buildLocalSavePayload() {
    const meta = loadSyncMeta();
    const stats = root.FreeCellStats ? root.FreeCellStats.loadStats() : {};
    const appearance = root.FreeCellThemes ? root.FreeCellThemes.loadAppearance() : {};
    const currentGame = loadLocalGameSnapshot();
    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      revision: meta.syncedRevision || 0,
      updatedAt: meta.localUpdatedAt || Date.now(),
      stats,
      appearance,
      currentGame,
    };
  }

  function setStatus(nextStatus) {
    syncStatus = nextStatus;
    callbacks.onStatusChange({
      status: syncStatus,
      user: currentUser,
      isConfigured: isFirebaseConfigured(),
      meta: loadSyncMeta(),
    });
  }

  function isFirebaseConfigured() {
    const cfg = root.FIREBASE_CONFIG;
    return Boolean(cfg && typeof cfg === 'object' && cfg.apiKey && cfg.projectId);
  }

  async function init(cbs) {
    callbacks = { ...callbacks, ...(cbs || {}) };

    if (!isFirebaseConfigured()) {
      setStatus('unconfigured');
      return;
    }

    try {
      const [appMod, authMod, fsMod] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js'),
      ]);

      const app = appMod.initializeApp(root.FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      const db = fsMod.getFirestore(app);

      fb = { app, auth, db, appMod, authMod, fsMod };

      window.addEventListener('online', () => {
        if (currentUser && loadSyncMeta().hasLocalChanges) {
          scheduleCloudSync(true);
        } else if (currentUser) {
          setStatus('synced');
        }
      });

      window.addEventListener('offline', () => {
        if (currentUser) setStatus('offline');
      });

      authMod.onAuthStateChanged(auth, async (user) => {
        currentUser = user || null;
        if (!currentUser) {
          setStatus('guest');
          return;
        }
        await checkCloudOnSignIn();
      });
    } catch (err) {
      console.warn('Firebase 初始化失敗，切換為離線訪客模式：', err);
      setStatus('offline');
    }
  }

  function getSaveDocRef(uid, slot = activeSlot) {
    return fb.fsMod.doc(fb.db, 'users', uid, 'saves', slot);
  }

  async function checkCloudOnSignIn() {
    if (!fb || !currentUser) return;
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }

    setStatus('syncing');
    try {
      const ref = getSaveDocRef(currentUser.uid);
      const snap = await fb.fsMod.getDoc(ref);
      const meta = loadSyncMeta();
      const localSave = buildLocalSavePayload();

      if (!snap.exists()) {
        const hasGuestProgress =
          (localSave.stats?.played || 0) > 0 ||
          (localSave.stats?.won || 0) > 0 ||
          (localSave.currentGame?.moves || 0) > 0;

        if (hasGuestProgress) {
          setStatus('conflict');
          callbacks.onAskUploadGuestSave(localSave);
        } else {
          await pushLocalToCloud(0);
        }
        return;
      }

      const cloudSave = migrateSave(snap.data());
      const hasDivergence = meta.hasLocalChanges && cloudSave.revision !== meta.syncedRevision;

      if (hasDivergence) {
        setStatus('conflict');
        callbacks.onConflictDetected({ localSave, cloudSave });
      } else if (cloudSave.revision > meta.syncedRevision || !meta.hasLocalChanges) {
        applyCloudSaveLocally(cloudSave);
      } else {
        setStatus('synced');
      }
    } catch (err) {
      console.warn('讀取雲端存檔失敗：', err);
      setStatus('offline');
    }
  }

  function applyCloudSaveLocally(cloudSave) {
    const migrated = migrateSave(cloudSave);
    if (migrated.stats && root.FreeCellStats) {
      try {
        localStorage.setItem('freecell_modern_stats_v1', JSON.stringify(migrated.stats));
      } catch (_) {}
    }
    if (migrated.appearance && root.FreeCellThemes) {
      root.FreeCellThemes.saveAppearance(migrated.appearance);
    }
    saveLocalGameSnapshot(migrated.currentGame || null);
    saveSyncMeta({
      syncedRevision: migrated.revision,
      hasLocalChanges: false,
      localUpdatedAt: migrated.updatedAt,
    });
    setStatus('synced');
    callbacks.onApplyRemoteSave(migrated);
  }

  async function pushLocalToCloud(baseRevisionOverride) {
    if (!fb || !currentUser) return false;
    if (!navigator.onLine) {
      setStatus('offline');
      return false;
    }

    setStatus('syncing');
    try {
      const meta = loadSyncMeta();
      const baseRev = typeof baseRevisionOverride === 'number' ? baseRevisionOverride : meta.syncedRevision;
      const nextRevision = baseRev + 1;
      const payload = buildLocalSavePayload();
      const now = Date.now();

      const docData = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        revision: nextRevision,
        updatedAt: now,
        stats: payload.stats,
        appearance: payload.appearance,
        currentGame: payload.currentGame,
      };

      const ref = getSaveDocRef(currentUser.uid);
      await fb.fsMod.setDoc(ref, docData);

      saveSyncMeta({
        syncedRevision: nextRevision,
        hasLocalChanges: false,
        localUpdatedAt: now,
      });
      setStatus('synced');
      return true;
    } catch (err) {
      console.warn('寫入雲端存檔失敗：', err);
      setStatus('offline');
      return false;
    }
  }

  /**
   * 本機資料變更時呼叫：先即時寫入本機，重要變更再延遲數秒同步雲端
   */
  function markLocalChanged(gameSnapshot, isImportant = false) {
    if (gameSnapshot !== undefined) {
      saveLocalGameSnapshot(gameSnapshot);
    }
    const meta = loadSyncMeta();
    meta.hasLocalChanges = true;
    meta.localUpdatedAt = Date.now();
    saveSyncMeta(meta);

    if (currentUser && isImportant) {
      scheduleCloudSync(false);
    }
  }

  function scheduleCloudSync(immediate = false) {
    if (debounceTimerId !== null) {
      clearTimeout(debounceTimerId);
      debounceTimerId = null;
    }
    if (!fb || !currentUser) return;

    if (immediate) {
      pushLocalToCloud();
      return;
    }

    debounceTimerId = setTimeout(() => {
      debounceTimerId = null;
      pushLocalToCloud();
    }, DEBOUNCE_MS);
  }

  async function signInWithGoogle() {
    if (!fb) return { ok: false, reason: 'Firebase 尚未初始化完成，請稍後再試' };
    try {
      const provider = new fb.authMod.GoogleAuthProvider();
      await fb.authMod.signInWithPopup(fb.auth, provider);
      return { ok: true };
    } catch (err) {
      if (
        err?.code === 'auth/popup-blocked' ||
        err?.code === 'auth/operation-not-supported-in-this-environment'
      ) {
        const provider = new fb.authMod.GoogleAuthProvider();
        await fb.authMod.signInWithRedirect(fb.auth, provider);
        return { ok: true };
      }
      if (err?.code === 'auth/unauthorized-domain') {
        return { ok: false, reason: '此網域尚未加入 Firebase Authentication 授權清單' };
      }
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        return { ok: false, reason: '已取消 Google 登入視窗' };
      }
      console.warn('Google 登入失敗：', err);
      return { ok: false, reason: err?.message || '登入失敗' };
    }
  }

  async function signOutUser() {
    if (!fb) return;
    if (debounceTimerId !== null) {
      clearTimeout(debounceTimerId);
      debounceTimerId = null;
    }
    await fb.authMod.signOut(fb.auth);
    currentUser = null;
    setStatus('guest');
  }

  function getStateInfo() {
    return {
      status: syncStatus,
      user: currentUser,
      isConfigured: isFirebaseConfigured(),
      meta: loadSyncMeta(),
      activeSlot,
    };
  }

  root.FreeCellCloud = {
    CURRENT_SCHEMA_VERSION,
    init,
    migrateSave,
    loadLocalGameSnapshot,
    saveLocalGameSnapshot,
    markLocalChanged,
    scheduleCloudSync,
    applyCloudSaveLocally,
    pushLocalToCloud,
    signInWithGoogle,
    signOutUser,
    getStateInfo,
  };
})(window);

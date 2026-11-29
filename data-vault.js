/*
 * 網站加密資料檔（data.enc）
 * - 管理者匯入 Excel 後，在瀏覽器本機產生加密檔；放進網站資料夾推送即可。
 * - 使用者輸入密碼解開，可選擇記住這台裝置。
 * - 加密：AES-256-GCM；金鑰由密碼經 PBKDF2-SHA256（600,000 次）產生。
 * - 密碼不會寫在任何程式檔，也不會送到任何伺服器。
 *
 * 檔案格式：'ADE1'(4) | 迭代次數 uint32(4) | salt(16) | iv(12) | 密文
 *   密文 = AES-GCM( deflate-raw( JSON ) )，表頭作為附加驗證資料（AAD）。
 */
(() => {
  'use strict';

  const DATA_URL = 'data.enc';
  const MAGIC = [0x41, 0x44, 0x45, 0x31]; // "ADE1"
  const ITERATIONS = 600000;
  const HEADER_LEN = 36;
  const MIN_PASSWORD = 10;
  const DB_NAME = 'attendance-dashboard-vault-v1';
  const DB_STORE = 'keys';
  const KEY_ID = 'site';

  const $ = id => document.getElementById(id);

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /* ---------- 使用者／管理者切換（頁尾入口） ----------
   * 進入管理者需輸入管理者密碼（與同工的資料密碼分開）。
   * 網站上的 admin.json 只存密碼經 PBKDF2 產生的雜湊值，不含密碼本身。
   * 這是畫面鎖，讓同工不會誤入管理者畫面；真正能更新網站資料的，只有能推送 GitHub 的人。
   */
  const ROLE_KEY = 'attendance-dashboard-role-v1';
  const ADMIN_AUTH_KEY = 'attendance-dashboard-admin-auth-v1';
  const ADMIN_FILE = 'admin.json';
  const roleStore = {
    get(k) { try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (_) { return null; } },
    set(k, v, remember) {
      try {
        (remember ? localStorage : sessionStorage).setItem(k, v);
        (remember ? sessionStorage : localStorage).removeItem(k);
      } catch (_) {}
    },
    del(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (_) {} },
    remembered(k) { try { return !!localStorage.getItem(k); } catch (_) { return false; } }
  };
  let ADMIN_MODE = roleStore.get(ROLE_KEY) === 'admin';
  let adminLoginMode = 'login'; // login：輸入密碼；setup：第一次設定；change：更換密碼

  function applyRole() {
    document.body.classList.toggle('admin-mode', ADMIN_MODE);
    document.querySelectorAll('[data-role]').forEach(btn => {
      const on = (btn.dataset.role === 'admin') === ADMIN_MODE;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const change = $('adminChangePassword');
    if (change) change.hidden = !ADMIN_MODE;
  }
  function enterRole(admin, remember = true) {
    ADMIN_MODE = admin;
    if (admin) roleStore.set(ROLE_KEY, 'admin', remember);
    else { roleStore.del(ROLE_KEY); roleStore.del(ADMIN_AUTH_KEY); }
    applyRole();
    hideAdminLogin();
    const loaded = !document.getElementById('dashboard')?.classList.contains('hidden');
    if (!loaded) { setUnlockMessage(''); showUnlock(); }
    refreshAdmin();
  }
  applyRole();

  const toB64 = u8 => btoa(String.fromCharCode(...u8));
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function fetchAdminFile() {
    try {
      const r = await fetch(ADMIN_FILE, { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      return j?.format === 1 && j.salt && j.hash && j.iterations ? j : null;
    } catch (_) { return null; }
  }
  async function hashAdminPassword(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
    return toB64(new Uint8Array(bits));
  }

  function setAdminNotice(text) {
    const el = $('adminLoginNotice');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }
  function showAdminLogin(mode) {
    const form = $('adminLogin');
    if (!form) return;
    adminLoginMode = mode;
    const login = mode === 'login';
    $('adminLoginTitle').textContent = login ? '請輸入管理者密碼'
      : mode === 'setup' ? '第一次使用：請設定管理者密碼' : '更換管理者密碼';
    $('adminLoginHint').textContent = login ? ''
      : `密碼至少 ${MIN_PASSWORD} 個字，請和同工用的資料密碼不同。設定後會下載 admin.json，請放進網站資料夾並提交推送；推送後進入管理者就需要這組密碼。`;
    $('adminLoginHint').hidden = login;
    $('adminLoginPassword2').hidden = login;
    $('adminLoginRememberWrap').hidden = mode === 'change';
    $('adminLoginSubmit').textContent = login ? '進入管理者' : '設定並下載 admin.json';
    $('adminLoginPassword').setAttribute('autocomplete', login ? 'current-password' : 'new-password');
    $('adminLoginPassword').value = '';
    $('adminLoginPassword2').value = '';
    $('adminLoginError').textContent = '';
    setAdminNotice('');
    form.hidden = false;
    form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => $('adminLoginPassword').focus(), 50);
  }
  function hideAdminLogin() {
    const form = $('adminLogin');
    if (form) form.hidden = true;
    if ($('adminLoginPassword')) $('adminLoginPassword').value = '';
    if ($('adminLoginPassword2')) $('adminLoginPassword2').value = '';
  }
  async function requestAdmin() {
    if (ADMIN_MODE) return;
    if (!globalThis.crypto?.subtle) return;
    const file = await fetchAdminFile();
    showAdminLogin(file ? 'login' : 'setup');
  }
  async function onAdminLoginSubmit(event) {
    event.preventDefault();
    const p1 = $('adminLoginPassword').value;
    const p2 = $('adminLoginPassword2').value;
    const button = $('adminLoginSubmit');
    const error = $('adminLoginError');
    error.textContent = '';
    button.disabled = true;
    try {
      if (adminLoginMode === 'login') {
        const file = await fetchAdminFile();
        if (!file) { showAdminLogin('setup'); return; }
        const hash = await hashAdminPassword(p1, fromB64(file.salt), file.iterations);
        if (hash !== file.hash) throw new Error('管理者密碼不正確。');
        const remember = $('adminLoginRemember').checked;
        roleStore.set(ADMIN_AUTH_KEY, file.hash, remember);
        enterRole(true, remember);
        return;
      }
      if (p1.length < MIN_PASSWORD) throw new Error(`密碼至少 ${MIN_PASSWORD} 個字。`);
      if (p1 !== p2) throw new Error('兩次輸入的密碼不一樣。');
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const hash = await hashAdminPassword(p1, salt, ITERATIONS);
      const json = JSON.stringify({ format: 1, iterations: ITERATIONS, salt: toB64(salt), hash }, null, 2) + '\n';
      download(enc.encode(json), ADMIN_FILE, 'application/json');
      const changing = adminLoginMode === 'change';
      const remember = changing ? roleStore.remembered(ROLE_KEY) : $('adminLoginRemember').checked;
      roleStore.set(ADMIN_AUTH_KEY, hash, remember);
      if (!changing) enterRole(true, remember);
      hideAdminLogin();
      setAdminNotice(changing
        ? '已下載新的 admin.json。請放進網站資料夾、覆蓋舊檔並提交推送；推送完成前，進入管理者仍使用舊密碼。'
        : '已下載 admin.json。請放進網站資料夾並提交推送；推送後，進入管理者就需要輸入這組密碼。');
    } catch (err) {
      error.textContent = err?.message || '無法完成，請再試一次。';
    } finally {
      button.disabled = false;
    }
  }
  // 開啟時確認：網站上的 admin.json 換過密碼，或從未在這台裝置輸入過密碼，就退回使用者。
  async function verifyAdminSession() {
    if (!ADMIN_MODE) return;
    const file = await fetchAdminFile();
    if (file && roleStore.get(ADMIN_AUTH_KEY) !== file.hash) enterRole(false);
  }

  let packagePromise = null;   // 網站上的 data.enc（Uint8Array 或 null）
  let sessionKey = null;       // 本次開啟使用的金鑰（未勾選記住時只放在記憶體）
  let pendingPasswordChange = ''; // 管理者確認更換密碼用

  /* ---------- IndexedDB：只保存無法匯出的金鑰物件 ---------- */
  function openDb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function dbRun(mode, fn) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, mode);
        const req = fn(tx.objectStore(DB_STORE));
        tx.oncomplete = () => resolve(req?.result ?? null);
        tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  const getStoredKey = () => dbRun('readonly', s => s.get(KEY_ID)).catch(() => null);
  const putStoredKey = v => dbRun('readwrite', s => s.put(v, KEY_ID));
  const deleteStoredKey = () => dbRun('readwrite', s => s.delete(KEY_ID)).catch(() => null);

  /* ---------- 壓縮（舊版瀏覽器改用 SheetJS 內建解壓縮） ---------- */
  async function streamThrough(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function deflate(bytes) {
    if (globalThis.CompressionStream) {
      try { return await streamThrough(bytes, new CompressionStream('deflate-raw')); } catch (_) {}
    }
    return Uint8Array.from(XLSX.CFB.utils._deflateRaw(bytes));
  }
  async function inflate(bytes) {
    if (globalThis.DecompressionStream) {
      try { return await streamThrough(bytes, new DecompressionStream('deflate-raw')); } catch (_) {}
    }
    const blob = bytes.slice();
    blob.l = 0;
    return Uint8Array.from(XLSX.CFB.utils._inflateRaw(blob));
  }

  /* ---------- 加密／解密 ---------- */
  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  function parseHeader(bytes) {
    if (!bytes || bytes.length <= HEADER_LEN || MAGIC.some((b, i) => bytes[i] !== b)) {
      throw new Error('網站資料檔格式不正確。');
    }
    const iterations = new DataView(bytes.buffer, bytes.byteOffset + 4, 4).getUint32(0);
    return {
      iterations,
      salt: bytes.slice(8, 24),
      iv: bytes.slice(24, 36),
      header: bytes.slice(0, HEADER_LEN),
      body: bytes.slice(HEADER_LEN)
    };
  }

  async function decryptPackage(bytes, key) {
    const h = parseHeader(bytes);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: h.iv, additionalData: h.header }, key, h.body);
    const payload = JSON.parse(dec.decode(await inflate(new Uint8Array(plain))));
    if (payload?.format !== 1 || !payload.attendance?.rows) throw new Error('網站資料內容不完整。');
    return payload;
  }

  async function encryptPayload(payload, key, salt, iterations) {
    const header = new Uint8Array(HEADER_LEN);
    header.set(MAGIC, 0);
    new DataView(header.buffer).setUint32(4, iterations);
    header.set(salt, 8);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    header.set(iv, 24);
    const packed = await deflate(enc.encode(JSON.stringify(payload)));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, packed));
    const out = new Uint8Array(HEADER_LEN + cipher.length);
    out.set(header, 0);
    out.set(cipher, HEADER_LEN);
    return out;
  }

  const sameBytes = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);

  /* ---------- 讀取網站上的 data.enc ---------- */
  function fetchPackage(force) {
    if (!packagePromise || force) {
      packagePromise = fetch(DATA_URL, { cache: 'no-store' })
        .then(r => (r.ok ? r.arrayBuffer() : null))
        .then(b => (b && b.byteLength > HEADER_LEN ? new Uint8Array(b) : null))
        .catch(() => null);
    }
    return packagePromise;
  }

  /* ---------- 使用者：開啟時自動載入、輸入密碼 ---------- */
  async function loadRemembered() {
    if (!globalThis.crypto?.subtle) return null;
    const bytes = await fetchPackage();
    if (!bytes) return null;
    const stored = await getStoredKey();
    if (!stored?.key) return null;
    const h = parseHeader(bytes);
    if (!sameBytes(stored.salt, h.salt) || stored.iterations !== h.iterations) {
      // 管理者已更換密碼：舊金鑰作廢，請使用者重新輸入。
      await deleteStoredKey();
      setUnlockMessage('管理者已更換密碼，請輸入新密碼。');
      return null;
    }
    try {
      const payload = await decryptPackage(bytes, stored.key);
      sessionKey = stored.key;
      return payload;
    } catch (err) {
      console.warn('記住的金鑰無法解開網站資料', err);
      await deleteStoredKey();
      return null;
    }
  }

  function setUnlockMessage(text) {
    const el = $('vaultError');
    if (el) el.textContent = text || '';
  }

  async function showUnlock() {
    const panel = $('vaultPanel');
    if (!panel || !globalThis.crypto?.subtle) return;
    const bytes = await fetchPackage();
    if (ADMIN_MODE) { panel.hidden = !bytes; return; }
    // 一般同工沒有匯入功能：即使暫時抓不到資料檔，也顯示密碼區塊與說明。
    panel.hidden = false;
    if (!bytes) setUnlockMessage(navigator.onLine === false
      ? '目前離線，無法取得網站資料，請連上網路後重新整理。'
      : '目前網站尚未提供資料，請聯絡管理者。');
  }

  function markLoaded() {
    const panel = $('vaultPanel');
    if (panel) panel.hidden = true;
    setUnlockMessage('');
    refreshAdmin();
  }

  async function onUnlockSubmit(event) {
    event.preventDefault();
    const input = $('vaultPassword');
    const button = $('vaultSubmit');
    const password = input.value;
    if (!password) return;
    button.disabled = true;
    const label = button.textContent;
    button.textContent = '解密中…';
    setUnlockMessage('');
    try {
      const bytes = await fetchPackage(true);
      if (!bytes) throw new Error('目前網站沒有可用的資料檔，請稍後再試或匯入 Excel。');
      const h = parseHeader(bytes);
      const key = await deriveKey(password, h.salt, h.iterations);
      let payload;
      try { payload = await decryptPackage(bytes, key); }
      catch (_) { throw new Error('密碼不正確，請再試一次。'); }
      sessionKey = key;
      if ($('vaultRemember')?.checked) {
        await putStoredKey({ key, salt: h.salt, iterations: h.iterations, savedAt: Date.now() }).catch(() => {});
      } else {
        await deleteStoredKey();
      }
      input.value = '';
      globalThis.AttendanceApp.loadPublishedPayload(payload);
    } catch (err) {
      setUnlockMessage(err?.message || '無法載入網站資料。');
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  async function forget() {
    sessionKey = null;
    await deleteStoredKey();
    showUnlock();
    refreshAdmin();
  }

  /* ---------- 管理者：產生 data.enc ---------- */
  function refreshAdmin() {
    const box = $('vaultAdmin');
    if (!box) return;
    const src = globalThis.AttendanceApp?.getSourceRows?.();
    box.hidden = !(src?.fromExcel && src.attendance?.rows && globalThis.crypto?.subtle);
  }

  function setAdminStatus(text, isError) {
    const el = $('adminStatus');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
  }

  function lastDateHeader(rows) {
    const header = rows?.[0] || [];
    for (let i = header.length - 1; i >= 0; i--) {
      const m = String(header[i] ?? '').trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
      if (m) return `${m[1]}/${Number(m[2])}/${Number(m[3])}`;
    }
    return '';
  }

  function download(bytes, name = DATA_URL, type = 'application/octet-stream') {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onAdminBuild() {
    const p1 = $('adminPassword').value;
    const p2 = $('adminPassword2').value;
    const button = $('adminBuild');
    const src = globalThis.AttendanceApp?.getSourceRows?.();
    if (!src?.attendance?.rows) return setAdminStatus('請先匯入點名報表。', true);
    if (p1.length < MIN_PASSWORD) return setAdminStatus(`密碼至少 ${MIN_PASSWORD} 個字。建議用 4 個以上不相關的詞，用「-」連接。`, true);
    if (p1 !== p2) return setAdminStatus('兩次輸入的密碼不一樣。', true);

    button.disabled = true;
    setAdminStatus('產生中…');
    try {
      // 沿用網站目前的 salt：密碼不變時，使用者記住的裝置不用重新輸入。
      let salt = null;
      let iterations = ITERATIONS;
      let changed = false;
      const current = await fetchPackage(true);
      if (current) {
        const h = parseHeader(current);
        const key = await deriveKey(p1, h.salt, h.iterations);
        try { await decryptPackage(current, key); salt = h.salt; iterations = h.iterations; }
        catch (_) { changed = true; }
      }
      if (changed && pendingPasswordChange !== p1) {
        pendingPasswordChange = p1;
        setAdminStatus('這組密碼和網站上目前的資料不同。若確定要更換密碼，請再按一次「產生 data.enc」；更換後，所有使用者都要輸入新密碼。', true);
        return;
      }
      pendingPasswordChange = '';
      if (!salt) salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(p1, salt, iterations);
      const payload = {
        format: 1,
        createdAt: Date.now(),
        dataUntil: globalThis.AttendanceApp.getDataUntil?.() || lastDateHeader(src.attendance.rows),
        attendance: { name: src.attendance.name || '點名報表', rows: src.attendance.rows },
        baptism: src.baptism?.rows ? { name: src.baptism.name || '受浸報表', rows: src.baptism.rows } : null
      };
      const bytes = await encryptPayload(payload, key, salt, iterations);
      // 下載前先自我檢查：用同一組密碼解得開，內容列數一致。
      const check = await decryptPackage(bytes, await deriveKey(p1, salt, iterations));
      if (check.attendance.rows.length !== payload.attendance.rows.length) throw new Error('自我檢查失敗，請重試。');
      download(bytes);
      $('adminPassword').value = '';
      $('adminPassword2').value = '';
      const size = Math.max(1, Math.round(bytes.length / 1024));
      setAdminStatus(
        `已下載 data.enc（${size} KB，資料到 ${payload.dataUntil || '最新一週'}` +
        `${payload.baptism ? '，含受浸報表' : '，未含受浸報表'}）。` +
        '請放到網站資料夾、覆蓋舊的 data.enc，再從 VS Code 提交推送。' +
        (changed ? '密碼已更換，請把新密碼告訴需要的同工。' : '')
      );
    } catch (err) {
      console.error(err);
      setAdminStatus(err?.message || '產生失敗，請重試。', true);
    } finally {
      button.disabled = false;
    }
  }

  /* ---------- 綁定畫面 ---------- */
  function bind() {
    $('vaultForm')?.addEventListener('submit', onUnlockSubmit);
    $('adminBuild')?.addEventListener('click', onAdminBuild);
    document.querySelectorAll('[data-role]').forEach(btn => btn.addEventListener('click', () => {
      if (btn.dataset.role === 'admin') requestAdmin(); else enterRole(false);
    }));
    $('adminLogin')?.addEventListener('submit', onAdminLoginSubmit);
    $('adminLoginCancel')?.addEventListener('click', hideAdminLogin);
    $('adminChangePassword')?.addEventListener('click', () => showAdminLogin('change'));
    verifyAdminSession();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  globalThis.AttendanceVault = {
    loadRemembered,
    showUnlock,
    markLoaded,
    refreshAdmin,
    forget,
    // 供測試使用
    _internal: { encryptPayload, decryptPackage, deriveKey, parseHeader }
  };
})();

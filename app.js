// WATCHMAN veb-ilovasi (iPhone uchun, Android ilova bilan bir xil server protokoli).
// Server: wss://api.watchman.uz/ws, zaxira wss://watchman-fra.onrender.com/ws
// (sinov uchun: ?server=ws://127.0.0.1:18123/ws)
'use strict';

// 2026-11-21: server Frankfurt'ga ko'chdi. Asosiy - o'z domenimiz (hosting almashsa ham ilovani
// yangilash shart emas), zaxira - Render'dagi to'g'ridan-to'g'ri nom. Ketma-ket 2 marta ulanib
// bo'lmasa boshqasiga o'tiladi (Android ilovadagi kabi).
const SERVER_OVERRIDE = new URLSearchParams(location.search).get('server');
const SERVERS = SERVER_OVERRIDE ? [SERVER_OVERRIDE] : ['wss://api.watchman.uz/ws', 'wss://watchman-fra.onrender.com/ws'];
const CONNECT_TIMEOUT_MS = 12000;  // shuncha vaqtda kirish tasdiqlanmasa - urinish muvaffaqiyatsiz
let serverIdx = 0;
let serverFails = 0;
const STORE_KEY = 'watchman.creds';
const DEVICE_ID_KEY = 'watchman.deviceId';

// Kirishni butunlay to'xtatadigan xatolar (qayta urinish foydasiz - login oynasiga qaytamiz).
const FATAL_AUTH = {
  invalid_credentials: "Login yoki parol noto'g'ri.",
  invalid_master_password: "ID noto'g'ri.",
  too_many_attempts: "Ko'p marta xato kiritildi. 1 daqiqadan keyin qayta urinib ko'ring.",
  bad_auth_message: "Login, parol va ID ni to'liq kiriting.",
  device_removed: "Bu telefon hisobdan o'chirilgan. Hisob egasi ID ni o'zgartirgach qayta kirish mumkin.",
};

const $ = (id) => document.getElementById(id);
const state = {
  creds: null,
  ws: null,
  authed: false,
  deviceOnline: false,
  reconnectDelay: 0,
  hiddenAt: 0,
  reconnectTimer: null,
  pushPublicKey: null,
  status: {},
  statusAt: 0,
  alerts: [],
  location: null,
  locPendingTimer: null,
  manualClose: false,
};

// ---------------- Saqlash ----------------
function loadCreds() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}
function saveCreds(c) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(c)); } catch { /* xotira yopiq - sessiya davomida ishlaydi */ }
}
function clearCreds() {
  try { localStorage.removeItem(STORE_KEY); } catch { /* e'tiborsiz */ }
}
function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = 'web-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'web-anon';
  }
}

function deviceName() {
  const ua = navigator.userAgent;
  const kind = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'Kompyuter';
  return kind + ' (veb-ilova)';
}

// ---------------- Ko'rinish ----------------
function showView(name) {
  $('loginView').hidden = name !== 'login';
  $('mainView').hidden = name !== 'main';
  // Asosiy ekran - qotirilgan (iOS rezina surilishisiz); kirish oynasi klaviatura
  // chiqqanda surila olsin.
  document.documentElement.classList.toggle('app-locked', name === 'main');
}

let toastTimer = null;
function toast(text, isAlert) {
  const t = $('toast');
  t.textContent = text;
  t.className = 'toast' + (isAlert ? ' alert' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isAlert ? 6000 : 2500);
}

function setConn(kind, text) {
  const p = $('connPill');
  p.className = 'conn ' + kind;
  p.setAttribute('aria-label', text);
  p.title = text;
  document.querySelectorAll('[data-cmd]').forEach((b) => { b.disabled = !(state.authed && state.deviceOnline); });
  $('locRefresh').disabled = !(state.authed && state.deviceOnline) || !!state.locPendingTimer;
}

function updateConnPill() {
  if (!state.authed) setConn('wait', 'Ulanmoqda…');
  else if (!state.deviceOnline) setConn('bad', 'Mashina oflayn');
  else setConn('ok', 'Mashina onlayn');
}

function yes(v) { return typeof v === 'string' ? /ochiq|yoqilgan|toldirilgan/i.test(v) : !!v; }

// Android'dagi kabi: eshik/bagaj/kapot holatiga qarab mashina rasmi.
const CAR_IMAGES = {
  '000': 'ic_car', '100': 'ic_car_ochiq', '010': 'ic_car_bagaj_ochiq', '001': 'ic_car_kapot_ochiq',
  '110': 'ic_car_eshik_bagaj_ochiq', '101': 'ic_car_eshik_kapot_ochiq', '011': 'ic_car_bagaj_kapot_ochiq',
  '111': 'ic_car_hammasi_ochiq',
};

function renderStatus() {
  const s = state.status;
  const guardOn = s.quriqlash !== undefined ? /yoqilgan/i.test(s.quriqlash) : null;
  const badge = $('lockBadge');
  badge.hidden = guardOn === null;
  if (guardOn !== null) {
    const src = guardOn ? 'img/ic_lock.svg' : 'img/ic_lock_ochiq.svg';
    if (badge.getAttribute('src') !== src) badge.setAttribute('src', src);
    badge.alt = guardOn ? "Qo'riqlashda" : "Qo'riqlash o'chiq";
  }

  const engineOn = s.mator !== undefined ? /toldirilgan/i.test(s.mator) : s.accOn === true;
  $('smoke').hidden = !engineOn;
  $('engineBtn').classList.toggle('running', engineOn);
  // Rang: zavod uchun bosilgan yoki dvigatel ishlayapti - boshqa rang; o'chgach - asl holat.
  if (engineOn) state.engineStartPendingUntil = 0;
  $('engineBtn').classList.toggle('started', engineOn || Date.now() < (state.engineStartPendingUntil || 0));

  const doorsOpen = s.doorsOpen !== undefined ? !!s.doorsOpen : s.avtoulov !== undefined ? yes(s.avtoulov) : false;
  const trunkOpen = s.bagajHolati !== undefined && /ochiq/i.test(s.bagajHolati);
  const hoodOpen = s.kapotHolati !== undefined && /ochiq/i.test(s.kapotHolati);
  const key = (doorsOpen ? '1' : '0') + (trunkOpen ? '1' : '0') + (hoodOpen ? '1' : '0');
  const carSrc = 'img/' + CAR_IMAGES[key] + '.png';
  if ($('carImg').getAttribute('src') !== carSrc) $('carImg').setAttribute('src', carSrc);
  const open = [doorsOpen && 'Eshik ochiq', trunkOpen && 'Bagaj ochiq', hoodOpen && 'Kapot ochiq'].filter(Boolean);
  $('openWarn').textContent = open.join(', ');
  $('openWarn').hidden = !open.length;

  setVal('tempVal', typeof s.coolantC === 'number' ? s.coolantC + '°C' : '-', typeof s.coolantC === 'number' && s.coolantC >= 105);
  setVal('gearVal', s.gear || '-');
  // Tezlik faqat CAN'dan keladigan mashinada (Nexia 3) ko'rsatiladi.
  const hasSpeed = typeof s.speedKmh === 'number';
  $('speedCap').hidden = !hasSpeed;
  $('speedVal').hidden = !hasSpeed;
  if (hasSpeed) setVal('speedVal', String(s.speedKmh), s.speedKmh > 0 && !engineOn);
  // Eski firmware faqat foiz yuboradi (fuelPct) - yangilanguncha shuni ko'rsatamiz.
  const hasLitres = typeof s.fuelL === 'number';
  const hasFuel = hasLitres || typeof s.fuelPct === 'number';
  $('fuelCap').hidden = !hasFuel;
  $('fuelVal').hidden = !hasFuel;
  if (hasFuel) setVal('fuelVal', hasLitres ? s.fuelL + ' L' : s.fuelPct + '%', hasLitres ? s.fuelL <= 5 : s.fuelPct <= 10);
  // Haqiqiy qulf holati - faqat CAN'dan biladigan mashinada (Tracker 2 / Onix, 0x505).
  const hasLock = typeof s.doorLocked === 'boolean';
  $('lockCap').hidden = !hasLock;
  $('lockVal').hidden = !hasLock;
  if (hasLock) {
    $('lockCap').textContent = t('lockCap');
    setVal('lockVal', t(s.doorLocked ? 'lockClosed' : 'lockOpen'), !s.doorLocked);
  }
  const hasMetan = typeof s.metanPct === 'number';
  $('metanCap').hidden = !hasMetan;
  $('metanVal').hidden = !hasMetan;
  if (hasMetan) {
    // 5 ta tayoqcha (har biri 20 %): birinchisi qizil, qolgani yashil; yonmagani kulrang.
    const lit = Math.min(5, Math.ceil(Math.max(0, s.metanPct) / 20));
    [...$('metanVal').children].forEach((bar, i) => bar.classList.toggle('on', i < lit));
    $('metanVal').setAttribute('aria-label', 'METAN ' + s.metanPct + '%');
  }
  // Sirena tugmasi (bosh ekran): faqat mashina bu funksiyani qo'llasa ko'rinadi.
  const hasSiren = typeof s.tSirenOn === 'boolean';
  $('sirenBtn').hidden = !hasSiren;
  if (hasSiren) {
    $('sirenBtn').classList.toggle('off', !s.tSirenOn);
    $('sirenBtn').setAttribute('aria-label', t(s.tSirenOn ? 'sirenIsOn' : 'sirenIsOff'));
    $('sirenBtn').setAttribute('aria-pressed', s.tSirenOn ? 'true' : 'false');
  }
  setVal('batVal', s.akbQuvvati ? s.akbQuvvati + 'V' : '-', s.akbQuvvati && (parseFloat(s.akbQuvvati) < 11.8));
  setVal('accVal', s.accOn === 'ACC_HIGH' ? 'HIGH' : s.accOn === undefined && s.mator === undefined ? '-' : engineOn ? 'ON' : 'OFF');

  const cd = $('countdown');
  if (engineOn && typeof s.autoStartRemainingSec === 'number' && s.autoStartRemainingSec > 0) {
    const m = Math.floor(s.autoStartRemainingSec / 60);
    const sec = String(s.autoStartRemainingSec % 60).padStart(2, '0');
    // Harorat rejimida: yuqorida maqsad harorati, tagida xavfsizlik taymeri.
    cd.textContent = (typeof s.autoStartTempTarget === 'number' ? t('countTo', s.autoStartTempTarget) + '\n' : '') + m + ':' + sec;
    cd.hidden = false;
  } else {
    cd.hidden = true;
  }
}

function setVal(id, text, isAlert) {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle('alert', !!isAlert);
}

function fmtTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const hm = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return hm;
  return d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' }) + ' ' + hm;
}

function fmtHistTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

function renderAlerts() {
  const ul = $('alertList');
  ul.textContent = '';
  if (!state.alerts.length) {
    const li = document.createElement('li'); li.className = 'muted'; li.textContent = t('noneYet'); ul.appendChild(li);
    return;
  }
  for (const a of state.alerts.slice(0, 5)) {
    const li = document.createElement('li');
    if (a.type === 'alert') li.className = 'alert-item';
    const t = document.createElement('span'); t.textContent = trEvent(a.reason);
    const tm = document.createElement('span'); tm.className = 't'; tm.textContent = fmtTime(a.ts);
    li.append(t, tm);
    ul.appendChild(li);
  }
}

// ---------------- Joylashuv ----------------
const LOC_ERRORS = {
  not_found: 'locNotFound',
  few_networks: 'locFew',
  too_soon: 'locTooSoon',
  timeout: 'locTimeout',
};

function renderLocation() {
  const loc = state.location;
  if (!loc) {
    $('locText').textContent = t('locNone');
    $('locMapWrap').hidden = true;
    $('locLinks').hidden = true;
    return;
  }
  const acc = loc.accuracy ? t('locAcc', loc.accuracy) : '';
  $('locText').textContent = [t('locAt', fmtTime(loc.ts)), acc].filter(Boolean).join(' · ');
  const lat = loc.lat.toFixed(6);
  const lon = loc.lon.toFixed(6);
  // Ko'rinadigan maydon aniqlikka qarab (kamida ~300 m).
  const radiusM = Math.max((loc.accuracy || 0) * 3, 300);
  const dLat = radiusM / 111000;
  const dLon = dLat / Math.max(Math.cos((loc.lat * Math.PI) / 180), 0.2);
  const bbox = [loc.lon - dLon, loc.lat - dLat, loc.lon + dLon, loc.lat + dLat].map((v) => v.toFixed(5)).join(',');
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`;
  if ($('locMap').getAttribute('src') !== src) $('locMap').setAttribute('src', src);
  $('locGoogle').href = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  $('locYandex').href = `https://yandex.uz/maps/?pt=${lon},${lat}&z=17&l=map`;
  $('locMapWrap').hidden = false;
  $('locLinks').hidden = false;
}

function setLocPending(on) {
  clearTimeout(state.locPendingTimer);
  state.locPendingTimer = on ? setTimeout(() => {
    state.locPendingTimer = null;
    showLocError('timeout');
  }, 30000) : null;
  if (on) {
    $('locError').textContent = t('locPending');
    $('locError').hidden = false;
  }
  updateConnPill();
}

function showLocError(reason) {
  setLocPending(false);
  $('locError').textContent = t(LOC_ERRORS[reason] || 'locFail');
  $('locError').hidden = false;
}

$('locRefresh').addEventListener('click', () => {
  if (send({ type: 'cmd', cmd: 'RequestLocation' })) setLocPending(true);
  else toast(t('noServer'), true);
});

function renderHistory(events) {
  state.lastHistory = events;
  const ul = $('historyList');
  ul.textContent = '';
  if (!events || !events.length) {
    const li = document.createElement('li'); li.className = 'muted'; li.textContent = t('historyEmpty'); ul.appendChild(li);
    return;
  }
  for (const e of events) {
    const li = document.createElement('li');
    const tm = document.createElement('span'); tm.className = 't'; tm.textContent = fmtHistTime(e.ts);
    const t = document.createElement('span'); t.textContent = trEvent(e.event);
    li.append(tm, t);
    ul.appendChild(li);
  }
}

// ---------------- WebSocket ----------------
// Faqat server kirishni tasdiqlagach (auth_ok). Aks holda ulanish ochilgan
// zahoti (auth hali yuborilmay turib) ketgan buyruqni server "noto'g'ri kirish
// xabari" deb rad etadi va ilova hisobdan chiqib ketadi.
function send(obj) {
  if (state.authed && state.ws && state.ws.readyState === WebSocket.OPEN) {
    // at - telefon vaqti: server telefon tomonda ushlanib qolib, kechikib yetgan buyruqni tashlab yuboradi.
    state.ws.send(JSON.stringify({ ...obj, at: Date.now() }));
    return true;
  }
  return false;
}

function connect() {
  clearTimeout(state.reconnectTimer);
  if (!state.creds) return;
  if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) return;
  state.manualClose = false;
  state.authed = false;
  updateConnPill();

  let ws;
  try { ws = new WebSocket(SERVERS[serverIdx]); } catch { onConnectFailed(); scheduleReconnect(); return; }
  state.ws = ws;
  // Ulanish osilib qolsa (DNS/tarmoq) - kutib o'tirmasdan yopamiz, keyingi urinish boshqa manzilga bo'lishi mumkin.
  const connectTimer = setTimeout(() => {
    if (state.ws === ws && !state.authed) { try { ws.close(); } catch {} }
  }, CONNECT_TIMEOUT_MS);

  ws.onopen = () => {
    ws.send(JSON.stringify({
      type: 'auth',
      role: 'app',
      login: state.creds.login,
      password: state.creds.password,
      masterPassword: state.creds.id,
      deviceId: deviceId(),
      deviceName: deviceName(),
    }));
  };

  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleMessage(msg);
  };

  ws.onclose = () => {
    clearTimeout(connectTimer);
    if (state.ws !== ws) return;  // eski ulanishning kech kelgan hodisasi
    if (!state.authed && !state.manualClose) onConnectFailed();
    state.ws = null;
    state.authed = false;
    updateConnPill();
    if (!state.manualClose) scheduleReconnect();
  };
  ws.onerror = () => { /* onclose keyin keladi */ };
}

// Kirish tasdiqlanmay ulanish yopildi: ikki marta ketma-ket bo'lsa - boshqa server manzili.
function onConnectFailed() {
  serverFails++;
  if (serverFails >= 2 && SERVERS.length > 1) {
    serverIdx = (serverIdx + 1) % SERVERS.length;
    serverFails = 0;
  }
}

function scheduleReconnect() {
  clearTimeout(state.reconnectTimer);
  if (!state.creds) return;
  state.reconnectTimer = setTimeout(connect, state.reconnectDelay);
  state.reconnectDelay = Math.min(Math.max(state.reconnectDelay * 2, 1000), 30000);
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'auth_ok':
      state.authed = true;
      state.reconnectDelay = 0;
      serverFails = 0;
      // ID ni server kirishda tekshiradi - qurilmaga alohida tasdiq kerak emas.
      send({ type: 'cmd', cmd: 'RequestStatus' });
      // Ilova ochiq - qo'riqlash ogohlantirishining takroriy push'lari to'xtasin.
      if (document.visibilityState === 'visible') send({ type: 'alert_seen' });
      updateConnPill();
      break;
    case 'auth_error': {
      const fatal = FATAL_AUTH[msg.reason];
      if (fatal) {
        state.manualClose = true;
        if (state.ws) state.ws.close();
        logoutLocal(fatal);
      }
      break;
    }
    case 'device_status':
      state.deviceOnline = !!msg.online;
      updateConnPill();
      if (msg.online) {
        send({ type: 'cmd', cmd: 'RequestStatus' });
      }
      break;
    case 'push_config':
      state.pushPublicKey = msg.publicKey;
      refreshPushUi(undefined, true);  // mavjud obunani serverga bir marta eslatamiz
      break;
    case 'status':
      state.deviceOnline = true;
      Object.assign(state.status, msg);
      // Mashina gazni yubormay qo'ysa (gaz yo'q) - eski ko'rsatkich qolib ketmasin.
      if (!('metanPct' in msg)) { delete state.status.metanPct; delete state.status.metanV; }
      // Taymer faqat telefondan qilingan zavodda keladi - qo'lda zavodda eskisi qolib ketmasin.
      if (!('autoStartRemainingSec' in msg)) delete state.status.autoStartRemainingSec;
      if (!('autoStartTempTarget' in msg)) delete state.status.autoStartTempTarget;
      state.statusAt = Date.now();
      saveLastStatus();
      updateConnPill();
      renderStatus();
      if (!$('page-general').hidden) renderWifiNow();
      break;
    case 'alert':
    case 'notice':
      if (msg.reason) {
        state.alerts.unshift({ type: msg.type, reason: msg.reason, ts: Date.now() });
        state.alerts = state.alerts.slice(0, 20);
        renderAlerts();
        if (msg.type === 'alert' && document.visibilityState === 'visible') {
          if (/^Dvigatel qizib ketdi/.test(msg.reason)) {
            // "To'xtatish" bosilgach blokka buyruq yetguncha kelgan takror qayta jiringlatmasin.
            if (Date.now() - (state.overheatMutedAt || 0) < 8000) break;
            state.ringOverheat = true;
          }
          startRing(trEvent(msg.reason));
          send({ type: 'alert_seen' });
        }
        else toast(trEvent(msg.reason), msg.type === 'alert');
      }
      break;
    case 'cmd_noreply':
      toast(t('cmdNoReply'), true);
      break;
    case 'cmd_stale':
      toast(t('cmdStale'), true);
      break;
    case 'wm':
      onWmReply(msg);
      break;
    case 'history':
      renderHistory(msg.events);
      break;
    case 'location':
      if (Number.isFinite(msg.lat) && Number.isFinite(msg.lon)) {
        state.location = { lat: msg.lat, lon: msg.lon, accuracy: msg.accuracy, ts: msg.ts || Date.now() };
        if (state.locPendingTimer) setLocPending(false);
        $('locError').hidden = true;
        renderLocation();
      }
      break;
    case 'location_error':
      // Faqat o'zimiz so'raganda ko'rsatamiz - avtomatik (qulflanganda va h.k.)
      // skanerlash xatosi eski ma'lum joyni ko'rsatib turishga xalaqit bermasin.
      if (state.locPendingTimer) showLocError(msg.reason);
      break;
    case 'devices':
      renderDevices(msg.items);
      break;
    case 'device_remove_result':
      onDeviceRemoveResult(msg);
      break;
    case 'master_password_result':
      onMasterPasswordResult(msg);
      break;
    case 'push_subscribe_result':
      refreshPushUi(msg.ok ? t('pushOnShort') : t('pushNotSaved'));
      break;
    default:
      break;
  }
}

// ---------------- Kirish / chiqish ----------------
// Oxirgi holat telefonda (login bo'yicha) saqlanadi - ilova ochilishi bilan darhol
// ko'rsatiladi, server/mashinadan yangisi kelguncha kutib turilmaydi.
const LAST_STATUS_KEY = 'watchman.lastStatus';
function saveLastStatus() {
  try { localStorage.setItem(LAST_STATUS_KEY, JSON.stringify({ login: state.creds && state.creds.login, status: state.status })); } catch { /* e'tiborsiz */ }
}
function loadLastStatus() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_STATUS_KEY) || 'null');
    if (v && state.creds && v.login === state.creds.login && v.status) Object.assign(state.status, v.status);
  } catch { /* e'tiborsiz */ }
}

function enterMain() {
  if (!Object.keys(state.status).length) loadLastStatus();
  showView('main');
  $('loginShown').textContent = state.creds.login;
  updateConnPill();
  renderStatus();
  renderAlerts();
  showInstallHint();
  registerSw();
}

function logoutLocal(errorText) {
  clearTimeout(state.reconnectTimer);
  state.creds = null;
  state.status = {};
  state.alerts = [];
  state.location = null;
  setLocPending(false);
  $('locError').hidden = true;
  renderLocation();
  clearCreds();
  try { localStorage.removeItem(LAST_STATUS_KEY); } catch { /* e'tiborsiz */ }
  closeAllPages();
  showView('login');
  const err = $('loginError');
  err.textContent = errorText || '';
  err.hidden = !errorText;
  $('loginBtn').disabled = false;
}

$('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const login = $('loginInput').value.trim();
  const password = $('passwordInput').value;
  const id = $('idInput').value;
  if (!login || !password || !id) {
    $('loginError').textContent = "Login, parol va ID ni to'liq kiriting.";
    $('loginError').hidden = false;
    return;
  }
  $('loginError').hidden = true;
  $('loginBtn').disabled = true;
  state.creds = { login, password, id };
  saveCreds(state.creds);
  state.reconnectDelay = 0;
  if (state.ws) { state.manualClose = true; state.ws.close(); state.ws = null; }
  enterMain();
  connect();
});

$('logoutBtn').addEventListener('click', async () => {
  const ok = await askConfirm(t('logoutAsk'));
  if (!ok) return;
  let endpoint = null;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) { endpoint = sub.endpoint; await sub.unsubscribe(); }
  } catch { /* e'tiborsiz */ }
  send({ type: 'logout', pushEndpoint: endpoint });
  state.manualClose = true;
  if (state.ws) state.ws.close();
  logoutLocal();
});

// ---------------- Buyruqlar ----------------
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-cmd]');
  if (!btn || btn.disabled) return;
  const cmd = btn.dataset.cmd;
  if (btn.dataset.confirm && !(await askConfirm(btn.dataset.confirm))) return;
  if (send({ type: 'cmd', cmd })) {
    if (cmd === 'EngineStart') onEngineButtonSent();
    toast('Yuborildi: ' + (btn.getAttribute('aria-label') || btn.textContent).replace(/\s+/g, ' ').trim());
    if (navigator.vibrate) navigator.vibrate(30);
  } else {
    toast(t('noServer'), true);
  }
});

// ENGINE tugmasi: o't oldirish uchun bosilsa - darhol rang o'zgaradi (o't olguncha kutiladi,
// 60 s ichida o't olmasa - asl rangga qaytadi); o'chirish uchun bosilsa - darhol asl rang.
const ENGINE_START_WAIT_MS = 60000;
function onEngineButtonSent() {
  const s = state.status;
  const engineOn = s.mator !== undefined ? /toldirilgan/i.test(s.mator) : s.accOn === true;
  clearTimeout(state.engineStartTimer);
  if (engineOn || $('engineBtn').classList.contains('started')) {
    state.engineStartPendingUntil = 0;
    $('engineBtn').classList.remove('started');
  } else {
    state.engineStartPendingUntil = Date.now() + ENGINE_START_WAIT_MS;
    $('engineBtn').classList.add('started');
    state.engineStartTimer = setTimeout(renderStatus, ENGINE_START_WAIT_MS + 100);
  }
}

function askConfirm(text) {
  return new Promise((resolve) => {
    $('confirmText').textContent = text;
    $('confirmBox').hidden = false;
    const done = (v) => {
      $('confirmBox').hidden = true;
      $('confirmYes').onclick = null;
      $('confirmNo').onclick = null;
      resolve(v);
    };
    $('confirmYes').onclick = () => done(true);
    $('confirmNo').onclick = () => done(false);
  });
}

// ---------------- Sahifalar (Android: ☰ -> Sozlamalar -> ...) ----------------
const pageStack = [];
function openPage(name) {
  const el = $('page-' + name);
  if (!el) return;
  pageStack.forEach((p) => { $('page-' + p).hidden = true; });
  pageStack.push(name);
  el.hidden = false;
  el.scrollTop = 0;
  if (name === 'history') send({ type: 'cmd', cmd: 'GetHistory', limit: 6000 });
  if (name === 'push') refreshPushUi();
  if (name === 'timer') fillTimerForm();
  if (name === 'autotemp') fillAutoTempForm();
  if (name === 'autocool') fillClimateForm('cool');
  if (name === 'autoheat') fillClimateForm('heat');
  if (name === 'autoseats') fillSeatsForm();
  if (name === 'autoakb') fillAkbForm();
  if (name === 'alarm') fillAlarmForm();
  if (name === 'general') renderWifiNow();
  if (name === 'wm') wmOpen();
}
function closePage() {
  const cur = pageStack.pop();
  if (cur) $('page-' + cur).hidden = true;
  if (cur === 'wm') wmClose();
  const prev = pageStack[pageStack.length - 1];
  if (prev) $('page-' + prev).hidden = false;
}
function closeAllPages() {
  while (pageStack.length) closePage();
}
$('menuBtn').addEventListener('click', () => openPage('menu'));
document.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => openPage(b.dataset.page)));
document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', closePage));
$('historyRefresh').addEventListener('click', () => send({ type: 'cmd', cmd: 'GetHistory', limit: 6000 }));

// Tungi rejim (Android'dagi "Световой режим") - shu telefonda eslab qolinadi.
const THEME_KEY = 'watchman.theme';
function applyTheme(dark) {
  $('mainView').classList.toggle('dark', dark);
  $('darkToggle').checked = dark;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#000000' : '#141414');
}
$('darkToggle').addEventListener('change', (e) => {
  applyTheme(e.target.checked);
  try { localStorage.setItem(THEME_KEY, e.target.checked ? 'dark' : 'light'); } catch { /* e'tiborsiz */ }
});
try { applyTheme(localStorage.getItem(THEME_KEY) === 'dark'); } catch { applyTheme(false); }

// ---------------- AUX ikonkalari (Android: Sozlamalar -> AUX -> "Funksiyani tanlang") ----------------
// Tugma har doim o'z buyrug'ini (Aux 1/2/3) yuboradi - tanlov faqat ikonka va nomni o'zgartiradi.
const AUX_FUNCS = [
  { key: 'Aux 1', label: 'AUX 1', cls: 'ico-aux1' },
  { key: 'Aux 2', label: 'AUX 2', cls: 'ico-aux2' },
  { key: 'Aux 3', label: 'AUX 3', cls: 'ico-aux3' },
  { key: 'Signal', label: 'Signal', cls: 'ico-signal' },
  { key: 'Chiroqlar', label: 'Chiroqlar', cls: 'ico-fara' },
  { key: 'Lyuk', label: 'Lyuk', cls: 'ico-telefon' },
  { key: 'Yon oyna', label: 'Yon oyna', cls: 'ico-bakavoy' },
];
const AUX_KEY = 'watchman.auxIcons';
function loadAuxChoice() {
  const def = { 1: 'Aux 1', 2: 'Aux 2', 3: 'Aux 3' };
  try { return Object.assign(def, JSON.parse(localStorage.getItem(AUX_KEY) || '{}')); } catch { return def; }
}
function applyAuxIcons() {
  const choice = loadAuxChoice();
  document.querySelectorAll('[data-aux-slot]').forEach((el) => {
    const fn = AUX_FUNCS.find((x) => x.key === choice[el.dataset.auxSlot]) || AUX_FUNCS[0];
    el.className = 'mask ' + fn.cls;
    const btn = el.closest('[data-cmd]');
    if (btn) btn.setAttribute('aria-label', fn.label + ' (AUX ' + el.dataset.auxSlot + ')');
  });
}
let auxPickSlot = null;
document.querySelectorAll('[data-aux-pick]').forEach((b) => b.addEventListener('click', () => {
  auxPickSlot = b.dataset.auxPick;
  const current = loadAuxChoice()[auxPickSlot];
  const list = $('auxPickerList');
  list.textContent = '';
  for (const fn of AUX_FUNCS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pick-item';
    item.setAttribute('aria-pressed', fn.key === current ? 'true' : 'false');
    const r = document.createElement('span'); r.className = 'round small';
    const m = document.createElement('span'); m.className = 'mask ' + fn.cls;
    r.appendChild(m);
    item.append(r, document.createTextNode(fn.label));
    item.addEventListener('click', () => {
      const choice = loadAuxChoice();
      choice[auxPickSlot] = fn.key;
      try { localStorage.setItem(AUX_KEY, JSON.stringify(choice)); } catch { /* e'tiborsiz */ }
      applyAuxIcons();
      $('auxPicker').hidden = true;
    });
    list.appendChild(item);
  }
  $('auxPickerTitle').textContent = t('auxPickN', auxPickSlot);
  $('auxPicker').hidden = false;
}));
$('auxPickerClose').addEventListener('click', () => { $('auxPicker').hidden = true; });
applyAuxIcons();

// ---------------- Taymer (Android TimerSettingsFragment, buyruq SetTimers) ----------------
function fillTimerForm() {
  const s = state.status;
  const sec = (ms) => (typeof ms === 'number' ? String(Math.round(ms / 100) / 10) : '');
  $('tAux1').value = sec(s.tAux1Ms);
  $('tAux2').value = sec(s.tAux2Ms);
  $('tAux3').value = sec(s.tAux3Ms);
  $('tLock').value = sec(s.tLockMs);
  $('tAuto').value = typeof s.tAutoStartMin === 'number' ? String(s.tAutoStartMin) : '';
  $('timerError').hidden = true;
}
$('timerForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = (t) => { $('timerError').textContent = t; $('timerError').hidden = false; };
  const secToMs = (id, name) => {
    const v = parseFloat($(id).value.replace(',', '.'));
    if (!(v >= 0.1 && v <= 30)) { err(t('errSeconds', name)); return null; }
    return Math.round(v * 1000);
  };
  const aux1Ms = secToMs('tAux1', 'AUX 1'); if (aux1Ms === null) return;
  const aux2Ms = secToMs('tAux2', 'AUX 2'); if (aux2Ms === null) return;
  const aux3Ms = secToMs('tAux3', 'AUX 3'); if (aux3Ms === null) return;
  const lockMs = secToMs('tLock', t('lockWord')); if (lockMs === null) return;
  const autoStartMin = parseInt($('tAuto').value, 10);
  if (!(autoStartMin === 0 || (autoStartMin >= 5 && autoStartMin <= 30))) { err(t('errAutoMin')); return; }
  $('timerError').hidden = true;
  if (send({ type: 'cmd', cmd: 'SetTimers', aux1Ms, aux2Ms, aux3Ms, lockMs, autoStartMin })) toast(t('saved'));
  else toast(t('noServer'), true);
});

// ---------------- Avtozapusk -> TEMP (buyruq SetAutoTemp) ----------------
function fillAutoTempForm() {
  const s = state.status;
  const supported = typeof s.tAutoTempC === 'number';
  $('autoTempOn').checked = !!s.tAutoTempOn;
  $('autoTempC').value = supported ? String(s.tAutoTempC) : '80';
  $('autoTempNote').hidden = supported || !state.statusAt;
  $('autoTempError').hidden = true;
}
$('autoTempForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = (t) => { $('autoTempError').textContent = t; $('autoTempError').hidden = false; };
  const tempC = Number($('autoTempC').value.trim());
  if (!Number.isInteger(tempC) || tempC < 60 || tempC > 99) { err(t('tempErr')); return; }
  $('autoTempError').hidden = true;
  if (send({ type: 'cmd', cmd: 'SetAutoTemp', tempOn: $('autoTempOn').checked, tempC })) toast(t('saved'));
  else toast(t('noServer'), true);
});

// ---------------- Avtozapusk -> COOL / HEAT (buyruq SetClimate) ----------------
function fillClimateForm(key) {
  const s = state.status;
  const K = key === 'cool' ? 'Cool' : 'Heat';
  const supported = typeof s['t' + K + 'On'] === 'boolean';
  $(key + 'On').checked = !!s['t' + K + 'On'];
  $(key + 'Btn').checked = supported ? !!s['t' + K + 'Btn'] : true;
  $(key + 'NoFw').hidden = supported || !state.statusAt;
  $(key + 'NoPin').hidden = !supported || s['t' + K + 'Pin'] !== false;
}
document.querySelectorAll('[data-climate]').forEach((form) => form.addEventListener('submit', (e) => {
  e.preventDefault();
  const key = form.dataset.climate;
  const msg = { type: 'cmd', cmd: 'SetClimate' };
  msg[key + 'On'] = $(key + 'On').checked;
  msg[key + 'Btn'] = $(key + 'Btn').checked;
  if (send(msg)) toast(t('saved'));
  else toast(t('noServer'), true);
}));

// ---------------- Avtozapusk -> SEATS (buyruq SetSeats) ----------------
function fillSeatsForm() {
  const s = state.status;
  const supported = typeof s.tSeatBtn === 'boolean';
  $('seatBtn').checked = supported ? s.tSeatBtn : true;
  for (let n = 1; n <= 4; n++) $('seat' + n).checked = !!s['tSeat' + n];
  $('seatsNoFw').hidden = supported || !state.statusAt;
}
$('autoseatsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = { type: 'cmd', cmd: 'SetSeats', seatBtn: $('seatBtn').checked };
  for (let n = 1; n <= 4; n++) msg['seat' + n] = $('seat' + n).checked;
  if (send(msg)) toast(t('saved'));
  else toast(t('noServer'), true);
});

// ---------------- Avtozapusk -> AKB (avtomatik zaryadlash, buyruq SetBattAuto) ----------------
function fillAkbForm() {
  const s = state.status;
  const supported = typeof s.tAkbAuto === 'boolean';
  $('akbAuto').checked = !!s.tAkbAuto;
  $('akbV').value = typeof s.tAkbV === 'number' ? s.tAkbV.toFixed(1) : '11.8';
  $('akbSec').value = typeof s.tAkbSec === 'number' ? String(s.tAkbSec) : '60';
  $('akbMin').value = typeof s.tAkbMin === 'number' ? String(s.tAkbMin) : '10';
  $('akbNoFw').hidden = (supported && typeof s.tAkbMin === 'number') || !state.statusAt;
  $('akbError').hidden = true;
}
$('autoakbForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = (m) => { $('akbError').textContent = m; $('akbError').hidden = false; };
  const v = parseFloat($('akbV').value.replace(',', '.'));
  const sec = Number($('akbSec').value.trim());
  const min = Number($('akbMin').value.trim());
  if (!(v >= 10 && v <= 13)) { err(t('akbVErr')); return; }
  if (!Number.isInteger(sec) || sec < 5 || sec > 3600) { err(t('akbSecErr')); return; }
  if (!Number.isInteger(min) || min < 1 || min > 60) { err(t('akbMinErr')); return; }
  $('akbError').hidden = true;
  if (send({ type: 'cmd', cmd: 'SetBattAuto', on: $('akbAuto').checked, v: Math.round(v * 10) / 10, sec, min })) toast(t('saved'));
  else toast(t('noServer'), true);
});

// ---------------- Budilnik (haftalik avtozapusk, buyruq SetAlarms) ----------------
// Blokdagi format: tAlarms = [[on, kunlar(bit0=Du..bit6=Ya), soat, daqiqa, f(bit0 COOL, bit1 HEAT, bit2 SEATS)], ...]
const ALARM_MAX = 4;
const ALARM_DAY_KEYS = ['dMo', 'dTu', 'dWe', 'dTh', 'dFr', 'dSa', 'dSu'];
const ALARM_OPTS = [['secCool', 1], ['secHeat', 2], ['secSeats', 4]];
let alarmDraft = [];

function readAlarmCards() {
  return [...$('alarmList').querySelectorAll('.alarm-card')].map((card) => {
    const [h, m] = (card.querySelector('.alarm-time').value || '').split(':').map(Number);
    let d = 0, f = 0;
    card.querySelectorAll('[data-day]').forEach((c) => { if (c.checked) d |= 1 << Number(c.dataset.day); });
    card.querySelectorAll('[data-opt]').forEach((c) => { if (c.checked) f |= Number(c.dataset.opt); });
    return { on: card.querySelector('.alarm-on input').checked, d, h, m, f };
  });
}

function renderAlarmCards() {
  const list = $('alarmList');
  list.textContent = '';
  alarmDraft.forEach((a, idx) => {
    const card = document.createElement('div');
    card.className = 'alarm-card';
    const top = document.createElement('div');
    top.className = 'alarm-top';
    const time = document.createElement('input');
    time.type = 'time';
    time.className = 'alarm-time';
    time.required = true;
    time.value = String(a.h).padStart(2, '0') + ':' + String(a.m).padStart(2, '0');
    time.setAttribute('aria-label', t('alarmTime'));
    const sw = document.createElement('label');
    sw.className = 'alarm-on';
    sw.innerHTML = '<input type="checkbox" role="switch"><i></i>';
    sw.querySelector('input').checked = a.on;
    sw.querySelector('input').setAttribute('aria-label', t('alarmOn'));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'alarm-del';
    del.textContent = '×';
    del.setAttribute('aria-label', t('alarmDelete'));
    del.addEventListener('click', () => { alarmDraft = readAlarmCards(); alarmDraft.splice(idx, 1); renderAlarmCards(); });
    top.append(time, sw, del);

    const chip = (attr, val, label, checked) => {
      const l = document.createElement('label');
      l.className = 'chip';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.dataset[attr] = String(val);
      i.checked = checked;
      const s = document.createElement('span');
      s.textContent = label;
      l.append(i, s);
      return l;
    };
    const days = document.createElement('div');
    days.className = 'chip-row days';
    ALARM_DAY_KEYS.forEach((k, b) => days.append(chip('day', b, t(k), !!(a.d & (1 << b)))));
    const opts = document.createElement('div');
    opts.className = 'chip-row';
    ALARM_OPTS.forEach(([k, bit]) => opts.append(chip('opt', bit, t(k), !!(a.f & bit))));
    card.append(top, days, opts);
    list.append(card);
  });
  $('alarmAdd').hidden = alarmDraft.length >= ALARM_MAX;
}

function fillAlarmForm() {
  const s = state.status;
  const supported = Array.isArray(s.tAlarms);
  alarmDraft = supported ? s.tAlarms.map(([on, d, h, m, f]) => ({ on: !!on, d, h, m, f })) : [];
  $('alarmNoFw').hidden = supported || !state.statusAt;
  $('alarmNoClock').hidden = !supported || s.tClock !== false;
  $('alarmError').hidden = true;
  renderAlarmCards();
}
$('alarmAdd').addEventListener('click', () => {
  alarmDraft = readAlarmCards();
  if (alarmDraft.length >= ALARM_MAX) return;
  alarmDraft.push({ on: true, d: 31, h: 7, m: 0, f: 0 });  // Du-Ju 07:00
  renderAlarmCards();
});
$('alarmForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = (m) => { $('alarmError').textContent = m; $('alarmError').hidden = false; };
  const alarms = readAlarmCards();
  for (const a of alarms) {
    if (!Number.isInteger(a.h) || !Number.isInteger(a.m) || a.h < 0 || a.h > 23 || a.m < 0 || a.m > 59) { err(t('alarmErrTime')); return; }
    if (a.on && a.d === 0) { err(t('alarmErrDays')); return; }
  }
  $('alarmError').hidden = true;
  alarmDraft = alarms;
  if (send({ type: 'cmd', cmd: 'SetAlarms', alarms })) toast(t('saved'));
  else toast(t('noServer'), true);
});

// ---------------- Language ----------------
function renderLangPage() {
  document.querySelectorAll('[data-lang]').forEach((b) => {
    const on = b.dataset.lang === currentLang;
    b.querySelector('span').textContent = on ? '✓' : '';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
  setLang(b.dataset.lang);
  renderLangPage();
  // JS yozgan matnlar ham yangi tilda qayta chiziladi.
  renderAlerts();
  if (state.lastHistory) renderHistory(state.lastHistory);
  renderLocation();
  renderWifiNow();
  refreshPushUi();
}));
applyI18n();
renderLangPage();
shareLangWithSw();

// ---------------- Sirena yoqish/o'chirish (bosh ekran, buyruq SetSiren) ----------------
$('sirenBtn').addEventListener('click', () => {
  const on = !state.status.tSirenOn;
  if (send({ type: 'cmd', cmd: 'SetSiren', on })) toast(t(on ? 'sirenTurnedOn' : 'sirenTurnedOff'));
  else toast(t('noServer'), true);
});

// ---------------- Sozlamalar: WiFi (buyruq SetWifi) ----------------
function renderWifiNow() {
  const s = state.status;
  if (!s.wifiSsid) {
    $('wifiNow').textContent = t('wifiUnknown');
    return;
  }
  let text = t('wifiNow', s.wifiSsid);
  if (typeof s.wifiRssi === 'number') {
    const q = t(s.wifiRssi >= -60 ? 'sigExcellent' : s.wifiRssi >= -70 ? 'sigGood' : s.wifiRssi >= -80 ? 'sigFair' : 'sigWeak');
    text += '\n' + t('wifiSignal', q, s.wifiRssi);
  }
  $('wifiNow').textContent = text;
}
$('wifiForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ssid = $('wifiSsid').value.trim();
  if (!ssid) { toast(t('wifiEmpty')); return; }
  if (!(await askConfirm('ESP32 "' + ssid + '" tarmog\'iga ulanadi. Parol noto\'g\'ri bo\'lsa, eski tarmoqqa qaytadi. Davom etilsinmi?'))) return;
  if (send({ type: 'cmd', cmd: 'SetWifi', wifiSsid: ssid, wifiPassword: $('wifiPass').value })) {
    toast(t('wifiSent'));
    $('wifiPass').value = '';
  } else {
    toast(t('noServer'), true);
  }
});

// ---------------- Sozlamalar: ID ni o'zgartirish (buyruq SetMasterPassword) ----------------
let pendingNewId = null;
let idTimer = null;
$('idForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = (t) => { $('idError').textContent = t; $('idError').hidden = false; };
  const oldId = $('idOld').value, newId = $('idNew').value, newId2 = $('idNew2').value;
  if (!oldId || !newId) { err(t('idErrEmpty')); return; }
  if (newId !== newId2) { err(t('idErrMatch')); return; }
  $('idError').hidden = true;
  if (!send({ type: 'cmd', cmd: 'SetMasterPassword', oldPassword: oldId, newPassword: newId })) {
    toast(t('noServer'), true);
    return;
  }
  pendingNewId = newId;
  clearTimeout(idTimer);
  idTimer = setTimeout(() => {
    if (pendingNewId === null) return;
    pendingNewId = null;
    err(t('idNoReply'));
  }, 15000);
});
function onMasterPasswordResult(msg) {
  if (pendingNewId === null) return;  // bu telefon so'ramagan (yoki allaqachon javob olingan)
  clearTimeout(idTimer);
  if (msg.ok) {
    // Keyingi ulanishda yangi ID bilan kiriladi - aks holda server rad etardi.
    state.creds.id = pendingNewId;
    saveCreds(state.creds);
    ['idOld', 'idNew', 'idNew2'].forEach((id) => { $(id).value = ''; });
    toast(t('idChanged'));
  } else {
    const reasons = {
      demo: 'idDemo',
      device_offline: 'idOffline',
      device_timeout: 'idTimeout',
      device_rejected: 'idRejected',
      busy: 'idBusy',
    };
    $('idError').textContent = t(reasons[msg.reason] || 'idWrongOld');
    $('idError').hidden = false;
  }
  pendingNewId = null;
}

// ---------------- Sozlamalar: Qurilmalar (devices_list / device_remove) ----------------
let devRemoveTarget = null;
$('devicesBtn').addEventListener('click', () => {
  if (!send({ type: 'devices_list' })) { toast(t('noServer'), true); return; }
  $('devicesList').innerHTML = '<li class="muted">' + t('loading') + '</li>';
  $('devRemoveForm').hidden = true;
  $('devicesBox').hidden = false;
});
$('devicesClose').addEventListener('click', () => { $('devicesBox').hidden = true; });
$('devRemoveCancel').addEventListener('click', () => { $('devRemoveForm').hidden = true; devRemoveTarget = null; });

function renderDevices(items) {
  const ul = $('devicesList');
  ul.textContent = '';
  items = Array.isArray(items) ? items : [];
  const online = items.filter((d) => d.online).length;
  $('devicesTitle').textContent = t('devTitleN', items.length, online);
  if (!items.length) {
    const li = document.createElement('li'); li.className = 'muted'; li.textContent = t('devEmpty'); ul.appendChild(li);
    return;
  }
  for (const d of items) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    const name = document.createElement('div'); name.className = 'dev-name';
    name.textContent = (d.name || t('devUnknown')) + (d.current ? t('devThis') : '');
    const sub = document.createElement('div'); sub.className = 'dev-sub';
    if (d.online) { sub.textContent = t('devOnline'); sub.classList.add('on'); }
    else sub.textContent = d.lastSeen ? t('devLast', fmtTime(d.lastSeen)) : t('devOffline');
    info.append(name, sub);
    li.appendChild(info);
    if (!d.current) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn small-danger'; b.textContent = t('devRemove');
      b.addEventListener('click', () => {
        devRemoveTarget = d.deviceId;
        $('devRemoveText').textContent = t('devAsk', d.name || t('devPhone'));
        $('devRemoveId').value = '';
        $('devRemoveError').hidden = true;
        $('devRemoveForm').hidden = false;
        $('devRemoveId').focus();
      });
      li.appendChild(b);
    }
    ul.appendChild(li);
  }
}
$('devRemoveForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = $('devRemoveId').value;
  if (!devRemoveTarget || !id) { $('devRemoveError').textContent = t('devEnterId'); $('devRemoveError').hidden = false; return; }
  if (!send({ type: 'device_remove', deviceId: devRemoveTarget, masterPassword: id })) toast(t('noServer'), true);
});
const DEV_REMOVE_ERRORS = {
  wrong_id: 'devWrongId',
  self: 'devSelf',
  too_many_attempts: 'devTooMany',
  not_found: 'devNotFound',
};
function onDeviceRemoveResult(msg) {
  if (msg.ok) {
    toast(t('devRemoved'));
    $('devRemoveForm').hidden = true;
    devRemoveTarget = null;
  } else {
    $('devRemoveError').textContent = t(DEV_REMOVE_ERRORS[msg.reason] || 'devFailed');
    $('devRemoveError').hidden = false;
  }
}

// ---------------- O'rnatish va push ----------------
function isIos() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }

function showInstallHint() {
  $('installHint').hidden = !(isIos() && !isStandalone());
}

let swReg = null;
async function registerSw() {
  if (!('serviceWorker' in navigator) || swReg) return swReg;
  try { swReg = await navigator.serviceWorker.register('sw.js'); } catch { swReg = null; }
  refreshPushUi();
  return swReg;
}

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// resend=true faqat ulanish paytida (push_config) - aks holda
// push_subscribe -> push_subscribe_result -> refreshPushUi aylanib qolardi.
async function refreshPushUi(note, resend = false) {
  const st = $('pushStatus');
  const btn = $('pushBtn');
  btn.hidden = true;
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    st.textContent = isIos() && !isStandalone()
      ? t('pushAddHome')
      : t('pushUnsupported');
    return;
  }
  if (!state.pushPublicKey) {
    st.textContent = t('pushNoServer');
    return;
  }
  if (Notification.permission === 'denied') {
    st.textContent = t('pushDenied');
    return;
  }
  const reg = swReg || await registerSw();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub && Notification.permission === 'granted') {
    st.textContent = note || t('pushOn');
    if (resend) send({ type: 'push_subscribe', subscription: sub.toJSON() });
    return;
  }
  st.textContent = t('pushOff');
  btn.hidden = false;
}

$('pushBtn').addEventListener('click', async () => {
  // iOS ruxsat so'rovini faqat foydalanuvchi bosganda ko'rsatadi.
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { refreshPushUi(); return; }
    const reg = swReg || await registerSw();
    if (!reg) { toast(t('pushFailed'), true); return; }
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(state.pushPublicKey),
    });
    send({ type: 'push_subscribe', subscription: sub.toJSON() });
    $('pushStatus').textContent = t('pushSaving');
  } catch (err) {
    toast(t('pushFailed') + ': ' + (err && err.message ? err.message : err), true);
    refreshPushUi();
  }
});

// ---------------- Qo'ng'iroq signali (faqat ilova ochiq bo'lganda) ----------------
// iOS veb-push ovozini o'zgartirib bo'lmaydi, shuning uchun signal ilova ichida
// Web Audio bilan hosil qilinadi. iOS ovozni faqat foydalanuvchi bir marta
// ekranga tekkandan keyin ruxsat beradi - birinchi tegishda "ochib" qo'yamiz.
const RING_MAX_MS = 60000;
let audioCtx = null;
let ringTimer = null;
let ringStopTimer = null;

function unlockAudio() {
  try {
    // Safari 17+: ovozsiz (silent) rejimda ham chalishi uchun.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    // iOS uchun: gesture ichida qisqa jim tovush chalib kontekstni faollashtiramiz.
    const b = audioCtx.createBuffer(1, 1, 22050);
    const s = audioCtx.createBufferSource();
    s.buffer = b; s.connect(audioCtx.destination); s.start(0);
  } catch { /* ovoz yo'q - faqat oyna ko'rsatiladi */ }
}
['pointerdown', 'touchend', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));

// Bitta "jiring": 440+480 Hz (klassik telefon qo'ng'irog'i), 0.4s ovoz, 0.2s pauza, 0.4s ovoz.
function ringBurst() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + 0.02;
  const gain = audioCtx.createGain();
  gain.gain.value = 0;
  gain.connect(audioCtx.destination);
  for (const f of [440, 480]) {
    const o = audioCtx.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    o.connect(gain);
    o.start(t0);
    o.stop(t0 + 1.05);
  }
  for (const [on, off] of [[0, 0.4], [0.6, 1.0]]) {
    gain.gain.setValueAtTime(0, t0 + on);
    gain.gain.linearRampToValueAtTime(0.35, t0 + on + 0.01);
    gain.gain.setValueAtTime(0.35, t0 + off - 0.01);
    gain.gain.linearRampToValueAtTime(0, t0 + off);
  }
}

function startRing(reason) {
  $('ringText').textContent = reason;
  $('ringBox').hidden = false;
  if (ringTimer) return;  // allaqachon chalmoqda - faqat matn yangilanadi
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  ringBurst();
  if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
  ringTimer = setInterval(() => {
    ringBurst();
    if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
  }, 2500);
  ringStopTimer = setTimeout(() => stopRing(false), RING_MAX_MS);
}

function stopRing(hideBox = true) {
  clearInterval(ringTimer);
  clearTimeout(ringStopTimer);
  ringTimer = null;
  if (hideBox) $('ringBox').hidden = true;
}
$('ringStop').addEventListener('click', () => {
  stopRing();
  // Dvigatel qizib ketdi - blok ogohlantirishni 10 daqiqa (yoki harorat tushib qayta ko'tarilguncha) takrorlamaydi.
  if (state.ringOverheat) { send({ type: 'cmd', cmd: 'OverheatMute' }); state.overheatMutedAt = Date.now(); }
  state.ringOverheat = false;
});
$('ringTest').addEventListener('click', () => startRing(t('ringTestText')));

// iOS fonda WebSocket'ni uzadi - ilovaga qaytganda darhol qayta ulanamiz.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { stopRing(false); state.hiddenAt = Date.now(); }
  if (document.visibilityState === 'visible' && state.creds) {
    state.reconnectDelay = 0;
    const longHidden = state.hiddenAt && Date.now() - state.hiddenAt > 3000;
    const alive = state.ws && state.ws.readyState === WebSocket.OPEN && state.authed;
    if (state.ws && (!alive || longHidden)) {
      const old = state.ws;
      state.ws = null;
      state.authed = false;
      try { old.close(); } catch { /* e'tiborsiz */ }
    }
    if (!state.ws) connect();
    else send({ type: 'cmd', cmd: 'RequestStatus' });
  }
});
window.addEventListener('online', () => { if (state.creds && !state.ws) connect(); });
// iOS bosh ekranni barmoq bilan tortganda "rezinadek" surib yubormasin (Android
// ilovadagidek qotib tursin). Surilishi kerak bo'lgan joylar: AUX qatori (yonga),
// ichki sahifalar va oynalar.
document.addEventListener('touchmove', (e) => {
  if (!document.documentElement.classList.contains('app-locked')) return;
  if (e.target.closest('.page, .modal, .ring, .aux-row')) return;
  e.preventDefault();
}, { passive: false });

// Tugmani bosib turganda kontekst menyusi chiqmasin (yozish maydonlaridan tashqari).
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input, textarea')) e.preventDefault();
});

// ---------------- Boshlash ----------------
// Tik holat: telefon yonga burilganda ilova teskari buriladi (styles.css html[data-rot]).
// Faqat telefonda (kichik ekran) - planshet va kompyuterda burilmaydi.
function applyRotationLock() {
  const a = typeof window.orientation === 'number' ? window.orientation
    : (screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : 0);
  const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
  const landscape = window.innerWidth > window.innerHeight;
  const rot = phone && landscape ? ((a === -90 || a === 270) ? '-90' : '90') : '';
  if (rot) document.documentElement.dataset.rot = rot;
  else delete document.documentElement.dataset.rot;
}
window.addEventListener('resize', applyRotationLock);
window.addEventListener('orientationchange', () => setTimeout(applyRotationLock, 60));
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', applyRotationLock);
applyRotationLock();

state.creds = loadCreds();
if (state.creds) {
  enterMain();
  connect();
} else {
  showView('login');
}


// ---------------- WATCHMAN bo'limi: avtomobil, CH1-CH17 (chiqish), K1-K8 (kirish) ----------------
// Faqat yangi bloklarda ishlaydi (eski blok "noboard" javobini beradi).
// Kod shu yerda saqlanmaydi va tekshirilmaydi: har buyruq bilan ESP32 ga boradi. Sahifa yopilsa unutiladi.
// Ro'yxatlar (avtomobil, funksiyalar) ESP32 dan keladi - yangi firmware bilan o'zi to'ladi.
const WM_TIMEOUT_MS = 8000;
const wm = { code: '', data: null, tab: null, rid: null, timer: null, busy: false };

function wmOpen() {
  wmClose();
  setTimeout(() => $('wmCode').focus(), 50);
}
function wmClose() {
  clearTimeout(wm.timer);
  Object.assign(wm, { code: '', data: null, tab: null, rid: null, busy: false });
  $('wmCode').value = '';
  $('wmCodeBtn').disabled = false;
  $('wmCodeError').hidden = true;
  $('wmCodeForm').hidden = false;
  $('wmBody').hidden = true;
  $('wmPicker').hidden = true;
}
function wmError(text) {
  if ($('wmBody').hidden) {
    $('wmCodeError').textContent = text;
    $('wmCodeError').hidden = false;
  } else toast(text, true);
}
function wmSend(obj) {
  if (wm.busy) return false;
  const rid = Math.random().toString(36).slice(2, 10);
  if (!state.deviceOnline || !send({ type: 'cmd', code: wm.code, rid, ...obj })) {
    wmError(state.authed ? t('wmOffline') : t('noServer'));
    return false;
  }
  wm.rid = rid;
  wm.busy = true;
  $('wmCodeBtn').disabled = true;
  wm.timer = setTimeout(() => {
    wm.busy = false;
    wm.rid = null;
    $('wmCodeBtn').disabled = false;
    renderWm();
    wmError(t('wmTimeout'));
  }, WM_TIMEOUT_MS);
  renderWm();
  return true;
}
function wmErrText(msg) {
  if (msg.err === 'noboard') return t('wmErrNoBoard');
  if (msg.err === 'code') return t('wmErrCode', msg.left);
  if (msg.err === 'locked') return t('wmErrLocked', Math.max(1, Math.ceil((msg.waitSec || 0) / 60)));
  if (msg.err === 'dup') return t('wmErrDupAt', msg.detail || '?');
  if (msg.err === 'save') return t('wmErrSave') + ': ' + (msg.detail || '');
  const key = { armed: 'wmErrArmed', mblock: 'wmErrMblock', engine: 'wmErrEngine', busy: 'wmErrBusy', adc: 'wmErrAdc' }[msg.err];
  return key ? t(key) : t('wmErrSave');
}
function onWmReply(msg) {
  if (!wm.rid || msg.rid !== wm.rid) return;  // boshqa telefonning so'rovi
  clearTimeout(wm.timer);
  wm.busy = false;
  wm.rid = null;
  $('wmCodeBtn').disabled = false;
  if (msg.err === 'code' || msg.err === 'locked' || msg.err === 'noboard') {
    $('wmBody').hidden = true;
    $('wmCodeForm').hidden = false;
    wm.code = '';
    wm.data = null;
    $('wmCode').value = '';
    wmError(wmErrText(msg));
    return;
  }
  const first = !wm.data;
  wm.data = msg;
  $('wmCodeForm').hidden = true;
  $('wmBody').hidden = false;
  renderWm();
  if (!msg.ok) wmError(wmErrText(msg));
  else if (!first) toast(t('saved'));
}
// Tanlangan avtomobilda ishlamaydigan chiqishlar (tugmali / kalitli / bitta simli qulf).
function wmUnused(fn) {
  const d = wm.data;
  if (d.ss && (fn === 'ACC1' || fn === 'STARTER')) return true;
  if (!d.ss && (fn === 'KNOPKA' || fn === 'TORMOZ')) return true;
  return d.wire1 && fn === 'UNLOCK';
}
function renderWm() {
  const d = wm.data;
  if (!d) return;
  const car = d.cars.find((x) => x[0] === d.car);
  $('wmCarNow').textContent = car ? car[1] : '—';
  $('wmCarBtn').disabled = wm.busy;
  $('wmMcp').hidden = d.mcp;
  $('wmInTab').setAttribute('aria-pressed', String(wm.tab === 'in'));
  $('wmOutTab').setAttribute('aria-pressed', String(wm.tab === 'out'));
  const box = $('wmRows');
  box.textContent = '';
  if (!wm.tab) return;
  const out = wm.tab === 'out';
  (out ? d.out : d.in).forEach((fn, i) => {
    if (fn === null) return;  // platada yo'q (-1)
    const name = (out ? 'CH' : 'K') + (i + 1);
    const row = document.createElement('div');
    row.className = 'wm-row';
    const label = document.createElement('b');
    label.textContent = name;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = fn || '-1';
    btn.classList.toggle('set', !!fn);
    btn.disabled = wm.busy;
    btn.setAttribute('aria-label', name + ': ' + (fn || '-1'));
    btn.addEventListener('click', () => wmPickFn(out, i));
    row.append(label, btn);
    if (out && fn && wmUnused(fn)) {
      const note = document.createElement('small');
      note.textContent = t('wmUnused');
      row.append(note);
    }
    box.append(row);
  });
}
function wmPick(title, items, current, onPick) {
  $('wmPickerTitle').textContent = title;
  const list = $('wmPickerList');
  list.textContent = '';
  items.forEach(({ value, label, note }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.classList.toggle('set', value === current);
    if (note) {
      const s = document.createElement('small');
      s.textContent = note;
      b.append(s);
    }
    b.addEventListener('click', () => {
      $('wmPicker').hidden = true;
      if (value !== current) onPick(value);
    });
    list.append(b);
  });
  $('wmPicker').hidden = false;
}
function wmPickFn(out, i) {
  const d = wm.data;
  const name = (out ? 'CH' : 'K') + (i + 1);
  const used = out ? d.out : d.in;
  const fns = (out ? d.outFns : d.inFns).filter((f) => out || f !== 'BENZIN' || d.adc[i]);
  const items = [{ value: '', label: '-1' }].concat(fns.map((f) => {
    const at = used.map((x, k) => (x === f && k !== i ? (out ? 'CH' : 'K') + (k + 1) : '')).filter(Boolean);
    return { value: f, label: f, note: at.join(', ') };
  }));
  wmPick(name, items, used[i], (fn) => {
    // Chiqish: bitta funksiya bir nechta CH da ishlaydi. Kirish: faqat bitta K da.
    const at = fn && !out ? used.indexOf(fn) : -1;
    if (at >= 0) { wmError(t('wmErrDup', fn, 'K' + (at + 1))); return; }
    wmSend({ cmd: 'WmSet', kind: out ? 'out' : 'in', ch: i + 1, fn });
  });
}
$('wmCodeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('wmCode').value.trim();
  if (!code) return;
  $('wmCodeError').hidden = true;
  wm.code = code;
  wmSend({ cmd: 'WmGet' });
});
$('wmInTab').addEventListener('click', () => { wm.tab = 'in'; renderWm(); });
$('wmOutTab').addEventListener('click', () => { wm.tab = 'out'; renderWm(); });
$('wmPickerClose').addEventListener('click', () => { $('wmPicker').hidden = true; });
$('wmCarBtn').addEventListener('click', () => {
  const cars = wm.data.cars.slice().sort((x, y) => x[1].localeCompare(y[1], 'en'));
  wmPick(t('wmCar'), cars.map(([value, label]) => ({ value, label })), wm.data.car, async (car) => {
    const label = cars.find((x) => x[0] === car)[1];
    if (await askConfirm(t('wmCarAsk', label))) wmSend({ cmd: 'WmCar', car });
  });
});

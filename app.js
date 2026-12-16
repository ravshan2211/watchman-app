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

// iOS ilova (App Store, Capacitor): xuddi shu kod ilova ichida ishlaydi. Push - veb-push emas,
// Apple push (APNs): token serverga {type:'apns_subscribe'} bilan yuboriladi.
const NATIVE = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
const NPush = NATIVE && window.Capacitor.Plugins ? window.Capacitor.Plugins.PushNotifications : null;
const APNS_TOKEN_KEY = 'watchman.apnsToken';
let apnsToken = null;
try { apnsToken = localStorage.getItem(APNS_TOKEN_KEY); } catch { apnsToken = null; }

const $ = (id) => document.getElementById(id);
// Bitta telefonda bir nechta mashina (2026-12-06): har mashinaning o'z ulanishi bor (cars[]),
// ekrandagisi - state.car. status/alerts/location - state.car dagi obyektlarning o'zi
// (switchCar almashtiradi), shuning uchun eski kod state.status bilan ishlayveradi.
const state = {
  car: null,
  hiddenAt: 0,
  pushPublicKey: null,
  apns: false,       // server Apple push yubora oladi (push_config.apns)
  status: {},
  statusAt: 0,
  alerts: [],
  location: null,
  locPendingTimer: null,
};
const CARS_KEY = 'watchman.cars';          // [{login, password, id, name}]
const ACTIVE_KEY = 'watchman.activeCar';   // ekrandagi mashina logini
const MAX_CARS = 6;
const cars = [];

// ---------------- Saqlash ----------------
function loadCreds() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}
function newCar(r) {
  return {
    login: r.login, password: r.password, id: r.id, name: r.name || '',
    ws: null, authed: false, deviceOnline: false, reconnectDelay: 0, reconnectTimer: null, manualClose: false,
    multi: false, error: '', status: {}, statusAt: 0, alerts: [], location: null, unseen: 0,
  };
}
function carName(c) { return (c && (c.name || c.login)) || ''; }
function saveCars() {
  try {
    localStorage.setItem(CARS_KEY, JSON.stringify(cars.map((c) => ({ login: c.login, password: c.password, id: c.id, name: c.name }))));
    const a = state.car;
    if (a) localStorage.setItem(ACTIVE_KEY, a.login); else localStorage.removeItem(ACTIVE_KEY);
    // Keshdagi eski versiya (v44) ochilib qolsa ham ekrandagi mashina bilan kira olsin.
    if (a) localStorage.setItem(STORE_KEY, JSON.stringify({ login: a.login, password: a.password, id: a.id }));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* xotira yopiq - sessiya davomida ishlaydi */ }
  shareCarsWithSw();
}
// Birinchi ochilishda eski (bitta mashinali) saqlangan kirish ro'yxatga o'tadi.
function loadCars() {
  let list = null;
  try { list = JSON.parse(localStorage.getItem(CARS_KEY) || 'null'); } catch { list = null; }
  if (!Array.isArray(list)) {
    const old = loadCreds();
    list = old && old.login ? [old] : [];
  }
  cars.length = 0;
  for (const r of list) {
    if (r && r.login && r.password && r.id && !cars.some((c) => c.login === r.login)) cars.push(newCar(r));
  }
  let act = null;
  try { act = localStorage.getItem(ACTIVE_KEY); } catch { act = null; }
  return cars.find((c) => c.login === act) || cars[0] || null;
}
// Push bildirishnomasiga mashina nomini service worker qo'shadi (u localStorage'ni o'qiy olmaydi).
function shareCarsWithSw() {
  const names = {};
  cars.forEach((c) => { names[c.login] = carName(c); });
  try {
    caches.open(PREFS_CACHE).then((cache) => cache.put('./cars', new Response(JSON.stringify({ count: cars.length, names })))).catch(() => {});
  } catch { /* e'tiborsiz */ }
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
  return NATIVE ? kind + ' (ilova)' : kind + ' (veb-ilova)';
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
  const live = carLive(state.car);
  // Bluetooth kaliti bor (iPhone ilovasi) - internet yo'q bo'lsa ham tugmalar ishlaydi (mashina yonida).
  const ble = !live && WMBle.offlineOk();
  document.querySelectorAll('[data-cmd]').forEach((b) => { b.disabled = !live && !ble; });
  $('locRefresh').disabled = !live || !!state.locPendingTimer;
}
function carLive(c) { return !!(c && c.authed && c.deviceOnline); }

function updateConnPill() {
  const c = state.car;
  if (c && c.error) setConn('bad', c.error);
  else if (c && !carLive(c) && WMBle.linked()) setConn('ok', 'Bluetooth');
  else if (!c || !c.authed) setConn('wait', 'Ulanmoqda…');
  else if (!c.deviceOnline) setConn('bad', 'Mashina oflayn');
  else setConn('ok', 'Mashina onlayn');
  renderCarsList();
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

  // Avarenka yonib turibdimi (firmware GMLAN'dan biladi) - avtomobil rasmi + tugma chaqnaydi.
  const avarOn = s.avarOn === true;
  $('carImg').classList.toggle('avar-blink', avarOn);
  const avarBtn = document.querySelector('[data-cmd="Avarenka"]');
  if (avarBtn) avarBtn.classList.toggle('active', avarOn);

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
function carSend(c, obj) {
  if (c && c.authed && c.ws && c.ws.readyState === WebSocket.OPEN) {
    // at - telefon vaqti: server telefon tomonda ushlanib qolib, kechikib yetgan buyruqni tashlab yuboradi.
    c.ws.send(JSON.stringify({ ...obj, at: Date.now() }));
    return true;
  }
  return false;
}
// Ekrandagi mashinaga.
function send(obj) { return carSend(state.car, obj); }

// Ro'yxatdagi (yoki hozir qo'shilayotgan) mashina - o'chirilgani qayta ulanmaydi.
function carKnown(c) { return cars.includes(c) || (!!addFlow && addFlow.car === c); }

function connectCar(c) {
  clearTimeout(c.reconnectTimer);
  if (!carKnown(c) || c.error) return;
  if (c.ws && (c.ws.readyState === WebSocket.OPEN || c.ws.readyState === WebSocket.CONNECTING)) return;
  c.manualClose = false;
  c.authed = false;
  if (c === state.car) updateConnPill();

  let ws;
  try { ws = new WebSocket(SERVERS[serverIdx]); } catch { onConnectFailed(); scheduleReconnect(c); return; }
  c.ws = ws;
  // Ulanish osilib qolsa (DNS/tarmoq) - kutib o'tirmasdan yopamiz, keyingi urinish boshqa manzilga bo'lishi mumkin.
  const connectTimer = setTimeout(() => {
    if (c.ws === ws && !c.authed) { try { ws.close(); } catch {} }
  }, CONNECT_TIMEOUT_MS);

  ws.onopen = () => {
    ws.send(JSON.stringify({
      type: 'auth',
      role: 'app',
      login: c.login,
      password: c.password,
      masterPassword: c.id,
      deviceId: deviceId(),
      deviceName: deviceName(),
      quiet: c !== state.car,  // ekranda bo'lmagan mashina holatini server yubormaydi
    }));
  };

  ws.onmessage = (e) => {
    if (c.ws !== ws) return;
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    onCarMessage(c, msg);
  };

  ws.onclose = () => {
    clearTimeout(connectTimer);
    if (c.ws !== ws) return;  // eski ulanishning kech kelgan hodisasi
    if (!c.authed && !c.manualClose) onConnectFailed();
    c.ws = null;
    c.authed = false;
    if (c === state.car) updateConnPill(); else renderCarsList();
    if (addFlow && addFlow.car === c && !c.manualClose) { addFlowFail(t('noServer')); return; }
    if (!c.manualClose) scheduleReconnect(c);
  };
  ws.onerror = () => { /* onclose keyin keladi */ };
}

function disconnectCar(c) {
  clearTimeout(c.reconnectTimer);
  c.manualClose = true;
  const ws = c.ws;
  c.ws = null;
  c.authed = false;
  if (ws) { try { ws.close(); } catch { /* e'tiborsiz */ } }
}

// Kirish tasdiqlanmay ulanish yopildi: ikki marta ketma-ket bo'lsa - boshqa server manzili.
function onConnectFailed() {
  serverFails++;
  if (serverFails >= 2 && SERVERS.length > 1) {
    serverIdx = (serverIdx + 1) % SERVERS.length;
    serverFails = 0;
  }
}

function scheduleReconnect(c) {
  clearTimeout(c.reconnectTimer);
  if (!cars.includes(c) || c.error) return;
  c.reconnectTimer = setTimeout(() => connectCar(c), c.reconnectDelay);
  c.reconnectDelay = Math.min(Math.max(c.reconnectDelay * 2, 1000), 30000);
}

// Hamma mashinalar ulanishi (ilova ochilganda, internet qaytganda).
function connectAll() {
  cars.forEach((c) => { if (!c.ws) connectCar(c); });
}

// Har bir ulanishdan kelgan xabar: kirish natijasi umumiy, qolgani - ekrandagi mashina
// uchun handleMessage, boshqalari uchun handleBackgroundMessage.
function onCarMessage(c, msg) {
  if (msg.type === 'auth_ok') {
    c.authed = true;
    c.error = '';
    c.reconnectDelay = 0;
    c.multi = msg.multi === 1;
    serverFails = 0;
    if (addFlow && addFlow.car === c) { addFlowDone(c); return; }
  } else if (msg.type === 'auth_error') {
    onCarAuthError(c, msg.reason);
    return;
  }
  if (c === state.car) handleMessage(msg);
  else handleBackgroundMessage(c, msg);
}

function onCarAuthError(c, reason) {
  const fatal = FATAL_AUTH[reason];
  if (!fatal) return;
  if (addFlow && addFlow.car === c) { addFlowFail(fatal); return; }
  // Qayta urinish foydasiz: telefon bu mashinadan chiqariladi (ID boshqa telefondan
  // o'zgartirilgan va h.k.). Yagona mashina bo'lsa - avvalgidek kirish oynasiga.
  if (cars.length === 1 && c === state.car) {
    disconnectCar(c);
    removeCarLocal(c);
    logoutLocal(fatal);
    return;
  }
  // Bir necha mashina: ma'lumoti o'chirilmaydi - ro'yxatda xato ko'rsatiladi, qayta qo'shib tuzatiladi.
  if (reason === 'too_many_attempts') { scheduleReconnect(c); return; }
  disconnectCar(c);
  c.error = fatal;
  if (c === state.car) { updateConnPill(); toast(carName(c) + ': ' + fatal, true); }
  renderCarsList();
}

// Ekranda bo'lmagan mashina: faqat ogohlantirish/xabar, onlayn holati, joylashuv.
function handleBackgroundMessage(c, msg) {
  switch (msg.type) {
    case 'auth_ok':
    case 'device_status':
      if (msg.type === 'device_status') c.deviceOnline = !!msg.online;
      renderCarsList();
      break;
    case 'push_config':
      state.pushPublicKey = state.pushPublicKey || msg.publicKey;
      state.apns = state.apns || !!msg.apns;
      pushResend(c);
      break;
    case 'status':
      // Kirish paytida server oxirgi holatni bir marta yuboradi (keyin "jim").
      c.deviceOnline = true;
      mergeStatus(c, msg);
      saveLastStatus(c);
      break;
    case 'alert':
    case 'notice':
      if (!msg.reason) break;
      addAlert(c, msg);
      c.unseen++;
      renderCarsList();
      if (msg.type === 'alert' && document.visibilityState === 'visible') {
        ringFor(c, msg.reason);
        carSend(c, { type: 'alert_seen' });
      } else {
        toast(carName(c) + ': ' + trEvent(msg.reason), msg.type === 'alert');
      }
      break;
    case 'location':
      if (Number.isFinite(msg.lat) && Number.isFinite(msg.lon)) {
        c.location = { lat: msg.lat, lon: msg.lon, accuracy: msg.accuracy, ts: msg.ts || Date.now() };
      }
      break;
    default:
      break;
  }
}

function mergeStatus(c, msg) {
  Object.assign(c.status, msg);
  // Mashina gazni yubormay qo'ysa (gaz yo'q) - eski ko'rsatkich qolib ketmasin.
  if (!('metanPct' in msg)) { delete c.status.metanPct; delete c.status.metanV; }
  // Taymer faqat telefondan qilingan zavodda keladi - qo'lda zavodda eskisi qolib ketmasin.
  if (!('autoStartRemainingSec' in msg)) delete c.status.autoStartRemainingSec;
  if (!('autoStartTempTarget' in msg)) delete c.status.autoStartTempTarget;
  c.statusAt = Date.now();
  if (c === state.car) state.statusAt = c.statusAt;
}

function addAlert(c, msg) {
  c.alerts.unshift({ type: msg.type, reason: msg.reason, ts: Date.now() });
  c.alerts.length = Math.min(c.alerts.length, 20);
}

// Ogohlantirish signali: boshqa mashinaniki bo'lsa - nomi bilan; "To'xtatish" bosilgach o'sha mashina ochiladi.
let ringCar = null;
function ringFor(c, reason) {
  if (/^Dvigatel qizib ketdi/.test(reason)) {
    // "To'xtatish" bosilgach blokka buyruq yetguncha kelgan takror qayta jiringlatmasin.
    if (Date.now() - (c.overheatMutedAt || 0) < 8000) return;
    state.ringOverheat = true;
  }
  ringCar = c;
  startRing((cars.length > 1 ? carName(c) + ': ' : '') + trEvent(reason));
}

function handleMessage(msg) {
  const c = state.car;
  switch (msg.type) {
    case 'auth_ok':
      // ID ni server kirishda tekshiradi - qurilmaga alohida tasdiq kerak emas.
      send({ type: 'cmd', cmd: 'RequestStatus' });
      // Ilova ochiq - qo'riqlash ogohlantirishining takroriy push'lari to'xtasin.
      if (document.visibilityState === 'visible') send({ type: 'alert_seen' });
      updateConnPill();
      break;
    case 'device_status':
      c.deviceOnline = !!msg.online;
      updateConnPill();
      if (msg.online) {
        send({ type: 'cmd', cmd: 'RequestStatus' });
      }
      WMBle.onCarState();
      break;
    case 'push_config':
      state.pushPublicKey = msg.publicKey;
      state.apns = !!msg.apns;
      refreshPushUi(undefined, true);  // mavjud obunani serverga bir marta eslatamiz
      break;
    case 'status':
      c.deviceOnline = true;
      mergeStatus(c, msg);
      saveLastStatus(c);
      updateConnPill();
      renderStatus();
      if (!$('page-general').hidden) renderWifiNow();
      WMBle.onCarState();
      break;
    case 'ble_bind':
    case 'btn_list':
      WMBle.onMessage(msg);
      break;
    case 'alert':
    case 'notice':
      if (msg.reason) {
        addAlert(c, msg);
        renderAlerts();
        if (msg.type === 'alert' && document.visibilityState === 'visible') {
          ringFor(c, msg.reason);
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
    case 'track':
    case 'zones':
    case 'drive':
      WMGeo.onMessage(msg);
      break;
    case 'location':
      if (Number.isFinite(msg.lat) && Number.isFinite(msg.lon)) {
        state.location = c.location = { lat: msg.lat, lon: msg.lon, accuracy: msg.accuracy, ts: msg.ts || Date.now() };
        if (state.locPendingTimer) setLocPending(false);
        $('locError').hidden = true;
        renderLocation();
        WMGeo.onMessage(msg);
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
// Har mashinaniki alohida kalitda (v44 gacha bitta kalitda {login, status} edi).
const LAST_STATUS_KEY = 'watchman.lastStatus';
function saveLastStatus(c) {
  try { localStorage.setItem(LAST_STATUS_KEY + '.' + c.login, JSON.stringify(c.status)); } catch { /* e'tiborsiz */ }
}
function loadLastStatus(c) {
  try {
    let v = JSON.parse(localStorage.getItem(LAST_STATUS_KEY + '.' + c.login) || 'null');
    if (!v) {
      const old = JSON.parse(localStorage.getItem(LAST_STATUS_KEY) || 'null');
      if (old && old.login === c.login) v = old.status;
    }
    if (v && typeof v === 'object') Object.assign(c.status, v);
  } catch { /* e'tiborsiz */ }
}

// Ekrandagi mashinani bog'laydi (status/alerts/location - o'sha mashinaning obyektlari).
function bindCar(c) {
  state.car = c;
  state.status = c.status;
  state.statusAt = c.statusAt;
  state.alerts = c.alerts;
  state.location = c.location;
  c.unseen = 0;
  if (!Object.keys(c.status).length) loadLastStatus(c);
  WMBle.carChanged();  // eski mashina bilan Bluetooth aloqa uziladi, yangisiga avto-ulanish
}

function enterMain() {
  showView('main');
  $('loginShown').textContent = state.car.login;
  updateConnPill();
  renderStatus();
  renderAlerts();
  renderLocation();
  renderCarsList();
  showInstallHint();
  registerSw();
}

// Boshqa mashinaga o'tish - ulanish ochiq qoladi, faqat "jim"lik almashadi (darhol).
function switchCar(c) {
  closeAllPages();
  if (!c || c === state.car) return;
  const old = state.car;
  if (old && old.multi) carSend(old, { type: 'quiet', on: true });
  if (old && ringCar === old) ringCar = null;
  pendingNewId = null;
  setLocPending(false);
  $('locError').hidden = true;
  state.lastHistory = null;
  state.engineStartPendingUntil = 0;
  bindCar(c);
  saveCars();
  applyAuxIcons();
  enterMain();
  if (c.authed) {
    if (c.multi) carSend(c, { type: 'quiet', on: false });
    send({ type: 'cmd', cmd: 'RequestStatus' });
  } else if (!c.error) {
    c.reconnectDelay = 0;
    connectCar(c);
  }
}

// Ro'yxatdan olib tashlash (ulanishni yopish va saqlanganlarni o'chirish).
function removeCarLocal(c) {
  disconnectCar(c);
  WMBle.forget(c.login);
  const i = cars.indexOf(c);
  if (i >= 0) cars.splice(i, 1);
  try {
    localStorage.removeItem(LAST_STATUS_KEY + '.' + c.login);
    localStorage.removeItem(AUX_KEY + '.' + c.login);
  } catch { /* e'tiborsiz */ }
  if (state.car === c) state.car = null;
  saveCars();
}

async function pushSubscription() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    return (await reg?.pushManager?.getSubscription()) || null;
  } catch { return null; }
}

// Mashinadan chiqish: shu mashina ogohlantirishlari bu telefonga kelmay qoladi.
async function removeCar(c) {
  const sub = NATIVE ? null : await pushSubscription();
  const last = cars.length === 1;
  // Oxirgi mashina - brauzer obunasi ham bekor qilinadi (avvalgi "Chiqish" kabi).
  if (last && sub) { try { await sub.unsubscribe(); } catch { /* e'tiborsiz */ } }
  // iOS ilova: Apple token qoladi (boshqa mashinalar uchun), faqat shu login'dan o'chiriladi.
  carSend(c, { type: 'logout', pushEndpoint: sub ? sub.endpoint : null, apnsToken: NATIVE ? apnsToken : null });
  const wasActive = c === state.car;
  removeCarLocal(c);
  if (!cars.length) { logoutLocal(); return; }
  if (wasActive) switchCar(cars[0]);
  renderCarsList();
}

function logoutLocal(errorText) {
  [...cars].forEach(removeCarLocal);
  state.car = null;
  state.status = {};
  state.alerts = [];
  state.location = null;
  setLocPending(false);
  $('locError').hidden = true;
  renderLocation();
  try { localStorage.removeItem(LAST_STATUS_KEY); localStorage.removeItem(STORE_KEY); } catch { /* e'tiborsiz */ }
  closeAllPages();
  stopRing();
  showView('login');
  const err = $('loginError');
  err.textContent = errorText || '';
  err.hidden = !errorText;
  $('loginBtn').disabled = false;
}

// Birinchi mashina (kirish oynasi) - avvalgidek: darhol bosh ekran, xato bo'lsa qaytadi.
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
  [...cars].forEach(removeCarLocal);
  const c = newCar({ login, password, id });
  cars.push(c);
  bindCar(c);
  saveCars();
  applyAuxIcons();
  enterMain();
  connectCar(c);
});

$('logoutBtn').addEventListener('click', async () => {
  const c = state.car;
  if (!c) return;
  const ok = await askConfirm(cars.length > 1 ? t('carRemoveAsk', carName(c)) : t('logoutAsk'));
  if (!ok) return;
  removeCar(c);
});

// ---------------- Mashinalarim (bir telefonda bir nechta mashina) ----------------
// Sarlavha: 2+ mashina bo'lsa - ekrandagi mashina nomi (bosilsa ro'yxat), boshqasida
// ko'rilmagan xabar bo'lsa - nuqta.
function renderCarTitle() {
  const multi = cars.length > 1;
  const btn = $('carTitle');
  btn.classList.toggle('multi', multi);
  btn.disabled = !multi;
  $('carTitleText').textContent = multi && state.car ? carName(state.car) : 'WATCHMAN';
  $('carTitleDot').hidden = !(multi && cars.some((c) => c !== state.car && (c.unseen > 0 || c.error)));
}
$('carTitle').addEventListener('click', () => { if (cars.length > 1) openPage('cars'); });

function carStateText(c) {
  if (c.error) return c.error;
  if (!c.authed) return t('carConnecting');
  return c.deviceOnline ? t('devOnline') : t('carOffline');
}

// Faqat ro'yxatga ta'sir qiladigan narsa o'zgarganda qayta chiziladi (holat har ~3 s keladi -
// tugmalarni har safar qayta yaratsak, bosish paytida tugma almashib, bosish yo'qolishi mumkin).
let carsListSig = '';
function renderCarsList(force) {
  renderCarTitle();
  const ul = $('carsList');
  if (!ul) return;
  const sig = currentLang + '|' + cars.map((c) => [c.login, c.name, c === state.car, c.authed, c.deviceOnline, c.error, c.unseen].join(',')).join(';');
  if (!force && sig === carsListSig) return;
  carsListSig = sig;
  ul.textContent = '';
  for (const c of cars) {
    const li = document.createElement('li');
    li.className = 'car-row' + (c === state.car ? ' current' : '');
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'car-pick';
    const dot = document.createElement('i');
    dot.className = 'car-dot' + (c.error ? ' bad' : carLive(c) ? ' on' : '');
    const info = document.createElement('span');
    const name = document.createElement('b');
    name.textContent = carName(c) + (c === state.car ? t('carCurrent') : '');
    const sub = document.createElement('small');
    sub.textContent = (c.name ? c.login + ' · ' : '') + carStateText(c);
    if (c.error) sub.className = 'bad';
    info.append(name, sub);
    pick.append(dot, info);
    if (c.unseen > 0 && c !== state.car) {
      const n = document.createElement('em');
      n.className = 'car-badge';
      n.textContent = String(Math.min(c.unseen, 99));
      pick.append(n);
    }
    pick.addEventListener('click', () => switchCar(c));
    const ren = document.createElement('button');
    ren.type = 'button';
    ren.className = 'car-act';
    ren.textContent = '✎';
    ren.setAttribute('aria-label', t('carRename'));
    ren.addEventListener('click', () => openCarRename(c));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'car-act danger';
    del.textContent = '×';
    del.setAttribute('aria-label', t('carRemove'));
    del.addEventListener('click', async () => {
      if (await askConfirm(t('carRemoveAsk', carName(c)))) removeCar(c);
    });
    li.append(pick, ren, del);
    ul.appendChild(li);
  }
  $('carAddForm').hidden = cars.length >= MAX_CARS && !addFlow;
  $('carsFull').hidden = cars.length < MAX_CARS;
  $('carsFull').textContent = t('carsFull', MAX_CARS);
}

// Nomini o'zgartirish (faqat shu telefonda).
let renameCar = null;
function openCarRename(c) {
  renameCar = c;
  $('carRenameInput').value = c.name || '';
  $('carRenameInput').placeholder = c.login;
  $('carRenameBox').hidden = false;
  setTimeout(() => $('carRenameInput').focus(), 50);
}
$('carRenameCancel').addEventListener('click', () => { $('carRenameBox').hidden = true; renameCar = null; });
$('carRenameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (renameCar && cars.includes(renameCar)) {
    renameCar.name = $('carRenameInput').value.trim().slice(0, 24);
    saveCars();
    renderCarsList();
  }
  $('carRenameBox').hidden = true;
  renameCar = null;
});

// Mashina qo'shish: avval serverda tekshiriladi (login/parol/ID), o'tsa ro'yxatga qo'shilib ochiladi.
// Ro'yxatda bor login qayta kiritilsa - uning paroli/ID si yangilanadi (masalan ID o'zgargach).
let addFlow = null;  // { car, timer }
const ADD_TIMEOUT_MS = 20000;
$('carAddForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (addFlow) return;
  const login = $('carAddLogin').value.trim();
  const password = $('carAddPass').value;
  const id = $('carAddId').value;
  const name = $('carAddName').value.trim().slice(0, 24);
  const err = (m) => { $('carAddError').textContent = m; $('carAddError').hidden = false; };
  if (!login || !password || !id) { err(t('carAddEmpty')); return; }
  const existing = cars.find((x) => x.login === login);
  if (!existing && cars.length >= MAX_CARS) { err(t('carsFull', MAX_CARS)); return; }
  $('carAddError').hidden = true;
  $('carAddBtn').disabled = true;
  $('carAddBtn').textContent = t('carChecking');
  const c = newCar({ login, password, id, name: name || (existing ? existing.name : '') });
  addFlow = { car: c, timer: setTimeout(() => addFlowFail(t('noServer')), ADD_TIMEOUT_MS) };
  connectCar(c);
});

function addFlowEnd() {
  clearTimeout(addFlow.timer);
  addFlow = null;
  $('carAddBtn').disabled = false;
  $('carAddBtn').textContent = t('carAdd');
}
function addFlowFail(text) {
  if (!addFlow) return;
  const c = addFlow.car;
  addFlowEnd();
  disconnectCar(c);
  $('carAddError').textContent = text;
  $('carAddError').hidden = false;
}
function addFlowDone(c) {
  addFlowEnd();
  const existing = cars.find((x) => x.login === c.login);
  if (existing) {
    // Yangilash: eski ulanish yopiladi, holat va xabarlar saqlanadi.
    c.status = existing.status;
    c.statusAt = existing.statusAt;
    c.alerts = existing.alerts;
    c.location = existing.location;
    const wasActive = existing === state.car;
    disconnectCar(existing);
    cars[cars.indexOf(existing)] = c;
    if (wasActive) state.car = null;
  } else {
    cars.push(c);
  }
  ['carAddLogin', 'carAddPass', 'carAddId', 'carAddName'].forEach((id) => { $(id).value = ''; });
  saveCars();
  toast(t(existing ? 'carUpdated' : 'carAdded', carName(c)));
  switchCar(c);
}

// ---------------- Buyruqlar ----------------
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-cmd]');
  if (!btn || btn.disabled) return;
  const cmd = btn.dataset.cmd;
  if (btn.dataset.confirm && !(await askConfirm(btn.dataset.confirm))) return;
  // Mashina yonida (Bluetooth ulangan) yoki internet yo'q - Bluetooth orqali (xabarni WMBle o'zi ko'rsatadi).
  if (WMBle.trySend(cmd)) {
    if (cmd === 'EngineStart') onEngineButtonSent();
    if (navigator.vibrate) navigator.vibrate(30);
    return;
  }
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

// Yo'l tarixi va geozonalar (wmgeo.js) - ekrandagi mashina uchun.
WMGeo.init({
  send: (obj) => send(obj),
  lang: () => currentLang,
  carLoc: () => (state.location ? { lat: state.location.lat, lon: state.location.lon } : null),
  toast: (text, isErr) => toast(text, isErr),
  confirm: (text) => askConfirm(text),
});

// Bluetooth (yaqinda) va tugmalar (wmble.js) - ekrandagi mashina uchun.
WMBle.init({
  send: (obj) => send(obj),
  lang: () => currentLang,
  toast: (text, isErr) => toast(text, isErr),
  confirm: (text) => askConfirm(text),
  login: () => (state.car ? state.car.login : null),
  live: () => carLive(state.car),
  onStatus: (st) => {
    // Bluetooth javobidagi qisqa holat (blokning asosiy ko'rsatkichlari) - ustiga qo'shiladi.
    const c = state.car;
    if (!c) return;
    Object.assign(c.status, st);
    c.statusAt = state.statusAt = Date.now();
    saveLastStatus(c);
    renderStatus();
  },
  onLink: () => updateConnPill(),
});

// ---------------- Joylashuv ID bilan (2026-12-15) ----------------
// Joylashuv sahifasi (va undagi yo'l tarixi / geozonalar / probeg) shu mashinaning ID si bilan ochiladi:
// telefondagi ID bilan solishtiriladi. Sahifadan chiqilganda yoki mashina almashganda yana yopiladi.
// 5 marta xato - 5 daqiqa kutish (telefonda eslab qolinadi).
const LOC_MAX_FAILS = 5;
const LOC_LOCK_MS = 5 * 60 * 1000;
let locOpenFor = null;  // qaysi mashina uchun ochilgan
function locFails() {
  try { const s = JSON.parse(localStorage.getItem('watchman.locLock')); if (s && typeof s === 'object') return s; } catch {}
  return { n: 0, until: 0 };
}
function locLock() {
  locOpenFor = null;
  $('locContent').hidden = true;
  $('locLockForm').hidden = false;
  $('locLockId').value = '';
  $('locLockError').hidden = true;
}
function locError(text) {
  $('locLockError').textContent = text;
  $('locLockError').hidden = false;
}
$('locLockForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const s = locFails();
  const now = Date.now();
  if (s.until > now) { $('locLockId').value = ''; locError(t('locIdLocked', Math.ceil((s.until - now) / 60000))); return; }
  const id = $('locLockId').value;
  if (!id) { locError(t('devEnterId')); return; }
  const car = state.car;
  if (car && car.id && id === car.id) {
    localStorage.removeItem('watchman.locLock');
    locOpenFor = car;
    $('locLockForm').hidden = true;
    $('locContent').hidden = false;
    $('locLockId').value = '';
    return;
  }
  s.n = (s.n || 0) + 1;
  s.until = 0;
  if (s.n >= LOC_MAX_FAILS) { s.n = 0; s.until = now + LOC_LOCK_MS; }
  localStorage.setItem('watchman.locLock', JSON.stringify(s));
  $('locLockId').value = '';
  locError(s.until ? t('locIdLocked', Math.ceil(LOC_LOCK_MS / 60000)) : t('devWrongId'));
});
const LOC_PAGES = ['location', 'track', 'zones', 'drive'];
// Mashina almashgan bo'lsa ochiq joylashuv sahifalari yopiladi.
function locCheckCar() {
  if (!locOpenFor || locOpenFor === state.car) return;
  locOpenFor = null;
  while (pageStack.some((p) => LOC_PAGES.includes(p))) closePage();
  locLock();
}

// ---------------- Sahifalar (Android: ☰ -> Sozlamalar -> ...) ----------------
const pageStack = [];
function openPage(name) {
  const el = $('page-' + name);
  if (!el) return;
  if ((name === 'track' || name === 'zones' || name === 'drive') && (!locOpenFor || locOpenFor !== state.car)) return;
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
  if (name === 'track') WMGeo.openTrack($('trackBody'));
  if (name === 'zones') WMGeo.openZones($('zonesBody'));
  if (name === 'drive') WMGeo.openDrive($('driveBody'));
  if (name === 'ble') WMBle.open($('bleBody'));
  if (name === 'cars') { renderCarsList(true); $('carAddError').hidden = true; }
  if (name === 'location') { locLock(); setTimeout(() => $('locLockId').focus(), 60); }
}
function closePage() {
  const cur = pageStack.pop();
  if (cur) $('page-' + cur).hidden = true;
  if (cur === 'wm') wmClose();
  if (cur === 'track' || cur === 'zones' || cur === 'drive') WMGeo.close();
  if (cur === 'ble') WMBle.close();
  if (cur === 'location') locLock();
  const prev = pageStack[pageStack.length - 1];
  if (prev) $('page-' + prev).hidden = false;
  if (prev && LOC_PAGES.includes(prev)) locCheckCar();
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
// Har mashinaga alohida (watchman.auxIcons.<login>); hali tanlanmagan bo'lsa - umumiy (v44 gacha).
const AUX_KEY = 'watchman.auxIcons';
function auxKey() { return state.car ? AUX_KEY + '.' + state.car.login : AUX_KEY; }
function loadAuxChoice() {
  const def = { 1: 'Aux 1', 2: 'Aux 2', 3: 'Aux 3' };
  try {
    const own = localStorage.getItem(auxKey());
    return Object.assign(def, JSON.parse(own || localStorage.getItem(AUX_KEY) || '{}'));
  } catch { return def; }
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
      try { localStorage.setItem(auxKey(), JSON.stringify(choice)); } catch { /* e'tiborsiz */ }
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
  renderCarsList(true);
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
    state.car.id = pendingNewId;
    saveCars();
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
  $('installHint').hidden = NATIVE || !(isIos() && !isStandalone());
}

let swReg = null;
async function registerSw() {
  if (NATIVE) { nativePushInit(); return null; }  // ilova ichida service worker kerak emas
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
  if (NATIVE) {
    if (!state.apns) { st.textContent = t('pushNoServer'); return; }
    const perm = await nativePushPermission();
    if (perm === 'denied') { st.textContent = t('pushDenied'); return; }
    if (perm === 'granted' && apnsToken) {
      st.textContent = note || t('pushOn');
      if (resend) send({ type: 'apns_subscribe', token: apnsToken });
      return;
    }
    st.textContent = t('pushOff');
    btn.hidden = false;
    return;
  }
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

// Bitta brauzer obunasi hamma mashinalar loginiga yoziladi - har biridan ogohlantirish keladi.
async function pushResend(c) {
  if (NATIVE) {
    if (apnsToken && await nativePushPermission() === 'granted') carSend(c, { type: 'apns_subscribe', token: apnsToken });
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const sub = await pushSubscription();
  if (sub) carSend(c, { type: 'push_subscribe', subscription: sub.toJSON() });
}

$('pushBtn').addEventListener('click', async () => {
  if (NATIVE) {
    try {
      const r = await NPush.requestPermissions();
      if (r.receive !== 'granted') { refreshPushUi(); return; }
      $('pushStatus').textContent = t('pushSaving');
      await NPush.register();  // token 'registration' hodisasida keladi -> hamma mashinalarga
    } catch (err) {
      toast(t('pushFailed') + ': ' + (err && err.message ? err.message : err), true);
      refreshPushUi();
    }
    return;
  }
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
    cars.forEach((c) => { if (c !== state.car) carSend(c, { type: 'push_subscribe', subscription: sub.toJSON() }); });
    $('pushStatus').textContent = t('pushSaving');
  } catch (err) {
    toast(t('pushFailed') + ': ' + (err && err.message ? err.message : err), true);
    refreshPushUi();
  }
});

// ---------------- iOS ilova: Apple push ----------------
async function nativePushPermission() {
  if (!NPush) return 'denied';
  try { return (await NPush.checkPermissions()).receive; } catch { return 'prompt'; }
}

let nativePushReady = false;
function nativePushInit() {
  if (!NPush || nativePushReady) return;
  nativePushReady = true;
  NPush.addListener('registration', (tok) => {
    const v = tok && typeof tok.value === 'string' ? tok.value : '';
    if (!v) return;
    apnsToken = v;
    try { localStorage.setItem(APNS_TOKEN_KEY, v); } catch { /* e'tiborsiz */ }
    cars.forEach((c) => carSend(c, { type: 'apns_subscribe', token: v }));
  });
  NPush.addListener('registrationError', (err) => {
    toast(t('pushFailed') + ': ' + (err && err.error ? err.error : ''), true);
    refreshPushUi();
  });
  // Bildirishnoma bosildi - o'sha mashina ochiladi.
  NPush.addListener('pushNotificationActionPerformed', (a) => {
    const d = a && a.notification && a.notification.data;
    if (d && typeof d.login === 'string') openCarByLogin(d.login);
  });
  // Token o'zgarishi mumkin - ruxsat bo'lsa har ochilganda yangilanadi.
  nativePushPermission().then((p) => { if (p === 'granted') NPush.register().catch(() => {}); });
}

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
  const c = ringCar && cars.includes(ringCar) ? ringCar : state.car;
  ringCar = null;
  // Dvigatel qizib ketdi - blok ogohlantirishni 10 daqiqa (yoki harorat tushib qayta ko'tarilguncha) takrorlamaydi.
  if (state.ringOverheat && c) { carSend(c, { type: 'cmd', cmd: 'OverheatMute' }); c.overheatMutedAt = Date.now(); }
  state.ringOverheat = false;
  // Boshqa mashinaning signali edi - o'sha mashina ochiladi.
  if (c && c !== state.car) switchCar(c);
});
$('ringTest').addEventListener('click', () => startRing(t('ringTestText')));

// iOS fonda WebSocket'ni uzadi - ilovaga qaytganda darhol qayta ulanamiz.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { stopRing(false); state.hiddenAt = Date.now(); }
  if (document.visibilityState === 'visible' && cars.length) {
    const longHidden = state.hiddenAt && Date.now() - state.hiddenAt > 3000;
    for (const c of cars) {
      if (c.error) continue;
      c.reconnectDelay = 0;
      const alive = c.ws && c.ws.readyState === WebSocket.OPEN && c.authed;
      if (c.ws && (!alive || longHidden)) {
        const old = c.ws;
        c.ws = null;
        c.authed = false;
        try { old.close(); } catch { /* e'tiborsiz */ }
      }
      if (!c.ws) connectCar(c);
      else if (c === state.car) send({ type: 'cmd', cmd: 'RequestStatus' });
    }
    updateConnPill();
  }
});
window.addEventListener('online', () => { connectAll(); });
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

// Bildirishnoma bosilganda (service worker) - o'sha mashina ochiladi.
function openCarByLogin(login) {
  const c = cars.find((x) => x.login === login);
  if (c && c !== state.car) switchCar(c);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'openCar' && typeof e.data.login === 'string') openCarByLogin(e.data.login);
  });
}

// Ilova bildirishnomadan ochilgan: ./#car=LOGIN (heshdagi qism serverga yuborilmaydi).
function takeCarFromHash() {
  const m = /^#car=(.+)$/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  try { return decodeURIComponent(m[1]); } catch { return null; }
}
window.addEventListener('hashchange', () => {
  const want = takeCarFromHash();
  if (want) openCarByLogin(want);
});

{
  const first = loadCars();
  const want = takeCarFromHash();
  const start = cars.find((c) => c.login === want) || first;
  if (start) {
    bindCar(start);
    saveCars();  // eski (bitta mashinali) saqlanganni yangi ro'yxatga o'tkazadi
    applyAuxIcons();
    enterMain();
    connectCar(start);
    // Boshqalari biroz keyin - ekrandagi mashina birinchi ulansin.
    setTimeout(connectAll, 400);
  } else {
    showView('login');
  }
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
  if (!carLive(state.car) || !send({ type: 'cmd', code: wm.code, rid, ...obj })) {
    wmError(state.car && state.car.authed ? t('wmOffline') : t('noServer'));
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
  // CAN xabarlari (cobalt kabi CAN-boshqaruvli mashinalarda): chiqishlar ostida har
  // funksiyaga CAN amal ketma-ketligini biriktirish. Bo'sh = rele/pin bilan ishlaydi.
  if (out && Array.isArray(d.canActs) && d.canActs.length && d.canFns) {
    const hdr = document.createElement('div');
    hdr.className = 'wm-canhdr';
    const hb = document.createElement('b');
    hb.textContent = t('wmCan');
    const hs = document.createElement('small');
    hs.textContent = t('wmCanHint');
    hdr.append(hb, hs);
    box.append(hdr);
    Object.keys(d.canFns).forEach((fn) => {
      const row = document.createElement('div');
      row.className = 'wm-row';
      const label = document.createElement('b');
      label.textContent = fn;
      const btn = document.createElement('button');
      btn.type = 'button';
      const seq = d.canFns[fn] || '';
      btn.textContent = seq || t('wmCanEmpty');
      btn.classList.toggle('set', !!seq);
      btn.disabled = wm.busy;
      btn.addEventListener('click', () => wmEditCan(fn));
      row.append(label, btn);
      box.append(row);
    });
    // CAN buyruqlar menejeri: foydalanuvchi o'zi yangi xom CAN buyruq qo'shadi (ID 0x241).
    // Bu buyruqlar yuqoridagi ketma-ketliklarda ham tanlanadi.
    const dhdr = document.createElement('div');
    dhdr.className = 'wm-canhdr';
    const db = document.createElement('b');
    db.textContent = t('wmCanDefs');
    const ds = document.createElement('small');
    ds.textContent = t('wmCanDefsHint');
    dhdr.append(db, ds);
    box.append(dhdr);
    const defs = Array.isArray(d.canDefs) ? d.canDefs : [];
    if (!defs.length) {
      const e = document.createElement('small');
      e.className = 'wm-cannote';
      e.textContent = t('wmCanNone');
      box.append(e);
    }
    defs.forEach((def, i) => {
      const row = document.createElement('div');
      row.className = 'wm-row';
      const label = document.createElement('b');
      label.textContent = def.n || '?';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '10 0' + (def.s || 3) + ' · ' + ((def.f && def.f[0]) || '');
      btn.classList.add('set');
      btn.disabled = wm.busy;
      btn.addEventListener('click', () => wmEditCanDef(i));
      row.append(label, btn);
      box.append(row);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'wm-canadd';
    add.textContent = t('wmCanNew');
    add.disabled = wm.busy || defs.length >= 24;
    add.addEventListener('click', () => wmEditCanDef(-1));
    box.append(add);
  }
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
// ---- CAN ketma-ketlik muharriri (chiqish -> CAN amallar) ----
let wmCanEd = null;  // {fn, steps:[...]}
const WM_WAITS = [500, 1000, 2000, 3000, 5000, 10000];
function wmCanParse(seq) { return (seq || '').split(',').map((s) => s.trim()).filter(Boolean); }
function wmCanStepLabel(tok) {
  if (tok[0] === '@') { const ms = parseInt(tok.slice(1), 10) || 0; return t('wmCanWait', ms / 1000); }
  return tok;
}
function wmEditCan(fn) {
  const seq = (wm.data.canFns && wm.data.canFns[fn]) || '';
  wmCanEd = { fn, steps: wmCanParse(seq) };
  $('wmCanEdTitle').textContent = t('wmCanEdit', fn);
  wmRenderCanSteps();
  $('wmCanEd').hidden = false;
}
function wmRenderCanSteps() {
  const box = $('wmCanSteps');
  box.textContent = '';
  if (!wmCanEd.steps.length) {
    const e = document.createElement('small');
    e.textContent = t('wmCanEmpty');
    box.append(e);
  }
  wmCanEd.steps.forEach((tok, i) => {
    const row = document.createElement('div');
    row.className = 'wm-row';
    const label = document.createElement('b');
    label.textContent = (i + 1) + '. ' + wmCanStepLabel(tok);
    const up = document.createElement('button');
    up.type = 'button'; up.textContent = '↑'; up.disabled = i === 0;
    up.addEventListener('click', () => { const a = wmCanEd.steps; [a[i - 1], a[i]] = [a[i], a[i - 1]]; wmRenderCanSteps(); });
    const dn = document.createElement('button');
    dn.type = 'button'; dn.textContent = '↓'; dn.disabled = i === wmCanEd.steps.length - 1;
    dn.addEventListener('click', () => { const a = wmCanEd.steps; [a[i + 1], a[i]] = [a[i], a[i + 1]]; wmRenderCanSteps(); });
    const rm = document.createElement('button');
    rm.type = 'button'; rm.textContent = '✕';
    rm.addEventListener('click', () => { wmCanEd.steps.splice(i, 1); wmRenderCanSteps(); });
    row.append(label, up, dn, rm);
    box.append(row);
  });
}
$('wmCanAddAct').addEventListener('click', () => {
  const acts = wm.data.canActs || [];
  wmPick(t('wmCanPick'), acts.map((a) => ({ value: a, label: a })), null, (a) => { wmCanEd.steps.push(a); wmRenderCanSteps(); });
});
$('wmCanAddWait').addEventListener('click', () => {
  wmPick(t('wmCanWaitPick'), WM_WAITS.map((ms) => ({ value: String(ms), label: t('wmCanWait', ms / 1000) })), null, (ms) => { wmCanEd.steps.push('@' + ms); wmRenderCanSteps(); });
});
$('wmCanSave').addEventListener('click', () => {
  $('wmCanEd').hidden = true;
  wmSend({ cmd: 'WmCan', fn: wmCanEd.fn, seq: wmCanEd.steps.join(',') });
});
$('wmCanCancel').addEventListener('click', () => { $('wmCanEd').hidden = true; });

// ---- CAN buyruq muharriri (xom buyruq: nom + session + kadrlar) ----
let wmCanDefEd = null;  // {idx, n, s, frames:[{bytes, gap}]}
function wmEditCanDef(idx) {
  const defs = (wm.data.canDefs || []);
  if (idx >= 0) {
    const def = defs[idx];
    wmCanDefEd = {
      idx,
      n: def.n || '',
      s: def.s || 3,
      frames: (def.f || ['']).map((b, k) => ({ bytes: b, gap: (def.g && def.g[k]) || 0 })),
    };
  } else {
    wmCanDefEd = { idx: -1, n: '', s: 3, frames: [{ bytes: '07 AE ', gap: 0 }] };
  }
  $('wmCanDefTitle').textContent = t(idx >= 0 ? 'wmCanDefEdit' : 'wmCanDefNew');
  $('wmCdName').value = wmCanDefEd.n;
  $('wmCdSess').value = String(wmCanDefEd.s);
  $('wmCdDel').hidden = idx < 0;
  wmRenderCdFrames();
  $('wmCanDefEd').hidden = false;
}
function wmRenderCdFrames() {
  const box = $('wmCdFrames');
  box.textContent = '';
  wmCanDefEd.frames.forEach((fr, i) => {
    const row = document.createElement('div');
    row.className = 'wm-cdframe';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'text';
    inp.spellcheck = false;
    inp.placeholder = t('wmCdBytes');
    inp.value = fr.bytes;
    inp.addEventListener('input', () => { fr.bytes = inp.value; });
    const gap = document.createElement('select');
    [0].concat(WM_WAITS).forEach((ms) => {
      const o = document.createElement('option');
      o.value = String(ms);
      o.textContent = ms ? t('wmCanWait', ms / 1000) : t('wmCdNoGap');
      if (ms === fr.gap) o.selected = true;
      gap.append(o);
    });
    gap.addEventListener('change', () => { fr.gap = parseInt(gap.value, 10) || 0; });
    row.append(inp, gap);
    if (wmCanDefEd.frames.length > 1) {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'wm-cdrm';
      rm.textContent = '✕';
      rm.addEventListener('click', () => { wmCanDefEd.frames.splice(i, 1); wmRenderCdFrames(); });
      row.append(rm);
    }
    box.append(row);
  });
}
$('wmCdName').addEventListener('input', () => { wmCanDefEd.n = $('wmCdName').value; });
$('wmCdSess').addEventListener('change', () => { wmCanDefEd.s = parseInt($('wmCdSess').value, 10) || 3; });
$('wmCdAddFrame').addEventListener('click', () => {
  if (wmCanDefEd.frames.length >= 4) return;
  wmCanDefEd.frames.push({ bytes: '07 AE ', gap: 0 });
  wmRenderCdFrames();
});
function wmCdHexBytes(s) {
  const m = (s || '').match(/[0-9a-fA-F]{2}/g) || [];
  return m.length;
}
$('wmCdSave').addEventListener('click', () => {
  const name = (wmCanDefEd.n || '').trim();
  if (!name) { wmError(t('wmCdNoName')); return; }
  if (name.length > 19) { wmError(t('wmCdLongName')); return; }
  const frames = wmCanDefEd.frames.filter((f) => wmCdHexBytes(f.bytes) > 0);
  if (!frames.length) { wmError(t('wmCdNoBytes')); return; }
  const def = { n: name, s: wmCanDefEd.s, f: frames.map((f) => f.bytes.trim()), g: frames.map((f) => f.gap || 0) };
  const defs = (wm.data.canDefs || []).map((x) => x);
  if (wmCanDefEd.idx >= 0) defs[wmCanDefEd.idx] = def;
  else defs.push(def);
  $('wmCanDefEd').hidden = true;
  wmSend({ cmd: 'WmCanDefs', defs });
});
$('wmCdDel').addEventListener('click', () => {
  const defs = (wm.data.canDefs || []).filter((x, i) => i !== wmCanDefEd.idx);
  $('wmCanDefEd').hidden = true;
  wmSend({ cmd: 'WmCanDefs', defs });
});
$('wmCdCancel').addEventListener('click', () => { $('wmCanDefEd').hidden = true; });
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

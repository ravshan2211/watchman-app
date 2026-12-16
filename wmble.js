// Bluetooth (yaqinda) va Holyiot tugmalari (2026-12-15) - iPhone ilovasi (App Store) va veb-ilova uchun.
// Android'dagi Ble.java / BtnUi.java bilan bir xil protokol (blokdagi ble.h v1, btn.h):
//  - Bog'lash: internet bor paytda bir marta, ECDH P-256 - server faqat ochiq kalitlarni ko'radi.
//    K = HMAC(HMAC("WATCHMAN-BLE-1", Z), "WMK1" | blokPub | telefonPub | 01).
//  - Buyruq: CHAL o'qiladi -> 01|id|chal|pn|len|buyruq + HMAC(K,"WMC1")[16] yoziladi -> RESP imzosi tekshiriladi.
//  - Bluetooth faqat ilova ichida (Capacitor BluetoothLe plagini). Safari / PWA'da Web Bluetooth yo'q -
//    u yerda faqat "Tugmalar" bo'limi (internet orqali) ishlaydi.
// Ulash: WMBle.init({ send(obj)->bool, lang()->'uz'|'ru'|'en', toast(text,isErr), confirm(text)->Promise<bool>,
//   login()->string|null, live()->bool, onStatus(st), onLink() });
//   WMBle.trySend(cmd)->bool (true - Bluetooth oldi), WMBle.onMessage(msg) ('ble_bind', 'btn_list'),
//   WMBle.onCarState(), WMBle.carChanged(), WMBle.forget(login), WMBle.linked(), WMBle.offlineOk(),
//   WMBle.open(el) / WMBle.close() - Bluetooth sahifasi.
'use strict';
(function () {
  const TXT = {
    section: ['Bluetooth (yaqinda)', 'Bluetooth (рядом)', 'Bluetooth (nearby)'],
    auto: ['Yaqinlashganda avto-ulanish', 'Автоподключение рядом с машиной', 'Auto-connect when nearby'],
    autoHint: ["Mashina yonida ilova Bluetooth orqali o'zi ulanadi va buyruqlar internetsiz ham darhol yetib boradi. Kalit internet orqali bir marta olinadi.",
      'Рядом с машиной приложение само подключится по Bluetooth, и команды дойдут сразу даже без интернета. Ключ получается один раз через интернет.',
      'Near the car the app connects over Bluetooth by itself, and commands arrive at once even without internet. The key is obtained once over the internet.'],
    noKey: ["Bluetooth kaliti hali yo'q - mashina onlayn bo'lganda ilovani bir marta oching.",
      'Ключа Bluetooth ещё нет — откройте приложение один раз, когда машина онлайн.',
      'No Bluetooth key yet - open the app once while the car is online.'],
    state: ['Holat: {0}', 'Состояние: {0}', 'Status: {0}'],
    on: ['ulangan', 'подключено', 'connected'],
    searching: ['qidirilmoqda...', 'поиск...', 'searching...'],
    off: ["o'chiq", 'выключено', 'off'],
    webOnly: ["Bluetooth orqali boshqarish App Store'dagi WATCHMAN ilovasida ishlaydi (Safari'da Bluetooth yo'q). Tugmalarni bu yerdan ham sozlash mumkin.",
      'Управление по Bluetooth работает в приложении WATCHMAN из App Store (в Safari Bluetooth нет). Кнопки можно настроить и здесь.',
      'Bluetooth control works in the WATCHMAN app from the App Store (Safari has no Bluetooth). Buttons can be set up here too.'],
    needUpdate: ["Bluetooth uchun ilovani yangilang.", 'Обновите приложение для Bluetooth.', 'Update the app for Bluetooth.'],
    kKey: ['Kalit: ', 'Ключ: ', 'Key: '],
    yes: ['bor', 'есть', 'yes'],
    no: ["yo'q", 'нет', 'no'],
    kBt: ['Bluetooth: ', 'Bluetooth: ', 'Bluetooth: '],
    btOn: ['yoqilgan', 'включён', 'on'],
    btOff: ["o'chiq", 'выключен', 'off'],
    btNoPerm: ["ruxsat berilmagan (Sozlamalar → WATCHMAN → Bluetooth)", 'нет разрешения (Настройки → WATCHMAN → Bluetooth)', 'not allowed (Settings → WATCHMAN → Bluetooth)'],
    kBind: ["Bog'lash: ", 'Привязка: ', 'Pairing: '],
    kErr: ['Oxirgi xato: ', 'Последняя ошибка: ', 'Last error: '],
    kConn: ['Ulanish: ', 'Подключение: ', 'Connecting: '],
    kPrev: ['Oldingisi: ', 'Предыдущее: ', 'Previous: '],
    bindSent: ["so'rov yuborildi, javob kutilmoqda", 'запрос отправлен, ждём ответ', 'request sent, waiting for reply'],
    bindErr: ["so'rov xatosi: ", 'ошибка запроса: ', 'request error: '],
    bindRefused: ['blok rad etdi: ', 'блок отказал: ', 'unit refused: '],
    bindConf: ['tasdiq mos emas', 'подтверждение не совпало', 'confirmation mismatch'],
    bindNoMac: ["blokda Bluetooth ishlamayapti (MAC yo'q)", 'на блоке не работает Bluetooth (нет MAC)', 'Bluetooth is not running on the unit (no MAC)'],
    bindOk: ['kalit olindi va saqlandi', 'ключ получен и сохранён', 'key received and saved'],
    bindReplyErr: ["javobni o'qishda xato: ", 'ошибка ответа: ', 'reply error: '],
    sending: ['Bluetooth orqali yuborilmoqda...', 'Отправка через Bluetooth...', 'Sending via Bluetooth...'],
    noKeyCmd: ["Internet yo'q. Bluetooth uchun avval mashina onlayn paytda ilovaga kiring",
      'Нет интернета. Для Bluetooth сначала войдите в приложение, когда машина онлайн',
      'No internet. For Bluetooth, open the app once while the car is online'],
    btIsOff: ["Bluetooth o'chiq - yoqing", 'Bluetooth выключен - включите', 'Bluetooth is off - turn it on'],
    noPerm: ['Bluetooth ruxsati berilmagan: Sozlamalar → WATCHMAN → Bluetooth', 'Нет разрешения Bluetooth: Настройки → WATCHMAN → Bluetooth', 'Bluetooth not allowed: Settings → WATCHMAN → Bluetooth'],
    done: ['Bluetooth: bajarildi', 'Bluetooth: выполнено', 'Bluetooth: done'],
    notAllowed: ['Bu buyruq Bluetooth orqali ishlamaydi', 'Эта команда не работает через Bluetooth', 'This command does not work via Bluetooth'],
    again: ["Bluetooth: qayta urinib ko'ring", 'Bluetooth: попробуйте ещё раз', 'Bluetooth: try again'],
    viaNet: ["Bluetooth bo'lmadi - internet orqali yuborildi", 'Bluetooth не удалось - отправлено через интернет', 'Bluetooth failed - sent via internet'],
    notFound: ['Mashina topilmadi - yaqinroq keling', 'Машина не найдена - подойдите ближе', 'Car not found - come closer'],
    noReply: ['Bluetooth: javob kelmadi - holatni tekshiring', 'Bluetooth: нет ответа - проверьте состояние', 'Bluetooth: no reply - check the status'],
    eNotFound: ["mashina topilmadi (qidiruvda ko'rinmadi)", 'машина не найдена при поиске', 'car not found while scanning'],
    eConnect: ["ulanib bo'lmadi (blok javob bermadi)", 'не удалось подключиться (блок не ответил)', 'could not connect (unit did not answer)'],
    eNoReply: ['blok javob bermadi', 'блок не ответил', 'the unit did not reply'],
    eLost: ['aloqa uzildi', 'связь прервана', 'link lost'],
    eKey: ['blok bu telefon kalitini tanimadi', 'блок не узнал ключ телефона', "the unit did not recognize this phone's key"],
    // Tugmalar
    btns: ['Tugmalar', 'Кнопки', 'Buttons'],
    btnInfo: ["1 marta bosish - ochish/yopish. 2 marta va uzoq bosish - o'zingiz tanlagan funksiya.",
      '1 нажатие - открыть/закрыть. 2 нажатия и долгое нажатие - функция на ваш выбор.',
      '1 press - unlock/lock. 2 presses and a long press - a function of your choice.'],
    btnNeedNet: ["Tugmalarni sozlash uchun mashina internetda bo'lishi kerak.", 'Для настройки кнопок машина должна быть в сети.', 'The car must be online to set up buttons.'],
    btnAdd: ["Tugma qo'shish", 'Добавить кнопку', 'Add button'],
    btnNone: ["Hali tugma yo'q.", 'Кнопок пока нет.', 'No buttons yet.'],
    btnMax: ["Ko'pi bilan {0} ta tugma", 'Не больше {0} кнопок', 'At most {0} buttons'],
    btnLearn: ["Tugmani 10 soniya bosib turing. Ko'k chiroq yongach qo'yib yuboring va ko'k miltillab turganda yana 1 marta bosing. Tugmani mashinaga yaqin tuting.",
      'Удерживайте кнопку 10 секунд. Когда загорится синий, отпустите и, пока синий мигает, нажмите ещё 1 раз. Держите кнопку рядом с машиной.',
      'Hold the button for 10 seconds. When the blue light turns on, release it and, while blue is blinking, press once more. Keep it near the car.'],
    btnAdded: ["Tugma qo'shildi", 'Кнопка добавлена', 'Button added'],
    btnNotFound: ["Tugma topilmadi. Qayta urinib ko'ring.", 'Кнопка не найдена. Попробуйте снова.', 'Button not found. Try again.'],
    btn: ['Tugma', 'Кнопка', 'Button'],
    btnName: ['Nomi', 'Название', 'Name'],
    btn2: ['2 marta bosish', '2 нажатия', '2 presses'],
    btn3: ['Uzoq bosish (2-9 s)', 'Долгое нажатие (2-9 с)', 'Long press (2-9 s)'],
    btnDelAsk: ["Tugma o'chirilsinmi? Qayta qo'shish uchun uni yana bog'lash kerak.", 'Удалить кнопку? Чтобы вернуть, её нужно привязать заново.', 'Remove the button? To use it again you must pair it again.'],
    batt: ['batareya', 'батарея', 'battery'],
    battLow: ['almashtiring', 'замените', 'replace'],
    save: ['Saqlash', 'Сохранить', 'Save'],
    cancel: ['Bekor qilish', 'Отмена', 'Cancel'],
    del: ["O'chirish", 'Удалить', 'Remove'],
    sent: ['Yuborildi', 'Отправлено', 'Sent'],
  };
  // cmd, uz, ru, en
  const FNS = [
    ['', 'Hech narsa', 'Ничего', 'Nothing'],
    ['EngineStart', 'Avtozapusk', 'Автозапуск', 'Remote start'],
    ['Bagaj', 'Bagajni ochish', 'Открыть багажник', 'Open trunk'],
    ['Lock', 'Yopish', 'Закрыть', 'Lock'],
    ['UnLock', 'Ochish', 'Открыть', 'Unlock'],
    ['Aux 1', 'AUX 1', 'AUX 1', 'AUX 1'],
    ['Aux 2', 'AUX 2', 'AUX 2', 'AUX 2'],
    ['Aux 3', 'AUX 3', 'AUX 3', 'AUX 3'],
    ['MatorBlockOn', 'Dvigatelni bloklash', 'Блокировка двигателя', 'Engine block on'],
    ['MatorBlockOff', 'Blokdan chiqarish', 'Снять блокировку', 'Engine block off'],
    ['Avarenka', 'Avarenka', 'Аварийка', 'Hazards'],
  ];

  const SVC = '04400001-ce60-49b6-bdeb-1df41cfa3425';
  const CHAL = '04400002-ce60-49b6-bdeb-1df41cfa3425';
  const CMD = '04400003-ce60-49b6-bdeb-1df41cfa3425';
  const RESP = '04400004-ce60-49b6-bdeb-1df41cfa3425';
  const ALLOWED = ['Lock', 'UnLock', 'EngineStart', 'Bagaj', 'Aux 1', 'Aux 2', 'Aux 3', 'MatorBlockOn', 'MatorBlockOff', 'Avarenka', 'RequestStatus'];
  const POLL_MS = 4000, ONLINE_POLL_MS = 20000, ACTIVE_MS = 120000, SCAN_MS = 15000, CONNECT_MS = 10000,
    OP_MS = 8000, FAIL_BACKOFF_MS = 30000, AUTO_RETRY_MS = 15000;
  const STORE = 'watchman.ble.';
  const ID_RE = /^[0-9a-f]{8}$/;

  const Cap = window.Capacitor;
  const NATIVE = !!(Cap && typeof Cap.isNativePlatform === 'function' && Cap.isNativePlatform());
  const P = NATIVE && Cap.Plugins ? Cap.Plugins.BluetoothLe : null;
  const CAN = !!(P && window.crypto && window.crypto.subtle);
  const enc = new TextEncoder();

  let A = null;
  const li = () => { const l = A && A.lang ? A.lang() : 'uz'; return l === 'ru' ? 1 : l === 'en' ? 2 : 0; };
  const tx = (k, ...args) => {
    let s = (TXT[k] || [k])[li()] || TXT[k][0];
    args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
    return s;
  };
  const fnName = (cmd) => { const f = FNS.find((x) => x[0] === (cmd || '')); return f ? f[1 + li()] : cmd; };
  const toast = (s, err) => { if (A) A.toast(s, err); };

  // ---------------- baytlar va kripto ----------------
  const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => {
    const h = String(s || '').replace(/[^0-9a-fA-F]/g, '');
    const r = new Uint8Array(h.length >> 1);
    for (let i = 0; i < r.length; i++) r[i] = parseInt(h.substr(2 * i, 2), 16);
    return r;
  };
  const cat = (...parts) => {
    const r = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { r.set(p, o); o += p.length; }
    return r;
  };
  async function hmac(key, ...parts) {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, cat(...parts)));
  }
  const same = (a, b) => {  // doimiy vaqtli taqqoslash
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  };
  const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what || 'timeout')), ms))]);

  // ---------------- kalit (telefonda, login bo'yicha) ----------------
  function load(login) {
    if (!login) return null;
    try {
      const o = JSON.parse(localStorage.getItem(STORE + login) || 'null');
      if (o && ID_RE.test(o.id) && /^[0-9a-f]{64}$/.test(o.k)) return o;
    } catch { /* e'tiborsiz */ }
    return null;
  }
  function store(login, o) { try { localStorage.setItem(STORE + login, JSON.stringify(o)); } catch { /* e'tiborsiz */ } }
  function info(text) {
    const d = new Date();
    const t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    try { localStorage.setItem(STORE + 'info', t + ' ' + text); } catch { /* e'tiborsiz */ }
    refresh();
  }
  function autoEnabled() { try { return localStorage.getItem(STORE + 'auto') !== '0'; } catch { return true; } }

  // ---------------- bog'lash (internet orqali, bir marta) ----------------
  let pend = null, lastBindAt = 0;
  async function maybeBind() {
    if (!CAN || !A || !A.live()) return;
    const login = A.login();
    if (!login || load(login) || Date.now() - lastBindAt < 60000) return;
    lastBindAt = Date.now();
    try {
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
      const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      const req = hex(crypto.getRandomValues(new Uint8Array(6)));
      pend = { kp, pub, req, login };
      if (!A.send({ type: 'cmd', cmd: 'BleBind', pub: hex(pub), name: 'iPhone', req })) { pend = null; return; }
      info(tx('bindSent'));
    } catch (e) {
      pend = null;
      info(tx('bindErr') + (e && e.name || e));
    }
  }

  async function onBind(m) {
    const p = pend;
    if (!p) return;  // boshqa telefonning javobi (server hammaga uzatadi)
    const reqOk = !m.req || m.req === p.req;
    try {
      if (m.ok !== true) {
        if (reqOk) pend = null;
        info(tx('bindRefused') + (m.reason || '?'));
        return;
      }
      const devPub = unhex(m.pub);
      if (devPub.length !== 65 || devPub[0] !== 4) return;
      const dk = await crypto.subtle.importKey('raw', devPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const z = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: dk }, p.kp.privateKey, 256));
      const prk = await hmac(enc.encode('WATCHMAN-BLE-1'), z);
      const k = await hmac(prk, enc.encode('WMK1'), devPub, p.pub, Uint8Array.of(1));
      z.fill(0); prk.fill(0);
      const conf = (await hmac(k, enc.encode('WMB1'))).slice(0, 16);
      if (!same(conf, unhex(m.conf))) { info(tx('bindConf') + (reqOk ? '' : ' (req)')); return; }
      if (pend === p) pend = null;
      const mac = String(m.mac || '');
      if (mac.length < 17) { info(tx('bindNoMac')); return; }
      if (!ID_RE.test(String(m.id || ''))) return;
      store(p.login, { id: m.id, k: hex(k), mac: mac.toUpperCase() });
      k.fill(0);
      L.bad.clear();
      info(tx('bindOk'));
      if (A) A.onLink();
      scheduleAuto(1000);
    } catch (e) {
      info(tx('bindReplyErr') + (e && (e.name + ' ' + (e.message || '')) || e));
    }
  }

  // ---------------- Bluetooth aloqa ----------------
  const L = {
    dev: null, ready: false, connecting: null, busy: false, q: [], cur: null, curWritten: false,
    key: null, login: null, auto: false, fg: true, lastUser: 0, lastPoll: 0, failAt: 0,
    badResp: 0, bad: new Set(), err: null, closing: false, pollTimer: null, autoTimer: null,
    inited: null, perm: true, btOn: null, tr: null, trPrev: null, trT0: 0, trOn: false, discHandle: null,
  };

  function trace(step, begin) {
    const now = Date.now();
    if (begin || !L.trOn) {
      if (L.tr) L.trPrev = L.tr;
      const d = new Date(now);
      L.tr = [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':') + ' ' + step;
      L.trT0 = now; L.trOn = true;
    } else if (L.tr.length < 400) {
      L.tr += ' → ' + step + ' ' + ((now - L.trT0) / 1000).toFixed(1) + 's';
    }
    refresh();
  }
  function traceEnd(step) { if (L.trOn) { trace(step, false); L.trOn = false; } }

  function bleInit() {
    if (!L.inited) {
      L.inited = P.initialize({}).then(() => { L.perm = true; return true; }, (e) => {
        L.inited = null;
        if (/permission|unauthor/i.test(String(e && e.message || e))) L.perm = false;
        L.err = String(e && e.message || e);
        return false;
      });
    }
    return L.inited;
  }
  async function btEnabled() {
    try { L.btOn = !!(await P.isEnabled()).value; } catch { L.btOn = null; }
    return L.btOn;
  }

  // Blok e'lon qilayotgan xizmat (SVC) bo'yicha qidiradi. Avval tanilgan qurilma bo'lsa uni kutadi,
  // aks holda eng yaqini sinaladi (begona blok imzo tekshiruvidan o'tolmaydi - xavfsiz).
  function findDevice(ms) {
    return new Promise((resolve) => {
      let best = null, bestRssi = -999, done = false, handle = null, pickT = null;
      const known = L.key && L.key.dev;
      const finish = async (id, rssi) => {
        if (done) return;
        done = true;
        clearTimeout(endT); clearTimeout(pickT);
        try { if (handle) await handle.remove(); } catch { /* e'tiborsiz */ }
        try { await P.stopLEScan(); } catch { /* e'tiborsiz */ }
        if (id) trace('topildi ' + rssi + ' dBm' + (known && id !== known ? ' (boshqa)' : ''), false);
        resolve(id);
      };
      const endT = setTimeout(() => finish(null), ms);
      Promise.resolve(P.addListener('onScanResult', (r) => {
        const id = r && r.device && r.device.deviceId;
        if (!id || L.bad.has(id)) return;
        if (known && id === known) { finish(id, r.rssi); return; }
        if (r.rssi > bestRssi) { best = id; bestRssi = r.rssi; }
        if (!pickT) pickT = setTimeout(() => finish(best, bestRssi), known ? 3000 : 1200);
      })).then((h) => {
        handle = h;
        if (done) { try { h.remove(); } catch { /* e'tiborsiz */ } return null; }
        return P.requestLEScan({ services: [SVC], allowDuplicates: false });
      }).catch((e) => { L.err = 'skaner: ' + (e && e.message || e); finish(null); });
    });
  }

  async function connectTo(id) {
    try { if (L.discHandle) await L.discHandle.remove(); } catch { /* e'tiborsiz */ }
    L.discHandle = await P.addListener('disconnected|' + id, () => onDisconnected(id));
    await P.connect({ deviceId: id, timeout: CONNECT_MS });
    L.dev = id;
    L.ready = true;
  }

  function onDisconnected(id) {
    if (id !== L.dev || L.closing) return;
    if (L.busy && L.curWritten) badHandshake();  // blok kalitni tanimasa darhol uzadi
    traceEnd('uzildi');
    L.err = tx('eLost');
    const pending = L.busy || L.q.length > 0;
    L.ready = false;
    L.dev = null;
    if (pending) failAll();
    L.busy = false;
    linkChanged();
    scheduleAuto(3000);
  }

  async function closeLink() {
    const was = L.ready, id = L.dev;
    L.ready = false;
    L.dev = null;
    clearTimeout(L.pollTimer);
    if (id) {
      L.closing = true;
      try { await P.disconnect({ deviceId: id }); } catch { /* e'tiborsiz */ }
      L.closing = false;
    }
    try { if (L.discHandle) await L.discHandle.remove(); } catch { /* e'tiborsiz */ }
    L.discHandle = null;
    if (was) linkChanged();
  }

  function linkChanged() {
    refresh();
    if (A) { try { A.onLink(); } catch { /* e'tiborsiz */ } }
  }

  // Ulangan blok kalitimizni tanimadi (javob yo'q / imzo xato).
  function badHandshake() {
    const id = L.dev;
    if (!id || !L.key) return;
    if (id !== L.key.dev) L.bad.add(id);  // begona blok bo'lishi mumkin - endi unga ulanilmaydi
    trace('kalit tanilmadi', false);
    if (++L.badResp < 2) return;
    L.badResp = 0;
    L.err = tx('eKey');
    if (A && A.live() && L.login) {
      // Blok qayta yozilgan / kalit o'chirilgan - internet bor: qayta bog'lanadi.
      try { localStorage.removeItem(STORE + L.login); } catch { /* e'tiborsiz */ }
      L.bad.clear();
      lastBindAt = 0;
      setTimeout(maybeBind, 0);
    }
  }

  // Navbatdagi buyruqlar bajarilmadi: mashina onlayn bo'lsa internet orqali (blokka yozilgani - yo'q).
  function failAll() {
    const todo = [];
    let lost = false, viaNet = false;
    if (L.cur && L.cur !== 'RequestStatus') { if (!L.curWritten) todo.push(L.cur); else lost = true; }
    for (const c of L.q) if (c !== 'RequestStatus') todo.push(c);
    L.q = [];
    L.cur = null;
    L.failAt = Date.now();
    const online = !!(A && A.live());
    for (const c of todo) {
      if (online && A.send({ type: 'cmd', cmd: c })) viaNet = true;
      else lost = true;
    }
    if (viaNet) toast(tx('viaNet'));
    else if (lost && !online) toast(tx('notFound'), true);
    else if (lost) toast(tx('noReply'), true);
  }

  function enqueue(cmd) {
    if (cmd === 'RequestStatus') { if (!L.q.includes(cmd)) L.q.push(cmd); return; }
    L.q = L.q.filter((c) => c !== cmd);
    L.q.push(cmd);
  }

  async function ensure() {
    if (L.ready) { pump(); return; }
    if (L.connecting || !L.key) return;
    L.connecting = (async () => {
      let ok = false;
      try {
        if (!(await bleInit())) throw new Error(L.perm ? (L.err || 'init') : tx('noPerm'));
        if (!(await btEnabled())) throw new Error(tx('btIsOff'));
        trace('qidiruv', true);
        const id = await findDevice(SCAN_MS);
        if (!id) { L.err = tx('eNotFound'); traceEnd('15 s topilmadi'); throw null; }
        try {
          await connectTo(id);
        } catch (e) {
          L.err = tx('eConnect');
          traceEnd("ulanmadi");
          L.bad.add(id);  // keyingi safar boshqasi sinaladi (1 daqiqadan keyin tozalanadi)
          setTimeout(() => L.bad.delete(id), 60000);
          throw null;
        }
        trace('tayyor', false);
        ok = true;
      } catch (e) {
        if (e) L.err = e.message || String(e);
      } finally {
        L.connecting = null;
      }
      if (!ok) {
        if (L.q.length) failAll();
        await closeLink();
        refresh();
        if (L.auto && L.fg) scheduleAuto(AUTO_RETRY_MS);
        return;
      }
      L.lastPoll = Date.now();
      if (!L.q.length) L.q.push('RequestStatus');  // ulangan zahoti holat
      linkChanged();
      schedulePoll();
      pump();
    })();
  }

  async function pump() {
    if (L.busy || !L.ready) return;
    L.busy = true;
    try {
      while (L.ready && L.q.length) {
        L.cur = L.q.shift();
        L.curWritten = false;
        await exchange(L.cur, 0);
        L.cur = null;
      }
    } catch (e) {
      if (e && e.bad) badHandshake();
      if (!L.err) L.err = tx('eNoReply');
      if (L.ready) { failAll(); L.busy = false; await closeLink(); scheduleAuto(5000); }
    } finally {
      L.busy = false;
    }
  }

  async function exchange(cmd, retry) {
    const dev = L.dev, key = L.key, K = unhex(key.k);
    const rd = (ch) => withTimeout(P.read({ deviceId: dev, service: SVC, characteristic: ch }), OP_MS, 'read').then((r) => unhex(r && r.value));
    const chal = await rd(CHAL);
    if (chal.length !== 16) throw new Error('chal');
    const pn = crypto.getRandomValues(new Uint8Array(8));
    const c = enc.encode(cmd);
    const body = cat(Uint8Array.of(1), unhex(key.id), chal, pn, Uint8Array.of(c.length), c);
    const tag = (await hmac(K, enc.encode('WMC1'), body)).slice(0, 16);
    L.curWritten = true;  // yozilishi boshlandi - internet orqali qayta yuborilmaydi (ikki marta bajarilmasin)
    try {
      await withTimeout(P.write({ deviceId: dev, service: SVC, characteristic: CMD, value: hex(cat(body, tag)) }), OP_MS, 'write');
    } catch (e) {
      const err = new Error('write');
      err.bad = true;
      throw err;
    }
    let r;
    try { r = await rd(RESP); } catch (e) { const err = new Error('resp'); err.bad = true; throw err; }
    const bad = () => { const e = new Error('sign'); e.bad = true; return e; };
    if (r.length < 44 || r[0] !== 1) throw bad();
    const n = (r[26] << 8) | r[27];
    if (r.length !== 28 + n + 16) throw new Error('len');
    const t2 = (await hmac(K, enc.encode('WMR1'), r.slice(0, 28 + n))).slice(0, 16);
    if (!same(t2, r.slice(28 + n)) || !same(chal, r.slice(1, 17)) || !same(pn, r.slice(17, 25))) throw bad();  // soxta javob
    const code = r[25];
    L.badResp = 0;
    L.err = null;
    traceEnd("kalit to'g'ri");
    if (key.dev !== dev && L.login) {  // shu telefon uchun blokning Bluetooth identifikatori eslab qolinadi
      key.dev = dev;
      const s = load(L.login);
      if (s && s.id === key.id) { s.dev = dev; store(L.login, s); }
    }
    if (code === 3 && retry < 1) return exchange(cmd, retry + 1);  // CHAL eskirgan - yana bir marta
    if (n > 0) {
      try {
        const st = JSON.parse(new TextDecoder().decode(r.slice(28, 28 + n)));
        if (st && typeof st === 'object' && A) { delete st.type; A.onStatus(st); }
      } catch { /* e'tiborsiz */ }
    }
    if (cmd !== 'RequestStatus') {
      if (code === 0) toast(tx('done'));
      else if (code === 4) toast(tx('notAllowed'), true);
      else toast(tx('again'), true);
      enqueue('RequestStatus');  // buyruqdan keyin holat tez yangilansin
    }
    refresh();
  }

  function schedulePoll() {
    clearTimeout(L.pollTimer);
    L.pollTimer = setTimeout(() => {
      if (!L.ready) return;
      const online = !!(A && A.live()), now = Date.now();
      if (!(L.auto && L.fg) && (online || now - L.lastUser > ACTIVE_MS)) { closeLink(); return; }
      // Blok 60 s buyruqsiz ulanishni uzadi - internet bo'lsa ham vaqti-vaqti bilan holat so'raladi.
      const every = online ? ONLINE_POLL_MS : POLL_MS;
      if (!L.busy && !L.q.length && now - L.lastPoll >= every - 500) {
        L.lastPoll = now;
        L.q.push('RequestStatus');
        pump();
      }
      schedulePoll();
    }, POLL_MS);
  }

  // ---------------- avto-ulanish (ilova ochiq paytda) ----------------
  function scheduleAuto(delay) {
    clearTimeout(L.autoTimer);
    L.autoTimer = setTimeout(startAuto, delay);
  }
  function startAuto() {
    if (!CAN || !A || !L.fg || !autoEnabled()) return;
    const login = A.login();
    const k = load(login);
    if (!k) return;
    if (L.ready || L.connecting) return;
    L.key = k;
    L.login = login;
    L.auto = true;
    ensure();
    refresh();
  }
  function stopAuto() {
    L.auto = false;
    clearTimeout(L.autoTimer);
    refresh();
  }

  document.addEventListener('visibilitychange', () => {
    if (!CAN) return;
    if (document.visibilityState === 'visible') {
      L.fg = true;
      scheduleAuto(300);
    } else {
      // iOS fonda JS'ni to'xtatadi - aloqa ochiq qolib blokni band qilmasin.
      L.fg = false;
      stopAuto();
      if (L.ready && !L.busy) closeLink();
    }
  });

  // ---------------- tashqi API ----------------
  // true - buyruqni Bluetooth oldi (internet yo'li ishlatilmaydi).
  function trySend(cmd) {
    if (!CAN || !A || !ALLOWED.includes(cmd)) return false;
    const user = cmd !== 'RequestStatus';
    const now = Date.now();
    if (A.live()) {
      // Mashina serverda onlayn - Bluetooth faqat ulangan bo'lsa (yaqinda, tezroq).
      if (!user || !L.ready) return false;
      L.lastUser = now;
      enqueue(cmd);
      toast(tx('sending'));
      pump();
      return true;
    }
    const login = A.login();
    const k = load(login);
    if (!k) {
      if (user) { toast(tx('noKeyCmd'), true); return true; }
      return false;
    }
    if (!user && !L.ready && (now - L.failAt < FAIL_BACKOFF_MS || L.connecting)) return false;
    if (!L.key || L.login !== login) { L.key = k; L.login = login; }
    L.lastUser = now;
    enqueue(cmd);
    if (user) toast(tx('sending'));
    ensure();
    return true;
  }

  function onMessage(m) {
    if (!m) return;
    if (m.type === 'ble_bind') { if (CAN) onBind(m); return; }
    if (m.type === 'btn_list') onBtnList(m);
  }

  function onCarState() {
    maybeBind();
    renderBtns();
  }

  function carChanged() {
    pend = null;
    L.q = [];
    L.key = null;
    L.login = null;
    L.bad.clear();
    L.badResp = 0;
    btn.items = [];
    if (CAN) { closeLink(); scheduleAuto(1500); }
  }

  function forget(login) {
    try { localStorage.removeItem(STORE + login); } catch { /* e'tiborsiz */ }
    if (L.login === login) { L.q = []; L.key = null; closeLink(); }
  }

  const linked = () => CAN && L.ready;
  const offlineOk = () => CAN && !!A && !!load(A.login());
  function linkState() {
    if (L.ready) return 2;
    if (L.connecting || (L.auto && L.fg && A && load(A.login()))) return 1;
    return 0;
  }

  // ---------------- Bluetooth sahifasi ----------------
  let root = null, refreshT = null;
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function open(container) {
    root = container;
    root.textContent = '';
    const ble = el('div', 'plain-card');
    ble.appendChild(el('div', 'card-cap', tx('section')));
    if (!NATIVE) {
      ble.appendChild(el('p', 'muted', tx('webOnly')));
    } else if (!CAN) {
      ble.appendChild(el('p', 'muted', tx('needUpdate')));
    } else {
      const sw = el('label', 'switch-row');
      sw.appendChild(el('span', null, tx('auto')));
      const inp = el('input');
      inp.type = 'checkbox';
      inp.setAttribute('role', 'switch');
      inp.checked = autoEnabled();
      inp.addEventListener('change', () => {
        try { localStorage.setItem(STORE + 'auto', inp.checked ? '1' : '0'); } catch { /* e'tiborsiz */ }
        if (inp.checked) scheduleAuto(100); else stopAuto();
        refresh();
      });
      sw.append(inp, el('i'));
      ble.appendChild(sw);
      ble.appendChild(el('p', 'ble-state'));
      ble.appendChild(el('p', 'muted ble-nokey', tx('noKey')));
      ble.appendChild(el('p', 'small ble-diag'));
      ble.appendChild(el('p', 'muted small', tx('autoHint')));
      if (!L.inited && load(A.login())) bleInit().then(btEnabled).then(refresh);
      else btEnabled().then(refresh);
    }
    root.appendChild(ble);

    const bc = el('div', 'plain-card ble-btns');
    bc.appendChild(el('div', 'card-cap', tx('btns')));
    bc.appendChild(el('p', 'muted small', tx('btnInfo')));
    bc.appendChild(el('ul', 'ble-btn-list'));
    bc.appendChild(el('p', 'muted ble-btn-net', tx('btnNeedNet')));
    const add = el('button', 'wide-btn ble-btn-add', tx('btnAdd'));
    add.type = 'button';
    add.addEventListener('click', startLearn);
    bc.appendChild(add);
    root.appendChild(bc);

    refresh();
    renderBtns();
    btnSend('BleBtnList');
    clearInterval(refreshT);
    refreshT = setInterval(() => {
      if (!root || !root.isConnected || root.closest('[hidden]')) return;
      if (CAN && !L.busy) btEnabled();
      refresh();
    }, 2000);
  }

  function close() {
    clearInterval(refreshT);
    refreshT = null;
    closeLearn();
    root = null;
  }

  function diag() {
    const lines = [];
    const has = !!(A && load(A.login()));
    lines.push(tx('kKey') + (has ? tx('yes') : tx('no')));
    lines.push(tx('kBt') + (!L.perm ? tx('btNoPerm') : L.btOn === true ? tx('btOn') : L.btOn === false ? tx('btOff') : '—'));
    try { const b = localStorage.getItem(STORE + 'info'); if (b) lines.push(tx('kBind') + b); } catch { /* e'tiborsiz */ }
    if (L.err) lines.push(tx('kErr') + L.err);
    if (L.tr) lines.push(tx('kConn') + L.tr);
    if (L.trPrev) lines.push(tx('kPrev') + L.trPrev);
    return lines.join('\n');
  }

  function refresh() {
    if (!root || !CAN) return;
    const st = root.querySelector('.ble-state');
    if (!st) return;
    const s = linkState();
    st.textContent = tx('state', tx(s === 2 ? 'on' : s === 1 ? 'searching' : 'off'));
    st.classList.toggle('ok', s === 2);
    root.querySelector('.ble-nokey').hidden = !!(A && load(A.login()));
    root.querySelector('.ble-diag').textContent = diag();
  }

  // ---------------- Tugmalar (internet orqali: BleBtnList/Learn/Cancel/Set/Del -> "btn_list") ----------------
  const btn = { items: [], max: 4, learn: null };

  function btnSend(cmd, extra) {
    if (!A || !A.live()) return false;
    const req = Math.floor(Math.random() * 2 ** 40).toString(36);
    return A.send(Object.assign({ type: 'cmd', cmd, req }, extra || {}));
  }

  function onBtnList(m) {
    btn.items = Array.isArray(m.items) ? m.items : [];
    btn.max = Number(m.max) || 4;
    renderBtns();
    const lr = btn.learn;
    if (!lr) return;
    const learned = String(m.learned || '');
    if (learned) {
      closeLearn();
      toast(tx('btnAdded'));
      const o = btn.items.find((x) => String(x.id) === learned);
      if (o) editBtn(o);
    } else if (!(Number(m.learn) > 0) && Date.now() - lr.since > 3000) {
      closeLearn();
      toast(tx('btnNotFound'), true);
    }
  }

  function renderBtns() {
    if (!root) return;
    const list = root.querySelector('.ble-btn-list');
    if (!list) return;
    const live = !!(A && A.live());
    root.querySelector('.ble-btn-net').hidden = live;
    const add = root.querySelector('.ble-btn-add');
    add.disabled = !live || btn.items.length >= btn.max;
    list.textContent = '';
    for (const o of btn.items) {
      const li = el('li');
      const b = el('button', 'ble-btn-row');
      b.type = 'button';
      b.appendChild(el('b', null, o.name || '?'));
      b.appendChild(el('small', null, '2×: ' + fnName(o.fn2) + '   ⏱: ' + fnName(o.fn3)));
      const mv = Number(o.batt) || 0;
      if (mv > 0) {
        const bt = el('small', mv < 2400 ? 'low' : null, '🔋 ' + (mv / 1000).toFixed(2) + ' V' + (mv < 2400 ? ' - ' + tx('battLow') : ''));
        b.appendChild(bt);
      }
      b.appendChild(el('span', 'chev', '›'));
      b.addEventListener('click', () => editBtn(o));
      li.appendChild(b);
      list.appendChild(li);
    }
  }

  // Modal oyna (index.html'dagi .modal uslubi bilan).
  function modal(build) {
    const m = el('div', 'modal');
    const card = el('div', 'modal-card sheet ble-modal');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    m.appendChild(card);
    build(card, () => m.remove());
    document.body.appendChild(m);
    return m;
  }
  function rowBtns(card, list) {
    const row = el('div', 'row');
    for (const [text, cls, fn] of list) {
      const b = el('button', 'btn ' + cls, text);
      b.type = 'button';
      b.addEventListener('click', fn);
      row.appendChild(b);
    }
    card.appendChild(row);
  }

  function startLearn() {
    if (!A || !A.live()) { toast(tx('btnNeedNet'), true); return; }
    if (btn.items.length >= btn.max) { toast(tx('btnMax', btn.max), true); return; }
    if (!btnSend('BleBtnLearn')) { toast(tx('btnNeedNet'), true); return; }
    const lr = { since: Date.now(), m: null, timer: null };
    btn.learn = lr;
    lr.m = modal((card, done) => {
      card.appendChild(el('h3', null, tx('btnAdd')));
      card.appendChild(el('p', null, tx('btnLearn')));
      const left = el('p', 'ble-left', '60 s');
      card.appendChild(left);
      rowBtns(card, [[tx('cancel'), 'ghost', () => { btnSend('BleBtnCancel'); closeLearn(); }]]);
      lr.timer = setInterval(() => {
        if (btn.learn !== lr) { clearInterval(lr.timer); return; }
        const passed = Math.floor((Date.now() - lr.since) / 1000);
        const l = Math.max(0, 60 - passed);
        left.textContent = l + ' s';
        if (l === 0) {
          btnSend('BleBtnList');  // blok "learn":0 qaytaradi -> "topilmadi"
          if (passed > 66) { closeLearn(); toast(tx('btnNotFound'), true); }
        }
      }, 1000);
      lr.done = done;
    });
  }
  function closeLearn() {
    const lr = btn.learn;
    btn.learn = null;
    if (!lr) return;
    clearInterval(lr.timer);
    if (lr.m) lr.m.remove();
  }

  // UTF-8 da 19 baytdan oshmasin (blokdagi joy).
  function fitName(s) {
    s = String(s || '').trim();
    while (enc.encode(s).length > 19) s = s.slice(0, -1);
    return s;
  }

  function fnSelect(label, val) {
    const wrap = el('label', 'ble-field');
    wrap.appendChild(el('span', null, label));
    const sel = el('select');
    for (const f of FNS) {
      const o = el('option', null, f[1 + li()]);
      o.value = f[0];
      if (f[0] === (val || '')) o.selected = true;
      sel.appendChild(o);
    }
    wrap.appendChild(sel);
    return [wrap, sel];
  }

  function editBtn(o) {
    const id = String(o.id || '');
    modal((card, done) => {
      card.appendChild(el('h3', null, tx('btn') + ' ' + id));
      const nl = el('label', 'ble-field');
      nl.appendChild(el('span', null, tx('btnName')));
      const name = el('input');
      name.value = o.name || '';
      name.maxLength = 19;
      name.autocomplete = 'off';
      nl.appendChild(name);
      card.appendChild(nl);
      const [w2, s2] = fnSelect(tx('btn2'), o.fn2);
      const [w3, s3] = fnSelect(tx('btn3'), o.fn3);
      card.append(w2, w3);
      rowBtns(card, [
        [tx('cancel'), 'ghost', done],
        [tx('save'), 'primary', () => {
          const m = { id, fn2: s2.value, fn3: s3.value };
          const nm = fitName(name.value);
          if (nm) m.name = nm;
          if (btnSend('BleBtnSet', m)) { toast(tx('sent')); done(); } else toast(tx('btnNeedNet'), true);
        }],
      ]);
      const del = el('button', 'btn ghost ble-del', tx('del'));
      del.type = 'button';
      del.addEventListener('click', async () => {
        done();  // tasdiqlash oynasi shu oyna ostida qolmasin
        if (!(await A.confirm(tx('btnDelAsk')))) return;
        if (!btnSend('BleBtnDel', { id })) toast(tx('btnNeedNet'), true);
      });
      card.appendChild(del);
    });
  }

  window.WMBle = {
    init(api) { A = api; },
    trySend, onMessage, onCarState, carChanged, forget, linked, offlineOk, open, close,
    available: CAN,
    // Sinov uchun (brauzerda soxta plagin bilan).
    _t: { hmac, hex, unhex, load, L },
  };
})();

// Yo'l tarixi va geozonalar (2026-12-15) - iPhone veb-ilovasi va Android (WebView) uchun bitta kod.
// Xarita: OpenStreetMap plitkalari canvas'da (tashqi kutubxonasiz) - surish, ikki barmoq bilan
// kattalashtirish, chiziq (yo'l), doira (hudud), nuqta (mashina).
// Ulash: WMGeo.init({ send(obj)->bool, lang()->'uz'|'ru'|'en', carLoc()->{lat,lon}|null,
//   toast(text, isErr), confirm(text)->Promise<bool> }); WMGeo.openTrack(el) / WMGeo.openZones(el);
//   WMGeo.openDrive(el) (probeg, tezlik, moy); server xabarlari: WMGeo.onMessage(msg) ('track', 'zones', 'drive', 'location').
'use strict';
(function () {
  const TXT = {
    today: ['Bugun', 'Сегодня', 'Today'],
    yesterday: ['Kecha', 'Вчера', 'Yesterday'],
    loading: ['Yuklanmoqda…', 'Загрузка…', 'Loading…'],
    noTrips: ["Bu kunda yurish yo'q", 'В этот день поездок нет', 'No trips on this day'],
    total: ['Jami {0} km · {1} ta sayohat', 'Всего {0} км · поездок: {1}', 'Total {0} km · {1} trips'],
    all: ["Hammasini ko'rsatish", 'Показать все', 'Show all'],
    maxSpd: ['eng tez {0} km/soat', 'макс. {0} км/ч', 'max {0} km/h'],
    km: ['{0} km', '{0} км', '{0} km'],
    m: ['{0} m', '{0} м', '{0} m'],
    min: ['{0} daq', '{0} мин', '{0} min'],
    noServer: ["Server bilan aloqa yo'q", 'Нет связи с сервером', 'No connection to the server'],
    trackNote: ["Yo'l dvigatel ishlaganda yoziladi (GPS moduli bor bloklarda). 30 kun saqlanadi.",
      'Маршрут записывается при работающем двигателе (блоки с GPS-модулем). Хранится 30 дней.',
      'The route is recorded while the engine runs (units with a GPS module). Kept for 30 days.'],
    zoneAdd: ["+ Hudud qo'shish", '+ Добавить зону', '+ Add zone'],
    zoneNone: ["Hali hudud yo'q. Masalan, uyingiz atrofini qo'shing - mashina undan chiqsa telefonga xabar keladi.",
      'Зон пока нет. Например, добавьте район дома - если машина его покинет, придёт уведомление.',
      'No zones yet. For example, add the area around your home - you will be notified when the car leaves it.'],
    zoneName: ['Nomi', 'Название', 'Name'],
    zoneDefName: ['Uy', 'Дом', 'Home'],
    zoneRadius: ['Radius: {0}', 'Радиус: {0}', 'Radius: {0}'],
    zoneOut: ['Chiqqanda xabar berish', 'Сообщать при выезде', 'Notify when the car leaves'],
    zoneIn: ['Kirganda xabar berish', 'Сообщать при въезде', 'Notify when the car enters'],
    zoneHint: ["Xaritani suring: hudud markazi - o'rtadagi nuqta", 'Двигайте карту: центр зоны - точка посередине',
      'Drag the map: the zone center is the dot in the middle'],
    shapeCircle: ['Doira', 'Круг', 'Circle'],
    shapePoly: ["Qo'lda chizish", 'Нарисовать', 'Draw by hand'],
    polyHint: ["Burchak nuqtalarini barmoq bilan suring. Oq nuqtani sursangiz yangi burchak qo'shiladi. Burchakni bosib tanlang - keyin o'chirish mumkin.",
      'Перетаскивайте углы пальцем. Потяните белую точку - добавится новый угол. Нажмите на угол, чтобы выбрать и удалить его.',
      'Drag the corners with your finger. Drag a white dot to add a corner. Tap a corner to select it, then you can delete it.'],
    polyDel: ["Tanlangan burchakni o'chirish", 'Удалить выбранный угол', 'Delete the selected corner'],
    polyReset: ["Xarita o'rtasida qaytadan", 'Заново в центре карты', 'Start over in the map center'],
    polyShape: ['{0} burchak', '{0} углов', '{0} corners'],
    polyMax: ["Ko'pi bilan {0} ta burchak", 'Не более {0} углов', 'At most {0} corners'],
    killOut: ['Chiqsa M KILL yoqilsin', 'При выезде включить M KILL', 'Turn M KILL on when the car leaves'],
    killIn: ["Kirsa M KILL o'chirilsin", 'При въезде выключить M KILL', 'Turn M KILL off when the car enters'],
    killNote: ["M KILL faqat mashina to'xtaganda (5 km/soatdan sekin) yoqiladi - yurib ketayotganda dvigatel o'chmaydi. Bosh ekrandagi MatorBlock tugmasi bilan o'chiriladi. Yangi dasturli S3 bloklarda ishlaydi.",
      'M KILL включается только когда машина остановится (медленнее 5 км/ч) - на ходу двигатель не заглохнет. Выключается кнопкой MatorBlock на главном экране. Работает на S3-блоках с новой прошивкой.',
      'M KILL turns on only once the car stops (below 5 km/h) - the engine is never cut while driving. Turn it off with the MatorBlock button on the home screen. Works on S3 units with the new firmware.'],
    killTag: ['M KILL', 'M KILL', 'M KILL'],
    save: ['Saqlash', 'Сохранить', 'Save'],
    cancel: ['Bekor qilish', 'Отмена', 'Cancel'],
    edit: ["O'zgartirish", 'Изменить', 'Edit'],
    del: ["O'chirish", 'Удалить', 'Delete'],
    delAsk: ["«{0}» hududi o'chirilsinmi?", 'Удалить зону «{0}»?', 'Delete the zone «{0}»?'],
    saved: ['Saqlandi', 'Сохранено', 'Saved'],
    saveFail: ['Saqlanmadi', 'Не сохранено', 'Not saved'],
    saveOld: ["Saqlanmadi: serverda qo'lda chizilgan hudud yo'q (server yangilanishi kerak)", 'Не сохранено: сервер не поддерживает нарисованные зоны (нужно обновить сервер)', 'Not saved: the server does not support drawn zones (it needs an update)'],
    inside: ['mashina hozir ichida', 'машина сейчас внутри', 'the car is inside now'],
    outside: ['mashina hozir tashqarida', 'машина сейчас снаружи', 'the car is outside now'],
    zoneMax: ["Ko'pi bilan {0} ta hudud", 'Не более {0} зон', 'At most {0} zones'],
    nameNeeded: ['Nomini yozing', 'Введите название', 'Enter a name'],
    notifyOut: ['chiqqanda', 'при выезде', 'on exit'],
    notifyIn: ['kirganda', 'при въезде', 'on entry'],
    notifyNone: ["xabar o'chiq", 'уведомления выкл.', 'notifications off'],
    zoneNote: ["Xabar mashina GPS joyi bo'yicha keladi (GPS moduli bor bloklarda).",
      'Уведомления работают по GPS машины (блоки с GPS-модулем).',
      'Notifications use the car GPS position (units with a GPS module).'],
    odoTitle: ['Probeg', 'Пробег', 'Odometer'],
    odoUnset: ['GPS bo\'yicha jami yurilgan', 'Всего пройдено по GPS', 'Total driven by GPS'],
    odoSet: ['Odometrni to\'g\'rilash', 'Исправить одометр', 'Correct the odometer'],
    odoAsk: ['Mashina panelidagi probegni kiriting (km)', 'Введите пробег с панели машины (км)', 'Enter the odometer value from the dashboard (km)'],
    odoHint: ['Odometr kiritilmagan - mashina panelidagi qiymatni kiriting, keyin GPS bo\'yicha qo\'shilib boradi.',
      'Одометр не задан - введите значение с панели машины, дальше пробег будет прибавляться по GPS.',
      'Odometer not set - enter the dashboard value, then GPS distance is added to it.'],
    stToday: ['Bugun', 'Сегодня', 'Today'],
    st7: ['Oxirgi 7 kun', 'Последние 7 дней', 'Last 7 days'],
    stMonth: ['Shu oy', 'Этот месяц', 'This month'],
    stPrevMonth: ['O\'tgan oy', 'Прошлый месяц', 'Last month'],
    days14: ['Oxirgi 14 kun (km)', 'Последние 14 дней (км)', 'Last 14 days (km)'],
    months: ['Oylar bo\'yicha', 'По месяцам', 'By month'],
    spdTitle: ['Tezlik ogohlantirishi', 'Превышение скорости', 'Speed alert'],
    spdOn: ['Tezlik oshsa xabar berish', 'Сообщать о превышении', 'Notify when speeding'],
    spdLimit: ['Chegara: {0} km/soat', 'Порог: {0} км/ч', 'Limit: {0} km/h'],
    spdNote: ['Xabar 10 daqiqada ko\'pi bilan bir marta keladi, taxminan 30 soniya kechikib.',
      'Уведомление не чаще раза в 10 минут, с задержкой около 30 секунд.',
      'At most one notification per 10 minutes, about 30 seconds delayed.'],
    svcTitle: ['Moy almashtirish', 'Замена масла', 'Oil change'],
    svcOn: ['Eslatib turish', 'Напоминать', 'Remind me'],
    svcEvery: ['Har necha km da', 'Каждые сколько км', 'Every how many km'],
    svcSince: ['Oxirgi almashtirishdan beri yurilgan (km)', 'Пройдено после последней замены (км)', 'Driven since the last change (km)'],
    svcLeft: ['Keyingisiga {0} qoldi', 'До следующей: {0}', 'Next one in {0}'],
    svcOver: ['Muddati o\'tdi: {0} ortiq yurildi', 'Просрочено на {0}', 'Overdue by {0}'],
    svcDone: ['Moy almashtirildi', 'Масло заменено', 'Oil changed'],
    svcDoneAsk: ['Moy hozir almashtirildimi? Hisob 0 dan boshlanadi.', 'Масло заменено сейчас? Счётчик начнётся с 0.', 'Oil changed just now? The counter restarts from 0.'],
    badNum: ['Son noto\'g\'ri', 'Неверное число', 'Invalid number'],
    tripTitle: ['Trip (kunlik hisoblagich)', 'Трип (суточный счётчик)', 'Trip meter'],
    tripSince: ['{0} dan beri', 'с {0}', 'since {0}'],
    tripNew: ['hali yurilmagan', 'ещё не было поездок', 'no driving yet'],
    tripReset: ['0 ga qaytarish', 'Сбросить', 'Reset'],
    tripResetAsk: ['{0} 0 ga qaytarilsinmi?', 'Сбросить {0}?', 'Reset {0}?'],
    driveNote: ['Probeg GPS bo\'yicha hisoblanadi (GPS moduli bor bloklarda) va mashina panelidagidan biroz farq qilishi mumkin.',
      'Пробег считается по GPS (блоки с GPS-модулем) и может немного отличаться от панели машины.',
      'Distance is counted by GPS (units with a GPS module) and may differ slightly from the dashboard.'],
  };
  const ZONES_MAX = 10;
  let host = null;

  function li() {
    const l = host && host.lang ? host.lang() : 'uz';
    return l === 'ru' ? 1 : l === 'en' ? 2 : 0;
  }
  function L(key, ...args) {
    const row = TXT[key];
    let s = row ? row[li()] : key;
    args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
    return s;
  }
  function locale() { return ['uz-UZ', 'ru-RU', 'en-US'][li()]; }
  // O'zbekcha sana: ko'p brauzerlarda uz-UZ oy nomlari yo'q ("M12" chiqadi) - o'zimiz yozamiz.
  const UZ_MON = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const UZ_WD = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
  function fmtDay(day) {  // 'YYYY-MM-DD' -> '13-dekabr, shanba'
    const d = new Date(day + 'T12:00:00');
    if (li() === 0) return d.getDate() + '-' + UZ_MON[d.getMonth()] + ', ' + UZ_WD[d.getDay()];
    return d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'long' });
  }
  function fmtMonth(ym) {  // 'YYYY-MM' -> 'dekabr 2026'
    const d = new Date(ym + '-15T12:00:00');
    if (li() === 0) return UZ_MON[d.getMonth()] + ' ' + d.getFullYear();
    return d.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  }
  function fmtStamp(ms) {  // '15-dekabr 14:05'
    const d = new Date(ms);
    const hm = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    if (li() === 0) return d.getDate() + '-' + UZ_MON[d.getMonth()] + ' ' + hm;
    return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) + ' ' + hm;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function fmtDist(m) {
    if (m < 1000) return L('m', Math.round(m));
    const km = m / 1000;
    return L('km', km < 10 ? km.toFixed(1) : Math.round(km));
  }
  function fmtHM(tSec) {
    return new Date(tSec * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  }
  function distM(la1, lo1, la2, lo2) {
    const dy = (la2 - la1) * 110540;
    const dx = (lo2 - lo1) * 111320 * Math.cos(((la1 + la2) / 2) * Math.PI / 180);
    return Math.sqrt(dx * dx + dy * dy);
  }

  // ---------------- CSS ----------------
  function injectCss() {
    if (document.getElementById('wmg-style')) return;
    const s = document.createElement('style');
    s.id = 'wmg-style';
    s.textContent = `
.wmg{display:flex;flex-direction:column;gap:10px}
.wmg-map{position:relative;height:52vh;min-height:260px;border-radius:12px;overflow:hidden;background:#dfe6ee;touch-action:none;user-select:none;-webkit-user-select:none}
.wmg-map canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.wmg-ctl{position:absolute;top:8px;right:8px;display:flex;flex-direction:column;gap:6px}
.wmg-ctl button{width:38px;height:38px;border-radius:10px;border:0;background:rgba(255,255,255,.92);color:#152033;font-size:22px;line-height:1;box-shadow:0 1px 4px rgba(0,0,0,.25);cursor:pointer}
.wmg-attr{position:absolute;right:4px;bottom:2px;font-size:10px;color:#333;background:rgba(255,255,255,.75);padding:0 4px;border-radius:4px}
.wmg-attr a{color:inherit}
.wmg-msg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:rgba(255,255,255,.92);color:#152033;padding:8px 14px;border-radius:10px;font-size:14px;text-align:center;max-width:80%}
.wmg-days{display:flex;align-items:center;gap:8px}
.wmg-days button{flex:0 0 46px;height:42px;border-radius:10px;border:0;background:var(--btn,#e8eef7);color:var(--btn-fg,#152033);font-size:22px;cursor:pointer}
.wmg-days button:disabled{opacity:.35}
.wmg-day{flex:1;text-align:center;font-weight:600;font-size:16px}
.wmg-sum{color:inherit;opacity:.85;font-size:14px;text-align:center;font-weight:600}
.wmg-list{display:flex;flex-direction:column;gap:8px}
.wmg-item{background:var(--card,#fff);border:1px solid var(--line,#d9e0ea);border-radius:12px;padding:10px 12px;cursor:pointer}
.wmg-item.sel{border-color:#1c4585;box-shadow:0 0 0 2px #1c4585 inset}
.wmg-item .t{font-weight:600}
.wmg-item .s{color:var(--muted,#5d6b80);font-size:13px}
.wmg-row{display:flex;gap:8px;margin-top:8px}
.wmg-btn{flex:1;min-height:42px;border-radius:10px;border:0;background:var(--btn,#e8eef7);color:var(--btn-fg,#152033);font-size:15px;cursor:pointer;padding:0 10px}
.wmg-btn.pri{background:#1c4585;color:#fff;font-weight:600}
.wmg-btn.dan{color:var(--danger,#c62828)}
.wmg-btn:disabled{opacity:.45;cursor:default}
.wmg-note{color:inherit;opacity:.8;font-size:13px}
.wmg-item .wmg-note,.wmg-form .wmg-note{color:var(--muted,#5d6b80);opacity:1}
.wmg-form{display:flex;flex-direction:column;gap:10px;background:var(--card,#fff);border:1px solid var(--line,#d9e0ea);border-radius:12px;padding:12px}
.wmg-form input[type=text]{font-size:16px;padding:10px;border-radius:10px;border:1px solid var(--line,#d9e0ea);background:#fff;color:#152033}
.wmg-form input[type=range]{width:100%}
.wmg-form label.ck{display:flex;align-items:center;gap:10px;font-size:15px}
.wmg-form label.ck input{width:22px;height:22px}
.wmg-form input[type=number]{font-size:16px;padding:10px;border-radius:10px;border:1px solid var(--line,#d9e0ea);background:#fff;color:#152033;width:100%;box-sizing:border-box}
.wmg-form h3{margin:0;font-size:16px}
.wmg-big{font-size:34px;font-weight:700;text-align:center;letter-spacing:.5px}
.wmg-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.wmg-stat{background:var(--card,#fff);border:1px solid var(--line,#d9e0ea);border-radius:12px;padding:10px;text-align:center}
.wmg-stat .v{font-size:20px;font-weight:700}
.wmg-stat .k{font-size:12px;color:var(--muted,#5d6b80)}
.wmg-bars{display:flex;align-items:flex-end;gap:3px;height:130px}
.wmg-bar{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:9px;color:var(--muted,#5d6b80)}
.wmg-bar i{display:block;width:100%;background:#1c4585;border-radius:3px 3px 0 0;min-height:1px}
.wmg-bar.today i{background:#ff8817}
.wmg-bar b{font-weight:600;white-space:nowrap}
.wmg-prog{height:10px;background:var(--line,#d9e0ea);border-radius:5px;overflow:hidden}
.wmg-prog i{display:block;height:100%;background:#2e7d32}
.wmg-prog.over i{background:#c62828}
.wmg-mrow{display:flex;justify-content:space-between;font-size:15px;padding:4px 0;border-bottom:1px solid var(--line,#d9e0ea)}
.wmg-mrow:last-child{border-bottom:0}
.wmg-trip{display:flex;align-items:center;gap:10px;padding:4px 0;border-bottom:1px solid var(--line,#d9e0ea)}
.wmg-trip:last-child{border-bottom:0}
.wmg-trip>div{flex:1;min-width:0}
.wmg-trip .t{font-size:18px;font-weight:700}
.wmg-trip .wmg-btn{flex:0 0 auto}
`;
    document.head.appendChild(s);
  }

  // ---------------- Xarita (canvas + OSM plitkalari) ----------------
  const TILE = 256;
  const tiles = new Map();  // 'z/x/y' -> {img, ok, fail}
  function lon2x(lon, W) { return (lon + 180) / 360 * W; }
  function lat2y(lat, W) {
    const r = Math.max(Math.min(lat, 85.05), -85.05) * Math.PI / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * W;
  }
  function x2lon(x, W) { return x / W * 360 - 180; }
  function y2lat(y, W) { const n = Math.PI - 2 * Math.PI * y / W; return 180 / Math.PI * Math.atan(Math.sinh(n)); }

  function WMap(box, opts) {
    opts = opts || {};
    box.classList.add('wmg-map');
    const cv = el('canvas');
    box.appendChild(cv);
    const ctx = cv.getContext('2d');
    const ctl = el('div', 'wmg-ctl');
    const bPlus = el('button', '', '+');
    const bMinus = el('button', '', '−');
    bPlus.type = bMinus.type = 'button';
    ctl.append(bPlus, bMinus);
    box.appendChild(ctl);
    const attr = el('div', 'wmg-attr');
    const a = el('a', '', '© OpenStreetMap');
    a.href = 'https://www.openstreetmap.org/copyright';
    a.target = '_blank';
    a.rel = 'noopener';
    attr.appendChild(a);
    box.appendChild(attr);
    const msgEl = el('div', 'wmg-msg');
    msgEl.hidden = true;
    box.appendChild(msgEl);

    const st = { lat: 41.3, lon: 69.25, z: 12, layers: { lines: [], circles: [], markers: [], polys: [] }, cross: false, handles: [] };
    let hcb = {};
    let hdrag = null;
    let raf = 0;
    const self = {};

    function size() { return { w: box.clientWidth || 300, h: box.clientHeight || 300 }; }
    function W() { return TILE * Math.pow(2, st.z); }
    function center() { const w = W(); return { x: lon2x(st.lon, w), y: lat2y(st.lat, w) }; }
    function setCenterXY(x, y) {
      const w = W();
      st.lon = x2lon(((x % w) + w) % w, w);
      st.lat = y2lat(Math.max(0, Math.min(w, y)), w);
    }
    function project(lat, lon) {
      const w = W(), c = center(), s = size();
      return { x: lon2x(lon, w) - c.x + s.w / 2, y: lat2y(lat, w) - c.y + s.h / 2 };
    }
    function unproject(sx, sy) {
      const w = W(), c = center(), s = size();
      return { lat: y2lat(c.y + sy - s.h / 2, w), lon: x2lon(c.x + sx - s.w / 2, w) };
    }
    function zoomAt(newZ, sx, sy) {
      newZ = Math.max(2, Math.min(19, newZ));
      const g = unproject(sx, sy);
      st.z = newZ;
      const w = W(), s = size();
      setCenterXY(lon2x(g.lon, w) - (sx - s.w / 2), lat2y(g.lat, w) - (sy - s.h / 2));
      changed();
    }
    function changed() {
      if (opts.onMove) opts.onMove(self);
      redraw();
    }
    function tile(z, x, y) {
      const k = z + '/' + x + '/' + y;
      let t = tiles.get(k);
      if (!t) {
        if (tiles.size > 400) tiles.delete(tiles.keys().next().value);
        t = { img: new Image(), ok: false, fail: false };
        t.img.onload = () => { t.ok = true; redraw(); };
        t.img.onerror = () => { t.fail = true; };
        t.img.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
        tiles.set(k, t);
      }
      return t;
    }
    function drawTiles(w, h) {
      const zi = Math.max(0, Math.min(19, Math.round(st.z)));
      const n = Math.pow(2, zi);
      const ts = TILE * Math.pow(2, st.z - zi);
      const c = center();
      const x0 = Math.floor((c.x - w / 2) / ts), x1 = Math.floor((c.x + w / 2) / ts);
      const y0 = Math.max(0, Math.floor((c.y - h / 2) / ts)), y1 = Math.min(n - 1, Math.floor((c.y + h / 2) / ts));
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          const wx = ((tx % n) + n) % n;
          const sx = tx * ts - c.x + w / 2, sy = ty * ts - c.y + h / 2;
          const t = tile(zi, wx, ty);
          if (t.ok) {
            ctx.drawImage(t.img, sx, sy, ts + 0.5, ts + 0.5);
          } else if (zi > 0) {  // ota plitka (kichikroq masshtab) - vaqtincha
            const p = tiles.get((zi - 1) + '/' + (wx >> 1) + '/' + (ty >> 1));
            if (p && p.ok) ctx.drawImage(p.img, (wx & 1) * 128, (ty & 1) * 128, 128, 128, sx, sy, ts + 0.5, ts + 0.5);
          }
        }
      }
    }
    function draw() {
      raf = 0;
      const { w, h } = size();
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#dfe6ee';
      ctx.fillRect(0, 0, w, h);
      drawTiles(w, h);
      const L_ = st.layers;
      const mpp = 156543.03392 * Math.cos(st.lat * Math.PI / 180) / Math.pow(2, st.z);
      for (const c of L_.circles) {
        const p = project(c.lat, c.lon);
        const r = c.r / mpp;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(r, 2), 0, Math.PI * 2);
        ctx.fillStyle = c.fill || 'rgba(47,114,201,.15)';
        ctx.fill();
        ctx.lineWidth = c.width || 2;
        ctx.strokeStyle = c.color || '#2f72c9';
        if (c.dash) ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (c.label) label(c.label, p.x, p.y - r - 6, c.color || '#2f72c9');
      }
      for (const pg of L_.polys || []) {
        if (!pg.pts || pg.pts.length < 2) continue;
        ctx.beginPath();
        let top = null;
        pg.pts.forEach((q, i) => {
          const p = project(q[0], q[1]);
          if (!top || p.y < top.y) top = p;
          if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.fillStyle = pg.fill || 'rgba(47,114,201,.15)';
        ctx.fill();
        ctx.lineWidth = pg.width || 2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = pg.color || '#2f72c9';
        if (pg.dash) ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (pg.label) label(pg.label, top.x, top.y - 8, pg.color || '#2f72c9');
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ln of L_.lines) {
        const pts = ln.pts;
        if (!pts || pts.length < 2) continue;
        ctx.globalAlpha = ln.alpha === undefined ? 1 : ln.alpha;
        // tagi oq hoshiya - har qanday xaritada ko'rinsin
        ctx.lineWidth = (ln.width || 4) + 3;
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath();
        pts.forEach((q, i) => { const p = project(q[0], q[1]); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
        ctx.stroke();
        ctx.lineWidth = ln.width || 4;
        let prev = project(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          const p = project(pts[i][0], pts[i][1]);
          ctx.strokeStyle = ln.colorAt ? ln.colorAt(i) : (ln.color || '#2f72c9');
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          prev = p;
        }
        ctx.globalAlpha = 1;
      }
      for (const m of L_.markers) {
        const p = project(m.lat, m.lon);
        ctx.beginPath();
        ctx.arc(p.x, p.y, m.size || 8, 0, Math.PI * 2);
        ctx.fillStyle = m.color || '#ff8817';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        if (m.text) {
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(m.text, p.x, p.y + 0.5);
        }
        if (m.label) label(m.label, p.x, p.y - (m.size || 8) - 8, '#152033');
      }
      for (const hd of st.handles) {
        const p = project(hd.lat, hd.lon);
        ctx.beginPath();
        if (hd.kind === 'm') {
          ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#fff';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#ff8817';
          ctx.stroke();
          ctx.fillStyle = '#ff8817';
          ctx.fillRect(p.x - 3.5, p.y - 1, 7, 2);
          ctx.fillRect(p.x - 1, p.y - 3.5, 2, 7);
        } else {
          ctx.arc(p.x, p.y, hd.sel ? 12 : 10, 0, Math.PI * 2);
          ctx.fillStyle = hd.sel ? '#c62828' : '#ff8817';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
      }
      if (st.cross) {
        const x = w / 2, y = h / 2;
        ctx.strokeStyle = '#c62828';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 12, y); ctx.lineTo(x - 4, y); ctx.moveTo(x + 4, y); ctx.lineTo(x + 12, y);
        ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 12);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#c62828';
        ctx.fill();
      }
    }
    function label(text, x, y, color) {
      ctx.font = '600 12px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.fillRect(x - tw / 2 - 4, y - 16, tw + 8, 17);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    }
    function redraw() { if (!raf) raf = requestAnimationFrame(draw); }

    // ---- surish / kattalashtirish ----
    const ptrs = new Map();
    let pinch = null;
    function rel(e) { const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function hitHandle(p) {
      let best = -1, bd = 26;
      st.handles.forEach((hd, i) => {
        const q = project(hd.lat, hd.lon);
        const d = Math.hypot(q.x - p.x, q.y - p.y) + (hd.kind === 'm' ? 6 : 0);  // burchak ustun
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    }
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const p = rel(e);
      if (!ptrs.size && !hdrag && st.handles.length) {
        const i = hitHandle(p);
        if (i >= 0) { hdrag = { id: e.pointerId, i, x: p.x, y: p.y, moved: false }; return; }
      }
      if (hdrag) {  // ikkinchi barmoq - kattalashtirish
        ptrs.set(hdrag.id, { x: hdrag.x, y: hdrag.y });
        if (hdrag.moved && hcb.end) hcb.end(hdrag.i);
        hdrag = null;
      }
      ptrs.set(e.pointerId, p);
      pinch = null;
    });
    cv.addEventListener('pointermove', (e) => {
      if (hdrag && e.pointerId === hdrag.id) {
        const p = rel(e);
        if (!hdrag.moved) {
          if (Math.hypot(p.x - hdrag.x, p.y - hdrag.y) < 5) return;
          hdrag.moved = true;
          if (hcb.begin) { const j = hcb.begin(hdrag.i); if (typeof j === 'number') hdrag.i = j; }
        }
        if (hcb.drag) hcb.drag(hdrag.i, unproject(p.x, p.y));
        return;
      }
      if (!ptrs.has(e.pointerId)) return;
      const p = rel(e);
      if (ptrs.size === 1) {
        const o = ptrs.get(e.pointerId);
        const c = center();
        setCenterXY(c.x - (p.x - o.x), c.y - (p.y - o.y));
        ptrs.set(e.pointerId, p);
        changed();
      } else if (ptrs.size === 2) {
        ptrs.set(e.pointerId, p);
        const [a1, a2] = [...ptrs.values()];
        const d = Math.hypot(a1.x - a2.x, a1.y - a2.y);
        const mx = (a1.x + a2.x) / 2, my = (a1.y + a2.y) / 2;
        if (pinch && pinch.d > 0) {
          // o'rtasi ham suriladi
          const c = center();
          setCenterXY(c.x - (mx - pinch.mx), c.y - (my - pinch.my));
          zoomAt(st.z + Math.log2(d / pinch.d), mx, my);
        }
        pinch = { d, mx, my };
      }
    });
    const up = (e) => {
      if (hdrag && e.pointerId === hdrag.id) {
        const h = hdrag;
        hdrag = null;
        if (!h.moved) { if (hcb.tap) hcb.tap(h.i); } else if (hcb.end) hcb.end(h.i);
        return;
      }
      ptrs.delete(e.pointerId);
      pinch = null;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = rel(e);
      zoomAt(st.z - e.deltaY * 0.0025, p.x, p.y);
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => { const p = rel(e); zoomAt(Math.round(st.z) + 1, p.x, p.y); });
    bPlus.onclick = () => { const s = size(); zoomAt(Math.round(st.z) + 1, s.w / 2, s.h / 2); };
    bMinus.onclick = () => { const s = size(); zoomAt(Math.round(st.z) - 1, s.w / 2, s.h / 2); };
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(box);
    window.addEventListener('resize', redraw);

    self.setView = (lat, lon, z) => { st.lat = lat; st.lon = lon; if (z) st.z = z; changed(); };
    self.center = () => ({ lat: st.lat, lon: st.lon });
    self.zoom = () => st.z;
    self.set = (layers) => { st.layers = { lines: [], circles: [], markers: [], polys: [], ...layers }; redraw(); };
    // Suriladigan nuqtalar: [{lat, lon, kind: 'v'|'m', sel}], cb {begin(i)->i, drag(i, {lat,lon}), end(i), tap(i)}.
    self.handles = (list, cb) => { st.handles = list || []; if (cb) hcb = cb; if (!st.handles.length) hdrag = null; redraw(); };
    self.cross = (on) => { st.cross = !!on; redraw(); };
    self.message = (text) => { msgEl.textContent = text || ''; msgEl.hidden = !text; };
    self.addButton = (text, fn) => { const b = el('button', '', text); b.type = 'button'; b.onclick = fn; ctl.appendChild(b); return b; };
    // Nuqtalar (va doiralar) ekranga sig'adigan masshtab.
    self.fit = (pts, maxZ) => {
      if (!pts.length) return;
      let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
      for (const p of pts) {
        la0 = Math.min(la0, p[0]); la1 = Math.max(la1, p[0]);
        lo0 = Math.min(lo0, p[1]); lo1 = Math.max(lo1, p[1]);
      }
      const s = size(), pad = 36;
      let z = maxZ || 17;
      for (; z > 2; z -= 0.25) {
        const w = TILE * Math.pow(2, z);
        if (lon2x(lo1, w) - lon2x(lo0, w) <= s.w - 2 * pad && lat2y(la0, w) - lat2y(la1, w) <= s.h - 2 * pad) break;
      }
      st.z = z;
      const w = W();
      setCenterXY((lon2x(lo0, w) + lon2x(lo1, w)) / 2, (lat2y(la0, w) + lat2y(la1, w)) / 2);
      changed();
    };
    redraw();
    return self;
  }

  // Doira chegarasidagi nuqtalar (fit uchun).
  function circleBox(lat, lon, r) {
    const dLat = r / 110540, dLon = r / (111320 * Math.cos(lat * Math.PI / 180));
    return [[lat - dLat, lon - dLon], [lat + dLat, lon + dLon]];
  }

  // ---------------- Yo'l tarixi ----------------
  const trk = { root: null, map: null, data: null, sel: -1, date: null, waiting: false };

  function spdColor(s) {
    if (s >= 90) return '#d32f2f';
    if (s >= 60) return '#f57c00';
    return '#2e7d32';
  }

  function openTrack(container) {
    injectCss();
    closeAll();
    container.textContent = '';
    const root = el('div', 'wmg');
    const days = el('div', 'wmg-days');
    const prev = el('button', '', '‹');
    const next = el('button', '', '›');
    prev.type = next.type = 'button';
    const day = el('div', 'wmg-day', L('loading'));
    days.append(prev, day, next);
    const mapBox = el('div');
    const sum = el('div', 'wmg-sum');
    const list = el('div', 'wmg-list');
    const note = el('div', 'wmg-note', L('trackNote'));
    root.append(days, mapBox, sum, list, note);
    container.appendChild(root);
    trk.root = root;
    trk.ui = { prev, next, day, sum, list };
    trk.map = WMap(mapBox);
    trk.data = null;
    trk.sel = -1;
    const car = host.carLoc && host.carLoc();
    if (car) trk.map.setView(car.lat, car.lon, 14);
    prev.onclick = () => stepDay(-1);
    next.onclick = () => stepDay(1);
    requestDay(null);
  }

  function requestDay(date) {
    trk.waiting = true;
    trk.ui.day.textContent = L('loading');
    trk.map.message(L('loading'));
    if (!host.send({ type: 'track_get', date: date || undefined })) {
      trk.waiting = false;
      trk.map.message(L('noServer'));
      trk.ui.day.textContent = '';
    }
  }

  function dayList() {
    const d = trk.data;
    if (!d) return [];
    const s = new Set(d.days || []);
    if (d.today) s.add(d.today);
    return [...s].sort();
  }

  function stepDay(dir) {
    if (!trk.data || trk.waiting) return;
    const ds = dayList();
    const i = ds.indexOf(trk.data.date);
    const j = i + dir;
    if (j < 0 || j >= ds.length) return;
    requestDay(ds[j]);
  }

  function dayTitle(date, today) {
    if (date === today) return L('today');
    const t = new Date(today + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() - 1);
    if (date === t.toISOString().slice(0, 10)) return L('yesterday');
    return fmtDay(date);
  }

  function onTrack(msg) {
    if (!trk.root || !trk.root.isConnected) return;
    trk.waiting = false;
    trk.data = msg;
    trk.sel = -1;
    const ds = dayList();
    const i = ds.indexOf(msg.date);
    trk.ui.prev.disabled = i <= 0;
    trk.ui.next.disabled = i < 0 || i >= ds.length - 1;
    trk.ui.day.textContent = dayTitle(msg.date, msg.today || msg.date);
    renderTrack(true);
  }

  function renderTrack(fit) {
    const d = trk.data;
    const pts = d.pts || [];
    const trips = d.trips || [];
    const list = trk.ui.list;
    list.textContent = '';
    if (!pts.length) {
      trk.map.set({});
      trk.map.message(L('noTrips'));
      trk.ui.sum.textContent = '';
      return;
    }
    trk.map.message('');
    const km = trips.reduce((a, x) => a + (x.km || 0), 0);
    trk.ui.sum.textContent = L('total', km.toFixed(1), trips.length);
    const lines = [];
    const markers = [];
    trips.forEach((x, k) => {
      const seg = pts.slice(x.i0, x.i1 + 1);
      const ll = seg.map((p) => [p[1], p[2]]);
      const on = trk.sel < 0 || trk.sel === k;
      lines.push({ pts: ll, width: on ? 5 : 3, alpha: on ? 1 : 0.35, colorAt: (i) => spdColor(seg[i][3] || 0) });
      if (on && ll.length) {
        markers.push({ lat: ll[0][0], lon: ll[0][1], color: '#2e7d32', text: 'A', size: 9 });
        markers.push({ lat: ll[ll.length - 1][0], lon: ll[ll.length - 1][1], color: '#c62828', text: 'B', size: 9 });
      }
    });
    trk.map.set({ lines, markers });
    if (fit) {
      const src = trk.sel >= 0 ? pts.slice(trips[trk.sel].i0, trips[trk.sel].i1 + 1) : pts;
      trk.map.fit(src.map((p) => [p[1], p[2]]), 17);
    }
    if (trips.length > 1 && trk.sel >= 0) {
      const all = el('button', 'wmg-btn', L('all'));
      all.type = 'button';
      all.onclick = () => { trk.sel = -1; renderTrack(true); };
      list.appendChild(all);
    }
    trips.forEach((x, k) => {
      const it = el('div', 'wmg-item' + (trk.sel === k ? ' sel' : ''));
      it.appendChild(el('div', 't', `${fmtHM(x.from)} – ${fmtHM(x.to)} · ${L('km', (x.km || 0).toFixed(1))}`));
      const mins = Math.max(1, Math.round((x.to - x.from) / 60));
      it.appendChild(el('div', 's', `${L('min', mins)} · ${L('maxSpd', x.maxSpd || 0)}`));
      it.onclick = () => { trk.sel = trk.sel === k ? -1 : k; renderTrack(true); };
      list.appendChild(it);
    });
  }

  // ---------------- Geozonalar ----------------
  const zn = { root: null, map: null, zones: null, edit: null, saving: false };

  function radiusFromSlider(v) {
    const r = 100 * Math.pow(200, v / 100);
    return r < 1000 ? Math.round(r / 10) * 10 : Math.round(r / 100) * 100;
  }
  function sliderFromRadius(r) { return Math.round(100 * Math.log(Math.max(100, Math.min(20000, r)) / 100) / Math.log(200)); }

  const ZONE_PTS_MAX = 40;
  // Markaz atrofida n burchakli boshlang'ich shakl (r metr).
  function polyAround(lat, lon, r, n) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + i * 2 * Math.PI / n;
      pts.push([lat + Math.sin(a) * r / 110540, lon + Math.cos(a) * r / (111320 * Math.cos(lat * Math.PI / 180))]);
    }
    return pts;
  }
  function polyCenter(pts) {
    return { lat: pts.reduce((s, p) => s + p[0], 0) / pts.length, lon: pts.reduce((s, p) => s + p[1], 0) / pts.length };
  }

  function openZones(container) {
    injectCss();
    closeAll();
    container.textContent = '';
    const root = el('div', 'wmg');
    const mapBox = el('div');
    const body = el('div', 'wmg');
    const note = el('div', 'wmg-note', L('zoneNote'));
    root.append(mapBox, body, note);
    container.appendChild(root);
    zn.root = root;
    zn.body = body;
    zn.edit = null;
    zn.zones = null;
    zn.map = WMap(mapBox, { onMove: () => { if (zn.edit) drawZones(); } });
    zn.map.addButton('◎', () => {
      const c = host.carLoc && host.carLoc();
      if (c) zn.map.setView(c.lat, c.lon, Math.max(zn.map.zoom(), 15));
    });
    const car = host.carLoc && host.carLoc();
    if (car) zn.map.setView(car.lat, car.lon, 14);
    zn.map.message(L('loading'));
    if (!host.send({ type: 'zones_get' })) zn.map.message(L('noServer'));
    renderZones();
  }

  function onZones(msg) {
    if (!zn.root || !zn.root.isConnected) return;
    const first = zn.zones === null;
    zn.zones = Array.isArray(msg.zones) ? msg.zones : [];
    zn.map.message('');
    if (zn.saving) {
      zn.saving = false;
      const exp = zn.expect;
      zn.expect = null;
      // Server javobida saqlangan hudud bo'lmasa (eski server qo'lda chizilganini tashlab yuboradi) - saqlanmadi.
      const got = exp && zn.zones.find((z) => z.name === exp.name && (!exp.poly || Array.isArray(z.pts)));
      if (msg.error) host.toast(L('saveFail'), true);
      else if (exp && !got) host.toast(L(exp.poly ? 'saveOld' : 'saveFail'), true);
      else { host.toast(L('saved')); zn.edit = null; }
    }
    renderZones();
    if (first && !zn.edit) fitZones();
  }

  function fitZones() {
    const pts = [];
    for (const z of zn.zones || []) pts.push(...(z.pts || circleBox(z.lat, z.lon, z.r)));
    const c = host.carLoc && host.carLoc();
    if (c) pts.push([c.lat, c.lon]);
    if (pts.length > 1) zn.map.fit(pts, 16);
    else if (c) zn.map.setView(c.lat, c.lon, 15);
  }

  function drawZones() {
    const circles = [];
    const polys = [];
    const markers = [];
    for (const z of zn.zones || []) {
      if (zn.edit && zn.edit.id === z.id) continue;
      if (z.pts) polys.push({ pts: z.pts, label: z.name });
      else circles.push({ lat: z.lat, lon: z.lon, r: z.r, label: z.name });
    }
    const e = zn.edit;
    const handles = [];
    if (e && e.shape === 'poly' && e.pts) {
      polys.push({ pts: e.pts, color: '#ff8817', fill: 'rgba(255,136,23,.18)', dash: true, label: e.name || '' });
      e.pts.forEach((p, i) => handles.push({ lat: p[0], lon: p[1], kind: 'v', sel: i === e.sel }));
      if (e.pts.length < ZONE_PTS_MAX) {
        e.pts.forEach((p, i) => {
          const q = e.pts[(i + 1) % e.pts.length];
          handles.push({ lat: (p[0] + q[0]) / 2, lon: (p[1] + q[1]) / 2, kind: 'm' });
        });
      }
    } else if (e) {
      const c = zn.map.center();
      circles.push({ lat: c.lat, lon: c.lon, r: e.r, color: '#ff8817', fill: 'rgba(255,136,23,.18)', dash: true, label: e.name || '' });
    }
    const car = host.carLoc && host.carLoc();
    if (car) markers.push({ lat: car.lat, lon: car.lon, color: '#2f72c9', size: 8 });
    zn.map.set({ circles, polys, markers });
    zn.map.handles(handles, polyCb);
    zn.map.cross(!!e && e.shape !== 'poly');
  }

  // Burchaklar: 0..n-1 - burchak, n..2n-1 - qirralar o'rtasi (surilsa yangi burchak bo'ladi).
  const polyCb = {
    begin(i) {
      const e = zn.edit;
      if (!e || e.shape !== 'poly') return i;
      const n = e.pts.length;
      if (i < n) { e.sel = i; return i; }
      const k = i - n;
      const p = e.pts[k], q = e.pts[(k + 1) % n];
      e.pts.splice(k + 1, 0, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
      e.sel = k + 1;
      return k + 1;
    },
    drag(i, ll) {
      const e = zn.edit;
      if (!e || e.shape !== 'poly' || i >= e.pts.length) return;
      e.pts[i] = [ll.lat, ll.lon];
      drawZones();
    },
    end() { renderZones(); },
    tap(i) {
      const e = zn.edit;
      if (!e || e.shape !== 'poly' || i >= e.pts.length) return;
      e.sel = e.sel === i ? -1 : i;
      renderZones();
    },
  };

  function renderZones() {
    const body = zn.body;
    body.textContent = '';
    drawZones();
    if (zn.zones === null) return;
    if (zn.edit) { renderEditor(); return; }
    const list = el('div', 'wmg-list');
    if (!zn.zones.length) list.appendChild(el('div', 'wmg-note', L('zoneNone')));
    zn.zones.forEach((z) => {
      const it = el('div', 'wmg-item');
      it.appendChild(el('div', 't', `${z.name} · ${z.pts ? L('polyShape', z.pts.length) : fmtDist(z.r)}`));
      const n = [z.onOut ? L('notifyOut') : '', z.onIn ? L('notifyIn') : ''].filter(Boolean).join(', ') || L('notifyNone');
      const where = z.st === 'in' ? L('inside') : z.st === 'out' ? L('outside') : '';
      const kill = z.killOut || z.killIn ? L('killTag') : '';
      it.appendChild(el('div', 's', [n, kill, where].filter(Boolean).join(' · ')));
      it.onclick = () => zn.map.fit(z.pts || circleBox(z.lat, z.lon, z.r), 17);
      const row = el('div', 'wmg-row');
      const be = el('button', 'wmg-btn', L('edit'));
      const bd = el('button', 'wmg-btn dan', L('del'));
      be.type = bd.type = 'button';
      be.onclick = (e) => { e.stopPropagation(); startEdit(z); };
      bd.onclick = async (e) => {
        e.stopPropagation();
        const ok = host.confirm ? await host.confirm(L('delAsk', z.name)) : window.confirm(L('delAsk', z.name));
        if (ok) saveZones(zn.zones.filter((x) => x.id !== z.id));
      };
      row.append(be, bd);
      it.appendChild(row);
      list.appendChild(it);
    });
    body.appendChild(list);
    const add = el('button', 'wmg-btn pri', L('zoneAdd'));
    add.type = 'button';
    add.onclick = () => {
      if (zn.zones.length >= ZONES_MAX) { host.toast(L('zoneMax', ZONES_MAX), true); return; }
      startEdit(null);
    };
    body.appendChild(add);
  }

  function startEdit(z) {
    const c = host.carLoc && host.carLoc();
    zn.edit = z ? { ...z, shape: z.pts ? 'poly' : 'circle', pts: z.pts ? z.pts.map((p) => p.slice()) : null, sel: -1 }
      : { id: null, name: zn.zones.length ? '' : L('zoneDefName'), r: 300, onOut: true, onIn: false, killOut: false, killIn: false, shape: 'poly', pts: null, sel: -1 };
    if (zn.edit.shape === 'poly' && !zn.edit.pts) {
      const m = c || zn.map.center();
      zn.edit.pts = polyAround(m.lat, m.lon, zn.edit.r, 6);
    }
    if (z) zn.map.setView(z.lat, z.lon);
    else if (c) zn.map.setView(c.lat, c.lon);
    renderZones();
    if (zn.edit.shape === 'poly') zn.map.fit(zn.edit.pts, 17);
    else zn.map.fit(circleBox(zn.map.center().lat, zn.map.center().lon, zn.edit.r), 17);
  }
  function setShape(shape) {
    const e = zn.edit;
    if (!e || e.shape === shape) return;
    if (shape === 'poly') {
      const m = zn.map.center();
      e.pts = polyAround(m.lat, m.lon, e.r, 6);
      e.sel = -1;
      e.shape = 'poly';
      renderZones();
      zn.map.fit(e.pts, 17);
    } else {
      const m = polyCenter(e.pts);
      e.shape = 'circle';
      zn.map.setView(m.lat, m.lon);
      renderZones();
      zn.map.fit(circleBox(m.lat, m.lon, e.r), 17);
    }
  }

  function renderEditor() {
    const e = zn.edit;
    const f = el('div', 'wmg-form');
    const sh = el('div', 'wmg-row');
    for (const [k, txt] of [['poly', L('shapePoly')], ['circle', L('shapeCircle')]]) {
      const b = el('button', 'wmg-btn' + (e.shape === k ? ' pri' : ''), txt);
      b.type = 'button';
      b.onclick = () => setShape(k);
      sh.appendChild(b);
    }
    f.appendChild(sh);
    f.appendChild(el('div', 'wmg-note', L(e.shape === 'poly' ? 'polyHint' : 'zoneHint')));
    const name = el('input');
    name.type = 'text';
    name.maxLength = 30;
    name.placeholder = L('zoneName');
    name.value = e.name || '';
    name.oninput = () => { e.name = name.value; drawZones(); };
    f.appendChild(name);
    const rl = el('div', '', L('zoneRadius', fmtDist(e.r)));
    const rs = el('input');
    rs.type = 'range';
    rs.min = 0;
    rs.max = 100;
    rs.value = sliderFromRadius(e.r);
    rs.oninput = () => { e.r = radiusFromSlider(Number(rs.value)); rl.textContent = L('zoneRadius', fmtDist(e.r)); drawZones(); };
    rs.onchange = () => { const c = zn.map.center(); zn.map.fit(circleBox(c.lat, c.lon, e.r), 17); };
    if (e.shape === 'poly') {
      const pr = el('div', 'wmg-row');
      const bdel = el('button', 'wmg-btn dan', L('polyDel'));
      const brs = el('button', 'wmg-btn', L('polyReset'));
      bdel.type = brs.type = 'button';
      bdel.disabled = !(e.sel >= 0 && e.pts.length > 3);
      bdel.onclick = () => { if (e.sel >= 0 && e.pts.length > 3) { e.pts.splice(e.sel, 1); e.sel = -1; renderZones(); } };
      brs.onclick = () => { const m = zn.map.center(); e.pts = polyAround(m.lat, m.lon, e.r, 6); e.sel = -1; renderZones(); zn.map.fit(e.pts, 17); };
      pr.append(bdel, brs);
      f.appendChild(pr);
    } else f.append(rl, rs);
    const ck = (key, prop) => {
      const lb = el('label', 'ck');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!e[prop];
      cb.onchange = () => { e[prop] = cb.checked; };
      lb.append(cb, el('span', '', L(key)));
      return lb;
    };
    f.append(ck('zoneOut', 'onOut'), ck('zoneIn', 'onIn'), ck('killOut', 'killOut'), ck('killIn', 'killIn'));
    f.appendChild(el('div', 'wmg-note', L('killNote')));
    const row = el('div', 'wmg-row');
    const bs = el('button', 'wmg-btn pri', L('save'));
    const bc = el('button', 'wmg-btn', L('cancel'));
    bs.type = bc.type = 'button';
    bc.onclick = () => { zn.edit = null; renderZones(); };
    bs.onclick = () => {
      const nm = (e.name || '').trim();
      if (!nm) { host.toast(L('nameNeeded'), true); name.focus(); return; }
      const c = zn.map.center();
      const flags = { onIn: !!e.onIn, onOut: !!e.onOut, killOut: !!e.killOut, killIn: !!e.killIn };
      const rec = e.shape === 'poly' ? { id: e.id || undefined, name: nm, pts: e.pts.map((p) => [p[0], p[1]]), ...flags }
        : { id: e.id || undefined, name: nm, lat: c.lat, lon: c.lon, r: e.r, ...flags };
      const list = zn.zones.filter((x) => x.id !== e.id || !e.id).map(strip);
      if (e.id) {
        const i = zn.zones.findIndex((x) => x.id === e.id);
        list.splice(i < 0 ? list.length : i, 0, rec);
      } else list.push(rec);
      saveZones(list, { name: nm.slice(0, 30), poly: e.shape === 'poly' });
    };
    row.append(bs, bc);
    f.appendChild(row);
    zn.body.appendChild(f);
  }

  function strip(z) {
    const flags = { onIn: !!z.onIn, onOut: !!z.onOut, killOut: !!z.killOut, killIn: !!z.killIn };
    return z.pts ? { id: z.id, name: z.name, pts: z.pts, ...flags } : { id: z.id, name: z.name, lat: z.lat, lon: z.lon, r: z.r, ...flags };
  }

  function saveZones(list, expect) {
    zn.saving = true;
    zn.expect = expect || null;
    if (!host.send({ type: 'zones_set', zones: list.map((z) => (z.st !== undefined ? strip(z) : z)) })) {
      zn.saving = false;
      host.toast(L('noServer'), true);
    }
  }

  // ---------------- Probeg, tezlik, moy ----------------
  const drv = { root: null, data: null, saving: false, editOdo: false };

  function fmtKm(km) {
    if (km < 100) return L('km', (Math.round(km * 10) / 10).toFixed(1));
    const v = Math.round(km);
    return L('km', v.toLocaleString(locale()).replace(/,/g, ' '));
  }
  function dayShift(day, n) {
    const t = new Date(day + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  function numInput(value, min, max) {
    const i = el('input');
    i.type = 'number';
    i.inputMode = 'numeric';
    i.min = min;
    i.max = max;
    i.value = value;
    return i;
  }

  function openDrive(container) {
    injectCss();
    closeAll();
    container.textContent = '';
    const root = el('div', 'wmg');
    container.appendChild(root);
    drv.root = root;
    drv.data = null;
    drv.editOdo = false;
    root.appendChild(el('div', 'wmg-sum', L('loading')));
    if (!host.send({ type: 'drive_get' })) root.firstChild.textContent = L('noServer');
  }

  function driveSend(part) {
    drv.saving = true;
    if (!host.send({ type: 'drive_set', ...part })) {
      drv.saving = false;
      host.toast(L('noServer'), true);
      return false;
    }
    return true;
  }

  function onDrive(msg) {
    if (!drv.root || !drv.root.isConnected) return;
    drv.data = msg;
    if (drv.saving) {
      drv.saving = false;
      if (msg.error) host.toast(L('saveFail'), true);
      else { host.toast(L('saved')); drv.editOdo = false; }
    }
    renderDrive();
  }

  function renderDrive() {
    const d = drv.data;
    const root = drv.root;
    root.textContent = '';
    const days = d.days || {};
    const today = d.today;
    const sumDays = (pred) => Object.keys(days).filter(pred).reduce((a, k) => a + days[k], 0);

    // Probeg
    const odo = el('div', 'wmg-form');
    odo.appendChild(el('h3', '', L('odoTitle')));
    const has = typeof d.odo === 'number';
    odo.appendChild(el('div', 'wmg-big', fmtKm(has ? d.odo : d.gpsKm || 0)));
    if (!has) odo.appendChild(el('div', 'wmg-note', L('odoHint')));
    if (drv.editOdo) {
      odo.appendChild(el('div', '', L('odoAsk')));
      const inp = numInput(has ? Math.round(d.odo) : '', 0, 2000000);
      odo.appendChild(inp);
      const row = el('div', 'wmg-row');
      const bs = el('button', 'wmg-btn pri', L('save'));
      const bc = el('button', 'wmg-btn', L('cancel'));
      bs.type = bc.type = 'button';
      bs.onclick = () => {
        const v = Number(inp.value);
        if (inp.value === '' || !Number.isFinite(v) || v < 0 || v > 2000000) { host.toast(L('badNum'), true); return; }
        driveSend({ odo: v });
      };
      bc.onclick = () => { drv.editOdo = false; renderDrive(); };
      row.append(bs, bc);
      odo.appendChild(row);
      setTimeout(() => inp.focus(), 50);
    } else {
      const b = el('button', 'wmg-btn', L('odoSet'));
      b.type = 'button';
      b.onclick = () => { drv.editOdo = true; renderDrive(); };
      odo.appendChild(b);
    }
    root.appendChild(odo);

    // Bugun / 7 kun / shu oy / o'tgan oy
    const month = today.slice(0, 7);
    const pm = new Date(month + '-15T12:00:00Z');
    pm.setUTCMonth(pm.getUTCMonth() - 1);
    const prevMonth = pm.toISOString().slice(0, 7);
    const d7 = dayShift(today, -6);
    const grid = el('div', 'wmg-grid');
    const stat = (k, km) => {
      const s = el('div', 'wmg-stat');
      s.append(el('div', 'v', L('km', km.toFixed(km < 100 ? 1 : 0))), el('div', 'k', L(k)));
      grid.appendChild(s);
    };
    stat('stToday', days[today] || 0);
    stat('st7', sumDays((k) => k >= d7 && k <= today));
    stat('stMonth', sumDays((k) => k.startsWith(month)));
    stat('stPrevMonth', sumDays((k) => k.startsWith(prevMonth)));
    root.appendChild(grid);

    // 14 kunlik ustunlar
    const chart = el('div', 'wmg-form');
    chart.appendChild(el('h3', '', L('days14')));
    const bars = el('div', 'wmg-bars');
    const list14 = [];
    for (let i = 13; i >= 0; i--) list14.push(dayShift(today, -i));
    const max = Math.max(1, ...list14.map((k) => days[k] || 0));
    for (const k of list14) {
      const km = days[k] || 0;
      const b = el('div', 'wmg-bar' + (k === today ? ' today' : ''));
      b.appendChild(el('b', '', km >= 0.5 ? String(Math.round(km)) : ''));
      const bar = el('i');
      bar.style.height = Math.round((km / max) * 95) + '%';
      b.appendChild(bar);
      b.appendChild(el('span', '', String(Number(k.slice(8)))));
      bars.appendChild(b);
    }
    chart.appendChild(bars);
    root.appendChild(chart);

    // Oylar bo'yicha (ma'lumot bor oylar, yangisi birinchi)
    const byMonth = {};
    for (const [k, km] of Object.entries(days)) byMonth[k.slice(0, 7)] = (byMonth[k.slice(0, 7)] || 0) + km;
    const ms = Object.keys(byMonth).sort().reverse().slice(0, 12);
    if (ms.length) {
      const mc = el('div', 'wmg-form');
      mc.appendChild(el('h3', '', L('months')));
      for (const m of ms) {
        const r = el('div', 'wmg-mrow');
        const name = fmtMonth(m);
        r.append(el('span', '', name), el('b', '', fmtKm(byMonth[m])));
        mc.appendChild(r);
      }
      root.appendChild(mc);
    }

    // Tezlik ogohlantirishi
    const sp = d.speed || { on: false, limit: 100 };
    const sc = el('div', 'wmg-form');
    sc.appendChild(el('h3', '', L('spdTitle')));
    const sl = el('label', 'ck');
    const scb = el('input');
    scb.type = 'checkbox';
    scb.checked = !!sp.on;
    sl.append(scb, el('span', '', L('spdOn')));
    const lim = el('div', '', L('spdLimit', sp.limit));
    const rng = el('input');
    rng.type = 'range';
    rng.min = 40;
    rng.max = 200;
    rng.step = 10;
    rng.value = sp.limit;
    rng.oninput = () => { lim.textContent = L('spdLimit', rng.value); };
    const saveSpd = () => driveSend({ speed: { on: scb.checked, limit: Number(rng.value) } });
    scb.onchange = saveSpd;
    rng.onchange = saveSpd;
    sc.append(sl, lim, rng, el('div', 'wmg-note', L('spdNote')));
    root.appendChild(sc);

    // Moy almashtirish
    const sv = d.svc || { on: false, every: 8000, since: 0 };
    const vc = el('div', 'wmg-form');
    vc.appendChild(el('h3', '', L('svcTitle')));
    const vl = el('label', 'ck');
    const vcb = el('input');
    vcb.type = 'checkbox';
    vcb.checked = !!sv.on;
    vl.append(vcb, el('span', '', L('svcOn')));
    vc.appendChild(vl);
    const left = sv.every - sv.since;
    const pr = el('div', 'wmg-prog' + (left < 0 ? ' over' : ''));
    const pi = el('i');
    pi.style.width = Math.min(100, Math.max(0, (sv.since / sv.every) * 100)) + '%';
    pr.appendChild(pi);
    vc.append(el('div', '', left >= 0 ? L('svcLeft', fmtKm(left)) : L('svcOver', fmtKm(-left))), pr);
    const ie = numInput(sv.every, 500, 100000);
    const is = numInput(Math.round(sv.since), 0, 1000000);
    vc.append(el('div', 'wmg-note', L('svcEvery')), ie, el('div', 'wmg-note', L('svcSince')), is);
    const saveSvc = (since) => {
      const every = Number(ie.value);
      if (!Number.isFinite(every) || every < 500 || every > 100000 || !Number.isFinite(since) || since < 0) {
        host.toast(L('badNum'), true);
        return;
      }
      driveSend({ svc: { on: vcb.checked, every: Math.round(every), since } });
    };
    vcb.onchange = () => saveSvc(sv.since);
    const row = el('div', 'wmg-row');
    const bsv = el('button', 'wmg-btn pri', L('save'));
    const bdn = el('button', 'wmg-btn', L('svcDone'));
    bsv.type = bdn.type = 'button';
    bsv.onclick = () => saveSvc(is.value === '' ? NaN : Number(is.value));
    bdn.onclick = async () => {
      const ok = host.confirm ? await host.confirm(L('svcDoneAsk')) : window.confirm(L('svcDoneAsk'));
      if (ok) saveSvc(0);
    };
    row.append(bsv, bdn);
    vc.appendChild(row);
    root.appendChild(vc);

    // Trip A / Trip B (mashina panelidagidek, 0 ga qaytariladi)
    const tc = el('div', 'wmg-form');
    tc.appendChild(el('h3', '', L('tripTitle')));
    const trips = d.trips || {};
    for (const k of ['a', 'b']) {
      const x = trips[k] || { km: 0, from: null };
      const name = 'Trip ' + k.toUpperCase();
      const r = el('div', 'wmg-trip');
      const info = el('div');
      info.append(el('div', 't', name + ' · ' + fmtKm(x.km || 0)), el('div', 'wmg-note', x.from ? L('tripSince', fmtStamp(x.from)) : L('tripNew')));
      const b = el('button', 'wmg-btn', L('tripReset'));
      b.type = 'button';
      b.onclick = async () => {
        const q = L('tripResetAsk', name);
        const ok = host.confirm ? await host.confirm(q) : window.confirm(q);
        if (ok) driveSend({ tripReset: k });
      };
      r.append(info, b);
      tc.appendChild(r);
    }
    root.appendChild(tc);

    root.appendChild(el('div', 'wmg-note', L('driveNote')));
  }

  function closeAll() {
    trk.root = null;
    zn.root = null;
    drv.root = null;
  }

  window.WMGeo = {
    init(h) { host = h; },
    openTrack,
    openZones,
    openDrive,
    close: closeAll,
    onMessage(msg) {
      if (!msg || !host) return;
      if (msg.type === 'drive') onDrive(msg);
      else if (msg.type === 'track') onTrack(msg);
      else if (msg.type === 'zones') onZones(msg);
      else if (msg.type === 'location' && zn.root && zn.root.isConnected) drawZones();
    },
  };
})();

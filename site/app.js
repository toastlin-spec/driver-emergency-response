/* 緊急應變 PWA — 無框架、無建置步驟。資料在 data/*.json */
'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const main = $('#main');
  const V = $('#viewer');
  const D = {};                       // 載入的資料
  let U = [];                         // 這支手機自己上傳的證件（IndexedDB）
  const KIND = { d: '運送證', t: '桶槽證' };
  const LS = 'eapp.settings.v1';
  const S = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } })();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { /* 私密模式 */ } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ---------- 電話 ----------
  // 「02-2430-2691~3」撥第一支；「#880」「*690」「分機」→ 暫停後撥分機；一格兩支號碼拆成兩顆按鈕
  function phones(s) {
    if (!s) return [];
    return String(s).split(/[\/、,，;；]|\s+(?=\(?0\d)/).map(x => x.trim()).filter(Boolean).map(p => {
      let body = p, ext = '';
      const m = p.match(/(?:#|＃|\*|分機|轉)\s*(\d+)/);
      if (m) { ext = m[1]; body = p.slice(0, m.index); }
      body = body.replace(/[~～].*$/, '');
      const digits = body.replace(/[^\d+]/g, '');
      return { label: p, dial: digits + (ext ? ',' + ext : '') };
    }).filter(x => x.dial.replace(/\D/g, '').length >= 3);
  }
  const dial = s => (phones(s)[0] || {}).dial || '';
  const fmtTel = s => /^0800\d{6}$/.test(s) ? s.replace(/^(0800)(\d{3})(\d{3})$/, '$1-$2-$3') : s;
  function callBtns(tel, showNum) {
    const ps = phones(tel);
    return ps.map(p => `<a class="call" href="tel:${esc(p.dial)}">📞 ${showNum || ps.length > 1 ? esc(fmtTel(p.label)) : '撥打'}</a>`).join('');
  }
  const mapUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

  // ---------- 日期（民國年） ----------
  function roc(s) {
    const m = String(s || '').match(/(\d{2,3})\D(\d{1,2})\D(\d{1,2})/);
    return m ? new Date(+m[1] + 1911, +m[2] - 1, +m[3]) : null;
  }
  function expiry(s) {
    const d = roc(s);
    if (!d) return { cls: 'ok', days: 1e9, text: '', badge: '' };
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const days = Math.round((d - t) / 864e5);
    if (days < 0) return { cls: 'bad', days, text: `已過期 ${-days} 天`, badge: '已過期' };
    if (days === 0) return { cls: 'warn', days, text: '今天到期', badge: '今天到期' };
    if (days <= 60) return { cls: 'warn', days, text: `剩 ${days} 天`, badge: `剩 ${days} 天` };
    return { cls: 'ok', days, text: `有效至 ${s}`, badge: '有效' };
  }
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

  // ---------- 目前設定 ----------
  const unit = () => D.app.units.find(u => u.id === S.unit);
  const dispatch = () => (unit() || {}).dispatch;
  const driver = () => S.driver === 'other' ? { id: 'other', name: S.otherName || '（未填姓名）' } : D.fleet.drivers.find(d => d.id === S.driver);
  const trip = () => S.trip || null;
  const tank = () => trip() && D.fleet.tanks.find(t => t.plate === trip().plate);
  const product = () => trip() && D.sds.products.find(p => p.id === trip().product);
  const county = () => S.county || D.app.defaultCounty;
  const locked = () => !!D.app.pinHash && S.pin !== D.app.pinHash;

  // ---------- 載入資料 ----------
  async function loadData() {
    const names = ['app', 'contacts', 'procedures', 'sds', 'fleet', 'tow'];
    const got = await Promise.all(names.map(n => fetch(`data/${n}.json`, { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`data/${n}.json ${r.status}`); return r.json();
    })));
    names.forEach((n, i) => { D[n] = got[i]; });
    D.build = await fetch('data/build.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    await reloadUploads();
  }

  // ---------- 手機本機資料庫（上傳的證件照片只存在這支手機） ----------
  const DB = (() => {
    let p = null;
    const open = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open('eapp', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('certs', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => { p = null; rej(r.error); };
    }));
    const run = (mode, fn) => open().then(db => new Promise((res, rej) => {
      const t = db.transaction('certs', mode); const req = fn(t.objectStore('certs'));
      t.oncomplete = () => res(req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    }));
    return { all: () => run('readonly', s => s.getAll()), put: r => run('readwrite', s => s.put(r)), del: id => run('readwrite', s => s.delete(id)) };
  })();
  async function reloadUploads() { try { U = (await DB.all()) || []; } catch (e) { U = []; } }
  const urlCache = new Map();
  function upUrl(u) {
    const k = u.id + ':' + u.updated;
    if (!urlCache.has(k)) urlCache.set(k, URL.createObjectURL(u.blob));
    return urlCache.get(k);
  }
  const normKey = s => String(s || '').replace(/[\s\-－_]/g, '').toUpperCase();
  // 同一人／同一車號：公司資料與手機上傳中，取有效期限最晚的一張
  function best(kind, key, official, officialHref) {
    let r = official ? { expires: official, href: officialHref, up: null } : null;
    for (const u of U) {
      if (u.kind !== kind || normKey(u.name) !== normKey(key)) continue;
      if (!r || roc(u.expires) > roc(r.expires)) r = { expires: u.expires, href: '#/cert/u/' + u.id, up: u };
    }
    return r;
  }

  // ---------- 路由（#/區塊/項目/子頁），最多三層 ----------
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, qs] = h.split('?');
    return {
      parts: path.split('/').filter(Boolean).map(decodeURIComponent),
      q: Object.fromEntries(new URLSearchParams(qs || ''))
    };
  }
  const stack = [location.hash || '#/'];
  const scrollMem = {};
  let replacing = false;
  window.addEventListener('hashchange', () => {
    const h = location.hash || '#/';
    scrollMem[stack[stack.length - 1]] = window.scrollY;
    let isBack = false;
    if (replacing) { stack[stack.length - 1] = h; replacing = false; }
    else if (stack.length > 1 && stack[stack.length - 2] === h) { stack.pop(); isBack = true; }
    else stack.push(h);
    render();
    window.scrollTo(0, isBack ? (scrollMem[h] || 0) : 0);
  });
  function parentHash(parts, q) {
    if (parts[0] === 'cert') {
      if (parts[1] === 'u') { const u = U.find(x => x.id === parts[2]); return '#/cert/' + (u ? u.kind : 'd'); }
      if (parts[1] === 'add') return '#/cert/' + (q.k === 't' ? 't' : 'd');
      if (parts[1] === 'edit') return '#/cert/u/' + parts[2];
    }
    return '#/' + parts.slice(0, -1).join('/');
  }
  function goBack() {
    if (stack.length > 1) { history.back(); return; }
    const { parts, q } = parseHash();
    const target = parentHash(parts, q);
    if (target === (location.hash || '#/')) return;
    replacing = true; location.replace(target);
  }
  function go(h) { if ((location.hash || '#/') === h) render(); else location.hash = h; }

  let T = null;          // 車次選擇暫存
  // 通報小幫手與緊急求救共用：pos 定位、fwy 國道里程、fdir 行車方向
  const R = { type: '', injury: '', fire: '', leak: '', place: '', extra: '', pos: null, gps: '', fwy: null, fdir: '', locating: false };

  function render() {
    if (!D.app) return;
    const { parts, q } = parseHash();
    closeViewer();
    document.body.classList.toggle('locked', locked());
    if (locked()) return show(pinView(), []);
    if (!S.unit || !S.setup) return show(settingsView(true), []);
    if (parts[0] !== 'trip') T = null;
    if (!(parts[0] === 'cert' && (parts[1] === 'add' || parts[1] === 'edit'))) clearUP();
    let v;
    try {
      switch (parts[0] || '') {
        case '': v = homeView(); break;
        case 'proc': v = parts[1] ? procView(parts[1]) : procListView(); break;
        case 'sds': v = !parts[1] ? sdsListView() : parts[2] === 'pages' ? sdsPagesView(parts[1]) : sdsView(parts[1]); break;
        case 'tel': v = parts[1] ? telCatView(parts[1], q) : telView(); break;
        case 'cert': v = certView(parts, q); break;
        case 'report': v = reportView(); break;
        case 'sos': v = sosView(); break;
        case 'manual': v = manualView(parts, q); break;
        case 'settings': v = settingsView(false); break;
        case 'trip': v = tripView(); break;
        default: v = homeView(); parts.length = 0;
      }
    } catch (e) {
      console.error(e);
      v = { title: '發生錯誤', html: `<div class="note red">畫面發生錯誤：${esc(e.message)}</div><a class="btn" href="#/">回首頁</a>` };
    }
    show(v, parts);
  }
  function show(v, parts) {
    $('#title').textContent = v.title || D.app.appName;
    document.title = v.title && v.title !== D.app.appName ? `${v.title}｜${D.app.appName}` : D.app.appName;
    $('#back').hidden = !parts.length;
    $('#gear').hidden = !!parts.length || locked() || !S.setup;
    main.innerHTML = v.html;
    updateSos();
    if (v.after) v.after();
  }
  function notFound() { return { title: '找不到', html: '<div class="note">找不到這個項目。</div><a class="btn" href="#/">回首頁</a>' }; }

  function updateSos() {
    const d = dispatch(), a = $('#sos-disp');
    if (d) { a.href = 'tel:' + dial(d.mobile); $('#sos-disp-name').textContent = d.name; }
    else { a.href = '#/settings'; $('#sos-disp-name').textContent = '請先設定'; }
  }

  // ================= 首頁 =================
  function homeView() {
    const dr = driver(), u = unit(), t = trip(), tk = tank(), pr = product();
    const stale = t && t.date !== todayKey();
    let h = `<div class="who"><span>${dr ? `<b>${esc(dr.name)}</b>` : '未選司機'}・${esc(u ? u.name : '')}</span><a href="#/settings" class="small">變更</a></div>`;
    h += `<button class="sos-hold" data-act="soshint" aria-label="緊急求救：按住 2 秒"><span class="i">🆘</span><span>緊急求救<small>按住 2 秒</small></span></button>
      <div class="small muted" id="soshint" hidden>要<b>按住不放 2 秒</b>才會進入求救畫面（避免誤觸）</div>`;
    if (t && tk) {
      h += `<a class="card trip${stale ? ' stale' : ''}" href="#/trip"><span class="ic">🚛</span><span class="tx">
        <span class="pl">${esc(t.plate)}</span><br><span class="pr">${pr ? `${esc(pr.name)}・${esc(pr.un)}` : '未選油品'}</span>
        ${stale ? '<br><span class="small" style="color:var(--orange);font-weight:700">之前設定的車次，請確認今天是否相同</span>' : ''}
        </span><span class="chg">更換 ›</span></a>`;
    } else {
      h += `<a class="card trip stale" href="#/trip"><span class="ic">🚛</span><span class="tx"><b>設定今日車次</b><br>
        <span class="small muted">選車號與油品，SDS 和桶槽證會自動對應</span></span><span class="chg">設定 ›</span></a>`;
    }
    // 到期提醒
    // 公司資料與手機上傳的證件取效期最晚的一張來判斷
    const al = [];
    const warn = (b, label) => {
      if (!b) return;
      const e = expiry(b.expires);
      if (e.cls !== 'ok') al.push({ cls: e.cls, href: b.href, text: `${label}${e.cls === 'bad' ? '已過期' : '即將到期'}（${b.expires}，${e.text}）` });
    };
    if (dr) warn(best('d', dr.name, dr.expires, `#/cert/d/${dr.id}`), '你的運送證');
    if (tk) warn(best('t', tk.plate, tk.expires, `#/cert/t/${encodeURIComponent(tk.plate)}`), `${tk.plate} 桶槽證`);
    const others = [...D.fleet.drivers.filter(d => !dr || d.id !== dr.id).map(d => best('d', d.name, d.expires)),
      ...D.fleet.tanks.filter(x => !tk || x.plate !== tk.plate).map(t => best('t', t.plate, t.expires))]
      .map(b => expiry(b.expires)).filter(e => e.cls !== 'ok');
    if (others.length) al.push({ cls: others.some(e => e.cls === 'bad') ? 'bad' : 'warn', href: '#/cert', text: `車隊另有 ${others.length} 張證件過期或即將到期` });
    h += al.map(a => `<a class="alert ${a.cls}" href="${a.href}"><span class="i">${a.cls === 'bad' ? '⛔' : '⚠️'}</span><span>${esc(a.text)}</span></a>`).join('');

    h += `<div class="tiles">
      <a class="tile t-proc" href="#/proc"><span class="i">🚨</span>事故應變<small>${D.procedures.procedures.length} 種狀況步驟</small></a>
      <a class="tile t-sds" href="${pr ? '#/sds/' + pr.id : '#/sds'}"><span class="i">🧪</span>SDS<small>${pr ? esc(pr.name) : '安全資料表'}</small></a>
      <a class="tile t-tel" href="#/tel"><span class="i">☎️</span>緊急電話<small>${esc(county())}・醫院・消防</small></a>
      <a class="tile t-cert" href="#/cert"><span class="i">🪪</span>證件<small>運送證・桶槽證</small></a>
    </div>
    <a class="wide" href="#/report">📣 通報小幫手<small style="font-weight:500;font-size:15px;opacity:.9">定位＋簡訊</small></a>
    <a class="wide man" href="#/manual"><span class="i">📘</span><span class="tx">運務員手冊<small>作業標準・防護具・出車前檢查</small></span></a>
    <p class="src">資料日期 ${esc(D.app.dataDate)}・電話表 ${esc(D.contacts.updated)}${D.build ? '・版本 ' + esc(D.build.version) : ''}</p>`;
    return { title: D.app.appName, html: h };
  }

  // ================= 事故應變 =================
  // 隔離距離（ERG 指南 128）；mode：fire／spill 強調對應的格子，all 不強調，sos 精簡版
  function ergBox(mode) {
    const E = D.sds.erg;
    if (!E) return '';
    const hi = k => (mode === k ? ' hi' : '');
    return `<div class="erg"><div class="erg-h">⛔ 隔離距離<small>汽油・柴油（ERG ${esc(E.edition)} 指南 ${esc(E.guide)}）</small></div>
      <div class="erg-g"><div class="${hi('spill')}"><b>${E.spill}</b>公尺<small>洩漏<br>四周隔離</small></div>
      <div class="${hi('spill')}"><b>${E.large}</b>公尺<small>大量洩漏<br>下風處疏散</small></div>
      <div class="${hi('fire')}"><b>${E.fire}</b>公尺<small>槽車起火<br>四周隔離疏散</small></div></div>
      <div class="erg-n">${esc(E.note)}</div>${mode === 'sos' ? '' : `<div class="erg-s">${esc(E.source)}；實際範圍依消防人員指示</div>`}</div>`;
  }
  function actBtn(a) {
    switch (a) {
      case 'dispatch': {
        const d = dispatch();
        return d ? `<a class="btn green" href="tel:${esc(dial(d.mobile))}">📞 撥給${esc(d.title)} ${esc(d.name)}</a>` : '<a class="btn" href="#/settings">先設定所屬單位</a>';
      }
      case '119': return '<a class="btn red" href="tel:119">📞 撥 119（消防・救護）</a>';
      case '110': return '<a class="btn blue" href="tel:110">📞 撥 110（警察）</a>';
      case 'tire': {
        const t = D.contacts.tire[0];
        return t ? `<a class="btn green" href="tel:${esc(dial(t.tel))}">📞 ${esc(t.name)} ${esc(fmtTel(t.tel))}</a>` : '';
      }
      case 'sds': {
        const p = product();
        return p ? `<a class="btn orange" href="#/sds/${p.id}">🧪 看 ${esc(p.name)} SDS</a>` : '<a class="btn orange" href="#/sds">🧪 查 SDS</a>';
      }
      case 'night': return '<a class="btn" style="background:#283593" href="#/proc/night">🌙 夜間事故原則</a>';
    }
    return '';
  }
  function stepsHtml(items, dots) {
    return `<ol class="steps${dots ? ' dots' : ''}">${items.map(s => `<li><div class="st">${esc(s.t)}</div>${s.d ? `<div class="sd">${esc(s.d)}</div>` : ''}${s.a ? actBtn(s.a) : ''}</li>`).join('')}</ol>`;
  }
  function procListView() {
    const P = D.procedures;
    let h = `<a class="proc-btn lv-info" href="#/proc/common"><span class="i">📋</span>${esc(P.common.title)}<span class="go">›</span></a>`;
    h += P.procedures.map(p => `<a class="proc-btn lv-${p.level}" href="#/proc/${p.id}"><span class="i">${p.icon}</span>${esc(p.name)}<span class="go">›</span></a>`).join('');
    h += `<a class="proc-btn lv-night" href="#/proc/night"><span class="i">🌙</span>${esc(P.night.title)}<span class="go">›</span></a>`;
    h += `<p class="src">資料來源：${esc(P.source)}<br>${esc(P.status)}</p>`;
    return { title: '事故應變', html: h };
  }
  function procView(id) {
    const P = D.procedures;
    if (id === 'common') return { title: P.common.title, html: stepsHtml(P.common.items, true) + `<p class="src">資料來源：${esc(P.source)}</p>` };
    if (id === 'night') return { title: P.night.title, html: stepsHtml(P.night.items) + `<p class="src">資料來源：${esc(P.source)}</p>` };
    const p = P.procedures.find(x => x.id === id);
    if (!p) return notFound();
    let h = `<a class="alert warn" href="#/proc/night"><span class="i">🌙</span><span>夜間發生？先看夜間事故原則 ›</span></a>`;
    if (p.erg) h += ergBox(p.erg);
    h += stepsHtml(p.steps);
    const end = typeof p.end === 'string' ? P[p.end] : p.end;
    if (end) h += `<div class="box end"><h3>✅ ${esc(end.t)}</h3><ul><li>${esc(end.ok)}</li><li class="bad">${esc(end.bad)}</li></ul></div>`;
    if (p.dispatch && p.dispatch.length) h += `<div class="box disp"><h3>📋 調度會處理</h3><ul>${p.dispatch.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
    if (p.related) {
      const cats = p.related.map(cid => D.contacts.categories.find(c => c.id === cid)).filter(Boolean);
      h += `<h2>相關廠商電話（${esc(county())}）</h2><div class="btn-row">${cats.map(c => `<a class="btn ghost sm" href="#/tel/${c.id}">${c.icon} ${esc(c.name)}</a>`).join('')}</div>`;
    }
    h += `<p class="src">資料來源：${esc(P.source)}<br>${esc(P.status)}</p>`;
    return { title: `${p.icon} ${p.name}`, html: h };
  }

  // ================= SDS =================
  const PICTO = {
    flame: '<svg viewBox="0 0 100 100" role="img" aria-label="火焰"><path d="M50 4 96 50 50 96 4 50Z" fill="#fff" stroke="#d50000" stroke-width="7"/><path d="M50 24c3 9 13 14 13 27a13 13 0 0 1-26 0c0-7 4-10 5-16 3 4 3 7 5 8 0-7 1-13 3-19Z"/><path d="M33 70h34v5H33Z"/></svg>',
    exclam: '<svg viewBox="0 0 100 100" role="img" aria-label="驚嘆號"><path d="M50 4 96 50 50 96 4 50Z" fill="#fff" stroke="#d50000" stroke-width="7"/><rect x="45" y="26" width="10" height="31" rx="3"/><circle cx="50" cy="68" r="6"/></svg>',
    health: '<svg viewBox="0 0 100 100" role="img" aria-label="健康危害"><path d="M50 4 96 50 50 96 4 50Z" fill="#fff" stroke="#d50000" stroke-width="7"/><circle cx="50" cy="31" r="8"/><path d="M31 74c0-15 7-26 19-26s19 11 19 26Z"/><path d="M50 52l3 7 7 1-5 5 2 7-7-4-7 4 2-7-5-5 7-1Z" fill="#fff"/></svg>'
  };
  function sdsListView() {
    const pr = product();
    const list = [...D.sds.products].sort((a, b) => (pr && b.id === pr.id) - (pr && a.id === pr.id));
    let h = list.map(p => `<a class="card prod${pr && p.id === pr.id ? ' today' : ''}" href="#/sds/${p.id}">
        <span class="sw" style="background:${esc(p.color)}">${esc(p.short)}</span>
        <span class="tx" style="flex:1"><b style="font-size:22px">${esc(p.name)}</b> ${pr && p.id === pr.id ? '<span class="tag">今日載運</span>' : ''}<br>
        <span class="muted small">${esc(p.un)}・${esc(p.cls)}・閃火點 ${esc(p.flash)}</span></span><span class="go muted" style="font-size:26px">›</span></a>`).join('');
    h += `<h2>供應商緊急電話</h2><div class="list">${D.sds.emergency.map(e => `<div class="row"><span class="tx"><b>${esc(e.name)}</b><small>${esc(e.tel)}</small></span>${callBtns(e.tel)}</div>`).join('')}</div>`;
    h += `<p class="src">${esc(D.sds.supplier)} 安全資料表，製表日期 ${esc(D.sds.date)}</p>`;
    return { title: 'SDS 安全資料表', html: h };
  }
  function sdsView(id) {
    const p = D.sds.products.find(x => x.id === id);
    if (!p) return notFound();
    const ul = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    let h = `<div class="sds-head" style="background:${esc(p.color)}">
      <div class="nm">${esc(p.name)}</div><div class="un">${esc(p.un)}</div>
      <div class="meta">${esc(p.cls)}・包裝類別 ${esc(p.pg)}・${esc(p.look)}</div>
      <div class="pictos"><span class="signal">${esc(p.signal)}</span>${p.pictos.map(k => PICTO[k] || '').join('')}</div></div>`;
    h += ergBox('all');
    h += `<div class="card sec fire"><h3>🔥 滅火</h3>${ul(p.fire)}</div>`;
    h += `<div class="card sec spill"><h3>🛢️ 洩漏處理</h3>${ul(p.spill)}</div>`;
    h += `<div class="card sec aid"><h3>⛑️ 急救</h3><div class="aid-grid">
      <div><b>吸入</b>${esc(p.aid.inhale)}</div><div><b>皮膚接觸</b>${esc(p.aid.skin)}</div>
      <div><b>眼睛接觸</b>${esc(p.aid.eye)}</div><div><b>食入</b>${esc(p.aid.swallow)}</div></div></div>`;
    h += `<div class="card sec ppe"><h3>🧤 個人防護具</h3><p style="margin:0;font-size:19px">${esc(p.ppe)}</p></div>`;
    h += `<div class="card sec"><h3>📌 特性</h3><dl class="kv"><dt>閃火點</dt><dd>${esc(p.flash)}</dd><dt>外觀</dt><dd>${esc(p.look)}</dd></dl>${ul(p.facts)}</div>`;
    h += `<div class="stack"><a class="btn" href="#/sds/${p.id}/pages">📄 看原始 SDS（共 ${p.pages} 頁）</a>
      <a class="btn ghost" href="files/sds/${p.id}.pdf" target="_blank" rel="noopener">開啟 PDF 檔（需網路）</a></div>`;
    h += `<h2>供應商緊急電話</h2><div class="list">${D.sds.emergency.map(e => `<div class="row"><span class="tx"><b>${esc(e.name)}</b><small>${esc(e.tel)}</small></span>${callBtns(e.tel)}</div>`).join('')}</div>`;
    h += `<p class="src">重點摘自 ${esc(D.sds.supplier)} 安全資料表（${esc(D.sds.date)}），完整內容以原始 SDS 為準</p>`;
    return { title: `${p.name} SDS`, html: h };
  }
  function sdsPagesView(id) {
    const p = D.sds.products.find(x => x.id === id);
    if (!p) return notFound();
    let h = '<div class="pages">';
    for (let i = 1; i <= p.pages; i++) h += `<img src="files/sds/${p.id}/p${i}.jpg" alt="${esc(p.name)} SDS 第 ${i} 頁" width="1100" height="1556" loading="${i <= 2 ? 'eager' : 'lazy'}">`;
    h += '</div><p class="src">兩指可放大。</p>';
    return { title: `${p.name} 原始 SDS`, html: h };
  }

  // ================= 緊急電話 =================
  function countySel(id) {
    const c = county();
    return `<div class="county"><label for="${id}">所在縣市</label><select id="${id}" data-county>${D.contacts.counties.map(x => `<option${x === c ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>`;
  }
  function telView() {
    const d = dispatch();
    const chain = [d ? { role: '值班調度', title: d.title, name: d.name, mobile: d.mobile } : null, ...D.app.chain].filter(Boolean);
    let h = `<h2>事故通報順序</h2><div class="list chain">${chain.map((c, i) => `<div class="row"><span class="ic">${i + 1}</span>
      <span class="tx"><b>${esc(c.name)}</b><small>${esc(c.role)}・${esc(c.title)}</small></span>${callBtns(c.mobile)}</div>`).join('')}</div>
      <p class="src" style="margin-top:-4px">依 ${esc(D.app.sources.chain)}：司機先通報調度，再由調度往上通報</p>`;
    h += `<h2>外部單位</h2><div class="list">${D.app.external.map(e => `<div class="row"><span class="tx"><b>${esc(e.name)}</b><small>${esc(e.tel)}${e.note ? '・' + esc(e.note) : ''}</small></span>${callBtns(e.tel)}</div>`).join('')}</div>`;
    const c = county();
    h += `<h2>依縣市查詢</h2>${countySel('tc')}<div class="cats">`;
    for (const cat of D.contacts.categories) {
      const n = cat.id === 'osh' ? cat.items.length : cat.items.filter(i => i.counties.includes(c)).length;
      h += `<a class="cat" href="#/tel/${cat.id}"><span class="i">${cat.icon}</span>${esc(cat.name)}<small>${cat.id === 'osh' ? '全國' : esc(c)} ${n} 筆</small></a>`;
    }
    h += `<a class="cat" href="#/tel/tire"><span class="i">🛞</span>爆胎搶修<small>${D.contacts.tire.length} 筆</small></a>`;
    h += `<a class="cat" href="#/tel/tow"><span class="i">🛣️</span>國道拖救<small>特約 ${D.tow.items.length} 家</small></a></div>`;
    const inChain = new Set(chain.map(x => x.name));
    const others = D.contacts.company.filter(x => !inChain.has(x.name));
    h += `<h2>公司其他電話</h2><div class="list">${others.map(x => `<div class="row"><span class="tx"><b>${esc(x.name)}</b><small>${esc(x.unit)}・${esc(x.title)}</small></span><span class="acts">${callBtns(x.mobile)}</span></div>`).join('')}
      ${D.app.mgmt.map(x => `<div class="row"><span class="tx"><b>${esc(x.name)}</b><small>${esc(x.tel)}</small></span>${callBtns(x.tel)}</div>`).join('')}
      ${D.contacts.company[0] && D.contacts.company[0].tel ? `<div class="row"><span class="tx"><b>台中廠總機</b><small>${esc(D.contacts.company[0].tel)}</small></span>${callBtns(D.contacts.company[0].tel)}</div>` : ''}</div>`;
    h += `<h2>SDS 供應商</h2><div class="list">${D.sds.emergency.map(e => `<div class="row"><span class="tx"><b>${esc(e.name)}</b><small>${esc(e.tel)}</small></span>${callBtns(e.tel)}</div>`).join('')}</div>`;
    h += `<p class="src">資料來源：${esc(D.app.sources.contacts)}（更新日期 ${esc(D.contacts.updated)}）</p>`;
    return { title: '緊急電話', html: h };
  }
  function linkify(s) { return esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`); }
  function entHtml(i) {
    return `<div class="ent" data-s="${esc((i.name + ' ' + (i.addr || '') + ' ' + (i.tel || '')).toLowerCase())}"><div class="nm">${esc(i.name)}</div>
      ${i.addr ? `<div class="ad">${esc(i.addr)}</div>` : ''}${i.note ? `<div class="nt">${esc(i.note)}</div>` : ''}
      <div class="acts">${callBtns(i.tel, true)}${i.tel2 ? callBtns(i.tel2, true) : ''}${i.addr ? `<a class="call nav" href="${mapUrl(i.addr)}" target="_blank" rel="noopener">🧭 導航</a>` : ''}</div></div>`;
  }
  // 國道特約拖救：依區段、只看可拖大型車
  function towView(q) {
    const T = D.tow, s = Number(q.s) || 0, big = q.big !== '0', c = county();
    const link = (ns, nb) => { const p = [ns ? 's=' + ns : '', nb ? '' : 'big=0'].filter(Boolean).join('&'); return '#/tel/tow' + (p ? '?' + p : ''); };
    const ent = i => `<div class="ent" data-s="${esc([i.name, i.addr, i.county, i.free, i.tel].join(' ').toLowerCase())}"><div class="nm">${esc(i.name)}</div>
      <div class="tags">${i.large ? '<span class="badge ok">大型 ✔</span>' : '<span class="badge warn">只拖小型</span>'}<span class="badge">${i.secs.length ? '區段 ' + i.secs.join('、') : '區段未標示'}</span></div>
      ${i.addr ? `<div class="ad">${esc(i.addr)}</div>` : ''}${i.note ? `<div class="nt">⚠ ${esc(i.note)}</div>` : ''}
      <div class="acts">${i.free ? callBtns(i.free, true) : ''}${i.tel ? callBtns(i.tel, true) : ''}${i.addr ? `<a class="call nav" href="${mapUrl(i.addr)}" target="_blank" rel="noopener">🧭 導航</a>` : ''}</div></div>`;
    const sort = list => list.sort((a, b) => ((b.county === c) - (a.county === c)) || (Math.min(...a.secs, 9) - Math.min(...b.secs, 9)) || a.name.localeCompare(b.name, 'zh-Hant'));
    const ok = i => !big || i.large;
    let h = `<div class="note small">國道上故障需要拖救：<b>先通報調度</b>，再依所在區段撥特約廠商（優先撥 0800 免付費）。曳引車／油罐車請找標示「大型 ✔」的廠商。</div>`;
    h += `<h2>所在區段</h2><div class="chips">${[0, ...T.sections.map(x => x.n)].map(n =>
      `<a class="chip${n === s ? ' on' : ''}" href="${link(n, big)}" data-replace>${n ? (n === 7 ? '7（國5）' : n) : '全部'}</a>`).join('')}</div>`;
    const sec = T.sections.find(x => x.n === s);
    h += sec ? `<div class="note blue small"><b>第 ${s} 區段</b><br>${sec.roads.map(esc).join('<br>')}<br><span class="muted">上、下游各放寬一個交流道為緩衝區，鄰近區段的拖救車也可支援</span></div>`
      : `<div class="note blue small">台中附近：國道1號以<b>台中交流道</b>、國道3號以<b>和美交流道</b>為第 3／第 4 區段分界；國道4號屬第 3 區段，國道6號屬第 4 區段。</div>`;
    h += `<div class="chips"><a class="chip${big ? ' on' : ''}" href="${link(s, !big)}" data-replace>🚛 只看可拖大型車</a></div>`;
    const main = sort(T.items.filter(i => ok(i) && (!s || i.secs.includes(s))));
    const unl = s ? sort(T.items.filter(i => ok(i) && !i.secs.length)) : [];
    if (main.length + unl.length > 6) h += `<input class="search" type="search" placeholder="搜尋名稱、地址、電話" data-filter aria-label="搜尋">`;
    h += `<div id="ents"><div class="list">${main.map(ent).join('') || '<div class="note">這個區段沒有符合的廠商。</div>'}</div>`;
    if (unl.length) h += `<h2>區段未標示（只列在全區表）</h2><div class="list">${unl.map(ent).join('')}</div>`;
    h += `</div><p class="src">資料來源：${esc(T.source)}；區段依${esc(T.rule)}（整理 ${esc(T.updated)}）。標示 ⚠ 者為各表資料不一致，待核對。</p>`;
    return { title: '🛣️ 國道特約拖救', html: h };
  }
  function telCatView(id, q) {
    if (id === 'tow') return towView(q);
    if (id === 'tire') {
      return { title: '🛞 爆胎搶修', html: `<div class="list">${D.contacts.tire.map(t => entHtml({ name: t.name, tel: fmtTel(t.tel), note: t.type })).join('')}</div>` };
    }
    const cat = D.contacts.categories.find(c => c.id === id);
    if (!cat) return notFound();
    const c = county();
    const nationwide = cat.id === 'osh';
    const all = nationwide || q.all === '1';
    const items = all ? cat.items : cat.items.filter(i => i.counties.includes(c));
    let h = nationwide ? '' : countySel('cc');
    if (cat.note) h += `<div class="note">${linkify(cat.note)}</div>`;
    if (items.length > 6) h += `<input class="search" type="search" placeholder="搜尋名稱、地址" data-filter aria-label="搜尋">`;
    h += items.length ? `<div class="list" id="ents">${items.map(entHtml).join('')}</div>` : `<div class="note">${esc(c)} 沒有${esc(cat.name)}資料。</div>`;
    if (!nationwide) {
      h += all ? `<a class="btn ghost" href="#/tel/${id}" data-replace>只看 ${esc(c)}</a>`
        : `<a class="btn ghost" href="#/tel/${id}?all=1" data-replace>顯示全部縣市（${cat.items.length} 筆）</a>`;
    }
    h += `<p class="src">資料來源：${esc(D.app.sources.contacts)}（${esc(D.contacts.updated)}）</p>`;
    return { title: `${cat.icon} ${cat.name}${all && !nationwide ? '（全部）' : ''}`, html: h };
  }

  // ================= 證件 =================
  function certView(parts, q) {
    if (parts[1] === 'add' || parts[1] === 'edit') return certEditView(parts, q);
    const up = parts[1] === 'u' ? U.find(x => x.id === parts[2]) : null;
    const kind = up ? up.kind : parts[1] === 't' ? 't' : 'd';
    const dr = driver(), tk = tank();
    const cnt = k => (k === 'd' ? D.fleet.drivers.length : D.fleet.tanks.length) + U.filter(u => u.kind === k).length;
    let h = `<div class="tabs"><a href="#/cert/d" data-replace class="${kind === 'd' ? 'on' : ''}">運送證（${cnt('d')}）</a>
      <a href="#/cert/t" data-replace class="${kind === 't' ? 'on' : ''}">桶槽證（${cnt('t')}）</a></div>`;
    h += `<a class="btn ghost" style="margin-bottom:12px" href="#/cert/add?k=${kind}">📷 上傳${KIND[kind]}照片</a>`;
    const mineUp = U.filter(u => u.kind === kind).sort((a, b) => roc(a.expires) - roc(b.expires));
    if (mineUp.length) {
      h += `<h2>我上傳的（只存在這支手機）</h2><div class="list">${mineUp.map(u => {
        const e = expiry(u.expires);
        return `<a class="row" href="#/cert/u/${esc(u.id)}"><img class="thumb" src="${upUrl(u)}" alt="">
          <span class="tx"><b>${esc(u.name)}</b><small>有效至 ${esc(u.expires)}${u.note ? '・' + esc(u.note) : ''}</small></span>
          <span class="badge ${e.cls}">${esc(e.badge)}</span></a>`;
      }).join('')}</div><h2>公司提供</h2>`;
    }
    const newer = (k, key, exp) => { const b = best(k, key, exp); return b && b.up ? `<br>📱 手機上有較新的證件（至 ${esc(b.expires)}）` : ''; };
    const by = (mine) => (a, b) => (mine(b) - mine(a)) || (roc(a.expires) - roc(b.expires));
    if (kind === 'd') {
      const list = [...D.fleet.drivers].sort(by(x => dr && x.id === dr.id));
      h += `<div class="list">${list.map(x => {
        const e = expiry(x.expires);
        return `<a class="row" href="#/cert/d/${x.id}"><img class="thumb" src="${esc(x.img)}" alt="" loading="lazy">
          <span class="tx"><b>${esc(x.name)}${dr && x.id === dr.id ? '<span class="mine">我</span>' : ''}</b><small>${esc(x.type)}・有效至 ${esc(x.expires)}${newer('d', x.name, x.expires)}</small></span>
          <span class="badge ${e.cls}">${esc(e.badge)}</span></a>`;
      }).join('')}</div><p class="src">危險物品運送人員訓練證明書；身分證（駕照號碼）、出生日期、住址已遮蔽</p>`;
    } else {
      const list = [...D.fleet.tanks].sort(by(x => tk && x.plate === tk.plate));
      h += `<div class="list">${list.map(x => {
        const e = expiry(x.expires);
        return `<a class="row" href="#/cert/t/${encodeURIComponent(x.plate)}"><img class="thumb" src="${esc(x.img)}" alt="" loading="lazy">
          <span class="tx"><b>${esc(x.plate)}${tk && x.plate === tk.plate ? '<span class="mine">今日</span>' : ''}</b><small>${x.fuel ? esc(x.fuel) + '・' : ''}序號 ${esc(x.serial)}・至 ${esc(x.expires)}${newer('t', x.plate, x.expires)}</small></span>
          <span class="badge ${e.cls}">${esc(e.badge)}</span></a>`;
      }).join('')}</div><p class="src">罐槽體合格證明；點選可全螢幕出示</p>`;
    }
    h += `<p class="src">證件資料更新 ${esc(D.fleet.updated)}</p>`;
    const v = { title: '證件', html: h };
    if (up) v.after = () => openViewer('u', up.id);
    else if (parts[2] && parts[1] !== 'u') v.after = () => openViewer(kind, parts[2]);
    return v;
  }
  let wake = null;
  function openViewer(kind, id) {
    if (kind === 'u') return openUpViewer(id);
    const x = kind === 'd' ? D.fleet.drivers.find(d => d.id === id) : D.fleet.tanks.find(t => t.plate === id);
    if (!x) return;
    const e = expiry(x.expires);
    const name = kind === 'd' ? x.name : x.plate;
    const info = kind === 'd'
      ? `危險物品運送人員訓練證明書<br>${esc(x.type)}・有效日期 <b>${esc(x.expires)}</b> <span class="badge ${e.cls}">${esc(e.text)}</span>`
      : `罐槽體合格證明・序號 ${esc(x.serial)}・${Number(x.liters).toLocaleString()} 公升<br>有效期限 <b>${esc(x.expires)}</b> <span class="badge ${e.cls}">${esc(e.text)}</span>${x.note ? `<br><small>${esc(x.note)}</small>` : ''}`;
    showViewer(name, x.img, info);
  }
  function openUpViewer(id) {
    const u = U.find(x => x.id === id);
    if (!u) return;
    const e = expiry(u.expires);
    const info = `${KIND[u.kind]}（這支手機上傳）・有效期限 <b>${esc(u.expires)}</b> <span class="badge ${e.cls}">${esc(e.text)}</span>
      ${u.note ? `<br><small>${esc(u.note)}</small>` : ''}
      <div class="vacts"><button data-act="uedit" data-id="${esc(u.id)}">✎ 修改</button><button data-act="ushare" data-id="${esc(u.id)}">📤 傳給管理員</button><button data-act="udel" data-id="${esc(u.id)}">🗑 刪除</button></div>
      <div class="small" id="vmsg"></div>`;
    showViewer(u.name, upUrl(u), info);
  }
  function showViewer(name, img, info) {
    V.innerHTML = `<div class="vtop"><b>${esc(name)}</b><button data-act="rot">↻ 旋轉</button><button data-act="vclose">✕ 關閉</button></div>
      <div class="vimg"><img src="${esc(img)}" alt="${esc(name)} 證件"></div><div class="vinfo">${info}</div>`;
    V.hidden = false;
    document.body.style.overflow = 'hidden';
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {});
  }
  function closeViewer() {
    if (V.hidden) return;
    V.hidden = true; V.innerHTML = '';
    document.body.style.overflow = '';
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }

  // ================= 上傳證件（只存在這支手機） =================
  let UP = null;   // 上傳／修改中的草稿
  function clearUP() {
    if (UP && UP.ownUrl && UP.url) URL.revokeObjectURL(UP.url);
    UP = null;
  }
  function certEditView(parts, q) {
    const editing = parts[1] === 'edit' ? U.find(x => x.id === parts[2]) : null;
    if (parts[1] === 'edit' && !editing) return notFound();
    const key = editing ? 'e:' + editing.id : 'a';
    if (!UP || UP.key !== key) {
      clearUP();
      const kind = editing ? editing.kind : (q.k === 't' ? 't' : 'd');
      const [y, m, d] = editing ? editing.expires.split('.') : ['', '', ''];
      UP = {
        key, id: editing ? editing.id : null, kind, rot: 0, src: null, busy: false,
        blob: editing ? editing.blob : null, url: editing ? upUrl(editing) : '', ownUrl: false,
        name: editing ? editing.name : defaultUpName(kind), y: y ? String(+y) : '', m: m ? String(+m) : '', d: d ? String(+d) : '', note: editing ? (editing.note || '') : ''
      };
    }
    let h = '';
    if (!UP.id) {
      h += `<div class="tabs">${['d', 't'].map(k => `<a href="#" data-act="ukind" data-v="${k}" class="${UP.kind === k ? 'on' : ''}">${KIND[k]}</a>`).join('')}</div>`;
    }
    h += `<h2>1. 證件照片</h2>`;
    if (UP.busy) h += '<div class="note blue">照片處理中…</div>';
    else if (UP.url) {
      h += `<div class="card" style="padding:8px"><img class="upimg" src="${UP.url}" alt="證件照片預覽"></div>
        <div class="btn-row" style="margin-bottom:6px"><button class="btn ghost sm" data-act="urot">↻ 旋轉</button><button class="btn ghost sm" data-act="upick">📷 重拍／換照片</button></div>
        <p class="src" style="margin-top:0">兩指可放大照片，看清楚有效日期。</p>`;
    } else {
      h += `<button class="btn blue" style="width:100%" data-act="upick">📷 拍照或選擇照片</button>
        <p class="src">證件放平、避免反光，整張拍進畫面。</p>`;
    }
    h += '<input type="file" accept="image/*" id="upfile" hidden>';
    if (UP.kind === 'd') {
      h += `<h2>2. 姓名</h2><input type="text" data-u="name" value="${esc(UP.name)}" autocomplete="name" aria-label="姓名">`;
    } else {
      h += `<h2>2. 車號</h2><div class="grid2">${D.fleet.tanks.map(t => `<button class="pick${normKey(UP.name) === normKey(t.plate) ? ' on' : ''}" data-act="uplate" data-v="${esc(t.plate)}">${esc(t.plate)}</button>`).join('')}</div>
        <label class="field"><span>其他車號（不在上面時輸入）</span><input type="text" data-u="name" value="${esc(UP.name)}" autocapitalize="characters" aria-label="車號"></label>`;
    }
    h += `<h2>3. 有效日期（照片上的「有效日期／有效期限」）</h2>
      <div class="rocdate">民國<input type="text" inputmode="numeric" maxlength="3" data-u="y" value="${esc(UP.y)}" aria-label="民國年" placeholder="117">年
      <input type="text" inputmode="numeric" maxlength="2" data-u="m" value="${esc(UP.m)}" aria-label="月" placeholder="7">月
      <input type="text" inputmode="numeric" maxlength="2" data-u="d" value="${esc(UP.d)}" aria-label="日" placeholder="8">日</div>
      <div class="small" id="upstat" style="margin:8px 2px 0;min-height:28px"></div>`;
    h += `<label class="field" style="margin-top:8px"><span>備註（選填，例如：新證、補發）</span><input type="text" data-u="note" value="${esc(UP.note)}"></label>`;
    h += `<button class="btn red" style="width:100%" data-act="usave">💾 儲存到這支手機</button><div class="small" id="upmsg" style="color:var(--red);font-weight:700;margin-top:8px"></div>`;
    h += `<p class="src">照片只存在這支手機，不會上傳到網路；換手機或清除瀏覽器資料會消失，建議把 App 加到主畫面。需要更新公司正式資料時，可在證件畫面按「傳給管理員」。</p>`;
    return { title: editing ? `修改${KIND[UP.kind]}` : `上傳${KIND[UP.kind]}`, html: h, after: updStat };
  }
  function defaultUpName(kind) {
    if (kind === 'd') { const dr = driver(); return dr ? (dr.id === 'other' ? (S.otherName || '') : dr.name) : ''; }
    const tk = tank(); return tk ? tk.plate : '';
  }
  function upDate() {
    const y = +UP.y, m = +UP.m, d = +UP.d;
    if (!(y >= 80 && y <= 199 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const dt = new Date(y + 1911, m - 1, d);
    if (dt.getMonth() !== m - 1) return null;          // 例如 2 月 30 日
    return `${y}.${pad(m)}.${pad(d)}`;
  }
  function updStat() {
    const el = $('#upstat'); if (!el || !UP) return;
    const s = upDate();
    if (!s) { el.textContent = (UP.y || UP.m || UP.d) ? '日期還不完整或不正確' : ''; el.className = 'small muted'; return; }
    const e = expiry(s);
    el.className = 'small';
    el.innerHTML = `民國 ${esc(s)} <span class="badge ${e.cls}">${esc(e.text)}</span>`;
  }
  async function loadImg(b) {
    if (window.createImageBitmap) { try { return await createImageBitmap(b, { imageOrientation: 'from-image' }); } catch (e) { /* 改用 Image */ } }
    const url = URL.createObjectURL(b);
    const img = new Image(); img.src = url;
    await img.decode();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return img;
  }
  function toJpeg(src, rot) {
    const max = 1600, s = Math.min(1, max / Math.max(src.width, src.height));
    const w = Math.round(src.width * s), h = Math.round(src.height * s), turn = rot % 180 !== 0;
    const c = document.createElement('canvas'); c.width = turn ? h : w; c.height = turn ? w : h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(src, -w / 2, -h / 2, w, h);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('照片轉檔失敗')), 'image/jpeg', 0.85));
  }
  async function makeDraft() {
    const blob = await toJpeg(UP.src, UP.rot);
    if (UP.ownUrl && UP.url) URL.revokeObjectURL(UP.url);
    UP.blob = blob; UP.url = URL.createObjectURL(blob); UP.ownUrl = true;
  }
  async function onFile(file) {
    if (!file || !UP) return;
    const mine = UP;
    mine.busy = true; render();
    let err = '';
    try { mine.src = await loadImg(file); mine.rot = 0; if (UP === mine) await makeDraft(); }
    catch (e) { err = '無法讀取這張照片，請改用相機拍照或換一張'; }
    mine.busy = false;
    if (UP === mine) { render(); if (err) { const m = $('#upmsg'); if (m) m.textContent = err; } }
  }
  async function saveUpload() {
    const say = t => { const m = $('#upmsg'); if (m) m.textContent = t; };
    if (!UP.blob) return say('請先拍照或選擇照片');
    const name = UP.name.trim();
    if (!name) return say(UP.kind === 'd' ? '請輸入姓名' : '請選擇或輸入車號');
    const exp = upDate();
    if (!exp) return say('請輸入正確的有效日期（民國 年／月／日）');
    const now = new Date().toISOString();
    const old = UP.id ? U.find(x => x.id === UP.id) : null;
    const rec = {
      id: UP.id || 'u' + Date.now().toString(36), kind: UP.kind, name: UP.kind === 't' ? name.toUpperCase() : name,
      expires: exp, note: UP.note.trim(), blob: UP.blob, created: old ? old.created : now, updated: now
    };
    try { await DB.put(rec); }
    catch (e) { return say('儲存失敗：手機空間不足，或瀏覽器在無痕模式。'); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await reloadUploads();
    const editing = !!UP.id;
    clearUP();
    if (editing && stack.length > 1) history.back();
    else { replacing = true; location.replace('#/cert/u/' + rec.id); }
  }
  async function shareUpload(u) {
    const say = t => { const m = $('#vmsg'); if (m) m.textContent = t; };
    const text = `【證件更新】${KIND[u.kind]}：${u.name}，有效日期 ${u.expires}${u.note ? `（${u.note}）` : ''}`;
    const fname = `${KIND[u.kind]}_${u.name}_${u.expires.replace(/\./g, '')}.jpg`;
    try {
      const file = new File([u.blob], fname, { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = upUrl(u); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    const ok = await copyText(text);
    say(`這支手機不支援直接分享：已下載照片${ok ? '並複製說明文字' : ''}，請自行用 LINE 傳給管理員。`);
  }
  async function deleteUpload(u) {
    if (!confirm(`確定刪除「${u.name}」的${KIND[u.kind]}照片？\n刪除後無法復原。`)) return;
    try { await DB.del(u.id); } catch (e) { /* 已不存在 */ }
    for (const [k, v] of urlCache) if (k.startsWith(u.id + ':')) { URL.revokeObjectURL(v); urlCache.delete(k); }
    await reloadUploads();
    if (stack.length > 1) history.back();
    else { replacing = true; location.replace('#/cert/' + u.kind); }
  }

  // ================= 運務員手冊（Q2T002，獨立章節，不影響其他功能） =================
  // 資料：data/manual.json，第一次打開手冊才載入；照片：files/manual/（tools/build-manual-photos.ps1 產生，臉部已打馬賽克）
  const MAN = { d: null, p: null };
  const loadManual = () => MAN.p || (MAN.p = fetch('data/manual.json').then(r => { if (!r.ok) throw new Error('manual.json ' + r.status); return r.json(); })
    .then(j => (MAN.d = j)).catch(e => { MAN.p = null; throw e; }));
  const UNIT_NAME = { oil: '油運', container: '貨櫃' };
  // 內文：**粗體** 標成紅字重點，換行照原樣
  const manText = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b class="hl">$1</b>').replace(/\n/g, '<br>');
  const unitBadge = s => s.unit ? `<span class="badge man-u${s.unit === S.unit ? ' ok' : ''}">${esc(UNIT_NAME[s.unit] || '')}</span>` : '';
  // 自己單位的作業排最前面（油運：台塑、中油；貨櫃：貨櫃平台、裝櫃），接著是共通的，最後是另一個單位的
  const manOrder = secs => secs.map((s, i) => ({ s, k: (s.unit ? (s.unit === S.unit ? 0 : 2) : 1) * 100 + i })).sort((a, b) => a.k - b.k).map(x => x.s);
  // 搜尋用：節的標題＋全部內文
  const manSearch = s => [s.no, s.title, ...s.body.flatMap(x => [x.h, x.p, x.warn, x.t, ...(x.ol || []), ...(x.dl || []).flat(), ...(x.steps || []).flatMap(y => [y.t, y.d])])]
    .filter(Boolean).join(' ').replace(/\*\*/g, '').toLowerCase();
  function manBlocks(body) {
    return body.map(x => {
      if (x.h) return `<h4>${esc(x.h)}</h4>`;
      if (x.p) return `<p>${manText(x.p)}</p>`;
      if (x.warn) return `<div class="note">${manText(x.warn)}</div>`;
      if (x.ol) return `<ol class="man-ol">${x.ol.map(i => `<li>${manText(i)}</li>`).join('')}</ol>`;
      if (x.dl) return `<dl class="man-dl">${x.dl.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${manText(v)}</dd>`).join('')}</dl>`;
      if (x.steps) {
        return `<ol class="steps man-steps">${x.steps.map(s => `<li><div class="st">${esc(s.t)}</div>${s.d ? `<div class="sd">${manText(s.d)}</div>` : ''}
          ${s.img ? `<img src="files/manual/${esc(s.img)}" alt="${esc(s.t)}" loading="lazy">` : ''}${s.a ? actBtn(s.a) : ''}</li>`).join('')}</ol>`;
      }
      if (x.see) return `<a class="btn ghost sm man-see" href="${esc(x.see)}">${esc(x.t)} ›</a>`;
      if (x.a) return `<div class="man-act">${actBtn(x.a)}</div>`;
      return '';
    }).join('');
  }
  function manualView(parts, q) {
    if (!MAN.d) {
      return {
        title: '📘 運務員手冊', html: '<div class="loading">載入中…</div>',
        after() {
          loadManual().then(() => { if (parseHash().parts[0] === 'manual') render(); }).catch(e => {
            if (parseHash().parts[0] !== 'manual') return;
            main.innerHTML = `<div class="note red">手冊載入失敗（${esc(e.message)}）。<br>第一次打開手冊需要網路，請確認連線後重試。</div>
              <button class="btn" data-act="manretry" style="width:100%">重試</button>`;
          });
        }
      };
    }
    return parts[1] ? manChapterView(parts[1], q) : manListView();
  }
  function manListView() {
    const M = MAN.d;
    let h = `<div class="note blue small">${esc(M.note)}</div>
      <input class="search" type="search" placeholder="搜尋手冊（例如：滅火器、接地線）" data-filter aria-label="搜尋手冊">`;
    h += '<div id="ents">' + M.chapters.map(c => `<div class="list" data-grp>
      <a class="row man-ch" href="#/manual/${c.id}"><span class="ic">${c.icon}</span><span class="tx"><b>${esc(c.no)}、${esc(c.title)}</b></span><span class="go">›</span></a>
      ${manOrder(c.sections).map(s => `<a class="ent man-sec" href="#/manual/${c.id}?s=${s.id}" data-s="${esc(manSearch(s))}"><span class="no">${esc(s.no || '')}</span><span class="t">${esc(s.title)}</span>${unitBadge(s)}</a>`).join('')}
      </div>`).join('') + '</div><div class="note" id="noent" hidden>找不到符合的內容。</div>';
    h += `<p class="src">${esc(M.code)} ${esc(M.title)}（${esc(M.edition)} 版，${esc(M.issuer)}）。${esc(M.omitted)}</p>`;
    return { title: '📘 運務員手冊', html: h };
  }
  function manChapterView(id, q) {
    const M = MAN.d, i = M.chapters.findIndex(c => c.id === id), c = M.chapters[i];
    if (!c) return notFound();
    const secs = manOrder(c.sections);
    let h = secs.map(s => `<details class="man-s" id="s-${esc(s.id)}"${secs.length === 1 || q.s === s.id ? ' open' : ''}>
      <summary><span class="no">${esc(s.no || '')}</span><span class="t">${esc(s.title)}</span>${unitBadge(s)}</summary>
      <div class="man-b">${manBlocks(s.body)}</div></details>`).join('');
    const prev = M.chapters[i - 1], next = M.chapters[i + 1];
    h += `<div class="btn-row man-nav">${prev ? `<a class="btn ghost sm" href="#/manual/${prev.id}" data-replace>‹ 上一章</a>` : ''}${next ? `<a class="btn ghost sm" href="#/manual/${next.id}" data-replace>下一章 ›</a>` : ''}</div>`;
    h += `<p class="src">${esc(M.note)}</p>`;
    return {
      title: `${c.icon} ${c.title}`, html: h,
      // 從清單或搜尋點進來：直接捲到那一節（路由切換時會先捲回頂端，所以延後一點）
      after() { const el = q.s && document.getElementById('s-' + q.s); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 0); }
    };
  }

  // ================= 國道里程換算（GPS → 國道幾 K、哪兩個交流道之間） =================
  // 資料：data/fwy.json（tools/build-fwy.ps1 由高公局開放資料產生），第一次用到才載入；離線也能算
  const DIRN = { S: '南向', N: '北向', E: '東向', W: '西向' };
  const FWY = (() => {
    let p = null, secs = [], dirs = {};
    const KY = 110574;
    const load = () => p || (p = fetch('data/fwy.json').then(r => { if (!r.ok) throw new Error('fwy ' + r.status); return r.json(); }).then(j => {
      secs = j.secs.map(([ri, dir, a, b, k0, k1, c]) => {
        const n = c.length / 2, x = new Float64Array(n), y = new Float64Array(n);
        let X = 0, Y = 0, x0 = 180, y0 = 90, x1 = -180, y1 = -90;
        for (let i = 0; i < n; i++) {
          X += c[i * 2]; Y += c[i * 2 + 1]; x[i] = X / 1e5; y[i] = Y / 1e5;
          if (x[i] < x0) x0 = x[i]; if (x[i] > x1) x1 = x[i]; if (y[i] < y0) y0 = y[i]; if (y[i] > y1) y1 = y[i];
        }
        const kx = Math.cos((y0 + y1) / 2 * Math.PI / 180) * 111320, cum = new Float64Array(n);
        for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot((x[i] - x[i - 1]) * kx, (y[i] - y[i - 1]) * KY);
        const road = j.roads[ri];
        (dirs[road] = dirs[road] || new Set()).add(dir);
        return { road, dir, a, b, k0, k1, x, y, cum, n, box: [x0, y0, x1, y1] };
      });
      return j;
    }).catch(e => { p = null; throw e; }));
    // 點到路段的最近距離（公尺）、對應里程、該處行車方位角
    function near(s, lat, lng) {
      const kx = Math.cos(lat * Math.PI / 180) * 111320;
      let best = Infinity, along = 0, bear = 0;
      for (let i = 0; i < s.n - 1; i++) {
        const ax = (s.x[i] - lng) * kx, ay = (s.y[i] - lat) * KY, dx = (s.x[i + 1] - s.x[i]) * kx, dy = (s.y[i + 1] - s.y[i]) * KY;
        const l2 = dx * dx + dy * dy;
        let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best) { best = d; along = s.cum[i] + t * (s.cum[i + 1] - s.cum[i]); bear = Math.atan2(dx, dy) * 180 / Math.PI; }
      }
      const len = s.cum[s.n - 1];
      return { d: best, km: s.k0 + (len ? along / len : 0) * (s.k1 - s.k0), bear };
    }
    async function locate(pos) {
      await load();
      const pad = 0.012, hits = [];
      for (const s of secs) {
        if (pos.lat < s.box[1] - pad || pos.lat > s.box[3] + pad || pos.lng < s.box[0] - pad || pos.lng > s.box[2] + pad) continue;
        hits.push(Object.assign({ s }, near(s, pos.lat, pos.lng)));
      }
      hits.sort((a, b) => a.d - b.d);
      const h = hits[0];
      if (!h || h.d > 1000) return null;
      const acc = pos.acc || 0, lim = 80 + Math.min(acc, 150), road = h.s.road;
      // 行車方向：移動中看 GPS 方位；停著時，只有兩個方向的路面離得夠遠才判斷，否則請司機自己選
      let dir = '';
      const opp = hits.find(x => x.s.road === road && x.s.dir !== h.s.dir);
      const diff = a => Math.abs(((pos.heading - a) % 360 + 540) % 360 - 180);
      if (pos.speed > 3 && pos.heading != null && !isNaN(pos.heading)) {
        const c = [h, opp].filter(x => x && x.d < lim).sort((a, b) => diff(a.bear) - diff(b.bear))[0];
        if (c && diff(c.bear) < 60) dir = c.s.dir;
      } else if (opp && opp.d - h.d >= Math.max(30, acc)) dir = h.s.dir;
      const alt = hits.find(x => x.s.road !== road && x.d <= h.d + 40 && x.d < lim);
      const lo = h.s.k0 <= h.s.k1 ? [h.s.a, h.s.k0, h.s.b, h.s.k1] : [h.s.b, h.s.k1, h.s.a, h.s.k0];
      const ic = Math.abs(h.km - lo[1]) <= Math.abs(h.km - lo[3]) ? { name: lo[0], km: lo[1] } : { name: lo[2], km: lo[3] };
      ic.dkm = Math.abs(h.km - ic.km);
      return {
        on: h.d <= lim, d: Math.round(h.d), road, km: Math.round(h.km * 10) / 10, a: lo[0], b: lo[2], dir, ic,
        dirs: ['S', 'N', 'E', 'W'].filter(x => dirs[road].has(x)),
        alt: alt ? { road: alt.s.road, km: Math.round(alt.km * 10) / 10 } : null
      };
    }
    return { load, locate };
  })();

  function locate() {
    if (!navigator.geolocation) { R.gps = '此裝置不支援定位，請看路牌、門牌或地標'; updLoc(); return; }
    R.locating = true; R.gps = '定位中…（請允許位置權限）'; updLoc();
    navigator.geolocation.getCurrentPosition(async p => {
      const c = p.coords, prev = R.fwy;
      R.pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, heading: c.heading, speed: c.speed, t: Date.now() };
      R.gps = `已定位：${R.pos.lat.toFixed(5)}, ${R.pos.lng.toFixed(5)}（誤差約 ${Math.round(c.accuracy)} 公尺）`;
      let f = null;
      try { f = await FWY.locate(R.pos); } catch (e) { R.gps += '；國道里程資料載入失敗'; }
      R.fwy = f;
      R.fdir = f && f.dir ? f.dir : (f && prev && prev.road === f.road ? R.fdir : '');
      R.locating = false; updLoc();
    }, err => {
      R.locating = false;
      R.gps = err.code === 1 ? '未取得位置權限：請在手機設定允許，或看路牌、門牌告訴對方' : '定位失敗：請到空曠處再試，或看路牌、門牌告訴對方';
      updLoc();
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }
  // 國道位置一行文字（簡訊用）；不在國道上回傳空字串
  function locLine() {
    const f = R.fwy;
    if (!f || !f.on) return '';
    return `${f.road} ${R.fdir ? DIRN[R.fdir] + ' ' : ''}${f.km.toFixed(1)}K（${f.a}～${f.b}之間${R.fdir ? '' : '，方向待確認'}）`;
  }
  function fwyHtml() {
    const f = R.fwy;
    if (!R.pos) return R.locating ? '<div class="loc"><b>📍 定位中…</b></div>' : '';
    if (!f) return '<div class="loc"><b>📍 不在國道上</b><small>請看路牌、門牌或明顯地標告訴對方</small></div>';
    if (!f.on) return `<div class="loc"><b>📍 可能不在國道上</b><small>最近的國道：${esc(f.road)} ${f.km.toFixed(1)}K（約 ${f.d} 公尺外）。請看路牌、門牌確認</small></div>`;
    return `<div class="loc fwy"><div class="big">🛣️ ${esc(f.road)} ${R.fdir ? DIRN[R.fdir] + ' ' : ''}${f.km.toFixed(1)}K</div>
      <small>${esc(f.a)}～${esc(f.b)}之間・最近：${esc(f.ic.name)}（${f.ic.km.toFixed(1)}K，約 ${f.ic.dkm.toFixed(1)} 公里）</small>
      ${f.alt ? `<small>上下重疊路段，也可能是 ${esc(f.alt.road)} ${f.alt.km.toFixed(1)}K</small>` : ''}
      <div class="chips">${f.dirs.map(x => `<button class="chip${R.fdir === x ? ' on' : ''}" data-act="fdir" data-v="${x}">${DIRN[x]}</button>`).join('')}</div>
      ${R.fdir ? '' : '<small class="warn">請點選行車方向（看前方路牌）</small>'}
      <small>GPS 推算，可能差 0.1～0.3 公里，以路邊里程牌為準</small></div>`;
  }
  function updLoc() {
    const lb = $('#locbox'); if (lb) lb.innerHTML = fwyHtml();
    const gm = $('#gpsmsg'); if (gm) gm.textContent = R.gps;
    updMsg(); updSosMsg();
  }
  const mapLine = () => `https://maps.google.com/?q=${R.pos.lat.toFixed(5)},${R.pos.lng.toFixed(5)}（誤差約 ${Math.round(R.pos.acc)} 公尺）`;
  const nowText = () => { const n = new Date(); return `${n.getFullYear() - 1911}/${pad(n.getMonth() + 1)}/${pad(n.getDate())} ${pad(n.getHours())}:${pad(n.getMinutes())}`; };

  // ================= 緊急求救（首頁按住 2 秒進入） =================
  function sosText() {
    const dr = driver(), u = unit(), t = trip(), p = product();
    const L = ['【緊急求救】'];
    L.push(`司機：${dr ? dr.name : '（未設定）'}${u ? `（${u.name}）` : ''}`);
    if (t) L.push(`車號：${t.plate}`);
    if (p) L.push(`載運：${p.name}（${p.un}）`);
    L.push(`時間：${nowText()}`);
    const ll = locLine();
    if (ll) L.push(`位置：${ll}`);
    if (R.pos) L.push(`定位：${mapLine()}`);
    else L.push('位置：尚未定位，請回電確認');
    L.push('請立即回電');
    return L.join('\n');
  }
  function sosView() {
    const d = dispatch();
    let h = `<div class="note red"><b>先確認自己安全</b>，離開車輛到安全處，再通報。</div>`;
    h += `<div id="locbox">${fwyHtml()}</div><div class="small muted" id="gpsmsg">${esc(R.gps)}</div>`;
    h += `<div class="stack" style="margin-top:12px">${d ? `<a class="btn blue" id="sossms" href="#">💬 ① 簡訊給調度（附位置）</a>
        <a class="btn green" href="tel:${esc(dial(d.mobile))}">📞 ② 撥給調度 ${esc(d.name)}</a>` : '<a class="btn" href="#/settings">先設定所屬單位</a>'}
      <div class="btn-row"><a class="btn red" href="tel:119">📞 119</a><a class="btn blue" href="tel:110">📞 110</a></div></div>`;
    h += `<div class="note blue small">簡訊會開啟手機的簡訊 App，<b>要再按「傳送」才會送出</b>。</div>`;
    h += ergBox('sos');
    h += `<h2>簡訊內容</h2><div class="msg" id="sosmsg"></div>
      <div class="stack"><button class="btn ghost" data-act="sosloc">📍 重新定位</button><button class="btn ghost" data-act="soscopy">📋 複製內容（貼到 LINE）</button>
      <div class="small muted" id="copymsg"></div><a class="btn ghost" href="#/report">更多狀況：通報小幫手 ›</a></div>`;
    return { title: '🆘 緊急求救', html: h, after: () => { updLoc(); if (!R.locating && (!R.pos || Date.now() - R.pos.t > 60000)) locate(); } };
  }
  function updSosMsg() {
    const m = $('#sosmsg'); if (!m) return;
    const txt = sosText(), d = dispatch(), b = $('#sossms');
    m.textContent = txt;
    if (b && d) b.href = smsHref(dial(d.mobile).split(',')[0], txt);
  }

  // ================= 通報小幫手 =================
  function reportText() {
    const dr = driver(), u = unit(), t = trip(), p = product();
    const L = ['【事故通報】'];
    L.push(`司機：${dr ? dr.name : '（未設定）'}${u ? `（${u.name}）` : ''}`);
    if (t) L.push(`車號：${t.plate}`);
    if (p) L.push(`載運：${p.name}（${p.un}）`);
    L.push(`時間：${nowText()}`);
    L.push(`事故：${R.type || '（請選擇）'}`);
    const st = [R.injury, R.fire, R.leak].filter(Boolean);
    if (st.length) L.push(`狀況：${st.join('、')}`);
    const ll = locLine();
    if (ll) L.push(`位置：${ll}`);
    if (R.place) L.push(`地點：${R.place}`);
    if (R.pos) L.push(`定位：${mapLine()}`);
    if (R.extra) L.push(`補充：${R.extra}`);
    return L.join('\n');
  }
  function smsHref(num, body) { return `sms:${num}${isIOS ? '&' : '?'}body=${encodeURIComponent(body)}`; }
  function reportView() {
    const d = dispatch();
    const chips = (k, opts) => `<div class="chips">${opts.map(o => `<button class="chip${R[k] === o ? ' on' : ''}" data-act="r" data-k="${k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    let h = `<div class="note blue small">勾選狀況後，可一鍵撥號或傳簡訊給調度。簡訊會開啟手機的簡訊 App，<b>要再按「傳送」才會送出</b>。</div>`;
    h += `<h2>事故類型</h2>${chips('type', [...D.procedures.procedures.map(p => p.name), '其他'])}`;
    h += `<h2>現場狀況</h2>${chips('injury', ['無人受傷', '有人受傷'])}${chips('fire', ['未起火', '已起火'])}${chips('leak', ['無洩漏', '有洩漏'])}`;
    h += `<h2>位置</h2><div class="field"><button class="btn blue" data-act="gps">📍 取得目前位置（在國道上會換算成幾 K）</button>
      <div id="locbox">${fwyHtml()}</div><div class="small muted" id="gpsmsg" style="margin-top:6px">${esc(R.gps)}</div></div>
      <label class="field"><span>地點描述（例：國道1號南下170公里、XX加油站前）</span><input type="text" data-r="place" value="${esc(R.place)}"></label>
      <label class="field"><span>補充說明（選填）</span><input type="text" data-r="extra" value="${esc(R.extra)}"></label>`;
    if (!trip()) h += `<div class="note">尚未設定今日車次，通報內容不會有車號與油品。<a href="#/trip">去設定 ›</a></div>`;
    h += `<h2>通報內容</h2><div class="msg" id="msg"></div>`;
    h += `<div class="stack">${d ? `<a class="btn green" href="tel:${esc(dial(d.mobile))}">📞 撥給${esc(d.title)} ${esc(d.name)}</a>
      <a class="btn blue" id="smsbtn" href="#">💬 簡訊傳給 ${esc(d.name)}</a>` : '<a class="btn" href="#/settings">先設定所屬單位</a>'}
      <button class="btn ghost" data-act="copy">📋 複製內容（貼到 LINE）</button><div class="small muted" id="copymsg"></div></div>`;
    return { title: '📣 通報小幫手', html: h, after: updLoc };
  }
  function updMsg() {
    const m = $('#msg'); if (!m) return;
    const txt = reportText();
    m.textContent = txt;
    const d = dispatch(), b = $('#smsbtn');
    if (b && d) b.href = smsHref(dial(d.mobile).split(',')[0], txt);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove(); return ok;
    }
  }

  // ================= 今日車次 =================
  function tripView() {
    if (!T) T = { plate: (S.trip || {}).plate || '', product: (S.trip || {}).product || '' };
    const tk = D.fleet.tanks.find(t => t.plate === T.plate);
    const prods = D.sds.products.filter(p => !tk || !tk.fuel || (tk.fuel === '柴油') === (p.id === 'diesel'));
    if (T.product && !prods.some(p => p.id === T.product)) T.product = '';
    if (!T.product && prods.length === 1) T.product = prods[0].id;
    let h = `<h2>1. 車號（桶槽）</h2><div class="grid2">${D.fleet.tanks.map(t => `<button class="pick${T.plate === t.plate ? ' on' : ''}" data-act="tp" data-v="${esc(t.plate)}">${esc(t.plate)}<small>${esc(t.fuel || '油品未標示')}</small></button>`).join('')}</div>`;
    h += `<h2>2. 載運油品</h2><div class="grid2">${prods.map(p => `<button class="pick${T.product === p.id ? ' on' : ''}" data-act="tprod" data-v="${p.id}">${esc(p.name)}<small>${esc(p.un)}</small></button>`).join('')}</div>`;
    h += `<button class="btn red" style="width:100%" data-act="tsave"${T.plate && T.product ? '' : ' disabled'}>確定</button>`;
    return { title: '今日車次', html: h };
  }

  // ================= 設定 =================
  function settingsView(first) {
    let h = first ? '<div class="note blue">第一次使用：請選擇所屬單位與姓名（之後可在「設定」變更）。</div>' : '';
    h += `<h2>所屬單位（決定調度電話）</h2><div class="grid2">${D.app.units.map(u => `<button class="pick${S.unit === u.id ? ' on' : ''}" data-act="unit" data-v="${u.id}">${esc(u.name)}<small>${esc(u.dispatch.title)} ${esc(u.dispatch.name)}</small></button>`).join('')}</div>`;
    h += `<h2>司機姓名</h2><div class="grid2">${D.fleet.drivers.map(d => `<button class="pick${S.driver === d.id ? ' on' : ''}" data-act="driver" data-v="${d.id}">${esc(d.name)}</button>`).join('')}
      <button class="pick${S.driver === 'other' ? ' on' : ''}" data-act="driver" data-v="other">其他<small>自行輸入</small></button></div>`;
    if (S.driver === 'other') h += `<label class="field"><span>姓名</span><input type="text" id="oname" value="${esc(S.otherName || '')}" autocomplete="name"></label>`;
    if (first) {
      h += `<button class="btn red" style="width:100%" data-act="done"${S.unit ? '' : ' disabled'}>開始使用</button>`;
      return { title: '第一次使用', html: h };
    }
    const t = trip(), pr = product();
    h += `<h2>常用縣市（緊急電話預設）</h2>${countySel('sc')}`;
    h += `<h2>今日車次</h2><div class="list"><a class="row" href="#/trip"><span class="ic">🚛</span><span class="tx"><b>${t ? esc(t.plate) : '未設定'}</b><small>${pr ? esc(pr.name) : '選車號與油品'}</small></span><span class="go">›</span></a></div>`;
    h += `<h2>資料版本</h2><div class="card small">
      應變流程／通報設定：${esc(D.app.dataDate)}<br>電話表：${esc(D.contacts.updated)}<br>證件：${esc(D.fleet.updated)}<br>這支手機上傳的證件：${U.length} 張（只存在本機）<br>SDS 製表：${esc(D.sds.date)}
      ${D.build ? `<br>程式版本：${esc(D.build.version)}（${esc(D.build.built)}）` : ''}</div>
      <div class="stack"><button class="btn ghost" data-act="checkupd">🔄 檢查更新</button><div class="small muted" id="updmsg"></div>
      ${D.app.pinHash ? '<button class="btn ghost" data-act="lock">🔒 鎖定（下次需輸入通行碼）</button>' : ''}</div>
      <p class="src">${esc(D.app.org)}・本 App 資料僅供內部司機使用，請勿外流</p>`;
    return { title: '設定', html: h };
  }

  // ================= 通行碼 =================
  function pinView() {
    return {
      title: D.app.appName,
      html: `<div class="pin"><div class="logo">⚠️</div><h2 style="color:var(--fg);margin:8px 0">${esc(D.app.org)}</h2><p class="muted">請輸入通行碼</p>
        <form id="pinf" autocomplete="off"><input type="password" inputmode="numeric" id="pin" maxlength="12" aria-label="通行碼">
        <div class="err" id="pinerr"></div><button class="btn red" style="width:260px;margin:0 auto">進入</button></form>
        <p class="small muted" style="margin-top:28px">緊急時可直接撥打</p>
        <div class="btn-row" style="max-width:360px;margin:0 auto"><a class="btn red" href="tel:119">119</a><a class="btn blue" href="tel:110">110</a></div></div>`,
      after() {
        const f = $('#pinf'), inp = $('#pin');
        setTimeout(() => inp.focus(), 50);
        f.addEventListener('submit', ev => {
          ev.preventDefault();
          const h = sha256('eapp:' + inp.value.trim());
          if (h === D.app.pinHash) { S.pin = h; save(); render(); }
          else { $('#pinerr').textContent = '通行碼不正確'; inp.value = ''; inp.focus(); }
        });
      }
    };
  }
  // SHA-256（不依賴 crypto.subtle，http 區網測試也能用）
  function sha256(str) {
    const rr = (v, a) => (v >>> a) | (v << (32 - a));
    const K = [], H = [];
    for (let n = 2, c = 0; c < 64; n++) {
      let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; }
      if (p) { if (c < 8) H[c] = (Math.pow(n, 1 / 2) * 4294967296) | 0; K[c++] = (Math.pow(n, 1 / 3) * 4294967296) | 0; }
    }
    const b = new TextEncoder().encode(str), l = b.length;
    const m = new Uint8Array(((l + 9 + 63) >> 6) << 6); m.set(b); m[l] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(m.length - 4, (l * 8) >>> 0); dv.setUint32(m.length - 8, Math.floor(l * 8 / 4294967296));
    const w = new Array(64);
    for (let j = 0; j < m.length; j += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(j + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], c = w[i - 2];
        w[i] = (w[i - 16] + (rr(a, 7) ^ rr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rr(c, 17) ^ rr(c, 19) ^ (c >>> 10))) | 0;
      }
      let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  // ================= 事件 =================
  const ACT = {
    unit(el) { S.unit = el.dataset.v; save(); render(); },
    driver(el) { S.driver = el.dataset.v; save(); render(); },
    done() { if (!S.unit) return; S.setup = true; save(); go('#/'); },
    tp(el) { T.plate = el.dataset.v; render(); },
    tprod(el) { T.product = el.dataset.v; render(); },
    tsave() {
      if (!T || !T.plate || !T.product) return;
      S.trip = { plate: T.plate, product: T.product, date: todayKey() }; save(); T = null;
      if (stack.length > 1) history.back(); else { replacing = true; location.replace('#/'); }
    },
    rot() { const b = $('.vimg', V); if (b) b.classList.toggle('rot'); },
    vclose() { goBack(); },
    r(el) { const k = el.dataset.k, v = el.dataset.v; R[k] = R[k] === v ? '' : v; const y = window.scrollY; render(); window.scrollTo(0, y); },
    gps() { locate(); },
    async copy() { const ok = await copyText(reportText()); const m = $('#copymsg'); if (m) m.textContent = ok ? '已複製，可貼到 LINE 或簡訊' : '無法自動複製，請長按上方文字複製'; },
    fdir(el) { R.fdir = R.fdir === el.dataset.v ? '' : el.dataset.v; updLoc(); },
    sosloc() { if (!R.locating) locate(); },
    async soscopy() { const ok = await copyText(sosText()); const m = $('#copymsg'); if (m) m.textContent = ok ? '已複製，可貼到 LINE 或簡訊' : '無法自動複製，請長按上方文字複製'; },
    soshint() { const h = $('#soshint'); if (h) h.hidden = false; },
    manretry() { render(); },
    async checkupd() {
      const m = $('#updmsg');
      if (!swReg) { if (m) m.textContent = '此瀏覽器不支援離線更新'; return; }
      if (m) m.textContent = '檢查中…';
      try { await swReg.update(); } catch (e) { if (m) m.textContent = '無法連線，請稍後再試'; return; }
      setTimeout(() => { if (m) m.textContent = (swReg.installing || swReg.waiting) ? '有新版本，下載完成後上方會出現「重新載入」' : '已是最新版本'; }, 1500);
    },
    lock() { delete S.pin; save(); render(); },
    // 上傳證件
    upick() { const f = $('#upfile'); if (f) f.click(); },
    ukind(el) { if (!UP || UP.kind === el.dataset.v) return; UP.kind = el.dataset.v; UP.name = defaultUpName(UP.kind); render(); },
    uplate(el) { if (!UP) return; UP.name = el.dataset.v; render(); },
    async urot() {
      if (!UP || !UP.blob || UP.busy) return;
      try { if (!UP.src) UP.src = await loadImg(UP.blob); UP.rot = (UP.rot + 90) % 360; await makeDraft(); } catch (e) { /* 保持原圖 */ }
      const y = window.scrollY; render(); window.scrollTo(0, y);
    },
    usave() { if (UP && !UP.busy) saveUpload(); },
    uedit(el) { go('#/cert/edit/' + encodeURIComponent(el.dataset.id)); },
    ushare(el) { const u = U.find(x => x.id === el.dataset.id); if (u) shareUpload(u); },
    udel(el) { const u = U.find(x => x.id === el.dataset.id); if (u) deleteUpload(u); }
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (a) { e.preventDefault(); const f = ACT[a.dataset.act]; if (f) f(a, e); return; }
    const r = e.target.closest('a[data-replace]');
    if (r) { e.preventDefault(); replacing = true; location.replace(r.getAttribute('href')); }
  });
  // 緊急求救：按住 2 秒才進入（放開、手指滑走都會取消）
  let holdT = null;
  const endHold = () => {
    if (holdT) { clearTimeout(holdT); holdT = null; }
    document.querySelectorAll('.sos-hold.holding').forEach(b => b.classList.remove('holding'));
  };
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('.sos-hold');
    if (!b || (e.pointerType === 'mouse' && e.button !== 0)) return;
    endHold();
    b.classList.add('holding');
    holdT = setTimeout(() => { holdT = null; b.classList.remove('holding'); if (navigator.vibrate) navigator.vibrate(200); go('#/sos'); }, 2000);
  });
  ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, endHold));
  document.addEventListener('pointerleave', e => { if (e.target.classList && e.target.classList.contains('sos-hold')) endHold(); }, true);
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('.sos-hold')) e.preventDefault(); });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-county]')) { S.county = e.target.value; save(); render(); }
    else if (e.target.id === 'upfile') { const f = e.target.files && e.target.files[0]; e.target.value = ''; onFile(f); }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-filter]')) {
      const q = t.value.trim().toLowerCase();
      document.querySelectorAll('#ents .ent').forEach(el => { el.hidden = !!q && !el.dataset.s.includes(q); });
      // 手冊：整章都沒有符合的就把章標題一起藏起來
      const grps = document.querySelectorAll('#ents [data-grp]');
      grps.forEach(g => { g.hidden = !!q && !g.querySelector('.ent:not([hidden])'); });
      const none = $('#noent');
      if (none) none.hidden = !q || [...grps].some(g => !g.hidden);
    } else if (t.id === 'oname') { S.otherName = t.value.trim(); save(); }
    else if (t.dataset.r) { R[t.dataset.r] = t.value.trim(); updMsg(); }
    else if (t.dataset.u && UP) {
      const k = t.dataset.u;
      if (k === 'y' || k === 'm' || k === 'd') {
        t.value = t.value.replace(/\D/g, '');
        UP[k] = t.value; updStat();
        const next = k === 'y' && t.value.length === 3 ? 'm' : k === 'm' && t.value.length === 2 ? 'd' : '';
        if (next) { const n = $(`[data-u="${next}"]`); if (n) n.focus(); }
      } else UP[k] = t.value;
    }
  });
  $('#back').addEventListener('click', goBack);
  $('#gear').addEventListener('click', () => go('#/settings'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !V.hidden) goBack(); });

  // 連線狀態
  const net = () => { $('#net').hidden = navigator.onLine; };
  window.addEventListener('online', net); window.addEventListener('offline', net); net();

  // ---------- Service Worker（離線＋更新提示） ----------
  let swReg = null, wantReload = false;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      swReg = reg;
      const watch = w => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w); });
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => watch(reg.installing));
    }).catch(err => console.warn('SW 註冊失敗', err));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload) location.reload(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && swReg) swReg.update().catch(() => {}); });
  }
  function showUpdate(w) {
    $('#update').hidden = false;
    $('#update-btn').onclick = () => { wantReload = true; w.postMessage('skipWaiting'); setTimeout(() => location.reload(), 3000); };
  }

  // ---------- 啟動 ----------
  loadData().then(render).catch(err => {
    console.error(err);
    main.innerHTML = `<div class="note red">資料載入失敗（${esc(err.message)}）。<br>第一次使用需要網路；請確認連線後重試。</div>
      <button class="btn" id="retry" style="width:100%">重試</button>
      <div class="btn-row" style="margin-top:12px"><a class="btn red" href="tel:119">119</a><a class="btn blue" href="tel:110">110</a></div>`;
    $('#retry').addEventListener('click', () => location.reload());
  });
  window.__eapp = { phones, expiry, sha256, D, S };   // 除錯用
})();

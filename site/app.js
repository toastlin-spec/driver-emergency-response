/* 緊急應變 PWA — 無框架、無建置步驟。資料在 data/*.json */
'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const main = $('#main');
  const V = $('#viewer');
  const D = {};                       // 載入的資料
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
    const names = ['app', 'contacts', 'procedures', 'sds', 'fleet'];
    const got = await Promise.all(names.map(n => fetch(`data/${n}.json`, { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`data/${n}.json ${r.status}`); return r.json();
    })));
    names.forEach((n, i) => { D[n] = got[i]; });
    D.build = await fetch('data/build.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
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
  function goBack() {
    if (stack.length > 1) { history.back(); return; }
    const { parts } = parseHash();
    const target = '#/' + parts.slice(0, -1).join('/');
    if (target === (location.hash || '#/')) return;
    replacing = true; location.replace(target);
  }
  function go(h) { if ((location.hash || '#/') === h) render(); else location.hash = h; }

  let T = null;          // 車次選擇暫存
  const R = { type: '', injury: '', fire: '', leak: '', place: '', extra: '', pos: null, gps: '' };  // 通報小幫手

  function render() {
    if (!D.app) return;
    const { parts, q } = parseHash();
    closeViewer();
    document.body.classList.toggle('locked', locked());
    if (locked()) return show(pinView(), []);
    if (!S.unit || !S.setup) return show(settingsView(true), []);
    if (parts[0] !== 'trip') T = null;
    let v;
    try {
      switch (parts[0] || '') {
        case '': v = homeView(); break;
        case 'proc': v = parts[1] ? procView(parts[1]) : procListView(); break;
        case 'sds': v = !parts[1] ? sdsListView() : parts[2] === 'pages' ? sdsPagesView(parts[1]) : sdsView(parts[1]); break;
        case 'tel': v = parts[1] ? telCatView(parts[1], q) : telView(); break;
        case 'cert': v = certView(parts); break;
        case 'report': v = reportView(); break;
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
    const al = [];
    if (dr && dr.expires) {
      const e = expiry(dr.expires);
      if (e.cls !== 'ok') al.push({ cls: e.cls, href: `#/cert/d/${dr.id}`, text: `你的運送證${e.cls === 'bad' ? '已過期' : '即將到期'}（${dr.expires}，${e.text}）` });
    }
    if (tk) {
      const e = expiry(tk.expires);
      if (e.cls !== 'ok') al.push({ cls: e.cls, href: `#/cert/t/${encodeURIComponent(tk.plate)}`, text: `${tk.plate} 桶槽證${e.cls === 'bad' ? '已過期' : '即將到期'}（${tk.expires}）` });
    }
    const others = [...D.fleet.drivers.filter(d => d.id !== S.driver), ...D.fleet.tanks.filter(x => !tk || x.plate !== tk.plate)]
      .map(x => expiry(x.expires)).filter(e => e.cls !== 'ok');
    if (others.length) al.push({ cls: others.some(e => e.cls === 'bad') ? 'bad' : 'warn', href: '#/cert', text: `車隊另有 ${others.length} 張證件過期或即將到期` });
    h += al.map(a => `<a class="alert ${a.cls}" href="${a.href}"><span class="i">${a.cls === 'bad' ? '⛔' : '⚠️'}</span><span>${esc(a.text)}</span></a>`).join('');

    h += `<div class="tiles">
      <a class="tile t-proc" href="#/proc"><span class="i">🚨</span>事故應變<small>${D.procedures.procedures.length} 種狀況步驟</small></a>
      <a class="tile t-sds" href="${pr ? '#/sds/' + pr.id : '#/sds'}"><span class="i">🧪</span>SDS<small>${pr ? esc(pr.name) : '安全資料表'}</small></a>
      <a class="tile t-tel" href="#/tel"><span class="i">☎️</span>緊急電話<small>${esc(county())}・醫院・消防</small></a>
      <a class="tile t-cert" href="#/cert"><span class="i">🪪</span>證件<small>運送證・桶槽證</small></a>
    </div>
    <a class="wide" href="#/report">📣 通報小幫手<small style="font-weight:500;font-size:15px;opacity:.9">定位＋簡訊</small></a>
    <p class="src">資料日期 ${esc(D.app.dataDate)}・電話表 ${esc(D.contacts.updated)}${D.build ? '・版本 ' + esc(D.build.version) : ''}</p>`;
    return { title: D.app.appName, html: h };
  }

  // ================= 事故應變 =================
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
    h += `<a class="cat" href="#/tel/tire"><span class="i">🛞</span>爆胎搶修<small>${D.contacts.tire.length} 筆</small></a></div>`;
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
  function telCatView(id, q) {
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
  function certView(parts) {
    const kind = parts[1] === 't' ? 't' : 'd';
    const dr = driver(), tk = tank();
    let h = `<div class="tabs"><a href="#/cert/d" data-replace class="${kind === 'd' ? 'on' : ''}">運送證（${D.fleet.drivers.length}）</a>
      <a href="#/cert/t" data-replace class="${kind === 't' ? 'on' : ''}">桶槽證（${D.fleet.tanks.length}）</a></div>`;
    const by = (mine) => (a, b) => (mine(b) - mine(a)) || (roc(a.expires) - roc(b.expires));
    if (kind === 'd') {
      const list = [...D.fleet.drivers].sort(by(x => dr && x.id === dr.id));
      h += `<div class="list">${list.map(x => {
        const e = expiry(x.expires);
        return `<a class="row" href="#/cert/d/${x.id}"><img class="thumb" src="${esc(x.img)}" alt="" loading="lazy">
          <span class="tx"><b>${esc(x.name)}${dr && x.id === dr.id ? '<span class="mine">我</span>' : ''}</b><small>${esc(x.type)}・有效至 ${esc(x.expires)}</small></span>
          <span class="badge ${e.cls}">${esc(e.badge)}</span></a>`;
      }).join('')}</div><p class="src">危險物品運送人員訓練證明書；身分證（駕照號碼）、出生日期、住址已遮蔽</p>`;
    } else {
      const list = [...D.fleet.tanks].sort(by(x => tk && x.plate === tk.plate));
      h += `<div class="list">${list.map(x => {
        const e = expiry(x.expires);
        return `<a class="row" href="#/cert/t/${encodeURIComponent(x.plate)}"><img class="thumb" src="${esc(x.img)}" alt="" loading="lazy">
          <span class="tx"><b>${esc(x.plate)}${tk && x.plate === tk.plate ? '<span class="mine">今日</span>' : ''}</b><small>${x.fuel ? esc(x.fuel) + '・' : ''}序號 ${esc(x.serial)}・至 ${esc(x.expires)}</small></span>
          <span class="badge ${e.cls}">${esc(e.badge)}</span></a>`;
      }).join('')}</div><p class="src">罐槽體合格證明；點選可全螢幕出示</p>`;
    }
    h += `<p class="src">證件資料更新 ${esc(D.fleet.updated)}</p>`;
    const v = { title: '證件', html: h };
    if (parts[2]) v.after = () => openViewer(kind, parts[2]);
    return v;
  }
  let wake = null;
  function openViewer(kind, id) {
    const x = kind === 'd' ? D.fleet.drivers.find(d => d.id === id) : D.fleet.tanks.find(t => t.plate === id);
    if (!x) return;
    const e = expiry(x.expires);
    const name = kind === 'd' ? x.name : x.plate;
    const info = kind === 'd'
      ? `危險物品運送人員訓練證明書<br>${esc(x.type)}・有效日期 <b>${esc(x.expires)}</b> <span class="badge ${e.cls}">${esc(e.text)}</span>`
      : `罐槽體合格證明・序號 ${esc(x.serial)}・${Number(x.liters).toLocaleString()} 公升<br>有效期限 <b>${esc(x.expires)}</b> <span class="badge ${e.cls}">${esc(e.text)}</span>${x.note ? `<br><small>${esc(x.note)}</small>` : ''}`;
    V.innerHTML = `<div class="vtop"><b>${esc(name)}</b><button data-act="rot">↻ 旋轉</button><button data-act="vclose">✕ 關閉</button></div>
      <div class="vimg"><img src="${esc(x.img)}" alt="${esc(name)} 證件"></div><div class="vinfo">${info}</div>`;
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

  // ================= 通報小幫手 =================
  function reportText() {
    const dr = driver(), u = unit(), t = trip(), p = product();
    const n = new Date();
    const L = ['【事故通報】'];
    L.push(`司機：${dr ? dr.name : '（未設定）'}${u ? `（${u.name}）` : ''}`);
    if (t) L.push(`車號：${t.plate}`);
    if (p) L.push(`載運：${p.name}（${p.un}）`);
    L.push(`時間：${n.getFullYear() - 1911}/${pad(n.getMonth() + 1)}/${pad(n.getDate())} ${pad(n.getHours())}:${pad(n.getMinutes())}`);
    L.push(`事故：${R.type || '（請選擇）'}`);
    const st = [R.injury, R.fire, R.leak].filter(Boolean);
    if (st.length) L.push(`狀況：${st.join('、')}`);
    if (R.place) L.push(`地點：${R.place}`);
    if (R.pos) L.push(`定位：https://maps.google.com/?q=${R.pos.lat.toFixed(5)},${R.pos.lng.toFixed(5)}（誤差約 ${Math.round(R.pos.acc)} 公尺）`);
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
    h += `<h2>位置</h2><div class="field"><button class="btn blue" data-act="gps">📍 取得目前位置</button><div class="small muted" id="gpsmsg" style="margin-top:6px">${esc(R.gps)}</div></div>
      <label class="field"><span>地點描述（例：國道1號南下170公里、XX加油站前）</span><input type="text" data-r="place" value="${esc(R.place)}"></label>
      <label class="field"><span>補充說明（選填）</span><input type="text" data-r="extra" value="${esc(R.extra)}"></label>`;
    if (!trip()) h += `<div class="note">尚未設定今日車次，通報內容不會有車號與油品。<a href="#/trip">去設定 ›</a></div>`;
    h += `<h2>通報內容</h2><div class="msg" id="msg"></div>`;
    h += `<div class="stack">${d ? `<a class="btn green" href="tel:${esc(dial(d.mobile))}">📞 撥給${esc(d.title)} ${esc(d.name)}</a>
      <a class="btn blue" id="smsbtn" href="#">💬 簡訊傳給 ${esc(d.name)}</a>` : '<a class="btn" href="#/settings">先設定所屬單位</a>'}
      <button class="btn ghost" data-act="copy">📋 複製內容（貼到 LINE）</button><div class="small muted" id="copymsg"></div></div>`;
    return { title: '📣 通報小幫手', html: h, after: updMsg };
  }
  function updMsg() {
    const m = $('#msg'); if (!m) return;
    const txt = reportText();
    m.textContent = txt;
    const d = dispatch(), b = $('#smsbtn');
    if (b && d) b.href = smsHref(dial(d.mobile).split(',')[0], txt);
  }
  function getGps() {
    const msg = $('#gpsmsg');
    if (!navigator.geolocation) { R.gps = '此裝置不支援定位'; if (msg) msg.textContent = R.gps; return; }
    R.gps = '定位中…（請允許位置權限）'; if (msg) msg.textContent = R.gps;
    navigator.geolocation.getCurrentPosition(p => {
      R.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
      R.gps = `已定位：${R.pos.lat.toFixed(5)}, ${R.pos.lng.toFixed(5)}（誤差約 ${Math.round(R.pos.acc)} 公尺）`;
      const m2 = $('#gpsmsg'); if (m2) m2.textContent = R.gps;
      updMsg();
    }, err => {
      R.gps = err.code === 1 ? '未取得位置權限，請在手機設定允許，或手動輸入地點' : '定位失敗，請到空曠處再試，或手動輸入地點';
      const m2 = $('#gpsmsg'); if (m2) m2.textContent = R.gps;
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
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
      應變流程／通報設定：${esc(D.app.dataDate)}<br>電話表：${esc(D.contacts.updated)}<br>證件：${esc(D.fleet.updated)}<br>SDS 製表：${esc(D.sds.date)}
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
    gps() { getGps(); },
    async copy() { const ok = await copyText(reportText()); const m = $('#copymsg'); if (m) m.textContent = ok ? '已複製，可貼到 LINE 或簡訊' : '無法自動複製，請長按上方文字複製'; },
    async checkupd() {
      const m = $('#updmsg');
      if (!swReg) { if (m) m.textContent = '此瀏覽器不支援離線更新'; return; }
      if (m) m.textContent = '檢查中…';
      try { await swReg.update(); } catch (e) { if (m) m.textContent = '無法連線，請稍後再試'; return; }
      setTimeout(() => { if (m) m.textContent = (swReg.installing || swReg.waiting) ? '有新版本，下載完成後上方會出現「重新載入」' : '已是最新版本'; }, 1500);
    },
    lock() { delete S.pin; save(); render(); }
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (a) { e.preventDefault(); const f = ACT[a.dataset.act]; if (f) f(a, e); return; }
    const r = e.target.closest('a[data-replace]');
    if (r) { e.preventDefault(); replacing = true; location.replace(r.getAttribute('href')); }
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-county]')) { S.county = e.target.value; save(); render(); }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-filter]')) {
      const q = t.value.trim().toLowerCase();
      document.querySelectorAll('#ents .ent').forEach(el => { el.hidden = !!q && !el.dataset.s.includes(q); });
    } else if (t.id === 'oname') { S.otherName = t.value.trim(); save(); }
    else if (t.dataset.r) { R[t.dataset.r] = t.value.trim(); updMsg(); }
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

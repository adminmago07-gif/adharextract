/* DocScan app logic */
(function () {
  'use strict';

  var DOCS = {
    aadhaar: { name: 'Aadhaar', title: 'name', hint: 'Aadhaar ka QR code wala hissa saaf dikhe (front ya back). QR se data bilkul sahi aata hai. Address ke liye back side ki photo bhi le sakte hain.',
      fields: [['name', 'Naam'], ['dob', 'Janm tithi (DOB)'], ['gender', 'Gender'], ['aadhaar', 'Aadhaar (sirf last 4 digit save honge)'], ['co', 'C/O (S/O, D/O, W/O)'], ['address', 'Address', 1], ['pincode', 'Pincode']] },
    pan: { name: 'PAN', title: 'pan', hint: 'PAN card seedha, poora frame mein, bina chamak (glare) ke. Achhi roshni mein photo lein.',
      fields: [['pan', 'PAN number'], ['name', 'Naam'], ['father', 'Pita ka naam'], ['dob', 'Janm tithi (DOB)']] },
    rc: { name: 'RC', title: 'reg_no', hint: 'Chip wali (smart card) RC: pehle front ki photo, phir back ki. Card poora frame mein ho.',
      fields: [['reg_no', 'Vehicle number'], ['owner', 'Owner ka naam'], ['relation', 'S/W/D of'], ['reg_date', 'Registration date'], ['valid_upto', 'Valid upto'], ['chassis', 'Chassis number'], ['engine', 'Engine number'], ['fuel', 'Fuel'], ['maker_model', 'Maker / Model'], ['address', 'Address', 1]] }
  };

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  };
  function say(id, text, kind) { var el = $(id); el.textContent = text || ''; el.className = 'status' + (kind ? ' ' + kind : ''); }

  var S = { token: null, user: null, settings: {}, type: 'aadhaar', photos: [], qrKeys: {}, busy: false };

  /* ---------------- API ---------------- */
  function apiUrl() { return (window.DOCSCAN_CONFIG && window.DOCSCAN_CONFIG.API_URL) || store.get('docscan_api') || ''; }

  async function api(action, payload) {
    var body = Object.assign({ action: action, token: S.token }, payload || {});
    var res;
    try {
      res = await fetch(apiUrl(), { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
    } catch (e) { throw new Error(navigator.onLine === false ? 'Internet nahi hai. Connection check karein.' : 'Server se baat nahi ho payi. Dobara try karein.'); }
    var data;
    try { data = await res.json(); } catch (e) { throw new Error('Server ka jawab samajh nahi aaya (URL sahi hai?)'); }
    if (!data.ok) {
      if (data.error === 'LOGIN_REQUIRED') { logout('Session khatam. Dobara PIN daalein.'); throw new Error('Dobara login karein'); }
      throw new Error(data.error || 'Kuch galat hua');
    }
    return data;
  }

  /* ---------------- screens ---------------- */
  function show(id) { ['v-setup', 'v-login', 'v-app'].forEach(function (v) { $(v).hidden = v !== id; }); }

  function start() {
    if (!apiUrl()) { show('v-setup'); return; }
    S.token = store.get('docscan_token');
    var u = store.get('docscan_user');
    if (S.token && u) {
      try { S.user = JSON.parse(u); } catch (e) { S.user = null; }
      if (S.user) { enterApp(); api('me').then(function (d) { S.user = d.user; S.settings = d.settings || {}; store.set('docscan_user', JSON.stringify(d.user)); applyRole(); }).catch(function () {}); return; }
    }
    showLogin();
  }

  /* setup */
  $('setupForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var url = $('setupUrl').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(url)) { say('setupStatus', 'URL https://script.google.com/macros/s/…/exec jaisa hona chahiye', 'err'); return; }
    store.set('docscan_api', url);
    say('setupStatus', 'Check kar rahe hain…');
    try { await api('ping'); showLogin(); } catch (err) { store.set('docscan_api', null); say('setupStatus', err.message, 'err'); }
  });

  /* login */
  var pin = '';
  function drawDots() { var n = Math.max(4, pin.length); $('dots').innerHTML = Array.from({ length: n }, function (_, i) { return '<i class="' + (i < pin.length ? 'on' : '') + '"></i>'; }).join(''); }
  function showLogin(msg) { pin = ''; drawDots(); say('loginStatus', msg || ''); show('v-login'); }
  async function doLogin() {
    if (S.busy) return;
    if (pin.length < 4) { say('loginStatus', 'PIN kam se kam 4 digit', 'err'); return; }
    S.busy = true; say('loginStatus', 'Check kar rahe hain…');
    try {
      var d = await api('login', { pin: pin });
      S.token = d.token; S.user = d.user; S.settings = d.settings || {};
      store.set('docscan_token', d.token); store.set('docscan_user', JSON.stringify(d.user));
      enterApp();
      if (d.defaultPin) banner('Admin PIN abhi 1234 hai. Users tab mein jaakar ise turant badal dein.');
    } catch (err) { pin = ''; drawDots(); say('loginStatus', err.message, 'err'); }
    finally { S.busy = false; }
  }
  function key(k) {
    if (k === 'del') pin = pin.slice(0, -1);
    else if (k === 'ok') return doLogin();
    else if (/^\d$/.test(k) && pin.length < 6) pin += k;
    drawDots();
  }
  $('pad').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) key(b.dataset.k); });
  document.addEventListener('keydown', function (e) {
    if ($('v-login').hidden) return;
    if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('del'); else if (e.key === 'Enter') key('ok');
  });

  function logout(msg) {
    S.token = null; S.user = null; store.set('docscan_token', null); store.set('docscan_user', null);
    closeModal(); setType(S.type); $('e_employee').value = ''; $('q').value = ''; $('results').innerHTML = ''; say('searchStatus', '');
    lastResults = []; users = []; $('userList').innerHTML = '';
    showLogin(msg);
  }
  $('logoutBtn').addEventListener('click', function () { logout(); });

  function banner(t) { var b = $('banner'); b.textContent = t || ''; b.hidden = !t; }

  function enterApp() {
    show('v-app'); banner('');
    applyRole();
    setType(S.type);
    $('e_employee').value = S.user.name;
    tab('scan');
    // OCR engine pehle se load kar lo (background mein)
    setTimeout(function () { window.DocScanner && window.DocScanner.warmUp(); }, 1500);
  }
  function applyRole() {
    $('who').textContent = S.user ? '· ' + S.user.name + (S.user.role === 'admin' ? ' (Admin)' : '') : '';
    var adm = S.user && S.user.role === 'admin';
    document.querySelectorAll('.nav .adm').forEach(function (b) { b.hidden = !adm; });
  }

  /* tabs */
  function tab(name) {
    ['scan', 'search', 'users', 'settings'].forEach(function (t) { $('t-' + t).hidden = t !== name; });
    document.querySelectorAll('.nav button').forEach(function (b) { if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (name === 'users') loadUsers();
    if (name === 'settings') loadSettings();
    if (name === 'search' && !$('results').innerHTML) runSearch();
    window.scrollTo(0, 0);
  }
  $('nav').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) tab(b.dataset.tab); });

  /* ---------------- scan / entry ---------------- */
  function fieldsHtml(type, prefix, values) {
    values = values || {};
    return DOCS[type].fields.map(function (f) {
      var id = prefix + f[0], v = esc(values[f[0]]);
      return '<label class="f" id="lab_' + id + '"><span>' + esc(f[1]) + '</span>' +
        (f[2] ? '<textarea id="' + id + '">' + v + '</textarea>' : '<input id="' + id + '" value="' + v + '">') + '</label>';
    }).join('');
  }
  function setType(t) {
    S.type = t; S.photos = []; S.qrKeys = {};
    document.querySelectorAll('#typeSeg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.t === t)); });
    $('entryFields').innerHTML = fieldsHtml(t, 'f_');
    $('photoHint').textContent = DOCS[t].hint;
    drawThumbs(); say('scanStatus', ''); say('saveStatus', '');
  }
  $('typeSeg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && !S.scanning) setType(b.dataset.t); });

  function drawThumbs() {
    $('thumbs').innerHTML = S.photos.map(function (p, i) {
      return '<figure><img src="' + p.thumb + '" alt="Photo ' + (i + 1) + '"><figcaption>' + esc(p.note) + '</figcaption><button type="button" data-rm="' + i + '" aria-label="Hatao">✕</button></figure>';
    }).join('');
  }
  $('thumbs').addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (!b || S.scanning) return; S.photos.splice(+b.dataset.rm, 1); drawThumbs(); });

  $('camBtn').addEventListener('click', function () { $('camInput').click(); });
  $('galBtn').addEventListener('click', function () { $('galInput').click(); });
  ['camInput', 'galInput'].forEach(function (id) {
    $(id).addEventListener('change', async function (e) {
      var files = Array.from(e.target.files || []); e.target.value = '';
      if (files.length + S.photos.length > 3) say('scanStatus', 'Ek entry mein 3 photo tak. Pehli ' + Math.max(0, 3 - S.photos.length) + ' le rahe hain.', 'err');
      for (var i = 0; i < files.length && S.photos.length < 3; i++) await processPhoto(files[i]);
    });
  });

  function setProg(p) { $('prog').hidden = p == null; $('progBar').style.width = Math.round((p || 0) * 100) + '%'; }

  function fill(values, fromQr) {
    var n = 0;
    DOCS[S.type].fields.forEach(function (f) {
      var k = f[0], v = values[k], el = $('f_' + k);
      if (!el || !v) return;
      if (fromQr || !el.value.trim()) { el.value = v; n++; }
      if (fromQr) { S.qrKeys[k] = 1; $('lab_f_' + k).classList.add('qr'); }
    });
    return n;
  }

  async function processPhoto(file) {
    if (S.scanning) return;
    if (S.photos.length >= 3) { say('scanStatus', 'Ek entry mein 3 photo tak. Purani hatayein.', 'err'); return; }
    S.scanning = true; $('camBtn').disabled = $('galBtn').disabled = true;
    var type = S.type, note = 'Padh rahe hain…';
    try {
      say('scanStatus', 'Photo khol rahe hain…'); setProg(0.02);
      var canvas = await window.DocScanner.loadImage(file);
      var item = { thumb: window.DocScanner.thumb(canvas), note: note };
      S.photos.push(item); drawThumbs();

      say('scanStatus', 'QR code dhoondh rahe hain…'); setProg(0.08);
      var qr = await window.DocScanner.readQR(canvas), qrText = '';
      if (qr && type === 'aadhaar') {
        var a = window.DocParsers.decodeAadhaarQR(qr, function (b) { return window.pako.ungzip(b); });
        if (a) {
          var n = fill(a, true);
          item.note = 'QR se ' + n + ' details'; drawThumbs(); setProg(null);
          say('scanStatus', 'QR se details mil gayi (bilkul sahi). Ek baar dekh kar Save karein.', 'ok');
          return;
        }
      }
      if (qr && /^[\x20-\x7E\s]+$/.test(qr) && qr.length < 2000) qrText = '\n' + qr;

      say('scanStatus', window.DocScanner._ready ? 'Text padh rahe hain…' : 'OCR engine load ho raha hai (pehli baar thoda time lagega)…');
      var text = await window.DocScanner.ocr(canvas, function (m) {
        if (m.status === 'recognizing text') { window.DocScanner._ready = true; say('scanStatus', 'Text padh rahe hain…'); setProg(0.3 + 0.7 * (m.progress || 0)); }
        else if (m.progress != null) setProg(0.1 + 0.2 * m.progress);
      });
      var parsed = type === 'aadhaar' ? window.DocParsers.parseAadhaar(text + qrText) : type === 'pan' ? window.DocParsers.parsePan(text + qrText) : window.DocParsers.parseRc(text + qrText);
      var got = fill(parsed, false);
      var total = Object.keys(parsed).filter(function (k) { return parsed[k]; }).length;
      item.note = total ? total + ' details mili' : 'Kuch nahi mila';
      drawThumbs();
      if (total) say('scanStatus', total + ' details mili' + (got < total ? ' (pehle se bhare khane nahi badle)' : '') + '. Galti ho to sudhar kar Save karein.', 'ok');
      else say('scanStatus', 'Photo se kuch padh nahi paaye. Card seedha rakhein, achhi roshni mein dobara photo lein, ya haath se bharein.', 'err');
      if (type === 'aadhaar' && !qr) say('scanStatus', $('scanStatus').textContent + ' Tip: QR code saaf dikhe to data 100% sahi aata hai.', total ? 'ok' : 'err');
    } catch (err) {
      say('scanStatus', (err && err.message) || 'Photo padh nahi paaye', 'err');
    } finally {
      setProg(null); S.scanning = false; $('camBtn').disabled = $('galBtn').disabled = false;
    }
  }

  function collect(prefix, type) {
    var o = {};
    DOCS[type].fields.forEach(function (f) { var el = $(prefix + f[0]); o[f[0]] = el ? el.value.trim() : ''; });
    return o;
  }
  function validate(type, d) {
    if (type === 'pan' && d.pan && !/^[A-Z]{5}\d{4}[A-Z]$/i.test(d.pan.replace(/\s/g, ''))) return 'PAN number ka format galat hai (jaise ABCDE1234F)';
    if (type === 'aadhaar' && d.aadhaar && (d.aadhaar.replace(/\D/g, '').length < 4)) return 'Aadhaar ke last 4 digit to chahiye';
    if (!Object.keys(d).some(function (k) { return d[k]; })) return 'Kam se kam ek detail bharein';
    return '';
  }

  $('entryForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (S.saving) return;
    var d = collect('f_', S.type);
    var emp = $('e_employee').value.trim();
    if (!emp) { say('saveStatus', 'Employee ka naam / ID bharein', 'err'); return; }
    var bad = validate(S.type, d); if (bad) { say('saveStatus', bad, 'err'); return; }
    d.employee = emp;
    S.saving = true; $('saveBtn').disabled = true; say('saveStatus', 'Save ho raha hai…');
    try {
      await api('addRecord', { type: S.type, data: d });
      setType(S.type);
      say('saveStatus', 'Save ho gaya. Google Sheet mein entry aa gayi.', 'ok');
      $('results').innerHTML = '';
    } catch (err) { say('saveStatus', err.message, 'err'); }
    finally { S.saving = false; $('saveBtn').disabled = false; }
  });
  $('resetBtn').addEventListener('click', function () { setType(S.type); $('e_employee').value = S.user ? S.user.name : ''; });

  /* ---------------- search ---------------- */
  var lastResults = [];
  async function runSearch() {
    say('searchStatus', 'Dhoondh rahe hain…');
    try {
      var d = await api('search', { q: $('q').value.trim(), type: $('qType').value });
      lastResults = d.results;
      drawResults();
      say('searchStatus', d.total ? d.total + ' record mile' + (d.total > d.results.length ? ' (pehle ' + d.results.length + ' dikha rahe hain)' : '') : 'Kuch nahi mila');
    } catch (err) { say('searchStatus', err.message, 'err'); }
  }
  function drawResults() {
    if (!lastResults.length) { $('results').innerHTML = '<div class="empty">Koi record nahi.</div>'; return; }
    $('results').innerHTML = lastResults.map(function (r, i) {
      var doc = DOCS[r.type];
      var rows = [['Employee', r.employee]].concat(doc.fields.map(function (f) { return [f[1].replace(/ \(.*\)$/, ''), r[f[0]]]; }))
        .concat([['Entry', r.created_by + ', ' + r.created_at]]).concat(r.updated_at ? [['Edit', r.updated_by + ', ' + r.updated_at]] : []);
      return '<article class="res"><div class="hd"><div><span class="tag">' + esc(doc.name) + '</span><span class="tt">' + esc(r[doc.title] || r.employee || r.id) + '</span></div>' +
        (r.canEdit ? '<button type="button" class="btn sm" data-edit="' + i + '">Edit</button>' : '') + '</div>' +
        '<dl>' + rows.filter(function (x) { return x[1]; }).map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') + '</dl></article>';
    }).join('');
  }
  $('searchForm').addEventListener('submit', function (e) { e.preventDefault(); runSearch(); });
  $('results').addEventListener('click', function (e) {
    var b = e.target.closest('[data-edit]'); if (!b) return;
    var r = lastResults[+b.dataset.edit];
    openModal('Edit ' + DOCS[r.type].name, '<label class="f"><span>Employee ka naam / ID</span><input id="m_employee" value="' + esc(r.employee) + '"></label>' + fieldsHtml(r.type, 'm_', r),
      async function () {
        var d = collect('m_', r.type); d.employee = $('m_employee').value.trim();
        var bad = validate(r.type, d); if (bad) throw new Error(bad);
        var res = await api('updateRecord', { type: r.type, id: r.id, data: d });
        lastResults[+b.dataset.edit] = res.record; drawResults();
        say('searchStatus', 'Update ho gaya.', 'ok');
      });
  });

  /* ---------------- modal ---------------- */
  var modalSave = null;
  function openModal(title, html, onSave) {
    $('modalTitle').textContent = title; $('modalBody').innerHTML = html; say('modalStatus', '');
    modalSave = onSave; $('modal').hidden = false;
    var first = $('modalBody').querySelector('input,textarea,select'); if (first) first.focus();
  }
  function closeModal() { $('modal').hidden = true; modalSave = null; }
  $('modalClose').addEventListener('click', closeModal);
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });
  $('modalForm').addEventListener('submit', async function (e) {
    e.preventDefault(); if (!modalSave || S.modalBusy) return;
    S.modalBusy = true; say('modalStatus', 'Save ho raha hai…');
    try { await modalSave(); closeModal(); } catch (err) { say('modalStatus', err.message, 'err'); }
    finally { S.modalBusy = false; }
  });

  /* ---------------- users (admin) ---------------- */
  var users = [];
  async function loadUsers() {
    say('usersStatus', 'Load ho raha hai…');
    try { users = (await api('listUsers')).users; drawUsers(); say('usersStatus', ''); }
    catch (err) { say('usersStatus', err.message, 'err'); }
  }
  function drawUsers() {
    $('userList').innerHTML = users.map(function (u, i) {
      return '<article class="res"><div class="hd"><div><span class="tag' + (u.active ? '' : ' off') + '">' + (u.role === 'admin' ? 'Admin' : 'User') + '</span><span class="tt">' + esc(u.name) + '</span>' +
        (u.active ? '' : ' <span class="mute small">(band)</span>') + '</div><button type="button" class="btn sm" data-u="' + i + '">Edit</button></div>' +
        '<p class="small mute" style="margin:6px 0 0">' + (u.role === 'admin' ? 'Sab kuch kar sakta hai' :
          (u.seeAll ? 'Sabka data search' : 'Sirf apna data search') + ' · ' + (u.editAnytime ? 'Apni entry kabhi bhi edit' : 'Sirf aaj ki apni entry edit')) + '</p></article>';
    }).join('') || '<div class="empty">Koi user nahi.</div>';
  }
  function userForm(u) {
    u = u || { name: '', role: 'user', active: true };
    return '<label class="f"><span>Naam</span><input id="u_name" value="' + esc(u.name) + '" required></label>' +
      '<label class="f"><span>PIN (4–6 digit)' + (u.id ? ' — khaali chhodein to purana PIN rahega' : '') + '</span><input id="u_pin" inputmode="numeric" pattern="\\d{4,6}" maxlength="6" autocomplete="off"></label>' +
      '<label class="f"><span>Role</span><select id="u_role"><option value="user"' + (u.role === 'user' ? ' selected' : '') + '>User (entry + aaj ki entry edit)</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>Admin (sab kuch)</option></select></label>' +
      '<div id="u_perms"><p class="small mute" style="margin:4px 0">Permission (sirf User ke liye; Admin sab kar sakta hai):</p>' +
      '<label class="check"><input type="checkbox" id="u_seeAll"' + (u.seeAll ? ' checked' : '') + '> Sabka data search kar sake (band ho to sirf apni entries)</label>' +
      '<label class="check"><input type="checkbox" id="u_editAny"' + (u.editAnytime ? ' checked' : '') + '> Apni entry kabhi bhi edit kar sake (band ho to sirf usi din)</label></div>' +
      '<label class="check"><input type="checkbox" id="u_active"' + (u.active ? ' checked' : '') + '> Active (band karne par user login nahi kar payega)</label>';
  }
  function saveUserFrom(id) {
    return async function () {
      var p = $('u_pin').value.trim();
      if (p && !/^\d{4,6}$/.test(p)) throw new Error('PIN 4 se 6 digit ka hona chahiye');
      if (!id && !p) throw new Error('Naye user ke liye PIN daalein');
      await api('saveUser', { user: { id: id, name: $('u_name').value.trim(), pin: p || null, role: $('u_role').value, active: $('u_active').checked, seeAll: $('u_seeAll').checked, editAnytime: $('u_editAny').checked } });
      if (id === S.user.id && p) banner('');
      await loadUsers(); say('usersStatus', 'Save ho gaya.', 'ok');
    };
  }
  function permsToggle() { var r = $('u_role'); if (!r) return; var f = function () { $('u_perms').hidden = r.value === 'admin'; }; r.addEventListener('change', f); f(); }
  $('newUserBtn').addEventListener('click', function () { openModal('Naya user', userForm(), saveUserFrom(null)); permsToggle(); });
  $('userList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-u]'); if (!b) return;
    var u = users[+b.dataset.u];
    openModal('User edit: ' + u.name, userForm(u), saveUserFrom(u.id)); permsToggle();
  });

  /* ---------------- settings (admin) ---------------- */
  function drawSettings(s) {
    $('sheetUrl').value = s.sheetUrl || '';
    var now = $('sheetNow'); now.textContent = '';
    if (s.sheetUrl) {
      now.append('Abhi: ' + (s.sheetName ? s.sheetName + ' — ' : ''));
      var a = document.createElement('a'); a.href = s.sheetUrl; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Sheet kholo'; now.append(a);
    } else now.textContent = 'Abhi koi sheet set nahi hai. Bina sheet ke entries save nahi hongi.';
  }
  async function loadSettings() {
    say('setStatus', 'Load ho raha hai…');
    try { var d = await api('getSettings'); S.settings = d.settings; drawSettings(d.settings); say('setStatus', ''); }
    catch (err) { say('setStatus', err.message, 'err'); }
  }
  $('setForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var url = $('sheetUrl').value.trim();
    if (!url) { say('setStatus', 'Sheet ka link daalein', 'err'); return; }
    say('setStatus', 'Sheet check kar rahe hain…');
    try {
      var d = await api('saveSettings', { settings: { sheetUrl: url } });
      S.settings = d.settings; drawSettings(d.settings);
      say('setStatus', 'Save ho gaya. Sheet mein Aadhaar, PAN, RC tabs ban gaye.', 'ok');
    } catch (err) { say('setStatus', err.message, 'err'); }
  });

  /* ---------------- PWA install ---------------- */
  var deferred = null;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var inApp = /WhatsApp|FBAN|FBAV|Instagram|Line\/|Telegram|; wv\)/i.test(ua);
  $('installBox').hidden = standalone;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; $('installBtn').hidden = false; });
  window.addEventListener('appinstalled', function () { $('installBox').hidden = true; $('installBtn').hidden = true; });
  async function install() {
    var tip = $('installTip');
    if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; $('installBtn').hidden = true; return; }
    tip.hidden = false;
    if (inApp) tip.textContent = 'Ye link WhatsApp/app ke andar khula hai, yahan install nahi hota. Upar ⋮ menu mein "Open in Chrome" (iPhone par "Open in Safari") dabayein, phir install karein.';
    else if (isIOS) tip.textContent = 'iPhone: Safari mein neeche Share button (⬆️ wala dabba) dabayein, phir "Add to Home Screen" chunein.';
    else tip.textContent = 'Chrome mein upar right ⋮ menu dabayein, phir "Install app" ya "Add to Home screen" chunein. Option na dikhe to page ek baar refresh karke 10 second ruk kar dobara try karein.';
  }
  $('installBtn').addEventListener('click', install);
  $('installBtn2').addEventListener('click', install);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  start();
})();

(function () {
  if (window.kitTrackStarted) return;
  window.kitTrackStarted = true;
  var tags = function (name, data) { if (window.kitTags) { try { window.kitTags.send(name, data); } catch (e) {} } };
  document.addEventListener('click', function (ev) {
    var c = ev.target.closest && ev.target.closest('[data-kit-consent]');
    if (c && window.kitTags) { ev.preventDefault(); window.kitTags.consent(); }
  });

  var counting = !window.KIT_PREVIEW;
  try { if (localStorage.getItem('kit:notrack')) counting = false; } catch (e) {}
  if (window.KIT_TAGS && window.KIT_TAGS.insights === false) counting = false;
  var URL_ = '/api/track';
  function send(body) {
    if (!counting) return;
    var data = JSON.stringify(body);
    if (navigator.sendBeacon && navigator.sendBeacon(URL_, data)) return;
    fetch(URL_, { method: 'POST', body: data, keepalive: true }).catch(function () {});
  }
  function read(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function write(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function source() {
    var q = new URLSearchParams(location.search).get('utm_source');
    var r = '';
    var from = typeof window.kitRef === 'string' ? window.kitRef : document.referrer;
    try { r = from ? new URL(from).hostname : ''; } catch (e) {}
    if (r === location.hostname) return '';
    var s = (q || r).toLowerCase();
    if (!s) return 'direct';
    var known = { instagram: 'instagram', whatsapp: 'whatsapp', 'wa.me': 'whatsapp', google: 'google', facebook: 'facebook', 'fb.': 'facebook', tiktok: 'tiktok' };
    for (var k in known) if (s.indexOf(k) > -1) return known[k];
    return 'other';
  }
  var slug = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30); };

  var b = document.body;
  var path = location.pathname.replace(/index\.html$/, '').replace(/\.html$/, '').replace(/\/+$/, '');
  var page = (b && b.dataset.page) || path.split('/').pop() || 'home';
  var from = source();
  var me = read('kit:s');
  var landing = !me;
  if (!me) {
    var back = false;
    try { back = !!localStorage.getItem('kit:visited'); localStorage.setItem('kit:visited', '1'); } catch (e) {}
    me = { d: window.matchMedia && matchMedia('(max-width: 760px)').matches ? 'phone' : 'computer', s: from || 'direct', v: back ? 'return' : 'new', l: page, e: 0, f: {} };
    write('kit:s', me);
  }

  var params = new URLSearchParams(location.search);
  var via = String(params.get('via') || '').toLowerCase();
  if (!/^[a-z0-9-]{1,24}$/.test(via)) via = '';
  function kept() {
    try {
      var k = JSON.parse(localStorage.getItem('kit:from') || 'null');
      return k && Date.now() - k.at < 30 * 86400000 ? k : null;
    } catch (e) { return null; }
  }
  function keep(k) { try { localStorage.setItem('kit:from', JSON.stringify(k)); } catch (e) {} }
  if (via || (from && from !== 'direct')) {
    var was = kept();
    keep({ s: from || 'direct', v: via, at: Date.now(), w: was && was.v === via ? was.w : 0 });
  }
  window.kitFrom = function () {
    var k = kept();
    return { src: (k && k.s) || me.s, via: (k && k.v) || '', persona: window.kitPersona || '' };
  };
  function linkWon() {
    var k = kept();
    if (!counting || !k || !k.v || k.w) return;
    k.w = 1;
    keep(k);
    send({ e: 'ln', c: k.v, a: 'win' });
  }

  var funnels = null;
  var queue = [];
  function matches(step, sig) {
    var kind = sig[0], value = sig[1];
    if (step.kind !== kind) return false;
    if (kind === 'scroll') return value >= Number(step.value || 50);
    return !step.value || step.value === value;
  }
  function tests(change) {
    var all;
    try { all = JSON.parse(localStorage.getItem('kit:ab') || 'null'); } catch (e) { return; }
    if (!all) return;
    var dirty = false;
    Object.keys(all).forEach(function (id) {
      var event = all[id] && change(all[id]);
      if (event) { dirty = true; send({ e: 'ab', t: id, v: all[id].v, a: event }); }
    });
    if (dirty) { try { localStorage.setItem('kit:ab', JSON.stringify(all)); } catch (e) {} }
  }
  function persona(change) {
    var mine;
    try { mine = JSON.parse(localStorage.getItem('kit:persona') || 'null'); } catch (e) { return; }
    if (!mine || mine.id !== window.kitPersona) return;
    var event = change(mine);
    if (!event) return;
    send({ e: 'ps', i: mine.id, a: event });
    try { localStorage.setItem('kit:persona', JSON.stringify(mine)); } catch (e) {}
  }
  window.kitAbCount = function () {
    if (counting && !window.kitPersona) tests(function (t) { if (t.seen && !t.sent) { t.sent = 1; return 'see'; } });
  };
  function won(signals) {
    if (signals.some(function (s) { return s[0] === 'lead'; })) linkWon();
    if (counting && window.kitPersona && signals.some(function (s) { return s[0] === 'lead'; })) persona(function (p) { if (p.sent && !p.won) { p.won = 1; return 'win'; } });
    if (counting && !window.kitPersona) tests(function (t) {
      if (t.seen && !t.won && t.g && signals.some(function (s) { return matches(t.g, s); })) { t.won = 1; return 'win'; }
    });
  }
  function apply(signals) {
    won(signals);
    if (!funnels) return queue.push(signals);
    funnels.forEach(function (f) {
      var reached = me.f[f.id] === undefined ? -1 : me.f[f.id];
      var end = f.strict ? Math.min(f.steps.length, reached + 2) : f.steps.length;
      for (var i = reached + 1; i < end; i++) {
        if (signals.some(function (s) { return matches(f.steps[i], s); })) {
          me.f[f.id] = i;
          write('kit:s', me);
          send({ e: 'step', f: f.id, a: reached + 1, b: i, d: me.d, s: me.s, v: me.v, l: me.l });
          break;
        }
      }
    });
  }
  function engaged() {
    if (me.e) return;
    me.e = 1;
    write('kit:s', me);
    send({ e: 'engaged', l: me.l });
  }

  window.kitEvent = function (body) {
    send(body);
    if (body.e === 'popup' && body.a === 'view') apply([['popup', body.i]]);
    if (body.e === 'popup' && body.a !== 'view' && body.a !== 'close') engaged();
  };

  send({ e: 'view', p: page, s: from, d: me.d, v: me.v, land: landing });
  window.kitAbCount();
  if (via && !read('kit:via:' + via)) { write('kit:via:' + via, 1); send({ e: 'ln', c: via, a: 'see' }); }
  if (counting) persona(function (p) { if (!p.sent) { p.sent = 1; return 'see'; } });
  fetch('/content/funnels.json').then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }).then(function (list) {
    funnels = Array.isArray(list) ? list : [];
    apply([['view', page]]);
    queue.splice(0).forEach(apply);
  });
  if (b && b.dataset.item) { send({ e: 'item', i: b.dataset.item }); tags('item', { id: b.dataset.item }); apply([['interest', '']]); }

  var deepest = 0;
  var onScroll = function () {
    var max = document.documentElement.scrollHeight - innerHeight;
    if (max <= 40) return;
    var pct = Math.min(100, Math.round((scrollY / max) * 100));
    [25, 50, 75, 100].forEach(function (mark) {
      if (pct >= mark - 2 && deepest < mark) {
        deepest = mark;
        send({ e: 'scroll', b: mark });
        apply([['scroll', mark]]);
        if (mark >= 50) engaged();
      }
    });
  };
  addEventListener('scroll', onScroll, { passive: true });

  var forms = {};
  function formOf(el) {
    var f = el && el.closest && el.closest('form[data-kit-form], form[data-kit-app]');
    if (!f) return null;
    return { el: f, key: f.dataset.kitApp || f.dataset.type || 'enquiry' };
  }
  document.addEventListener('focusin', function (ev) {
    var t = ev.target;
    var f = formOf(t);
    var name = t && t.name;
    if (!f || !name || name === 'website') return;
    var state = forms[f.key] || (forms[f.key] = { seen: {}, last: '', sent: false, started: false });
    if (!state.started) { state.started = true; send({ e: 'form', f: f.key, a: 'start' }); apply([['formstart', f.key], ['interest', '']]); engaged(); }
    state.last = name;
    if (!state.seen[name]) { state.seen[name] = 1; send({ e: 'field', f: f.key, k: name, a: 'reach' }); }
  });
  document.addEventListener('kit:formerror', function (ev) {
    var d = ev.detail || {};
    if (d.form && d.field) send({ e: 'field', f: d.form, k: d.field, a: 'error' });
  });
  document.addEventListener('kit:lead', function (ev) {
    var d = ev.detail || {};
    tags('lead', { type: d.type || 'form' });
    var key = d.form || d.type || 'enquiry';
    if (forms[key]) forms[key].sent = true;
    if (d.type !== 'popup') send({ e: 'form', f: key, a: 'sent' });
    apply([['submit', key], ['lead', '']]);
    engaged();
  });

  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a, button');
    if (!a || a.closest('.kp')) return;
    var href = a.getAttribute('href') || '';
    var signals = [];
    var ch = /wa\.me|api\.whatsapp\.com|whatsapp:/.test(href) ? 'whatsapp' : /^tel:/i.test(href) ? 'call' : /^sms:/i.test(href) ? 'sms' : /^mailto:/i.test(href) ? 'email' : '';
    if (ch) { send({ e: 'tap', c: ch }); tags('contact', { method: ch }); signals.push(['lead', ''], ['click', 'contact']); engaged(); }
    if (a.dataset.item) { send({ e: 'item', i: a.dataset.item }); tags('item', { id: a.dataset.item }); signals.push(['interest', ''], ['click', a.dataset.item]); engaged(); }
    if (a.dataset.press) { send({ e: 'press', n: a.dataset.press }); signals.push(['click', a.dataset.press]); }
    if (a.dataset.cta || /\b(btn|button|cta)\b/i.test(a.className)) {
      var name = slug(a.dataset.cta || (a.dataset.item ? 'item-button' : a.textContent));
      var words = window.kitAbWords;
      if (words && name === slug(words[0]) && slug(words[1]) === words[2]) name = words[2];
      if (name && !a.closest('form')) { send({ e: 'cta', n: name }); signals.push(['click', name]); engaged(); }
    }
    if (signals.length) apply(signals);
  }, true);
  window.kitView = function (id) { send({ e: 'item', i: id }); tags('item', { id: id }); apply([['interest', '']]); };

  var lcp = 0;
  try {
    new PerformanceObserver(function (list) { var e = list.getEntries(); lcp = e[e.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (e) {}
  var shownAt = Date.now();
  var closed = false;
  function leave() {
    if (closed) return;
    closed = true;
    var secs = (Date.now() - shownAt) / 1000;
    send({ e: 'time', b: secs < 10 ? 't0' : secs < 30 ? 't10' : secs < 60 ? 't30' : secs < 180 ? 't60' : 't180' });
    if (lcp) send({ e: 'speed', b: lcp <= 2500 ? 'good' : lcp <= 4000 ? 'ok' : 'poor' });
    Object.keys(forms).forEach(function (k) {
      var s = forms[k];
      if (s.started && !s.sent && s.last) send({ e: 'field', f: k, k: s.last, a: 'left' });
    });
  }
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leave(); });
})();

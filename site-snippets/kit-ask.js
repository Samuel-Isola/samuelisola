(function () {
  if (window.kitAskStarted) return;
  window.kitAskStarted = true;
  var preview = window.KIT_PREVIEW;
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  if (!preview && store('kit:notrack')) return;
  var page = (document.body && document.body.dataset.page) || (document.querySelector('meta[name="kit-page"]') || {}).content || 'home';
  var phone = window.matchMedia && matchMedia('(max-width: 760px)').matches;
  var contacted = function () { store('kit:contacted', String(Date.now())); };
  document.addEventListener('kit:lead', contacted);
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href]');
    if (a && /^(tel:|sms:|mailto:|https:\/\/(wa\.me|api\.whatsapp\.com)\/)/i.test(a.getAttribute('href'))) contacted();
  }, true);

  function free(s) {
    if (Date.now() - Number(store('kit:ask:' + s.id) || 0) < 30 * 86400000) return false;
    if (s.pages && s.pages.length && s.pages.indexOf(page) < 0) return false;
    if (s.skipContacted && Date.now() - Number(store('kit:contacted') || 0) < 30 * 86400000) return false;
    return true;
  }

  fetch('/content/surveys.json').then(function (r) { return r.ok ? r.json() : []; }).then(function (all) {
    var list = (all || []).filter(function (s) { return s.questions && s.questions.length && (preview ? preview.survey === s.id : free(s)); });
    var first = list.filter(function (s) { return s.trigger.on !== 'click'; })[0];
    if (first) wait(first);
    list.forEach(function (s) {
      if (s.trigger.on !== 'click' || !s.selector) return;
      document.addEventListener('click', function (ev) {
        var t = ev.target.closest && ev.target.closest('[data-ask="' + s.selector + '"]');
        if (t) { ev.preventDefault(); open(s, true); }
      });
    });
  }).catch(function () {});

  function wait(s) {
    var go = function () {
      if (document.querySelector('.kp-veil, .kp-corner, #kit-consent')) return setTimeout(go, 8000);
      if (preview || free(s)) open(s);
    };
    if (preview) return setTimeout(go, 400);
    if (s.trigger.on === 'delay') return setTimeout(go, s.trigger.value * 1000);
    if (s.trigger.on === 'scroll') {
      var onScroll = function () {
        var max = document.documentElement.scrollHeight - innerHeight;
        if (max > 0 && (scrollY / max) * 100 >= s.trigger.value) { removeEventListener('scroll', onScroll); go(); }
      };
      return addEventListener('scroll', onScroll, { passive: true });
    }
    var armed = false;
    setTimeout(function () { armed = true; }, 8000);
    if (!phone) {
      var onOut = function (ev) { if (armed && !ev.relatedTarget && ev.clientY <= 0) { document.removeEventListener('mouseout', onOut); go(); } };
      return document.addEventListener('mouseout', onOut);
    }
    var deepest = 0;
    var onUp = function () {
      deepest = Math.max(deepest, scrollY);
      if (armed && deepest > innerHeight && deepest - scrollY > innerHeight * 0.6) { removeEventListener('scroll', onUp); go(); }
    };
    addEventListener('scroll', onUp, { passive: true });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function styles() {
    if (document.getElementById('kit-ask-css')) return;
    var s = el('style');
    s.id = 'kit-ask-css';
    s.textContent = '.kq{position:fixed;right:12px;bottom:12px;z-index:55;width:min(360px,calc(100% - 24px));max-height:80vh;overflow:auto;box-sizing:border-box;padding:18px;border-radius:16px;background:var(--surface,var(--bg,#fff));color:var(--ink,#161616);box-shadow:0 16px 40px rgba(0,0,0,.24);font:inherit;line-height:1.4;animation:kq-up .28s cubic-bezier(.2,.8,.2,1) both}'
      + '.kq p{margin:0 0 12px;font-weight:700;padding-right:36px}.kq-list{display:grid;gap:8px}'
      + '.kq button{font:inherit;cursor:pointer;border-radius:10px;min-height:44px;padding:8px 12px;border:1px solid rgba(127,127,127,.45);background:transparent;color:inherit;text-align:left}'
      + '.kq textarea{font:inherit;width:100%;box-sizing:border-box;min-height:80px;padding:10px;border-radius:10px;border:1px solid rgba(127,127,127,.45);background:transparent;color:inherit;margin-bottom:8px}'
      + '.kq .kq-go{background:var(--accent,#1d4ed8);color:var(--accent-ink,#fff);border:0;font-weight:700;text-align:center}'
      + '.kq .kq-x{position:absolute;top:6px;right:6px;width:40px;min-height:40px;padding:0;border:0;border-radius:50%;text-align:center;font-size:22px}'
      + '.kq small{display:block;opacity:.75;font-size:12px;margin-top:10px}'
      + '@keyframes kq-up{from{opacity:0;transform:translateY(24px)}}@media (prefers-reduced-motion:reduce){.kq{animation:none}}';
    document.head.appendChild(s);
  }

  var showing = false;
  function open(s, asked) {
    if (showing) return;
    showing = true;
    styles();
    var answers = {};
    var sent = false;
    var started = Date.now();
    var at = 0;
    if (!preview) store('kit:ask:' + s.id, String(Date.now()));
    if (window.kitEvent) window.kitEvent({ e: 'ask', i: s.id, a: 'show' });
    var box = el('div', 'kq');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'false');
    box.setAttribute('aria-label', s.questions[0].text);
    var body = el('div');
    body.setAttribute('aria-live', 'polite');
    var x = el('button', 'kq-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    box.appendChild(body);
    box.appendChild(x);

    function send() {
      if (sent || preview || !Object.keys(answers).length) return;
      sent = true;
      var held = '';
      try { held = (JSON.parse(sessionStorage.getItem('kit:s')) || {}).s || ''; } catch (e) {}
      fetch('/api/answer', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ survey: s.id, answers: answers, page: page, source: held, elapsed: Date.now() - started }) }).catch(function () {});
    }
    function close() {
      send();
      removeEventListener('pagehide', send);
      box.remove();
      showing = false;
    }
    function next() {
      at += 1;
      if (at < s.questions.length) return draw();
      send();
      body.textContent = '';
      body.appendChild(el('p', '', s.thanks));
      setTimeout(close, 2400);
    }
    function draw() {
      var q = s.questions[at];
      body.textContent = '';
      body.appendChild(el('p', '', q.text));
      if (q.kind === 'one') {
        var group = el('div', 'kq-list');
        q.options.forEach(function (o) {
          var b = el('button', '', o.label);
          b.type = 'button';
          b.addEventListener('click', function () { answers[q.id] = o.id; next(); });
          group.appendChild(b);
        });
        body.appendChild(group);
      } else {
        var t = el('textarea');
        t.maxLength = 300;
        t.setAttribute('aria-label', q.text);
        var go = el('button', 'kq-go', 'Send');
        go.type = 'button';
        go.addEventListener('click', function () { var v = t.value.trim(); if (v) answers[q.id] = v; next(); });
        body.appendChild(t);
        body.appendChild(go);
        body.appendChild(el('small', '', 'Please leave out phone numbers and other personal details.'));
      }
    }
    x.addEventListener('click', close);
    box.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') close(); });
    addEventListener('pagehide', send);
    draw();
    document.body.appendChild(box);
    if (asked) box.querySelector('button, textarea').focus();
  }
})();

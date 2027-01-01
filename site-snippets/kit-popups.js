(function () {
  if (window.kitPopupsStarted) return;
  window.kitPopupsStarted = true;
  var preview = window.KIT_PREVIEW;
  var store = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  var session = function (k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } };
  var get = function (f) { return fetch('/content/' + f + '.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
  var page = (document.body && document.body.dataset.page) || (document.querySelector('meta[name="kit-page"]') || {}).content || 'home';
  var phone = window.matchMedia && matchMedia('(max-width: 760px)').matches;
  var returning = store('kit:seen') && !session('kit:firstvisit');
  if (!store('kit:seen')) { session('kit:firstvisit', '1'); store('kit:seen', String(Date.now())); }
  var shown = false;
  var meta = {};
  var track = function (p, a) { if (window.kitEvent) window.kitEvent({ e: 'popup', i: p.id, a: a }); };

  Promise.all([get('popups'), get('meta')]).then(function (r) {
    var list = r[0] || [];
    meta = r[1] || {};
    var now = Date.now();
    list = list.filter(function (p) {
      if (preview && preview.popup) return p.id === preview.popup;
      if (p.from && now < p.from) return false;
      if (p.to && now > p.to) return false;
      if (p.device === 'phone' && !phone) return false;
      if (p.device === 'computer' && phone) return false;
      if (p.audience === 'new' && returning) return false;
      if (p.audience === 'returning' && !returning) return false;
      if (p.pages && p.pages.length && p.pages.indexOf(page) < 0) return false;
      return allowed(p);
    });
    var bar = list.filter(function (p) { return p.layout.indexOf('bar') === 0 && p.trigger.on !== 'click'; })[0];
    if (bar) wait(bar);
    var other = list.filter(function (p) { return p.layout.indexOf('bar') !== 0 && p.trigger.on !== 'click'; })[0];
    if (other) wait(other);
    list.forEach(function (p) {
      if (p.trigger.on !== 'click' || !p.selector) return;
      document.addEventListener('click', function (ev) {
        var t = ev.target.closest && ev.target.closest('[data-popup="' + p.selector + '"]');
        if (t) { ev.preventDefault(); open(p, true); }
      });
    });
  });

  function allowed(p) {
    var done = store('kit:pop:' + p.id + ':done');
    if (done && p.layout.indexOf('bar') !== 0) return false;
    if (p.frequency === 'always') return !session('kit:pop:' + p.id + ':closed');
    if (p.frequency === 'session') return !session('kit:pop:' + p.id);
    var at = Number(store('kit:pop:' + p.id) || 0);
    if (p.frequency === 'once') return !at;
    return Date.now() - at > (p.days || 7) * 86400000;
  }

  function wait(p) {
    if (preview && preview.popup) return setTimeout(function () { open(p); }, 400);
    var go = function () { open(p); };
    if (p.trigger.on === 'load') return go();
    if (p.trigger.on === 'delay') return setTimeout(go, p.trigger.value * 1000);
    if (p.trigger.on === 'scroll') {
      var onScroll = function () {
        var max = document.documentElement.scrollHeight - innerHeight;
        if (max > 0 && (scrollY / max) * 100 >= p.trigger.value) { removeEventListener('scroll', onScroll); go(); }
      };
      return addEventListener('scroll', onScroll, { passive: true });
    }
    var armed = false;
    setTimeout(function () { armed = true; }, 5000);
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
    if (document.getElementById('kit-pop-css')) return;
    var s = el('style');
    s.id = 'kit-pop-css';
    s.textContent = '.kp{--kp-bg:var(--surface,var(--bg,#fff));--kp-ink:var(--ink,#161616);--kp-accent:var(--accent,#1d4ed8);--kp-accent-ink:var(--accent-ink,#fff);color:var(--kp-ink);font:inherit;line-height:1.45}'
      + '.kp-light{--kp-bg:#fff;--kp-ink:#161616}.kp-dark{--kp-bg:#161618;--kp-ink:#f4f4f2}'
      + '.kp-veil{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:60;display:grid;place-items:center;padding:16px;animation:kp-fade .2s ease both}'
      + '.kp-box{position:relative;background:var(--kp-bg);color:var(--kp-ink);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.25);width:min(420px,100%);max-height:88vh;overflow:auto;animation:kp-in .28s cubic-bezier(.2,.8,.2,1) both}'
      + '.kp-sheet{align-items:end;padding:0}.kp-sheet .kp-box{border-radius:18px 18px 0 0;width:min(520px,100%);animation-name:kp-up}'
      + '.kp-full{padding:0}.kp-full .kp-box{width:100%;height:100%;max-height:100%;border-radius:0;display:grid;align-content:center}'
      + '.kp-corner{position:fixed;right:16px;bottom:16px;z-index:60;width:min(340px,calc(100% - 32px))}.kp-corner .kp-box{width:100%;animation-name:kp-up}'
      + '.kp-bar{position:sticky;z-index:50;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 48px 10px 16px;background:var(--kp-accent);color:var(--kp-accent-ink);font-size:14px}.kp-bar-top{top:0}.kp-bar-bottom{position:fixed;left:0;right:0;bottom:0}'
      + '.kp-bar a{color:inherit;font-weight:700}'
      + '.kp-img{display:block;width:100%;max-height:220px;object-fit:cover}'
      + '.kp-body{display:grid;gap:10px;padding:22px}.kp-body>*{margin:0}.kp-eyebrow{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--kp-accent)}'
      + '.kp-title{font-size:22px;line-height:1.2}.kp-x{position:absolute;top:6px;right:6px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(127,127,127,.18);color:inherit;font-size:22px;cursor:pointer;line-height:1}'
      + '.kp-bar .kp-x{top:50%;transform:translateY(-50%);width:32px;height:32px;font-size:18px}'
      + '.kp-btn{display:inline-block;text-align:center;border:0;border-radius:10px;padding:12px 18px;background:var(--kp-accent);color:var(--kp-accent-ink);font:inherit;font-weight:700;text-decoration:none;cursor:pointer}'
      + '.kp-code{display:flex;justify-content:space-between;gap:8px;align-items:center;border:2px dashed var(--kp-accent);border-radius:10px;padding:8px 12px;font-weight:700;letter-spacing:.05em}'
      + '.kp-code button{border:0;background:none;color:var(--kp-accent);font:inherit;font-weight:700;cursor:pointer}'
      + '.kp-count{display:flex;gap:8px}.kp-count span{flex:1;text-align:center;border-radius:10px;background:rgba(127,127,127,.14);padding:8px 4px;font-size:11px}.kp-count b{display:block;font-size:20px}'
      + '.kp form{display:grid;gap:8px}.kp input{font:inherit;padding:11px 12px;border-radius:10px;border:1px solid rgba(127,127,127,.45);background:transparent;color:inherit;width:100%;box-sizing:border-box}'
      + '.kp small{opacity:.75;font-size:12px}'
      + '@keyframes kp-fade{from{opacity:0}}@keyframes kp-in{from{opacity:0;transform:scale(.96)}}@keyframes kp-up{from{opacity:0;transform:translateY(32px)}}'
      + '@media (prefers-reduced-motion:reduce){.kp,.kp *{animation:none!important}}';
    document.head.appendChild(s);
  }

  function imageOf(p) {
    if (!p.image) return '';
    if (p.image.src) return /^(https:|blob:|data:image\/|\/)/i.test(p.image.src) ? p.image.src : '';
    if (!meta.cloudName || !/^[\w/-]+$/.test(p.image.id)) return '';
    return 'https://res.cloudinary.com/' + meta.cloudName + '/image/upload/f_auto,q_auto,c_fill,g_auto,w_840,h_440/' + p.image.id;
  }

  function colors(box, p) {
    if (p.look !== 'custom') return;
    var c = p.colors || {};
    var set = function (k, v) { if (/^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d.,%\s/]+\))$/i.test(v || '')) box.style.setProperty(k, v); };
    set('--kp-bg', c.bg); set('--kp-ink', c.ink); set('--kp-accent', c.accent); set('--kp-accent-ink', c.accentInk);
  }

  function form(p, box, close) {
    var f = el('form');
    var started = Date.now();
    var names = { name: ['Your name', 'text', 'name'], email: ['Email address', 'email', 'email'], phone: ['Phone number', 'tel', 'tel'] };
    p.fields.forEach(function (k) {
      var i = el('input');
      i.name = k; i.type = names[k][1]; i.autocomplete = names[k][2]; i.placeholder = names[k][0];
      i.setAttribute('aria-label', names[k][0]);
      i.required = k !== 'name';
      f.appendChild(i);
    });
    var trap = el('input');
    trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.setAttribute('aria-hidden', 'true');
    trap.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
    f.appendChild(trap);
    var btn = el('button', 'kp-btn', p.button.label || 'Send');
    btn.type = 'submit';
    f.appendChild(btn);
    if (p.consent) f.appendChild(el('small', '', p.consent));
    var status = el('small');
    status.setAttribute('role', 'status');
    f.appendChild(status);
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = Object.fromEntries(new FormData(f));
      data.type = 'popup';
      data.popup = p.id;
      data.page = page;
      data.elapsed = Date.now() - started;
      if (window.kitFrom) Object.assign(data, window.kitFrom());
      btn.disabled = true;
      fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'That did not send.'); }); })
        .then(function () {
          if (!preview) store('kit:pop:' + p.id + ':done', '1');
          track(p, 'submit');
          try { document.dispatchEvent(new CustomEvent('kit:lead', { detail: { type: 'popup' } })); } catch (e) {}
          f.textContent = p.success || 'Thanks, we have it.';
          setTimeout(close, 2600);
        })
        .catch(function (e) { status.textContent = e.message; btn.disabled = false; });
    });
    return f;
  }

  function countdown(end) {
    var box = el('div', 'kp-count');
    var cells = ['days', 'hours', 'minutes', 'seconds'].map(function (label) {
      var s = el('span'); var b = el('b', '', '0'); s.appendChild(b); s.appendChild(document.createTextNode(label)); box.appendChild(s); return b;
    });
    var tick = function () {
      var left = Math.max(0, end - Date.now());
      var v = [Math.floor(left / 86400000), Math.floor(left / 3600000) % 24, Math.floor(left / 60000) % 60, Math.floor(left / 1000) % 60];
      cells.forEach(function (c, i) { c.textContent = String(v[i]); });
      if (!left) clearInterval(t);
    };
    var t = setInterval(tick, 1000);
    tick();
    return box;
  }

  function remember(p) {
    if (preview) return;
    session('kit:pop:' + p.id, '1');
    store('kit:pop:' + p.id, String(Date.now()));
  }

  function open(p, asked) {
    var isBar = p.layout.indexOf('bar') === 0;
    if (!isBar && shown && !asked) return;
    if (p.countdown && p.countdown < Date.now() && !preview) return;
    if (!isBar) {
      if (document.querySelector('.kp-veil, .kp-corner')) return;
      shown = true;
    }
    styles();
    remember(p);
    track(p, 'view');
    var last = document.activeElement;
    var root = el('div', 'kp kp-' + (p.look === 'custom' ? 'site' : p.look));
    colors(root, p);
    var close = function () {
      root.remove();
      document.removeEventListener('keydown', onKey);
      if (last && last.focus && !isBar) last.focus();
    };
    var dismiss = function () { session('kit:pop:' + p.id + ':closed', '1'); track(p, 'close'); close(); };
    var x = el('button', 'kp-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', dismiss);
    var link = null;
    if (p.button.url && p.button.label && !p.fields.length) {
      link = el('a', isBar ? '' : 'kp-btn', p.button.label);
      link.href = p.button.url;
      if (/^https?:/i.test(p.button.url) && p.button.url.indexOf(location.origin) !== 0) { link.target = '_blank'; link.rel = 'noopener'; }
      link.addEventListener('click', function () { track(p, 'click'); if (!preview) store('kit:pop:' + p.id + ':done', '1'); if (!isBar) close(); });
    }
    if (isBar) {
      root.className += ' kp-bar kp-' + p.layout;
      root.setAttribute('role', 'region');
      root.setAttribute('aria-label', p.title || 'Announcement');
      root.appendChild(el('span', '', [p.title, p.text].filter(Boolean).join(' ')));
      if (link) root.appendChild(link);
      root.appendChild(x);
      if (p.layout === 'bar-top') document.body.insertBefore(root, document.body.firstChild);
      else document.body.appendChild(root);
      return;
    }
    var corner = p.layout === 'corner';
    root.className += corner ? ' kp-corner' : ' kp-veil kp-' + p.layout;
    var box = el('div', 'kp-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', corner ? 'false' : 'true');
    box.setAttribute('aria-label', p.title || p.text || 'Offer');
    box.tabIndex = -1;
    var src = imageOf(p);
    if (src) { var img = el('img', 'kp-img'); img.src = src; img.alt = p.image.alt || ''; box.appendChild(img); }
    var body = el('div', 'kp-body');
    if (p.eyebrow) body.appendChild(el('p', 'kp-eyebrow', p.eyebrow));
    if (p.title) body.appendChild(el('h2', 'kp-title', p.title));
    if (p.text) body.appendChild(el('p', '', p.text));
    if (p.countdown) body.appendChild(countdown(p.countdown));
    if (p.code) {
      var c = el('p', 'kp-code');
      c.appendChild(el('span', '', p.code));
      var copy = el('button', '', 'Copy');
      copy.type = 'button';
      copy.addEventListener('click', function () { if (navigator.clipboard) navigator.clipboard.writeText(p.code).then(function () { copy.textContent = 'Copied'; }); track(p, 'click'); });
      c.appendChild(copy);
      body.appendChild(c);
    }
    if (p.fields.length) body.appendChild(form(p, body, close));
    else if (link) body.appendChild(link);
    box.appendChild(body);
    box.appendChild(x);
    root.appendChild(box);
    if (!corner) root.addEventListener('click', function (ev) { if (ev.target === root) dismiss(); });
    var onKey = function (ev) {
      if (ev.key === 'Escape') return dismiss();
      if (ev.key !== 'Tab' || corner) return;
      var f = box.querySelectorAll('a[href],button,input:not([tabindex="-1"])');
      if (!f.length) return;
      var first = f[0], end = f[f.length - 1];
      if (ev.shiftKey && (document.activeElement === first || document.activeElement === box)) { ev.preventDefault(); end.focus(); }
      else if (!ev.shiftKey && document.activeElement === end) { ev.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(root);
    if (!corner) box.focus();
  }
})();

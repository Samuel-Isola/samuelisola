(function () {
  var all = window.KIT_PERSONAS;
  if (!all || !all.length || window.KIT_PREVIEW || window.kitPersonaStarted) return;
  window.kitPersonaStarted = true;
  var page = document.currentScript ? document.currentScript.getAttribute('data-page') : '';
  var KEY = 'kit:persona';
  var asked = (/[?&]for=([^&#]*)/.exec(location.search) || [])[1];
  var owner = false;
  var saved = null;
  try { owner = !!localStorage.getItem('kit:notrack'); } catch (e) {}
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  var by = function (field, value) { return all.filter(function (p) { return p[field] === value; })[0]; };
  var mine;
  if (asked !== undefined) {
    mine = by('key', asked.toLowerCase().replace(/\/+$/, ''));
    if (!owner) {
      try {
        if (!mine) localStorage.removeItem(KEY);
        else {
          var kept = saved && saved.id === mine.id ? saved : { id: mine.id, sent: 0, won: 0 };
          kept.at = Date.now();
          localStorage.setItem(KEY, JSON.stringify(kept));
        }
      } catch (e) {}
    }
  } else if (saved && !owner && Date.now() - saved.at < 30 * 86400000) {
    mine = by('id', saved.id);
  }
  if (!mine) return;
  window.kitPersona = mine.id;

  var own = function (o, k) { return o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; };
  var bag = function (v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };

  var real = window.fetch;
  if (real && mine.text) {
    window.fetch = function (input) {
      var request = real.apply(window, arguments);
      var url;
      try { url = new URL(typeof input === 'string' ? input : input.url || String(input), location.href); } catch (e) { return request; }
      if (url.origin !== location.origin || url.pathname !== '/content/pages.json') return request;
      return request.then(function (res) {
        if (!res.ok) return res;
        return res.clone().json().then(function (data) {
          Object.keys(mine.text).forEach(function (name) {
            Object.keys(mine.text[name]).forEach(function (section) {
              var fields = mine.text[name][section];
              var target = data[name] = bag(own(data, name));
              var into = target[section] = bag(own(target, section));
              Object.keys(fields).forEach(function (field) { into[field] = fields[field]; });
            });
          });
          return new Response(JSON.stringify(data), { status: res.status, headers: { 'Content-Type': 'application/json' } });
        }).catch(function () { return res; });
      });
    };
  }

  var swaps = own(mine.pages, page);
  if (!swaps || !swaps.length) return;

  var root = document.documentElement;
  var show = function () { root.style.visibility = ''; };
  root.style.visibility = 'hidden';
  var late = setTimeout(show, 2000);

  function swap() {
    var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
    var skip = 'script,style,textarea,title,template,noscript,svg,math,iframe';
    var managed = '[data-bind],[data-items],[data-faq],[data-contact-main],[data-contact-all],[data-announce]';
    var seen = {};
    var work = [];
    var hit = function (key, apply) {
      var nth = seen[key] || 0;
      seen[key] = nth + 1;
      swaps.forEach(function (c) { if (c.kind + '|' + c.tag + '|' + (c.attr || '') + '|' + c.text === key && c.nth === nth) work.push(function () { apply(c.value); }); });
    };
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var el = node.nodeType === 1 ? node : node.parentElement;
      if (!el || el.closest(skip)) continue;
      if (node.nodeType === 1) {
        ['alt', 'placeholder', 'title', 'aria-label'].forEach(function (a) {
          if (node.hasAttribute(a)) (function (n, attr) { hit('attr|' + n.localName + '|' + attr + '|' + norm(n.getAttribute(attr)), function (v) { n.setAttribute(attr, v); }); })(node, a);
        });
      } else if (norm(node.nodeValue)) {
        (function (t, parent) {
          hit('text|' + parent.localName + '||' + norm(t.nodeValue), function (v) {
            if (parent.closest(managed)) return;
            var around = t.nodeValue.match(/^(\s*)[\s\S]*?(\s*)$/);
            t.nodeValue = around[1] + v + around[2];
          });
        })(node, el);
      }
    }
    work.forEach(function (f) { f(); });
  }

  function start() {
    try { swap(); } finally { clearTimeout(late); show(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

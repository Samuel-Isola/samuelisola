(function () {
  if (window.parent === window) return;
  var data;
  try {
    if (window.parent.location.origin !== window.location.origin) return;
    data = window.parent.kitPreviewData;
  } catch (e) { return; }
  if (!data) return;
  window.KIT_PREVIEW = data;

  var realFetch = window.fetch.bind(window);
  var reply = function (body) { return Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })); };
  window.fetch = function (input, init) {
    var url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    var m = url.pathname.match(/^\/content\/([\w-]+)\.json$/);
    if (m && Object.prototype.hasOwnProperty.call(data.files, m[1])) return reply(data.files[m[1]]);
    if (url.pathname.indexOf('/api/') === 0) return reply({ ok: true, preview: true });
    return realFetch(input, init);
  };
  try { navigator.sendBeacon = function () { return true; }; } catch (e) {}

  function applyFinder() {
    var path = window.location.pathname.replace(/^\//, '');
    if (!path || /\/$/.test(path)) path += 'index.html';
    var changes = (data.finder || []).filter(function (c) { return c.page === path; });
    if (!changes.length) return;
    var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
    var skip = 'script,style,textarea,title,template,noscript,svg,math,iframe';
    var managed = '[data-bind],[data-items],[data-faq],[data-contact-main],[data-contact-all],[data-announce]';
    var seen = {};
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    var work = [];
    var hit = function (key, apply) {
      var nth = seen[key] || 0;
      seen[key] = nth + 1;
      changes.forEach(function (c) { if (c.kind + '|' + c.tag + '|' + (c.attr || '') + '|' + c.text === key && c.nth === nth) work.push(function () { apply(c.value); }); });
    };
    var node;
    while ((node = walker.nextNode())) {
      var el = node.nodeType === 1 ? node : node.parentElement;
      if (!el || el.closest(skip)) continue;
      if (node.nodeType === 1) {
        ['alt', 'placeholder', 'title', 'aria-label'].forEach(function (a) {
          if (node.hasAttribute(a)) (function (n, attr) { hit('attr|' + n.tagName.toLowerCase() + '|' + attr + '|' + norm(n.getAttribute(attr)), function (v) { n.setAttribute(attr, v); }); })(node, a);
        });
      } else if (norm(node.nodeValue)) {
        (function (t) { hit('text|' + el.tagName.toLowerCase() + '||' + norm(t.nodeValue), function (v) { if (!el.closest(managed)) t.nodeValue = v; }); })(node);
      }
    }
    work.forEach(function (f) { f(); });
  }

  function load(src) {
    var s = document.createElement('script');
    s.src = src;
    document.body.appendChild(s);
  }

  document.addEventListener('DOMContentLoaded', function () {
    Array.prototype.forEach.call(document.querySelectorAll('link[data-kit-theme],link[data-kit-fonts]'), function (l) { l.remove(); });
    if (data.fontsHref) {
      var f = document.createElement('link');
      f.rel = 'stylesheet';
      f.href = data.fontsHref;
      document.head.appendChild(f);
    }
    var style = document.createElement('style');
    style.textContent = data.themeCss || '';
    document.head.appendChild(style);
    applyFinder();
    if (data.apply) {
      var main = document.querySelector('main') || document.body;
      main.textContent = '';
      var host = document.createElement('div');
      host.setAttribute('data-kit-application', data.apply);
      main.appendChild(host);
    }
    if ((data.files.seasons || []).length && !document.querySelector('script[src*="kit-season"]')) load('/site-snippets/kit-season.js');
    if ((data.files.popups || []).length && !document.querySelector('script[src*="kit-popups"]')) load('/site-snippets/kit-popups.js');
    if (document.querySelector('[data-kit-application]') && !document.querySelector('script[src*="kit-apply"]')) load('/site-snippets/kit-apply.js');
  });
})();

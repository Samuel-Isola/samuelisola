(function () {
  var KEY = 'kit:look:v1';
  var SITE = 'kit:sitelook:v1';
  var DEFAULTS = { mode: 'auto', accent: 'site', wall: 'none', dim: 0.45, frost: true, radius: 'soft', density: 'comfy', text: 'm' };

  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    var n = parseInt(h, 16);
    if (!/^[0-9a-f]{6}$/i.test(h)) n = 0x2350c8;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(rgb) {
    return '#' + rgb.map(function (c) { return Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, '0'); }).join('');
  }
  function lum(rgb) {
    var a = rgb.map(function (c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function mix(a, b, t) { return a.map(function (c, i) { return c + (b[i] - c) * t; }); }
  function readableOn(rgb, bg, toward) {
    for (var t = 0; t <= 1; t += 0.05) {
      var c = mix(rgb, toward, t);
      if (contrast(c, bg) >= 4.5) return toHex(c);
    }
    return toHex(toward);
  }

  function load() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function save(p) {
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
  }

  function siteLook() {
    try { return JSON.parse(localStorage.getItem(SITE) || '{}') || {}; } catch (e) { return {}; }
  }

  function apply(p) {
    var root = document.documentElement;
    var site = siteLook();
    var following = p.accent === 'site';
    var acc = hexToRgb(following ? site.accent : p.accent);
    var white = [255, 255, 255], black = [16, 16, 15];
    root.dataset.mode = p.mode;
    root.dataset.wall = p.wall;
    root.dataset.radius = p.radius;
    root.dataset.density = p.density;
    root.dataset.text = p.text;
    if (p.frost) root.dataset.frost = ''; else delete root.dataset.frost;
    var s = root.style;
    s.setProperty('--accent', toHex(acc));
    s.setProperty('--on-accent', contrast(acc, white) >= contrast(acc, black) ? '#FFFFFF' : '#10100F');
    s.setProperty('--accent-ink-l', readableOn(acc, [243, 243, 240], [0, 0, 0]));
    s.setProperty('--accent-ink-d', readableOn(acc, [28, 28, 27], white));
    s.setProperty('--wall-dim', String(p.wall === 'none' ? 0 : p.dim));
    if (following && /^[\w ,'"-]{1,200}$/.test(site.head || '')) s.setProperty('--font-site', site.head); else s.removeProperty('--font-site');
    var font = document.getElementById('kit-site-font');
    var href = following && /^https:\/\/fonts\.googleapis\.com\//.test(site.href || '') ? site.href : '';
    if (font && font.getAttribute('href') !== href) { font.remove(); font = null; }
    if (href && !font) {
      font = document.createElement('link');
      font.id = 'kit-site-font';
      font.rel = 'stylesheet';
      font.href = href;
      document.head.appendChild(font);
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
    var dark = p.mode === 'dark' || (p.mode === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    meta.content = dark ? '#121211' : '#F3F3F0';
  }

  window.KitLook = { KEY: KEY, SITE: SITE, site: siteLook, DEFAULTS: DEFAULTS, load: load, save: save, apply: apply, contrast: function (a, b) { return contrast(hexToRgb(a), hexToRgb(b)); } };
  apply(load());

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__kitInstall = e;
    window.dispatchEvent(new Event('kit:installable'));
  });
  window.addEventListener('appinstalled', function () { window.__kitInstall = null; });
})();

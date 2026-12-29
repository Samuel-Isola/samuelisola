(function () {
  if (window.kitSeasonStarted) return;
  window.kitSeasonStarted = true;
  var get = function (f) { return fetch('/content/' + f + '.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
  Promise.all([get('seasons'), get('meta'), get('settings')]).then(function (res) {
    var list = res[0] || [];
    var zone = (res[2] && res[2].timezone) || (res[1] && res[1].timezone) || undefined;
    var today;
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      var pick = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
      today = pick('month') + '-' + pick('day');
    } catch (e) { today = new Date().toISOString().slice(5, 10); }
    var active = list.filter(function (s) { return s.mode === 'now'; })[0] || list.filter(function (s) {
      return s.mode === 'dates' && s.from && s.to && (s.from <= s.to ? today >= s.from && today <= s.to : today >= s.from || today <= s.to);
    })[0];
    if (active) show(active);
  });

  function show(s) {
    var color = function (v) { return /^#[0-9a-f]{3,8}$/i.test(v) ? v : ''; };
    var css = '';
    if (s.colors) css += ':root:root:root{--accent:' + color(s.accent) + ';--accent-ink:' + color(s.accentInk) + '}';
    css += '.kit-ribbon{margin:0;padding:8px 16px;text-align:center;font-weight:600;font-size:14px;background:' + color(s.ribbon) + ';color:' + color(s.ribbonInk) + '}'
      + '.kit-fx{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:40}'
      + '.kit-fx i{position:absolute;top:-24px;font-style:normal;animation:kit-fall linear forwards;will-change:transform}'
      + '@keyframes kit-fall{to{transform:translate3d(var(--x),110vh,0) rotate(var(--r))}}'
      + '.kit-fx.kit-stars i{animation:kit-twinkle ease-in-out 3 both}@keyframes kit-twinkle{0%,100%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1)}}'
      + '.kit-fx.kit-hearts i{top:auto;bottom:-24px;animation-name:kit-rise}@keyframes kit-rise{to{transform:translate3d(var(--x),-110vh,0)}}'
      + '@media (prefers-reduced-motion:reduce){.kit-fx{display:none}}';
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    document.documentElement.setAttribute('data-season', s.key);
    if (s.message && !document.querySelector('.kit-ribbon')) {
      var p = document.createElement('p');
      p.className = 'kit-ribbon';
      p.textContent = s.message;
      document.body.insertBefore(p, document.body.firstChild);
    }
    if (s.effect === 'none' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var glyph = { snow: ['❄', '•'], confetti: ['■', '●', '▲'], hearts: ['♥'], leaves: ['🍂', '🍁'], stars: ['✦', '✧'] }[s.effect] || ['•'];
    var tint = { snow: ['#9ecbff', '#cfe6ff'], confetti: [s.accent, s.ribbonInk, '#2563eb', '#16a34a'], hearts: [s.accent, '#f472b6'], leaves: ['#b45309'], stars: ['#eab308', s.accent] }[s.effect] || [s.accent];
    var box = document.createElement('div');
    box.className = 'kit-fx kit-' + s.effect;
    box.setAttribute('aria-hidden', 'true');
    var count = window.innerWidth < 700 ? 18 : 32;
    for (var i = 0; i < count; i++) {
      var f = document.createElement('i');
      f.textContent = glyph[i % glyph.length];
      f.style.left = Math.random() * 100 + 'vw';
      if (s.effect === 'stars') f.style.top = Math.random() * 70 + 'vh';
      f.style.color = color(tint[i % tint.length]) || '#999';
      f.style.fontSize = 10 + Math.random() * 12 + 'px';
      f.style.animationDuration = 4 + Math.random() * 5 + 's';
      f.style.animationDelay = Math.random() * 4 + 's';
      f.style.setProperty('--x', Math.round(Math.random() * 120 - 60) + 'px');
      f.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
      box.appendChild(f);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 14000);
  }
})();

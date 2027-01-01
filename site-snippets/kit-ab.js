(function () {
  var tag = document.currentScript;
  var side = tag && tag.getAttribute('data-side');
  var test;
  try { test = JSON.parse(tag.getAttribute('data-test')); } catch (e) { return; }
  if (!test || window.KIT_PREVIEW || window.kitPersona) return;

  if (side === 'b') {
    try {
      var held = sessionStorage.getItem('kit:ref');
      if (held !== null) { window.kitRef = held; sessionStorage.removeItem('kit:ref'); }
    } catch (e) {}
  }

  var forced = (/[?&]kitv=([ab])(&|$)/.exec(location.search) || [])[1];
  var mine = null;
  function read() { try { return JSON.parse(localStorage.getItem('kit:ab') || '{}') || {}; } catch (e) { return {}; } }
  if (!forced) {
    try {
      if (localStorage.getItem('kit:notrack')) return;
      mine = read()[test.id];
      if (!mine) {
        if (side === 'b') return;
        mine = { v: Math.random() < 0.5 ? 'a' : 'b', g: test.goal, seen: 0, sent: 0, won: 0 };
      }
      var keep = {};
      keep[test.id] = mine;
      localStorage.setItem('kit:ab', JSON.stringify(keep));
    } catch (e) { return; }
  }
  var version = forced || mine.v;

  function seen() {
    if (forced) return;
    var all = read();
    if (!all[test.id] || all[test.id].seen) return;
    all[test.id].seen = 1;
    try { localStorage.setItem('kit:ab', JSON.stringify(all)); } catch (e) { return; }
    if (window.kitAbCount) window.kitAbCount();
  }

  if (test.type === 'split') {
    if (side === 'a' && version === 'b') {
      try { sessionStorage.setItem('kit:ref', document.referrer); } catch (e) {}
      document.documentElement.style.visibility = 'hidden';
      location.replace(test.to + location.search + location.hash);
      setTimeout(function () { document.documentElement.style.visibility = ''; }, 4000);
      return;
    }
    if (side === version) seen();
    return;
  }

  var real = window.fetch;
  if (!real) return;
  window.fetch = function (input) {
    var request = real.apply(window, arguments);
    var url;
    try { url = new URL(typeof input === 'string' ? input : input.url || String(input), location.href); } catch (e) { return request; }
    if (url.origin !== location.origin || url.pathname !== '/content/pages.json') return request;
    return request.then(function (res) {
      if (!res.ok) return res;
      return res.clone().json().then(function (data) {
        var section = data && data[test.page] && data[test.page][test.field[0]];
        if (!section) return res;
        seen();
        if (version !== 'b') return res;
        var old = section[test.field[1]];
        if (test.goal.kind === 'click' && typeof old === 'string' && typeof test.value === 'string') window.kitAbWords = [test.value, old, test.goal.value];
        section[test.field[1]] = test.value;
        return new Response(JSON.stringify(data), { status: res.status, headers: { 'Content-Type': 'application/json' } });
      }).catch(function () { return res; });
    });
  };
})();

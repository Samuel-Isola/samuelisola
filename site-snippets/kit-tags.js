(function () {
  if (window.KIT_PREVIEW) return;
  var C = window.KIT_TAGS;
  if (!C || window.kitTags) return;
  var KEY = 'kit:consent';
  var started = false;

  function signedInHere() {
    try {
      for (var n = 0; n < localStorage.length; n++) if ((localStorage.key(n) || '').indexOf('kit:session:') === 0) return true;
    } catch (e) {}
    return false;
  }
  function load(src, attrs) {
    if (signedInHere()) return;
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    if (attrs) for (var k in attrs) s.setAttribute(k, attrs[k]);
    (document.head || document.documentElement).appendChild(s);
  }
  function gtagStub() {
    if (window.gtag) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
  }

  var start = {
    gtag: function () {
      var first = C.ga4 || (C.gads && C.gads.id);
      if (!first) return;
      gtagStub();
      load('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(first));
      if (typeof window.kitRef === 'string') window.gtag('set', { page_referrer: window.kitRef });
      if (C.ga4) window.gtag('config', C.ga4);
      if (C.gads) window.gtag('config', C.gads.id);
    },
    gtm: function (id) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
      load('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(id));
    },
    clarity: function (id) {
      window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
      load('https://www.clarity.ms/tag/' + encodeURIComponent(id));
    },
    hubspot: function (c) {
      load('https://js' + (c.eu ? '-eu1' : '') + '.hs-scripts.com/' + encodeURIComponent(c.id) + '.js', { id: 'hs-script-loader' });
    },
    meta: function (id) {
      if (!window.fbq) {
        var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!window._fbq) window._fbq = n;
        n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
        load('https://connect.facebook.net/en_US/fbevents.js');
      }
      window.fbq('init', id);
      window.fbq('track', 'PageView');
    },
    tiktok: function (id) {
      var t = 'ttq';
      window.TiktokAnalyticsObject = t;
      var q = window[t] = window[t] || [];
      q.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
      q.setAndDefer = function (o, m) { o[m] = function () { o.push([m].concat(Array.prototype.slice.call(arguments, 0))); }; };
      for (var i = 0; i < q.methods.length; i++) q.setAndDefer(q, q.methods[i]);
      q.instance = function (n) { var e = q._i[n] || []; for (var j = 0; j < q.methods.length; j++) q.setAndDefer(e, q.methods[j]); return e; };
      q.load = function (e, o) {
        var u = 'https://analytics.tiktok.com/i18n/pixel/events.js';
        q._i = q._i || {}; q._i[e] = []; q._i[e]._u = u;
        q._t = q._t || {}; q._t[e] = +new Date();
        q._o = q._o || {}; q._o[e] = o || {};
        load(u + '?sdkid=' + encodeURIComponent(e) + '&lib=' + t);
      };
      q.load(id);
      q.page();
    },
    linkedin: function (c) {
      window._linkedin_partner_id = c.id;
      window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
      window._linkedin_data_partner_ids.push(c.id);
      if (!window.lintrk) {
        window.lintrk = function (a, b) { window.lintrk.q.push([a, b]); };
        window.lintrk.q = [];
      }
      load('https://snap.licdn.com/li.lms-analytics/insight.min.js');
    },
    x: function (c) {
      if (!window.twq) {
        var s = window.twq = function () { s.exe ? s.exe.apply(s, arguments) : s.queue.push(arguments); };
        s.version = '1.1'; s.queue = [];
        load('https://static.ads-twitter.com/uwt.js');
      }
      window.twq('config', c.id);
    },
    snap: function (id) {
      if (!window.snaptr) {
        var a = window.snaptr = function () { a.handleRequest ? a.handleRequest.apply(a, arguments) : a.queue.push(arguments); };
        a.queue = [];
        load('https://sc-static.net/scevent.min.js');
      }
      window.snaptr('init', id, {});
      window.snaptr('track', 'PAGE_VIEW');
    },
    pinterest: function (id) {
      if (!window.pintrk) {
        window.pintrk = function () { window.pintrk.queue.push(Array.prototype.slice.call(arguments)); };
        window.pintrk.queue = []; window.pintrk.version = '3.0';
        load('https://s.pinimg.com/ct/core.js');
      }
      window.pintrk('load', id);
      window.pintrk('page');
    },
  };

  function begin() {
    if (started) return;
    started = true;
    if (C.ga4 || C.gads) start.gtag();
    var list = ['gtm', 'clarity', 'hubspot', 'meta', 'tiktok', 'linkedin', 'x', 'snap', 'pinterest'];
    for (var i = 0; i < list.length; i++) {
      if (C[list[i]]) { try { start[list[i]](C[list[i]]); } catch (e) {} }
    }
  }

  function send(name, d) {
    if (!started) return;
    d = d || {};
    var lead = name === 'lead' || (name === 'contact' && C.tapsAsLeads);
    var w = window;
    try {
      if (C.gtm) w.dataLayer.push({ event: 'kit_' + name, kit_method: d.method || '', kit_form: d.type || '', kit_item: d.id || '' });
      if (C.ga4 && w.gtag) {
        if (name === 'lead') w.gtag('event', 'generate_lead', { send_to: C.ga4, form_type: d.type || 'form' });
        else if (name === 'contact') w.gtag('event', 'contact', { send_to: C.ga4, method: d.method || '' });
        else if (name === 'item') w.gtag('event', 'view_item', { send_to: C.ga4, items: [{ item_id: d.id }] });
      }
      if (C.gads && C.gads.lead && lead && w.gtag) w.gtag('event', 'conversion', { send_to: C.gads.id + '/' + C.gads.lead });
      if (C.meta && w.fbq) {
        if (name === 'lead') w.fbq('track', 'Lead');
        else if (name === 'contact') w.fbq('track', 'Contact');
        else if (name === 'item') w.fbq('track', 'ViewContent', { content_ids: [d.id], content_type: 'product' });
      }
      if (C.tiktok && w.ttq) {
        if (name === 'lead') w.ttq.track('SubmitForm');
        else if (name === 'contact') w.ttq.track('Contact');
        else if (name === 'item') w.ttq.track('ViewContent', { contents: [{ content_id: d.id }], content_type: 'product' });
      }
      if (C.linkedin && C.linkedin.lead && lead && w.lintrk) w.lintrk('track', { conversion_id: Number(C.linkedin.lead) });
      if (C.x && C.x.lead && lead && w.twq) w.twq('event', C.x.lead, {});
      if (C.snap && w.snaptr) {
        if (lead) w.snaptr('track', 'SIGN_UP');
        else if (name === 'item') w.snaptr('track', 'VIEW_CONTENT', { item_ids: [d.id] });
      }
      if (C.pinterest && w.pintrk && lead) w.pintrk('track', 'lead', { lead_type: d.type || d.method || 'contact' });
      if (C.clarity && w.clarity) w.clarity('event', name === 'item' ? 'item_view' : name);
    } catch (e) {}
  }

  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function remember(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  function banner() {
    if (!C.consent || document.getElementById('kit-consent')) return;
    var c = C.consent;
    var box = document.createElement('div');
    box.id = 'kit-consent';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Cookie choice');
    var st = box.style;
    st.position = 'fixed'; st.left = '12px'; st.right = '12px'; st.bottom = '12px'; st.zIndex = '2147483000';
    st.maxWidth = '560px'; st.margin = '0 auto'; st.padding = '16px'; st.borderRadius = '12px';
    st.background = '#FFFFFF'; st.color = '#10100F'; st.boxShadow = '0 8px 32px rgba(0,0,0,.22)';
    st.font = '15px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    var p = document.createElement('p');
    p.style.margin = '0 0 12px';
    p.textContent = c.text + ' ';
    if (c.privacyUrl) {
      var a = document.createElement('a');
      a.href = c.privacyUrl; a.textContent = 'Privacy policy'; a.style.color = 'inherit';
      p.appendChild(a);
    }
    var row = document.createElement('div');
    row.style.display = 'flex'; row.style.gap = '8px'; row.style.flexWrap = 'wrap';
    function btn(label, primary, fn) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      var s = b.style;
      s.font = 'inherit'; s.fontWeight = '600'; s.padding = '10px 18px'; s.borderRadius = '8px'; s.cursor = 'pointer';
      s.border = '1px solid #10100F'; s.background = primary ? '#10100F' : 'transparent'; s.color = primary ? '#FFFFFF' : '#10100F';
      b.addEventListener('click', fn);
      return b;
    }
    row.appendChild(btn(c.accept, true, function () { remember('yes'); box.remove(); begin(); }));
    row.appendChild(btn(c.decline, false, function () {
      var was = started;
      remember('no'); box.remove();
      if (was) location.reload();
    }));
    box.appendChild(p);
    box.appendChild(row);
    document.body.appendChild(box);
  }

  function boot() {
    if (!C.consent) return begin();
    var v = stored();
    if (v === 'yes') begin();
    else if (v !== 'no') banner();
  }

  window.kitTags = { send: send, consent: banner };
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();

(function () {
  if (window.kitApplyStarted) return;
  window.kitApplyStarted = true;
  var hosts = document.querySelectorAll('[data-kit-application]');
  if (!hosts.length) return;

  var el = function (tag, attrs, text) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  };
  var KEEP = 2 * 24 * 60 * 60 * 1000;
  var store = function (k, v) {
    try {
      if (v === undefined) {
        var was = JSON.parse(localStorage.getItem(k) || 'null');
        if (was && was.at && Date.now() - was.at < KEEP) return was.v;
        localStorage.removeItem(k);
        return null;
      }
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify({ at: Date.now(), v: v }));
    } catch (e) { return null; }
  };

  var css = el('style');
  css.textContent = '.ka{display:grid;gap:16px;max-width:560px;margin:0 auto}.ka h2,.ka h3{margin:0;line-height:1.2}.ka form,.ka fieldset{display:grid;gap:14px;border:0;margin:0;padding:0;min-width:0}'
    + '.ka .ka-q{display:grid;gap:6px}.ka label,.ka legend{font-weight:600;padding:0}.ka input:not([type=radio]):not([type=checkbox]),.ka textarea,.ka select{font:inherit;width:100%;box-sizing:border-box;padding:12px;border:1px solid rgba(127,127,127,.5);border-radius:10px;background:transparent;color:inherit}'
    + '.ka .ka-opt{display:flex;gap:10px;align-items:flex-start;font-weight:400;padding:6px 0}.ka .ka-opt input{width:20px;height:20px;margin:2px 0;accent-color:var(--accent,#1d4ed8)}'
    + '.ka small{opacity:.75}.ka .ka-err{color:#b91c1c;font-size:14px;margin:0}.ka [aria-invalid=true]{border-color:#b91c1c!important}'
    + '.ka .ka-row{display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap}.ka button{font:inherit;font-weight:700;padding:12px 20px;border-radius:999px;border:0;cursor:pointer;background:var(--accent,#1d4ed8);color:var(--accent-ink,#fff)}.ka button.ka-back{background:transparent;color:inherit;border:1px solid rgba(127,127,127,.5)}.ka button:disabled{opacity:.6}'
    + '.ka progress{width:100%;height:6px;accent-color:var(--accent,#1d4ed8)}.ka-sig{font-family:"Segoe Script","Bradley Hand",cursive;font-size:22px}';
  document.head.appendChild(css);

  fetch('/content/forms.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (data) {
    Array.prototype.forEach.call(hosts, function (host) {
      var app = data && (data.applications || []).filter(function (a) { return a.id === host.getAttribute('data-kit-application'); })[0];
      if (!app) { host.textContent = 'This form is not available.'; return; }
      render(host, app);
    });
  });

  function closedText(a) {
    var now = Date.now();
    if (a.open === false || (a.closes && now > a.closes)) return a.closedMessage || 'This form is closed for now.';
    if (a.opens && now < a.opens) return a.closedMessage || 'This form is not open yet.';
    return '';
  }

  function field(q, saved, uid) {
    var wrap = el('div', { class: 'ka-q' });
    var id = uid + '-' + q.id;
    var group = q.kind === 'choice' || q.kind === 'multi' || q.kind === 'yesno';
    var holder = group ? el('fieldset') : wrap;
    if (group) wrap.appendChild(holder);
    var labelText = q.label + (q.required ? '' : ' (optional)');
    holder.appendChild(group ? el('legend', {}, labelText) : el('label', { for: id }, q.kind === 'consent' ? 'Agreement' : labelText));
    if (group) {
      var list = q.kind === 'yesno' ? ['Yes', 'No'] : q.options || [];
      list.forEach(function (o) {
        var row = el('label', { class: 'ka-opt' });
        var i = el('input', { type: q.kind === 'multi' ? 'checkbox' : 'radio', name: q.id, value: o });
        if (saved && (saved === o || (Array.isArray(saved) && saved.indexOf(o) > -1))) i.checked = true;
        row.appendChild(i);
        row.appendChild(el('span', {}, o));
        holder.appendChild(row);
      });
    } else if (q.kind === 'consent') {
      if (q.text) holder.appendChild(el('small', {}, q.text));
      var row = el('label', { class: 'ka-opt' });
      var c = el('input', { type: 'checkbox', name: q.id, id: id, value: 'yes' });
      row.appendChild(c);
      row.appendChild(el('span', {}, q.label));
      holder.appendChild(row);
    } else {
      var type = { email: 'email', phone: 'tel', number: 'text', date: 'date' }[q.kind] || 'text';
      var input = q.kind === 'long' ? el('textarea', { rows: '4' }) : el('input', { type: type });
      input.id = id; input.name = q.id;
      input.setAttribute('maxlength', q.kind === 'long' ? '2000' : '200');
      if (q.kind === 'number') input.setAttribute('inputmode', 'decimal');
      if (q.kind === 'email') input.setAttribute('autocomplete', 'email');
      if (q.kind === 'phone') input.setAttribute('autocomplete', 'tel');
      if (q.id === 'name') input.setAttribute('autocomplete', 'name');
      if (q.kind === 'signature') { input.className = 'ka-sig'; input.setAttribute('placeholder', 'Type your full name'); }
      if (saved && typeof saved === 'string') input.value = saved;
      holder.appendChild(input);
    }
    if (q.help) holder.appendChild(el('small', {}, q.help));
    if (q.kind === 'signature') holder.appendChild(el('small', {}, 'Typing your name here counts as your signature.'));
    var err = el('p', { class: 'ka-err', role: 'alert', hidden: '' });
    wrap.appendChild(err);
    wrap.kit = { q: q, err: err };
    return wrap;
  }

  function valueOf(form, q) {
    var list = form.querySelectorAll('[name="' + q.id + '"]');
    if (q.kind === 'multi') return Array.prototype.filter.call(list, function (i) { return i.checked; }).map(function (i) { return i.value; });
    if (q.kind === 'choice' || q.kind === 'yesno') { var on = Array.prototype.filter.call(list, function (i) { return i.checked; })[0]; return on ? on.value : ''; }
    if (q.kind === 'consent') return list[0] && list[0].checked ? 'yes' : '';
    return list[0] ? list[0].value.trim() : '';
  }

  function problem(q, v) {
    var empty = Array.isArray(v) ? !v.length : !v;
    if (empty) return q.required ? (q.kind === 'consent' ? 'Please tick this to continue.' : 'Please fill this in.') : '';
    if (q.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'This should look like name@example.com.';
    if (q.kind === 'phone' && !/^\+?\d{7,15}$/.test(v.replace(/[^\d+]/g, ''))) return 'Include the country code, like +234.';
    if (q.kind === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) return 'Numbers only, please.';
    return '';
  }

  function render(host, app) {
    host.textContent = '';
    var box = el('div', { class: 'ka' });
    host.appendChild(box);
    box.appendChild(el('h2', {}, app.title));
    if (app.intro) box.appendChild(el('p', { style: 'white-space:pre-line' }, app.intro));
    var shut = closedText(app);
    if (shut) { box.appendChild(el('p', { role: 'status' }, shut)); return; }
    var key = 'kit:apply:' + app.id;
    var saved = store(key) || {};
    var started = Date.now();
    var form = el('form', { novalidate: '', 'data-kit-app': app.id });
    var many = app.sections.length > 1;
    var bar = many ? el('progress', { max: String(app.sections.length), value: '1', 'aria-label': 'Progress' }) : null;
    var step = many ? el('small', { 'aria-live': 'polite' }) : null;
    if (many) { form.appendChild(step); form.appendChild(bar); }
    var panels = app.sections.map(function (s, n) {
      var p = el('fieldset');
      if (s.title) p.appendChild(el('h3', {}, s.title));
      s.questions.forEach(function (q) { p.appendChild(field(q, saved[q.id], app.id + n)); });
      form.appendChild(p);
      return p;
    });
    var trap = el('input', { name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', style: 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0' });
    form.appendChild(trap);
    var status = el('p', { role: 'status' });
    var row = el('div', { class: 'ka-row' });
    var back = el('button', { type: 'button', class: 'ka-back' }, 'Back');
    var next = el('button', { type: 'submit' }, app.button);
    row.appendChild(back);
    row.appendChild(next);
    form.appendChild(row);
    form.appendChild(status);
    box.appendChild(form);

    var at = 0;
    function draw() {
      panels.forEach(function (p, i) { p.hidden = i !== at; });
      back.style.visibility = at ? 'visible' : 'hidden';
      next.textContent = at < panels.length - 1 ? 'Next' : app.button;
      if (many) { bar.value = at + 1; step.textContent = 'Step ' + (at + 1) + ' of ' + panels.length; }
    }
    function check(wrap) {
      var q = wrap.kit.q;
      var msg = problem(q, valueOf(form, q));
      wrap.kit.err.textContent = msg;
      wrap.kit.err.hidden = !msg;
      Array.prototype.forEach.call(wrap.querySelectorAll('input,textarea'), function (i) { i.setAttribute('aria-invalid', msg ? 'true' : 'false'); });
      return !msg;
    }
    var wraps = function (p) { return Array.prototype.filter.call(p.querySelectorAll('.ka-q'), function (w) { return w.kit; }); };
    function checkPanel(p) {
      var bad = wraps(p).filter(function (w) { return !check(w); });
      if (bad.length) {
        document.dispatchEvent(new CustomEvent('kit:formerror', { detail: { form: app.id, field: bad[0].kit.q.id } }));
        var f = bad[0].querySelector('input,textarea');
        if (f) f.focus();
      }
      return !bad.length;
    }
    function remember() {
      var out = {};
      app.sections.forEach(function (s) { s.questions.forEach(function (q) { if (q.kind !== 'consent' && q.kind !== 'signature') out[q.id] = valueOf(form, q); }); });
      store(key, out);
    }
    form.addEventListener('input', function (ev) {
      var w = ev.target.closest('.ka-q');
      if (w && w.kit && !w.kit.err.hidden) check(w);
      remember();
    });
    form.addEventListener('focusout', function (ev) {
      var w = ev.target.closest('.ka-q');
      if (w && w.kit && !w.contains(ev.relatedTarget) && ev.target.value) check(w);
    });
    back.addEventListener('click', function () { at = Math.max(0, at - 1); draw(); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!checkPanel(panels[at])) return;
      if (at < panels.length - 1) {
        at++;
        draw();
        var f = panels[at].querySelector('input,textarea');
        if (f) f.focus();
        return;
      }
      var answers = {};
      app.sections.forEach(function (s) { s.questions.forEach(function (q) { answers[q.id] = valueOf(form, q); }); });
      next.disabled = true;
      status.textContent = 'Sending...';
      var failed;
      fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign(window.kitFrom ? window.kitFrom() : {}, { type: 'application', form: app.id, answers: answers, website: trap.value, elapsed: Date.now() - started, page: 'apply-' + app.id })) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) { failed = d; throw new Error(d.error || 'Your form did not send.'); } }); })
        .then(function () {
          if (!window.KIT_PREVIEW) store(key, null);
          document.dispatchEvent(new CustomEvent('kit:lead', { detail: { type: 'application', form: app.id } }));
          box.textContent = '';
          box.appendChild(el('h2', {}, 'Sent'));
          box.appendChild(el('p', { role: 'status' }, app.success || 'Thank you. We have your form and will be in touch.'));
          box.scrollIntoView({ block: 'nearest' });
          if (app.redirect && /^(https?:\/\/|\/(?!\/))/.test(app.redirect) && !window.KIT_PREVIEW) setTimeout(function () { location.assign(app.redirect); }, 1200);
        })
        .catch(function (e) {
          next.disabled = false;
          status.textContent = e.message;
          if (failed && failed.field) document.dispatchEvent(new CustomEvent('kit:formerror', { detail: { form: app.id, field: failed.field } }));
        });
    });
    draw();
  }
})();

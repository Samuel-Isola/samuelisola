(function () {
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var seq = 0;

  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    for (var k in attrs || {}) {
      if (attrs[k] === false || attrs[k] == null) continue;
      if (k === 'text') node.textContent = attrs[k];
      else node.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    (kids || []).forEach(function (kid) { if (kid) node.appendChild(kid); });
    return node;
  }
  var KEEP = 2 * 24 * 60 * 60 * 1000;
  function read(key) {
    try {
      var was = JSON.parse(localStorage.getItem(key));
      if (was && was.at && Date.now() - was.at < KEEP) return was.v || {};
      localStorage.removeItem(key);
    } catch (e) {}
    return {};
  }
  function write(key, value) { try { if (value) localStorage.setItem(key, JSON.stringify({ at: Date.now(), v: value })); else localStorage.removeItem(key); } catch (e) {} }
  function choices(q) { return String(q.choices || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }

  window.kitSignup = function (host, o) {
    var started = Date.now();
    var uid = 'ks' + (++seq);
    var storeKey = 'kit:signup:' + o.list + ':' + o.id;
    var draft = read(storeKey);
    var rows = [];
    var form = el('form', { class: 'kit-signup', novalidate: true });

    (o.questions || []).forEach(function (q, i) {
      if (!q.label) return;
      var id = uid + '-' + i;
      var required = !!q.required;
      var helpId = q.help ? id + '-help' : null;
      var errId = id + '-err';
      var mark = required ? el('span', { class: 'kit-req', text: ' *', 'aria-hidden': 'true' }) : el('span', { class: 'kit-opt', text: ' (optional)' });
      var help = q.help ? el('p', { class: 'kit-help', id: helpId, text: q.help }) : null;
      var error = el('p', { class: 'kit-error', id: errId, hidden: true });
      var described = [helpId, errId].filter(Boolean).join(' ');
      var saved = draft[q.label];
      var box, inputs, value;

      if (q.kind === 'roster') {
        var list = el('ol', { class: 'kit-roster' });
        var count = Math.min(30, Math.max(1, Math.round(Number(q.rows) || 5)));
        var pairs = [];
        for (var n = 0; n < count; n++) {
          var was = (saved && saved[n]) || [];
          var name = el('input', { class: 'kit-input', type: 'text', maxlength: 40, placeholder: 'Player ' + (n + 1), 'aria-label': q.label + ', player ' + (n + 1) + ' name', autocomplete: 'off' });
          var tag = el('input', { class: 'kit-input', type: 'text', maxlength: 30, placeholder: 'ID', 'aria-label': q.label + ', player ' + (n + 1) + ' ID', autocomplete: 'off', inputmode: 'numeric' });
          name.value = was[0] || '';
          tag.value = was[1] || '';
          pairs.push([name, tag]);
          list.appendChild(el('li', null, [name, tag]));
        }
        box = el('fieldset', { class: 'kit-field', 'aria-describedby': described }, [el('legend', { class: 'kit-label' }, [document.createTextNode(q.label), mark]), help, list, error]);
        inputs = [pairs[0][0]];
        value = function () {
          var filled = pairs.map(function (p) { return [p[0].value.trim(), p[1].value.trim()]; }).filter(function (p) { return p[0] || p[1]; });
          return filled.map(function (p, k) { return (k + 1) + '. ' + (p[0] || '?') + ' - ' + (p[1] || '?'); }).join('\n');
        };
        rows.push({ q: q, keep: function () { return pairs.map(function (p) { return [p[0].value, p[1].value]; }); }, value: value, inputs: inputs, error: error });
      } else {
        var input;
        if (q.kind === 'long') input = el('textarea', { class: 'kit-input', rows: 4, maxlength: 2000 });
        else if (q.kind === 'choice' || q.kind === 'yesno') {
          var opts = q.kind === 'yesno' ? ['Yes', 'No'] : choices(q);
          input = el('select', { class: 'kit-input' }, [el('option', { value: '', text: 'Choose one' })].concat(opts.map(function (c) { return el('option', { value: c, text: c }); })));
        } else {
          input = el('input', {
            class: 'kit-input', maxlength: 200,
            type: q.kind === 'phone' ? 'tel' : q.kind === 'email' ? 'email' : 'text',
            inputmode: q.kind === 'number' ? 'decimal' : null,
            autocomplete: q.kind === 'phone' ? 'tel' : q.kind === 'email' ? 'email' : 'off',
          });
        }
        input.id = id;
        input.setAttribute('aria-describedby', described);
        if (required) input.setAttribute('aria-required', 'true');
        if (typeof saved === 'string') input.value = saved;
        box = el('div', { class: 'kit-field' }, [el('label', { class: 'kit-label', for: id }, [document.createTextNode(q.label), mark]), input, help, error]);
        value = function () { return input.value.trim(); };
        rows.push({ q: q, keep: function () { return input.value; }, value: value, inputs: [input], error: error });
      }
      form.appendChild(box);
    });

    var trap = el('input', { name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', class: 'kit-trap' });
    trap.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
    var status = el('p', { class: 'kit-status', role: 'status' });
    var button = el('button', { type: 'submit', class: o.buttonClass || 'kit-button', text: o.button || 'Send sign-up' });
    form.appendChild(trap);
    form.appendChild(button);
    form.appendChild(status);

    var save = function () {
      var out = {};
      rows.forEach(function (r) { out[r.q.label] = r.keep(); });
      write(storeKey, out);
    };
    form.addEventListener('input', save);
    form.addEventListener('change', save);

    function problem(q, v) {
      if (!v) return q.required ? 'Please fill this in.' : '';
      if (q.kind === 'email' && !EMAIL.test(v)) return 'This should look like name@example.com.';
      if (q.kind === 'phone' && !/^\+?\d{7,15}$/.test(v.replace(/[^\d+]/g, ''))) return 'Include the country code, like +234.';
      if (q.kind === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) return 'Numbers only here.';
      return '';
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var first = null;
      var answers = {};
      rows.forEach(function (r) {
        var v = r.value();
        var msg = problem(r.q, v);
        answers[r.q.label] = v;
        r.error.textContent = msg;
        r.error.hidden = !msg;
        r.inputs.forEach(function (input) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); });
        if (msg && !first) first = r.inputs[0];
      });
      if (first) { status.textContent = 'Check the highlighted answers above.'; first.focus(); return; }
      button.disabled = true;
      status.textContent = 'Sending...';
      var wait = Math.max(0, 2600 - (Date.now() - started));
      new Promise(function (go) { setTimeout(go, wait); })
        .then(function () {
          return fetch('/api/form', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign(window.kitFrom ? window.kitFrom() : {}, { type: 'signup', list: o.list, id: o.id, answers: answers, website: trap.value, elapsed: Date.now() - started, page: (document.body && document.body.dataset.page) || location.pathname })),
          });
        })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Your sign-up did not send.'); }); })
        .then(function () {
          write(storeKey, null);
          var done = el('div', { class: 'kit-done', role: 'status', tabindex: '-1' }, [el('p', { text: o.success || 'Your sign-up is in.' })]);
          host.replaceChildren(done);
          done.focus();
          try { document.dispatchEvent(new CustomEvent('kit:lead', { detail: { type: 'signup' } })); } catch (e) {}
        })
        .catch(function (e) {
          button.disabled = false;
          status.textContent = (e && e.message && e.message !== 'Failed to fetch' ? e.message : 'No connection.') + ' Your answers are still here.';
        });
    });

    host.replaceChildren(form);
    return form;
  };
})();

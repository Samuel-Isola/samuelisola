(function () {
  var forms = document.querySelectorAll('form[data-kit-form]');
  var REPLY = { whatsapp: 'on WhatsApp', call: 'with a call', sms: 'by text message', email: 'by email' };
  var gates = fetch('/content/forms.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  var closedText = function (g) {
    var now = Date.now();
    if (g.open === false || (g.closes && now > g.closes)) return g.closedMessage || 'This form is closed for now.';
    if (g.opens && now < g.opens) return g.closedMessage || 'This form is not open yet.';
    return '';
  };
  Array.prototype.forEach.call(forms, function (form) {
    var started = Date.now();
    var trap = document.createElement('input');
    trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off';
    trap.setAttribute('aria-hidden', 'true');
    trap.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
    form.appendChild(trap);
    var status = form.querySelector('[data-kit-status]');
    var gate = {};
    gates.then(function (all) {
      gate = (all && all.forms && all.forms[form.dataset.type || 'enquiry']) || {};
      var text = closedText(gate);
      if (!text) return;
      Array.prototype.forEach.call(form.querySelectorAll('input, textarea, select, button'), function (el) { el.disabled = true; });
      if (status) status.textContent = text;
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = form.querySelector('button[type=submit], button:not([type])');
      var data = Object.fromEntries(new FormData(form));
      if (!data.phone && !data.email) {
        if (status) status.textContent = 'Please add a phone number or an email address so we can reply.';
        return;
      }
      data.type = form.dataset.type || 'enquiry';
      data.page = document.body.dataset.page || location.pathname;
      data.elapsed = Date.now() - started;
      if (window.kitFrom) Object.assign(data, window.kitFrom());
      if (btn) btn.disabled = true;
      if (status) status.textContent = 'Sending...';
      fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Your message did not send.'); }); })
        .then(function () {
          var how = REPLY[data.prefers] || (data.email && !data.phone ? REPLY.email : '');
          try { document.dispatchEvent(new CustomEvent('kit:lead', { detail: { type: data.type, form: data.type } })); } catch (e) {}
          form.reset();
          if (status) status.textContent = gate.success || form.dataset.success || ('Thanks, your message is in. We will reply ' + (how || 'soon') + '.');
          if (gate.redirect && /^(https?:\/\/|\/(?!\/))/.test(gate.redirect) && !window.KIT_PREVIEW) setTimeout(function () { location.assign(gate.redirect); }, 800);
        })
        .catch(function (e) { if (status) status.textContent = e.message + ' Please try again, or use one of the contact links on this page.'; })
        .then(function () { if (btn) btn.disabled = false; });
    });
  });
})();

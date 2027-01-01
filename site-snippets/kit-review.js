(function () {
  var host = document.querySelector('[data-kit-review-form]');
  if (!host) return;
  var started = Date.now();
  var item = new URLSearchParams(location.search).get('item') || '';
  var style = document.createElement('style');
  style.textContent = '.kit-review{display:grid;gap:14px}.kit-review label{display:grid;gap:4px}.kit-review input:not([type=radio]):not([type=checkbox]),.kit-review textarea{font:inherit;padding:10px;width:100%;box-sizing:border-box}.kit-review fieldset{border:0;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:8px}.kit-review legend{margin-bottom:6px}.kit-review fieldset label{display:flex;align-items:center;gap:6px;min-height:40px;padding:0 10px;border:1px solid currentColor;border-radius:99px;cursor:pointer}.kit-review .kit-check{display:flex;gap:8px;align-items:flex-start}.kit-review button{font:inherit;font-weight:700;min-height:46px;border:0;border-radius:10px;background:var(--accent,#111);color:var(--accent-ink,#fff);cursor:pointer}.kit-review .kit-trap{position:absolute;left:-9999px}';
  document.head.appendChild(style);

  function el(tag, props, kids) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k in node) node[k] = props[k]; else node.setAttribute(k, props[k]); });
    (kids || []).forEach(function (kid) { node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid); });
    return node;
  }

  var name = el('input', { name: 'name', required: true, maxLength: 60, autocomplete: 'name' });
  var bought = el('input', { name: 'item', maxLength: 80, value: item.slice(0, 80) });
  var text = el('textarea', { name: 'message', required: true, maxLength: 600, rows: 4 });
  var scores = [5, 4, 3, 2, 1].map(function (n) {
    return el('label', {}, [el('input', { type: 'radio', name: 'rating', value: String(n), required: true }), n + (n === 1 ? ' star' : ' stars')]);
  });
  var consent = el('input', { type: 'checkbox', name: 'consent' });
  var trap = el('input', { name: 'website', tabIndex: -1, autocomplete: 'off', className: 'kit-trap', 'aria-hidden': 'true' });
  var button = el('button', { type: 'submit' }, ['Send review']);
  var status = el('p', { role: 'status' });
  var form = el('form', { className: 'kit-review' }, [
    el('h1', {}, ['How was it?']),
    el('fieldset', {}, [el('legend', {}, ['Your rating'])].concat(scores)),
    el('label', {}, ['Your review', text]),
    el('label', {}, ['What did you get? (you can leave this empty)', bought]),
    el('label', {}, ['Your name', name]),
    el('label', { className: 'kit-check' }, [consent, el('span', {}, ['You may show this on your website with my first name and the first letter of my last name.'])]),
    trap, button, status,
  ]);
  host.appendChild(form);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var picked = form.querySelector('input[name=rating]:checked');
    button.disabled = true;
    status.textContent = 'Sending...';
    var said = null;
    fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'review', name: name.value, item: bought.value, message: text.value, rating: picked ? Number(picked.value) : 0, consent: consent.checked, website: trap.value, elapsed: Date.now() - started }) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (!r.ok) { said = body.error; throw new Error(); }
          host.textContent = '';
          host.appendChild(el('h1', {}, ['Thank you']));
          host.appendChild(el('p', {}, ['Your review has been sent.']));
        });
      })
      .catch(function () {
        button.disabled = false;
        status.textContent = said || 'That did not send. Check your connection and try again.';
      });
  });
})();

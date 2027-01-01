(function () {
  var hosts = document.querySelectorAll('[data-kit-reviews]');
  if (!hosts.length) return;
  function box(host) { return host.closest('[data-kit-reviews-section]') || host; }
  hosts.forEach(function (h) { box(h).hidden = true; });
  fetch('/content/customer-reviews.json')
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      var style = document.createElement('style');
      style.textContent = '.kit-reviews{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));list-style:none;padding:0;margin:0}.kit-reviews li{border:1px solid currentColor;border-radius:12px;padding:16px}.kit-reviews p{margin:8px 0 0}';
      document.head.appendChild(style);
      hosts.forEach(function (host) {
        var ul = document.createElement('ul');
        ul.className = 'kit-reviews';
        var most = Number(host.getAttribute('data-kit-reviews')) || 6;
        list.slice(0, most).forEach(function (review) {
          var n = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 0)));
          var li = document.createElement('li');
          var score = document.createElement('div');
          score.setAttribute('role', 'img');
          score.setAttribute('aria-label', n + ' out of 5');
          score.textContent = '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n);
          var words = document.createElement('p');
          words.textContent = String(review.text || '');
          var who = document.createElement('p');
          who.appendChild(document.createElement('small')).textContent = [review.name, review.item].filter(Boolean).join(' · ');
          li.appendChild(score);
          li.appendChild(words);
          li.appendChild(who);
          ul.appendChild(li);
        });
        host.textContent = '';
        host.appendChild(ul);
        box(host).hidden = false;
      });
    })
    .catch(function () {});
})();

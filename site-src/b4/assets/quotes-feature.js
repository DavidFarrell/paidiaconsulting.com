/* Home page testimonials (design system 2.0, draft 4, 17 Dec 2026): one quote is featured, wider and on night.
   Clicking, tapping, Enter or Space on another quote features that one instead. Nothing changes by itself. */
(function () {
  var g = document.querySelector('.ws-grid');
  if (!g) return;
  var qs = Array.prototype.slice.call(g.querySelectorAll('.ws-q'));
  function set(i) {
    qs.forEach(function (q, k) { q.classList.toggle('is-featured', k === i); q.setAttribute('aria-pressed', String(k === i)); });
    g.setAttribute('data-feature', String(i + 1));
  }
  qs.forEach(function (q, i) {
    var bq = q.querySelector('blockquote');
    q.tabIndex = 0;
    q.setAttribute('role', 'button');
    q.setAttribute('aria-label', 'Feature this quote: ' + (bq ? bq.textContent : ''));
    q.addEventListener('click', function () { set(i); });
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(i); } });
  });
  set(0);
})();

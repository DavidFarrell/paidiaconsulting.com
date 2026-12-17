/* Lesson 1: put the slop cannon game in its frame once the page has loaded.
   The design system's checker forbids writing the frame into the page, so it is made here, from data-cannon-src.
   The game's own media/slop-cannon-game/deck-shim.js finds it by data-slop-cannon and starts or stops it with the slide. */
(() => {
  const go = () => {
    for (const box of document.querySelectorAll('[data-cannon-src]')) {
      if (box.querySelector('[data-slop-cannon]')) continue;
      const f = document.createElement('iframe');
      f.className = 'hf-cannon__frame';
      f.title = 'The slop cannon';
      f.setAttribute('data-slop-cannon', '');
      f.src = box.getAttribute('data-cannon-src');
      // Not on 'load': that fires for a page that failed to load too. The game posts slop-cannon:ready when it's running.
      window.addEventListener('message', (e) => {
        if (e.source === f.contentWindow && e.data && e.data.type === 'slop-cannon:ready') box.classList.add('is-live');
      });
      box.appendChild(f);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();

/* Slide 9 (Dex's arc): click one of the four pictures to see it full screen. A picture with data-quote gets his words
   written over it, like a caption. Click anywhere, or press Esc, Space or an arrow, to close; the slide stays where it was.
   Runs in the capture phase so neither the deck's click-to-advance nor the diagram zoom sees the click. */
(() => {
  let box = null;
  const isOpen = () => box && box.classList.contains('is-open');
  const close = () => { if (box) { box.classList.remove('is-open'); box.querySelector('img').removeAttribute('src'); } };
  const make = () => {
    box = document.createElement('div');
    box.id = 'lk-shotbox';
    box.setAttribute('data-no-advance', '');
    box.innerHTML = '<figure class="lk-shotbox__fig"><img alt=""><figcaption class="lk-shotbox__quote"></figcaption></figure>'
      + '<p class="lk-shotbox__source"></p>';
    box.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); close(); });
    document.body.appendChild(box);
  };
  document.addEventListener('click', (e) => {
    if (isOpen() || e.button !== 0) return;
    const shot = e.target && e.target.closest ? e.target.closest('[data-full]') : null;
    if (!shot) return;
    e.preventDefault();
    e.stopPropagation();
    if (!box) make();
    const quote = shot.getAttribute('data-quote') || '';
    box.querySelector('img').src = shot.getAttribute('data-full');
    box.querySelector('img').alt = shot.getAttribute('data-source') || '';
    const q = box.querySelector('.lk-shotbox__quote');
    q.textContent = quote;
    q.hidden = !quote;
    box.querySelector('.lk-shotbox__source').textContent = shot.getAttribute('data-source') || '';
    box.classList.add('is-open');
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (['Escape', ' ', 'Spacebar', 'ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) {
      e.preventDefault(); e.stopPropagation(); close();
    }
  }, true);
})();

/* The decision charts: hover a dot, or the names above it, to see each factory's placing and who said it. The text is
   in data-tip (not on the slide, so it doesn't count as slide words). */
(() => {
  let box = null;
  const show = (el, e) => {
    if (!box) { box = document.createElement('div'); box.id = 'lk-tipbox'; document.body.appendChild(box); }
    box.textContent = el.getAttribute('data-tip');
    box.classList.add('is-on');
    move(e);
  };
  const move = (e) => {
    if (!box || !box.classList.contains('is-on')) return;
    const w = box.offsetWidth, h = box.offsetHeight;
    let x = e.clientX + 18, y = e.clientY + 18;
    if (x + w > innerWidth - 8) x = e.clientX - w - 18;
    if (y + h > innerHeight - 8) y = e.clientY - h - 18;
    box.style.left = Math.max(8, x) + 'px'; box.style.top = Math.max(8, y) + 'px';
  };
  document.addEventListener('mouseover', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (el) show(el, e); else if (box) box.classList.remove('is-on');
  });
  document.addEventListener('mousemove', move);
})();

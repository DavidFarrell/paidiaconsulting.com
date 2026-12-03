/* Deck side of the slop cannon iframe. Include once in the deck page, after deck-stage.js:
     <script src="media/slop-cannon-game/deck-shim.js"></script>
   and mark the iframe with data-slop-cannon. It:
   - starts the scene fresh each time its slide is shown, and stops it when you leave;
   - lets R reset the scene while that slide is up (instead of deck-stage's R = back to slide 1);
   - passes on keys the game forwards (arrows, Space, PageDown...) after a click has put focus in the iframe;
   - hands focus back to the deck when you leave the slide. */
(() => {
  const frames = () => Array.from(document.querySelectorAll('iframe[data-slop-cannon]'));
  const send = (f, cmd) => { try { f.contentWindow.postMessage({ type: 'slop-cannon', cmd }, '*'); } catch (e) {} };
  const slideOf = (f) => { let n = f; while (n.parentElement && n.parentElement.tagName !== 'DECK-STAGE') n = n.parentElement; return n.parentElement ? n : null; };
  const isShown = (f) => { const s = slideOf(f); return s ? s.hasAttribute('data-deck-active') : true; };

  document.addEventListener('slidechange', (e) => {
    for (const f of frames()) {
      const s = slideOf(f);
      if (e.detail.slide === s) send(f, 'show');
      else if (e.detail.previousSlide === s) { send(f, 'stop'); if (document.activeElement === f) f.blur(); }
    }
  });

  window.addEventListener('message', (e) => {
    const f = frames().find((x) => x.contentWindow === e.source);
    const d = e.data;
    if (!f || !d) return;
    if (d.type === 'slop-cannon:ready') send(f, isShown(f) ? 'show' : 'stop');
    if (d.type === 'slop-cannon:key') {
      if (isShown(f)) f.blur();
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: d.key, code: d.code, shiftKey: d.shiftKey, altKey: d.altKey, ctrlKey: d.ctrlKey, metaKey: d.metaKey, bubbles: true, cancelable: true,
      }));
    }
  });

  // Capture phase, so it runs before deck-stage's own keydown handler on window.
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'r' && e.key !== 'R')) return;
    const f = frames().find(isShown);
    if (!f) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    send(f, 'reset');
  }, true);
})();

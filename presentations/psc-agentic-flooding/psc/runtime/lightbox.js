/*
 * psc-lightbox - click-to-zoom image viewer for PSC Presentation decks.
 * ----------------------------------------------------------------------
 * Self-contained, dependency-free, injects its own CSS. Load it after the
 * deck runtime:  <script src="psc/runtime/lightbox.js"></script>
 *
 *   - Click any <img> on a slide to open it full-viewport. If the image has
 *     a `data-lightbox="url"` attribute, that URL is shown instead (use it
 *     for a full-resolution or highlighted copy).
 *   - Left / Right step through every zoomable image on the CURRENT slide,
 *     in document order. Two images: img1 Right -> img2, img2 Left -> img1.
 *   - Pushing past either end closes: Left off the first image, Right off
 *     the last. With one image, either arrow closes.
 *   - Also closes on Escape and on any click.
 *   - Opt out per image with `data-no-zoom` (icons, logos, decoration).
 *
 * Deck coexistence: deck-stage uses Left / Right / Space for slide
 * navigation on `window` (bubble phase). This module registers its keydown
 * handler at the CAPTURE phase only WHILE OPEN, and consumes Left / Right /
 * Escape / Space / PageUp / PageDown / Tab so deck-stage never sees them.
 * While closed the listener is removed, so slide navigation is untouched.
 * Ported from the Riso Zine system's runtime/lightbox.js (13 Oct 2026).
 */
(function () {
  'use strict';

  if (window.__pscLightboxLoaded) return;      // singleton - safe if double-included
  window.__pscLightboxLoaded = true;

  var STYLE_ID = 'psc-lightbox-style';

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '.psc-lightbox{position:fixed;inset:0;z-index:2147483647;display:flex;',
      'align-items:center;justify-content:center;background:rgba(27,30,86,0.92);',
      'cursor:zoom-out;opacity:0;visibility:hidden;pointer-events:none;',
      'transition:opacity .15s ease, visibility .15s ease;}',
      '.psc-lightbox.is-open{opacity:1;visibility:visible;pointer-events:auto;}',
      '.psc-lightbox__img{max-width:92vw;max-height:92vh;object-fit:contain;',
      'box-shadow:0 10px 50px rgba(0,0,0,.55);background:#fff;}',
      '.psc-lightbox__count{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);',
      'color:rgba(255,255,255,.8);font:600 15px/1 "Gilroy",Arial,sans-serif;letter-spacing:.08em;}',
      '[data-deck-slide] img:not([data-no-zoom]){cursor:zoom-in;}',
      '@media (prefers-reduced-motion: reduce){.psc-lightbox{transition:none;}}',
      '@media print{.psc-lightbox{display:none !important;}}'
    ].join('');
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  function srcOf(el) {
    var big = el.getAttribute('data-lightbox');
    if (big) {
      try { return new URL(big, document.baseURI).href; } catch (e) { return big; }
    }
    return el.currentSrc || el.src || '';
  }

  function isZoomable(el) {
    if (!el || el.tagName !== 'IMG') return false;
    if (el.hasAttribute('data-no-zoom')) return false;
    if (el.classList.contains('psc-lightbox__img')) return false;
    return !!(el.closest && el.closest('[data-deck-slide]'));
  }

  // The navigable set: every zoomable image on the same slide, in document order.
  function siblingsOf(el) {
    var slide = el.closest('[data-deck-slide]');
    return Array.prototype.slice.call(slide.querySelectorAll('img')).filter(isZoomable);
  }

  var overlay = null, viewer = null, count = null, opened = false;
  var list = [], idx = 0;

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'psc-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.tabIndex = -1;
    viewer = document.createElement('img');
    viewer.className = 'psc-lightbox__img';
    viewer.alt = '';
    count = document.createElement('div');
    count.className = 'psc-lightbox__count';
    overlay.append(viewer, count);
    document.body.appendChild(overlay);
  }

  function render() {
    var el = list[idx];
    viewer.src = srcOf(el);
    var alt = el.getAttribute('alt') || '';
    viewer.alt = alt;
    overlay.setAttribute('aria-label', alt ? ('Image viewer: ' + alt) : 'Image viewer');
    count.textContent = list.length > 1 ? (idx + 1) + ' / ' + list.length : '';
  }

  function open(el) {
    if (opened) return;
    list = siblingsOf(el);
    idx = list.indexOf(el);
    if (idx < 0) { list = [el]; idx = 0; }
    ensureOverlay();
    render();
    opened = true;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    overlay.focus();
    document.addEventListener('keydown', onKey, true);
  }

  function close() {
    if (!opened) return;
    opened = false;
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.remove('is-open');
    overlay.setAttribute('aria-hidden', 'true');
  }

  // Step within the set; pushing past either end closes the viewer.
  function step(dir) {
    var next = idx + dir;
    if (next < 0 || next >= list.length) { close(); return; }
    idx = next;
    render();
  }

  function onKey(e) {
    if (!opened) return;
    var k = e.key;
    if (['ArrowRight', 'ArrowLeft', 'Escape', ' ', 'Spacebar', 'PageDown', 'PageUp', 'Tab'].indexOf(k) < 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (k === 'Escape') close();
    else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Spacebar') step(1);
    else if (k === 'ArrowLeft' || k === 'PageUp') step(-1);
  }

  // Capture phase, so a click on a slide image never reaches deck-stage.
  document.addEventListener('click', function (e) {
    if (opened) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var el = e.target && e.target.closest && e.target.closest('img');
    if (!isZoomable(el) || el.closest('a[href]')) return;
    e.preventDefault();
    e.stopPropagation();
    open(el);
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectStyle);
  else injectStyle();
})();

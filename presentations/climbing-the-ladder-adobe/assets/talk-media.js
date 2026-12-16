/*
 * talk-media - the Adobe talk's pictures and clips (15 Dec 2026). Load after deck-stage.js and zoom-laser.js.
 *
 * A click anywhere on a figure (the picture, its frame or its caption) opens it full screen. It never moves the
 * slide on. David asked for this on 15 Dec: clicking a clip used to play it in place, or move to the next slide.
 * - Pictures and diagrams go to zoom-laser's lightbox (arrows step through the slide's pictures).
 * - Clips open in their own lightbox, from the same moment. Silent loops keep looping. Clips with sound open with
 *   their controls and sound, playing; the small copy on the slide pauses.
 * Close: click outside the clip, or Esc, Space or an arrow key. A click on a link in a caption still follows it.
 *
 * Silent loops (<video data-autoplay muted loop>) also start from the top when their slide shows.
 */
(function () {
  function start(slide) {
    if (!slide) return;
    Array.prototype.forEach.call(slide.querySelectorAll('video[data-autoplay]'), function (v) {
      try { v.currentTime = 0; var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    });
  }

  var box = null;
  function close() {
    if (!box) return;
    var lv = box.querySelector('video');
    if (lv) { try { lv.pause(); } catch (e) {} }
    box.remove(); box = null;
  }
  function openVideo(src_v) {
    close();
    var sound = src_v.hasAttribute('controls');
    var t = src_v.currentTime || 0;
    if (sound) { try { src_v.pause(); } catch (e) {} }
    box = document.createElement('div');
    box.className = 'tm-lightbox';
    var v = document.createElement('video');
    v.playsInline = true; v.autoplay = true;
    if (sound) { v.controls = true; v.muted = src_v.muted; } else { v.muted = true; v.loop = true; }
    v.src = src_v.currentSrc || (src_v.querySelector('source') || {}).src;
    v.addEventListener('loadedmetadata', function () {
      try { v.currentTime = t; var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }, { once: true });
    box.appendChild(v);
    // A click on a clip with controls is for its controls; any other click closes.
    box.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      if (sound && e.target === v) return;
      close();
    });
    document.body.appendChild(box);
  }

  // The figure a click landed in, if it holds something to zoom (not a game, not a placeholder).
  function figureFor(e) {
    var path = (e.composedPath && e.composedPath()) || [e.target];
    for (var i = 0; i < path.length; i++) {
      var n = path[i];
      if (!n || !n.tagName) continue;
      if (n.matches('a[href], button, iframe, #ph-lightbox, .tm-lightbox')) return null;
      if (n.matches('deck-stage > section')) return null;
      if (n.matches('figure.ph-media')) return n;
    }
    return null;
  }

  function init() {
    var deck = document.querySelector('deck-stage');
    if (!deck) return;
    deck.addEventListener('slidechange', function (e) { close(); start(e.detail && e.detail.slide); });
    var n = parseInt((location.hash || '#1').slice(1), 10) || 1;
    start(document.querySelectorAll('deck-stage > section')[n - 1]);

    // Capture phase on window: runs before the video's own controls and before the deck's click-to-advance.
    window.addEventListener('click', function (e) {
      if (box || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var zl = document.getElementById('ph-lightbox');
      if (zl && zl.classList.contains('is-open')) return;
      var f = figureFor(e);
      if (!f) return;
      var v = f.querySelector('video');
      if (v) { e.stopPropagation(); e.preventDefault(); openVideo(v); return; }
      var pic = f.querySelector('img, image-slot, svg[data-zoom]');
      if (!pic) return;
      // A click right on the picture goes on to zoom-laser as it is. Anywhere else on the figure, pass it on.
      var path = (e.composedPath && e.composedPath()) || [];
      if (path.indexOf(pic) >= 0) return;
      e.stopPropagation(); e.preventDefault();
      pic.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window }));
    }, true);

    window.addEventListener('keydown', function (e) {
      if (!box) return;
      var k = e.key;
      if (k === 'Escape' || k === ' ' || k === 'Spacebar' || /^Arrow/.test(k) || k === 'PageDown' || k === 'PageUp') {
        e.stopImmediatePropagation(); e.preventDefault(); close();
      }
    }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

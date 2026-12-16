/* The deck's own behaviour, unchanged from David's original: click a picture to zoom, slide numbers, and the L key laser pointer. */

(function () {
  // One reusable overlay holding both an <img> (raster) and an SVG plate.
  var overlay = null, overlayImg = null, svgWrap = null;
  var group = [], idx = 0;   // items: {kind:'img',src} | {kind:'svg',el}

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'ph-lightbox';
    overlayImg = document.createElement('img');
    overlayImg.alt = '';
    overlay.appendChild(overlayImg);
    svgWrap = document.createElement('div');
    svgWrap.id = 'ph-lightbox-svg';
    overlay.appendChild(svgWrap);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) { e.stopPropagation(); close(); });
    return overlay;
  }

  function isOpen() { return overlay && overlay.classList.contains('is-open'); }

  // Render whatever item is at idx - a raster src into the <img>, or a cloned
  // inline <svg> scaled to fit the viewport onto the paper plate.
  function render() {
    var it = group[idx];
    if (!it) return;
    if (it.kind === 'svg') {
      overlayImg.style.display = 'none';
      svgWrap.style.display = 'block';
      var el = it.el;
      var vb = (el.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      var w = vb[2] || el.clientWidth || 600, h = vb[3] || el.clientHeight || 400;
      var pad = 28;
      var availW = window.innerWidth * 0.92 - pad * 2;
      var availH = window.innerHeight * 0.92 - pad * 2;
      var scale = Math.min(availW / w, availH / h);
      var dw = Math.round(w * scale), dh = Math.round(h * scale);
      var clone = el.cloneNode(true);
      clone.setAttribute('width', dw);
      clone.setAttribute('height', dh);
      clone.style.width = dw + 'px';
      clone.style.height = dh + 'px';
      clone.style.display = 'block';
      svgWrap.style.padding = pad + 'px';
      svgWrap.innerHTML = '';
      svgWrap.appendChild(clone);
    } else {
      svgWrap.style.display = 'none';
      svgWrap.innerHTML = '';
      overlayImg.style.display = 'block';
      overlayImg.src = it.src;
    }
  }

  function show(i) {
    if (!group.length) return;
    idx = (i + group.length) % group.length;
    render();
  }

  function open(node) {
    var g = groupFor(node);
    if (!g.items.length) return;
    group = g.items; idx = g.idx;
    ensureOverlay();
    render();
    overlay.classList.add('is-open');
  }

  function close() {
    if (overlay) {
      overlay.classList.remove('is-open');
      overlayImg.removeAttribute('src');
      if (svgWrap) svgWrap.innerHTML = '';
    }
    group = []; idx = 0;
  }

  function resolve(raw) {
    if (!raw) return '';
    try { return new URL(raw, document.baseURI).href; } catch (e) { return raw; }
  }

  function srcFor(node) {
    if (!node) return '';
    var tag = (node.tagName || '').toLowerCase();
    if (tag === 'image-slot') {
      try {
        var inner = node.shadowRoot && node.shadowRoot.querySelector('img[part="image"]');
        if (inner && inner.getAttribute('src')) return resolve(inner.getAttribute('src'));
      } catch (e) {}
      return resolve(node.getAttribute('src'));
    }
    if (tag === 'img') return resolve(node.getAttribute('src') || node.currentSrc || node.src);
    return '';
  }

  // Turn a node into a lightbox item, or null if it isn't zoomable.
  function itemFor(node) {
    if (!node) return null;
    var tag = (node.tagName || '').toLowerCase();
    if (tag === 'svg') return { kind: 'svg', el: node };
    var s = srcFor(node);
    return s ? { kind: 'img', src: s } : null;
  }

  // Build the navigable set. If the clicked node is inside a [data-gallery]
  // container, the set is every zoomable item in that container (document
  // order) and arrows cycle through them. Otherwise the set is just the one
  // item, and arrows close (single-item behaviour).
  function groupFor(node) {
    // No [data-gallery]: the set is every picture on the same slide that is
    // showing right now (build steps not yet revealed are left out).
    var gal = node.closest ? (node.closest('[data-gallery]') || node.closest('section.ph-stage')) : null;
    var items = [], idx0 = 0;
    if (gal) {
      var nodes = Array.prototype.slice.call(gal.querySelectorAll('image-slot, img, svg[data-zoom]'));
      for (var i = 0; i < nodes.length; i++) {
        if (overlay && overlay.contains(nodes[i])) continue;
        if (nodes[i] !== node && nodes[i].checkVisibility &&
            !nodes[i].checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        var it = itemFor(nodes[i]);
        if (!it) continue;
        if (nodes[i] === node) idx0 = items.length;
        items.push(it);
      }
    }
    if (!items.length) { var single = itemFor(node); if (single) items.push(single); }
    return { items: items, idx: idx0 };
  }

  // Walk up the composed path to find a zoomable element, but bail if a
  // <video> is in the path (its native controls/fullscreen own the click).
  function findTarget(e) {
    var path = (e.composedPath && e.composedPath()) || [];
    if (!path.length && e.target) path = [e.target];
    // The clicked node for an <image-slot> is the <img> inside its shadow DOM,
    // which appears in the composed path BEFORE the host. We must return the
    // host <image-slot> (it lives in light DOM, so .closest('[data-gallery]')
    // can reach the gallery container). Remember a bare <img> or inline <svg>
    // as fallbacks but prefer an <image-slot> host if one is in the path.
    var imgFallback = null, svgFallback = null;
    for (var i = 0; i < path.length; i++) {
      var n = path[i];
      if (!n || !n.tagName) continue;
      var tag = n.tagName.toLowerCase();
      if (tag === 'video') return null;          // never hijack video
      if (tag === 'image-slot') return n;        // host element wins
      if (tag === 'img') {
        if (overlay && overlay.contains(n)) return null;  // ignore overlay/ghost imgs
        if (!imgFallback) imgFallback = n;        // remember, keep looking for a host
      }
      if (tag === 'svg') {
        if (overlay && overlay.contains(n)) return null;
        // Only zoom SVGs explicitly opted in with data-zoom (the diagram
        // figures). This excludes deck-stage's own nav-arrow chevrons and any
        // image-slot placeholder SVGs, which must NOT open the lightbox.
        if (n.hasAttribute && n.hasAttribute('data-zoom') && !svgFallback) svgFallback = n;
      }
    }
    return imgFallback || svgFallback;
  }

  // Single delegated click listener (bubble phase): open the lightbox.
  document.addEventListener('click', function (e) {
    if (isOpen()) return;
    if (e.defaultPrevented) return;
    var node = findTarget(e);
    if (!node) return;
    e.preventDefault();
    e.stopPropagation();
    open(node);
  });

  // Capture-phase keydown while OPEN: Esc/Space always close; arrows step to
  // the next or previous picture on the slide, and close past the first or last. Either way deck-stage never
  // sees the key (stop + prevent), so the slide never navigates underneath.
  window.addEventListener('keydown', function (e) {
    if (!isOpen()) return;
    var k = e.key;
    if (k === 'Escape' || k === ' ' || k === 'Spacebar') {
      e.stopPropagation(); e.preventDefault(); close(); return;
    }
    if (k === 'ArrowRight' || k === 'ArrowDown') {
      e.stopPropagation(); e.preventDefault();
      if (idx < group.length - 1) show(idx + 1); else close();
      return;
    }
    if (k === 'ArrowLeft' || k === 'ArrowUp') {
      e.stopPropagation(); e.preventDefault();
      if (idx > 0) show(idx - 1); else close();
      return;
    }
  }, true);
})();


(function () {
  function numberFooters() {
    var pages = document.querySelectorAll('[data-slide-number]');
    var total = pages.length;
    for (var i = 0; i < total; i++) {
      pages[i].textContent = String(i + 2);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', numberFooters);
  } else {
    numberFooters();
  }
})();


(function () {
  var dot = null, on = false, x = -100, y = -100;
  function ensureDot() {
    if (dot) return dot;
    dot = document.createElement('div');
    dot.id = 'ph-laser';
    document.body.appendChild(dot);
    return dot;
  }
  function place() { if (dot) { dot.style.left = x + 'px'; dot.style.top = y + 'px'; } }
  document.addEventListener('mousemove', function (e) {
    x = e.clientX; y = e.clientY; if (on) place();
  }, true);
  function setOn(v) {
    on = v; ensureDot();
    if (on) { document.body.classList.add('ph-laser-on'); dot.style.display = 'block'; place(); }
    else { document.body.classList.remove('ph-laser-on'); dot.style.display = 'none'; }
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'l' || e.key === 'L') {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      e.stopImmediatePropagation(); e.preventDefault();
      setOn(!on);
      return;
    }
    if (on && e.key === 'Escape') {
      e.stopImmediatePropagation(); e.preventDefault();
      setOn(false);
    }
  }, true);
})();


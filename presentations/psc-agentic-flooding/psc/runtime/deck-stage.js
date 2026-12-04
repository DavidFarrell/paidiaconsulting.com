(() => {
  'use strict';

  const DEFAULT_WIDTH = 1920;
  const DEFAULT_HEIGHT = 1080;
  const RAIL_WIDTH = 216;
  const OWNED_ATTRIBUTES = new Set([
    'data-deck-active',
    'data-deck-last-printable',
    'data-screen-label',
  ]);
  const EDITABLE_SELECTOR = [
    'input',
    'textarea',
    'select',
    'button',
    'a[href]',
    '[contenteditable]:not([contenteditable="false"])',
    '[role="textbox"]',
  ].join(',');

  let instanceCount = 0;

  const pad2 = (value) => String(value).padStart(2, '0');

  const styles = `
    :host {
      position: fixed;
      inset: 0;
      display: block;
      overflow: hidden;
      background: #111;
      color: #f5f5f5;
      font-family: inherit;
      --deck-stage-rail-width: ${RAIL_WIDTH}px;
    }

    .stage {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }

    .canvas {
      position: relative;
      flex: 0 0 auto;
      overflow: hidden;
      background: #fff;
      transform-origin: center center;
      will-change: transform;
    }

    ::slotted(*) {
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      box-sizing: border-box !important;
      overflow: hidden;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    ::slotted([data-deck-active]) {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
    }

    .rail {
      position: fixed;
      inset: 0 auto 0 0;
      z-index: 20;
      display: none;
      width: var(--deck-stage-rail-width);
      box-sizing: border-box;
      overflow: auto;
      padding: 14px 12px 20px;
      border-right: 1px solid #343434;
      background: #1b1b1b;
      scrollbar-color: #555 transparent;
      scrollbar-width: thin;
    }

    :host([rail="authoring"]:not([noscale])) .rail {
      display: block;
    }

    .rail-heading {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin: 0 4px 12px;
    }

    .rail-title {
      color: #fff;
      font-size: 13px;
      font-weight: 650;
      letter-spacing: 0.01em;
    }

    .rail-note {
      color: #9a9a9a;
      font-size: 10px;
      white-space: nowrap;
    }

    .thumb-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .thumb {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr);
      align-items: start;
      gap: 8px;
      width: 100%;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      outline: none;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      appearance: none;
      -webkit-appearance: none;
    }

    .thumb-number {
      padding-top: 2px;
      color: #aaa;
      font-size: 11px;
      line-height: 1;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    .thumb-frame {
      position: relative;
      min-width: 0;
      overflow: hidden;
      aspect-ratio: var(--deck-stage-aspect);
      background: #fff;
      outline: 2px solid transparent;
      outline-offset: 0;
    }

    .thumb:hover .thumb-frame {
      outline-color: #707070;
    }

    .thumb:focus-visible .thumb-frame {
      outline-color: #c9c9c9;
    }

    .thumb[data-current] .thumb-number {
      color: #fff;
      font-weight: 700;
    }

    .thumb[data-current] .thumb-frame {
      outline-color: #fff;
    }

    .empty-rail {
      padding: 18px 4px;
      color: #aaa;
      font-size: 12px;
      line-height: 1.4;
    }

    .touch-zones {
      position: fixed;
      inset: 0;
      z-index: 10;
      display: none;
      grid-template-columns: 1fr 1fr 1fr;
      pointer-events: none;
    }

    .touch-zone {
      min-width: 0;
      border: 0;
      background: transparent;
      color: transparent;
      opacity: 0;
      pointer-events: auto;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }

    .touch-zone:first-child { grid-column: 1; }
    .touch-zone:last-child { grid-column: 3; }

    @media (hover: none), (pointer: coarse) {
      .touch-zones { display: grid; }
    }

    .status {
      position: fixed;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media print {
      :host {
        position: static;
        inset: auto;
        overflow: visible;
        background: transparent;
        color: inherit;
      }

      .stage {
        position: static;
        display: block;
        overflow: visible;
      }

      .canvas {
        width: auto !important;
        height: auto !important;
        overflow: visible;
        background: transparent;
        transform: none !important;
        will-change: auto;
      }

      ::slotted(style),
      ::slotted(script),
      ::slotted(template),
      ::slotted(:not([data-deck-slide])) {
        display: none !important;
      }

      ::slotted([data-deck-slide]) {
        position: relative !important;
        inset: auto !important;
        display: block !important;
        width: var(--deck-stage-design-width) !important;
        height: var(--deck-stage-design-height) !important;
        box-sizing: border-box !important;
        overflow: hidden;
        opacity: 1 !important;
        visibility: visible !important;
        pointer-events: none;
        break-after: page;
        page-break-after: always;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      ::slotted([data-deck-slide][data-deck-skip]) {
        display: none !important;
      }

      ::slotted([data-deck-last-printable]) {
        break-after: auto;
        page-break-after: auto;
      }

      .rail,
      .touch-zones,
      .status {
        display: none !important;
      }
    }
  `;

  class DeckStage extends HTMLElement {
    static get observedAttributes() {
      return ['width', 'height', 'noscale', 'rail', 'hash'];
    }

    constructor() {
      super();

      this._root = this.attachShadow({ mode: 'open' });
      this._slides = [];
      this._navigable = [];
      this._index = -1;
      this._activeSlide = null;
      this._connected = false;
      this._initialised = false;
      this._refreshTimer = null;
      this._scaleFrame = null;
      this._dirtySlides = new Set();
      this._structureDirty = true;
      this._thumbEntries = new Map();
      this._thumbObserver = null;
      this._authorSheet = null;
      this._authorCss = '';
      this._printStyle = null;
      this._instanceId = ++instanceCount;

      this._onKeyDown = this._onKeyDown.bind(this);
      this._onResize = this._onResize.bind(this);
      this._onHashChange = this._onHashChange.bind(this);
      this._onSlotChange = this._onSlotChange.bind(this);
      this._onMutations = this._onMutations.bind(this);

      this._render();
    }

    get designWidth() {
      return this._dimension('width', DEFAULT_WIDTH);
    }

    get designHeight() {
      return this._dimension('height', DEFAULT_HEIGHT);
    }

    // Public coordinates are logical: skipped slides do not consume an index.
    // Physical coordinates describe direct slide-child positions in the DOM.
    get index() {
      return this._logicalIndex(this._index);
    }

    get length() {
      return this._navigable.length;
    }

    get total() {
      return this._navigable.length;
    }

    get physicalIndex() {
      return this._index;
    }

    get physicalTotal() {
      return this._slides.length;
    }

    connectedCallback() {
      if (this._connected) return;
      this._connected = true;

      if (!this.hasAttribute('role')) this.setAttribute('role', 'region');
      if (!this.hasAttribute('aria-roledescription')) {
        this.setAttribute('aria-roledescription', 'slideshow');
      }

      this._slot.addEventListener('slotchange', this._onSlotChange);
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('resize', this._onResize, { passive: true });
      window.addEventListener('hashchange', this._onHashChange);

      this._mutationObserver = new MutationObserver(this._onMutations);
      this._mutationObserver.observe(this, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });

      this._createThumbObserver();
      this._resumeThumbs();

      this._syncDimensions();
      this._syncPrintStyle();
      this._structureDirty = true;
      this._queueRefresh(this._initialised ? 'mutation' : 'init', true);
    }

    disconnectedCallback() {
      if (!this._connected) return;
      this._connected = false;

      this._slot.removeEventListener('slotchange', this._onSlotChange);
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('hashchange', this._onHashChange);

      if (this._mutationObserver) {
        this._mutationObserver.disconnect();
        this._mutationObserver = null;
      }
      if (this._thumbObserver) {
        this._thumbObserver.disconnect();
        this._thumbObserver = null;
      }
      if (this._refreshTimer) {
        clearTimeout(this._refreshTimer);
        this._refreshTimer = null;
      }
      if (this._scaleFrame) {
        cancelAnimationFrame(this._scaleFrame);
        this._scaleFrame = null;
      }
      if (this._printStyle) {
        this._printStyle.remove();
        this._printStyle = null;
      }
    }

    attributeChangedCallback(name, oldValue, newValue) {
      if (oldValue === newValue) return;

      if (name === 'width' || name === 'height' || name === 'noscale' || name === 'rail') {
        this._syncDimensions();
        this._syncPrintStyle();
        this._fit();
        this._queueScale();
      }

      if (!this._connected) return;

      if (name === 'width' || name === 'height') {
        this._structureDirty = true;
        this._queueRefresh('attribute');
      } else if (name === 'rail') {
        this._structureDirty = true;
        this._queueRefresh('attribute');
      } else if (name === 'hash' && this.hashMode === 'number') {
        const hashIndex = this._indexFromHash();
        if (hashIndex >= 0) this._activate(hashIndex, 'hash');
        else this._syncHash();
      }
    }

    get hashMode() {
      return this.getAttribute('hash') === 'none' ? 'none' : 'number';
    }

    goTo(index) {
      const target = Number(index);
      if (!Number.isFinite(target)) return;
      this._goToLogical(Math.trunc(target), 'api');
    }

    next() {
      this._step(1, 'api');
    }

    prev() {
      this._step(-1, 'api');
    }

    reset() {
      if (this._navigable.length) this._activate(this._navigable[0], 'api');
    }

    _dimension(name, fallback) {
      const value = Number.parseInt(this.getAttribute(name) || '', 10);
      return Number.isFinite(value) && value > 0 ? value : fallback;
    }

    _render() {
      const style = document.createElement('style');
      style.textContent = styles;

      const rail = document.createElement('aside');
      rail.className = 'rail';
      rail.setAttribute('aria-label', 'Slide thumbnails');
      rail.innerHTML = `
        <div class="rail-heading">
          <span class="rail-title">Slides</span>
          <span class="rail-note">Navigation only</span>
        </div>
        <div class="thumb-list"></div>
      `;

      const stage = document.createElement('div');
      stage.className = 'stage';

      const canvas = document.createElement('div');
      canvas.className = 'canvas';
      const slot = document.createElement('slot');
      canvas.appendChild(slot);
      stage.appendChild(canvas);

      const touchZones = document.createElement('div');
      touchZones.className = 'touch-zones';
      const back = document.createElement('button');
      back.className = 'touch-zone';
      back.type = 'button';
      back.setAttribute('aria-label', 'Previous slide');
      back.title = 'Previous slide';
      back.addEventListener('click', () => this._step(-1, 'tap'));
      const forward = document.createElement('button');
      forward.className = 'touch-zone';
      forward.type = 'button';
      forward.setAttribute('aria-label', 'Next slide');
      forward.title = 'Next slide';
      forward.addEventListener('click', () => this._step(1, 'tap'));
      touchZones.append(back, forward);

      const status = document.createElement('div');
      status.className = 'status';
      status.setAttribute('aria-live', 'polite');
      status.setAttribute('aria-atomic', 'true');

      this._root.append(style, rail, stage, touchZones, status);
      this._rail = rail;
      this._thumbList = rail.querySelector('.thumb-list');
      this._stage = stage;
      this._canvas = canvas;
      this._slot = slot;
      this._touchZones = touchZones;
      this._status = status;
    }

    _onSlotChange() {
      this._structureDirty = true;
      this._queueRefresh(this._initialised ? 'mutation' : 'init', !this._initialised);
    }

    _onMutations(records) {
      let relevant = false;

      for (const record of records) {
        if (record.type === 'attributes' && OWNED_ATTRIBUTES.has(record.attributeName)) {
          continue;
        }

        if (this._isOwnedPageNumberMutation(record)) continue;

        relevant = true;
        const slide = this._slideForNode(record.target);
        if (slide) this._dirtySlides.add(slide);

        if (
          (record.type === 'childList' && record.target === this) ||
          (record.type === 'attributes' && record.attributeName === 'data-deck-skip')
        ) {
          this._structureDirty = true;
        }
      }

      if (relevant) this._queueRefresh('mutation');
    }

    _isOwnedPageNumberMutation(record) {
      let target = record.target;
      if (target && target.nodeType === Node.TEXT_NODE) target = target.parentElement;
      if (!(target instanceof Element)) return false;
      const marker = target.closest('[data-deck-page-number]');
      return Boolean(marker && marker.dataset.deckStageNumber === marker.textContent);
    }

    _queueRefresh(reason, forceEvent = false) {
      this._pendingReason = this._pendingReason === 'init' ? 'init' : reason;
      this._forceEvent = this._forceEvent || forceEvent;
      if (this._refreshTimer) return;

      this._refreshTimer = setTimeout(() => {
        this._refreshTimer = null;
        const nextReason = this._pendingReason || 'mutation';
        const shouldForce = this._forceEvent;
        this._pendingReason = null;
        this._forceEvent = false;
        this._refresh(nextReason, shouldForce);
      }, 40);
    }

    _refresh(reason, forceEvent = false) {
      if (!this._connected) return;

      const oldSlides = this._slides;
      const oldIndex = this._index;
      const oldLogicalIndex = this._logicalIndex(oldIndex);
      const oldActive = this._activeSlide;
      const assigned = this._slot.assignedElements({ flatten: true });
      const slides = assigned.filter((element) => element.matches('[data-deck-slide]'));

      const structureChanged =
        this._structureDirty ||
        slides.length !== oldSlides.length ||
        slides.some((slide, index) => slide !== oldSlides[index]);

      this._slides = slides;
      this._navigable = slides
        .map((slide, index) => (slide.hasAttribute('data-deck-skip') ? -1 : index))
        .filter((index) => index >= 0);

      this._updateMetadata();

      let nextIndex = -1;
      if (oldActive && slides.includes(oldActive) && !oldActive.hasAttribute('data-deck-skip')) {
        nextIndex = slides.indexOf(oldActive);
      } else if (!this._initialised && this.hashMode === 'number') {
        nextIndex = this._indexFromHash();
      }

      if (nextIndex < 0 && this._navigable.length) {
        const anchor = oldIndex < 0 ? 0 : Math.min(oldIndex, slides.length - 1);
        nextIndex = this._nearestNavigable(anchor);
      }

      this._setActiveAttributes(nextIndex);
      this._index = nextIndex;
      this._activeSlide = nextIndex >= 0 ? slides[nextIndex] : null;

      if (structureChanged) {
        this._snapshotAuthorCss();
        this._reconcileRail();
      } else {
        for (const slide of this._dirtySlides) this._refreshThumb(slide);
        this._syncRailSelection();
      }

      this._dirtySlides.clear();
      this._structureDirty = false;
      this._initialised = true;
      this._queueScale();
      this._syncHash();
      this._updateStatus();

      if (
        forceEvent ||
        oldActive !== this._activeSlide ||
        oldIndex !== this._index
      ) {
        this._emitSlideChange(oldIndex, oldLogicalIndex, oldActive, reason);
      }
    }

    _updateMetadata() {
      this._slides.forEach((slide, index) => {
        slide.setAttribute('data-screen-label', `${pad2(index + 1)} ${this._labelFor(slide)}`);
        slide.removeAttribute('data-deck-last-printable');
      });

      const printable = this._slides.filter((slide) => !slide.hasAttribute('data-deck-skip'));
      const lastPrintable = printable[printable.length - 1];
      if (lastPrintable) lastPrintable.setAttribute('data-deck-last-printable', '');

      const numbered = [];
      for (const slide of printable) {
        const markers = Array.from(slide.querySelectorAll('[data-deck-page-number]'));
        if (markers.length) numbered.push({ slide, markers });
      }

      const total = numbered.length;
      numbered.forEach(({ markers }, index) => {
        const value = `${index + 1} / ${total}`;
        for (const marker of markers) {
          marker.dataset.deckStageNumber = value;
          if (marker.textContent !== value) marker.textContent = value;
        }
      });

      for (const slide of this._slides) {
        if (!slide.hasAttribute('data-deck-skip')) continue;
        for (const marker of slide.querySelectorAll('[data-deck-page-number]')) {
          marker.dataset.deckStageNumber = '';
          if (marker.textContent) marker.textContent = '';
        }
      }
    }

    _labelFor(slide) {
      const explicit = (slide.getAttribute('data-label') || '').trim();
      if (explicit) return explicit;

      const current = (slide.getAttribute('data-screen-label') || '')
        .replace(/^\s*\d+\s+/, '')
        .trim();
      if (current) return current;

      const heading = slide.querySelector('h1, h2, h3, [data-title]');
      const text = heading ? (heading.textContent || '').replace(/\s+/g, ' ').trim() : '';
      return text ? text.slice(0, 80) : 'Slide';
    }

    _setActiveAttributes(index) {
      this._slides.forEach((slide, slideIndex) => {
        if (slideIndex === index) slide.setAttribute('data-deck-active', '');
        else slide.removeAttribute('data-deck-active');
      });
    }

    _nearestNavigable(anchor) {
      if (!this._navigable.length) return -1;
      if (this._navigable.includes(anchor)) return anchor;

      for (let offset = 1; offset < this._slides.length; offset += 1) {
        const after = anchor + offset;
        if (this._navigable.includes(after)) return after;
        const before = anchor - offset;
        if (this._navigable.includes(before)) return before;
      }

      return this._navigable[0];
    }

    _logicalIndex(physicalIndex = this._index) {
      return this._navigable.indexOf(physicalIndex);
    }

    _goToLogical(index, reason) {
      if (!this._navigable.length) return;
      const clamped = Math.max(0, Math.min(this._navigable.length - 1, index));
      this._activate(this._navigable[clamped], reason);
    }

    _step(direction, reason) {
      if (!this._navigable.length) return;
      const position = this._navigable.indexOf(this._index);
      const current = position < 0 ? 0 : position;
      const target = current + direction;
      if (target < 0 || target >= this._navigable.length) return;
      this._activate(this._navigable[target], reason);
    }

    _activate(index, reason) {
      if (!this._navigable.includes(index) || index === this._index) return;

      const previousIndex = this._index;
      const previousLogicalIndex = this._logicalIndex(previousIndex);
      const previousSlide = this._activeSlide;
      this._index = index;
      this._activeSlide = this._slides[index] || null;
      this._setActiveAttributes(index);
      this._syncRailSelection(true);
      this._syncHash();
      this._updateStatus();
      this._emitSlideChange(previousIndex, previousLogicalIndex, previousSlide, reason);
    }

    _emitSlideChange(previousPhysicalIndex, previousLogicalIndex, previousSlide, reason) {
      this.dispatchEvent(new CustomEvent('slidechange', {
        detail: {
          index: this.index,
          previousIndex: previousLogicalIndex,
          total: this.total,
          physicalIndex: this.physicalIndex,
          previousPhysicalIndex,
          physicalTotal: this.physicalTotal,
          slide: this._activeSlide,
          previousSlide: previousSlide || null,
          reason,
        },
        bubbles: true,
        composed: true,
      }));
    }

    _updateStatus() {
      const position = this.index;
      this._status.textContent = position >= 0
        ? `Slide ${position + 1} of ${this.total}`
        : 'No available slides';
    }

    _onKeyDown(event) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (this._isEditableEvent(event)) return;

      const key = event.key;
      let handled = true;

      if (
        key === 'ArrowRight' ||
        key === 'ArrowDown' ||
        key === 'PageDown' ||
        key === ' ' ||
        key === 'Spacebar'
      ) {
        this._step(1, 'keyboard');
      } else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') {
        this._step(-1, 'keyboard');
      } else if (key === 'Home') {
        this._goToLogical(0, 'keyboard');
      } else if (key === 'End') {
        this._goToLogical(this._navigable.length - 1, 'keyboard');
      } else if (/^[0-9]$/.test(key)) {
        const position = key === '0' ? 9 : Number.parseInt(key, 10) - 1;
        if (position < this._navigable.length) this._goToLogical(position, 'keyboard');
      } else {
        handled = false;
      }

      if (handled) event.preventDefault();
    }

    _isEditableEvent(event) {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      return path.some((node) => node instanceof Element && node.matches(EDITABLE_SELECTOR));
    }

    _onResize() {
      this._queueScale();
    }

    _queueScale() {
      if (!this._canvas || this._scaleFrame) return;
      this._scaleFrame = requestAnimationFrame(() => {
        this._scaleFrame = null;
        this._fit();
        this._scaleThumbs();
      });
    }

    _fit() {
      if (!this._canvas) return;

      const railVisible = this.getAttribute('rail') === 'authoring' && !this.hasAttribute('noscale');
      const railWidth = railVisible ? RAIL_WIDTH : 0;
      this._stage.style.left = `${railWidth}px`;
      this._touchZones.style.left = `${railWidth}px`;

      if (this.hasAttribute('noscale')) {
        this._canvas.style.transform = 'none';
        return;
      }

      const availableWidth = Math.max(0, window.innerWidth - railWidth);
      const scale = Math.min(
        availableWidth / this.designWidth,
        window.innerHeight / this.designHeight,
      );
      this._canvas.style.transform = `scale(${Math.max(0, scale)})`;
    }

    _syncDimensions() {
      if (!this._canvas) return;
      const width = this.designWidth;
      const height = this.designHeight;
      this._canvas.style.width = `${width}px`;
      this._canvas.style.height = `${height}px`;
      this._canvas.style.setProperty('--deck-stage-design-width', `${width}px`);
      this._canvas.style.setProperty('--deck-stage-design-height', `${height}px`);
      this._rail.style.setProperty('--deck-stage-aspect', `${width} / ${height}`);
    }

    _indexFromHash() {
      const match = (window.location.hash || '').match(/^#(\d+)$/);
      if (!match || !this._navigable.length) return -1;
      const position = Number.parseInt(match[1], 10) - 1;
      if (position < 0) return -1;
      return this._navigable[Math.min(position, this._navigable.length - 1)];
    }

    _navigateFromHash(reason) {
      const index = this._indexFromHash();
      if (index >= 0) this._activate(index, reason);
    }

    _onHashChange() {
      if (this.hashMode === 'number') this._navigateFromHash('hash');
    }

    _syncHash() {
      if (this.hashMode !== 'number' || this._index < 0) return;
      const position = this.index;
      if (position < 0) return;
      const nextHash = `#${position + 1}`;
      if (window.location.hash === nextHash) return;
      try {
        window.history.replaceState(null, '', nextHash);
      } catch (_error) {
        // Some embedded or local contexts do not permit history replacement.
      }
    }

    _snapshotAuthorCss() {
      const css = [];
      // Stylesheets whose rules cannot be read. Opening a deck from disk
      // (file://, e.g. \\Mac\Home in a VM) makes every <link>ed sheet
      // "cross-origin", so the thumbnails used to render unstyled. Those
      // sheets are re-linked inside each thumbnail instead (see
      // _materialiseThumb), which the browser allows even on file://.
      this._unreadableSheetHrefs = [];

      for (const sheet of Array.from(document.styleSheets)) {
        const owner = sheet.ownerNode;
        if (owner instanceof HTMLElement && owner.dataset.deckStagePrint) continue;
        try {
          css.push(Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n'));
        } catch (_error) {
          // Cross-origin stylesheets cannot be inspected. The live slide remains unaffected.
          if (sheet.href) this._unreadableSheetHrefs.push(sheet.href);
        }
      }

      this._authorCss = css.join('\n')
        .replace(/:root((?:\[[^\]]*\]|[.#][-\w]+|:[-\w]+(?:\([^)]*\))?)+)/g, ':host($1)')
        .replace(/:root\b/g, ':host')
        .replace(/(^|[\s,>~+(}])(html|body)((?:\[[^\]]*\]|[.#][-\w]+|:[-\w]+(?:\([^)]*\))?)+)(?![-\w])/g, '$1:host($3)')
        .replace(/(^|[\s,>~+(}])(html|body)(?![-\w])/g, '$1:host');

      this._authorSheet = null;
      if ('CSSStyleSheet' in window && 'replaceSync' in CSSStyleSheet.prototype) {
        try {
          this._authorSheet = new CSSStyleSheet();
          this._authorSheet.replaceSync(this._authorCss);
        } catch (_error) {
          this._authorSheet = null;
        }
      }
    }

    _createThumbObserver() {
      if (!('IntersectionObserver' in window) || this._thumbObserver) return;
      this._thumbObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const thumbEntry = entry.target.__deckStageThumbEntry;
            if (thumbEntry) this._materialiseThumb(thumbEntry);
          }
        },
        { root: this._rail, rootMargin: '400px 0px' },
      );
    }

    _resumeThumbs() {
      for (const entry of this._thumbEntries.values()) {
        if (entry.host) this._scaleThumb(entry);
        else if (this._thumbObserver) this._thumbObserver.observe(entry.frame);
        else this._materialiseThumb(entry);
      }
    }

    _reconcileRail() {
      const activeSlides = new Set(this._navigable.map((index) => this._slides[index]));

      for (const [slide, entry] of this._thumbEntries) {
        if (activeSlides.has(slide)) continue;
        if (this._thumbObserver) this._thumbObserver.unobserve(entry.frame);
        entry.button.remove();
        this._thumbEntries.delete(slide);
      }

      this._thumbList.replaceChildren();

      if (!this._navigable.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-rail';
        empty.textContent = 'No available slides.';
        this._thumbList.appendChild(empty);
        return;
      }

      this._navigable.forEach((slideIndex, position) => {
        const slide = this._slides[slideIndex];
        let entry = this._thumbEntries.get(slide);
        if (!entry) {
          entry = this._createThumb(slide);
          this._thumbEntries.set(slide, entry);
        }

        entry.index = slideIndex;
        entry.position = position;
        entry.number.textContent = String(position + 1);
        entry.button.setAttribute('aria-label', `Go to slide ${position + 1}: ${this._labelFor(slide)}`);
        this._thumbList.appendChild(entry.button);
        this._refreshThumb(slide);
      });

      this._syncRailSelection();
      this._queueScale();
    }

    _createThumb(slide) {
      const button = document.createElement('button');
      button.className = 'thumb';
      button.type = 'button';

      const number = document.createElement('span');
      number.className = 'thumb-number';
      const frame = document.createElement('span');
      frame.className = 'thumb-frame';
      frame.setAttribute('aria-hidden', 'true');
      button.append(number, frame);

      const entry = {
        slide,
        button,
        number,
        frame,
        host: null,
        clone: null,
        index: -1,
        position: -1,
      };

      button.addEventListener('click', () => this._activate(entry.index, 'click'));
      frame.__deckStageThumbEntry = entry;

      if (this._thumbObserver) this._thumbObserver.observe(frame);
      else this._materialiseThumb(entry);

      return entry;
    }

    _refreshThumb(slide) {
      const entry = this._thumbEntries.get(slide);
      if (!entry) return;
      if (!entry.host) return;
      entry.host.remove();
      entry.host = null;
      entry.clone = null;
      this._materialiseThumb(entry);
    }

    _materialiseThumb(entry) {
      if (entry.host || !entry.slide.isConnected) return;

      let clone = entry.slide.cloneNode(true);
      clone = this._neutraliseClone(clone);
      clone.removeAttribute('id');
      clone.removeAttribute('data-deck-active');
      clone.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
      clone.querySelectorAll('input, textarea, select, button').forEach((element) => {
        element.disabled = true;
        element.tabIndex = -1;
      });
      clone.querySelectorAll('a, [tabindex]').forEach((element) => {
        element.removeAttribute('href');
        element.tabIndex = -1;
      });
      clone.querySelectorAll('iframe, audio, object, embed').forEach((element) => {
        element.removeAttribute('src');
        element.removeAttribute('srcdoc');
        element.removeAttribute('data');
      });
      clone.querySelectorAll('video').forEach((video) => {
        video.pause?.();
        video.removeAttribute('autoplay');
        video.removeAttribute('src');
        video.querySelectorAll('source').forEach((source) => source.removeAttribute('src'));
      });
      clone.querySelectorAll('img').forEach((image) => {
        image.loading = 'lazy';
        image.decoding = 'async';
        if (image.srcset) image.sizes = `${RAIL_WIDTH}px`;
      });

      Object.assign(clone.style, {
        position: 'absolute',
        inset: '0 auto auto 0',
        width: `${this.designWidth}px`,
        height: `${this.designHeight}px`,
        boxSizing: 'border-box',
        overflow: 'hidden',
        opacity: '1',
        visibility: 'visible',
        pointerEvents: 'none',
        transformOrigin: '0 0',
      });

      const host = document.createElement('span');
      host.style.cssText = 'position:absolute;inset:0;display:block;pointer-events:none;';
      this._mirrorDocumentState(host);
      const shadow = host.attachShadow({ mode: 'open' });

      // Unreadable (file://) sheets: link them into the thumbnail directly.
      // They come first so the readable/inline CSS still wins, as it does in
      // the document. Their :root/html/body selectors cannot be rewritten to
      // :host, so the clone sits in a wrapper that carries <html>/<body>'s
      // classes and data-* attributes (e.g. .psc-deck[data-expression]).
      const relinked = this._unreadableSheetHrefs || [];
      for (const href of relinked) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        shadow.appendChild(link);
      }

      if (this._authorSheet) {
        shadow.adoptedStyleSheets = [this._authorSheet];
      } else {
        const style = document.createElement('style');
        style.textContent = this._authorCss;
        shadow.appendChild(style);
      }

      if (relinked.length) {
        const wrapper = document.createElement('div');
        for (const root of [document.documentElement, document.body].filter(Boolean)) {
          root.classList.forEach((name) => wrapper.classList.add(name));
          for (const attribute of root.attributes) {
            if (attribute.name.startsWith('data-')) wrapper.setAttribute(attribute.name, attribute.value);
          }
        }
        wrapper.setAttribute('data-deck-thumb-wrapper', '');
        wrapper.style.cssText =
          'position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;padding:0;' +
          'overflow:hidden;background:transparent;transform:none;';
        wrapper.appendChild(clone);
        shadow.appendChild(wrapper);
      } else {
        shadow.appendChild(clone);
      }
      entry.frame.replaceChildren(host);
      entry.host = host;
      entry.clone = clone;

      if (this._thumbObserver) this._thumbObserver.unobserve(entry.frame);
      this._scaleThumb(entry);
    }

    _neutraliseClone(root) {
      const replaceCustomElement = (element) => {
        const replacement = document.createElement('div');
        for (const attribute of element.attributes) {
          if (
            attribute.name === 'class' ||
            attribute.name === 'style' ||
            attribute.name === 'role' ||
            attribute.name === 'lang' ||
            attribute.name === 'dir' ||
            attribute.name.startsWith('data-') ||
            attribute.name.startsWith('aria-')
          ) {
            replacement.setAttribute(attribute.name, attribute.value);
          }
        }
        while (element.firstChild) replacement.appendChild(element.firstChild);
        return replacement;
      };

      if (root.tagName.includes('-')) root = replaceCustomElement(root);
      root.querySelectorAll('*').forEach((element) => {
        if (element.tagName.includes('-')) element.replaceWith(replaceCustomElement(element));
      });
      return root;
    }

    _mirrorDocumentState(host) {
      const roots = [document.documentElement, document.body].filter(Boolean);
      const classes = new Set();

      for (const root of roots) {
        root.classList.forEach((name) => classes.add(name));
        for (const attribute of root.attributes) {
          if (attribute.name.startsWith('data-') || attribute.name === 'lang' || attribute.name === 'dir') {
            host.setAttribute(attribute.name, attribute.value);
          }
        }
      }

      if (classes.size) host.className = Array.from(classes).join(' ');

      const computed = getComputedStyle(this);
      for (let index = 0; index < computed.length; index += 1) {
        const property = computed[index];
        if (!property.startsWith('--')) continue;
        const value = computed.getPropertyValue(property);
        if (value) host.style.setProperty(property, value.trim());
      }
    }

    _scaleThumbs() {
      for (const entry of this._thumbEntries.values()) this._scaleThumb(entry);
    }

    _scaleThumb(entry) {
      if (!entry.clone) return;
      const width = entry.frame.clientWidth;
      if (!width) return;
      entry.clone.style.transform = `scale(${width / this.designWidth})`;
    }

    _syncRailSelection(follow = false) {
      for (const entry of this._thumbEntries.values()) {
        if (entry.index === this._index) {
          entry.button.setAttribute('data-current', '');
          entry.button.setAttribute('aria-current', 'page');
          if (follow) entry.button.scrollIntoView({ block: 'nearest' });
        } else {
          entry.button.removeAttribute('data-current');
          entry.button.removeAttribute('aria-current');
        }
      }
    }

    _slideForNode(node) {
      let current = node instanceof Element ? node : node.parentElement;
      while (current && current.parentElement !== this) current = current.parentElement;
      return current && current.parentElement === this ? current : null;
    }

    _syncPrintStyle() {
      if (!this._connected) return;
      if (!this._printStyle) {
        this._printStyle = document.createElement('style');
        this._printStyle.dataset.deckStagePrint = String(this._instanceId);
        document.head.appendChild(this._printStyle);
      }

      this._printStyle.textContent = `
        @page { size: ${this.designWidth}px ${this.designHeight}px; margin: 0; }
        @media print {
          html:has(> body.psc-deck),
          body.psc-deck {
            width: auto !important;
            height: auto !important;
            overflow: visible !important;
          }

          deck-stage {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `;
    }
  }

  if (!customElements.get('deck-stage')) {
    customElements.define('deck-stage', DeckStage);
  }
})();

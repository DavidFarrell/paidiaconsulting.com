/* Swiss cheese: an Anonymous mask on the left fires a laser at five slices of cheese. Cheese stops it, holes let it
   through, and only rarely do the holes line up and a shot get all the way. The beam is drawn on its own layer with the
   cheese cut out of it, so it only shows in the air between slices and inside the holes. Plain JS, no network.
   Mount with SwissCheese.mount(element, options). Scene coordinates are the picture's own pixels (1536 x 1024);
   the view is a 3:2 window onto it, letterboxed into whatever box it is given.
   Occlusion data: holes.js (baked by make-scene.py, because a file:// page cannot read pixels back). */
(function (global) {
  'use strict';

  // ---------- tunables ----------
  const DEFAULTS = {
    base: 'scene.webp',  // the deck's picture with the woman, the line and the note painted out (make-scene.py)
    rate: 3.5,           // shots per second
    spread: 0.05,        // random aim either side of level, radians
    clear: 0.4,          // chance a shot whose line really crosses a hole clears it (else it clips the rim and stops)
    margin: 4,           // px of hole needed all round the beam's line for it to count as crossing the hole
    beamLife: 0.32,      // seconds a stopped shot stays on screen
    throughLife: 1.1,    // seconds a shot that got through stays on screen
    maxScorch: 140,      // scorch marks kept before the oldest fade
    autostart: true,
  };

  // ---------- palette (Paidia Highlands tokens + the picture's own inks) ----------
  const C = {
    bg: '#fef3ee',       // the picture's background, so the letterbox and the painted-out areas never show
    navy: '#101638', fox: '#dd6327', ivory: '#fdf5f0', white: '#ffffff', lilac: '#e6d6f5',
    error: '#b42335', laser: '#ec2a3f', laserCore: '#fff1f2',
  };

  // ---------- scene geometry (picture pixels) ----------
  const VIEW = { x: -54, y: 140, w: 1284, h: 856 };   // 3:2; the mask sits in the margin left of the picture
  const MASK = { x: 14, r: 54, icon: 84, minY: 425, maxY: 665, vmax: 300 };   // vmax: px/s (round 4d, about twice the old sweep's peak) // centre x, disc radius, icon size, centre y range
  const IDLE = { mid: 545, amp: 120, speed: 0.5 };                 // round 4: the mask sweeps the whole range on its own (centre y)
  const MOUTH = { dx: 0, dy: (16.4 - 12) * (84 / 24) };          // the laser leaves from the mask's mouth
  const BEAM_END = 1150;                                          // a shot that gets through runs on to here
  const FONT = 'Manrope, Arial, sans-serif';
  // Labels, as on the deck's slide (build.py CHEESE): number, slice centre, above or below, lines.
  const LABELS = [
    [1, 258, 'up', ['Untrusted content', 'kept apart']],
    [2, 455, 'down', ['Spot injections', 'on the way in']],
    [3, 650, 'up', ['The model', 'resists']],
    [4, 835, 'down', ['Spot bad actions', 'on the way out']],
    [5, 1012, 'up', ['Limit the', 'damage']],
  ];
  const LABEL = { size: 37, lead: 43, upY: 244, downY: 812, badgeR: 29, gap: 16 };
  // Anonymous / Guy Fawkes mask, the deck's own line icon (build.py MASK): 24 x 24, stroke 2, round caps.
  // [kind, path]: 'line' at the icon weight, 'fine' thinner, 'fill' solid navy, 'cheek' rosy fill (rehearsal 2 redraw)
  const MASK_PATHS = [
    ['line', 'M4.3 4.3C4.3 3 5.2 2.3 6.4 2.3h11.2c1.2 0 2.1.7 2.1 2V10c0 6.4-4.4 11.8-7.7 12.3-3.3-.5-7.7-5.9-7.7-12.3z'],
    ['cheek', 'M8.5 11.4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M18.5 11.4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'],
    ['fine', 'M6.1 7.3C7.1 5 9.6 4.7 10.9 6.6M17.9 7.3C16.9 5 14.4 4.7 13.1 6.6'],
    ['fine', 'M7.3 9C8.2 9.8 9.4 9.8 10.3 9M13.7 9c.9.8 2.1.8 3 0'],
    ['fill', 'M12 12.7c-1.3-.8-3.2-.7-4.3.5-.5.5-1.2.4-1.4-.4-.2 1.2.4 2.3 1.7 2.4 1.4.1 2.8-.7 4-.6 1.2-.1 2.6.7 4 .6 1.3-.1 1.9-1.2 1.7-2.4-.2.8-.9.9-1.4.4-1.1-1.2-3-1.3-4.3-.5z'],
    ['fine', 'M8.7 15.7c1.9 1.9 4.7 1.9 6.6 0'],
    ['fill', 'M11.2 17.6h1.6L12 21.7z'],
  ];

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const ease = t => t * t * (3 - 2 * t);

  // ---------- the slices, from holes.js ----------
  function loadSlices() {
    const raw = global.SWISS_CHEESE_HOLES || [];
    return raw.map((d, i) => {
      let x0 = Infinity, x1 = -Infinity;
      for (const r of d.rows) if (r.length) { x0 = Math.min(x0, r[0]); x1 = Math.max(x1, r[1]); }
      const cx = LABELS[i] ? LABELS[i][1] : (x0 + x1) / 2;
      let top = d.y0, bottom = d.y0 + d.rows.length - 1;
      for (let k = 0; k < d.rows.length; k++) { const r = d.rows[k]; if (r.length && r[0] <= cx && cx <= r[1]) { top = d.y0 + k; break; } }
      for (let k = d.rows.length - 1; k >= 0; k--) { const r = d.rows[k]; if (r.length && r[0] <= cx && cx <= r[1]) { bottom = d.y0 + k; break; } }
      return { y0: d.y0, rows: d.rows, solid: d.solid || [], x0, x1, cx, top, bottom };
    });
  }
  const inRuns = (runs, x) => { if (runs) for (let j = 0; j < runs.length; j += 2) if (x >= runs[j] && x <= runs[j + 1]) return true; return false; };
  const holeRuns = r => r && r.length > 2 ? r.slice(2) : null;
  function isHole(s, x, y) { return inRuns(holeRuns(s.rows[y - s.y0]), x); }
  function isSolid(s, x, y) { return inRuns(s.solid[y - s.y0], x); }

  function mount(host, options) {
    const O = Object.assign({}, DEFAULTS, options || {});
    const qs = new URLSearchParams(location.search);
    for (const k of ['rate', 'spread', 'clear', 'margin']) if (qs.has(k)) O[k] = parseFloat(qs.get(k));

    const slices = loadSlices();
    const canvas = document.createElement('canvas');
    canvas.className = 'swiss-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'An Anonymous mask fires a laser at five numbered slices of cheese: 1 untrusted content kept apart, 2 spot injections on the way in, 3 the model resists, 4 spot bad actions on the way out, 5 limit the damage. Most shots hit cheese and stop; only rarely do the holes line up and one gets through');
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const maskPaths = MASK_PATHS.map(([kind, d]) => [kind, new Path2D(d)]);
    // the beam layer, and the cheese (solid slice, outline included, holes left open) to cut out of it
    const layer = document.createElement('canvas');
    const lctx = layer.getContext('2d');
    const cheese = document.createElement('canvas');
    cheese.width = 1536; cheese.height = 1024;
    {
      const cx = cheese.getContext('2d'), img = cx.createImageData(cheese.width, cheese.height), px = img.data;
      for (const sl of slices) sl.solid.forEach((runs, k) => {
        const y = sl.y0 + k; if (y < 0 || y >= cheese.height) return;
        for (let j = 0; j < runs.length; j += 2) for (let x = runs[j]; x <= runs[j + 1]; x++) px[(y * cheese.width + x) * 4 + 3] = 255;
      });
      cx.putImageData(img, 0, 0);
    }

    const art = new Image();
    let artReady = false;
    art.onload = () => { artReady = true; if (!running) draw(); };
    art.src = O.base;

    // ---------- state ----------
    let shots, sparks, scorches, flashes;
    let t = 0, fireClock = 0, maskY = 560, pointerIn = false, pointer = { x: 0, y: 0 }, idlePhase = 0;
    let maskGoal = 560, maskVel = 0, maskHold = 0, maskLastDir = 1;
    let running = false, paused = false, rafId = 0, last = 0;
    let view = { s: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
    let throughPop = 0;
    const stats = { frames: 0, fps: 0, worst: 0, fired: 0, through: 0, stopped: [0, 0, 0, 0, 0] };

    function reset() {
      shots = []; sparks = []; scorches = []; flashes = [];
      t = 0; fireClock = -0.25; throughPop = 0;
      stats.fired = stats.through = 0; stats.stopped = slices.map(() => 0);
    }

    // ---------- a shot ----------
    // For each slice in turn: the shot can only clear it if its line really crosses one of the slice's holes, with
    // O.margin px of hole all round (geometry). Even then it clears with chance O.clear, else it clips the rim. A shot
    // that is stopped ends at a solid point on its line, as near the slice's centre as it can, and leaves a scorch
    // there. Nothing is drawn over the cheese: the beam layer has the cheese cut out of it (see draw()).
    function trace(oy, ang, forceClear) {
      const ox = MASK.x + MOUTH.dx, k = Math.tan(ang);
      const yAt = x => oy + (x - ox) * k;
      const m = O.margin;
      const holes = [];         // where the shot went through a hole (for the flashes)
      let stopAt = -1, end = BEAM_END, missed = false;
      for (let i = 0; i < slices.length; i++) {
        const s = slices[i];
        let entered = false, h0 = -1, h1 = -1, best = -1, bestD = Infinity, firstSolid = -1;
        for (let x = s.x0; x <= s.x1; x++) {
          const y = Math.round(yAt(x));
          const solid = isSolid(s, x, y), hole = isHole(s, x, y);
          if (solid || hole) entered = true;
          if (hole && h0 < 0 && isHole(s, x + m, y) && isHole(s, x - m, y) && isHole(s, x, y + m) && isHole(s, x, y - m)) h0 = x;
          if (h0 >= 0 && h1 < 0 && !hole) h1 = x - 1;
          if (solid) {
            if (firstSolid < 0) firstSolid = x;
            // a scorch wants cheese all round it, so it never sits on a hole's rim
            if (isSolid(s, x + 6, y) && isSolid(s, x - 6, y) && isSolid(s, x, y + 6) && isSolid(s, x, y - 6)) {
              const d = Math.abs(x - s.cx); if (d < bestD) { bestD = d; best = x; }
            }
          }
        }
        if (!entered) { missed = true; continue; }
        const crosses = h0 >= 0;
        const clears = crosses && (forceClear != null ? forceClear : Math.random() < O.clear);
        if (!clears) {
          stopAt = i;
          end = best >= 0 ? best : firstSolid >= 0 ? firstSolid : s.cx;
          break;
        }
        const hx = (h0 + (h1 < 0 ? h0 : h1)) / 2;
        holes.push({ x: hx, y: yAt(hx) });
      }
      return { ox, oy, k, holes, stopAt, end, endY: yAt(end), missed };
    }

    function fire(forceY, forceAng, forceClear) {
      const oy = forceY != null ? forceY : maskY + MOUTH.dy;
      let s = null;
      for (let n = 0; n < 5; n++) {
        const ang = forceAng != null ? forceAng : (Math.random() * 2 - 1) * O.spread * (n < 4 ? 1 : 0);
        s = trace(oy, ang, forceClear);
        if (!s.missed || forceAng != null) break; // a shot that would sail over a slice is re-aimed
      }
      s.t = 0;
      s.life = s.stopAt < 0 ? O.throughLife : O.beamLife;
      shots.push(s);
      stats.fired++;
      flashes.push({ x: s.ox, y: s.oy, t: 0, len: 0.18, r: 16 });
      if (s.stopAt >= 0) {
        stats.stopped[s.stopAt]++;
        sparks.push({ x: s.end, y: s.endY, t: 0, seed: Math.random() * 6.28 });
        scorches.push({ x: s.end, y: s.endY, r: 4 + Math.random() * 2.5, fade: -1 });
        const live = scorches.filter(z => z.fade < 0);
        if (live.length > O.maxScorch) live[0].fade = 0;
      } else {
        stats.through++;
        throughPop = 1;
        flashes.push({ x: BEAM_END, y: s.endY, t: 0, len: 0.8, r: 64 });
        for (const h of s.holes) flashes.push({ x: h.x, y: h.y, t: 0, len: 0.6, r: 26 });
      }
      return s;
    }

    // ---------- update ----------
    function update(dt) {
      t += dt;
      // Round 4d (David): the mask wanders on its own, about twice as fast as the old sweep and less predictably.
      // It picks a random goal anywhere in its range (often a short hop, sometimes a long run, sometimes a quick reversal),
      // springs to it smoothly (critically damped, capped speed), pauses briefly, and picks again.
      if (Math.abs(maskGoal - maskY) < 4 && Math.abs(maskVel) < 20) {
        maskHold -= dt;
        if (maskHold <= 0) {
          const span = MASK.maxY - MASK.minY, r = Math.random();
          let goal;
          if (r < 0.5) goal = maskY + (Math.random() < 0.5 ? -1 : 1) * (30 + Math.random() * 90);       // a short hop
          else if (r < 0.75) goal = maskY + (maskLastDir > 0 ? -1 : 1) * (60 + Math.random() * 140);  // a quick reversal
          else goal = MASK.minY + Math.random() * span;                                                 // anywhere
          if (goal < MASK.minY || goal > MASK.maxY) goal = maskY - (goal - maskY);                      // bounce off the ends
          maskGoal = clamp(goal, MASK.minY, MASK.maxY);
          maskLastDir = Math.sign(maskGoal - maskY) || 1;
          maskHold = Math.random() < 0.6 ? Math.random() * 0.1 : 0.1 + Math.random() * 0.35;
        }
      }
      const K = 36, D = 2 * Math.sqrt(K);
      maskVel += ((maskGoal - maskY) * K - maskVel * D) * dt;
      maskVel = clamp(maskVel, -MASK.vmax, MASK.vmax);
      maskY = clamp(maskY + maskVel * dt, MASK.minY - 4, MASK.maxY + 4);

      fireClock += dt;
      const period = 1 / Math.max(0.2, O.rate);
      while (fireClock >= period) { fireClock -= period * (0.85 + Math.random() * 0.3); fire(); }

      for (const s of shots) s.t += dt;
      shots = shots.filter(s => s.t < s.life);
      for (const p of sparks) p.t += dt / 0.35;
      sparks = sparks.filter(p => p.t < 1);
      for (const f of flashes) f.t += dt / f.len;
      flashes = flashes.filter(f => f.t < 1);
      for (const z of scorches) if (z.fade >= 0) z.fade += dt / 0.6;
      scorches = scorches.filter(z => z.fade < 1);
      throughPop = Math.max(0, throughPop - dt * 1.6);
    }

    // ---------- drawing ----------
    function drawBeam(c, s) {
      const a = 1 - ease(clamp(s.t / s.life, 0, 1));
      const through = s.stopAt < 0;
      const x0 = s.ox, y0 = s.oy, x1 = s.end, y1 = s.endY;
      c.lineCap = 'round';
      const line = (w, col, al) => {
        c.globalAlpha = al * a; c.strokeStyle = col; c.lineWidth = w;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      };
      line(through ? 20 : 14, C.laser, 0.18);
      line(through ? 8 : 6, C.laser, 0.95);
      line(2, C.laserCore, 0.9);
      c.globalAlpha = 1;
    }
    function drawSpark(p) {
      const a = 1 - p.t, r = 10 + 22 * ease(p.t);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r + 10);
      g.addColorStop(0, `rgba(255,236,200,${0.9 * a})`);
      g.addColorStop(0.35, `rgba(236,42,63,${0.55 * a})`);
      g.addColorStop(1, 'rgba(236,42,63,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r + 10, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(236,42,63,${a})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const th = p.seed + i * 0.9, r0 = 8 + 10 * p.t, r1 = r0 + 12 * (1 - p.t) + 4;
        ctx.moveTo(p.x + Math.cos(th) * r0, p.y + Math.sin(th) * r0);
        ctx.lineTo(p.x + Math.cos(th) * r1, p.y + Math.sin(th) * r1);
      }
      ctx.stroke();
    }
    function drawScorches() {
      for (const z of scorches) {
        const a = z.fade >= 0 ? 1 - z.fade : 1;
        ctx.fillStyle = `rgba(120,45,20,${0.22 * a})`; ctx.beginPath(); ctx.arc(z.x, z.y, z.r + 4, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(70,22,10,${0.6 * a})`; ctx.beginPath(); ctx.arc(z.x, z.y, z.r * 0.6, 0, 7); ctx.fill();
      }
    }
    function drawFlash(c, f) {
      const a = 1 - f.t;
      c.strokeStyle = `rgba(236,42,63,${0.8 * a})`; c.lineWidth = 4;
      c.beginPath(); c.arc(f.x, f.y, f.r * (0.3 + 0.7 * ease(f.t)), 0, 7); c.stroke();
      const g = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(236,42,63,${0.35 * a})`); g.addColorStop(1, 'rgba(236,42,63,0)');
      c.fillStyle = g; c.beginPath(); c.arc(f.x, f.y, f.r, 0, 7); c.fill();
    }
    function drawMask() {
      const cy = maskY;
      ctx.fillStyle = 'rgba(16,22,56,0.10)'; ctx.beginPath(); ctx.arc(MASK.x + 3, cy + 5, MASK.r, 0, 7); ctx.fill();
      ctx.fillStyle = C.white; ctx.beginPath(); ctx.arc(MASK.x, cy, MASK.r, 0, 7); ctx.fill();
      ctx.strokeStyle = C.navy; ctx.lineWidth = 3; ctx.stroke();
      const k = MASK.icon / 24;
      ctx.save();
      ctx.translate(MASK.x - 12 * k, cy - 12 * k + 2); ctx.scale(k, k);
      ctx.strokeStyle = C.navy; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const [kind, p] of maskPaths) {
        if (kind === 'cheek') { ctx.fillStyle = '#f4a6a0'; ctx.fill(p); continue; }
        if (kind === 'fill') { ctx.fillStyle = C.navy; ctx.fill(p); ctx.lineWidth = 0.6; ctx.stroke(p); ctx.lineWidth = 2; continue; }
        ctx.lineWidth = kind === 'fine' ? 1.6 : 2; ctx.stroke(p);
      }
      ctx.restore();
    }
    function labelLayout() {
      ctx.font = `700 ${LABEL.size}px ${FONT}`;
      return LABELS.map(([n, x, where, lines], i) => {
        const w = Math.max(...lines.map(l => ctx.measureText(l).width));
        const y0 = where === 'up' ? LABEL.upY : LABEL.downY;
        const bx = x - w / 2 - LABEL.badgeR - LABEL.gap;
        const s = slices[i];
        return { n, x, where, lines, w, y0, bx, by: y0 - LABEL.size * 0.36, top: y0 - LABEL.size * 0.75, bottom: y0 + LABEL.lead * (lines.length - 1) + LABEL.size * 0.25, slice: s };
      });
    }
    function drawLabels() {
      const L = labelLayout();
      // leaders first, so text and badges sit on top
      ctx.lineCap = 'round';
      for (const l of L) {
        if (!l.slice) continue;
        const a = l.where === 'up' ? { y: l.bottom + 10 } : { y: l.top - 10 };
        const b = l.where === 'up' ? { y: l.slice.top + 16 } : { y: l.slice.bottom - 16 };
        ctx.strokeStyle = C.ivory; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(l.x, a.y); ctx.lineTo(l.x, b.y); ctx.stroke();
        ctx.strokeStyle = C.navy; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(l.x, a.y); ctx.lineTo(l.x, b.y); ctx.stroke();
        ctx.fillStyle = C.navy; ctx.beginPath(); ctx.arc(l.x, b.y, 6.5, 0, 7); ctx.fill();
        ctx.strokeStyle = C.ivory; ctx.lineWidth = 2.5; ctx.stroke();
      }
      for (const l of L) {
        ctx.font = `700 ${LABEL.size}px ${FONT}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
        l.lines.forEach((line, i) => {
          const y = l.y0 + LABEL.lead * i;
          ctx.strokeStyle = C.ivory; ctx.lineWidth = 10; ctx.strokeText(line, l.x, y);
          ctx.fillStyle = C.navy; ctx.fillText(line, l.x, y);
        });
        ctx.fillStyle = C.fox; ctx.beginPath(); ctx.arc(l.bx, l.by, LABEL.badgeR, 0, 7); ctx.fill();
        ctx.strokeStyle = C.white; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = C.white; ctx.font = `800 ${LABEL.size - 5}px ${FONT}`; ctx.textBaseline = 'middle';
        ctx.fillText(String(l.n), l.bx, l.by + 2);
      }
    }
    function drawTally() {
      // "Stopped by  (1) n  (2) n ...   Got through: n", along the foot of the scene
      const y = 958, size = 32, br = 23;   // 32px holds 24px at a 1000px-wide iframe
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const parts = [];
      ctx.font = `600 ${size}px ${FONT}`;
      parts.push({ kind: 'text', s: 'Stopped by', w: ctx.measureText('Stopped by').width + 18, font: `600 ${size}px ${FONT}`, col: C.navy });
      stats.stopped.forEach((n, i) => {
        parts.push({ kind: 'badge', n: i + 1, w: br * 2 + 9 });
        ctx.font = `700 ${size}px ${FONT}`;
        const s = String(n);
        parts.push({ kind: 'text', s, w: Math.max(ctx.measureText(s).width, ctx.measureText('00').width) + 26, font: `700 ${size}px ${FONT}`, col: C.navy });
      });
      ctx.font = `800 ${size + 2}px ${FONT}`;
      const g = `Got through: ${stats.through}`;
      parts.push({ kind: 'got', s: g, w: ctx.measureText(g).width });
      const total = parts.reduce((a, p) => a + p.w, 0) + 20;
      let x = VIEW.x + VIEW.w / 2 - total / 2;
      for (const p of parts) {
        if (p.kind === 'badge') {
          ctx.fillStyle = C.fox; ctx.beginPath(); ctx.arc(x + br, y, br, 0, 7); ctx.fill();
          ctx.fillStyle = C.white; ctx.font = `800 ${size - 1}px ${FONT}`; ctx.textAlign = 'center';
          ctx.fillText(String(p.n), x + br, y + 1); ctx.textAlign = 'left';
        } else if (p.kind === 'text') {
          ctx.fillStyle = p.col; ctx.font = p.font; ctx.fillText(p.s, x, y + 1);
        } else {
          x += 20;
          const pop = 1 + 0.18 * Math.sin(Math.PI * clamp(1 - throughPop, 0, 1)) * (throughPop > 0 ? 1 : 0);
          ctx.save(); ctx.translate(x + p.w / 2, y); ctx.scale(pop, pop);
          if (throughPop > 0) {
            const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, p.w * 0.7);
            gl.addColorStop(0, `rgba(236,42,63,${0.16 * throughPop})`); gl.addColorStop(1, 'rgba(236,42,63,0)');
            ctx.fillStyle = gl; ctx.beginPath(); ctx.ellipse(0, 0, p.w * 0.62, 34, 0, 0, 7); ctx.fill();
          }
          ctx.fillStyle = C.error; ctx.font = `800 ${size + 2}px ${FONT}`; ctx.textAlign = 'center';
          ctx.fillText(p.s, 0, 1); ctx.restore(); ctx.textAlign = 'left';
        }
        x += p.w;
      }
    }

    function draw() {
      const { s, ox, oy, dpr } = view;
      const scene = [dpr * s, 0, 0, dpr * s, dpr * (ox - VIEW.x * s), dpr * (oy - VIEW.y * s)];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, view.w, view.h);
      ctx.setTransform(...scene);
      ctx.save();
      ctx.beginPath(); ctx.rect(VIEW.x, VIEW.y, VIEW.w, VIEW.h); ctx.clip();
      if (artReady) ctx.drawImage(art, 0, 0);
      drawScorches();
      // beams and flashes on their own layer, with the cheese cut out, so they show only in air and in holes
      if (shots.length || flashes.length) {
        lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, layer.width, layer.height);
        lctx.setTransform(...scene);
        for (const sh of shots) drawBeam(lctx, sh);
        for (const f of flashes) drawFlash(lctx, f);
        lctx.globalCompositeOperation = 'destination-out';
        lctx.drawImage(cheese, 0, 0);
        lctx.globalCompositeOperation = 'source-over';
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer, 0, 0); ctx.restore();
      }
      for (const p of sparks) drawSpark(p);
      drawMask();
      drawLabels();
      drawTally();
      ctx.restore();
    }

    // ---------- loop ----------
    function frame(now) {
      rafId = 0;
      if (!running) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      const raw = last ? (now - last) : 16;
      last = now;
      if (!paused) update(dt);
      draw();
      stats.frames++;
      stats.fps = stats.fps ? stats.fps * 0.95 + (1000 / Math.max(1, raw)) * 0.05 : 60;
      if (stats.frames > 30) stats.worst = Math.max(stats.worst, raw);
      rafId = requestAnimationFrame(frame);
    }
    // `wanted` is whether the deck wants it running; the loop itself also pauses while off screen or in a hidden tab.
    let wanted = false, shown = true;
    function runLoop() { if (running) return; running = true; last = 0; rafId = requestAnimationFrame(frame); }
    function haltLoop() { running = false; if (rafId) cancelAnimationFrame(rafId); rafId = 0; }
    function start() { wanted = true; if (shown && !document.hidden) runLoop(); }
    function stop() { wanted = false; haltLoop(); }

    function resize() {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      view.w = Math.max(1, r.width); view.h = Math.max(1, r.height); view.dpr = dpr;
      canvas.width = Math.round(view.w * dpr); canvas.height = Math.round(view.h * dpr);
      canvas.style.width = view.w + 'px'; canvas.style.height = view.h + 'px';
      layer.width = canvas.width; layer.height = canvas.height;
      view.s = Math.min(view.w / VIEW.w, view.h / VIEW.h);
      view.ox = (view.w - VIEW.w * view.s) / 2; view.oy = (view.h - VIEW.h * view.s) / 2;
      if (!running && shots) draw();
    }

    // ---------- input ----------
    function toScene(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left - view.ox) / view.s + VIEW.x, y: (e.clientY - r.top - view.oy) / view.s + VIEW.y };
    }
    function onMove(e) {
      const p = toScene(e);
      pointer = p;
      pointerIn = p.x >= VIEW.x && p.x <= VIEW.x + VIEW.w && p.y >= VIEW.y && p.y <= VIEW.y + VIEW.h;
      if (!pointerIn) idlePhase = Math.asin(clamp((maskY - IDLE.mid) / IDLE.amp, -1, 1)) / IDLE.speed;
    }
    // Round 4: the pointer no longer steers the mask (onMove kept for reference, not wired up).

    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // Run only while on screen: zero-size or hidden documents pause, and coming back starts afresh.
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        const vis = entries[entries.length - 1].isIntersecting;
        const was = shown; shown = vis;
        if (vis && !was && wanted) { reset(); runLoop(); }
        if (!vis) haltLoop();
      });
      io.observe(host);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) haltLoop(); else if (shown && wanted) runLoop();
    });

    reset();
    if (document.fonts && document.fonts.load) {
      document.fonts.load(`700 ${LABEL.size}px Manrope`).then(() => { if (!running) draw(); }).catch(() => {});
    }
    if (O.autostart) start(); else draw();

    const api = {
      reset, start, stop,
      pause() { paused = true; }, play() { paused = false; start(); },
      show() { reset(); paused = false; start(); },
      set(k, v) { O[k] = v; },
      get stats() { return Object.assign({ shots: shots.length, scorches: scorches.length, maskY, running }, stats, { stopped: stats.stopped.slice() }); },
      // test hooks: fire(y, angle) fires one shot from mouth height y at a fixed angle; trace() only looks
      // forceClear: true = every slice a shot geometrically clears lets it through, false = none, omitted = roll as usual
      _debug: { fire: (y, ang, forceClear) => fire(y, ang || 0, forceClear), trace: (y, ang, forceClear) => trace(y, ang || 0, forceClear), slices, draw, setMaskY(y) { maskY = y; } },
    };
    return api;
  }

  global.SwissCheese = { mount };
})(window);

/* The slop cannon: a developer taps a phone, a cannon flings PR tickets, and one reviewer runs back and
   forth with a tray trying to catch them, approving one at a time. They can't keep up.
   Plain JS, no network. Mount with SlopCannon.mount(element, options). Scene is 1536x1024 (3:2), letterboxed
   into whatever box it is given. Physics: physics.js (Box2D-Lite port). The tray is three static bodies that
   are moved by hand each substep, with their vx set so the contact solver carries resting bricks along. */
(function (global) {
  'use strict';
  const { Body, World } = global.SlopPhysics;

  // ---------- tunables ----------
  const DEFAULTS = {
    base: '../slop-cannon-base.webp', // the deck's own picture; only the developer is cropped out of it
    rate: 3.0,          // shots per second (2.5 until 1 Dec: David asked for 20% more)
    power: 1.1,         // launch speed on top of the speed that lands on the aim point (David: 10% stronger)
    maxBricks: 60,      // above this, the oldest bricks on the floor fade out
    maxFloor: 34,       // most bricks allowed on the floor at once
    clearX: 850,       // bricks that come to rest left of this (in front of the cannon) fade away
    reviewTime: 2.0,    // seconds the reviewer spends on one brick
    lgtmHold: 0.75,     // seconds "LGTM" shows before the brick fades
    fadeTime: 0.45,
    brickW: 97, brickH: 35,   // round 4e: 10% bigger (was 88 x 32); the tray's inside is 112 wide
    flyTime: 0.8,       // round 4e: seconds an approved LGTM takes to fly up and away
    gravity: 2200,
    signalTime: 0.22,   // phone-to-cannon pulse travel
    // the one reviewer (run range is the reviewer's body x; the tray sits TRAY.offset to their left)
    runMin: 900,        // leftmost reviewer x (tray's left lip clears the cannon's front wheel)
    runMax: 1420,       // rightmost reviewer x (keeps a brick-wide gap between tray and right wall)
    runSpeed: 520,      // top running speed, px/s
    runAccel: 2600,     // px/s^2: how hard they speed up, brake and turn (bricks slide when this beats friction)
    strideLen: 160,     // px run per leg cycle: the run cycle's rate scales with speed
    // default aim (no pointer): a fast sweep across the run range plus a fresh random jump every shot
    sweepPeriod: 4,     // seconds for one there-and-back sweep (9 when there were three trays)
    aimMinX: 830,       // aim x at the left end of the sweep (bricks land a little past the aim point)
    aimMaxX: 1340,      // aim x at the right end of the sweep
    aimJitter: 150,     // +/- px of random jump added to the aim for each shot
    autostart: true,
  };

  // ---------- palette (Paidia Highlands tokens + the picture's own inks) ----------
  const C = {
    bg: '#fdf2ed',        // the picture's background, so the crop edge never shows
    navy: '#131d43',      // the picture's navy (token --navy #101638)
    cobalt: '#264bc0',    // the picture's cobalt (token --cobalt #2843c5)
    lilac: '#e6d6f5', apricot: '#f8be93', white: '#ffffff', fox: '#dd6327', haze: '#71709c',
    line: '#d8cde0', success: '#196447', successSoft: '#e6f2eb',
  };
  const BRICK_FILLS = [C.lilac, C.apricot, C.white];

  // ---------- scene geometry (picture coordinates) ----------
  const W = 1536, H = 1024, FLOOR = 976;
  const PIVOT = { x: 518, y: 740 };
  const BARREL = { back: -156, front: 285, axis: -39, r: 66 };   // local: x along the barrel, y across
  const FUSE_X = BARREL.back + 40;                                 // the receiver on top of the barrel
  const TRAY_Y = 700;                                            // top of the tray plate
  const REVIEWER = { shirt: C.fox, hair: 0 };                     // the one reviewer's look
  const TRAY = { w: 136, plate: 14, lipW: 12, lipH: 50, offset: -58 }; // offset: tray centre relative to the reviewer's x
  const HIP_Y = TRAY_Y + 40;                                       // reviewer's hip height when standing

  // developer's tapping forearm, traced off the picture (rest pose = finger on the phone)
  const ELBOW = { x: 95, y: 621 };
  const ARM = [[90, 605], [133.5, 587.6], [140.7, 580.4], [149.4, 568.2], [155, 566], [169.5, 566.3], [175.3, 568.2], [179, 572],
    [179, 575.4], [169.5, 574.4], [170.2, 580.4], [168, 587.6], [162.3, 594.8], [158, 596.3], [153.7, 594.8], [149.4, 600.6],
    [140.7, 604.2], [100.4, 635.1], [97.6, 633.7], [90.4, 620.7]];
  const FINGER = { x: 179, y: 573.5 };
  const PHONE_TOP = { x: 222, y: 541 };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);

  function mount(host, options) {
    const O = Object.assign({}, DEFAULTS, options || {});
    const qs = new URLSearchParams(location.search);
    for (const k of ['rate', 'power', 'maxBricks', 'reviewTime', 'gravity', 'runSpeed', 'runAccel', 'sweepPeriod', 'aimJitter']) if (qs.has(k)) O[k] = parseFloat(qs.get(k));

    const canvas = document.createElement('canvas');
    canvas.className = 'slop-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'A developer taps a phone; a cannon fires PR tickets at one reviewer who runs back and forth with a tray trying to catch them, approves them one at a time, and is soon overwhelmed');
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    // The developer is cut out of the deck's picture once, with feathered edges, so no crop line shows.
    const art = new Image();
    let dev = null;
    const DEV = { x: 0, y: 418, w: 262, h: 572 };
    art.onload = () => {
      const c = document.createElement('canvas');
      c.width = DEV.w; c.height = DEV.h;
      const g = c.getContext('2d');
      g.drawImage(art, DEV.x, DEV.y, DEV.w, DEV.h, 0, 0, DEV.w, DEV.h);
      g.globalCompositeOperation = 'destination-in';
      const fx = g.createLinearGradient(0, 0, DEV.w, 0);
      fx.addColorStop(0, 'rgba(0,0,0,0)'); fx.addColorStop(0.1, '#000'); fx.addColorStop(0.9, '#000'); fx.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fx; g.fillRect(0, 0, DEV.w, DEV.h);
      const fy = g.createLinearGradient(0, 0, 0, DEV.h);
      fy.addColorStop(0, 'rgba(0,0,0,0)'); fy.addColorStop(0.03, '#000'); fy.addColorStop(0.985, '#000'); fy.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fy; g.fillRect(0, 0, DEV.w, DEV.h);
      dev = c;
    };
    art.src = O.base;

    // ---------- state ----------
    let world, bricks, rev, reviewers, tray, pulses, ripples, puffs;
    let t = 0, tapClock = 0, recoil = 0, theta = 0.75, aimTarget = null, pointerIn = false, pointer = { x: 0, y: 0 };
    let aimJit = 0; // the default aim's random jump, picked afresh after each shot
    let running = false, paused = false, rafId = 0, last = 0, acc = 0;
    let view = { s: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
    // caught = bricks that came to rest in the tray; spilled = bricks that came to rest on the floor
    const stats = { frames: 0, fps: 0, worst: 0, fired: 0, approved: 0, spilled: 0, caught: 0 };

    function reset() {
      world = new World({ gravity: O.gravity, iterations: 10 });
      bricks = []; pulses = []; ripples = []; puffs = [];
      // floor and side walls
      addStatic(W / 2, FLOOR + 60, W * 3, 120, 0.7);
      addStatic(-40, H / 2, 80, H * 3, 0.4);
      addStatic(W + 40, H / 2, 80, H * 3, 0.4);
      // one tray: a plate and two lips, static bodies that placeTray() moves with the reviewer
      const x = (O.runMin + O.runMax) / 2, cx = x + TRAY.offset, y = TRAY_Y;
      tray = {
        cx, y, x0: 0, x1: 0, vx: 0,
        parts: [
          { body: addStatic(cx, y + TRAY.plate / 2, TRAY.w, TRAY.plate, 0.85), dx: 0 },
          { body: addStatic(cx - TRAY.w / 2 + TRAY.lipW / 2, y + TRAY.plate - TRAY.lipH / 2, TRAY.lipW, TRAY.lipH, 0.85), dx: -TRAY.w / 2 + TRAY.lipW / 2 },
          { body: addStatic(cx + TRAY.w / 2 - TRAY.lipW / 2, y + TRAY.plate - TRAY.lipH / 2, TRAY.lipW, TRAY.lipH, 0.85), dx: TRAY.w / 2 - TRAY.lipW / 2 },
        ],
      };
      placeTray(cx);
      rev = {
        ...REVIEWER, x, vx: 0, goal: x, hold: 0, tray, target: null, cooldown: 0.4, nod: 0,
        facing: -1, phase: 0, stride: 0, panic: 0, lean: 0,
        legs: [{ hu: -20, base: 0.07 }, { hu: 22, base: -0.05 }], // hip joints (local, + is behind) and standing splay
      };
      reviewers = [rev];
      t = 0; tapClock = -0.35; recoil = 0; acc = 0; aimJit = 0;
      stats.fired = stats.approved = stats.spilled = stats.caught = 0;
    }
    function addStatic(x, y, w, h, friction) {
      const b = new Body(w, h, Infinity); b.x = x; b.y = y; b.friction = friction; world.add(b); return b;
    }

    // ---------- the running reviewer ----------
    // The tray bodies are static, so world.step never moves them: we set their x here, and their vx in
    // driveReviewer(), which the contact solver uses as the surface velocity (friction drags bricks along).
    function placeTray(cx) {
      tray.cx = cx;
      tray.x0 = cx - TRAY.w / 2 + TRAY.lipW; tray.x1 = cx + TRAY.w / 2 - TRAY.lipW;
      const ps = tray.parts;
      for (let i = 0; i < ps.length; i++) ps[i].body.x = cx + ps[i].dx;
    }
    // Pick where to run: the predicted landing point of the earliest-arriving airborne brick that will come
    // down within reach of the tray. Ballistic: y(t) = y0 + vy t + g t^2 / 2 = catch height, descending root.
    function chooseGoal(dt) {
      const Y = TRAY_Y - O.brickH / 2, g = O.gravity;
      const lo = O.runMin + TRAY.offset - TRAY.w / 2, hi = O.runMax + TRAY.offset + TRAY.w / 2;
      let bestT = Infinity, bestX = 0;
      for (let i = 0; i < bricks.length; i++) {
        const k = bricks[i], b = k.body;
        if (k.landed || k.fade >= 0 || t - k.born > 3) continue; // only bricks still in flight
        const disc = b.vy * b.vy + 2 * g * (Y - b.y);
        if (disc < 0) continue;                                 // apex is below the catch height
        const ta = (-b.vy + Math.sqrt(disc)) / g;
        if (ta <= 0) continue;                                  // already below it and falling
        const lx = b.x + b.vx * ta;
        if (lx < lo || lx > hi) continue;                       // out of reach of the tray
        if (ta < bestT) { bestT = ta; bestX = lx; }
      }
      if (bestT < Infinity) { rev.goal = clamp(bestX - TRAY.offset, O.runMin, O.runMax); rev.hold = 0.35; }
      else { rev.hold -= dt; if (rev.hold <= 0) rev.goal = (O.runMin + O.runMax) / 2; } // nothing coming: drift home
    }
    // One physics substep of running: capped speed and acceleration, braking so they stop on the goal.
    function driveReviewer(dt) {
      const r = rev, d = r.goal - r.x;
      const want = Math.abs(d) < 2 ? 0 : Math.sign(d) * Math.min(O.runSpeed, 0.9 * Math.sqrt(2 * O.runAccel * Math.abs(d)));
      r.vx += clamp(want - r.vx, -O.runAccel * dt, O.runAccel * dt);
      // stop exactly at the ends of the range (shorten the step rather than snapping the tray through bricks)
      if (r.x + r.vx * dt > O.runMax) r.vx = (O.runMax - r.x) / dt;
      if (r.x + r.vx * dt < O.runMin) r.vx = (O.runMin - r.x) / dt;
      tray.vx = r.vx;
      const ps = tray.parts;
      for (let i = 0; i < ps.length; i++) ps[i].body.vx = r.vx;
    }
    function moveReviewer(dt) { // after world.step, so the tray moves by the same vx the solver just used
      rev.x += rev.vx * dt;
      placeTray(rev.x + TRAY.offset);
    }

    // ---------- cannon geometry ----------
    const toWorld = (lx, ly, th) => { // barrel-local to scene; th = elevation (up is positive)
      const c = Math.cos(th), s = Math.sin(th);
      return { x: PIVOT.x + lx * c + ly * s, y: PIVOT.y - lx * s + ly * c };
    };
    const muzzle = th => toWorld(BARREL.front + 34, BARREL.axis, th);

    function aimPoint() {
      if (pointerIn) return { x: clamp(pointer.x, 760, W - 30), y: clamp(pointer.y, 180, FLOOR - 20) };
      // default: sweep across the reviewer's run range (triangle wave), plus a random jump per shot,
      // so landing points hop about and the reviewer has to run for them
      const p = (t / O.sweepPeriod) % 1, tri = p < 0.5 ? p * 2 : 2 - p * 2;
      const x = lerp(O.aimMinX, O.aimMaxX, ease(tri)) + aimJit;
      return { x: clamp(x, O.aimMinX - 40, O.aimMaxX + 40), y: TRAY_Y - 40 };
    }
    function elevationFor(target) {
      const m = muzzle(theta);
      const ang = Math.atan2(m.y - target.y, Math.max(40, target.x - m.x));
      return clamp(ang * 0.85 + 1.05, 0.5, 1.3);
    }
    function speedFor(th, target) {
      const m = muzzle(th);
      const D = Math.max(60, target.x - m.x), h = m.y - target.y, c = Math.cos(th);
      const denom = 2 * c * c * (D * Math.tan(th) - h);
      if (denom <= 1) return 1700;
      return clamp(Math.sqrt(O.gravity * D * D / denom), 300, 1700);
    }

    // ---------- bricks ----------
    let brickSeq = 0;
    function fire() {
      const target = aimPoint();
      const th = theta + (Math.random() - 0.5) * 0.03;
      const v = speedFor(th, target) * O.power * (1 + (Math.random() - 0.5) * 0.04);
      const m = muzzle(th);
      const b = new Body(O.brickW, O.brickH, 1);
      b.x = m.x; b.y = m.y; b.rot = -th;
      b.vx = v * Math.cos(th); b.vy = -v * Math.sin(th);
      b.av = (Math.random() - 0.5) * 3;
      b.friction = 0.5;
      world.add(b);
      const k = { body: b, fill: BRICK_FILLS[brickSeq++ % 3], born: t, progress: 0, lgtm: -1, fade: -1, fadeLen: O.fadeTime, owner: null };
      b.data = k;
      bricks.push(k);
      recoil = 1;
      puffs.push({ t: 0, th });
      stats.fired++;
      aimJit = (Math.random() * 2 - 1) * O.aimJitter; // the barrel swings to the next jump before the next shot
    }
    function inTray(k, tray) {
      const b = k.body;
      return b.x > tray.x0 - 6 && b.x < tray.x1 + 6 && b.y < tray.y && b.y > tray.y - 260;
    }
    function startFade(k, len) { if (k.fade < 0) { k.fade = 0; k.fadeLen = len; } }
    // Round 4e: an approved LGTM flies up to the heavens, speeding up and fading on the way. It leaves the physics world
    // (so it pushes nothing), and the reviewer is freed at once. It rides the fade bookkeeping, so everything that skips
    // fading bricks skips it too.
    function startFly(k) {
      if (k.fade >= 0) return;
      const b = k.body;
      k.flying = true; k.fx = b.x; k.fy = b.y; k.frot = b.rot;
      world.remove(b);
      if (k.owner) { k.owner.target = null; k.owner.cooldown = 0.25; k.owner = null; }
      startFade(k, O.flyTime);
    }
    function removeBrick(k) {
      world.remove(k.body);
      const i = bricks.indexOf(k); if (i >= 0) bricks.splice(i, 1);
      k.removed = true;
    }

    // ---------- update ----------
    function update(dt) {
      t += dt;
      // aim: barrel eases toward the elevation that lands on the target
      const target = aimPoint();
      aimTarget = target;
      theta += (elevationFor(target) - theta) * Math.min(1, dt * 7);
      recoil = Math.max(0, recoil - dt * 7);

      // tap loop: each tap sends a pulse; each pulse fires one ticket on arrival
      const period = 1 / Math.max(0.2, O.rate);
      tapClock += dt;
      if (tapClock >= period) {
        tapClock -= period;
        pulses.push({ t: 0 });
        ripples.push({ t: 0 });
      }
      for (const p of pulses) { p.t += dt / O.signalTime; if (p.t >= 1 && !p.done) { p.done = true; fire(); } }
      pulses = pulses.filter(p => !p.done);
      for (const r of ripples) r.t += dt / 0.35;
      ripples = ripples.filter(r => r.t < 1);
      for (const p of puffs) p.t += dt / 0.22;
      puffs = puffs.filter(p => p.t < 1);

      // the reviewer picks where to run (from the bricks as they are now)
      chooseGoal(dt);

      // physics, fixed 120 Hz; the reviewer and tray move inside each substep
      acc += dt;
      let n = 0;
      while (acc >= 1 / 120 && n < 4) { driveReviewer(1 / 120); world.step(1 / 120); moveReviewer(1 / 120); acc -= 1 / 120; n++; }
      if (n === 4) acc = 0;
      // anything that has touched something is no longer "incoming" (so bricks riding the tray aren't chased)
      for (const a of world.arbiters.values()) {
        if (a.b1.data) a.b1.data.landed = true;
        if (a.b2.data) a.b2.data.landed = true;
      }

      // the reviewer works on the lowest settled brick in the tray (settled = still relative to the tray)
      for (const r of reviewers) {
        r.nod = Math.max(0, r.nod - dt * 3);
        const k = r.target;
        if (k) {
          if (k.removed || (k.lgtm < 0 && !inTray(k, r.tray))) {
            if (!k.removed) { k.progress = 0; k.owner = null; }
            r.target = null; r.cooldown = 0.15;
          } else if (k.lgtm < 0) {
            k.progress += dt / O.reviewTime;
            if (k.progress >= 1) { k.progress = 1; k.lgtm = 0; r.nod = 1; stats.approved++; }
          } else {
            k.lgtm += dt;
            if (k.lgtm >= O.lgtmHold) startFly(k);
          }
        } else {
          r.cooldown -= dt;
          if (r.cooldown <= 0) {
            let best = null;
            for (const b of bricks) {
              if (b.fade >= 0 || b.owner || !inTray(b, r.tray)) continue;
              if (Math.hypot(b.body.vx - r.tray.vx, b.body.vy) > 60 || t - b.born < 0.4) continue;
              if (!best || b.body.y > best.body.y) best = b;
            }
            if (best) { r.target = best; best.owner = r; best.progress = 0; }
          }
        }
      }

      // tray bookkeeping: count catches, and how many are waiting (drives the panic animation)
      let waiting = 0;
      for (let i = 0; i < bricks.length; i++) {
        const k = bricks[i];
        if (k.fade >= 0 || !inTray(k, tray) || k.body.y < tray.y - 130) continue;
        if (k.lgtm < 0) waiting++;
        if (!k.caught && k.landed && Math.hypot(k.body.vx - tray.vx, k.body.vy) < 60) { k.caught = true; stats.caught++; }
      }

      // running animation state: cycle rate scales with speed; face the way they run, else face the cannon
      const rv = rev, sp = Math.abs(rv.vx);
      rv.stride += (clamp(sp / O.runSpeed, 0, 1) - rv.stride) * Math.min(1, dt * 10);
      rv.panic += (clamp((waiting - 1) / 2, 0, 1) - rv.panic) * Math.min(1, dt * 3);
      // standing still with a pile waiting, the free arm still flaps (panic), but the legs stay put
      rv.phase = (rv.phase + dt * Math.PI * 2 * (sp / O.strideLen + rv.panic * 1.7 * (1 - rv.stride))) % (Math.PI * 200);
      if (sp > 60) rv.facing = Math.sign(rv.vx); else if (sp < 20) rv.facing = -1;
      rv.lean += (-0.22 * rv.stride - rv.lean) * Math.min(1, dt * 8); // lean into the run (negative = forward, local frame)

      // fades, strays, and the cap on brick count
      for (const k of bricks.slice()) {
        const b = k.body;
        if (b.x < -200 || b.x > W + 200 || b.y > H + 200) { removeBrick(k); continue; }
        if (k.fade >= 0) {
          k.fade += dt / k.fadeLen;
          if (k.fade >= 1) {
            if (k.owner) { k.owner.target = null; k.owner.cooldown = 0.25; }
            removeBrick(k);
          }
        }
      }
      // Spills that settle in front of the cannon fade quickly, so the muzzle never gets buried;
      // and the floor pile is capped, oldest first, so the brick count stays bounded.
      const floorBricks = [];
      for (const k of bricks) {
        if (k.fade >= 0 || k.owner || t - k.born < 1.5 || inTray(k, tray)) continue;
        const b = k.body;
        if (b.speed() < 40) k.still = (k.still || 0) + dt; else k.still = 0;
        if (!k.spilt && k.still > 0.3 && b.y > TRAY_Y + 60) { k.spilt = true; stats.spilled++; } // came to rest on the floor
        if (b.x < O.clearX && k.still > 1.2) { startFade(k, 0.6); continue; }
        floorBricks.push(k);
      }
      const live = bricks.filter(k => k.fade < 0).length;
      let over = Math.max(live - O.maxBricks, floorBricks.length - O.maxFloor);
      if (over > 0) {
        floorBricks.sort((a, b) => a.born - b.born);
        for (const k of floorBricks) { if (over-- <= 0) break; startFade(k, 0.7); }
      }
    }

    // ---------- drawing ----------
    function rr(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
      ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r);
      ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
    }
    function poly(pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); }
    function tapLift() { // 0 = finger on the phone, 1 = fully lifted
      const p = clamp(tapClock / (1 / Math.max(0.2, O.rate)), 0, 1);
      return p < 0.12 ? 0 : Math.sin(Math.PI * (p - 0.12) / 0.88) ** 1.4;
    }

    function drawDeveloper() {
      if (dev) ctx.drawImage(dev, DEV.x, DEV.y);
      // paint the baked-in forearm out with shirt cobalt, then draw it moving
      ctx.fillStyle = C.cobalt; ctx.strokeStyle = C.cobalt; ctx.lineWidth = 5; ctx.lineJoin = 'round';
      poly(ARM); ctx.fill(); ctx.stroke();
      const a = -0.13 * tapLift();
      ctx.save();
      ctx.translate(ELBOW.x, ELBOW.y); ctx.rotate(a); ctx.translate(-ELBOW.x, -ELBOW.y);
      ctx.fillStyle = C.navy; ctx.strokeStyle = C.navy; ctx.lineWidth = 1.5;
      poly(ARM); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    function signalPath() {
      const s = PHONE_TOP, e = toWorld(FUSE_X - recoil * recoil * 16, BARREL.axis - BARREL.r - 14, theta);
      return { s, c: { x: (s.x + e.x) / 2 + 10, y: Math.min(s.y, e.y) - 90 }, e };
    }
    const qpt = (p, u) => ({
      x: (1 - u) * (1 - u) * p.s.x + 2 * (1 - u) * u * p.c.x + u * u * p.e.x,
      y: (1 - u) * (1 - u) * p.s.y + 2 * (1 - u) * u * p.c.y + u * u * p.e.y,
    });
    function drawSignal() {
      const p = signalPath(); // drawn after the cannon, so it ends on the receiver
      ctx.fillStyle = 'rgba(19,29,67,0.22)';
      for (let i = 1; i < 18; i++) { const q = qpt(p, i / 18); ctx.beginPath(); ctx.arc(q.x, q.y, 3, 0, 7); ctx.fill(); }
      for (const pu of pulses) {
        const q = qpt(p, ease(clamp(pu.t, 0, 1)));
        ctx.fillStyle = 'rgba(248,190,147,0.45)'; ctx.beginPath(); ctx.arc(q.x, q.y, 15, 0, 7); ctx.fill();
        ctx.fillStyle = C.fox; ctx.beginPath(); ctx.arc(q.x, q.y, 8, 0, 7); ctx.fill();
      }
      for (const r of ripples) {
        ctx.strokeStyle = `rgba(221,99,39,${(1 - r.t) * 0.9})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(FINGER.x + 2, FINGER.y - 2, 6 + r.t * 22, 0, 7); ctx.stroke();
      }
    }

    function drawCannon() {
      ctx.strokeStyle = C.navy; ctx.lineCap = 'butt'; ctx.lineWidth = 30;
      ctx.beginPath(); ctx.moveTo(PIVOT.x, PIVOT.y); ctx.lineTo(395, 895); ctx.moveTo(PIVOT.x, PIVOT.y); ctx.lineTo(641, 895); ctx.stroke();
      // barrel
      const back = recoil * recoil * 16;
      ctx.save();
      ctx.translate(PIVOT.x, PIVOT.y); ctx.rotate(-theta); ctx.translate(-back, 0);
      const { back: x0, front: x1, axis: ay, r } = BARREL;
      ctx.fillStyle = C.cobalt;
      ctx.beginPath();
      ctx.moveTo(x1, ay - r); ctx.lineTo(x0, ay - r); ctx.arc(x0, ay, r, -Math.PI / 2, Math.PI / 2, true); ctx.lineTo(x1, ay + r); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x1, ay, 24, r, 0, 0, 7); ctx.fill();
      ctx.fillStyle = C.navy; ctx.beginPath(); ctx.ellipse(x1 + 2, ay, 19, r - 7, 0, 0, 7); ctx.fill();
      // the receiver the phone's signal lands on (lights up as each pulse arrives)
      const lit = pulses.some(p => p.t > 0.8) || puffs.some(p => p.t < 0.3);
      rr(FUSE_X - 11, ay - r - 12, 22, 16, 4); ctx.fill();
      if (lit) { ctx.fillStyle = C.fox; ctx.beginPath(); ctx.arc(FUSE_X, ay - r - 12, 7, 0, 7); ctx.fill(); }
      ctx.restore();
      // pivot, crossbar, wheels
      ctx.fillStyle = C.navy;
      ctx.beginPath(); ctx.arc(PIVOT.x, PIVOT.y, 34, 0, 7); ctx.fill();
      ctx.fillRect(405, 892, 226, 34);
      ctx.beginPath(); ctx.arc(362, 920, 58, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(678, 919, 58, 0, 7); ctx.fill();
      // speed lines on each shot (a nod to the original picture)
      for (const p of puffs) {
        const a = 1 - p.t;
        ctx.save(); ctx.translate(PIVOT.x, PIVOT.y); ctx.rotate(-p.th);
        ctx.strokeStyle = `rgba(19,29,67,${a})`; ctx.lineWidth = 5; ctx.lineCap = 'round';
        const x = BARREL.front + 22 + p.t * 40;
        ctx.beginPath();
        ctx.moveTo(x, BARREL.axis - 80); ctx.lineTo(x + 44, BARREL.axis - 84);
        ctx.moveTo(x + 10, BARREL.axis + 78); ctx.lineTo(x + 54, BARREL.axis + 74);
        ctx.stroke(); ctx.restore();
      }
    }

    const HAIR = [[[8, -226, 20], [-12, -228, 16], [26, -210, 15]], [[2, -230, 23], [24, -214, 16], [-18, -222, 12]], [[-6, -230, 18], [14, -230, 18], [30, -214, 13], [-22, -220, 12]]];
    const LEG1 = 112, LEG2 = FLOOR - 16 - HIP_Y - LEG1; // thigh and shin: a straight leg puts the ankle 16 px above the floor
    function drawReviewer(r) {
      // Same flat language as the developer: navy head, hands and trousers, a coloured long-sleeved top.
      // Drawn in a local frame with its origin at the hip, facing left (toward the cannon); mirrored when
      // running right. Local +u is behind them. Only the body is mirrored: the tray never moves with facing.
      const x = r.x, ty = TRAY_Y, tr = r.tray, s = r.facing > 0 ? -1 : 1;
      const a = r.stride, ph = r.phase, bob = r.nod * 5;
      // legs: thigh swing al (+ = foot forward), knee bend bd (shin trails back), more of both the faster they run
      let ext = 0;
      for (let i = 0; i < 2; i++) {
        const g = r.legs[i], p = ph + i * Math.PI;
        const al = g.base * (1 - a) + a * 0.62 * Math.sin(p);
        const bd = 0.05 + a * (0.12 + 1.15 * Math.max(0, Math.cos(p)));
        g.be = al - bd;
        g.ku = g.hu - LEG1 * Math.sin(al); g.kv = LEG1 * Math.cos(al);
        g.fu = g.ku - LEG2 * Math.sin(g.be); g.fv = g.kv + LEG2 * Math.cos(g.be);
        if (g.fv > ext) ext = g.fv;
      }
      // the hip drops a little when both legs are spread (a running bob; the feet leave the floor between strides)
      const hipY = HIP_Y + 0.45 * (LEG1 + LEG2 - ext);
      const lean = r.lean;

      ctx.save();
      ctx.translate(x, hipY); ctx.scale(s, 1);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // speed lines behind them when running flat out (the cannon's own speed lines, again)
      const sl = clamp((a - 0.35) * 1.6, 0, 1);
      if (sl > 0) {
        ctx.strokeStyle = `rgba(19,29,67,${sl * 0.8})`; ctx.lineWidth = 5;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const u = 64 + i * 10, v = -190 + i * 70, len = 30 + 14 * Math.sin(ph * 2 + i * 2);
          ctx.moveTo(u, v); ctx.lineTo(u + len, v - 3);
        }
        ctx.stroke();
      }
      // legs: the far one first; the near one gets a background-coloured edge so the two read apart
      for (let i = 1; i >= 0; i--) {
        const g = r.legs[i];
        if (i === 0) {
          ctx.strokeStyle = C.bg; ctx.lineWidth = 34;
          ctx.beginPath(); ctx.moveTo(g.hu, 0); ctx.lineTo(g.ku, g.kv); ctx.lineTo(g.fu, g.fv); ctx.stroke();
        }
        ctx.strokeStyle = C.navy; ctx.lineWidth = 28;
        ctx.beginPath(); ctx.moveTo(g.hu, 0); ctx.lineTo(g.ku, g.kv); ctx.lineTo(g.fu, g.fv); ctx.stroke();
        // shoe, toe forward, tilted with the shin (heel strike in front, toe push-off behind)
        ctx.save(); ctx.translate(g.fu, g.fv); ctx.rotate(g.be * 0.8);
        ctx.fillStyle = C.navy; rr(-32, -4, 50, 20, 9); ctx.fill();
        ctx.restore();
      }
      // trouser seat, covering the tops of the legs
      ctx.fillStyle = C.navy;
      rr(-42, -36, 88, 54, 18); ctx.fill();

      // upper body leans into the run, pivoting at the hip
      ctx.rotate(lean);
      // far arm swings free (pumping when running, flapping when the tray piles up), behind the torso
      const aa = Math.max(a, r.panic * 0.85);
      const ga = 0.12 + aa * 0.95 * Math.sin(ph + Math.PI), gb = ga + 0.25 + aa * 1.25;
      const shu = 10, shv = -158;
      const elu = shu - 62 * Math.sin(ga), elv = shv + 62 * Math.cos(ga);
      const wru = elu - 56 * Math.sin(gb), wrv = elv + 56 * Math.cos(gb);
      ctx.strokeStyle = 'rgba(19,29,67,0.5)'; ctx.lineWidth = 31;
      ctx.beginPath(); ctx.moveTo(shu, shv); ctx.lineTo(elu, elv); ctx.lineTo(wru, wrv); ctx.stroke();
      ctx.strokeStyle = r.shirt; ctx.lineWidth = 27;
      ctx.beginPath(); ctx.moveTo(shu, shv); ctx.lineTo(elu, elv); ctx.lineTo(wru, wrv); ctx.stroke();
      ctx.fillStyle = C.navy; ctx.beginPath(); ctx.arc(wru, wrv, 12, 0, 7); ctx.fill();
      // neck and head (looking down at the tray); the nod is on approval
      ctx.fillRect(-9, -216, 22, 34);
      ctx.save(); ctx.translate(-bob * 0.6, bob);
      ctx.beginPath(); ctx.arc(-2, -238, 32, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(-32, -230, 7, 0, 7); ctx.fill();               // nose
      for (const [hx, hy, hr] of HAIR[r.hair]) { ctx.beginPath(); ctx.arc(hx, hy - 40, hr, 0, 7); ctx.fill(); }
      ctx.restore();
      // top
      ctx.fillStyle = r.shirt;
      rr(-46, -194, 94, 182, 40); ctx.fill();
      ctx.fillRect(-46, -80, 94, 68);
      ctx.restore();

      // near arm, in scene coordinates: shoulder and elbow ride the body (lean, bob, facing); the hand stays
      // under the tray, so the tray stays level whatever the body does. Running right, it reaches back for it.
      const cl = Math.cos(lean), sn = Math.sin(lean);
      const shL = s > 0 ? [-16, -158] : [-6, -158], elL = s > 0 ? [-22, -70] : [16, -66];
      const shx = x + s * (shL[0] * cl - shL[1] * sn), shy = hipY + shL[0] * sn + shL[1] * cl;
      const elx = x + s * (elL[0] * cl - elL[1] * sn), ely = hipY + elL[0] * sn + elL[1] * cl;
      const wrx = tr.cx + 34, wry = ty + TRAY.plate + 10;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(19,29,67,0.5)'; ctx.lineWidth = 33;
      ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(elx, ely); ctx.lineTo(wrx, wry); ctx.stroke();
      ctx.strokeStyle = r.shirt; ctx.lineWidth = 29;
      ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(elx, ely); ctx.lineTo(wrx, wry); ctx.stroke();
    }
    function drawTray(r) {
      const tr = r.tray;
      ctx.fillStyle = C.navy;
      rr(tr.cx - TRAY.w / 2, tr.y, TRAY.w, TRAY.plate, 4); ctx.fill();
      rr(tr.cx - TRAY.w / 2, tr.y + TRAY.plate - TRAY.lipH, TRAY.lipW, TRAY.lipH, 4); ctx.fill();
      rr(tr.cx + TRAY.w / 2 - TRAY.lipW, tr.y + TRAY.plate - TRAY.lipH, TRAY.lipW, TRAY.lipH, 4); ctx.fill();
      // the hand under the tray
      ctx.beginPath(); ctx.ellipse(tr.cx + 14, tr.y + TRAY.plate + 9, 18, 11, 0, 0, 7); ctx.fill();
    }

    function drawTick(x, y, s, color) {
      ctx.strokeStyle = color; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x - s * 0.45, y); ctx.lineTo(x - s * 0.1, y + s * 0.35); ctx.lineTo(x + s * 0.5, y - s * 0.4); ctx.stroke();
    }
    function drawBrick(k) {
      const b = k.body, S = O.brickW / 88, hw = b.hx / S, hh = b.hy / S;   // drawn in the original 88 x 32 units, scaled
      let alpha = k.fade >= 0 ? 1 - ease(clamp(k.fade, 0, 1)) : 1;
      // an approved brick grows (drawing only, not its body) so "LGTM" reads from the back of the room
      const pop = k.lgtm >= 0 ? 1 + 0.45 * ease(Math.min(1, k.lgtm / 0.18)) : 1;
      let x = b.x, y = b.y, rot = b.rot;
      if (k.flying) {   // round 4e: up and away, accelerating, faint by the top of the scene
        const f = clamp(k.fade, 0, 1);
        y = k.fy - (k.fy + 60) * f * f;
        rot = k.frot * (1 - ease(Math.min(1, f * 3)));
        alpha = 1 - 0.85 * f;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y); ctx.rotate(rot); ctx.scale(pop * S, pop * S);
      if (Math.cos(rot) < -0.05) ctx.rotate(Math.PI); // a box is symmetric: keep its label the right way up
      const approved = k.lgtm >= 0;
      rr(-hw, -hh, hw * 2, hh * 2, 6);
      ctx.fillStyle = approved ? C.successSoft : k.fill; ctx.fill();
      ctx.lineWidth = approved ? 3 : 2;
      ctx.strokeStyle = approved ? C.success : (k.owner ? C.navy : 'rgba(19,29,67,0.45)'); ctx.stroke();
      if (approved) {
        ctx.fillStyle = C.success; ctx.font = '800 21px Manrope, Arial, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText('LGTM').width, total = tw + 6 + 17;
        ctx.fillText('LGTM', -total / 2, 1.5);
        drawTick(-total / 2 + tw + 6 + 8, 0, 17, C.success);
      } else {
        ctx.fillStyle = 'rgba(19,29,67,0.75)'; ctx.font = '800 15px Manrope, Arial, sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText('PR', -hw + 10, 1);
        if (k.owner) {
          // two-second review ring
          const cx = 16, rad = 12;
          ctx.lineWidth = 5.5; ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(19,29,67,0.15)'; ctx.beginPath(); ctx.arc(cx, 0, rad, 0, 7); ctx.stroke();
          ctx.strokeStyle = C.cobalt; ctx.beginPath(); ctx.arc(cx, 0, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k.progress); ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(19,29,67,0.22)';
          rr(-hw + 40, -7, 42, 5, 2.5); ctx.fill();
          rr(-hw + 40, 3, 28, 5, 2.5); ctx.fill();
        }
      }
      ctx.restore();
    }

    function draw() {
      const { s, ox, oy, dpr } = view;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, view.w, view.h);
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
      for (const r of reviewers) drawReviewer(r);
      drawCannon();
      drawDeveloper();
      drawSignal();
      for (const r of reviewers) drawTray(r);
      for (const k of bricks) if (!k.owner && !k.flying) drawBrick(k);
      for (const k of bricks) if (k.owner) drawBrick(k);
      for (const k of bricks) if (k.flying) drawBrick(k);   // round 4e: LGTMs fly over everything
      if (pointerIn && O.showAim) {
        ctx.strokeStyle = 'rgba(19,29,67,0.3)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(aimTarget.x, aimTarget.y, 14, 0, 7); ctx.stroke();
      }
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
      view.s = Math.min(view.w / W, view.h / H);
      view.ox = (view.w - W * view.s) / 2; view.oy = (view.h - H * view.s) / 2;
      if (!running && world) draw();
    }

    // ---------- input ----------
    function toScene(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left - view.ox) / view.s, y: (e.clientY - r.top - view.oy) / view.s };
    }
    function onMove(e) {
      const p = toScene(e);
      pointer = p;
      pointerIn = p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
    }
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onMove);
    canvas.addEventListener('pointerleave', () => { pointerIn = false; });
    canvas.addEventListener('click', () => { reset(); });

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
    if (document.fonts && document.fonts.load) document.fonts.load('800 20px Manrope').catch(() => {});
    if (O.autostart) start(); else draw();

    const api = {
      reset, start, stop,
      pause() { paused = true; }, play() { paused = false; start(); },
      show() { reset(); paused = false; start(); },
      set(k, v) { O[k] = v; },
      get stats() { return Object.assign({ bricks: bricks.length, bodies: world.bodies.length, contacts: world.arbiters.size, theta, reviewerX: rev.x, reviewerVx: rev.vx, reviewerGoal: rev.goal }, stats); },
      _debug: { get bricks() { return bricks; }, get reviewers() { return reviewers; }, get reviewer() { return rev; }, get tray() { return tray; }, get world() { return world; }, fire },
    };
    return api;
  }

  global.SlopCannon = { mount };
})(window);

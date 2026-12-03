/* Tiny 2D rigid-box physics for the slop cannon.
   A plain-JS port of the core of Box2D-Lite (Erin Catto, zlib licence): oriented boxes, SAT + edge clipping
   for two-point contacts, sequential impulses with warm starting, Coulomb friction. Units are scene pixels. */
(function (global) {
  'use strict';

  const SLOP = 0.6;      // allowed penetration (px) before position correction kicks in
  const BIAS = 0.2;      // Baumgarte factor

  class Body {
    constructor(w, h, mass) {
      this.id = 0;
      this.x = 0; this.y = 0; this.rot = 0;
      this.vx = 0; this.vy = 0; this.av = 0;
      this.hx = w / 2; this.hy = h / 2;
      this.friction = 0.6;
      this.setMass(mass);
      this.minX = 0; this.maxX = 0; this.minY = 0; this.maxY = 0;
      this.data = null;
    }
    setMass(m) {
      if (isFinite(m) && m > 0) {
        this.invMass = 1 / m;
        const w = this.hx * 2, h = this.hy * 2;
        this.invI = 1 / (m * (w * w + h * h) / 12);
      } else { this.invMass = 0; this.invI = 0; }
    }
    get isStatic() { return this.invMass === 0; }
    speed() { return Math.hypot(this.vx, this.vy); }
  }

  // ---- collision: box vs box (Box2D-Lite Collide) ----
  function clipSegment(vIn, nx, ny, offset, clipEdge) {
    const v0 = vIn[0], v1 = vIn[1];
    const d0 = nx * v0.x + ny * v0.y - offset;
    const d1 = nx * v1.x + ny * v1.y - offset;
    const out = [];
    if (d0 <= 0) out.push(v0);
    if (d1 <= 0) out.push(v1);
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1);
      const src = d0 > 0 ? v0 : v1;
      const v = { x: v0.x + t * (v1.x - v0.x), y: v0.y + t * (v1.y - v0.y), i1: src.i1, o1: src.o1, i2: src.i2, o2: src.o2 };
      if (d0 > 0) { v.i1 = clipEdge; v.i2 = 0; } else { v.o1 = clipEdge; v.o2 = 0; }
      out.push(v);
    }
    return out;
  }

  function incidentEdge(hx, hy, px, py, c, s, nx, ny) {
    // normal is from the reference box; bring it into the incident box's frame and flip it
    const lx = -(c * nx + s * ny), ly = -(-s * nx + c * ny);
    let a, b;
    if (Math.abs(lx) > Math.abs(ly)) {
      if (lx > 0) { a = { x: hx, y: -hy, i1: 0, o1: 0, i2: 3, o2: 4 }; b = { x: hx, y: hy, i1: 0, o1: 0, i2: 4, o2: 1 }; }
      else { a = { x: -hx, y: hy, i1: 0, o1: 0, i2: 1, o2: 2 }; b = { x: -hx, y: -hy, i1: 0, o1: 0, i2: 2, o2: 3 }; }
    } else {
      if (ly > 0) { a = { x: hx, y: hy, i1: 0, o1: 0, i2: 4, o2: 1 }; b = { x: -hx, y: hy, i1: 0, o1: 0, i2: 1, o2: 2 }; }
      else { a = { x: -hx, y: -hy, i1: 0, o1: 0, i2: 2, o2: 3 }; b = { x: hx, y: -hy, i1: 0, o1: 0, i2: 3, o2: 4 }; }
    }
    for (const v of [a, b]) { const x = v.x, y = v.y; v.x = px + c * x - s * y; v.y = py + s * x + c * y; }
    return [a, b];
  }

  // Returns an array of 0-2 contacts. Normal points from A to B.
  function collide(A, B) {
    const hAx = A.hx, hAy = A.hy, hBx = B.hx, hBy = B.hy;
    const cA = Math.cos(A.rot), sA = Math.sin(A.rot), cB = Math.cos(B.rot), sB = Math.sin(B.rot);
    const dpx = B.x - A.x, dpy = B.y - A.y;
    const dAx = cA * dpx + sA * dpy, dAy = -sA * dpx + cA * dpy;
    const dBx = cB * dpx + sB * dpy, dBy = -sB * dpx + cB * dpy;
    const c11 = cA * cB + sA * sB, c21 = -sA * cB + cA * sB;
    const c12 = -cA * sB + sA * cB, c22 = sA * sB + cA * cB;
    const a11 = Math.abs(c11), a21 = Math.abs(c21), a12 = Math.abs(c12), a22 = Math.abs(c22);

    const faceAx = Math.abs(dAx) - hAx - (a11 * hBx + a12 * hBy);
    const faceAy = Math.abs(dAy) - hAy - (a21 * hBx + a22 * hBy);
    if (faceAx > 0 || faceAy > 0) return null;
    const faceBx = Math.abs(dBx) - (a11 * hAx + a21 * hAy) - hBx;
    const faceBy = Math.abs(dBy) - (a12 * hAx + a22 * hAy) - hBy;
    if (faceBx > 0 || faceBy > 0) return null;

    const relTol = 0.95, absTol = 0.01;
    let axis = 0, sep = faceAx;
    let nx = dAx > 0 ? cA : -cA, ny = dAx > 0 ? sA : -sA;
    if (faceAy > relTol * sep + absTol * hAy) { axis = 1; sep = faceAy; nx = dAy > 0 ? -sA : sA; ny = dAy > 0 ? cA : -cA; }
    if (faceBx > relTol * sep + absTol * hBx) { axis = 2; sep = faceBx; nx = dBx > 0 ? cB : -cB; ny = dBx > 0 ? sB : -sB; }
    if (faceBy > relTol * sep + absTol * hBy) { axis = 3; sep = faceBy; nx = dBy > 0 ? -sB : sB; ny = dBy > 0 ? cB : -cB; }

    let fnx, fny, front, snx, sny, negSide, posSide, negEdge, posEdge, inc;
    if (axis === 0) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAx;
      snx = -sA; sny = cA; const side = A.x * snx + A.y * sny;
      negSide = -side + hAy; posSide = side + hAy; negEdge = 3; posEdge = 1;
      inc = incidentEdge(hBx, hBy, B.x, B.y, cB, sB, fnx, fny);
    } else if (axis === 1) {
      fnx = nx; fny = ny; front = A.x * fnx + A.y * fny + hAy;
      snx = cA; sny = sA; const side = A.x * snx + A.y * sny;
      negSide = -side + hAx; posSide = side + hAx; negEdge = 2; posEdge = 4;
      inc = incidentEdge(hBx, hBy, B.x, B.y, cB, sB, fnx, fny);
    } else if (axis === 2) {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBx;
      snx = -sB; sny = cB; const side = B.x * snx + B.y * sny;
      negSide = -side + hBy; posSide = side + hBy; negEdge = 3; posEdge = 1;
      inc = incidentEdge(hAx, hAy, A.x, A.y, cA, sA, fnx, fny);
    } else {
      fnx = -nx; fny = -ny; front = B.x * fnx + B.y * fny + hBy;
      snx = cB; sny = sB; const side = B.x * snx + B.y * sny;
      negSide = -side + hBx; posSide = side + hBx; negEdge = 2; posEdge = 4;
      inc = incidentEdge(hAx, hAy, A.x, A.y, cA, sA, fnx, fny);
    }

    const cp1 = clipSegment(inc, -snx, -sny, negSide, negEdge);
    if (cp1.length < 2) return null;
    const cp2 = clipSegment(cp1, snx, sny, posSide, posEdge);
    if (cp2.length < 2) return null;

    const out = [];
    for (let i = 0; i < 2; i++) {
      const v = cp2[i];
      const s = fnx * v.x + fny * v.y - front;
      if (s <= 0) {
        let i1 = v.i1, o1 = v.o1, i2 = v.i2, o2 = v.o2;
        if (axis >= 2) { const t = i1; i1 = i2; i2 = t; const u = o1; o1 = o2; o2 = u; }
        out.push({ sep: s, nx, ny, px: v.x - s * fnx, py: v.y - s * fny, key: i1 | (o1 << 3) | (i2 << 6) | (o2 << 9), Pn: 0, Pt: 0 });
      }
    }
    return out.length ? out : null;
  }

  class Arbiter {
    constructor(b1, b2) {
      this.b1 = b1; this.b2 = b2; this.contacts = [];
      this.friction = Math.sqrt(b1.friction * b2.friction);
    }
    update(next) {
      for (const c of next) {
        for (const o of this.contacts) if (o.key === c.key) { c.Pn = o.Pn; c.Pt = o.Pt; break; }
      }
      this.contacts = next;
    }
    preStep(invDt) {
      const b1 = this.b1, b2 = this.b2;
      for (const c of this.contacts) {
        const r1x = c.px - b1.x, r1y = c.py - b1.y, r2x = c.px - b2.x, r2y = c.py - b2.y;
        c.r1x = r1x; c.r1y = r1y; c.r2x = r2x; c.r2y = r2y;
        const nx = c.nx, ny = c.ny, tx = ny, ty = -nx;
        const rn1 = r1x * nx + r1y * ny, rn2 = r2x * nx + r2y * ny;
        const kN = b1.invMass + b2.invMass + b1.invI * (r1x * r1x + r1y * r1y - rn1 * rn1) + b2.invI * (r2x * r2x + r2y * r2y - rn2 * rn2);
        c.mN = 1 / kN;
        const rt1 = r1x * tx + r1y * ty, rt2 = r2x * tx + r2y * ty;
        const kT = b1.invMass + b2.invMass + b1.invI * (r1x * r1x + r1y * r1y - rt1 * rt1) + b2.invI * (r2x * r2x + r2y * r2y - rt2 * rt2);
        c.mT = 1 / kT;
        c.bias = -BIAS * invDt * Math.min(0, c.sep + SLOP);
        // warm start
        const Px = c.Pn * nx + c.Pt * tx, Py = c.Pn * ny + c.Pt * ty;
        b1.vx -= b1.invMass * Px; b1.vy -= b1.invMass * Py; b1.av -= b1.invI * (r1x * Py - r1y * Px);
        b2.vx += b2.invMass * Px; b2.vy += b2.invMass * Py; b2.av += b2.invI * (r2x * Py - r2y * Px);
      }
    }
    applyImpulse() {
      const b1 = this.b1, b2 = this.b2;
      for (const c of this.contacts) {
        const r1x = c.r1x, r1y = c.r1y, r2x = c.r2x, r2y = c.r2y, nx = c.nx, ny = c.ny;
        let dvx = b2.vx - b2.av * r2y - b1.vx + b1.av * r1y;
        let dvy = b2.vy + b2.av * r2x - b1.vy - b1.av * r1x;
        const vn = dvx * nx + dvy * ny;
        let dPn = c.mN * (-vn + c.bias);
        const Pn0 = c.Pn; c.Pn = Math.max(Pn0 + dPn, 0); dPn = c.Pn - Pn0;
        let Px = dPn * nx, Py = dPn * ny;
        b1.vx -= b1.invMass * Px; b1.vy -= b1.invMass * Py; b1.av -= b1.invI * (r1x * Py - r1y * Px);
        b2.vx += b2.invMass * Px; b2.vy += b2.invMass * Py; b2.av += b2.invI * (r2x * Py - r2y * Px);

        dvx = b2.vx - b2.av * r2y - b1.vx + b1.av * r1y;
        dvy = b2.vy + b2.av * r2x - b1.vy - b1.av * r1x;
        const tx = ny, ty = -nx;
        const vt = dvx * tx + dvy * ty;
        let dPt = c.mT * -vt;
        const maxPt = this.friction * c.Pn;
        const Pt0 = c.Pt; c.Pt = Math.max(-maxPt, Math.min(Pt0 + dPt, maxPt)); dPt = c.Pt - Pt0;
        Px = dPt * tx; Py = dPt * ty;
        b1.vx -= b1.invMass * Px; b1.vy -= b1.invMass * Py; b1.av -= b1.invI * (r1x * Py - r1y * Px);
        b2.vx += b2.invMass * Px; b2.vy += b2.invMass * Py; b2.av += b2.invI * (r2x * Py - r2y * Px);
      }
    }
  }

  class World {
    constructor(opts) {
      opts = opts || {};
      this.gravity = opts.gravity || 2000;
      this.iterations = opts.iterations || 10;
      this.linearDamping = opts.linearDamping == null ? 0.05 : opts.linearDamping;
      this.angularDamping = opts.angularDamping == null ? 0.4 : opts.angularDamping;
      this.maxAngular = 28;
      this.bodies = [];
      this.arbiters = new Map();
      this.nextId = 1;
    }
    add(b) { b.id = this.nextId++; this.bodies.push(b); return b; }
    remove(b) {
      const i = this.bodies.indexOf(b);
      if (i >= 0) this.bodies.splice(i, 1);
      for (const [k, a] of this.arbiters) if (a.b1 === b || a.b2 === b) this.arbiters.delete(k);
    }
    clear() { this.bodies.length = 0; this.arbiters.clear(); }

    broadphase() {
      const bs = this.bodies;
      for (const b of bs) {
        const c = Math.abs(Math.cos(b.rot)), s = Math.abs(Math.sin(b.rot));
        const ex = b.hx * c + b.hy * s + 1, ey = b.hx * s + b.hy * c + 1;
        b.minX = b.x - ex; b.maxX = b.x + ex; b.minY = b.y - ey; b.maxY = b.y + ey;
      }
      const sorted = bs.slice().sort((a, b) => a.minX - b.minX);
      const next = new Map();
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          if (b.minX > a.maxX) break;
          if (b.minY > a.maxY || b.maxY < a.minY) continue;
          if (a.invMass === 0 && b.invMass === 0) continue;
          const b1 = a.id < b.id ? a : b, b2 = a.id < b.id ? b : a;
          const contacts = collide(b1, b2);
          if (!contacts) continue;
          const key = b1.id * 1048576 + b2.id;
          let arb = this.arbiters.get(key);
          if (arb) arb.update(contacts); else { arb = new Arbiter(b1, b2); arb.contacts = contacts; }
          next.set(key, arb);
        }
      }
      this.arbiters = next;
    }

    step(dt) {
      const invDt = dt > 0 ? 1 / dt : 0;
      this.broadphase();
      const ld = 1 / (1 + dt * this.linearDamping), ad = 1 / (1 + dt * this.angularDamping);
      for (const b of this.bodies) {
        if (b.invMass === 0) continue;
        b.vy += this.gravity * dt;
        b.vx *= ld; b.vy *= ld; b.av *= ad;
      }
      for (const a of this.arbiters.values()) a.preStep(invDt);
      for (let i = 0; i < this.iterations; i++) for (const a of this.arbiters.values()) a.applyImpulse();
      const m = this.maxAngular;
      for (const b of this.bodies) {
        if (b.invMass === 0) continue;
        if (b.av > m) b.av = m; else if (b.av < -m) b.av = -m;
        b.x += dt * b.vx; b.y += dt * b.vy; b.rot += dt * b.av;
      }
    }
  }

  global.SlopPhysics = { Body, World, collide };
})(window);

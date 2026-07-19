// Small math/geometry helpers shared by every module.
const TAU = Math.PI * 2;

const U = {
  clamp(v, a, b) { return v < a ? a : v > b ? b : v; },
  lerp(a, b, t) { return a + (b - a) * t; },
  // frame-rate independent exponential approach
  damp(a, b, rate, dt) { return U.lerp(a, b, 1 - Math.exp(-rate * dt)); },
  dist(x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); },
  dist2(x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; },
  angTo(x1, y1, x2, y2) { return Math.atan2(y2 - y1, x2 - x1); },
  // shortest-arc angle interpolation (ghost aim smoothing)
  angLerp(a, b, t) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return a + d * t;
  },
  rand(a, b) { return a + Math.random() * (b - a); },
  randi(a, b) { return Math.floor(U.rand(a, b + 1)); },
  pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; },
  chance(p) { return Math.random() < p; },
  easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); },
  easeInCubic(t) { return t * t * t; },

  // deterministic RNG for level generation
  mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  pointInRect(px, py, rx, ry, rw, rh) {
    return px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;
  },

  // push a circle out of an axis-aligned rect; returns [x, y] corrected
  circleRectResolve(cx, cy, r, rx, ry, rw, rh) {
    const nx = U.clamp(cx, rx, rx + rw);
    const ny = U.clamp(cy, ry, ry + rh);
    let dx = cx - nx, dy = cy - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return null;
    if (d2 === 0) { // center inside rect: push out the nearest face
      const left = cx - rx, right = rx + rw - cx, top = cy - ry, bot = ry + rh - cy;
      const m = Math.min(left, right, top, bot);
      if (m === left) return [rx - r, cy];
      if (m === right) return [rx + rw + r, cy];
      if (m === top) return [cx, ry - r];
      return [cx, ry + rh + r];
    }
    const d = Math.sqrt(d2);
    return [nx + (dx / d) * r, ny + (dy / d) * r];
  },

  circleCircleResolve(cx, cy, r, ox, oy, or) {
    const dx = cx - ox, dy = cy - oy;
    const d2 = dx * dx + dy * dy, rr = r + or;
    if (d2 >= rr * rr) return null;
    const d = Math.sqrt(d2) || 0.001;
    return [ox + (dx / d) * rr, oy + (dy / d) * rr];
  },
};

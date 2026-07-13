// Arena: a walled border-town plaza. Obstacles are rects (crates, stalls,
// buildings) and circles (barrels, cacti, fountain). Crates and barrels are
// destructible; barrels explode. The ground (tiles + permanent decals like
// blood pools and scorch marks) is pre-rendered to an offscreen canvas.
const Level = {
  W: CFG.WORLD_W, H: CFG.WORLD_H,
  obstacles: [],   // {id, type:'rect'|'circle', x,y,w,h | x,y,r, kind, hp, maxHp, alive, destructible}
  gates: [],       // enemy spawn points just inside the walls
  ground: null,    // offscreen canvas
  groundCtx: null,

  build() {
    const rng = U.mulberry32(20260707);
    const obs = [];
    let id = 0;
    const rect = (x, y, w, h, kind, hp = 0) => obs.push({
      id: id++, type: 'rect', x, y, w, h, kind, hp, maxHp: hp,
      alive: true, destructible: hp > 0,
    });
    const circ = (x, y, r, kind, hp = 0) => obs.push({
      id: id++, type: 'circle', x, y, r, kind, hp, maxHp: hp,
      alive: true, destructible: hp > 0,
    });

    const W = this.W, H = this.H, WALL = 26;
    // perimeter adobe walls with gate gaps (gates listed separately below)
    const gapW = 120;
    const gapsTop = [W * 0.28, W * 0.72], gapsBot = [W * 0.5];
    const gapsLeft = [H * 0.45], gapsRight = [H * 0.45];
    this.addWallRun(rect, 0, 0, W, WALL, gapsTop, gapW, true);        // top
    this.addWallRun(rect, 0, H - WALL, W, WALL, gapsBot, gapW, true); // bottom
    this.addWallRun(rect, 0, 0, H, WALL, gapsLeft, gapW, false);      // left
    this.addWallRun(rect, W - WALL, 0, H, WALL, gapsRight, gapW, false); // right

    this.gates = [
      { x: gapsTop[0], y: WALL + 30 }, { x: gapsTop[1], y: WALL + 30 },
      { x: gapsBot[0], y: H - WALL - 30 },
      { x: WALL + 30, y: gapsLeft[0] }, { x: W - WALL - 30, y: gapsRight[0] },
    ];

    // central fountain
    circ(W / 2, H / 2, 62, 'fountain');

    // market stalls ringing the plaza (solid rects with awnings)
    const stalls = [
      [W / 2 - 260, H / 2 - 240, 130, 64], [W / 2 + 130, H / 2 - 240, 130, 64],
      [W / 2 - 260, H / 2 + 180, 130, 64], [W / 2 + 130, H / 2 + 180, 130, 64],
    ];
    for (const [x, y, w, h] of stalls) rect(x, y, w, h, 'stall');

    // corner buildings (chunky, push play toward the middle)
    rect(WALL, WALL, 220, 160, 'building');
    rect(W - WALL - 220, WALL, 220, 160, 'building');
    rect(WALL, H - WALL - 160, 220, 160, 'building');
    rect(W - WALL - 220, H - WALL - 160, 220, 160, 'building');

    // scattered crates + explosive barrels + cacti, keeping clearances
    const tooClose = (x, y, r) => {
      if (U.dist(x, y, W / 2, H / 2) < 62 + r + 60) return true;
      for (const o of obs) {
        if (o.type === 'rect') {
          const nx = U.clamp(x, o.x, o.x + o.w), ny = U.clamp(y, o.y, o.y + o.h);
          if (U.dist(x, y, nx, ny) < r + 46) return true;
        } else if (U.dist(x, y, o.x, o.y) < o.r + r + 46) return true;
      }
      return false;
    };
    let placed = 0, guard = 0;
    while (placed < 14 && guard++ < 400) {
      const x = 90 + rng() * (W - 180), y = 90 + rng() * (H - 180);
      if (tooClose(x, y, 26)) continue;
      const roll = rng();
      if (roll < 0.5) rect(x - 20, y - 20, 40, 40, 'crate', 60);
      else if (roll < 0.75) circ(x, y, 15, 'barrel', 1);
      else circ(x, y, 11, 'cactus');
      placed++;
    }

    this.obstacles = obs;
    this.renderGround();
  },

  addWallRun(rect, x, y, len, thick, gaps, gapW, horizontal) {
    let cursor = 0;
    const spans = [];
    const sorted = [...gaps].sort((a, b) => a - b);
    for (const g of sorted) { spans.push([cursor, g - gapW / 2]); cursor = g + gapW / 2; }
    spans.push([cursor, len]);
    for (const [a, b] of spans) {
      if (b - a < 8) continue;
      if (horizontal) rect(x + a, y, b - a, thick, 'wall');
      else rect(x, y + a, thick, b - a, 'wall');
    }
  },

  // ---------- queries ----------
  solidAt(x, y, r = 0) {
    for (const o of this.obstacles) {
      if (!o.alive) continue;
      if (o.type === 'rect') {
        if (x > o.x - r && x < o.x + o.w + r && y > o.y - r && y < o.y + o.h + r) return o;
      } else if (U.dist2(x, y, o.x, o.y) < (o.r + r) * (o.r + r)) return o;
    }
    return null;
  },

  // resolve a circle against every obstacle + world bounds; returns [x, y]
  collideCircle(x, y, r) {
    for (const o of this.obstacles) {
      if (!o.alive) continue;
      let res = null;
      if (o.type === 'rect') res = U.circleRectResolve(x, y, r, o.x, o.y, o.w, o.h);
      else res = U.circleCircleResolve(x, y, r, o.x, o.y, o.r);
      if (res) { x = res[0]; y = res[1]; }
    }
    x = U.clamp(x, r + 4, this.W - r - 4);
    y = U.clamp(y, r + 4, this.H - r - 4);
    return [x, y];
  },

  // sampled line-of-sight (12px steps) — good enough at this scale
  hasLOS(x1, y1, x2, y2) {
    const d = U.dist(x1, y1, x2, y2);
    const steps = Math.ceil(d / 12);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const o = this.solidAt(U.lerp(x1, x2, t), U.lerp(y1, y2, t));
      if (o && o.kind !== 'cactus' && o.kind !== 'barrel') return false;
    }
    return true;
  },

  // ---------- ground rendering ----------
  renderGround() {
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');
    const T = CFG.TILE, rng = U.mulberry32(99);
    for (let ty = 0; ty < this.H / T; ty++) {
      for (let tx = 0; tx < this.W / T; tx++) {
        g.fillStyle = (tx + ty) % 2 === 0 ? CFG.C.sandA : CFG.C.sandB;
        g.fillRect(tx * T, ty * T, T, T);
        // speckle
        g.fillStyle = 'rgba(0,0,0,0.05)';
        for (let i = 0; i < 4; i++) {
          g.fillRect(tx * T + rng() * T, ty * T + rng() * T, 2 + rng() * 3, 2 + rng() * 2);
        }
      }
    }
    // faint tile seams
    g.strokeStyle = 'rgba(120,80,40,0.18)';
    g.lineWidth = 1;
    for (let x = 0; x <= this.W; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, this.H); g.stroke(); }
    for (let y = 0; y <= this.H; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(this.W, y); g.stroke(); }
    // sun-bleached patches
    for (let i = 0; i < 26; i++) {
      const x = rng() * this.W, y = rng() * this.H, r = 40 + rng() * 120;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,235,190,0.13)');
      grad.addColorStop(1, 'rgba(255,235,190,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    // plaza ring around the fountain
    g.strokeStyle = 'rgba(140,80,40,0.35)';
    g.lineWidth = 10;
    g.beginPath(); g.arc(this.W / 2, this.H / 2, 110, 0, TAU); g.stroke();
    g.lineWidth = 3;
    g.beginPath(); g.arc(this.W / 2, this.H / 2, 132, 0, TAU); g.stroke();
    this.ground = c;
    this.groundCtx = g;
  },

  // permanent stains: blood pools, scorch marks, bullet chips
  stampBlood(x, y, big = false) {
    const g = this.groundCtx;
    g.save();
    g.translate(x, y);
    g.rotate(Math.random() * TAU);
    g.fillStyle = big ? 'rgba(120,20,20,0.55)' : 'rgba(130,25,25,0.4)';
    const n = big ? 7 : 4;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, d = Math.random() * (big ? 22 : 12);
      g.beginPath();
      g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 4 + Math.random() * (big ? 12 : 7), 3 + Math.random() * 6, a, 0, TAU);
      g.fill();
    }
    g.restore();
  },

  stampScorch(x, y, r) {
    const g = this.groundCtx;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(20,12,8,0.7)');
    grad.addColorStop(0.6, 'rgba(30,18,10,0.4)');
    grad.addColorStop(1, 'rgba(30,18,10,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  },

  stampChip(x, y) {
    const g = this.groundCtx;
    g.fillStyle = 'rgba(60,40,25,0.5)';
    g.fillRect(x - 1.5, y - 1.5, 3, 3);
  },
};

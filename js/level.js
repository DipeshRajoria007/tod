// Arenas. Obstacles are rects (crates, stalls, buildings) and circles
// (barrels, cacti, fountains, rocks). Crates and barrels are destructible;
// barrels explode. The ground (tiles + permanent decals like blood pools and
// scorch marks) is pre-rendered to an offscreen canvas.
//
// Maps live in Level.MAPS. LAN determinism rules for every map builder:
// only use the seeded rng handed to build() — never Math.random()/Date — and
// never branch on non-seeded state. All clients must produce the identical
// obstacle list in the identical order, because multiplayer syncs obstacle
// damage by sequential id (MP.onObst).
const Level = {
  W: CFG.WORLD_W, H: CFG.WORLD_H,
  obstacles: [],   // {id, type:'rect'|'circle', x,y,w,h | x,y,r, kind, hp, maxHp, alive, destructible}
  gates: [],       // wave spawn points just inside the walls
  ground: null,    // offscreen canvas
  groundCtx: null,
  mapKey: 'plaza',
  _mod: { speedMul: 1, diveCdMul: 1, night: false },

  MAP_KEYS: ['plaza', 'powder', 'alleys', 'bullring', 'night'], // stepper order (UI only)

  mapDef() { return this.MAPS[this.mapKey] || this.MAPS.plaza; },
  mod() { return this._mod; },

  build(key) {
    if (key) this.mapKey = this.MAPS[key] ? key : 'plaza';
    const def = this.mapDef();
    const rng = U.mulberry32(def.seed);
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
    // perimeter adobe walls with per-map gate gaps
    const gp = def.gaps;
    this.addWallRun(rect, 0, 0, W, WALL, gp.top.map((f) => W * f), gp.gapW, true);
    this.addWallRun(rect, 0, H - WALL, W, WALL, gp.bot.map((f) => W * f), gp.gapW, true);
    this.addWallRun(rect, 0, 0, H, WALL, gp.left.map((f) => H * f), gp.gapW, false);
    this.addWallRun(rect, W - WALL, 0, H, WALL, gp.right.map((f) => H * f), gp.gapW, false);

    def.build({
      rect, circ, rng, obs, W, H, WALL,
      wallRun: (x, y, len, thick, gaps, gapW, horizontal) =>
        this.addWallRun(rect, x, y, len, thick, gaps, gapW, horizontal),
    });

    this.gates = def.gates(W, H).map(([x, y]) => ({ x, y }));
    this._mod = Object.assign({ speedMul: 1, diveCdMul: 1, night: false }, def.mod);
    this.obstacles = obs;
    this.renderGround(def);
  },

  // clearance test shared by the scatter passes: away from every placed
  // obstacle, optionally away from a central feature
  _tooClose(obs, x, y, r, cx = null, cy = null, cr = 0) {
    if (cx != null && U.dist(x, y, cx, cy) < cr + r + 60) return true;
    for (const o of obs) {
      if (o.type === 'rect') {
        const nx = U.clamp(x, o.x, o.x + o.w), ny = U.clamp(y, o.y, o.y + o.h);
        if (U.dist(x, y, nx, ny) < r + 46) return true;
      } else if (U.dist(x, y, o.x, o.y) < o.r + r + 46) return true;
    }
    return false;
  },

  // ============================== MAPS ==============================
  MAPS: {
    plaza: {
      name: 'THE PLAZA',
      desc: 'the border-town classic — balanced cover, open middle',
      seed: 20260707,
      mod: {},
      gaps: { top: [0.28, 0.72], bot: [0.5], left: [0.45], right: [0.45], gapW: 120 },
      gates: (W, H) => [
        [W * 0.28, 56], [W * 0.72, 56], [W * 0.5, H - 56],
        [56, H * 0.45], [W - 56, H * 0.45],
      ],
      // team-ordered for TDM: first half west, second half east
      spawns: [
        [0.28, 56 / 1152], [56 / 1792, 0.45], [0.28, 0.5], [0.5, 1096 / 1152],
        [0.72, 56 / 1152], [1736 / 1792, 0.45], [0.72, 0.5], [0.5, 0.68],
      ],
      pickups: [[0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5], [0.35, 0.26], [0.65, 0.74]],
      ground: {
        decor(g, rng, W, H) { // plaza ring around the fountain
          g.strokeStyle = 'rgba(140,80,40,0.35)';
          g.lineWidth = 10;
          g.beginPath(); g.arc(W / 2, H / 2, 110, 0, TAU); g.stroke();
          g.lineWidth = 3;
          g.beginPath(); g.arc(W / 2, H / 2, 132, 0, TAU); g.stroke();
        },
      },
      build(h) {
        const { rect, circ, rng, obs, W, H, WALL } = h;
        // central fountain
        circ(W / 2, H / 2, 62, 'fountain');
        // market stalls ringing the plaza
        const stalls = [
          [W / 2 - 260, H / 2 - 240, 130, 64], [W / 2 + 130, H / 2 - 240, 130, 64],
          [W / 2 - 260, H / 2 + 180, 130, 64], [W / 2 + 130, H / 2 + 180, 130, 64],
        ];
        for (const [x, y, w, hh] of stalls) rect(x, y, w, hh, 'stall');
        // corner buildings
        rect(WALL, WALL, 220, 160, 'building');
        rect(W - WALL - 220, WALL, 220, 160, 'building');
        rect(WALL, H - WALL - 160, 220, 160, 'building');
        rect(W - WALL - 220, H - WALL - 160, 220, 160, 'building');
        // scattered crates + barrels + cacti
        let placed = 0, guard = 0;
        while (placed < 14 && guard++ < 400) {
          const x = 90 + rng() * (W - 180), y = 90 + rng() * (H - 180);
          if (Level._tooClose(obs, x, y, 26, W / 2, H / 2, 62)) continue;
          const roll = rng();
          if (roll < 0.5) rect(x - 20, y - 20, 40, 40, 'crate', 60);
          else if (roll < 0.75) circ(x, y, 15, 'barrel', 1);
          else circ(x, y, 11, 'cactus');
          placed++;
        }
      },
    },

    powder: {
      name: 'POWDER DEPOT',
      desc: 'barrel stacks and powder trails — one careless shot lights the yard',
      seed: 20260708,
      mod: {},
      gaps: { top: [0.25, 0.75], bot: [0.25, 0.75], left: [0.5], right: [0.5], gapW: 120 },
      gates: (W, H) => [
        [W * 0.25, 56], [W * 0.75, 56], [W * 0.25, H - 56], [W * 0.75, H - 56],
        [56, H * 0.5], [W - 56, H * 0.5],
      ],
      spawns: [
        [56 / 1792, 0.5], [0.25, 56 / 1152], [0.25, 1096 / 1152], [0.13, 0.25],
        [1736 / 1792, 0.5], [0.75, 56 / 1152], [0.75, 1096 / 1152], [0.87, 0.75],
      ],
      pickups: [[0.5, 0.125], [0.5, 0.875], [0.155, 0.5], [0.845, 0.5], [0.375, 0.375], [0.625, 0.625]],
      ground: {
        decor(g, rng, W, H) { // oil stains + cart tracks
          g.fillStyle = 'rgba(30,20,12,0.16)';
          for (let i = 0; i < 14; i++) {
            const x = rng() * W, y = rng() * H, r = 18 + rng() * 40;
            g.beginPath(); g.ellipse(x, y, r, r * 0.6, rng() * TAU, 0, TAU); g.fill();
          }
          g.strokeStyle = 'rgba(90,60,30,0.22)';
          g.lineWidth = 7;
          for (const y of [576 - 30, 576 + 30]) {
            g.beginPath(); g.moveTo(40, y); g.lineTo(W - 40, y); g.stroke();
          }
        },
      },
      build(h) {
        const { rect, circ, rng, obs, W, H, WALL } = h;
        // corner sheds
        rect(WALL, WALL, 190, 130, 'building');
        rect(W - WALL - 190, WALL, 190, 130, 'building');
        rect(WALL, H - WALL - 130, 190, 130, 'building');
        rect(W - WALL - 190, H - WALL - 130, 190, 130, 'building');
        // 8 stack sites (3x3 grid minus center): 2x2 crates + 3 barrels each
        for (const cy of [288, 576, 864]) {
          for (const cx of [448, 896, 1344]) {
            if (cx === 896 && cy === 576) continue;
            rect(cx - 42, cy - 42, 40, 40, 'crate', 60);
            rect(cx + 2, cy - 42, 40, 40, 'crate', 60);
            rect(cx - 42, cy + 2, 40, 40, 'crate', 60);
            rect(cx + 2, cy + 2, 40, 40, 'crate', 60);
            circ(cx - 70, cy, 15, 'barrel', 1);
            circ(cx + 70, cy + 10, 15, 'barrel', 1);
            circ(cx, cy - 70, 15, 'barrel', 1);
          }
        }
        // center barrel diamond (leaves the 120px supply ring clear)
        circ(836, 576, 15, 'barrel', 1);
        circ(956, 576, 15, 'barrel', 1);
        circ(896, 516, 15, 'barrel', 1);
        circ(896, 636, 15, 'barrel', 1);
        // powder trails: 90px spacing chains (explode r115 ignites within ~130)
        for (const x of [590, 680, 770, 1022, 1112, 1202]) circ(x, 576, 15, 'barrel', 1);
        for (const y of [388, 478, 674, 764]) circ(896, y, 15, 'barrel', 1);
        // sparse extra clutter
        let placed = 0, guard = 0;
        while (placed < 8 && guard++ < 400) {
          const x = 90 + rng() * (W - 180), y = 90 + rng() * (H - 180);
          if (Level._tooClose(obs, x, y, 26, W / 2, H / 2, 70)) continue;
          const roll = rng();
          if (roll < 0.45) rect(x - 20, y - 20, 40, 40, 'crate', 60);
          else circ(x, y, 15, 'barrel', 1);
          placed++;
        }
      },
    },

    alleys: {
      name: 'BACK ALLEYS',
      desc: 'a maze of adobe walls — every corner is an ambush',
      seed: 20260709,
      mod: {},
      gaps: { top: [230 / 1792, 1562 / 1792], bot: [0.5], left: [0.5], right: [0.5], gapW: 120 },
      gates: (W, H) => [
        [230, 56], [1562, 56], [W * 0.5, H - 56], [56, H * 0.5], [W - 56, H * 0.5],
      ],
      spawns: [
        [56 / 1792, 0.5], [230 / 1792, 56 / 1152], [230 / 1792, 1096 / 1152], [0.31, 0.25],
        [1736 / 1792, 0.5], [1562 / 1792, 56 / 1152], [1562 / 1792, 1096 / 1152], [0.69, 0.75],
      ],
      pickups: [
        [0.5, 0.347], [0.5, 0.65], [0.31, 0.5], [0.69, 0.5],
        [230 / 1792, 0.25], [1562 / 1792, 0.75],
      ],
      ground: {
        decor(g, rng, W, H) { // worn cobbles
          g.fillStyle = 'rgba(0,0,0,0.06)';
          for (let i = 0; i < 900; i++) {
            const x = rng() * W, y = rng() * H;
            g.beginPath(); g.ellipse(x, y, 5 + rng() * 6, 3 + rng() * 4, rng() * TAU, 0, TAU); g.fill();
          }
        },
      },
      build(h) {
        const { circ, rng, obs, wallRun } = h;
        // interior maze: staggered doors so no lane sees across the map.
        // corridors/doors are >=130px — the boss (r 21) and enemy steering cope.
        wallRun(384, 26, 1100, 26, [64, 550, 1036], 150, false);
        wallRun(709, 26, 1100, 26, [217, 883], 170, false);
        wallRun(1057, 26, 1100, 26, [217, 883], 170, false);
        wallRun(1382, 26, 1100, 26, [64, 550, 1036], 150, false);
        wallRun(26, 330, 1740, 26, [204, 534, 870, 1536], 150, true);
        wallRun(26, 796, 1740, 26, [204, 870, 1206, 1536], 150, true);
        // central courtyard well chokes the mid lane
        circ(896, 576, 30, 'fountain');
        // clutter at intersections
        let placed = 0, guard = 0;
        while (placed < 10 && guard++ < 400) {
          const x = 90 + rng() * (h.W - 180), y = 90 + rng() * (h.H - 180);
          if (Level._tooClose(obs, x, y, 26)) continue;
          const roll = rng();
          if (roll < 0.5) h.rect(x - 20, y - 20, 40, 40, 'crate', 60);
          else if (roll < 0.85) circ(x, y, 11, 'cactus');
          else circ(x, y, 15, 'barrel', 1);
          placed++;
        }
      },
    },

    bullring: {
      name: 'THE BULLRING',
      desc: 'no cover, no mercy — everyone runs 15% faster and dives sooner',
      seed: 20260710,
      mod: { speedMul: 1.15, diveCdMul: 0.6 },
      gaps: { top: [0.5], bot: [0.5], left: [0.5], right: [0.5], gapW: 120 },
      gates: (W, H) => [
        [W * 0.5, 56], [W * 0.5, H - 56], [56, H * 0.5], [W - 56, H * 0.5],
      ],
      spawns: [
        [56 / 1792, 0.5], [0.2, 0.2], [0.2, 0.8], [0.35, 0.5],
        [1736 / 1792, 0.5], [0.8, 0.2], [0.8, 0.8], [0.65, 0.5],
      ],
      pickups: [[0.5, 0.5], [0.5, 0.2], [0.5, 0.8], [0.25, 0.5], [0.75, 0.5], [0.65, 0.65]],
      ground: {
        tileA: '#d9ab6a', tileB: '#d4a562',
        decor(g, rng, W, H) { // raked sand rings + the painted red ring
          g.strokeStyle = 'rgba(140,90,40,0.15)';
          g.lineWidth = 6;
          for (let r = 120; r <= 700; r += 46) {
            g.beginPath(); g.arc(W / 2, H / 2, r, 0, TAU); g.stroke();
          }
          g.strokeStyle = 'rgba(179,60,40,0.5)';
          g.lineWidth = 8;
          g.beginPath(); g.arc(W / 2, H / 2, 240, 0, TAU); g.stroke();
        },
      },
      build(h) {
        const { rect, circ, rng, obs, W, H } = h;
        // rounded corners: four big rocks
        circ(110, 110, 215, 'rock');
        circ(W - 110, 110, 215, 'rock');
        circ(110, H - 110, 215, 'rock');
        circ(W - 110, H - 110, 215, 'rock');
        // the only real cover
        for (const [cx, cy] of [[676, 356], [1116, 356], [676, 796], [1116, 796]]) {
          rect(cx - 20, cy - 20, 40, 40, 'crate', 60);
        }
        circ(446, 396, 15, 'barrel', 1);
        circ(1346, 756, 15, 'barrel', 1);
        // a few cacti near the edges
        let placed = 0, guard = 0;
        while (placed < 4 && guard++ < 200) {
          const x = 140 + rng() * (W - 280), y = 140 + rng() * (H - 280);
          const edge = Math.min(x, W - x, y, H - y) < 320;
          if (!edge || Level._tooClose(obs, x, y, 11, W / 2, H / 2, 130)) continue;
          circ(x, y, 11, 'cactus');
          placed++;
        }
      },
    },

    night: {
      name: 'NIGHT MARKET',
      desc: 'you see only your lantern’s glow — hunt by muzzle flash',
      seed: 20260711,
      mod: { night: true },
      gaps: { top: [0.5], bot: [0.3, 0.7], left: [0.5], right: [0.5], gapW: 120 },
      gates: (W, H) => [
        [W * 0.5, 56], [W * 0.3, H - 56], [W * 0.7, H - 56], [56, H * 0.5], [W - 56, H * 0.5],
      ],
      spawns: [
        [56 / 1792, 0.5], [0.17, 0.17], [0.17, 0.83], [0.42, 0.5],
        [1736 / 1792, 0.5], [0.83, 0.17], [0.83, 0.83], [0.58, 0.5],
      ],
      pickups: [[0.5, 0.36], [0.5, 0.64], [0.245, 0.5], [0.755, 0.5], [0.29, 0.19], [0.71, 0.81]],
      ground: {
        tileA: '#43394f', tileB: '#3d3448', seam: 'rgba(20,15,35,0.35)', bleach: null,
        decor(g, rng, W, H) { // warm lantern pools baked into the ground
          for (let i = 0; i < 18; i++) {
            const x = 100 + rng() * (W - 200), y = 100 + rng() * (H - 200);
            const grad = g.createRadialGradient(x, y, 0, x, y, 90);
            grad.addColorStop(0, 'rgba(255,180,80,0.14)');
            grad.addColorStop(1, 'rgba(255,180,80,0)');
            g.fillStyle = grad;
            g.beginPath(); g.arc(x, y, 90, 0, TAU); g.fill();
          }
        },
      },
      build(h) {
        const { rect, circ, rng, obs } = h;
        // stall rows with 210px lanes; center zone stays open
        for (const x of [300, 620, 940, 1260]) rect(x, 270, 130, 64, 'stall');
        for (const x of [300, 620, 940, 1260]) rect(x, 818, 130, 64, 'stall');
        for (const x of [240, 520, 1142, 1422]) rect(x, 544, 130, 64, 'stall');
        circ(896, 576, 40, 'fountain');
        // market clutter — barrels make lantern-range ambushes spicy
        let placed = 0, guard = 0;
        while (placed < 12 && guard++ < 400) {
          const x = 90 + rng() * (h.W - 180), y = 90 + rng() * (h.H - 180);
          if (Level._tooClose(obs, x, y, 26, 896, 576, 40)) continue;
          const roll = rng();
          if (roll < 0.6) rect(x - 20, y - 20, 40, 40, 'crate', 60);
          else if (roll < 0.8) circ(x, y, 15, 'barrel', 1);
          else circ(x, y, 11, 'cactus');
          placed++;
        }
      },
    },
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
  renderGround(def) {
    const gr = (def && def.ground) || {};
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');
    const T = CFG.TILE, rng = U.mulberry32(99);
    const tileA = gr.tileA || CFG.C.sandA, tileB = gr.tileB || CFG.C.sandB;
    for (let ty = 0; ty < this.H / T; ty++) {
      for (let tx = 0; tx < this.W / T; tx++) {
        g.fillStyle = (tx + ty) % 2 === 0 ? tileA : tileB;
        g.fillRect(tx * T, ty * T, T, T);
        // speckle
        g.fillStyle = 'rgba(0,0,0,0.05)';
        for (let i = 0; i < 4; i++) {
          g.fillRect(tx * T + rng() * T, ty * T + rng() * T, 2 + rng() * 3, 2 + rng() * 2);
        }
      }
    }
    // faint tile seams
    g.strokeStyle = gr.seam || 'rgba(120,80,40,0.18)';
    g.lineWidth = 1;
    for (let x = 0; x <= this.W; x += T) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, this.H); g.stroke(); }
    for (let y = 0; y <= this.H; y += T) { g.beginPath(); g.moveTo(0, y); g.lineTo(this.W, y); g.stroke(); }
    // sun-bleached patches (disabled for night maps via bleach: null)
    if (gr.bleach !== null) {
      for (let i = 0; i < 26; i++) {
        const x = rng() * this.W, y = rng() * this.H, r = 40 + rng() * 120;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, 'rgba(255,235,190,0.13)');
        grad.addColorStop(1, 'rgba(255,235,190,0)');
        g.fillStyle = grad;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
    }
    if (gr.decor) gr.decor(g, rng, this.W, this.H);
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

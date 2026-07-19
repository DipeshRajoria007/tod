// The Rebound: a ring buffer of world snapshots (30/s, ~5s deep). On death
// with a rebound token, time visually rewinds through the buffer and play
// resumes from the oldest snapshot — undoing kills, drops, even exploded
// barrels.
const Rewind = {
  buf: [],
  MAX: 150,          // 150 snapshots @ 30/s = 5s window, refresh-rate independent
  RATE: 1 / 30,
  acc: 0,
  // playback state
  playT: 0, PLAY_TIME: 1.6,

  clear() { this.buf.length = 0; this.acc = 0; },

  capture(rawDt) {
    this.acc += rawDt;
    if (this.acc < this.RATE) return;
    this.acc -= this.RATE;
    this.buf.push(this.snapshot());
    if (this.buf.length > this.MAX) this.buf.shift();
  },

  snapshot() {
    const w = Game.world, p = w.player;
    return {
      player: { ...p, dive: { ...p.dive }, ammo: { ...p.ammo } },
      enemies: w.enemies.filter((e) => e.alive).map((e) => ({ ...e })),
      bullets: w.bullets.map((b) => ({ ...b, tags: { ...b.tags }, hit: null })),
      pickups: w.pickups.map((pk) => ({ ...pk })),
      pinatas: w.pinatas.map((pi) => ({ ...pi })),
      fuses: w.fuses.map((f) => ({ id: f.o.id, t: f.t })),
      obstacles: Level.obstacles.filter((o) => o.destructible)
        .map((o) => ({ id: o.id, hp: o.hp, alive: o.alive })),
      score: Game.score, combo: Game.combo, comboT: Game.comboT,
      waves: {
        n: Waves.n, state: Waves.state, breakT: Waves.breakT,
        queue: [...Waves.queue], spawnT: Waves.spawnT, bannerT: Waves.bannerT,
        bossWave: Waves.bossWave,
      },
    };
  },

  restore(s) {
    const w = Game.world;
    w.player = { ...s.player, dive: { ...s.player.dive }, ammo: { ...s.player.ammo } };
    w.enemies = s.enemies.map((e) => ({ ...e }));
    w.bullets = s.bullets.map((b) => ({ ...b, tags: { ...b.tags } }));
    w.pickups = s.pickups.map((pk) => ({ ...pk }));
    w.pinatas = s.pinatas.map((pi) => ({ ...pi }));
    const byId = new Map(Level.obstacles.map((o) => [o.id, o]));
    w.fuses = s.fuses.map((f) => ({ o: byId.get(f.id), t: f.t })).filter((f) => f.o);
    for (const os of s.obstacles) {
      const o = byId.get(os.id);
      if (o) { o.hp = os.hp; o.alive = os.alive; }
    }
    Game.score = s.score; Game.combo = s.combo; Game.comboT = s.comboT;
    Game.mult = Math.min(9, 1 + Math.floor(s.combo / 3));
    UIState.comboPitch = s.combo;
    Waves.n = s.waves.n; Waves.state = s.waves.state; Waves.breakT = s.waves.breakT;
    Waves.queue = [...s.waves.queue]; Waves.spawnT = s.waves.spawnT;
    Waves.bannerT = s.waves.bannerT; Waves.bossWave = s.waves.bossWave;
  },

  canRebound() { return Game.world.player.rebounds > 0 && this.buf.length > 12; },

  start() {
    this.playT = 0;
    Game.state = 'rewinding';
    AudioSys.sfx('rewind');
    FX.reset();
  },

  update(rawDt) {
    this.playT += rawDt;
    const k = Math.min(1, this.playT / this.PLAY_TIME);
    // ease so the rewind accelerates into the past
    const idx = Math.floor((this.buf.length - 1) * (1 - U.easeInCubic(k)));
    this.restore(this.buf[U.clamp(idx, 0, this.buf.length - 1)]);
    if (k >= 1) this.finish();
  },

  finish() {
    this.restore(this.buf[0]);
    const p = Game.world.player;
    // spend the token against the RESTORED count, else rewinding past a
    // token pickup duplicates it (the pickup re-materializes in the world)
    const snapReb = this.buf[0].player.rebounds;
    if (snapReb <= 0) { // token collected inside the window: remove its world pickup too
      const i = Game.world.pickups.findIndex((pk) => pk.type === 'rebound');
      if (i >= 0) Game.world.pickups.splice(i, 1);
    }
    p.rebounds = Math.max(0, snapReb - 1);
    p.hp = Math.max(55, p.hp);
    p.iframes = 2.2;
    p.wantsBT = false;
    p.btLocked = false;
    this.clear();
    FX.reset();
    FX.floater(p.x, p.y - 40, 'REBOUND!', { color: CFG.C.teal, scale: 1.8, life: 1.4 });
    FX.flash('rgba(34,184,168,0.25)', 0.3);
    Game.state = 'playing';
  },
};

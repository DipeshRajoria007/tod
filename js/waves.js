// Wave director: trickle-spawns each wave's roster from the gates, then a
// breather between waves. Every 5th wave is a boss (EL JEFE) with adds.
const Waves = {
  n: 0,
  state: 'break',      // 'break' | 'active'
  breakT: 2.5,
  queue: [],           // enemy type strings still to spawn this wave
  spawnT: 1,
  bannerT: 0,
  bossWave: false,

  reset() {
    this.n = 0;
    this.state = 'break';
    this.breakT = 2.2;
    this.queue = [];
    this.spawnT = 0.8;
    this.bannerT = 0;
    this.bossWave = false;
  },

  composition(n) {
    const q = [];
    const push = (t, c) => { for (let i = 0; i < c; i++) q.push(t); };
    if (n % 5 === 0) { // boss wave: jefe + light adds
      q.push('jefe');
      push('thug', Math.min(6, 2 + n / 5));
      push('runner', Math.min(4, n / 5));
      return q;
    }
    // taper growth past wave 10 so late waves are dangerous, not attritional floods
    const budget = n <= 10 ? 4 + Math.floor(n * 2.2) : 26 + Math.floor((n - 10) * 1.3);
    const pool = [['thug', 1]];
    if (n >= 2) pool.push(['machete', 1]);
    if (n >= 3) pool.push(['runner', 2]);
    if (n >= 4) pool.push(['heavy', 3]);
    let spent = 0, guard = 0;
    while (spent < budget && guard++ < 200) {
      const [type, cost] = U.pick(pool);
      if (spent + cost > budget + 1) continue;
      q.push(type);
      spent += cost;
    }
    // shuffle
    for (let i = q.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [q[i], q[j]] = [q[j], q[i]];
    }
    return q;
  },

  startNext() {
    this.n++;
    this.state = 'active';
    this.bossWave = this.n % 5 === 0;
    this.queue = this.composition(this.n);
    this.spawnT = 0.5;
    this.bannerT = 2.2;
    AudioSys.sfx(this.bossWave ? 'bossRoar' : 'wave');
  },

  update(dt) {
    const world = Game.world;
    if (this.state === 'break') {
      this.breakT -= dt;
      if (this.breakT <= 0) this.startNext();
      return;
    }
    this.bannerT = Math.max(0, this.bannerT - dt);

    // trickle spawns
    if (this.queue.length > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        const groupSize = Math.min(this.queue.length, U.randi(2, 3 + Math.min(2, Math.floor(this.n / 3))));
        const gate = this.pickGate();
        for (let i = 0; i < groupSize; i++) {
          const type = this.queue.shift();
          const gx = gate.x + U.rand(-55, 55);
          const gy = gate.y + U.rand(-55, 55);
          // bosses scale with each visit: 700, 900, 1100...
          const hpOverride = type === 'jefe' ? 700 + 200 * (this.n / 5 - 1) : 0;
          world.enemies.push(Ent.makeEnemy(type, gx, gy, hpOverride));
          FX.dust(gx, gy, 6);
        }
        this.spawnT = U.clamp(2.4 - this.n * 0.06, 1.5, 2.4);
      }
    }

    // wave cleared?
    const alive = world.enemies.some((e) => e.alive);
    if (this.queue.length === 0 && !alive) {
      this.state = 'break';
      this.breakT = 4.2;
      Game.addScore(this.n * 250, world.player.x, world.player.y - 40, `OLA ${this.n} ¡LIMPIA!`);
      AudioSys.sfx('wave');
      // supply drop near the fountain
      const a = Math.random() * TAU;
      Ent.spawnPickup(U.chance(0.55) ? 'health' : U.pick(['smg', 'shotgun', 'loco']),
        Level.W / 2 + Math.cos(a) * 120, Level.H / 2 + Math.sin(a) * 120);
      // prune dead enemy objects between waves
      world.enemies = world.enemies.filter((e) => e.alive);
    }
  },

  pickGate() {
    const p = Game.world.player;
    const far = Level.gates.filter((g) => U.dist(g.x, g.y, p.x, p.y) > 380);
    return U.pick(far.length ? far : Level.gates);
  },

  boss() {
    return Game.world.enemies.find((e) => e.alive && e.type === 'jefe') || null;
  },
};

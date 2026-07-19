// Player, enemies, bullets, pickups, loco moves. All entity logic operates on
// Game.world (defined in game.js). Player-side updates use pdt (player delta:
// partially exempt from bullet time); world-side updates use dt.
const Ent = {
  // ============================== PLAYER ==============================
  makePlayer(x, y) {
    return {
      x, y, vx: 0, vy: 0, r: CFG.PLAYER.r,
      hp: CFG.PLAYER.hp, maxHp: CFG.PLAYER.hp,
      aim: 0, moveA: 0, walkT: 0, moving: false,
      weapon: 'pistols', ammo: { smg: 0, shotgun: 0, golden: 0 },
      fireT: 0, sideFlip: 1,
      meter: 65, wantsBT: false, btLocked: false,
      dive: { active: false, t: 0, dx: 1, dy: 0, cd: 0 },
      loco: null,           // stored loco kind, fired with Q
      locoActive: null, locoT: 0,
      rebounds: CFG.PLAYER.startRebounds,
      iframes: 1.2, hurtT: 0, recoil: 0,
    };
  },

  updatePlayer(pdt, rawDt) {
    const p = Game.world.player, P = CFG.PLAYER;
    p.iframes = Math.max(0, p.iframes - rawDt);
    p.hurtT = Math.max(0, p.hurtT - rawDt);
    p.recoil = Math.max(0, p.recoil - rawDt * 40);
    p.fireT -= pdt;
    p.dive.cd -= rawDt;

    // aim at mouse (world coords computed by Game)
    p.aim = U.angTo(p.x, p.y, Game.mouseWorld.x, Game.mouseWorld.y);

    // --- loco timers ---
    if (p.locoActive && CFG.LOCO[p.locoActive].dur > 0) {
      p.locoT -= rawDt;
      if (p.locoT <= 0) {
        p.locoActive = null;
        FX.floater(p.x, p.y - 26, "IT'S OVER", { color: '#ffd9a0' });
      }
    }
    if (p.locoActive === 'golden' && p.ammo.golden <= 0) p.locoActive = null;
    if (!Game.mp && Input.pressed.has('KeyQ') && p.loco && !p.locoActive) this.triggerLoco();

    // --- shootdodge dive ---
    if (Input.pressed.has('Space') && !p.dive.active && p.dive.cd <= 0 && p.locoActive !== 'tornado') {
      const [ax, ay] = Input.axis();
      let dx = ax, dy = ay;
      if (!dx && !dy) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
      const len = Math.hypot(dx, dy);
      p.dive.active = true;
      p.dive.t = 0;
      p.dive.dx = dx / len; p.dive.dy = dy / len;
      p.dive.cd = (P.diveCooldown + P.diveTime) * Level.mod().diveCdMul;
      AudioSys.sfx('dive');
      FX.dust(p.x, p.y, 8);
    }

    // --- movement ---
    if (p.dive.active) {
      p.dive.t += rawDt; // real-time clock: bullet time must not stretch dive duration/i-frames
      const k = 1 - U.easeOutCubic(Math.min(1, p.dive.t / P.diveTime)); // fast->slow
      p.vx = p.dive.dx * P.diveSpeed * (0.35 + 0.65 * k);
      p.vy = p.dive.dy * P.diveSpeed * (0.35 + 0.65 * k);
      if (U.chance(0.5)) FX.dust(p.x - p.dive.dx * 10, p.y - p.dive.dy * 10, 1);
      if (p.dive.t >= P.diveTime) p.dive.active = false;
    } else {
      const [ax, ay] = Input.axis();
      const spd = P.speed * (p.locoActive === 'tornado' ? 1.25 : 1) * Level.mod().speedMul;
      p.vx = U.damp(p.vx, ax * spd, 14, pdt);
      p.vy = U.damp(p.vy, ay * spd, 14, pdt);
      p.moving = !!(ax || ay);
      if (p.moving) { p.moveA = Math.atan2(ay, ax); p.walkT += pdt * 9; }
    }
    p.x += p.vx * pdt;
    p.y += p.vy * pdt;
    [p.x, p.y] = Level.collideCircle(p.x, p.y, p.r);

    // --- bullet time (hold shift) ---
    // hysteresis: once the meter empties, BT locks off until it recovers to 15,
    // otherwise drain/regen oscillate per-frame and grant unlimited slow-mo
    if (!Game.mp) { // time manipulation can't be shared across a LAN match
      const shiftHeld = Input.keys.has('ShiftLeft') || Input.keys.has('ShiftRight');
      if (p.meter <= 0) p.btLocked = true;
      else if (p.meter >= 15) p.btLocked = false;
      const holdBT = shiftHeld && !p.btLocked && p.meter > 0;
      p.wantsBT = holdBT;
      if (holdBT) p.meter = Math.max(0, p.meter - P.meterDrain * rawDt);
      else p.meter = Math.min(P.meterMax, p.meter + P.meterRegen * rawDt);
    } else p.wantsBT = false;

    // --- tornado aura ---
    if (p.locoActive === 'tornado') {
      const L = CFG.LOCO.tornado;
      for (const e of Game.world.enemies) {
        if (!e.alive) continue;
        const d = U.dist(p.x, p.y, e.x, e.y);
        if (d < L.radius + e.r) {
          this.damageEnemy(e, L.dps * rawDt, U.angTo(p.x, p.y, e.x, e.y), { tornado: true });
          const push = 240;
          const a = U.angTo(p.x, p.y, e.x, e.y);
          e.x += Math.cos(a) * push * rawDt;
          e.y += Math.sin(a) * push * rawDt;
        }
      }
      if (U.chance(0.6)) {
        const a = Math.random() * TAU;
        FX.spawn({
          x: p.x + Math.cos(a) * 30, y: p.y + Math.sin(a) * 30,
          vx: Math.cos(a + 1.7) * 220, vy: Math.sin(a + 1.7) * 220,
          life: 0.3, size: U.rand(3, 7), color: 'rgba(230,200,150,0.6)', kind: 'puff', drag: 1,
        });
      }
    }

    // --- shooting ---
    if (Input.mouse.down && p.locoActive !== 'tornado') this.firePlayer(p);
  },

  currentWeapon(p) {
    if (p.locoActive === 'mariachi') return 'mariachi';
    if (p.locoActive === 'golden') return 'golden';
    return p.weapon;
  },

  firePlayer(p) {
    if (p.fireT > 0) return;
    const wkey = this.currentWeapon(p);
    const w = CFG.WEAPONS[wkey];
    // ammo check for clip weapons (pistols/mariachi are infinite)
    if (wkey !== 'pistols' && wkey !== 'mariachi') {
      if (p.ammo[wkey] <= 0) {
        if (wkey === 'golden') { p.locoActive = null; return; }
        // fall back to the other clip weapon if it still has banked ammo
        const other = wkey === 'smg' ? 'shotgun' : 'smg';
        p.weapon = p.ammo[other] > 0 ? other : 'pistols';
        FX.floater(p.x, p.y - 26, 'OUT OF AMMO!', { color: '#ffd9a0' });
        AudioSys.sfx('dryfire');
        return;
      }
      p.ammo[wkey]--;
    }
    p.fireT = 1 / w.rate;
    p.sideFlip *= -1;
    const inBT = Game.timescale < 0.9;
    const tags = { dive: p.dive.active, bt: inBT, gold: wkey === 'golden' };
    const tipX = p.x + Math.cos(p.aim) * (p.r + 9);
    const tipY = p.y + Math.sin(p.aim) * (p.r + 9);
    // resolve pellet angles first so MP can replicate the exact spread
    const angles = [];
    for (let i = 0; i < w.pellets; i++) angles.push(p.aim + U.rand(-w.spread, w.spread));
    for (const a of angles) {
      this.spawnBullet({
        x: tipX, y: tipY,
        vx: Math.cos(a) * w.spd, vy: Math.sin(a) * w.spd,
        dmg: w.dmg, from: 'p', color: w.tracer, tags,
        pierce: wkey === 'golden' ? 3 : 0,
        own: Game.mp ? Net.selfId : null, team: Game.mp ? MP.myTeam() : -1,
      });
    }
    if (Game.mp) MP.emitShot(tipX, tipY, wkey, angles);
    p.recoil = Math.min(8, p.recoil + w.kick);
    FX.muzzle(tipX, tipY, p.aim, w.pellets > 1);
    FX.shell(p.x, p.y, p.aim);
    FX.shake(w.kick * 0.008);
    AudioSys.sfx(w.sfx);
  },

  triggerLoco() {
    const p = Game.world.player;
    const kind = p.loco;
    p.loco = null;
    AudioSys.sfx('loco');
    FX.confetti(p.x, p.y - 10, 24);
    FX.floater(p.x, p.y - 34, CFG.LOCO[kind].name, { color: CFG.C.gold, scale: 1.5 });
    if (kind === 'pinata') { this.throwPinata(p); return; }
    if (kind === 'golden') { p.ammo.golden = CFG.WEAPONS.golden.clip; }
    p.locoActive = kind;
    p.locoT = CFG.LOCO[kind].dur;
  },

  throwPinata(p) {
    const tx = Game.mouseWorld.x, ty = Game.mouseWorld.y;
    Game.world.pinatas.push({
      x: p.x, y: p.y, x0: p.x, y0: p.y,
      tx, ty, t: 0, T: U.clamp(U.dist(p.x, p.y, tx, ty) / 600, 0.4, 0.9),
      landed: false, fuse: 0.5,
    });
  },

  updatePinatas(dt) {
    const list = Game.world.pinatas;
    for (let i = list.length - 1; i >= 0; i--) {
      const pi = list[i];
      if (!pi.landed) {
        pi.t += dt;
        const k = Math.min(1, pi.t / pi.T);
        pi.x = U.lerp(pi.x0, pi.tx, k);
        pi.y = U.lerp(pi.y0, pi.ty, k) - Math.sin(k * Math.PI) * 70;
        if (k >= 1) { pi.landed = true; pi.x = pi.tx; pi.y = pi.ty; FX.dust(pi.x, pi.y, 4); }
      } else {
        pi.fuse -= dt;
        if (pi.fuse <= 0) {
          list.splice(i, 1);
          const L = CFG.LOCO.pinata;
          this.explode(pi.x, pi.y, L.blastR, L.blastDmg, { pinata: true });
          FX.confetti(pi.x, pi.y, 40);
          // candy shrapnel
          for (let s = 0; s < L.shards; s++) {
            const a = (s / L.shards) * TAU + U.rand(-0.1, 0.1);
            this.spawnBullet({
              x: pi.x, y: pi.y, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520,
              dmg: 20, from: 'p', color: U.pick([CFG.C.gold, CFG.C.teal]),
              tags: { pinata: true }, life: 0.55,
            });
          }
        }
      }
    }
  },

  damagePlayer(dmg, fx, fy, kind = 'hit', attackerId = null) {
    const p = Game.world.player;
    if (p.iframes > 0 || (p.dive.active && p.dive.t < CFG.PLAYER.diveIframes)) return;
    if (Game.state !== 'playing' && Game.state !== 'mpPlaying') return;
    if (Game.mp && MP.phase !== 'playing') return; // countdown / podium grace
    p.hp -= dmg;
    p.hurtT = 0.25;
    // short mercy window for bullets so multi-pellet volleys still threaten;
    // longer one for melee/blasts
    p.iframes = Math.max(p.iframes, kind === 'bullet' ? 0.15 : 0.35);
    if (Game.mp) { // victim-authoritative: tell everyone what just happened to me
      MP.lastAttacker = attackerId;
      Net.send('hit', { d: dmg, h: Math.max(0, Math.round(p.hp)), k: attackerId });
    }
    FX.blood(p.x, p.y, U.angTo(fx, fy, p.x, p.y), 6);
    FX.shake(0.35);
    FX.flash('rgba(200,30,20,0.22)', 0.12);
    AudioSys.sfx('hurt');
    Game.punishCombo(dmg);
    if (p.hp <= 0) { p.hp = 0; Game.onPlayerDeath(); }
  },

  // ============================== ENEMIES ==============================
  makeEnemy(type, x, y, hpOverride = 0) {
    const T = CFG.ENEMIES[type];
    const hp = hpOverride || T.hp;
    return {
      type, x, y, vx: 0, vy: 0, r: T.r, alive: true,
      hp, maxHp: hp,
      state: 'enter', stateT: U.rand(0.4, 0.7),
      fireT: U.rand(0.5, 1.6), burstLeft: 0, burstT: 0,
      aimA: 0, strafeDir: U.chance(0.5) ? 1 : -1, strafeT: U.rand(1, 2.5),
      los: false, losT: 0, flashT: 0, hitAccum: 0, hitAccumT: 0, walkT: U.rand(0, 5),
      lungeCd: 0,
    };
  },

  updateEnemies(dt) {
    const world = Game.world, p = world.player;
    const list = world.enemies;

    for (const e of list) {
      if (!e.alive) continue;
      const T = CFG.ENEMIES[e.type];
      e.flashT = Math.max(0, e.flashT - dt);
      e.hitAccumT = Math.max(0, e.hitAccumT - dt);
      e.fireT -= dt;
      e.strafeT -= dt;
      e.lungeCd -= dt;
      e.losT -= dt;
      if (e.losT <= 0) { // throttled LOS check
        e.losT = 0.14 + Math.random() * 0.08;
        e.los = Level.hasLOS(e.x, e.y, p.x, p.y);
      }
      const distP = U.dist(e.x, e.y, p.x, p.y);
      const angP = U.angTo(e.x, e.y, p.x, p.y);
      // smooth aim tracking
      let dA = angP - e.aimA;
      while (dA > Math.PI) dA -= TAU;
      while (dA < -Math.PI) dA += TAU;
      e.aimA += dA * Math.min(1, dt * 7);

      let mx = 0, my = 0, speed = T.spd;

      switch (e.state) {
        case 'enter': {
          e.stateT -= dt;
          const a = U.angTo(e.x, e.y, Level.W / 2, Level.H / 2);
          mx = Math.cos(a); my = Math.sin(a);
          if (e.stateT <= 0) e.state = 'chase';
          break;
        }
        case 'chase': {
          if (T.melee) {
            mx = Math.cos(angP); my = Math.sin(angP);
            if (distP < 92 && e.lungeCd <= 0) {
              e.state = 'windup'; e.stateT = T.windup;
            }
          } else {
            // keep preferred band, strafe within it
            if (distP > T.rangeMax || !e.los) { mx = Math.cos(angP); my = Math.sin(angP); }
            else if (distP < T.rangeMin) { mx = -Math.cos(angP); my = -Math.sin(angP); speed *= 0.8; }
            else {
              const sa = angP + Math.PI / 2 * e.strafeDir;
              mx = Math.cos(sa) * 0.6; my = Math.sin(sa) * 0.6;
              if (e.strafeT <= 0) { e.strafeDir *= -1; e.strafeT = U.rand(0.8, 2.2); }
            }
            if (e.los && e.fireT <= 0 && distP < T.rangeMax * 1.15) {
              e.state = 'windup'; e.stateT = T.windup;
              if (T.boss) AudioSys.sfx('bossRoar');
            }
          }
          break;
        }
        case 'windup': {
          e.stateT -= dt;
          speed = 0;
          if (e.stateT <= 0) {
            if (T.melee) {
              e.state = 'lunge'; e.stateT = 0.28;
              e.vx = Math.cos(e.aimA) * T.spd * 2.6;
              e.vy = Math.sin(e.aimA) * T.spd * 2.6;
            } else {
              e.state = 'fire';
              e.burstLeft = T.burst;
              e.burstT = 0;
            }
          }
          break;
        }
        case 'fire': {
          speed = T.boss ? T.spd * 0.4 : 0;
          if (T.boss) { const sa = e.aimA + Math.PI / 2 * e.strafeDir; mx = Math.cos(sa); my = Math.sin(sa); }
          e.burstT -= dt;
          if (e.burstT <= 0 && e.burstLeft > 0) {
            this.enemyFire(e, T);
            e.burstLeft--;
            e.burstT = T.boss ? 0.09 : 0.11;
          }
          if (e.burstLeft <= 0) {
            e.state = 'chase';
            e.fireT = T.fireCd * U.rand(0.85, 1.25);
          }
          break;
        }
        case 'lunge': {
          e.stateT -= dt;
          e.x += e.vx * dt; e.y += e.vy * dt;
          if (distP < e.r + p.r + 6) {
            this.damagePlayer(T.dmg, e.x, e.y);
            e.state = 'chase'; e.lungeCd = 1.1;
          }
          if (e.stateT <= 0) { e.state = 'chase'; e.lungeCd = 0.9; }
          break;
        }
        case 'stagger': {
          e.stateT -= dt;
          speed = 0;
          if (e.stateT <= 0) e.state = 'chase';
          break;
        }
      }

      // steering: probe ahead, deflect around obstacles
      if (mx || my) {
        const probe = Level.solidAt(e.x + mx * (e.r + 26), e.y + my * (e.r + 26), 4);
        if (probe) {
          const a = Math.atan2(my, mx) + (e.strafeDir * Math.PI) / 3;
          mx = Math.cos(a); my = Math.sin(a);
        }
        e.x += mx * speed * dt;
        e.y += my * speed * dt;
        e.walkT += dt * 8;
      }

      // separation from other enemies
      for (const o of list) {
        if (o === e || !o.alive) continue;
        const rr = e.r + o.r;
        const d2 = U.dist2(e.x, e.y, o.x, o.y);
        if (d2 < rr * rr && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.5;
          const ax = (e.x - o.x) / d, ay = (e.y - o.y) / d;
          e.x += ax * push; e.y += ay * push;
        }
      }
      [e.x, e.y] = Level.collideCircle(e.x, e.y, e.r);

      // body-block the player (no contact damage except lunge)
      const rr = e.r + p.r;
      if (U.dist2(e.x, e.y, p.x, p.y) < rr * rr) {
        const res = U.circleCircleResolve(p.x, p.y, p.r, e.x, e.y, e.r);
        if (res) { p.x = res[0]; p.y = res[1]; }
      }
    }
  },

  enemyFire(e, T) {
    // slight aim lead so bullets threaten a moving player but stay dodgeable
    const p = Game.world.player;
    const d = U.dist(e.x, e.y, p.x, p.y);
    const tLead = d / T.bulletSpd * 0.5;
    let a = U.angTo(e.x, e.y, p.x + p.vx * tLead, p.y + p.vy * tLead);
    const pellets = T.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const aa = a + U.rand(-T.spread, T.spread) + (T.boss ? Math.sin(e.burstLeft * 0.55) * 0.35 : 0);
      this.spawnBullet({
        x: e.x + Math.cos(aa) * (e.r + 8), y: e.y + Math.sin(aa) * (e.r + 8),
        vx: Math.cos(aa) * T.bulletSpd, vy: Math.sin(aa) * T.bulletSpd,
        dmg: T.dmg, from: 'e', color: '#ff2e55',
      });
    }
    FX.muzzle(e.x + Math.cos(a) * (e.r + 8), e.y + Math.sin(a) * (e.r + 8), a);
    AudioSys.sfx('enemyShot');
  },

  damageEnemy(e, dmg, angle, tags = {}) {
    if (!e.alive) return;
    const T = CFG.ENEMIES[e.type];
    e.hp -= dmg;
    e.flashT = 0.08;
    FX.blood(e.x, e.y, angle, dmg > 30 ? 10 : 5);
    // accumulate near-simultaneous hits (shotgun pellets) toward the stagger threshold
    e.hitAccum = (e.hitAccumT > 0 ? e.hitAccum : 0) + dmg;
    e.hitAccumT = 0.06;
    if (e.hitAccum >= 18 && !T.boss && e.state !== 'stagger' && U.chance(0.5)) {
      e.state = 'stagger'; e.stateT = 0.16;
      e.x += Math.cos(angle) * 5; e.y += Math.sin(angle) * 5;
      e.hitAccum = 0;
    }
    if (e.hp <= 0) this.killEnemy(e, tags, angle);
  },

  killEnemy(e, tags, angle = 0) {
    e.alive = false;
    const T = CFG.ENEMIES[e.type];
    FX.gib(e.x, e.y);
    FX.dust(e.x, e.y, 3);
    Level.stampBlood(e.x, e.y, T.boss || U.chance(0.3));
    FX.hitstop(T.boss ? 0.12 : 0.035);
    FX.shake(T.boss ? 0.7 : 0.12);
    AudioSys.sfx('enemyDie');
    const p = Game.world.player;
    p.meter = Math.min(CFG.PLAYER.meterMax, p.meter + CFG.PLAYER.meterPerKill);
    Game.registerKill(e, tags);
    if (T.boss) {
      FX.confetti(e.x, e.y, 60);
      this.spawnPickup('health', e.x - 24, e.y);
      this.spawnPickup('loco', e.x + 24, e.y);
      if (U.chance(0.6)) this.spawnPickup('rebound', e.x, e.y + 24);
    } else this.dropLoot(e.x, e.y);
  },

  // ============================== BULLETS ==============================
  spawnBullet({ x, y, vx, vy, dmg, from, color, tags = {}, pierce = 0, life = 1.4, own = null, team = -1 }) {
    Game.world.bullets.push({ x, y, vx, vy, dmg, from, color, tags, pierce, life, hit: null, own, team });
  },

  updateBullets(dt, pdt) {
    const world = Game.world, p = world.player;
    const list = world.bullets;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      const d = b.from === 'p' ? pdt : dt;
      b.life -= d;
      if (b.life <= 0) { list.splice(i, 1); continue; }
      // substep so fast bullets don't tunnel through 12px targets
      const dist = Math.hypot(b.vx, b.vy) * d;
      const steps = Math.max(1, Math.ceil(dist / 10));
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.x += (b.vx * d) / steps;
        b.y += (b.vy * d) / steps;
        dead = this.bulletHit(b);
      }
      if (dead) list.splice(i, 1);
    }
  },

  bulletHit(b) {
    // world bounds
    if (b.x < 0 || b.y < 0 || b.x > Level.W || b.y > Level.H) return true;
    const remote = b.from === 'r'; // replicated bullet owned by another peer
    // obstacles
    const o = Level.solidAt(b.x, b.y);
    if (o) {
      if (o.kind === 'barrel') {
        // MP: only the bullet's owner detonates; everyone else hears it via 'obst'
        if (remote) return true;
        this.igniteBarrel(o, { ...b.tags, own: b.own });
        return true;
      }
      if (o.kind === 'crate') {
        FX.splinters(b.x, b.y);
        if (remote) return true; // cosmetic; the owner syncs the crate's real hp
        o.hp -= b.dmg;
        if (o.hp <= 0) this.breakCrate(o);
        else MP.emitObst(o);
        return true;
      }
      if (o.kind === 'cactus') {
        FX.spawn({ x: b.x, y: b.y, vx: U.rand(-60, 60), vy: U.rand(-80, -20), life: 0.3, size: 3, color: '#5d8a2c', kind: 'dot' });
        return true;
      }
      FX.sparks(b.x, b.y, Math.atan2(b.vy, b.vx));
      Level.stampChip(b.x, b.y);
      return true;
    }
    // entities
    if (b.from === 'p') {
      for (const e of Game.world.enemies) {
        if (!e.alive || e === b.hit) continue;
        const rr = e.r + 4;
        if (U.dist2(b.x, b.y, e.x, e.y) < rr * rr) {
          this.damageEnemy(e, b.dmg, Math.atan2(b.vy, b.vx), b.tags);
          if (b.pierce > 0) { b.pierce--; b.hit = e; return false; }
          return true;
        }
      }
      if (Game.mp) {
        // my bullet over a ghost: cosmetic only — the victim's client decides
        // the real damage and broadcasts it back
        for (const id in MP.ghosts) {
          const g = MP.ghosts[id];
          if (g.dead || !g.hasState || g.stale || g === b.hit) continue;
          if (MP.cfg.mode === 'tdm' && b.team >= 0 && g.team === b.team) continue;
          const rr = g.r + 4;
          if (U.dist2(b.x, b.y, g.x, g.y) < rr * rr) {
            FX.blood(g.x, g.y, Math.atan2(b.vy, b.vx), 4);
            if (b.pierce > 0) { b.pierce--; b.hit = g; return false; }
            return true;
          }
        }
      }
    } else if (remote) {
      // other ghosts: cosmetic pass so everyone's tracers end in the same place
      for (const id in MP.ghosts) {
        if (id === b.own) continue;
        const g = MP.ghosts[id];
        if (g.dead || !g.hasState || g.stale || g === b.hit) continue;
        if (MP.cfg.mode === 'tdm' && b.team >= 0 && g.team === b.team) continue;
        const rr = g.r + 4;
        if (U.dist2(b.x, b.y, g.x, g.y) < rr * rr) {
          FX.blood(g.x, g.y, Math.atan2(b.vy, b.vx), 4);
          if (b.pierce > 0) { b.pierce--; b.hit = g; return false; }
          return true;
        }
      }
      // me — the only entity this client is allowed to damage
      if (MP.respawnT <= 0 && !MP.isFriendly(b.own)) {
        const p = Game.world.player;
        const rr = p.r + 4;
        if (U.dist2(b.x, b.y, p.x, p.y) < rr * rr) {
          this.damagePlayer(b.dmg, b.x - b.vx, b.y - b.vy, 'bullet', b.own);
          return true;
        }
      }
    } else {
      const p = Game.world.player;
      const rr = p.r + 4;
      if (U.dist2(b.x, b.y, p.x, p.y) < rr * rr) {
        this.damagePlayer(b.dmg, b.x - b.vx, b.y - b.vy, 'bullet');
        return true;
      }
    }
    return false;
  },

  // ============================== DESTRUCTION ==============================
  igniteBarrel(o, tags = {}) {
    if (!o.alive) return;
    o.alive = false;
    MP.emitObst(o, true); // no-op outside MP; receivers run a chainless remoteBoom
    this.explode(o.x, o.y, 115, 95, { scorch: true, explosion: true, ...tags });
  },

  breakCrate(o) {
    o.alive = false;
    FX.splinters(o.x + o.w / 2, o.y + o.h / 2);
    FX.dust(o.x + o.w / 2, o.y + o.h / 2, 5);
    if (Game.mp) { MP.emitObst(o); return; } // no random loot in MP (would desync)
    if (U.chance(0.22)) this.dropLoot(o.x + o.w / 2, o.y + o.h / 2, true);
  },

  explode(x, y, r, dmg, opts = {}) {
    FX.explosion(x, y, r);
    FX.shake(0.55);
    FX.hitstop(0.05);
    FX.flash('rgba(255,180,60,0.15)', 0.1);
    AudioSys.sfx('boom');
    if (opts.scorch !== false) Level.stampScorch(x, y, r * 0.8);
    // enemies
    for (const e of Game.world.enemies) {
      if (!e.alive) continue;
      const d = U.dist(x, y, e.x, e.y);
      if (d < r + e.r) {
        const fall = 1 - U.clamp((d - 30) / r, 0, 0.6);
        this.damageEnemy(e, dmg * fall, U.angTo(x, y, e.x, e.y), { explosion: true, pinata: opts.pinata });
      }
    }
    // player (in MP this is a locally-owned blast — credit the owner, even if that's me)
    const p = Game.world.player;
    const dp = U.dist(x, y, p.x, p.y);
    if (dp < r + p.r) this.damagePlayer(Math.round(dmg * 0.5 * (1 - U.clamp((dp - 30) / r, 0, 0.7))), x, y, 'blast', opts.own || null);
    // chain: nearby barrels + crates — in MP only the owner runs the chain and
    // broadcasts each link; receivers get every barrel as its own obst event
    if (!Game.mp || opts.own === Net.selfId) {
      for (const o of Level.obstacles) {
        if (!o.alive || !o.destructible) continue;
        if (o.kind === 'barrel' && U.dist(x, y, o.x, o.y) < r + o.r) {
          Game.world.fuses.push({ o, t: 0.14 + Math.random() * 0.1, own: opts.own });
        } else if (o.kind === 'crate') {
          const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
          if (U.dist(x, y, cx, cy) < r) this.breakCrate(o);
        }
      }
    }
  },

  updateFuses(dt) {
    const fuses = Game.world.fuses;
    for (let i = fuses.length - 1; i >= 0; i--) {
      const f = fuses[i];
      f.t -= dt;
      if (f.t <= 0) { fuses.splice(i, 1); this.igniteBarrel(f.o, { own: f.own }); }
    }
  },

  // ============================== PICKUPS ==============================
  spawnPickup(type, x, y, locoKind = null) {
    [x, y] = Level.collideCircle(x, y, 10);
    Game.world.pickups.push({
      type, x, y, t: 0, life: 22,
      locoKind: locoKind || (type === 'loco' ? U.pick(Object.keys(CFG.LOCO)) : null),
    });
  },

  dropLoot(x, y, generous = false) {
    const roll = Math.random();
    const D = CFG.DROPS;
    const m = generous ? 1.8 : 1;
    if (roll < D.health * m) this.spawnPickup('health', x, y);
    else if (roll < (D.health + D.ammo) * m) this.spawnPickup(U.chance(0.5) ? 'smg' : 'shotgun', x, y);
    else if (roll < (D.health + D.ammo + D.loco) * m) this.spawnPickup('loco', x, y);
    else if (roll < (D.health + D.ammo + D.loco + D.rebound) * m) this.spawnPickup('rebound', x, y);
  },

  updatePickups(dt, rawDt) {
    const p = Game.world.player;
    const list = Game.world.pickups;
    for (let i = list.length - 1; i >= 0; i--) {
      const pk = list[i];
      pk.t += dt;
      pk.life -= dt;
      if (pk.life <= 0) { list.splice(i, 1); continue; }
      const d = U.dist(pk.x, pk.y, p.x, p.y);
      if (d < 110 && !Game.mp) { // magnet on real time so bullet time can't outrun it
        pk.x = U.damp(pk.x, p.x, 8, rawDt);
        pk.y = U.damp(pk.y, p.y, 8, rawDt);
      }
      if (d < p.r + 14) {
        if (Game.mp) { // the host arbitrates who wins a contested pickup
          if (MP.respawnT <= 0) MP.tryClaim(pk);
        } else {
          list.splice(i, 1);
          this.collectPickup(pk);
        }
      }
    }
  },

  collectPickup(pk) {
    const p = Game.world.player;
    AudioSys.sfx('pickup');
    switch (pk.type) {
      case 'health':
        p.hp = Math.min(p.maxHp, p.hp + 30);
        FX.floater(p.x, p.y - 26, '+HEALTH', { color: '#7ed957' });
        break;
      case 'smg':
        p.ammo.smg += 90;
        if (p.weapon === 'pistols') p.weapon = 'smg'; // bank ammo without overriding a chosen weapon
        FX.floater(p.x, p.y - 26, CFG.WEAPONS.smg.name, { color: '#ffe8b0' });
        AudioSys.sfx('reload');
        break;
      case 'shotgun':
        p.ammo.shotgun += 18;
        if (p.weapon === 'pistols') p.weapon = 'shotgun';
        FX.floater(p.x, p.y - 26, CFG.WEAPONS.shotgun.name, { color: '#ffe8b0' });
        AudioSys.sfx('reload');
        break;
      case 'loco':
        p.loco = pk.locoKind;
        FX.floater(p.x, p.y - 26, `${CFG.LOCO[pk.locoKind].name} [Q]`, { color: CFG.C.gold, scale: 1.2 });
        break;
      case 'rebound':
        if (p.rebounds < CFG.PLAYER.maxRebounds) {
          p.rebounds++;
          FX.floater(p.x, p.y - 26, '+REBOUND', { color: CFG.C.teal, scale: 1.2 });
        } else {
          Game.addScore(500, p.x, p.y);
        }
        break;
    }
  },

  // ============================== DRAWING ==============================
  drawShadow(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(30,15,5,0.28)';
    ctx.beginPath();
    ctx.ellipse(x + 4, y + 6, r * 1.1, r * 0.55, 0, 0, TAU);
    ctx.fill();
  },

  // also renders MP ghosts: p is any player-shaped object, style recolors the
  // three identity cues (jacket / readability rim / bandana)
  drawPlayer(ctx, p = Game.world.player, style = null) {
    const t = Game.time;
    const jacket = style ? style.jacket : '#6e4526';
    const rim = style ? style.rim : CFG.C.paper;
    const band = style ? style.band : CFG.C.pink;
    this.drawShadow(ctx, p.x, p.y, p.r + (p.dive.active ? 4 : 0));
    ctx.save();
    ctx.translate(p.x, p.y);
    // blink while invulnerable
    if (p.iframes > 0 && Math.sin(t * 30) > 0.4 && !p.dive.active) ctx.globalAlpha = 0.45;

    const diving = p.dive.active;
    const bodyA = diving ? Math.atan2(p.dive.dy, p.dive.dx) : p.aim;
    ctx.rotate(bodyA);
    if (diving) {
      const k = Math.min(1, p.dive.t / CFG.PLAYER.diveTime);
      ctx.scale(1.25 - k * 0.15, 0.82);
      // motion streaks
      ctx.strokeStyle = 'rgba(255,240,210,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-16 - i * 7, -6 + i * 6);
        ctx.lineTo(-30 - i * 9, -6 + i * 6);
        ctx.stroke();
      }
    }

    const wkey = this.currentWeapon(p);
    const gold = wkey === 'golden';
    const mariachi = wkey === 'mariachi';

    // legs (walk cycle)
    if (!diving) {
      const sw = Math.sin(p.walkT) * (p.moving ? 5 : 0);
      ctx.fillStyle = '#3a2a1c';
      ctx.beginPath(); ctx.ellipse(-3 + sw * 0.3, -5, 4, 3, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-3 - sw * 0.3, 5, 4, 3, 0, 0, TAU); ctx.fill();
    }
    // torso: leather jacket + shirt, with a light rim no enemy has (readability)
    ctx.fillStyle = jacket;
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e8d9b8';
    ctx.beginPath(); ctx.ellipse(2, 0, 6, 4.5, 0, 0, TAU); ctx.fill();
    // arms + guns
    ctx.strokeStyle = jacket;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    const gunCol = gold ? CFG.C.gold : '#2c2c34';
    if (mariachi) {
      // guitar case held forward
      ctx.fillStyle = '#4a2617';
      ctx.beginPath(); ctx.ellipse(14, 0, 10, 6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = CFG.C.gold;
      ctx.fillRect(20, -1.5, 6, 3);
    } else {
      for (const side of [-1, 1]) {
        if (wkey !== 'pistols' && side === -1) continue; // two-handed weapons: one arm line
        ctx.beginPath();
        ctx.moveTo(2, side * 6);
        ctx.lineTo(12, side * 3);
        ctx.stroke();
        ctx.fillStyle = gunCol;
        ctx.fillRect(11, side * 3 - 1.5, wkey === 'shotgun' ? 13 : 9, 3);
      }
    }
    // head + hair + red bandana
    ctx.fillStyle = '#c98d5f';
    ctx.beginPath(); ctx.arc(3, 0, 5.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#241611';
    ctx.beginPath(); ctx.arc(1.6, 0, 5, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
    ctx.strokeStyle = band;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(3, 0, 5.5, Math.PI * 0.65, Math.PI * 1.35); ctx.stroke();

    // tornado swirl
    if (p.locoActive === 'tornado') {
      ctx.rotate(-bodyA + t * 14);
      ctx.strokeStyle = 'rgba(240,220,180,0.65)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 22 + i * 12, i * 2.1, i * 2.1 + 2.4);
        ctx.stroke();
      }
    }
    ctx.restore();
  },

  drawEnemy(ctx, e) {
    const T = CFG.ENEMIES[e.type];
    const flash = e.flashT > 0;
    this.drawShadow(ctx, e.x, e.y, e.r);
    ctx.save();
    ctx.translate(e.x, e.y);

    // windup telegraph: shrinking ring + (for shooters) a fading aim line
    if (e.state === 'windup') {
      const k = e.stateT / T.windup;
      ctx.strokeStyle = T.melee ? 'rgba(255,90,40,0.9)'
        : T.boss ? 'rgba(255,201,60,0.9)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 4 + k * 12, 0, TAU);
      ctx.stroke();
      if (!T.melee) {
        const pl = Game.world.player;
        const d = U.dist(e.x, e.y, pl.x, pl.y);
        const tl = (d / T.bulletSpd) * 0.5;
        const ta = U.angTo(e.x, e.y, pl.x + pl.vx * tl, pl.y + pl.vy * tl);
        const ramp = 1 - k;
        ctx.strokeStyle = `rgba(255,46,85,${0.4 * ramp})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ta) * (e.r + 8), Math.sin(ta) * (e.r + 8));
        ctx.lineTo(Math.cos(ta) * (e.r + 8 + Math.min(d, 240)), Math.sin(ta) * (e.r + 8 + Math.min(d, 240)));
        ctx.stroke();
      }
    }

    ctx.rotate(e.aimA);
    const col = (c) => (flash ? '#ffffff' : c);

    // walk bob
    const bob = Math.sin(e.walkT) * 1.5;

    switch (e.type) {
      case 'thug':
        ctx.fillStyle = col('#7a7a44');
        ctx.beginPath(); ctx.ellipse(0, bob * 0.3, 10, 8, 0, 0, TAU); ctx.fill();
        this.drawArmGun(ctx, col, 1);
        this.drawSombrero(ctx, col('#c9a35f'), col('#8a6b34'), 9);
        break;
      case 'machete':
        ctx.fillStyle = col('#ddd3bd');
        ctx.beginPath(); ctx.ellipse(0, bob * 0.3, 10, 8, 0, 0, TAU); ctx.fill();
        // machete blade
        ctx.fillStyle = col('#c9ced4');
        ctx.save();
        ctx.rotate(e.state === 'lunge' ? -0.3 : 0.5);
        ctx.fillRect(8, -2, 16, 4);
        ctx.restore();
        this.drawHead(ctx, col, '#b03636'); // red headband
        break;
      case 'runner':
        ctx.fillStyle = col(CFG.C.pink);
        ctx.beginPath(); ctx.ellipse(0, bob * 0.3, 9, 7.5, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = col('#5c3317'); // bandolier
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.stroke();
        this.drawArmGun(ctx, col, 1);
        this.drawSombrero(ctx, col('#d9c087'), col('#a08a4f'), 7);
        break;
      case 'heavy':
        ctx.fillStyle = col('#3d5b3a'); // poncho
        ctx.beginPath(); ctx.ellipse(0, bob * 0.3, 13, 11, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = col('#d9b45f');
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, bob * 0.3, 10, 8, 0, 0, TAU); ctx.stroke();
        this.drawArmGun(ctx, col, 1.5);
        this.drawSombrero(ctx, col('#6b4a26'), col('#4a3116'), 12);
        break;
      case 'jefe':
        ctx.fillStyle = col('#1e1c22'); // black suit
        ctx.beginPath(); ctx.ellipse(0, 0, 18, 15, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = col(CFG.C.gold);
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(0, 0, 14, 11, 0, 0, TAU); ctx.stroke();
        // minigun
        ctx.fillStyle = col('#2c2c34');
        ctx.fillRect(10, -4, 22, 8);
        ctx.fillStyle = col('#494952');
        for (let i = 0; i < 3; i++) ctx.fillRect(26, -4 + i * 3.2, 8, 1.6);
        this.drawSombrero(ctx, col('#191a1e'), col(CFG.C.gold), 15);
        break;
    }
    ctx.restore();

    // boss health arc
    if (T.boss && e.alive) {
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 9, -Math.PI / 2, TAU - Math.PI / 2); ctx.stroke();
      ctx.strokeStyle = CFG.C.hot;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 9, -Math.PI / 2, -Math.PI / 2 + (e.hp / e.maxHp) * TAU); ctx.stroke();
    }
  },

  drawArmGun(ctx, col, scale) {
    ctx.strokeStyle = col('#4a3524');
    ctx.lineWidth = 3.5 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(2, 4); ctx.lineTo(10 * scale, 2); ctx.stroke();
    ctx.fillStyle = col('#2c2c34');
    ctx.fillRect(9 * scale, 0.5, 9 * scale, 3);
  },

  drawHead(ctx, col, bandCol = null) {
    ctx.fillStyle = col('#b57e50');
    ctx.beginPath(); ctx.arc(2.5, 0, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = col('#241611');
    ctx.beginPath(); ctx.arc(1.2, 0, 4.6, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
    if (bandCol) {
      ctx.strokeStyle = col(bandCol);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(2.5, 0, 5, Math.PI * 0.6, Math.PI * 1.4); ctx.stroke();
    }
  },

  drawSombrero(ctx, brim, band, size) {
    ctx.fillStyle = brim;
    ctx.beginPath(); ctx.ellipse(1, 0, size, size * 0.8, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = band;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(1, 0, size * 0.55, size * 0.44, 0, 0, TAU); ctx.stroke();
    ctx.fillStyle = brim;
    ctx.beginPath(); ctx.arc(1, 0, size * 0.4, 0, TAU); ctx.fill();
  },

  drawBullet(ctx, b) {
    const a = Math.atan2(b.vy, b.vx);
    const len = b.from === 'e' ? 9 : 14; // player + remote-player bullets get long tracers
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(a);
    // glow
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = b.color;
    ctx.beginPath(); ctx.ellipse(-len * 0.3, 0, len, 4.5, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    if (b.from !== 'p') { // ink outline so incoming fire reads on sand
      ctx.strokeStyle = 'rgba(25,12,5,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(-len * 0.3, 0, len, 4.5, 0, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = b.from === 'p' ? '#fff6dd' : '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, 0, len * 0.45, 2.2, 0, 0, TAU); ctx.fill();
    ctx.restore();
  },

  drawPickup(ctx, pk) {
    const bob = Math.sin(pk.t * 4) * 3;
    const blink = pk.life < 3 && Math.sin(pk.t * 16) > 0;
    if (blink) return;
    ctx.save();
    ctx.translate(pk.x, pk.y + bob - 6);
    this.drawShadow(ctx, 0, 8 - bob, 9);
    // paper diamond backing
    ctx.save();
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(246,226,184,0.95)';
    ctx.fillRect(-9, -9, 18, 18);
    ctx.strokeStyle = CFG.C.ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-9, -9, 18, 18);
    ctx.restore();
    switch (pk.type) {
      case 'health': // agave bottle
        ctx.fillStyle = '#4f8f3a';
        ctx.fillRect(-3, -6, 6, 11);
        ctx.fillStyle = '#7ed957';
        ctx.fillRect(-3, -2, 6, 7);
        ctx.fillStyle = '#c9a35f';
        ctx.fillRect(-1.5, -9, 3, 4);
        break;
      case 'smg':
        ctx.fillStyle = '#2c2c34';
        ctx.fillRect(-7, -2, 14, 4);
        ctx.fillRect(-1, 2, 3, 5);
        ctx.fillRect(4, -5, 3, 4);
        break;
      case 'shotgun':
        ctx.fillStyle = '#5c3a1e';
        ctx.fillRect(-8, -1, 6, 3.5);
        ctx.fillStyle = '#2c2c34';
        ctx.fillRect(-2, -2, 10, 2.2);
        ctx.fillRect(-2, 0.6, 10, 2.2);
        break;
      case 'loco': { // gold star
        ctx.fillStyle = CFG.C.gold;
        ctx.strokeStyle = '#8a6a10';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rr = i % 2 === 0 ? 9 : 4;
          const aa = (i / 10) * TAU - Math.PI / 2;
          ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        break;
      }
      case 'rebound': // teal hourglass
        ctx.fillStyle = CFG.C.teal;
        ctx.beginPath();
        ctx.moveTo(-6, -7); ctx.lineTo(6, -7); ctx.lineTo(-6, 7); ctx.lineTo(6, 7);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#0e5a52';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        break;
    }
    ctx.restore();
  },

  drawPinata(ctx, pi) {
    ctx.save();
    ctx.translate(pi.x, pi.y);
    if (pi.landed && Math.sin(Game.time * 25) > 0) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.stroke();
    }
    ctx.rotate(Math.sin(Game.time * 8) * 0.2);
    const stripes = [CFG.C.pink, CFG.C.gold, CFG.C.teal, CFG.C.hot];
    stripes.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(-10 + i * 5, -7, 5, 12);
    });
    ctx.fillStyle = stripes[0]; // head
    ctx.fillRect(6, -12, 7, 7);
    ctx.fillStyle = '#2a1810';
    ctx.fillRect(10, -10, 2, 2);
    ctx.restore();
  },

  drawObstacle(ctx, o) {
    if (!o.alive) return;
    const C = CFG.C;
    switch (o.kind) {
      case 'wall': {
        ctx.fillStyle = 'rgba(30,15,5,0.2)';
        ctx.fillRect(o.x + 5, o.y + 7, o.w, o.h);
        ctx.fillStyle = C.adobeDark;
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.fillStyle = C.adobe;
        ctx.fillRect(o.x, o.y, o.w, Math.min(8, o.h));
        break;
      }
      case 'building': {
        ctx.fillStyle = 'rgba(30,15,5,0.25)';
        ctx.fillRect(o.x + 8, o.y + 10, o.w, o.h);
        ctx.fillStyle = C.terracotta;
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.fillStyle = C.adobe;
        ctx.fillRect(o.x + 8, o.y + 8, o.w - 16, o.h - 16);
        // roof tiles hint
        ctx.strokeStyle = 'rgba(90,40,20,0.4)';
        ctx.lineWidth = 2;
        for (let i = 1; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(o.x + 8, o.y + 8 + (o.h - 16) * (i / 4));
          ctx.lineTo(o.x + o.w - 8, o.y + 8 + (o.h - 16) * (i / 4));
          ctx.stroke();
        }
        ctx.fillStyle = C.roof;
        ctx.fillRect(o.x + o.w / 2 - 14, o.y + o.h - 10, 28, 10);
        break;
      }
      case 'stall': {
        ctx.fillStyle = 'rgba(30,15,5,0.22)';
        ctx.fillRect(o.x + 5, o.y + 7, o.w, o.h);
        ctx.fillStyle = '#8a5a2e';
        ctx.fillRect(o.x, o.y, o.w, o.h);
        // striped awning, slightly larger than the base
        const stripeW = 16;
        for (let i = 0; i * stripeW < o.w + 12; i++) {
          ctx.fillStyle = i % 2 === 0 ? C.teal : C.paper;
          ctx.fillRect(o.x - 6 + i * stripeW, o.y - 6, Math.min(stripeW, o.w + 12 - i * stripeW), o.h + 12);
        }
        ctx.strokeStyle = 'rgba(30,15,5,0.5)';
        ctx.lineWidth = 2;
        ctx.strokeRect(o.x - 6, o.y - 6, o.w + 12, o.h + 12);
        break;
      }
      case 'crate': {
        ctx.fillStyle = 'rgba(30,15,5,0.22)';
        ctx.fillRect(o.x + 4, o.y + 5, o.w, o.h);
        ctx.fillStyle = C.crate;
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeStyle = C.crateDark;
        ctx.lineWidth = 3;
        ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
        ctx.beginPath();
        ctx.moveTo(o.x + 2, o.y + 2); ctx.lineTo(o.x + o.w - 2, o.y + o.h - 2);
        ctx.stroke();
        if (o.hp < o.maxHp * 0.6) { // cracks
          ctx.strokeStyle = 'rgba(40,20,5,0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(o.x + o.w * 0.3, o.y + 4);
          ctx.lineTo(o.x + o.w * 0.55, o.y + o.h * 0.5);
          ctx.lineTo(o.x + o.w * 0.35, o.y + o.h - 4);
          ctx.stroke();
        }
        break;
      }
      case 'barrel': {
        this.drawShadow(ctx, o.x, o.y, o.r);
        ctx.fillStyle = C.barrel;
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#7d1f14';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r - 4, 0, TAU); ctx.stroke();
        // warning triangle
        ctx.fillStyle = CFG.C.gold;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y - 6);
        ctx.lineTo(o.x + 5.5, o.y + 4);
        ctx.lineTo(o.x - 5.5, o.y + 4);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2a1810';
        ctx.fillRect(o.x - 1, o.y - 3, 2, 4);
        ctx.fillRect(o.x - 1, o.y + 2, 2, 1.5);
        break;
      }
      case 'cactus': {
        this.drawShadow(ctx, o.x, o.y, o.r);
        ctx.fillStyle = '#5d8a2c';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(o.x - o.r * 0.9, o.y - o.r * 0.5, o.r * 0.5, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(o.x + o.r * 0.8, o.y + o.r * 0.4, o.r * 0.45, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#3f6318';
        ctx.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU;
          ctx.beginPath();
          ctx.moveTo(o.x + Math.cos(a) * o.r * 0.4, o.y + Math.sin(a) * o.r * 0.4);
          ctx.lineTo(o.x + Math.cos(a) * o.r * 0.9, o.y + Math.sin(a) * o.r * 0.9);
          ctx.stroke();
        }
        ctx.fillStyle = CFG.C.pink;
        ctx.beginPath(); ctx.arc(o.x + 2, o.y - o.r * 0.6, 2.5, 0, TAU); ctx.fill();
        break;
      }
      case 'rock': { // big flat boulder (Bullring corners)
        ctx.fillStyle = '#8f8478';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,210,0.12)';
        ctx.beginPath(); ctx.arc(o.x - o.r * 0.18, o.y - o.r * 0.22, o.r * 0.72, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#6b6156';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r - 2, 0, TAU); ctx.stroke();
        ctx.lineWidth = 2;
        for (const [a1, a2, k] of [[0.2, 0.9, 0.55], [2.4, 3.0, 0.7], [4.2, 4.9, 0.45]]) {
          ctx.beginPath();
          ctx.moveTo(o.x + Math.cos(a1) * o.r * k, o.y + Math.sin(a1) * o.r * k);
          ctx.lineTo(o.x + Math.cos(a2) * o.r * (k + 0.2), o.y + Math.sin(a2) * o.r * (k + 0.2));
          ctx.stroke();
        }
        break;
      }
      case 'fountain': {
        ctx.fillStyle = 'rgba(30,15,5,0.25)';
        ctx.beginPath(); ctx.arc(o.x + 5, o.y + 7, o.r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#9a9a92';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#7d7d76';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r - 8, 0, TAU); ctx.fill();
        // water with a moving shimmer
        ctx.fillStyle = '#2b8fa8';
        ctx.beginPath(); ctx.arc(o.x, o.y, o.r - 14, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(200,240,255,0.5)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const rr = (o.r - 18) * ((Game.time * 0.25 + i / 3) % 1);
          ctx.globalAlpha = 0.5 * (1 - rr / (o.r - 18));
          ctx.beginPath(); ctx.arc(o.x, o.y, rr, 0, TAU); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#b8b8b0';
        ctx.beginPath(); ctx.arc(o.x, o.y, 9, 0, TAU); ctx.fill();
        break;
      }
    }
  },
};

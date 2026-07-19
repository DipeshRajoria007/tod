// Main loop, camera, timescale (bullet time), scoring/combo, state machine.
// States: title -> playing <-> paused; playing -> rewinding -> playing;
// playing -> dying -> gameover -> playing.
const Game = {
  canvas: null, ctx: null,
  dpr: 1, fit: 1, ox: 0, oy: 0,       // design-space -> backing-store mapping
  state: 'title',
  mp: false,                          // true while playing a multiplayer match
  mapKey: 'plaza',                    // map the world is currently built as
  spMap: 'plaza',                     // persisted single-player map choice
  world: null,
  time: 0, timescale: 1,
  camX: 0, camY: 0, zoom: 1,
  mouseWorld: { x: 0, y: 0 },
  score: 0, displayScore: 0, combo: 0, comboT: 0, mult: 1,
  best: 0,
  dyingT: 0,
  _lastBT: false, _prune: false, _lastFrame: 0,

  boot() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());
    Input.init(this.canvas, (cx, cy) => [
      U.clamp((cx - this.ox) / this.fit, 0, CFG.VW),
      U.clamp((cy - this.oy) / this.fit, 0, CFG.VH),
    ]);
    UI.init();
    Level.build();
    Net.init();
    MP.wire();
    try { this.best = parseInt(localStorage.getItem('locura_best') || '0', 10) || 0; } catch (e) { this.best = 0; }
    try { this.spMap = localStorage.getItem('locura_map') || 'plaza'; } catch (e) { this.spMap = 'plaza'; }
    if (!Level.MAPS[this.spMap]) this.spMap = 'plaza';
    this.mapKey = this.spMap;
    this.reset();
    this.state = 'title';
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.state = 'paused';
      // Safari can leave the context 'interrupted' after backgrounding
      if (!document.hidden && AudioSys.ctx) AudioSys.unlock();
    });
    // nudge webfonts so canvas text doesn't fall back forever
    if (document.fonts && document.fonts.load) {
      document.fonts.load('10px "Alfa Slab One"');
      document.fonts.load('10px "Staatliches"');
    }
    this._lastFrame = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  },

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = window.innerWidth, ch = window.innerHeight;
    this.canvas.width = Math.round(cw * this.dpr);
    this.canvas.height = Math.round(ch * this.dpr);
    this.fit = Math.min(cw / CFG.VW, ch / CFG.VH);
    this.ox = (cw - CFG.VW * this.fit) / 2;
    this.oy = (ch - CFG.VH * this.fit) / 2;
  },

  reset() {
    Level.build(this.mapKey);
    const px = Level.W / 2, py = Level.H / 2 + 170;
    this.world = {
      player: Ent.makePlayer(px, py),
      enemies: [], bullets: [], pickups: [], pinatas: [], fuses: [],
    };
    Waves.reset();
    Rewind.clear();
    FX.reset();
    this.score = 0; this.displayScore = 0;
    this.combo = 0; this.comboT = 0; this.mult = 1;
    this.timescale = 1;
    this.camX = px; this.camY = py - 60;
    this.zoom = 1;
  },

  // ============================== SCORING ==============================
  addScore(points, x, y, label = null) {
    this.score += points;
    if (label) FX.floater(x, y, label, { color: CFG.C.gold, scale: 1.25, life: 1.2 });
  },

  registerKill(e, tags = {}) {
    const T = CFG.ENEMIES[e.type];
    this.combo++;
    this.comboT = CFG.COMBO.decay;
    this.mult = Math.min(9, 1 + Math.floor(this.combo / 3));
    let bonus = 0;
    let tag = null;
    if (tags.dive) { bonus += 60; tag = 'SHOOTDODGE'; }
    if (tags.bt) { bonus += 40; tag = tag || 'BULLET TIME'; }
    if (tags.explosion) { bonus += 75; tag = 'KABOOM!'; }
    if (tags.pinata) { bonus += 60; tag = 'PIÑATA BLAST!'; }
    if (tags.tornado) { bonus += 50; tag = 'THE TORNADO!'; }
    if (tags.gold) { bonus += 30; tag = tag || 'GOLDEN'; }
    const points = (T.score + bonus) * this.mult;
    this.score += points;

    UIState.comboPitch = this.combo;
    AudioSys.sfx('combo');
    FX.floater(e.x, e.y - 18, `+${points}`, {
      color: bonus > 0 ? CFG.C.gold : CFG.C.paper,
      sub: tag, scale: 1 + Math.min(0.5, this.combo * 0.04),
    });
    // named streaks get a louder center-screen celebration
    for (const [threshold, name] of CFG.COMBO.tags) {
      if (this.combo === threshold) {
        AudioSys.sfx('bigCombo');
        FX.floater(this.world.player.x, this.world.player.y - 52, name, {
          color: CFG.C.hot, scale: 2, life: 1.3,
        });
      }
    }
    this._prune = true;
  },

  resetCombo() {
    if (this.combo >= 6) FX.floater(this.world.player.x, this.world.player.y - 40, 'COMBO LOST', { color: '#c0c0c0' });
    this.combo = 0; this.comboT = 0; this.mult = 1;
    UIState.comboPitch = 0;
  },

  // taking a hit hurts the combo; only heavy hits (machete, blasts) wipe it
  punishCombo(dmg) {
    if (this.combo <= 0) return;
    if (dmg >= 15) { this.resetCombo(); return; }
    this.combo = Math.floor(this.combo / 2);
    this.mult = Math.min(9, 1 + Math.floor(this.combo / 3));
    UIState.comboPitch = this.combo;
    if (this.combo === 0) this.comboT = 0;
  },

  commitBest() {
    if (this.score > this.best) {
      this.best = this.score;
      try { localStorage.setItem('locura_best', String(this.best)); } catch (e) { /* private mode */ }
    }
  },

  onPlayerDeath() {
    if (this.mp) { MP.onLocalDeath(); return; } // no rebound in MP; world keeps running
    if (Rewind.canRebound()) { Rewind.start(); return; }
    this.state = 'dying';
    this.dyingT = 1.5;
    FX.gib(this.world.player.x, this.world.player.y);
    Level.stampBlood(this.world.player.x, this.world.player.y, true);
    AudioSys.sfx('gameover');
  },

  // ============================== LOOP ==============================
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    // clamp both ways: rAF's first timestamp can predate boot()'s performance.now()
    let rawDt = U.clamp((now - this._lastFrame) / 1000, 0, 0.05);
    this._lastFrame = now;
    this.time += rawDt;

    // hitstop: freeze the world, keep rendering. Do NOT clear input here —
    // presses buffer in Input.pressed and fire on the first unfrozen frame.
    if (FX.hitstopT > 0 && this.state === 'playing') {
      FX.hitstopT -= rawDt;
      this.render();
      return;
    }
    // devicePixelRatio can change without a resize event (window moved between displays)
    if (Math.min(2, window.devicePixelRatio || 1) !== this.dpr) this.resize();

    this.handleGlobalKeys();
    this.update(rawDt);
    AudioSys.updateMusic();
    this.render();
    Input.endFrame();
  },

  handleGlobalKeys() {
    if (Input.textActive) return; // typing in a canvas text field: hotkeys off
    if (Input.pressed.has('KeyM')) AudioSys.toggleMute();
    if (Input.pressed.has('KeyP') || Input.pressed.has('Escape')) {
      if (this.state === 'playing') this.state = 'paused';
      else if (this.state === 'paused') this.state = 'playing';
    }
    if (Input.pressed.has('KeyR') && (this.state === 'playing' || this.state === 'paused' || this.state === 'gameover')) {
      this.commitBest();
      this.reset();
      this.state = 'playing';
      AudioSys.startMusic();
    }
  },

  update(rawDt) {
    const p = this.world.player;

    switch (this.state) {
      case 'title': {
        this.timescale = 1;
        FX.update(rawDt);
        const mapDir = (MPUI.click(MPUI.R.titleMapL) || Input.pressed.has('ArrowLeft')) ? -1
          : (MPUI.click(MPUI.R.titleMapR) || Input.pressed.has('ArrowRight')) ? 1 : 0;
        if (mapDir) {
          this.spMap = MPUI.cycle(Level.MAP_KEYS, this.spMap, mapDir);
          try { localStorage.setItem('locura_map', this.spMap); } catch (e) { /* private mode */ }
          this.mapKey = this.spMap;
          this.reset(); // instant arena preview behind the title
          AudioSys.sfx('click');
        } else if (MPUI.click(MPUI.R.titleSolo) || Input.pressed.has('Enter')) {
          this.reset();
          this.state = 'playing';
          Input.mouse.down = false; // the starting click must not fire the gun
          AudioSys.unlock();
          AudioSys.startMusic();
          AudioSys.sfx('click');
        } else if (MPUI.click(MPUI.R.titleMp)) {
          Input.mouse.down = false;
          AudioSys.unlock();
          if (MPUI.netReady()) { AudioSys.sfx('click'); MPUI.enterMp(); }
          else AudioSys.sfx('dryfire');
        }
        break;
      }
      case 'mpName': case 'mpMenu': case 'mpJoin': case 'mpLobby': {
        this.timescale = 1;
        FX.update(rawDt);
        MPUI.update(rawDt);
        break;
      }
      case 'mpCountdown': case 'mpPlaying': case 'mpScoreEnd': {
        this.timescale = 1;
        if (this.state === 'mpPlaying' && this.mp && MP.respawnT <= 0 && !MPUI.modalOpen) {
          Ent.updatePlayer(rawDt, rawDt);
        } else if (this.mp) {
          // player is held (dead / quit modal): vulnerability timers must not
          // freeze, or an open modal would grant indefinite spawn protection
          const p = this.world.player;
          p.iframes = Math.max(0, p.iframes - rawDt);
          p.hurtT = Math.max(0, p.hurtT - rawDt);
          p.fireT -= rawDt;
          p.dive.cd -= rawDt;
          if (p.dive.active) {
            p.dive.t += rawDt;
            if (p.dive.t >= CFG.PLAYER.diveTime) p.dive.active = false;
          }
        }
        Ent.updateBullets(rawDt, rawDt);
        Ent.updateFuses(rawDt); // owner-side barrel chains (receivers get 'obst' events)
        if (this.state !== 'mpScoreEnd') Ent.updatePickups(rawDt, rawDt);
        FX.update(rawDt);
        if (this.mp) MP.update(rawDt);
        MPUI.update(rawDt);
        this.updateCamera(rawDt);
        break;
      }
      case 'paused':
        if (Input.mouse.clicked) { this.state = 'playing'; Input.mouse.down = false; }
        break;
      case 'gameover': {
        FX.update(rawDt);
        if (Input.mouse.clicked) {
          this.reset();
          this.state = 'playing';
          Input.mouse.down = false;
          AudioSys.sfx('click');
        }
        break;
      }
      case 'rewinding': {
        Rewind.update(rawDt);
        FX.update(rawDt);
        this.updateCamera(rawDt);
        break;
      }
      case 'dying': {
        this.timescale = U.damp(this.timescale, 0.16, 8, rawDt);
        this.zoom = U.damp(this.zoom, 1.35, 4, rawDt);
        const dt = rawDt * this.timescale;
        FX.update(dt);
        Ent.updateBullets(dt, dt);
        this.dyingT -= rawDt;
        if (this.dyingT <= 0) {
          this.state = 'gameover';
          this.commitBest();
        }
        this.updateCamera(rawDt);
        break;
      }
      case 'playing': {
        // timescale: held bullet-time slows fully (costs meter); dives get a
        // milder free slow-mo so dive-spam doesn't replace the meter economy
        let target = 1;
        if (p.wantsBT) target = CFG.PLAYER.btScale;
        else if (p.dive.active) target = CFG.PLAYER.diveScale;
        this.timescale = U.damp(this.timescale, target, 14, rawDt);
        const inBT = this.timescale < 0.9;
        if (inBT !== this._lastBT) { AudioSys.setTimescale(this.timescale); this._lastBT = inBT; }
        this.zoom = U.damp(this.zoom, inBT ? 1.06 : 1, 5, rawDt);

        const dt = rawDt * this.timescale;
        const pdt = rawDt * (this.timescale + (1 - this.timescale) * CFG.PLAYER.btPlayerBoost);

        Ent.updatePlayer(pdt, rawDt);
        Ent.updateEnemies(dt);
        Ent.updateBullets(dt, pdt);
        Ent.updatePickups(dt, rawDt);
        Ent.updatePinatas(dt);
        Ent.updateFuses(dt);
        Waves.update(dt);
        FX.update(dt);

        // combo decay
        if (this.combo > 0) {
          this.comboT -= dt;
          if (this.comboT <= 0) this.resetCombo();
        }

        Rewind.capture(rawDt);
        if (this._prune) {
          this._prune = false;
          this.world.enemies = this.world.enemies.filter((e) => e.alive);
        }
        this.updateCamera(rawDt);
        break;
      }
    }

    this.displayScore = Math.round(U.damp(this.displayScore, this.score, 10, rawDt));
    // keep mouseWorld fresh for aiming even while paused
    this.mouseWorld.x = this.camX + (Input.mouse.x - CFG.VW / 2) / this.zoom;
    this.mouseWorld.y = this.camY + (Input.mouse.y - CFG.VH / 2) / this.zoom;
  },

  updateCamera(rawDt) {
    const p = this.world.player;
    const lookX = p.x + (this.mouseWorld.x - p.x) * 0.24;
    const lookY = p.y + (this.mouseWorld.y - p.y) * 0.24;
    this.camX = U.damp(this.camX, lookX, 7, rawDt);
    this.camY = U.damp(this.camY, lookY, 7, rawDt);
    const hw = CFG.VW / 2 / this.zoom, hh = CFG.VH / 2 / this.zoom;
    this.camX = U.clamp(this.camX, hw, Level.W - hw);
    this.camY = U.clamp(this.camY, hh, Level.H - hh);
  },

  // ============================== RENDER ==============================
  render() {
    const ctx = this.ctx;
    // letterbox clear
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#140905';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // design-space transform + clip
    ctx.setTransform(this.dpr * this.fit, 0, 0, this.dpr * this.fit, this.dpr * this.ox, this.dpr * this.oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, CFG.VW, CFG.VH);
    ctx.clip();

    // ---- world ----
    const [shx, shy] = FX.shakeOffset();
    ctx.save();
    ctx.translate(CFG.VW / 2, CFG.VH / 2);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX + shx, -this.camY + shy);

    ctx.drawImage(Level.ground, 0, 0);

    // pickups sit on the ground, under everything
    for (const pk of this.world.pickups) Ent.drawPickup(ctx, pk);

    // painter's sort: obstacles + entities by baseline y
    const drawables = [];
    for (const o of Level.obstacles) {
      if (!o.alive) continue;
      const baseY = o.type === 'rect' ? o.y + o.h : o.y + o.r;
      drawables.push({ y: baseY, draw: () => Ent.drawObstacle(ctx, o) });
    }
    for (const e of this.world.enemies) {
      if (!e.alive) continue;
      drawables.push({ y: e.y + e.r, draw: () => Ent.drawEnemy(ctx, e) });
    }
    if (this.state !== 'gameover' && this.state !== 'dying' && !(this.mp && MP.respawnT > 0)) {
      const p = this.world.player;
      const style = this.mp ? MP.localStyle() : null;
      drawables.push({ y: p.y + p.r, draw: () => Ent.drawPlayer(ctx, p, style) });
    }
    if (this.mp) {
      for (const id in MP.ghosts) {
        const g = MP.ghosts[id];
        if (g.dead || g.stale || !g.hasState) continue;
        drawables.push({ y: g.y + g.r, draw: () => { Ent.drawPlayer(ctx, g, g.style); MP.drawNameplate(ctx, g); } });
      }
    }
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.draw();

    for (const pi of this.world.pinatas) Ent.drawPinata(ctx, pi);
    for (const b of this.world.bullets) Ent.drawBullet(ctx, b);
    FX.renderWorld(ctx);
    ctx.restore();

    // night maps: lantern-radius vision, over the world and under the HUD
    if (Level.mod().night && (this.state === 'playing' || this.state === 'paused'
      || this.state === 'rewinding' || this.state === 'dying'
      || this.state === 'mpPlaying' || this.state === 'mpCountdown')) {
      UI.drawNight(ctx);
    }

    // ---- UI / overlays ----
    if (this.state === 'playing' || this.state === 'paused' || this.state === 'rewinding' || this.state === 'dying') {
      UI.drawHUD(ctx);
    }
    if (this.state === 'title') UI.drawTitle(ctx);
    if (this.state === 'paused') UI.drawPause(ctx);
    if (this.state === 'gameover') UI.drawGameOver(ctx);
    if (this.state === 'rewinding') UI.drawRewindOverlay(ctx);
    if (this.state === 'mpName') UI.drawMpName(ctx);
    if (this.state === 'mpMenu') UI.drawMpMenu(ctx);
    if (this.state === 'mpJoin') UI.drawMpJoin(ctx);
    if (this.state === 'mpLobby') UI.drawLobby(ctx);
    if (this.state === 'mpPlaying' || this.state === 'mpCountdown') UI.drawMpHUD(ctx);
    if (this.state === 'mpCountdown') UI.drawMpCountdown(ctx);
    if (this.state === 'mpScoreEnd') UI.drawMpMatchEnd(ctx);
    UI.drawGrade(ctx);
    if (this.state.startsWith('mp')) MPUI.drawOverlays(ctx);
    if (this.state === 'playing' || this.state === 'title' || this.state === 'gameover' || this.state === 'paused'
      || this.state.startsWith('mp')) {
      UI.drawCrosshair(ctx);
    }
    ctx.restore();
  },
};

window.addEventListener('DOMContentLoaded', () => Game.boot());

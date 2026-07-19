// Multiplayer session layer: lobby roster, match lifecycle (FFA / team
// deathmatch), ghost replication, and the host's light services (clock,
// pickups, end conditions). Transport is js/net.js; screens are js/mpui.js.
//
// Topology: every peer simulates ONLY its own player — remote players are
// interpolated "ghosts" fed by 20Hz state ticks. Shots replicate as events
// carrying resolved pellet angles; every client simulates remote bullets
// locally, but only YOUR client damages YOUR player (victim-authoritative),
// then broadcasts the hit/death so everyone's scoreboard agrees. The lobby
// host only owns: roster/config, the start signal, the match clock, pickup
// spawns/claims, and declaring the end. Host migration = lowest peer id.
const MP = {
  phase: 'lobby',          // lobby | countdown | playing | ended  (host-driven)
  hostId: null,
  players: {},             // peerId -> {n, t, spec}  (roster incl. self; host-authoritative)
  cfg: { mode: 'ffa', frag: 10, time: 300, map: 'plaza' },
  ghosts: {},              // peerId -> ghost (player-shaped so Ent.drawPlayer works on it)
  scores: {},              // peerId -> {n, t, k, d, gone}  (match roster, from death events)
  teamScore: [0, 0],
  feed: [],                // newest-first [{t, type:'kill'|'join'|'leave', kn, vn, kt, vt}]
  events: [],              // drainable queue for UI banners
  clockT: null, countdownT: 0, endT: 0,
  endInfo: null,           // {win:{type:'player'|'team'|'tie', id?, team?, name?}, b: board}
  respawnT: 0, lastKillerName: null, lastAttacker: null, selfSpectating: false,
  myName: 'PLAYER',
  matchSeats: {},          // peerId -> FFA color slot
  WKEYS: Object.keys(CFG.WEAPONS),
  _tickAcc: 0, _seq: 0, _clockAcc: 1, _pkAcc: 6, _pkN: 0, _pkClaimed: {}, _pkCd: 0,
  _pkLive: {},             // host-side ledger {id: {x, y, exp}} — independent of Game.world
  _hbLast: 0,

  isHost() { return this.hostId != null && this.hostId === Net.selfId; },
  wIdx(k) { const i = this.WKEYS.indexOf(k); return i < 0 ? 0 : i; },
  myTeam() { const s = this.scores[Net.selfId]; return s ? s.t : -1; },
  isFriendly(peerId) {
    if (this.cfg.mode !== 'tdm') return false;
    const a = this.scores[peerId], b = this.scores[Net.selfId];
    return !!(a && b && a.t === b.t);
  },

  // ============================== WIRING ==============================
  wire() {
    Net.onPeerJoin = (id) => this.onPeerJoin(id);
    Net.onPeerLeave = (id) => this.onPeerLeave(id);
    const H = Net.handlers;
    H.hello = (d, id) => this.onHello(d, id);
    H.lobby = (d, id) => this.onLobby(d, id);
    H.start = (d, id) => { if (!this.hostId || id === this.hostId) this.startMatch(d); };
    H.st = (d, id) => this.onState(d, id);
    H.shot = (d, id) => this.onShot(d, id);
    H.hit = (d, id) => this.onHit(d, id);
    H.death = (d, id) => this.onDeath(d, id);
    H.spawn = (d, id) => this.onSpawn(d, id);
    H.pkSpawn = (d) => this.onPkSpawn(d);
    H.pkClaim = (d, id) => this.onPkClaim(d, id);
    H.pkTaken = (d) => this.onPkTaken(d);
    H.obst = (d, id) => this.onObst(d, id);
    H.clock = (d) => { this.clockT = d.t; };
    H.end = (d) => this.onEnd(d);
    H.quit = (d, id) => this.onQuit(d, id);
    // rAF stops in hidden tabs, which would freeze a backgrounded host's clock,
    // end conditions, pickups and podium auto-return for the whole room. This
    // timer only acts while the tab is hidden; the rAF paths own it otherwise.
    this._hbLast = performance.now();
    setInterval(() => {
      const now = performance.now();
      const dt = Math.min(2, (now - this._hbLast) / 1000);
      this._hbLast = now;
      if (!document.hidden || !Net.room || !this.isHost()) return;
      if (this.phase === 'countdown') {
        this.countdownT -= dt;
        if (this.countdownT <= 0) { this.phase = 'playing'; this.checkEnd(); }
      }
      if (this.phase === 'playing') {
        if (this.clockT != null) {
          this.clockT = Math.max(0, this.clockT - dt);
          this._clockAcc -= dt;
          if (this._clockAcc <= 0) { this._clockAcc = 1; Net.send('clock', { t: Math.round(this.clockT * 10) / 10 }); }
          if (this.clockT <= 0) this.endMatch();
        }
        this.hostPickups(dt);
      }
      if (this.phase === 'ended') {
        this.endT = Math.max(0, this.endT - dt);
        if (this.endT <= 0) this.returnToLobby();
      }
    }, 250);
  },

  // ============================== ROOM LIFECYCLE ==============================
  create(name) {
    const code = Net.create();
    if (!code) return false;
    this._resetRoom();
    this.myName = this._clean(name);
    this.hostId = Net.selfId;
    this.players[Net.selfId] = { n: this.myName, t: 0, spec: false };
    const mk = this.cfg.map || 'plaza'; // cfg persists between rooms: preview it
    if (Game.mapKey !== mk) { Game.mapKey = mk; Game.reset(); }
    return true;
  },

  join(code, name) {
    if (!Net.join(code)) return false;
    this._resetRoom();
    this.myName = this._clean(name);
    return true;
  },

  leaveRoom() {
    Net.leave();
    this._resetRoom();
    this._exitMatch();
    if (Game.mapKey !== Game.spMap) { // back to the single-player selection
      Game.mapKey = Game.spMap;
      Game.reset();
    }
  },

  _resetRoom() {
    this.phase = 'lobby';
    this.hostId = null;
    this.players = {};
    this.scores = {};
    this.feed.length = 0;
    this.events.length = 0;
    this.endInfo = null;
    this.selfSpectating = false;
  },

  _clean(name) {
    const n = String(name || '').toUpperCase().replace(/[^A-Z0-9 !¡?¿._-]/g, '').trim();
    return (n || 'PLAYER').slice(0, CFG.MP.NAME_MAX);
  },

  onPeerJoin(id) {
    // announce myself to the newcomer; the host answers with a lobby snapshot
    Net.send('hello', { n: this.myName, t: -1, v: CFG.MP.PROTO }, id);
  },

  onPeerLeave(id) {
    const pl = this.players[id];
    const name = pl ? pl.n : (this.scores[id] ? this.scores[id].n : null);
    delete this.players[id];
    if (this.scores[id]) this.scores[id].gone = true;
    if (Game.mp) {
      delete this.ghosts[id];
      Game.world.bullets = Game.world.bullets.filter((b) => b.own !== id);
      if (name) this.feed.unshift({ t: Game.time, type: 'leave', vn: name });
    } else if (name) this.events.push({ type: 'peerLeave', name });
    if (id === this.hostId) {
      this.hostId = this._electHost();
      if (this.isHost()) {
        this.events.push({ type: 'youAreHost' });
        this._clockAcc = 0; // adopt the clock/pickup duties from local prediction
        this._pkAcc = Math.min(this._pkAcc, CFG.MP.PICKUP_EVERY);
      } else {
        const h = this.players[this.hostId];
        this.events.push({ type: 'hostChange', name: h ? h.n : '???' });
      }
    }
    if (this.isHost()) { this.broadcastLobby(); this.checkEnd(); }
  },

  // prefer active match participants, then rostered players, then any peer —
  // a mid-match joiner (or a room-full reject that is still a transport peer)
  // must never inherit the match clock with an empty scoreboard. The roster +
  // spec flags are host-broadcast, so every client elects the same peer.
  _electHost() {
    const ids = [Net.selfId, ...Object.keys(Net.peers)];
    const lowest = (list) => (list.length ? list.reduce((a, b) => (b < a ? b : a)) : null);
    if (this.phase !== 'lobby') {
      const active = ids.filter((pid) => this.players[pid] && !this.players[pid].spec);
      const h = lowest(active);
      if (h) return h;
    }
    return lowest(ids.filter((pid) => this.players[pid])) || Net.lowestId();
  },

  onHello(d, id) {
    if (d.v !== CFG.MP.PROTO) return; // different game version: pretend not to hear them
    if (!this.isHost()) return;       // roster is host-authoritative
    const known = this.players[id];
    if (!known && Object.keys(this.players).length >= CFG.MP.MAX_PLAYERS) return; // room full
    const name = known ? known.n : this._dedupe(this._clean(d.n));
    const team = d.t != null && d.t >= 0 ? d.t : (known ? known.t : this._autoTeam());
    this.players[id] = { n: name, t: team, spec: known ? known.spec : this.phase !== 'lobby' };
    if (!known) {
      if (Game.mp) this.feed.unshift({ t: Game.time, type: 'join', vn: name });
      else this.events.push({ type: 'peerJoin', name });
    }
    this.broadcastLobby();
  },

  _dedupe(name) {
    const taken = new Set(Object.values(this.players).map((p) => p.n));
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) {
      const cand = (name.slice(0, CFG.MP.NAME_MAX - 2) + ' ' + i).trim();
      if (!taken.has(cand)) return cand;
    }
  },

  _autoTeam() {
    let a = 0, b = 0;
    for (const id in this.players) {
      if (this.players[id].spec) continue;
      if (this.players[id].t === 0) a++; else b++;
    }
    return a <= b ? 0 : 1;
  },

  broadcastLobby() {
    if (!this.isHost()) return;
    const ros = [];
    for (const id in this.players) {
      const p = this.players[id];
      ros.push({ id, n: p.n, t: p.t, s: p.spec ? 1 : 0 });
    }
    Net.send('lobby', { cfg: this.cfg, ros, ph: this.phase });
  },

  onLobby(d, from) {
    // not in the roster yet (hello still in flight) or rejected (room full /
    // version mismatch): keep waiting — the join screen's timeout gives up
    if (!d.ros.some((r) => r.id === Net.selfId)) return;
    this.hostId = from;
    const prevMap = this.cfg && this.cfg.map;
    this.cfg = d.cfg;
    if (!Game.mp && d.cfg.map && d.cfg.map !== prevMap && Level.MAPS[d.cfg.map]) {
      Game.mapKey = d.cfg.map; // mirror the host's pick in the lobby backdrop
      Game.reset();
    }
    this.players = {};
    for (const r of d.ros) this.players[r.id] = { n: r.n, t: r.t, spec: !!r.s };
    const me = this.players[Net.selfId];
    this.myName = me.n; // host may have deduped it
    this.selfSpectating = me.spec;
    Net.markReady();
    if (d.ph === 'lobby' && this.phase !== 'lobby') {
      // the match wrapped up (or the host reset): everyone back to the vestidor
      this.phase = 'lobby';
      if (Game.mp) this._exitMatch(); else this.selfSpectating = false;
    } else if (!Game.mp) {
      this.phase = d.ph; // spectators/late joiners mirror the host's phase
    }
  },

  // ---- lobby mutations (UI calls these) ----
  setConfig(patch) {
    if (!this.isHost() || this.phase !== 'lobby') return;
    Object.assign(this.cfg, patch);
    this.broadcastLobby();
    if (patch.map && !Game.mp) { // live arena preview behind the lobby
      Game.mapKey = patch.map;
      Game.reset();
    }
  },

  setTeam(t) {
    const me = this.players[Net.selfId];
    if (this.isHost()) {
      if (me) { me.t = t; this.broadcastLobby(); }
    } else {
      Net.send('hello', { n: this.myName, t, v: CFG.MP.PROTO }, this.hostId);
    }
  },

  requestStart() {
    if (!this.isHost() || this.phase !== 'lobby') return;
    const active = Object.keys(this.players).filter((id) => !this.players[id].spec);
    if (active.length < 2) return;
    if (this.cfg.mode === 'tdm') {
      const a = active.filter((id) => this.players[id].t === 0).length;
      if (a === 0 || a === active.length) return;
    }
    // spawn order: group by team so TDM squads start near each other
    const order = active.slice().sort((x, y) => (this.players[x].t - this.players[y].t) || (x < y ? -1 : 1));
    const sp = {}, teams = {};
    order.forEach((id, i) => { sp[id] = i; teams[id] = this.players[id].t; });
    const msg = { cfg: { ...this.cfg }, teams, sp };
    Net.send('start', msg);
    this.startMatch(msg);
    this.broadcastLobby(); // now carries ph:'countdown' for anyone mid-connect
  },

  returnToLobby() {
    if (!this.isHost()) return;
    this.phase = 'lobby';
    for (const id in this.players) this.players[id].spec = false;
    this.selfSpectating = false;
    this.broadcastLobby();
    this._exitMatch();
  },

  // player quits an ongoing match but stays in the room, spectating from the lobby
  leaveMatch() {
    Net.send('quit', {});
    this.selfSpectating = true;
    if (this.players[Net.selfId]) this.players[Net.selfId].spec = true;
    if (this.scores[Net.selfId]) this.scores[Net.selfId].gone = true;
    this._exitMatch(true);
    if (this.isHost()) { this.broadcastLobby(); this.checkEnd(); }
  },

  onQuit(d, id) {
    const pl = this.players[id];
    if (this.scores[id]) this.scores[id].gone = true;
    if (pl) pl.spec = true;
    if (Game.mp) {
      const g = this.ghosts[id];
      if (g && g.hasState) FX.dust(g.x, g.y, 6);
      delete this.ghosts[id];
      Game.world.bullets = Game.world.bullets.filter((b) => b.own !== id);
      this.feed.unshift({ t: Game.time, type: 'leave', vn: pl ? pl.n : '???' });
    }
    if (this.isHost()) { this.broadcastLobby(); this.checkEnd(); }
  },

  _exitMatch(keepSpectate = false) {
    const was = Game.mp;
    Game.mp = false;
    this.ghosts = {};
    this.respawnT = 0;
    this.lastKillerName = null;
    if (!keepSpectate) this.selfSpectating = false;
    if (was) {
      Game.reset(); // fresh single-player-shaped world as the lobby backdrop
      AudioSys.stopMusic(); // combat music must not follow you into the lobby
    }
  },

  // ============================== MATCH LIFECYCLE ==============================
  startMatch(d) {
    this.cfg = d.cfg;
    this.endInfo = null; this.endT = 0;
    this.feed.length = 0;
    this.teamScore = [0, 0];
    this.scores = {}; this.matchSeats = {};
    this.clockT = d.cfg.time || null;
    this._clockAcc = 1; this._pkAcc = 6; this._pkClaimed = {}; this._pkLive = {}; this._pkCd = 0; this._seq = 0;
    const ids = Object.keys(d.sp).sort();
    ids.forEach((id, i) => { this.matchSeats[id] = i % CFG.MP.COLORS.length; });
    for (const id of ids) {
      const pl = this.players[id] || { n: '???', t: 0 };
      this.scores[id] = { n: pl.n, t: d.teams[id] || 0, k: 0, d: 0, gone: false };
    }
    this.phase = 'countdown';
    this.countdownT = 3.999;
    if (!(Net.selfId in d.sp)) { this.selfSpectating = true; return; } // arrived a beat too late
    this.selfSpectating = false;
    Game.mp = true;
    // the start message is the single source of truth for the arena — identical
    // obstacle ids on every client is what obstacle-damage sync rides on
    Game.mapKey = (d.cfg && d.cfg.map) || 'plaza';
    Game.reset();
    this.ghosts = {};
    for (const id of ids) {
      if (id === Net.selfId) continue;
      this.ghosts[id] = this.makeGhost(id);
      this.ghosts[id].iframes = CFG.MP.SPAWN_IFRAMES + 4; // mirror everyone's start protection
    }
    const pts = this.spawnPoints();
    const [sx, sy] = pts[d.sp[Net.selfId] % pts.length];
    const p = Game.world.player;
    [p.x, p.y] = Level.collideCircle(sx, sy, p.r);
    p.iframes = CFG.MP.SPAWN_IFRAMES + 4; // covers the countdown
    this.respawnT = 0; this.lastKillerName = null; this.lastAttacker = null;
    Game.camX = p.x; Game.camY = p.y;
  },

  update(rawDt) {
    Net.update(rawDt);
    if (this.phase === 'countdown') {
      this.countdownT -= rawDt;
      if (this.countdownT <= 0) {
        this.phase = 'playing';
        this.checkEnd(); // opponents may have quit during the countdown
      }
    }
    if (this.phase === 'ended') {
      this.endT = Math.max(0, this.endT - rawDt);
      if (this.isHost() && this.endT <= 0) this.returnToLobby();
    }
    // outgoing state ticks
    this._tickAcc += rawDt;
    const step = 1 / CFG.MP.TICK;
    if (this._tickAcc >= step) { this._tickAcc %= step; this.sendState(); }
    this.updateGhosts(rawDt);
    // respawn countdown
    if (this.respawnT > 0 && this.phase === 'playing') {
      this.respawnT -= rawDt;
      if (this.respawnT <= 0) this.respawn();
    }
    // match clock: every client predicts, the host corrects at 1Hz
    if (this.phase === 'playing' && this.clockT != null) {
      this.clockT = Math.max(0, this.clockT - rawDt);
      if (this.isHost()) {
        this._clockAcc -= rawDt;
        if (this._clockAcc <= 0) { this._clockAcc = 1; Net.send('clock', { t: Math.round(this.clockT * 10) / 10 }); }
        if (this.clockT <= 0) this.endMatch();
      }
    }
    if (this.isHost() && this.phase === 'playing') this.hostPickups(rawDt);
    this._pkCd = Math.max(0, this._pkCd - rawDt);
    if (this.feed.length > 24) this.feed.length = 24;
  },

  // phase/clock bookkeeping while sitting in the lobby (spectators, and a host
  // who quit mid-match but still owes the room its clock + end-of-match calls)
  lobbyTick(rawDt) {
    Net.update(rawDt);
    if (Game.mp) return; // participants run the full update() instead
    if (this.phase === 'countdown') {
      this.countdownT -= rawDt;
      if (this.countdownT <= 0) {
        this.phase = 'playing';
        this.checkEnd();
      }
    }
    if (this.phase === 'playing' && this.clockT != null) {
      this.clockT = Math.max(0, this.clockT - rawDt);
      if (this.isHost()) {
        this._clockAcc -= rawDt;
        if (this._clockAcc <= 0) { this._clockAcc = 1; Net.send('clock', { t: Math.round(this.clockT * 10) / 10 }); }
        if (this.clockT <= 0) this.endMatch();
      }
    }
    if (this.isHost() && this.phase === 'playing') this.hostPickups(rawDt);
    if (this.phase === 'ended') {
      this.endT = Math.max(0, this.endT - rawDt);
      if (this.isHost() && this.endT <= 0) this.returnToLobby();
    }
  },

  // ============================== STATE REPLICATION ==============================
  sendState() {
    if (!Game.mp) return;
    const p = Game.world.player;
    let f = 0;
    if (p.dive.active) f |= 1;
    if (p.moving) f |= 2;
    if (this.respawnT > 0) f |= 4;
    Net.send('st', {
      q: this._seq++, t: Math.round(performance.now()),
      x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10,
      a: Math.round(p.aim * 1000) / 1000,
      h: Math.max(0, Math.round(p.hp)), w: this.wIdx(Ent.currentWeapon(p)), f,
    });
  },

  onState(d, id) {
    if (!Game.mp) return;
    let g = this.ghosts[id];
    if (!g) {
      if (!this.scores[id]) return; // not a participant in this match
      g = this.ghosts[id] = this.makeGhost(id);
    }
    if (d.q <= g.lastQ) return;
    g.lastQ = d.q;
    g.lastRecvAt = performance.now();
    g.hp = d.h;
    g.weapon = this.WKEYS[d.w] || 'pistols';
    const wasDead = g.dead;
    g.dead = !!(d.f & 4);
    if (wasDead && !g.dead) { g.buf.length = 0; g.clock = null; } // respawned: snap, don't glide from the corpse
    g.buf.push({ t: d.t, x: d.x, y: d.y, a: d.a, f: d.f });
    if (g.buf.length > 40) g.buf.shift();
  },

  makeGhost(id) {
    return {
      id,
      name: this.scores[id] ? this.scores[id].n : (this.players[id] ? this.players[id].n : '???'),
      team: this.scores[id] ? this.scores[id].t : 0,
      x: 0, y: 0, r: CFG.PLAYER.r, aim: 0, hp: CFG.PLAYER.hp, maxHp: CFG.PLAYER.hp,
      weapon: 'pistols', ammo: {}, loco: null, locoActive: null,
      dive: { active: false, t: 0, dx: 1, dy: 0 }, iframes: 0,
      walkT: 0, moving: false, recoil: 0,
      dead: false, hasState: false, stale: false, lastQ: -1, clock: null,
      buf: [], lastRecvAt: performance.now(),
      style: this.styleFor(id),
    };
  },

  styleFor(id) {
    if (this.cfg.mode === 'tdm') {
      const t = this.scores[id] ? this.scores[id].t : 0;
      return CFG.MP.TEAMS[t] || CFG.MP.TEAMS[0];
    }
    return CFG.MP.COLORS[this.matchSeats[id] != null ? this.matchSeats[id] : 0];
  },

  localStyle() { return this.styleFor(Net.selfId); },

  updateGhosts(rawDt) {
    const now = performance.now();
    for (const id in this.ghosts) {
      const g = this.ghosts[id];
      g.stale = now - g.lastRecvAt > CFG.MP.STALE_MS;
      g.iframes = Math.max(0, g.iframes - rawDt);
      const buf = g.buf;
      if (!buf.length) continue;
      g.hasState = true;
      const newest = buf[buf.length - 1];
      // local playback clock chases (newest - INTERP); rebase on big jumps
      const target = newest.t - CFG.MP.INTERP * 1000;
      if (g.clock == null || Math.abs(target - g.clock) > 250) g.clock = target;
      else g.clock += rawDt * 1000;
      g.clock = Math.min(g.clock, newest.t + CFG.MP.EXTRAP_MAX * 1000);
      // bracketing snapshots
      let a = buf[0], b = null;
      for (let i = buf.length - 1; i >= 0; i--) {
        if (buf[i].t <= g.clock) { a = buf[i]; b = buf[i + 1] || null; break; }
      }
      let flags;
      if (b) {
        const k = U.clamp((g.clock - a.t) / Math.max(1, b.t - a.t), 0, 1);
        g.x = U.lerp(a.x, b.x, k);
        g.y = U.lerp(a.y, b.y, k);
        g.aim = U.angLerp(a.a, b.a, k);
        flags = k < 0.5 ? a.f : b.f;
      } else {
        // past the newest snapshot: brief extrapolation, then hold
        const prev = buf[buf.length - 2];
        const over = Math.max(0, Math.min(g.clock - a.t, CFG.MP.EXTRAP_MAX * 1000));
        if (prev && a.t > prev.t) {
          g.x = a.x + ((a.x - prev.x) / (a.t - prev.t)) * over;
          g.y = a.y + ((a.y - prev.y) / (a.t - prev.t)) * over;
        } else { g.x = a.x; g.y = a.y; }
        g.aim = a.a;
        flags = a.f;
      }
      g.moving = !!(flags & 2);
      if (g.moving) g.walkT += rawDt * 9;
      const diving = !!(flags & 1);
      if (diving && !g.dive.active) {
        g.dive.active = true; g.dive.t = 0;
        // direction from the bracket being rendered, not the newest ticks —
        // the ghost lives ~INTERP in the past and must dive the way it faces
        let dx = b ? b.x - a.x : 0, dy = b ? b.y - a.y : 0;
        if (!dx && !dy) { dx = Math.cos(g.aim); dy = Math.sin(g.aim); }
        const len = Math.hypot(dx, dy) || 1;
        g.dive.dx = dx / len; g.dive.dy = dy / len;
      } else if (!diving) g.dive.active = false;
      if (g.dive.active) g.dive.t = Math.min(g.dive.t + rawDt, CFG.PLAYER.diveTime);
    }
  },

  // ============================== COMBAT REPLICATION ==============================
  emitShot(x, y, wkey, angles) {
    Net.send('shot', {
      x: Math.round(x), y: Math.round(y), w: this.wIdx(wkey),
      aa: angles.map((a) => Math.round(a * 1000) / 1000),
    });
  },

  onShot(d, id) {
    if (!Game.mp || !this.scores[id]) return;
    const wkey = this.WKEYS[d.w] || 'pistols';
    const w = CFG.WEAPONS[wkey];
    const team = this.scores[id].t;
    for (const a of d.aa) {
      Ent.spawnBullet({
        x: d.x, y: d.y, vx: Math.cos(a) * w.spd, vy: Math.sin(a) * w.spd,
        dmg: w.dmg, from: 'r', color: w.tracer, own: id, team,
        pierce: wkey === 'golden' ? 3 : 0,
      });
    }
    FX.muzzle(d.x, d.y, d.aa[0], d.aa.length > 1);
    AudioSys.sfx(w.sfx);
  },

  onHit(d, id) {
    if (!Game.mp) return;
    const g = this.ghosts[id];
    if (g) {
      g.hp = d.h;
      if (g.hasState) FX.floater(g.x, g.y - 20, `-${d.d}`, { color: '#ffd9a0', scale: 0.9, life: 0.5 });
    }
    if (d.k === Net.selfId) AudioSys.sfx('combo'); // hit confirm
  },

  onLocalDeath() {
    const p = Game.world.player;
    const killer = this.lastAttacker && this.lastAttacker !== Net.selfId
      && this.scores[this.lastAttacker] ? this.lastAttacker : null;
    Net.send('death', { k: killer });
    this.onDeath({ k: killer }, Net.selfId); // sends never loop back: self-apply
    this.respawnT = CFG.MP.RESPAWN;
    this.lastKillerName = killer ? this.scores[killer].n : null;
    FX.gib(p.x, p.y);
    Level.stampBlood(p.x, p.y, true);
    FX.shake(0.6);
    FX.flash('rgba(200,30,20,0.3)', 0.2);
    AudioSys.sfx('gameover');
  },

  onDeath(d, victimId) {
    const vs = this.scores[victimId];
    if (!vs) return;
    vs.d++;
    let killerName = null, killerTeam = 0;
    if (d.k && d.k !== victimId && this.scores[d.k]) {
      const ks = this.scores[d.k];
      ks.k++;
      killerName = ks.n; killerTeam = ks.t;
      if (this.cfg.mode === 'tdm') this.teamScore[ks.t]++;
    }
    this.feed.unshift({ t: Game.time, type: 'kill', kn: killerName, vn: vs.n, kt: killerTeam, vt: vs.t });
    if (victimId !== Net.selfId && Game.mp) {
      const g = this.ghosts[victimId];
      if (g && g.hasState) {
        FX.gib(g.x, g.y);
        Level.stampBlood(g.x, g.y, true);
        g.dead = true; g.hp = 0;
        AudioSys.sfx('enemyDie');
      }
    }
    if (this.isHost()) this.checkEnd();
  },

  respawn() {
    this.respawnT = 0;
    if (this.phase !== 'playing' || !Game.mp) return; // died into the podium: stay down
    const p = Game.world.player;
    const [x, y] = this.pickSpawn();
    [p.x, p.y] = Level.collideCircle(x, y, p.r);
    p.vx = 0; p.vy = 0;
    p.hp = p.maxHp;
    p.weapon = 'pistols';
    p.ammo = { smg: 0, shotgun: 0, golden: 0 };
    p.fireT = 0.2; p.dive.active = false; p.dive.cd = 0;
    p.iframes = CFG.MP.SPAWN_IFRAMES;
    this.lastKillerName = null; this.lastAttacker = null;
    Game.camX = p.x; Game.camY = p.y;
    Net.send('spawn', { x: Math.round(p.x), y: Math.round(p.y) });
    AudioSys.sfx('dive');
  },

  onSpawn(d, id) {
    const g = this.ghosts[id];
    if (!g) return;
    // 'spawn' and 'st' ride different action channels; if the st dead-flag
    // drop already revived this ghost, a late spawn must not re-blink i-frames
    if (!g.dead && g.hasState) return;
    g.dead = false; g.hp = CFG.PLAYER.hp;
    g.x = d.x; g.y = d.y;
    g.buf.length = 0; g.clock = null;
    g.iframes = CFG.MP.SPAWN_IFRAMES;
    g.hasState = true;
    FX.dust(d.x, d.y, 6);
  },

  spawnPoints() {
    return Level.mapDef().spawns.map(([fx, fy]) => [Level.W * fx, Level.H * fy]);
  },

  pickSpawn() {
    // farthest-from-enemies heuristic over the fixed spawn points
    const pts = this.spawnPoints();
    let best = pts[(Math.random() * pts.length) | 0], bestScore = -1;
    for (const [x, y] of pts) {
      let min = Infinity;
      for (const id in this.ghosts) {
        const g = this.ghosts[id];
        if (g.dead || !g.hasState || g.stale || this.isFriendly(id)) continue;
        min = Math.min(min, U.dist2(x, y, g.x, g.y));
      }
      if (min === Infinity) min = Math.random() * 1e7; // nobody around: any point
      if (min > bestScore) { bestScore = min; best = [x, y]; }
    }
    return best;
  },

  // ============================== HOST SERVICES ==============================
  hostPickups(rawDt) {
    // the ledger, not Game.world, is the source of truth: it keeps working when
    // the acting host is spectating from the lobby (quit or migrated in)
    const now = performance.now();
    for (const id in this._pkLive) if (this._pkLive[id].exp < now) delete this._pkLive[id];
    this._pkAcc -= rawDt;
    if (this._pkAcc > 0) return;
    this._pkAcc = CFG.MP.PICKUP_EVERY;
    if (Object.keys(this._pkLive).length >= CFG.MP.PICKUP_MAX) return;
    const spots = Level.mapDef().pickups.filter(([fx, fy]) => {
      const x = Level.W * fx, y = Level.H * fy;
      for (const id in this._pkLive) {
        if (U.dist2(this._pkLive[id].x, this._pkLive[id].y, x, y) < 60 * 60) return false;
      }
      return true;
    });
    if (!spots.length) return;
    const [fx, fy] = U.pick(spots);
    const d = {
      id: Net.selfId.slice(0, 4) + '-' + (this._pkN++),
      ty: U.pick(CFG.MP.PICKUP_TYPES),
      x: Math.round(Level.W * fx), y: Math.round(Level.H * fy),
    };
    this._pkLive[d.id] = { x: d.x, y: d.y, exp: now + 30000 };
    Net.send('pkSpawn', d);
    this.onPkSpawn(d);
  },

  onPkSpawn(d) {
    if (!Game.mp) return;
    for (const pk of Game.world.pickups) if (pk.id === d.id) return;
    Game.world.pickups.push({ id: d.id, type: d.ty, x: d.x, y: d.y, t: 0, life: 30, locoKind: null });
  },

  tryClaim(pk) {
    if (this._pkCd > 0 || pk.id == null) return;
    this._pkCd = 0.4;
    if (this.isHost()) this.onPkClaim({ id: pk.id }, Net.selfId);
    else Net.send('pkClaim', { id: pk.id }, this.hostId);
  },

  onPkClaim(d, from) {
    // first claim wins; no local-liveness check so claims still resolve after a
    // host migration (the claimer only asks while actually touching the pickup)
    if (!this.isHost() || this._pkClaimed[d.id]) return;
    this._pkClaimed[d.id] = true;
    delete this._pkLive[d.id];
    const msg = { id: d.id, p: from };
    Net.send('pkTaken', msg);
    this.onPkTaken(msg);
  },

  onPkTaken(d) {
    if (!Game.mp) return;
    const list = Game.world.pickups;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === d.id) {
        const pk = list.splice(i, 1)[0];
        if (d.p === Net.selfId) Ent.collectPickup(pk);
        else AudioSys.sfx('pickup');
        return;
      }
    }
  },

  // obstacle sync: whoever OWNS the bullet/explosion applies real damage locally
  // and broadcasts the result; everyone else applies it as fact
  emitObst(o, boom = false) {
    if (!Game.mp) return;
    Net.send('obst', { id: o.id, hp: o.hp, al: o.alive ? 1 : 0, bm: boom ? 1 : 0 });
  },

  onObst(d, from) {
    if (!Game.mp) return;
    let o = Level.obstacles[d.id];
    if (!o || o.id !== d.id) o = Level.obstacles.find((x) => x.id === d.id);
    if (!o) return;
    const wasAlive = o.alive;
    o.hp = d.hp;
    o.alive = !!d.al;
    if (d.bm && wasAlive) this.remoteBoom(o, from);
    else if (!o.alive && wasAlive && o.kind === 'crate') {
      FX.splinters(o.x + o.w / 2, o.y + o.h / 2);
      FX.dust(o.x + o.w / 2, o.y + o.h / 2, 5);
    }
  },

  // cosmetic explosion + local-player-only damage; NO chain scan (the owner
  // broadcasts each chained barrel as its own obst event)
  remoteBoom(o, ownerId) {
    const x = o.x, y = o.y, r = 115, dmg = 95;
    FX.explosion(x, y, r);
    FX.shake(0.55);
    FX.flash('rgba(255,180,60,0.15)', 0.1);
    AudioSys.sfx('boom');
    Level.stampScorch(x, y, r * 0.8);
    if (this.respawnT <= 0 && !this.isFriendly(ownerId)) {
      const p = Game.world.player;
      const dp = U.dist(x, y, p.x, p.y);
      if (dp < r + p.r) {
        Ent.damagePlayer(Math.round(dmg * 0.5 * (1 - U.clamp((dp - 30) / r, 0, 0.7))), x, y, 'blast', ownerId);
      }
    }
  },

  // ============================== RULES / SCORING ==============================
  activeCount() {
    let n = 0;
    for (const id in this.scores) if (!this.scores[id].gone) n++;
    return n;
  },

  _teamAlive() {
    const alive = [0, 0];
    for (const id in this.scores) if (!this.scores[id].gone) alive[this.scores[id].t]++;
    return alive;
  },

  checkEnd() {
    if (this.phase !== 'playing' || !this.isHost()) return;
    if (!Object.keys(this.scores).length) return; // never end a match we're not tracking
    const F = this.cfg.frag;
    let over = this.activeCount() < 2; // everyone else left
    if (!over) {
      if (this.cfg.mode === 'tdm') {
        const alive = this._teamAlive();
        over = alive[0] === 0 || alive[1] === 0
          || this.teamScore[0] >= F || this.teamScore[1] >= F;
      } else for (const id in this.scores) if (this.scores[id].k >= F) { over = true; break; }
    }
    if (over) this.endMatch();
  },

  endMatch() {
    if (this.phase !== 'playing') return;
    const msg = { win: this.computeWinner(), b: this.board() };
    Net.send('end', msg);
    this.onEnd(msg);
  },

  computeWinner() {
    if (this.cfg.mode === 'tdm') {
      // a fully-forfeited team loses outright, whatever the frag totals say
      const alive = this._teamAlive();
      if (alive[0] === 0 && alive[1] > 0) return { type: 'team', team: 1, name: CFG.MP.TEAMS[1].name };
      if (alive[1] === 0 && alive[0] > 0) return { type: 'team', team: 0, name: CFG.MP.TEAMS[0].name };
      if (this.teamScore[0] === this.teamScore[1]) return { type: 'tie' };
      const t = this.teamScore[0] > this.teamScore[1] ? 0 : 1;
      return { type: 'team', team: t, name: CFG.MP.TEAMS[t].name };
    }
    // FFA: players who abandoned the match forfeit their shot at the crown
    let pool = Object.keys(this.scores).filter((id) => !this.scores[id].gone);
    if (!pool.length) pool = Object.keys(this.scores);
    let bid = null, bk = -1, tie = false;
    for (const id of pool) {
      const s = this.scores[id];
      if (s.k > bk) { bk = s.k; bid = id; tie = false; }
      else if (s.k === bk) tie = true;
    }
    if (tie || bid == null || bk <= 0) return { type: 'tie' };
    return { type: 'player', id: bid, name: this.scores[bid].n };
  },

  onEnd(d) {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.endInfo = d;
    this.endT = 12;
    this.respawnT = 0; // dead players watch the podium instead of respawning
  },

  // ============================== UI DATA ==============================
  roster() {
    const out = [];
    for (const id in this.players) {
      const p = this.players[id];
      out.push({
        id, name: p.n, team: p.t, spec: p.spec,
        isHost: id === this.hostId, isSelf: id === Net.selfId,
        ping: id === Net.selfId ? 0 : Net.ping(id),
      });
    }
    out.sort((a, b) => (a.isHost ? -1 : 0) - (b.isHost ? -1 : 0) || (a.name < b.name ? -1 : 1));
    return out;
  },

  board() {
    const out = [];
    for (const id in this.scores) {
      const s = this.scores[id];
      out.push({
        id, n: s.n, t: s.t, k: s.k, d: s.d, gone: s.gone,
        self: id === Net.selfId, ping: id === Net.selfId ? 0 : Net.ping(id),
      });
    }
    out.sort((a, b) => b.k - a.k || a.d - b.d);
    return out;
  },

  leader() { const b = this.board(); return b.length ? b[0] : null; },

  drawNameplate(ctx, g) {
    ctx.save();
    ctx.translate(g.x, g.y - g.r - 16);
    ctx.font = `12px ${CFG.FONT.hud}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    ctx.strokeText(g.name, 0, 0);
    ctx.fillStyle = g.style.rim;
    ctx.fillText(g.name, 0, 0);
    ctx.fillStyle = 'rgba(25,12,5,0.7)';
    ctx.fillRect(-14, 7, 28, 4);
    ctx.fillStyle = g.hp > 30 ? '#7ed957' : '#ff4d33';
    ctx.fillRect(-13, 8, 26 * U.clamp(g.hp / g.maxHp, 0, 1), 2);
    ctx.restore();
  },
};
window.MP = MP;

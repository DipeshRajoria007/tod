// Multiplayer screens + widgets, all canvas-drawn in the game's lucha-poster
// style: title menu buttons, name entry, room-code join, the lobby (vestidor),
// in-match HUD extras (timer, scores, kill feed, TAB scoreboard, respawn),
// countdown, match end, banners and the quit-confirm modal. State/data comes
// from window.MP / window.Net; this file never touches the netcode itself.
const MPUI = {
  name: 'VATO',
  nameBackTo: 'title',
  join: { phase: 'entry', code: '', t: 0 },
  confirm: { open: false },
  banners: [],       // {text, color, t}
  copiedT: 0,
  _endSfx: false, _lastTick: -1,

  get modalOpen() { return this.confirm.open; },

  // library loaded (or still trying) — the title button greys out otherwise
  netReady() { return window.Net && Net.status !== 'loading' && Net.status !== 'unavailable'; },

  // ---- hit-test helpers: one rect table so draw + update can never drift ----
  R: {
    titleSolo: [CFG.VW / 2 - 230, 592, 460, 50],
    titleMp: [CFG.VW / 2 - 230, 652, 460, 50],
    nameOk: [CFG.VW / 2 - 170, 430, 340, 56],
    nameBack: [40, CFG.VH - 88, 200, 48],
    menuCreate: [CFG.VW / 2 - 260, 300, 520, 72],
    menuJoin: [CFG.VW / 2 - 260, 396, 520, 72],
    menuEdit: [CFG.VW / 2 - 170, 500, 340, 40],
    menuBack: [40, CFG.VH - 88, 200, 48],
    joinRetry: [CFG.VW / 2 - 250, 430, 230, 54],
    joinOther: [CFG.VW / 2 + 20, 430, 230, 54],
    joinBack: [40, CFG.VH - 88, 200, 48],
    codeCopy: [CFG.VW / 2 - 220, 66, 440, 92],
    lobbyLeave: [40, CFG.VH - 84, 200, 54],
    lobbyStart: [CFG.VW / 2 - 180, CFG.VH - 96, 360, 66],
    modeFfa: [640, 262, 270, 44],
    modeTdm: [918, 262, 270, 44],
    fragL: [950, 328, 40, 40], fragR: [1120, 328, 40, 40],
    timeL: [950, 388, 40, 40], timeR: [1120, 388, 40, 40],
    teamA: [640, 452, 270, 168], teamB: [918, 452, 270, 168],
    confirmYes: [CFG.VW / 2 - 230, 420, 210, 54],
    confirmNo: [CFG.VW / 2 + 20, 420, 210, 54],
    endBack: [CFG.VW / 2 - 180, 668, 360, 46],
  },
  hot(r) { return U.pointInRect(Input.mouse.x, Input.mouse.y, r[0], r[1], r[2], r[3]); },
  click(r) { return Input.mouse.clicked && this.hot(r); },

  button(ctx, r, label, opts = {}) {
    const { enabled = true, size = 30, fill = CFG.C.paper } = opts;
    const hov = enabled && this.hot(r);
    ctx.save();
    if (!enabled) ctx.globalAlpha = 0.35;
    ctx.translate(r[0] + r[2] / 2, r[1] + r[3] / 2);
    ctx.rotate(hov ? -0.014 : -0.006);
    if (hov) ctx.scale(1.05, 1.05);
    ctx.fillStyle = hov ? CFG.C.hot : 'rgba(25,12,5,0.55)';
    ctx.fillRect(-r[2] / 2, -r[3] / 2, r[2], r[3]);
    ctx.strokeStyle = hov ? CFG.C.gold : 'rgba(246,226,184,0.6)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-r[2] / 2, -r[3] / 2, r[2], r[3]);
    UI.hudFont(ctx, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    ctx.strokeText(label, 0, 2);
    ctx.fillStyle = hov ? '#fff' : fill;
    ctx.fillText(label, 0, 2);
    ctx.restore();
  },

  banner(text, color) { this.banners.push({ text, color: color || CFG.C.gold, t: 4 }); },

  // ---- name persistence ----
  loadName() {
    try { return localStorage.getItem('locura_name') || ''; } catch (e) { return ''; }
  },
  saveName() {
    try { localStorage.setItem('locura_name', this.name); } catch (e) { /* private mode */ }
  },

  // ============================== TEXT FIELD ==============================
  field: {
    mode: null, value: '', max: 12,
    open(mode, initial = '') {
      this.mode = mode;
      this.value = initial;
      this.max = mode === 'code' ? 5 : CFG.MP.NAME_MAX;
      Input.textActive = true;
    },
    close() { this.mode = null; Input.textActive = false; },
    update() { // returns 'submit' | 'back' | null
      for (const ch of Input.typed) {
        if (ch === '\b') { this.value = this.value.slice(0, -1); continue; }
        if (this.value.length >= this.max) continue;
        const up = ch.toUpperCase();
        const ok = this.mode === 'code' ? /^[A-Z]$/.test(up) : /^[A-Z0-9 !¡?¿._-]$/.test(up);
        if (ok) { this.value += up; AudioSys.sfx('click'); }
      }
      if (this.mode === 'code' && this.value.length >= 5) return 'submit';
      if (Input.pressed.has('Enter') && this.value.trim().length > 0) return 'submit';
      if (Input.pressed.has('Escape')) return 'back';
      return null;
    },
    drawName(ctx, cx, y) {
      ctx.save();
      ctx.translate(cx, y);
      ctx.rotate(-0.01);
      ctx.fillStyle = 'rgba(246,226,184,0.92)';
      ctx.fillRect(-260, -40, 520, 80);
      ctx.strokeStyle = CFG.C.ink;
      ctx.lineWidth = 3;
      ctx.strokeRect(-260, -40, 520, 80);
      UI.hudFont(ctx, 40);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const caret = Math.sin(Game.time * 5) > 0 ? '_' : ' ';
      if (this.value) {
        ctx.fillStyle = CFG.C.ink;
        ctx.fillText(this.value + caret, 0, 2);
      } else {
        ctx.fillStyle = 'rgba(42,24,16,0.4)';
        ctx.fillText('ESCRIBE TU NOMBRE' + caret, 0, 2);
      }
      ctx.restore();
    },
    drawCode(ctx, cx, y) {
      const w = 74, h = 92, gap = 14;
      const x0 = cx - (5 * w + 4 * gap) / 2;
      for (let i = 0; i < 5; i++) {
        const x = x0 + i * (w + gap);
        ctx.save();
        ctx.translate(x + w / 2, y);
        ctx.rotate(i % 2 === 0 ? -0.015 : 0.015);
        ctx.fillStyle = 'rgba(246,226,184,0.92)';
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = CFG.C.ink;
        ctx.lineWidth = 3;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        const chr = this.value[i];
        if (chr) {
          ctx.font = `56px ${CFG.FONT.display}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = CFG.C.ink;
          ctx.fillText(chr, 0, 4);
        } else if (i === this.value.length && Math.sin(Game.time * 5) > 0) {
          ctx.fillStyle = CFG.C.gold;
          ctx.fillRect(-16, h / 2 - 20, 32, 6);
        }
        ctx.restore();
      }
    },
  },

  // ============================== FLOW / UPDATE ==============================
  enterMp() {
    this.name = (this.loadName() || '').slice(0, CFG.MP.NAME_MAX);
    if (this.name.trim()) { Game.state = 'mpMenu'; return; }
    this.nameBackTo = 'title';
    this.field.open('name', this.name);
    Game.state = 'mpName';
  },

  // host-driven phase -> local screen; one mapping handles non-host starts,
  // late-joiner holding and forced returns to the lobby
  syncPhase() {
    if (!Net.room) return;
    if (MP.selfSpectating) {
      if (Game.state !== 'mpLobby') { Game.state = 'mpLobby'; this.confirm.open = false; }
      return;
    }
    const map = { lobby: 'mpLobby', countdown: 'mpCountdown', playing: 'mpPlaying', ended: 'mpScoreEnd' };
    const want = map[MP.phase] || 'mpLobby';
    const s = Game.state;
    // only shepherd between in-room screens; menu/join/name are outside the flow
    if (s !== 'mpLobby' && s !== 'mpCountdown' && s !== 'mpPlaying' && s !== 'mpScoreEnd') return;
    if (s === want) return;
    if (want === 'mpCountdown') {
      Input.mouse.down = false; // entering a shooting state: eat the click
      this._lastTick = -1;
      AudioSys.startMusic();
    }
    if (want === 'mpScoreEnd') this._endSfx = false;
    if (want === 'mpLobby') this.confirm.open = false;
    Game.state = want;
  },

  update(rawDt) {
    this.copiedT = Math.max(0, this.copiedT - rawDt);
    for (const b of this.banners) b.t -= rawDt;
    this.banners = this.banners.filter((b) => b.t > 0);
    this.drainEvents();
    switch (Game.state) {
      case 'mpName': this.updateName(); break;
      case 'mpMenu': this.updateMenu(); break;
      case 'mpJoin': this.updateJoin(rawDt); break;
      case 'mpLobby': this.updateLobby(rawDt); break;
      case 'mpCountdown': case 'mpPlaying': this.updateMatch(rawDt); break;
      case 'mpScoreEnd': this.updateEnd(rawDt); break;
    }
  },

  drainEvents() {
    while (MP.events.length) {
      const e = MP.events.shift();
      if (e.type === 'youAreHost') this.banner('¡AHORA ERES EL ANFITRIÓN!', CFG.C.gold);
      else if (e.type === 'hostChange') this.banner(`${e.name} ES EL NUEVO ANFITRIÓN`, CFG.C.gold);
      else if (e.type === 'peerJoin') this.banner(`${e.name} ENTRÓ AL VESTIDOR`, CFG.C.teal);
      else if (e.type === 'peerLeave') this.banner(`${e.name} SE FUE`, '#c0c0c0');
    }
  },

  updateName() {
    const res = this.field.update();
    const submit = res === 'submit' || this.click(this.R.nameOk);
    if (submit && this.field.value.trim()) {
      this.name = this.field.value.trim();
      this.saveName();
      this.field.close();
      Game.state = 'mpMenu';
      AudioSys.sfx('click');
      return;
    }
    if (res === 'back' || this.click(this.R.nameBack)) {
      if (this.field.value.trim()) { this.name = this.field.value.trim(); this.saveName(); }
      this.field.close();
      Game.state = this.nameBackTo;
      AudioSys.sfx('click');
    }
  },

  updateMenu() {
    if (this.click(this.R.menuCreate)) {
      if (MP.create(this.name)) { Game.state = 'mpLobby'; AudioSys.sfx('bigCombo'); }
      else AudioSys.sfx('dryfire');
      return;
    }
    if (this.click(this.R.menuJoin)) {
      this.join = { phase: 'entry', code: '', t: 0 };
      this.field.open('code', '');
      Game.state = 'mpJoin';
      AudioSys.sfx('click');
      return;
    }
    if (this.click(this.R.menuEdit)) {
      this.nameBackTo = 'mpMenu';
      this.field.open('name', this.name);
      Game.state = 'mpName';
      AudioSys.sfx('click');
      return;
    }
    if (this.click(this.R.menuBack) || Input.pressed.has('Escape')) {
      Game.state = 'title';
      AudioSys.sfx('click');
    }
  },

  updateJoin(rawDt) {
    const j = this.join;
    if (j.phase === 'entry') {
      const res = this.field.update();
      j.code = this.field.value;
      if (res === 'submit' && j.code.length === 5) {
        this.field.close();
        if (MP.join(j.code, this.name)) { j.phase = 'connecting'; j.t = 0; }
        else j.phase = 'error';
        return;
      }
      if (res === 'back' || this.click(this.R.joinBack)) {
        this.field.close();
        Game.state = 'mpMenu';
      }
    } else if (j.phase === 'connecting') {
      j.t += rawDt;
      Net.update(rawDt);
      if (Net.status === 'ready') {
        Game.state = 'mpLobby';
        AudioSys.sfx('bigCombo');
        return;
      }
      if (j.t > 10) { MP.leaveRoom(); j.phase = 'error'; AudioSys.sfx('dryfire'); return; }
      if (Input.pressed.has('Escape')) { MP.leaveRoom(); Game.state = 'mpMenu'; }
    } else { // error
      if (this.click(this.R.joinRetry)) {
        if (MP.join(j.code, this.name)) { j.phase = 'connecting'; j.t = 0; AudioSys.sfx('click'); }
        return;
      }
      if (this.click(this.R.joinOther)) {
        j.phase = 'entry';
        this.field.open('code', '');
        AudioSys.sfx('click');
        return;
      }
      if (this.click(this.R.joinBack) || Input.pressed.has('Escape')) Game.state = 'mpMenu';
    }
  },

  canStart() {
    const act = MP.roster().filter((r) => !r.spec);
    if (act.length < 2) return false;
    if (MP.cfg.mode === 'tdm') {
      const a = act.filter((r) => r.team === 0).length;
      if (a === 0 || a === act.length) return false;
    }
    return true;
  },

  startBlockReason() {
    const act = MP.roster().filter((r) => !r.spec);
    if (act.length < 2) return 'faltan luchadores — comparte el código';
    if (MP.cfg.mode === 'tdm') {
      const a = act.filter((r) => r.team === 0).length;
      if (a === 0 || a === act.length) return 'un equipo está vacío';
    }
    return null;
  },

  cycle(list, cur, dir) {
    const i = Math.max(0, list.indexOf(cur));
    return list[(i + dir + list.length) % list.length];
  },

  updateLobby(rawDt) {
    this.syncPhase();
    if (Game.state !== 'mpLobby') return;
    MP.lobbyTick(rawDt);
    const holding = MP.phase !== 'lobby'; // a match is running without us
    if (this.click(this.R.codeCopy) && Net.code) {
      try { navigator.clipboard && navigator.clipboard.writeText(Net.code); } catch (e) { /* http */ }
      this.copiedT = 1.2;
      AudioSys.sfx('click');
    }
    if (!holding && MP.isHost()) {
      if (this.click(this.R.modeFfa) && MP.cfg.mode !== 'ffa') { MP.setConfig({ mode: 'ffa' }); AudioSys.sfx('click'); }
      if (this.click(this.R.modeTdm) && MP.cfg.mode !== 'tdm') { MP.setConfig({ mode: 'tdm' }); AudioSys.sfx('click'); }
      if (this.click(this.R.fragL)) { MP.setConfig({ frag: this.cycle(CFG.MP.FRAG_LIMITS, MP.cfg.frag, -1) }); AudioSys.sfx('click'); }
      if (this.click(this.R.fragR)) { MP.setConfig({ frag: this.cycle(CFG.MP.FRAG_LIMITS, MP.cfg.frag, 1) }); AudioSys.sfx('click'); }
      if (this.click(this.R.timeL)) { MP.setConfig({ time: this.cycle(CFG.MP.TIME_LIMITS, MP.cfg.time, -1) }); AudioSys.sfx('click'); }
      if (this.click(this.R.timeR)) { MP.setConfig({ time: this.cycle(CFG.MP.TIME_LIMITS, MP.cfg.time, 1) }); AudioSys.sfx('click'); }
      if (this.canStart() && this.click(this.R.lobbyStart)) MP.requestStart();
    }
    if (!holding && MP.cfg.mode === 'tdm') {
      const me = MP.players[Net.selfId];
      if (me) {
        if (me.t !== 0 && this.click(this.R.teamA)) { MP.setTeam(0); AudioSys.sfx('click'); }
        if (me.t !== 1 && this.click(this.R.teamB)) { MP.setTeam(1); AudioSys.sfx('click'); }
      }
    }
    if (this.click(this.R.lobbyLeave) || Input.pressed.has('Escape')) {
      MP.leaveRoom();
      Game.state = 'mpMenu';
      AudioSys.sfx('click');
    }
  },

  updateMatch(rawDt) {
    this.syncPhase();
    if (Game.state !== 'mpPlaying' && Game.state !== 'mpCountdown') return;
    if (Game.state === 'mpCountdown') {
      const n = Math.ceil(MP.countdownT - 1); // 3, 2, 1, then ¡DALE!
      if (n !== this._lastTick) {
        this._lastTick = n;
        AudioSys.sfx(n > 0 ? 'wave' : 'bigCombo');
      }
    }
    if (Input.pressed.has('Escape')) this.confirm.open = !this.confirm.open;
    if (this.confirm.open) {
      if (this.click(this.R.confirmYes)) {
        this.confirm.open = false;
        MP.leaveMatch();
        Game.state = 'mpLobby';
        AudioSys.sfx('click');
      } else if (this.click(this.R.confirmNo)) {
        this.confirm.open = false;
        AudioSys.sfx('click');
      }
    }
  },

  updateEnd(rawDt) {
    this.syncPhase();
    if (Game.state !== 'mpScoreEnd') return;
    if (!this._endSfx) {
      this._endSfx = true;
      AudioSys.stopMusic();
      AudioSys.sfx(this.selfWon() ? 'bigCombo' : 'gameover');
    }
    if (this.click(this.R.endBack) && MP.isHost()) MP.returnToLobby();
    if (Input.pressed.has('Escape') && MP.isHost()) MP.returnToLobby();
  },

  selfWon() {
    const w = MP.endInfo && MP.endInfo.win;
    if (!w) return false;
    if (w.type === 'player') return w.id === Net.selfId;
    if (w.type === 'team') return MP.myTeam() === w.team;
    return false;
  },

  // ============================== DRAW: SHARED ==============================
  backdrop(ctx) {
    ctx.fillStyle = 'rgba(24,10,4,0.68)';
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    UI.sunRays(ctx, CFG.VW / 2, 250, Game.time);
    UI.papelPicado(ctx, 26, Game.time);
  },

  drawOverlays(ctx) {
    // banners (below the lobby's code caption so they never cover it)
    let y = 196;
    for (const b of this.banners) {
      ctx.globalAlpha = Math.min(1, b.t);
      UI.poster(ctx, b.text, CFG.VW / 2, y, 30, { fill: b.color, rot: 0 });
      ctx.globalAlpha = 1;
      y += 44;
    }
    // quit-confirm modal
    if (this.confirm.open && (Game.state === 'mpPlaying' || Game.state === 'mpCountdown')) {
      ctx.fillStyle = 'rgba(24,10,4,0.7)';
      ctx.fillRect(0, 0, CFG.VW, CFG.VH);
      UI.poster(ctx, '¿ABANDONAR LA PELEA?', CFG.VW / 2, 330, 48, { fill: CFG.C.paper });
      UI.hudFont(ctx, 18);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText('la partida sigue sin ti', CFG.VW / 2, 372);
      this.button(ctx, this.R.confirmYes, 'SÍ, SALIR', { size: 26 });
      this.button(ctx, this.R.confirmNo, 'SEGUIR', { size: 26 });
    }
  },

  // ============================== DRAW: SCREENS ==============================
  drawMpName(ctx) {
    this.backdrop(ctx);
    UI.poster(ctx, 'TU NOMBRE', CFG.VW / 2, 180, 72);
    UI.hudFont(ctx, 22);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('así te verán en el vestidor', CFG.VW / 2, 226);
    this.field.drawName(ctx, CFG.VW / 2, 330);
    this.button(ctx, this.R.nameOk, 'CONTINUAR', { size: 28, enabled: !!this.field.value.trim() });
    this.button(ctx, this.R.nameBack, 'VOLVER', { size: 24 });
  },

  drawMpMenu(ctx) {
    this.backdrop(ctx);
    UI.poster(ctx, 'MULTIJUGADOR', CFG.VW / 2, 170, 76);
    UI.hudFont(ctx, 20);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('misma red, cero servidores — comparte un código de 5 letras', CFG.VW / 2, 218);
    this.button(ctx, this.R.menuCreate, 'CREAR PARTIDA', { size: 34 });
    this.button(ctx, this.R.menuJoin, 'UNIRSE CON CÓDIGO', { size: 34 });
    UI.hudFont(ctx, 20);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(246,226,184,0.75)';
    ctx.fillText(`LUCHADOR: ${this.name} — clic para editar`, CFG.VW / 2, this.R.menuEdit[1] + 26);
    this.button(ctx, this.R.menuBack, 'VOLVER', { size: 24 });
  },

  drawMpJoin(ctx) {
    this.backdrop(ctx);
    const j = this.join;
    if (j.phase === 'error') {
      UI.poster(ctx, 'NADIE RESPONDIÓ', CFG.VW / 2, 220, 60, { fill: '#ff5a3c' });
      UI.hudFont(ctx, 22);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText('¿código equivocado? ¿misma red? ¿hay internet?', CFG.VW / 2, 280);
      this.field.drawCode.call({ value: j.code }, ctx, CFG.VW / 2, 350);
      this.button(ctx, this.R.joinRetry, 'REINTENTAR', { size: 26 });
      this.button(ctx, this.R.joinOther, 'OTRO CÓDIGO', { size: 26 });
    } else {
      UI.poster(ctx, 'CÓDIGO', CFG.VW / 2, 190, 72);
      UI.hudFont(ctx, 22);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText('pídele el código de 5 letras al anfitrión', CFG.VW / 2, 238);
      this.field.drawCode(ctx, CFG.VW / 2, 330);
      if (j.phase === 'connecting') {
        const dots = '.'.repeat(1 + ((Game.time * 2) | 0) % 3);
        UI.hudFont(ctx, 26);
        ctx.textAlign = 'center';
        ctx.fillStyle = CFG.C.gold;
        ctx.fillText(`conectando${dots}`, CFG.VW / 2, 440);
      }
    }
    this.button(ctx, this.R.joinBack, 'VOLVER', { size: 24 });
  },

  drawLobby(ctx) {
    this.backdrop(ctx);
    const holding = MP.phase !== 'lobby';
    // room code
    UI.poster(ctx, Net.code || '·····', CFG.VW / 2, 112, 84, { fill: CFG.C.gold, rot: -0.02 });
    UI.hudFont(ctx, 18);
    ctx.textAlign = 'center';
    ctx.fillStyle = this.copiedT > 0 ? CFG.C.teal : 'rgba(246,226,184,0.7)';
    ctx.fillText(this.copiedT > 0 ? '¡copiado!' : 'COMPARTE ESTE CÓDIGO — clic para copiar', CFG.VW / 2, 166);

    this.drawRoster(ctx);
    this.drawSettings(ctx, holding);

    // bottom bar
    this.button(ctx, this.R.lobbyLeave, 'SALIR', { size: 26 });
    if (!holding && MP.isHost()) {
      this.button(ctx, this.R.lobbyStart, '¡DALE!', { size: 40, enabled: this.canStart(), fill: CFG.C.gold });
      const reason = this.startBlockReason();
      if (reason) {
        UI.hudFont(ctx, 16);
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(246,226,184,0.6)';
        ctx.fillText(reason, CFG.VW / 2, CFG.VH - 8);
      }
    } else if (!holding) {
      const pulse = 0.55 + Math.abs(Math.sin(Game.time * 2)) * 0.45;
      ctx.globalAlpha = pulse;
      UI.hudFont(ctx, 24);
      ctx.textAlign = 'center';
      ctx.fillStyle = CFG.C.paper;
      ctx.fillText('esperando al anfitrión…', CFG.VW / 2, CFG.VH - 54);
      ctx.globalAlpha = 1;
    }
    // status line
    UI.hudFont(ctx, 16);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(246,226,184,0.55)';
    const n = MP.roster().length;
    ctx.fillText(Net.status === 'ready' ? `${n} luchador${n === 1 ? '' : 'es'} en el vestidor` : 'conectando…', 44, CFG.VH - 96);
    // holding card for late joiners / quitters while a match runs
    if (holding) {
      ctx.save();
      ctx.translate(CFG.VW / 2, 420);
      ctx.fillStyle = 'rgba(25,12,5,0.85)';
      ctx.fillRect(-330, -70, 660, 140);
      ctx.strokeStyle = CFG.C.gold;
      ctx.lineWidth = 3;
      ctx.strokeRect(-330, -70, 660, 140);
      ctx.restore();
      UI.poster(ctx, 'PARTIDA EN CURSO', CFG.VW / 2, 400, 44, { fill: CFG.C.gold, rot: 0 });
      UI.hudFont(ctx, 20);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText('espera en el vestidor — entras en la próxima pelea', CFG.VW / 2, 448);
    }
  },

  drawRoster(ctx) {
    const rows = MP.roster();
    const x = 64, w = 500, pitch = 48;
    UI.hudFont(ctx, 20);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(246,226,184,0.7)';
    ctx.fillText('LUCHADORES', x, 208);
    for (let i = 0; i < CFG.MP.MAX_PLAYERS; i++) {
      const y = 220 + i * pitch;
      const r = rows[i];
      ctx.save();
      ctx.translate(x + w / 2, y + 19);
      ctx.rotate(i % 2 === 0 ? -0.006 : 0.006);
      if (r) {
        ctx.fillStyle = r.spec ? 'rgba(246,226,184,0.35)' : 'rgba(246,226,184,0.92)';
        ctx.fillRect(-w / 2, -19, w, 38);
        ctx.strokeStyle = CFG.C.ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -19, w, 38);
        // TDM team diamond
        if (MP.cfg.mode === 'tdm') {
          ctx.save();
          ctx.translate(-w / 2 + 20, 0);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = CFG.MP.TEAMS[r.team] ? CFG.MP.TEAMS[r.team].c : CFG.C.ink;
          ctx.fillRect(-7, -7, 14, 14);
          ctx.restore();
        }
        let tx = -w / 2 + (MP.cfg.mode === 'tdm' ? 40 : 16);
        if (r.isHost) { this.crown(ctx, tx + 10, 0); tx += 26; }
        UI.hudFont(ctx, 24);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = CFG.C.ink;
        ctx.fillText(r.name + (r.isSelf ? '  (TÚ)' : '') + (r.spec ? '  · espera' : ''), tx, 2);
        // ping
        if (!r.isSelf) {
          UI.hudFont(ctx, 18);
          ctx.textAlign = 'right';
          ctx.fillStyle = r.ping < 60 ? '#3f7d2c' : r.ping < 120 ? '#8a6a10' : '#a02c1e';
          ctx.fillText(`${r.ping}ms`, w / 2 - 14, 2);
        }
      } else {
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = 'rgba(246,226,184,0.8)';
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 2;
        ctx.strokeRect(-w / 2, -19, w, 38);
        ctx.setLineDash([]);
        UI.hudFont(ctx, 18);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(246,226,184,0.8)';
        ctx.fillText('— libre —', 0, 2);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  },

  crown(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = CFG.C.gold;
    ctx.beginPath();
    ctx.moveTo(-8, 5); ctx.lineTo(-8, -3); ctx.lineTo(-4, 1); ctx.lineTo(0, -6);
    ctx.lineTo(4, 1); ctx.lineTo(8, -3); ctx.lineTo(8, 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = CFG.C.ink;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  },

  drawSettings(ctx, holding) {
    const isHost = MP.isHost() && !holding;
    // card
    ctx.save();
    ctx.translate(915, 420);
    ctx.rotate(0.006);
    ctx.fillStyle = 'rgba(25,12,5,0.5)';
    ctx.fillRect(-305, -212, 610, 424);
    ctx.strokeStyle = 'rgba(246,226,184,0.5)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-305, -212, 610, 424);
    ctx.restore();

    UI.hudFont(ctx, 20);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(246,226,184,0.7)';
    ctx.fillText('MODO', 640, 250);
    // mode segments
    const seg = (r, label, active) => {
      ctx.save();
      const hov = isHost && this.hot(r);
      ctx.fillStyle = active ? CFG.C.hot : hov ? 'rgba(246,226,184,0.25)' : 'rgba(25,12,5,0.55)';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.strokeStyle = active ? CFG.C.gold : 'rgba(246,226,184,0.5)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(r[0], r[1], r[2], r[3]);
      UI.hudFont(ctx, 21);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = active ? '#fff' : 'rgba(246,226,184,0.8)';
      ctx.fillText(label, r[0] + r[2] / 2, r[1] + r[3] / 2 + 2);
      ctx.restore();
    };
    seg(this.R.modeFfa, 'TODOS CONTRA TODOS', MP.cfg.mode === 'ffa');
    seg(this.R.modeTdm, 'EQUIPOS', MP.cfg.mode === 'tdm');

    const stepper = (label, value, rl, rr, y) => {
      UI.hudFont(ctx, 20);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(246,226,184,0.7)';
      ctx.fillText(label, 640, y + 27);
      if (isHost) {
        this.button(ctx, rl, '◀', { size: 20 });
        this.button(ctx, rr, '▶', { size: 20 });
      }
      UI.hudFont(ctx, 26);
      ctx.textAlign = 'center';
      ctx.fillStyle = CFG.C.paper;
      ctx.fillText(value, (rl[0] + rl[2] + rr[0]) / 2, y + 28);
    };
    stepper('LÍMITE DE BAJAS', String(MP.cfg.frag), this.R.fragL, this.R.fragR, 328);
    stepper('TIEMPO', `${Math.round(MP.cfg.time / 60)} MIN`, this.R.timeL, this.R.timeR, 388);

    if (MP.cfg.mode === 'tdm') {
      const cols = [
        { r: this.R.teamA, team: CFG.MP.TEAMS[0] },
        { r: this.R.teamB, team: CFG.MP.TEAMS[1] },
      ];
      const rows = MP.roster().filter((x) => !x.spec);
      const me = MP.players[Net.selfId];
      for (let c = 0; c < 2; c++) {
        const { r, team } = cols[c];
        const mine = me && me.t === c;
        const hov = !holding && !mine && this.hot(r);
        ctx.fillStyle = hov ? 'rgba(246,226,184,0.16)' : 'rgba(25,12,5,0.4)';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.strokeStyle = team.c;
        ctx.lineWidth = mine ? 3.5 : 2;
        ctx.strokeRect(r[0], r[1], r[2], r[3]);
        UI.hudFont(ctx, 22);
        ctx.textAlign = 'center';
        ctx.fillStyle = team.c;
        ctx.fillText(team.name, r[0] + r[2] / 2, r[1] + 26);
        const members = rows.filter((x) => x.team === c);
        UI.hudFont(ctx, 18);
        members.slice(0, 6).forEach((m, i) => {
          ctx.fillStyle = m.isSelf ? CFG.C.gold : 'rgba(246,226,184,0.85)';
          ctx.fillText(m.name, r[0] + r[2] / 2, r[1] + 52 + i * 20);
        });
      }
      UI.hudFont(ctx, 14);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(246,226,184,0.5)';
      ctx.fillText('clic en el otro equipo para cambiarte', 915, this.R.teamA[1] + this.R.teamA[3] + 6);
    } else {
      UI.hudFont(ctx, 16);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(246,226,184,0.45)';
      ctx.fillText('cada luchador por su cuenta — el primero al límite gana', 915, 500);
    }
    if (!isHost && !holding) {
      UI.hudFont(ctx, 15);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(246,226,184,0.5)';
      ctx.fillText('el anfitrión decide el modo y los límites', 915, 648);
    }
  },

  // ============================== DRAW: MATCH ==============================
  drawMpHUD(ctx) {
    const p = Game.world.player;
    // health (no bullet-time bar in MP)
    ctx.save();
    ctx.translate(24, 26);
    ctx.rotate(-0.02);
    UI.bar(ctx, 0, 0, 250, 18, p.hp / p.maxHp,
      p.hp < 30 && Math.sin(Game.time * 10) > 0 ? '#ff4d33' : '#7ed957', 'SALUD');
    ctx.restore();
    UI.drawWeaponPanel(ctx, p);

    // match timer, top-center
    if (MP.clockT != null) {
      const s = Math.max(0, Math.ceil(MP.clockT));
      const str = `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`;
      UI.hudFont(ctx, 44);
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(25,12,5,0.85)';
      ctx.strokeText(str, CFG.VW / 2, 52);
      ctx.fillStyle = s <= 30 && Math.sin(Game.time * 10) > 0 ? '#ff4d33' : CFG.C.paper;
      ctx.fillText(str, CFG.VW / 2, 52);
    }
    UI.hudFont(ctx, 16);
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    const modeStr = `${MP.cfg.mode === 'tdm' ? 'EQUIPOS' : 'TODOS CONTRA TODOS'} · BAJAS A ${MP.cfg.frag}`;
    ctx.strokeText(modeStr, CFG.VW / 2, 76);
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText(modeStr, CFG.VW / 2, 76);

    // scores, top-right
    if (MP.cfg.mode === 'tdm') {
      const chip = (x, team, score, lead) => {
        ctx.save();
        ctx.translate(x, 44);
        ctx.transform(1, 0, -0.12, 1, 0, 0);
        ctx.fillStyle = 'rgba(25,12,5,0.72)';
        ctx.fillRect(-52, -24, 104, 44);
        ctx.strokeStyle = team.c;
        ctx.lineWidth = lead ? 3.5 : 2;
        ctx.strokeRect(-52, -24, 104, 44);
        ctx.restore();
        UI.hudFont(ctx, 32);
        ctx.textAlign = 'center';
        ctx.fillStyle = team.c;
        ctx.fillText(String(score), x - 3, 54);
      };
      chip(CFG.VW - 200, CFG.MP.TEAMS[0], MP.teamScore[0], MP.teamScore[0] >= MP.teamScore[1]);
      chip(CFG.VW - 80, CFG.MP.TEAMS[1], MP.teamScore[1], MP.teamScore[1] >= MP.teamScore[0]);
    } else {
      const mine = MP.scores[Net.selfId];
      UI.hudFont(ctx, 44);
      ctx.textAlign = 'right';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(25,12,5,0.85)';
      const str = `${mine ? mine.k : 0} BAJAS`;
      ctx.strokeText(str, CFG.VW - 26, 52);
      ctx.fillStyle = CFG.C.paper;
      ctx.fillText(str, CFG.VW - 26, 52);
      const lead = MP.leader();
      if (lead) {
        UI.hudFont(ctx, 18);
        ctx.lineWidth = 3;
        const ls = lead.self ? 'VAS GANANDO' : `LÍDER: ${lead.n} ${lead.k}`;
        ctx.strokeText(ls, CFG.VW - 26, 78);
        ctx.fillStyle = CFG.C.gold;
        ctx.fillText(ls, CFG.VW - 26, 78);
      }
    }

    this.drawKillFeed(ctx);

    // respawn overlay
    if (MP.respawnT > 0) {
      ctx.fillStyle = 'rgba(24,10,4,0.45)';
      ctx.fillRect(0, 0, CFG.VW, CFG.VH);
      UI.poster(ctx, `¡RENACES EN ${Math.ceil(MP.respawnT)}!`, CFG.VW / 2, CFG.VH / 2 - 46, 60, { fill: CFG.C.teal, rot: 0 });
      if (MP.lastKillerName) {
        UI.hudFont(ctx, 22);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd9a0';
        ctx.fillText(`te tumbó ${MP.lastKillerName}`, CFG.VW / 2, CFG.VH / 2 + 8);
      }
    }

    if (Input.keys.has('Tab')) this.drawScoreboard(ctx, false);
  },

  drawKillFeed(ctx) {
    let y = 108;
    UI.hudFont(ctx, 18);
    for (const e of MP.feed) {
      const age = Game.time - e.t;
      if (age > 4) continue;
      ctx.globalAlpha = Math.min(1, (4 - age));
      ctx.textAlign = 'right';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(25,12,5,0.85)';
      let txt;
      if (e.type === 'kill') txt = e.kn ? `${e.kn} ▸ ${e.vn}` : `${e.vn} se autodestruyó`;
      else if (e.type === 'leave') txt = `${e.vn} se desconectó`;
      else txt = `${e.vn} entró al vestidor`;
      ctx.strokeText(txt, CFG.VW - 26, y);
      if (e.type === 'kill') {
        ctx.fillStyle = MP.cfg.mode === 'tdm' && e.kn
          ? (CFG.MP.TEAMS[e.kt] ? CFG.MP.TEAMS[e.kt].c : CFG.C.paper)
          : CFG.C.paper;
      } else ctx.fillStyle = 'rgba(246,226,184,0.55)';
      ctx.fillText(txt, CFG.VW - 26, y);
      y += 24;
      if (y > 108 + 24 * 5) break;
    }
    ctx.globalAlpha = 1;
  },

  drawScoreboard(ctx, final) {
    const b = MP.board();
    const W2 = 760;
    const rowH = final ? 28 : 32;
    const rowsH = MP.cfg.mode === 'tdm' ? b.length * rowH + 2 * rowH + 30 : b.length * rowH + 30;
    const H2 = 76 + rowsH;
    const y0 = final ? 272 : CFG.VH / 2 - H2 / 2;
    ctx.save();
    ctx.translate(CFG.VW / 2, y0 + H2 / 2);
    ctx.rotate(-0.008);
    ctx.fillStyle = 'rgba(246,226,184,0.94)';
    ctx.fillRect(-W2 / 2, -H2 / 2, W2, H2);
    ctx.strokeStyle = CFG.C.ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(-W2 / 2, -H2 / 2, W2, H2);

    UI.hudFont(ctx, 20);
    ctx.fillStyle = 'rgba(42,24,16,0.65)';
    ctx.textAlign = 'left';
    ctx.fillText('LUCHADOR', -W2 / 2 + 30, -H2 / 2 + 42);
    ctx.textAlign = 'right';
    ctx.fillText('BAJAS', W2 / 2 - 200, -H2 / 2 + 42);
    ctx.fillText('MUERTES', W2 / 2 - 100, -H2 / 2 + 42);
    if (!final) ctx.fillText('PING', W2 / 2 - 24, -H2 / 2 + 42);

    let y = -H2 / 2 + 66;
    const row = (r, rank) => {
      if (r.self) {
        ctx.fillStyle = 'rgba(255,201,60,0.3)';
        ctx.fillRect(-W2 / 2 + 12, y - 10, W2 - 24, rowH - 2);
      }
      UI.hudFont(ctx, final ? 20 : 22);
      ctx.textAlign = 'left';
      ctx.fillStyle = r.gone ? 'rgba(42,24,16,0.4)' : CFG.C.ink;
      ctx.fillText(`${final && rank != null ? rank + '. ' : ''}${r.n}${r.gone ? ' · salió' : ''}`, -W2 / 2 + 30, y + 8);
      ctx.textAlign = 'right';
      ctx.fillText(String(r.k), W2 / 2 - 200, y + 8);
      ctx.fillText(String(r.d), W2 / 2 - 100, y + 8);
      if (!final) {
        UI.hudFont(ctx, 18);
        ctx.fillStyle = 'rgba(42,24,16,0.6)';
        ctx.fillText(r.self ? '—' : `${r.ping}ms`, W2 / 2 - 24, y + 8);
      }
      y += rowH;
    };
    if (MP.cfg.mode === 'tdm') {
      for (let t = 0; t < 2; t++) {
        UI.hudFont(ctx, 22);
        ctx.textAlign = 'left';
        ctx.fillStyle = CFG.MP.TEAMS[t].c;
        ctx.fillText(`${CFG.MP.TEAMS[t].name} — ${MP.teamScore[t]}`, -W2 / 2 + 30, y + 6);
        y += rowH;
        b.filter((r) => r.t === t).forEach((r) => row(r, null));
      }
    } else {
      b.forEach((r, i) => row(r, i + 1));
    }
    ctx.restore();
  },

  drawMpCountdown(ctx) {
    const n = Math.ceil(MP.countdownT - 1);
    const frac = (MP.countdownT - 1) - Math.floor(MP.countdownT - 1);
    if (n > 0) {
      ctx.save();
      ctx.translate(CFG.VW / 2, CFG.VH / 2 - 60);
      const pop = 1 + 0.25 * frac;
      ctx.scale(pop, pop);
      UI.poster(ctx, String(n), 0, 0, 150, { rot: 0 });
      ctx.restore();
    } else {
      UI.poster(ctx, '¡DALE!', CFG.VW / 2, CFG.VH / 2 - 60, 120, { fill: CFG.C.gold, rot: -0.02 });
    }
  },

  drawMpMatchEnd(ctx) {
    const won = this.selfWon();
    const w = MP.endInfo && MP.endInfo.win;
    ctx.fillStyle = won
      ? `rgba(60,44,4,${0.55 + Math.sin(Game.time * 1.5) * 0.05})`
      : `rgba(70,8,4,${0.5 + Math.sin(Game.time * 1.5) * 0.05})`;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    let head = '¡EMPATE!', color = CFG.C.paper;
    if (w && w.type === 'player') { head = `¡${w.name} GANA!`; color = won ? CFG.C.gold : '#ff5a3c'; }
    else if (w && w.type === 'team') { head = `¡GANAN LOS ${w.name}!`; color = CFG.MP.TEAMS[w.team].c; }
    UI.poster(ctx, head, CFG.VW / 2, 180, 76, { fill: color });
    if (won) {
      const pulse = 1 + Math.sin(Game.time * 6) * 0.06;
      ctx.save();
      ctx.translate(CFG.VW / 2, 242);
      ctx.scale(pulse, pulse);
      UI.poster(ctx, '¡ERES LA LOCURA TOTAL!', 0, 0, 30, { fill: CFG.C.gold, rot: -0.03 });
      ctx.restore();
    }
    this.drawScoreboard(ctx, true);
    if (MP.isHost()) {
      this.button(ctx, this.R.endBack, 'AL VESTIDOR', { size: 28 });
    } else {
      UI.hudFont(ctx, 22);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd9a0';
      ctx.fillText(`al vestidor en ${Math.ceil(MP.endT)}s…`, CFG.VW / 2, 698);
    }
  },
};
window.MPUI = MPUI;

// screens are dispatched from Game.render as UI.draw* — same idiom as ui.js
Object.assign(UI, {
  drawMpName(ctx) { MPUI.drawMpName(ctx); },
  drawMpMenu(ctx) { MPUI.drawMpMenu(ctx); },
  drawMpJoin(ctx) { MPUI.drawMpJoin(ctx); },
  drawLobby(ctx) { MPUI.drawLobby(ctx); },
  drawMpHUD(ctx) { MPUI.drawMpHUD(ctx); },
  drawMpCountdown(ctx) { MPUI.drawMpCountdown(ctx); },
  drawMpMatchEnd(ctx) { MPUI.drawMpMatchEnd(ctx); },
  drawMpScoreboard(ctx, final) { MPUI.drawScoreboard(ctx, final); },
});

// All-canvas UI: lucha-poster HUD, title / pause / game-over screens, wave
// banners, crosshair, and the full-screen grade (vignette, grain, bullet-time
// tint, rewind scanlines). Drawn in design space (1280x720) after the world.
const UI = {
  grain: null, _grainPat: null,

  init() {
    // pre-baked noise tile for film grain
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    const img = g.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 120 + Math.random() * 120;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 14;
    }
    g.putImageData(img, 0, 0);
    this.grain = c;
  },

  poster(ctx, text, x, y, size, { fill = CFG.C.paper, shadow = CFG.C.hot, rot = -0.03, align = 'center' } = {}) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.font = `${size}px ${CFG.FONT.display}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = shadow;
    ctx.fillText(text, size * 0.045, size * 0.05);
    ctx.lineWidth = Math.max(2, size * 0.06);
    ctx.strokeStyle = CFG.C.ink;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  },

  hudFont(ctx, size) {
    ctx.font = `${size}px ${CFG.FONT.hud}`;
    ctx.textBaseline = 'alphabetic';
  },

  // ============================== HUD ==============================
  drawHUD(ctx) {
    const p = Game.world.player;
    const VW = CFG.VW;

    // ---- top-left: health + bullet time ----
    ctx.save();
    ctx.translate(24, 26);
    ctx.rotate(-0.02);
    this.bar(ctx, 0, 0, 250, 18, p.hp / p.maxHp,
      p.hp < 30 && Math.sin(Game.time * 10) > 0 ? '#ff4d33' : '#7ed957', 'HEALTH');
    this.bar(ctx, 0, 34, 190, 12, p.meter / CFG.PLAYER.meterMax, CFG.C.teal, 'BULLET TIME [SHIFT]');
    ctx.restore();

    // ---- top-right: score + multiplier ----
    ctx.save();
    ctx.textAlign = 'right';
    this.hudFont(ctx, 44);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    const scoreStr = String(Game.displayScore).padStart(7, '0');
    ctx.strokeText(scoreStr, VW - 26, 52);
    ctx.fillStyle = CFG.C.paper;
    ctx.fillText(scoreStr, VW - 26, 52);
    if (Game.mult > 1) {
      const wob = 1 + Math.sin(Game.time * 9) * 0.05;
      ctx.save();
      ctx.translate(VW - 60, 84);
      ctx.rotate(0.06);
      ctx.scale(wob, wob);
      ctx.fillStyle = CFG.C.hot;
      ctx.save(); ctx.rotate(Math.PI / 4); ctx.fillRect(-20, -20, 40, 40); ctx.restore();
      this.hudFont(ctx, 26);
      ctx.textAlign = 'center';
      ctx.fillStyle = CFG.C.paper;
      ctx.fillText(`x${Game.mult}`, 0, 9);
      ctx.restore();
      // combo decay ring
      const k = Game.comboT / CFG.COMBO.decay;
      ctx.strokeStyle = CFG.C.gold;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(VW - 60, 84, 32, -Math.PI / 2, -Math.PI / 2 + k * TAU);
      ctx.stroke();
    }
    ctx.restore();

    // ---- bottom-left: weapon ----
    this.drawWeaponPanel(ctx, p);

    // ---- bottom-right: loco slot + rebounds ----
    ctx.save();
    ctx.translate(VW - 60, CFG.VH - 56);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = p.loco ? 'rgba(246,226,184,0.95)' : 'rgba(40,25,15,0.55)';
    ctx.fillRect(-24, -24, 48, 48);
    ctx.strokeStyle = p.loco ? CFG.C.gold : 'rgba(246,226,184,0.4)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-24, -24, 48, 48);
    ctx.restore();
    if (p.loco) {
      const pulse = 1 + Math.sin(Game.time * 6) * 0.08;
      ctx.save();
      ctx.translate(VW - 60, CFG.VH - 56);
      ctx.scale(pulse, pulse);
      this.locoIcon(ctx, p.loco);
      ctx.restore();
      this.hudFont(ctx, 18);
      ctx.textAlign = 'center';
      ctx.fillStyle = CFG.C.ink;
      ctx.fillStyle = CFG.C.paper;
      ctx.strokeStyle = 'rgba(25,12,5,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText('[Q]', VW - 60, CFG.VH - 10);
      ctx.fillText('[Q]', VW - 60, CFG.VH - 10);
    }
    // rebound hourglasses
    for (let i = 0; i < CFG.PLAYER.maxRebounds; i++) {
      const x = VW - 130 - i * 26, y = CFG.VH - 34;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = i < p.rebounds ? 1 : 0.22;
      ctx.fillStyle = CFG.C.teal;
      ctx.beginPath();
      ctx.moveTo(-7, -9); ctx.lineTo(7, -9); ctx.lineTo(-7, 9); ctx.lineTo(7, 9);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(25,12,5,0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // ---- wave banner ----
    if (Waves.state === 'break' && Waves.n > 0) {
      this.poster(ctx, `WAVE ${Waves.n + 1} INCOMING...`, CFG.VW / 2, 120, 42, { fill: CFG.C.paper });
    } else if (Waves.bannerT > 0) {
      const k = U.easeOutCubic(Math.min(1, (2.2 - Waves.bannerT) / 0.35));
      const alpha = Waves.bannerT < 0.4 ? Waves.bannerT / 0.4 : 1;
      ctx.globalAlpha = alpha;
      this.poster(ctx, Waves.bossWave ? 'THE BOSS!' : `WAVE ${Waves.n}`, CFG.VW / 2, 60 + k * 60,
        Waves.bossWave ? 64 : 52, { fill: Waves.bossWave ? '#ff5a3c' : CFG.C.paper });
      ctx.globalAlpha = 1;
    }

    // ---- boss bar ----
    const boss = Waves.boss();
    if (boss) {
      ctx.save();
      ctx.translate(CFG.VW / 2, 26);
      this.hudFont(ctx, 22);
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(25,12,5,0.85)';
      ctx.strokeText('THE BOSS', 0, 0);
      ctx.fillStyle = '#ff5a3c';
      ctx.fillText('THE BOSS', 0, 0);
      this.bar(ctx, -180, 8, 360, 13, boss.hp / boss.maxHp, '#ff5a3c');
      ctx.restore();
    }

    // wave counter, small, top-center-left
    this.hudFont(ctx, 20);
    ctx.textAlign = 'left';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    ctx.strokeText(`WAVE ${Waves.n || 1}`, 24, 84);
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText(`WAVE ${Waves.n || 1}`, 24, 84);
  },

  drawWeaponPanel(ctx, p) { // bottom-left weapon + ammo (shared with the MP HUD)
    const wkey = Ent.currentWeapon(p);
    const w = CFG.WEAPONS[wkey];
    ctx.save();
    ctx.translate(24, CFG.VH - 30);
    this.hudFont(ctx, 26);
    ctx.textAlign = 'left';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    const ammoTxt = (wkey === 'pistols' || wkey === 'mariachi') ? '∞'
      : String(p.ammo[wkey] ?? 0);
    ctx.strokeText(w.name, 0, 0);
    ctx.fillStyle = wkey === 'golden' || wkey === 'mariachi' ? CFG.C.gold : CFG.C.paper;
    ctx.fillText(w.name, 0, 0);
    this.hudFont(ctx, 21);
    ctx.strokeText(`AMMO ${ammoTxt}`, 0, 24);
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText(`AMMO ${ammoTxt}`, 0, 24);
    if (p.locoActive && CFG.LOCO[p.locoActive].dur > 0) {
      const k = p.locoT / CFG.LOCO[p.locoActive].dur;
      ctx.fillStyle = 'rgba(25,12,5,0.6)';
      ctx.fillRect(0, 10, 150, 5);
      ctx.fillStyle = CFG.C.gold;
      ctx.fillRect(0, 10, 150 * k, 5);
    }
    ctx.restore();
  },

  bar(ctx, x, y, w, h, k, color, label = null) {
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -0.12, 1, 0, 0); // slight itallic skew
    ctx.fillStyle = 'rgba(25,12,5,0.72)';
    ctx.fillRect(-3, -3, w + 6, h + 6);
    ctx.fillStyle = 'rgba(246,226,184,0.25)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w * U.clamp(k, 0, 1), h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, 0, w * U.clamp(k, 0, 1), h * 0.4);
    ctx.restore();
    if (label) {
      this.hudFont(ctx, 13);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(25,12,5,0.9)';
      ctx.save();
      ctx.translate(x + 4, y + h - 4);
      ctx.fillStyle = 'rgba(25,12,5,0.85)';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  },

  locoIcon(ctx, kind) {
    ctx.save();
    switch (kind) {
      case 'mariachi':
        ctx.fillStyle = '#4a2617';
        ctx.beginPath(); ctx.ellipse(0, 3, 9, 6, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = CFG.C.gold;
        ctx.fillRect(-2, -14, 4, 12);
        break;
      case 'tornado':
        ctx.strokeStyle = '#7a6a4a';
        ctx.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, 5 + i * 5, i, i + 2.2);
          ctx.stroke();
        }
        break;
      case 'gun': case 'golden':
        ctx.fillStyle = CFG.C.gold;
        ctx.fillRect(-10, -4, 20, 6);
        ctx.fillRect(-6, 2, 5, 8);
        break;
      case 'pinata':
        [CFG.C.pink, CFG.C.gold, CFG.C.teal].forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.fillRect(-9 + i * 6, -6, 6, 12);
        });
        break;
    }
    ctx.restore();
  },

  drawCrosshair(ctx) {
    const m = Input.mouse;
    const p = Game.world.player;
    const spread = 7 + p.recoil * 2.2;
    // red when hovering an enemy (or a hostile ghost in MP)
    let hot = false;
    for (const e of Game.world.enemies) {
      if (e.alive && U.dist2(Game.mouseWorld.x, Game.mouseWorld.y, e.x, e.y) < (e.r + 8) * (e.r + 8)) { hot = true; break; }
    }
    if (!hot && Game.mp) {
      for (const id in MP.ghosts) {
        const g = MP.ghosts[id];
        if (g.dead || !g.hasState || g.stale || MP.isFriendly(id)) continue;
        if (U.dist2(Game.mouseWorld.x, Game.mouseWorld.y, g.x, g.y) < (g.r + 8) * (g.r + 8)) { hot = true; break; }
      }
    }
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.strokeStyle = hot ? '#ff5a3c' : 'rgba(246,226,184,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, spread, 0, TAU); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (spread + 3), Math.sin(a) * (spread + 3));
      ctx.lineTo(Math.cos(a) * (spread + 9), Math.sin(a) * (spread + 9));
      ctx.stroke();
    }
    ctx.fillStyle = hot ? '#ff5a3c' : 'rgba(246,226,184,0.95)';
    ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, TAU); ctx.fill();
    ctx.restore();
  },

  // ============================== SCREENS ==============================
  papelPicado(ctx, y, phase) {
    const colors = [CFG.C.pink, CFG.C.gold, CFG.C.teal, CFG.C.hot, '#9a6bce'];
    const n = 16, span = CFG.VW / n;
    ctx.strokeStyle = 'rgba(25,12,5,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= CFG.VW; x += 8) {
      const sag = Math.sin((x / CFG.VW) * Math.PI) * 18;
      ctx.lineTo(x, y + sag);
    }
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const x = i * span + span / 2;
      const sag = Math.sin((x / CFG.VW) * Math.PI) * 18;
      const sway = Math.sin(phase * 1.8 + i * 0.9) * 0.09;
      ctx.save();
      ctx.translate(x, y + sag + 2);
      ctx.rotate(sway);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-16, 0, 32, 24);
      // cutouts
      ctx.fillStyle = 'rgba(20,9,5,0.35)';
      ctx.beginPath(); ctx.arc(0, 10, 4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-9, 16, 2.5, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(9, 16, 2.5, 0, TAU); ctx.fill();
      // triangular fringe
      ctx.fillStyle = 'rgba(20,9,5,0.25)';
      for (let f = 0; f < 4; f++) {
        ctx.beginPath();
        ctx.moveTo(-16 + f * 8, 24); ctx.lineTo(-12 + f * 8, 19); ctx.lineTo(-8 + f * 8, 24);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
  },

  sunRays(ctx, x, y, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.05);
    for (let i = 0; i < 14; i++) {
      ctx.rotate(TAU / 14);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,180,60,0.10)' : 'rgba(255,120,40,0.07)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(900, -120);
      ctx.lineTo(900, 120);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  },

  drawTitle(ctx) {
    ctx.fillStyle = 'rgba(24,10,4,0.68)';
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    this.sunRays(ctx, CFG.VW / 2, 250, Game.time);
    this.papelPicado(ctx, 26, Game.time);

    this.poster(ctx, '¡TOTAL', CFG.VW / 2 - 8, 205, 96, { rot: -0.045 });
    this.poster(ctx, 'LOCURA!', CFG.VW / 2 + 8, 300, 96, { rot: -0.045, fill: CFG.C.gold });
    this.hudFont(ctx, 24);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('— a TOTAL OVERDOSE fan homage —', CFG.VW / 2, 356);

    // controls card
    const cx = CFG.VW / 2, cy = 470;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.012);
    ctx.fillStyle = 'rgba(246,226,184,0.92)';
    ctx.fillRect(-330, -66, 660, 148);
    ctx.strokeStyle = CFG.C.ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(-330, -66, 660, 148);
    this.hudFont(ctx, 20);
    ctx.fillStyle = CFG.C.ink;
    ctx.textAlign = 'left';
    const L = [
      ['WASD', 'move', 'SHIFT', 'bullet time'],
      ['MOUSE', 'aim + shoot', 'Q', 'loco move'],
      ['SPACE', 'shootdodge (dive)', 'P / ESC', 'pause'],
      ['M', 'mute music', 'R', 'restart'],
    ];
    L.forEach((row, i) => {
      const y = -38 + i * 30;
      ctx.fillStyle = CFG.C.hot;
      ctx.fillText(row[0], -305, y);
      ctx.fillStyle = CFG.C.ink;
      ctx.fillText(row[1], -215, y);
      ctx.fillStyle = CFG.C.hot;
      ctx.fillText(row[2], 40, y);
      ctx.fillStyle = CFG.C.ink;
      ctx.fillText(row[3], 135, y);
    });
    ctx.restore();

    if (Game.best > 0) {
      this.hudFont(ctx, 20);
      ctx.textAlign = 'right';
      ctx.fillStyle = CFG.C.gold;
      ctx.fillText(`BEST SCORE: ${Game.best}`, CFG.VW - 24, 40);
    }
    // map selector (arrows or ◀/▶ keys); the arena behind is a live preview
    const mdef = Level.MAPS[Game.spMap] || Level.MAPS.plaza;
    MPUI.button(ctx, MPUI.R.titleMapL, '◀', { size: 18 });
    MPUI.button(ctx, MPUI.R.titleMapR, '▶', { size: 18 });
    this.hudFont(ctx, 26);
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(25,12,5,0.85)';
    ctx.strokeText(mdef.name, CFG.VW / 2, 584);
    ctx.fillStyle = CFG.C.gold;
    ctx.fillText(mdef.name, CFG.VW / 2, 584);
    this.hudFont(ctx, 14);
    ctx.fillStyle = 'rgba(246,226,184,0.6)';
    ctx.fillText(mdef.desc, CFG.VW / 2, 604);
    MPUI.button(ctx, MPUI.R.titleSolo, 'SINGLE PLAYER', { size: 28 });
    MPUI.button(ctx, MPUI.R.titleMp, 'MULTIPLAYER (LAN)', { size: 28, enabled: MPUI.netReady() });
    if (!MPUI.netReady()) {
      this.hudFont(ctx, 15);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(246,226,184,0.55)';
      ctx.fillText(Net.status === 'loading' ? 'loading network…' : 'no internet — multiplayer unavailable',
        CFG.VW / 2, 716);
    }
  },

  drawPause(ctx) {
    ctx.fillStyle = 'rgba(24,10,4,0.55)';
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    this.poster(ctx, 'PAUSED', CFG.VW / 2, 300, 90);
    this.hudFont(ctx, 24);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd9a0';
    ctx.fillText('P or ESC to resume  ·  M to mute  ·  R to restart', CFG.VW / 2, 380);
  },

  drawGameOver(ctx) {
    ctx.fillStyle = `rgba(70,8,4,${0.5 + Math.sin(Game.time * 1.5) * 0.05})`;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    this.poster(ctx, 'YOU GOT KILLED!', CFG.VW / 2, 230, 84, { fill: '#ff5a3c' });
    this.hudFont(ctx, 30);
    ctx.textAlign = 'center';
    ctx.fillStyle = CFG.C.paper;
    ctx.fillText(`SCORE  ${Game.score}`, CFG.VW / 2, 320);
    ctx.fillStyle = '#ffd9a0';
    this.hudFont(ctx, 24);
    ctx.fillText(`you made it to wave ${Waves.n}`, CFG.VW / 2, 356);
    if (Game.score >= Game.best && Game.score > 0) {
      const pulse = 1 + Math.sin(Game.time * 6) * 0.06;
      ctx.save();
      ctx.translate(CFG.VW / 2, 410);
      ctx.scale(pulse, pulse);
      this.poster(ctx, 'NEW RECORD!', 0, 0, 36, { fill: CFG.C.gold, rot: -0.03 });
      ctx.restore();
    } else if (Game.best > 0) {
      ctx.fillText(`best: ${Game.best}`, CFG.VW / 2, 400);
    }
    const pulse = 0.6 + Math.abs(Math.sin(Game.time * 2.4)) * 0.4;
    ctx.globalAlpha = pulse;
    this.poster(ctx, 'CLICK OR [R] TO GO AGAIN', CFG.VW / 2, 520, 36, { rot: 0 });
    ctx.globalAlpha = 1;
  },

  drawRewindOverlay(ctx) {
    // teal flicker + scanlines
    ctx.fillStyle = `rgba(34,184,168,${0.10 + Math.random() * 0.06})`;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    ctx.fillStyle = 'rgba(10,30,28,0.25)';
    for (let y = (Game.time * 300) % 8; y < CFG.VH; y += 8) ctx.fillRect(0, y, CFG.VW, 2);
    this.poster(ctx, '◀◀ REBOUND', CFG.VW / 2, CFG.VH / 2 - 120, 64, { fill: CFG.C.teal, rot: 0 });
    // edge streaks
    ctx.strokeStyle = 'rgba(200,255,245,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      const y = ((Game.time * 900 + i * 97) % CFG.VH);
      const len = 60 + (i * 53) % 140;
      ctx.beginPath();
      ctx.moveTo(((i * 197) % CFG.VW), y);
      ctx.lineTo(((i * 197) % CFG.VW) + len, y);
      ctx.stroke();
    }
  },

  // Night Market: darkness with a lantern radius around the local player.
  // Drawn over the world, under the HUD — ghosts/bullets beyond the glow are
  // naturally hidden beneath it.
  drawNight(ctx) {
    const p = Game.world.player;
    const px = CFG.VW / 2 + (p.x - Game.camX) * Game.zoom;
    const py = CFG.VH / 2 + (p.y - Game.camY) * Game.zoom;
    const R = 280 * Game.zoom;
    const dark = ctx.createRadialGradient(px, py, R * 0.45, px, py, R);
    dark.addColorStop(0, 'rgba(6,4,14,0)');
    dark.addColorStop(0.75, 'rgba(6,4,14,0.55)');
    dark.addColorStop(1, 'rgba(6,4,14,0.92)'); // clamps past R: constant darkness
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    const warm = ctx.createRadialGradient(px, py, 0, px, py, R * 0.5);
    warm.addColorStop(0, 'rgba(255,190,90,0.10)');
    warm.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
  },

  drawGrade(ctx) {
    // bullet-time tint
    const bt = 1 - Math.min(1, Game.timescale / 0.9);
    if (bt > 0.02) {
      ctx.fillStyle = `rgba(30,160,150,${bt * 0.13})`;
      ctx.fillRect(0, 0, CFG.VW, CFG.VH);
      // edge speed lines
      ctx.strokeStyle = `rgba(220,255,250,${bt * 0.18})`;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) {
        const y = (i / 8) * CFG.VH + Math.sin(Game.time * 3 + i) * 30;
        ctx.beginPath();
        ctx.moveTo(0, y); ctx.lineTo(90 + (i % 3) * 40, y);
        ctx.moveTo(CFG.VW, y + 40); ctx.lineTo(CFG.VW - 90 - (i % 3) * 40, y + 40);
        ctx.stroke();
      }
    }
    // damage / event flash
    if (FX.flashT > 0 && FX.flashColor) {
      ctx.fillStyle = FX.flashColor;
      ctx.globalAlpha = Math.min(1, FX.flashT * 8);
      ctx.fillRect(0, 0, CFG.VW, CFG.VH);
      ctx.globalAlpha = 1;
    }
    // low HP heartbeat vignette
    const p = Game.world.player;
    if ((Game.state === 'playing' || Game.state === 'mpPlaying') && p.hp < 32) {
      const k = (0.5 + Math.sin(Game.time * 5) * 0.5) * (1 - p.hp / 32);
      const grad = ctx.createRadialGradient(CFG.VW / 2, CFG.VH / 2, CFG.VH * 0.35, CFG.VW / 2, CFG.VH / 2, CFG.VH * 0.75);
      grad.addColorStop(0, 'rgba(120,10,5,0)');
      grad.addColorStop(1, `rgba(150,15,8,${0.25 + k * 0.3})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    }
    // vignette
    if (!this._vig) {
      const g = ctx.createRadialGradient(CFG.VW / 2, CFG.VH / 2, CFG.VH * 0.42, CFG.VW / 2, CFG.VH / 2, CFG.VH * 0.92);
      g.addColorStop(0, 'rgba(20,9,4,0)');
      g.addColorStop(1, 'rgba(20,9,4,0.42)');
      this._vig = g;
    }
    ctx.fillStyle = this._vig;
    ctx.fillRect(0, 0, CFG.VW, CFG.VH);
    // animated grain
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.translate(-(Math.random() * 80) | 0, -(Math.random() * 80) | 0);
    this._grainPat = this._grainPat || ctx.createPattern(this.grain, 'repeat');
    ctx.fillStyle = this._grainPat;
    ctx.fillRect(0, 0, CFG.VW + 160, CFG.VH + 160);
    ctx.restore();
    // mute chip
    if (AudioSys.muted) {
      this.hudFont(ctx, 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(246,226,184,0.6)';
      ctx.fillText('MUTED [M]', CFG.VW - 14, CFG.VH - 12);
    }
  },
};

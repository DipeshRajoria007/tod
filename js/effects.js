// Juice central: pooled particles, floating score text, screenshake (trauma
// model), hitstop, muzzle flashes. Everything here is fire-and-forget.
const FX = {
  particles: [],   // pooled: {alive, x,y,vx,vy,life,maxLife,size,color,kind,rot,vr}
  floaters: [],    // {x,y,text,sub,life,maxLife,scale,color,vy}
  trauma: 0,       // screenshake intensity 0..1
  hitstopT: 0,
  flashT: 0, flashColor: null,
  _pool: [],

  reset() {
    this.particles.length = 0;
    this.floaters.length = 0;
    this.trauma = 0; this.hitstopT = 0; this.flashT = 0;
  },

  shake(amount) { this.trauma = Math.min(1, this.trauma + amount); },
  hitstop(seconds) {
    if (Game.mp) return; // frame-freezes would desync multiplayer
    this.hitstopT = Math.max(this.hitstopT, seconds);
  },
  flash(color, t = 0.08) { this.flashColor = color; this.flashT = t; },

  spawn(props) {
    const p = this._pool.pop() || {};
    p.alive = true;
    p.x = props.x; p.y = props.y;
    p.vx = props.vx || 0; p.vy = props.vy || 0;
    p.life = p.maxLife = props.life || 0.5;
    p.size = props.size || 3;
    p.color = props.color || '#fff';
    p.kind = props.kind || 'dot';
    p.rot = props.rot || 0; p.vr = props.vr || 0;
    p.drag = props.drag != null ? props.drag : 3;
    p.grav = props.grav || 0;
    this.particles.push(p);
    return p;
  },

  // ---- recipes ----
  blood(x, y, angle, n = 8) {
    for (let i = 0; i < n; i++) {
      const a = angle + U.rand(-0.7, 0.7), sp = U.rand(60, 260);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.2, 0.5), size: U.rand(2, 5),
        color: U.chance(0.5) ? CFG.C.blood : CFG.C.bloodBright, kind: 'dot', drag: 5,
      });
    }
  },

  gib(x, y) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * TAU, sp = U.rand(40, 320);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.3, 0.7), size: U.rand(2, 6),
        color: U.pick([CFG.C.blood, CFG.C.bloodBright, '#5e1212']), kind: 'dot', drag: 6,
      });
    }
  },

  dust(x, y, n = 6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = U.rand(15, 70);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 12,
        life: U.rand(0.4, 0.9), size: U.rand(4, 9),
        color: 'rgba(210,175,120,0.5)', kind: 'puff', drag: 2,
      });
    }
  },

  sparks(x, y, angle, n = 5) {
    for (let i = 0; i < n; i++) {
      const a = angle + Math.PI + U.rand(-0.9, 0.9), sp = U.rand(120, 420);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.08, 0.25), size: U.rand(1.5, 3),
        color: U.pick(['#ffd98a', '#ffad33', '#fff2cc']), kind: 'spark', drag: 4,
      });
    }
  },

  shell(x, y, angle) {
    const a = angle + Math.PI / 2 + U.rand(-0.4, 0.4);
    this.spawn({
      x, y, vx: Math.cos(a) * U.rand(60, 140), vy: Math.sin(a) * U.rand(60, 140),
      life: U.rand(0.4, 0.7), size: 3, color: '#d9aa3c', kind: 'shell',
      rot: Math.random() * TAU, vr: U.rand(-12, 12), drag: 4,
    });
  },

  muzzle(x, y, angle, big = false) {
    this.spawn({
      x: x + Math.cos(angle) * 6, y: y + Math.sin(angle) * 6,
      vx: 0, vy: 0, life: 0.06, size: big ? 18 : 11,
      color: '#ffe9a8', kind: 'muzzle', rot: angle,
    });
  },

  explosion(x, y, r) {
    this.spawn({ x, y, life: 0.28, size: r, color: '#fff', kind: 'ring' });
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, sp = U.rand(60, r * 4);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.15, 0.5), size: U.rand(3, 9),
        color: U.pick(['#ffce54', '#ff7a2f', '#ff5a1f', '#fff2cc']), kind: 'dot', drag: 5,
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU, sp = U.rand(20, 90);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 25,
        life: U.rand(0.5, 1.2), size: U.rand(8, 18),
        color: 'rgba(50,40,35,0.5)', kind: 'puff', drag: 1.5,
      });
    }
  },

  confetti(x, y, n = 30) {
    const colors = [CFG.C.pink, CFG.C.gold, CFG.C.teal, CFG.C.hot, '#8ac6ff'];
    for (let i = 0; i < n; i++) {
      const a = U.rand(-Math.PI, 0), sp = U.rand(80, 340);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.6, 1.4), size: U.rand(3, 5), color: U.pick(colors),
        kind: 'confetti', rot: Math.random() * TAU, vr: U.rand(-15, 15), drag: 1.6, grav: 260,
      });
    }
  },

  splinters(x, y) {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU, sp = U.rand(60, 240);
      this.spawn({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: U.rand(0.3, 0.6), size: U.rand(2, 5),
        color: U.pick([CFG.C.crate, CFG.C.crateDark, '#8f6229']), kind: 'shell',
        rot: Math.random() * TAU, vr: U.rand(-10, 10), drag: 4,
      });
    }
  },

  floater(x, y, text, { sub = null, color = '#fff', scale = 1, life = 0.9 } = {}) {
    this.floaters.push({ x, y, text, sub, life, maxLife: life, scale, color, vy: -46 });
    if (this.floaters.length > 24) this.floaters.shift();
  },

  // ---- update / render ----
  update(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.flashT = Math.max(0, this.flashT - dt);
    const parts = this.particles;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        this._pool.push(p);
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      p.vx -= p.vx * p.drag * dt;
      p.vy -= p.vy * p.drag * dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= 0.94;
      if (f.life <= 0) this.floaters.splice(i, 1);
    }
  },

  shakeOffset() {
    const t = this.trauma * this.trauma;
    return [U.rand(-1, 1) * 22 * t, U.rand(-1, 1) * 22 * t];
  },

  renderWorld(ctx) { // called inside the camera transform
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      ctx.globalAlpha = Math.min(1, t * 2);
      switch (p.kind) {
        case 'dot':
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + t * 0.5), 0, TAU); ctx.fill();
          break;
        case 'puff':
          ctx.fillStyle = p.color;
          ctx.globalAlpha = t * 0.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, TAU); ctx.fill();
          break;
        case 'spark':
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
          ctx.stroke();
          break;
        case 'shell':
        case 'confetti':
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          ctx.restore();
          break;
        case 'muzzle': {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(0, -p.size * 0.35);
          ctx.lineTo(p.size, 0);
          ctx.lineTo(0, p.size * 0.35);
          ctx.closePath(); ctx.fill();
          ctx.restore();
          break;
        }
        case 'ring': {
          const rt = 1 - t;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 6 * t + 1;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * U.easeOutCubic(rt), 0, TAU); ctx.stroke();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;

    for (const f of this.floaters) {
      const t = f.life / f.maxLife;
      const pop = f.maxLife - f.life < 0.12 ? 1 + (0.12 - (f.maxLife - f.life)) * 6 : 1;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(pop, pop);
      ctx.rotate(-0.04);
      ctx.globalAlpha = Math.min(1, t * 3);
      ctx.font = `${Math.round(17 * f.scale)}px ${CFG.FONT.hud}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(25,12,5,0.9)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      if (f.sub) {
        ctx.font = `${Math.round(12 * f.scale)}px ${CFG.FONT.hud}`;
        ctx.strokeText(f.sub, 0, 15 * f.scale);
        ctx.fillStyle = '#ffe9b0';
        ctx.fillText(f.sub, 0, 15 * f.scale);
      }
      ctx.restore();
    }
  },
};

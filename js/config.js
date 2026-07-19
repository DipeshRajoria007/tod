// ¡Total Locura! — tuning constants. Everything gameplay-adjustable lives here.
const CFG = {
  VW: 1280, VH: 720,            // design-space viewport (canvas letterboxes to this)
  WORLD_W: 1792, WORLD_H: 1152, // arena size in px
  TILE: 64,

  PLAYER: {
    r: 13, hp: 100, speed: 265,
    diveSpeed: 620, diveTime: 0.55, diveCooldown: 0.85, diveIframes: 0.42,
    // bullet time: hold Shift drains meter; kills refund it
    meterMax: 100, meterDrain: 30, meterRegen: 6, meterPerKill: 9,
    btScale: 0.32,            // world timescale during held bullet time
    diveScale: 0.55,          // milder free slow-mo during a dive (full BT costs meter)
    btPlayerBoost: 0.45,      // player keeps this fraction of lost time (moves "faster" than world)
    startRebounds: 1, maxRebounds: 3,
  },

  WEAPONS: {
    pistols:  { name: 'DUAL PISTOLAS', rate: 7.5,  dmg: 13,  spd: 950, spread: 0.055, pellets: 1, kick: 2.2, sfx: 'pistol',  tracer: '#ffd98a' },
    smg:      { name: 'LA CHICHARRA',  rate: 12.5, dmg: 10,  spd: 900, spread: 0.11,  pellets: 1, kick: 1.6, sfx: 'smg',     tracer: '#ffe8b0', clip: 150 },
    shotgun:  { name: 'LA ESCOPETA',   rate: 1.35, dmg: 9,   spd: 820, spread: 0.30,  pellets: 7, kick: 9,   sfx: 'shotgun', tracer: '#ffc27a', clip: 30 },
    golden:   { name: 'PISTOLA DE ORO', rate: 3.2, dmg: 999, spd: 1100, spread: 0.0,  pellets: 1, kick: 6,   sfx: 'golden',  tracer: '#ffe14d', clip: 8 },
    mariachi: { name: 'EL MARIACHI',   rate: 15,   dmg: 11,  spd: 950, spread: 0.16,  pellets: 2, kick: 2.5, sfx: 'smg',     tracer: '#ffdf3d' },
  },

  ENEMIES: {
    thug:    { hp: 32,  spd: 108, r: 12, rangeMin: 190, rangeMax: 330, windup: 0.42, fireCd: 1.15, burst: 1, dmg: 10, bulletSpd: 370, spread: 0.09, score: 100, name: 'pistolero' },
    machete: { hp: 24,  spd: 232, r: 12, rangeMin: 0,   rangeMax: 0,   windup: 0.34, fireCd: 1.0,  burst: 0, dmg: 16, bulletSpd: 0,   spread: 0,    score: 125, name: 'machetero', melee: true },
    runner:  { hp: 26,  spd: 178, r: 11, rangeMin: 150, rangeMax: 280, windup: 0.36, fireCd: 1.5,  burst: 3, dmg: 7,  bulletSpd: 420, spread: 0.14, score: 150, name: 'corredor' },
    heavy:   { hp: 85,  spd: 72,  r: 15, rangeMin: 70,  rangeMax: 190, windup: 0.55, fireCd: 1.8,  burst: 1, dmg: 11, bulletSpd: 400, spread: 0.32, score: 250, name: 'gordo', pellets: 5 },
    jefe:    { hp: 700, spd: 62,  r: 21, rangeMin: 160, rangeMax: 420, windup: 0.85, fireCd: 3.2,  burst: 14, dmg: 7, bulletSpd: 430, spread: 0.13, score: 1500, name: 'EL JEFE', boss: true },
  },

  LOCO: {
    mariachi: { name: 'EL MARIACHI', dur: 9,   icon: 'guitar' },
    tornado:  { name: 'EL TORNADO',  dur: 2.4, icon: 'tornado', dps: 130, radius: 78 },
    golden:   { name: 'PISTOLA DE ORO', dur: 0, icon: 'gun' },
    pinata:   { name: 'PIÑATA EXPLOSIVA', dur: 0, icon: 'pinata', blastR: 135, blastDmg: 130, shards: 22 },
  },

  DROPS: { health: 0.11, ammo: 0.16, loco: 0.05, rebound: 0.035 },

  COMBO: {
    decay: 3.4,               // seconds without a kill before combo resets
    // streak names shown as the combo climbs
    tags: [
      [2, '¡Bueno!'], [4, '¡Muy Bien!'], [6, '¡Órale!'], [8, '¡Chido!'],
      [11, '¡LOCO!'], [15, '¡TOTAL LOCURA!'],
    ],
  },

  MP: { // LAN multiplayer (see js/net.js, js/mp.js, js/mpui.js)
    PROTO: 1, APP_ID: 'total-locura-v1',
    MAX_PLAYERS: 8,
    TICK: 20,               // player-state broadcasts per second
    INTERP: 0.10,           // ghosts render this far in the past (s) to absorb jitter
    EXTRAP_MAX: 0.12,       // max extrapolation when ticks stall (s), then freeze
    STALE_MS: 3000,         // hide a ghost silent for this long
    RESPAWN: 3, SPAWN_IFRAMES: 2,
    FRAG_LIMITS: [5, 10, 20, 30],
    TIME_LIMITS: [180, 300, 600],
    PICKUP_EVERY: 11, PICKUP_MAX: 5,
    PICKUP_TYPES: ['health', 'health', 'smg', 'shotgun'], // weighted pick
    EXTRA_SPAWNS: [[0.5, 0.68], [0.28, 0.5], [0.72, 0.5]], // world-fraction points beyond Level.gates
    PICKUP_SPOTS: [[0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5], [0.35, 0.26], [0.65, 0.74]],
    NAME_MAX: 10,
    // FFA identity triples (jacket/rim/band); slot assigned per player at match start
    COLORS: [
      { jacket: '#6e4526', rim: '#f6e2b8', band: '#e33b63' },
      { jacket: '#2f4a6e', rim: '#8ac6ff', band: '#ffc93c' },
      { jacket: '#5a2f6e', rim: '#d9a0ff', band: '#22b8a8' },
      { jacket: '#2f6e4a', rim: '#7ef0a0', band: '#ff5a1f' },
      { jacket: '#6e2f2f', rim: '#ff8a7a', band: '#ffc93c' },
      { jacket: '#57606e', rim: '#e8f0ff', band: '#e33b63' },
      { jacket: '#6e5a2f', rim: '#ffe14d', band: '#1f8a80' },
      { jacket: '#30343a', rim: '#c9ced4', band: '#ff5a1f' },
    ],
    TEAMS: [
      { key: 0, name: 'ROJOS', jacket: '#7a2f2f', rim: '#ff8a7a', band: '#ff5a1f', c: '#ff5a1f' },
      { key: 1, name: 'VERDES', jacket: '#2f5a4a', rim: '#7ef0d9', band: '#22b8a8', c: '#22b8a8' },
    ],
  },

  C: { // palette — sun-bleached border town
    sandA: '#d9a45f', sandB: '#d09a55', sandLine: '#c08a48',
    ink: '#2a1810', paper: '#f6e2b8',
    terracotta: '#b3502f', adobe: '#d17f4a', adobeDark: '#a8602f', roof: '#1f8a80',
    hot: '#ff5a1f', pink: '#e33b63', gold: '#ffc93c', teal: '#22b8a8', green: '#7aa03c',
    blood: '#8e1b1b', bloodBright: '#c22525',
    crate: '#a8702f', crateDark: '#7d5222', barrel: '#c0392b',
  },

  FONT: {
    display: '"Alfa Slab One", Impact, "Arial Black", sans-serif',
    hud: 'Staatliches, "Arial Narrow", Impact, sans-serif',
  },
};

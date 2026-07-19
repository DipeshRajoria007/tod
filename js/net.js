// LAN multiplayer transport: a thin wrapper over Trystero — a WebRTC mesh with
// serverless signaling over public Nostr relays. Nobody hosts anything: the
// internet is only needed while a peer joins; after the handshake all gameplay
// packets flow peer-to-peer over the LAN.
//
// The library is fetched with a dynamic import() so the game still boots fully
// offline — Net.status just lands on 'unavailable' and the title screen greys
// out the multiplayer button. Trystero 0.25.x API notes: makeAction returns an
// action object ({send, onMessage}); onPeerJoin/onPeerLeave are assigned as
// properties. Data channels are reliable+ordered, which is fine at LAN loss
// rates. Session/game semantics live in js/mp.js — this file only moves bytes.
const Net = {
  // 'loading' -> 'idle' (lib ready) | 'unavailable' (import failed / offline);
  // then 'connecting' (joiner waits for the host's lobby snapshot) -> 'ready'.
  status: 'loading',
  selfId: null,
  code: null,          // 5-letter room code while in a room
  isCreator: false,
  peers: {},           // peerId -> { ping }
  room: null,
  handlers: {},        // action name -> (data, peerId) => {}   (assigned by MP)
  onPeerJoin: null, onPeerLeave: null, // assigned by MP
  _lib: null, _acts: {}, _pingT: 0,

  ACTIONS: ['hello', 'lobby', 'start', 'st', 'shot', 'hit', 'death', 'spawn',
    'pkSpawn', 'pkClaim', 'pkTaken', 'obst', 'clock', 'end', 'quit', 'ping'],

  init() {
    import('https://esm.run/trystero@0.25.3').then((lib) => {
      this._lib = lib;
      this.selfId = lib.selfId;
      this.status = 'idle';
    }).catch(() => { this.status = 'unavailable'; });
  },

  makeCode() {
    let c = '';
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O: unambiguous to read aloud
    for (let i = 0; i < 5; i++) c += A[(Math.random() * A.length) | 0];
    return c;
  },

  create() {
    if (this.status !== 'idle') return null;
    const code = this.makeCode();
    this._join(code, true);
    this.status = 'ready'; // the creator IS the room; nothing to wait for
    return code;
  },

  join(code) {
    if (this.status !== 'idle') return false;
    this._join(code, false);
    this.status = 'connecting'; // MP calls markReady() when the host's lobby snapshot lands
    return true;
  },

  markReady() { if (this.status === 'connecting') this.status = 'ready'; },

  _join(code, creator) {
    this.code = code;
    this.isCreator = creator;
    this.peers = {};
    this._acts = {};
    this.room = this._lib.joinRoom({ appId: CFG.MP.APP_ID, password: 'tl-' + code }, code);
    for (const name of this.ACTIONS) {
      const a = this.room.makeAction(name);
      this._acts[name] = a;
      a.onMessage = (data, meta) => {
        const from = meta && typeof meta === 'object' ? meta.peerId : meta;
        if (name === 'ping') { this._onPing(data, from); return; }
        const h = this.handlers[name];
        if (h) h(data, from);
      };
    }
    this.room.onPeerJoin = (peerId) => {
      this.peers[peerId] = { ping: 0 };
      if (this.onPeerJoin) this.onPeerJoin(peerId);
    };
    this.room.onPeerLeave = (peerId) => {
      delete this.peers[peerId];
      if (this.onPeerLeave) this.onPeerLeave(peerId);
    };
  },

  send(name, payload, targetId = null) {
    const a = this._acts[name];
    if (!a || !this.room) return;
    // peers can churn mid-send; a failed delivery is never fatal to the sim
    try { a.send(payload, targetId ? { target: targetId } : undefined); } catch (e) { /* ignore */ }
  },

  leave() {
    if (this.room) { try { this.room.leave(); } catch (e) { /* already gone */ } }
    this.room = null;
    this._acts = {};
    this.peers = {};
    this.code = null;
    this.isCreator = false;
    if (this.status !== 'loading' && this.status !== 'unavailable') this.status = 'idle';
  },

  peerCount() { return Object.keys(this.peers).length + 1; },

  // lowest peer id among the survivors — deterministic host migration on every
  // client with zero election traffic
  lowestId() {
    let low = this.selfId;
    for (const id in this.peers) if (id < low) low = id;
    return low;
  },

  // ping heartbeat; MP/MPUI call this every frame while in a room
  update(rawDt) {
    if (!this.room) return;
    this._pingT -= rawDt;
    if (this._pingT <= 0) {
      this._pingT = 2;
      const t = performance.now();
      for (const id in this.peers) this.send('ping', { t }, id);
    }
  },

  _onPing(d, peerId) {
    if (d.e) { // our echo came back: round trip complete
      const p = this.peers[peerId];
      if (p) p.ping = Math.round(performance.now() - d.t);
    } else this.send('ping', { t: d.t, e: 1 }, peerId);
  },

  ping(peerId) { const p = this.peers[peerId]; return p ? p.ping : 0; },
};
window.Net = Net;

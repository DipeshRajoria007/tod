// Keyboard + mouse state. Mouse coords are kept in design space (1280x720);
// Game translates them to world space each frame.
const Input = {
  keys: new Set(),
  pressed: new Set(),   // keys that went down this frame — cleared by Game at end of frame
  mouse: { x: CFG.VW / 2, y: CFG.VH / 2, down: false, clicked: false },
  typed: [],            // per-frame character buffer for canvas text fields ('\b' = backspace)
  textActive: false,    // a text field is open: buffer typing, mute hotkeys

  init(canvas, toDesign) {
    window.addEventListener('keydown', (e) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey
        && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      // text-field typing: buffered before the e.repeat guard so backspace auto-repeats
      if (this.textActive && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.length === 1) { this.typed.push(e.key); e.preventDefault(); }
        else if (e.key === 'Backspace') { this.typed.push('\b'); e.preventDefault(); }
      }
      // Cmd combos swallow their keyups on macOS — never track them as held
      if (e.metaKey) return;
      if (!e.repeat) {
        this.keys.add(e.code);
        this.pressed.add(e.code);
        AudioSys.unlock();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'MetaLeft' || e.code === 'MetaRight') this.keys.clear();
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });

    canvas.addEventListener('mousemove', (e) => {
      const [x, y] = toDesign(e.clientX, e.clientY);
      this.mouse.x = x; this.mouse.y = y;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.down = true; this.mouse.clicked = true; }
      AudioSys.unlock();
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.down = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  },

  axis() { // WASD / arrows -> normalized [-1..1] vector
    let x = 0, y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    if (x && y) { const s = Math.SQRT1_2; x *= s; y *= s; }
    return [x, y];
  },

  endFrame() { this.pressed.clear(); this.mouse.clicked = false; this.typed.length = 0; },
};

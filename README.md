# ¡Total Locura!

A browser-playable fan homage to **Total Overdose** (Deadline Games, 2005) — a top-down
Mexican arcade shooter with shootdodge dives, bullet time, Loco Moves, style-combo
scoring, and the signature rewind-on-death **Rebound**.

Pure vanilla HTML5 canvas + WebAudio. No dependencies, no build step, no asset files —
every sprite and sound is procedural.

## Run it

```sh
python3 -m http.server 8000
```

then open <http://localhost:8000>. (Any static file server works: `npx serve`, etc.)

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | move |
| Mouse | aim + shoot (hold to auto-fire) |
| Space | **shootdodge** — dive with i-frames + bullet time |
| Shift (hold) | **bullet time** — drains the meter, kills refill it |
| Q | trigger stored **Loco Move** |
| P / Esc | pause |
| M | mute |
| R | restart |

## The good stuff

- **Rebound** — die with a teal hourglass token in reserve and time rewinds ~5 seconds,
  undoing everything (even exploded barrels), then you resume with a second chance.
- **Loco Moves** (gold star pickups): El Mariachi (guitar-case machine guns), El Tornado,
  Pistola de Oro (golden one-shot gun), Piñata Explosiva.
- **Style combos** — chain kills to climb the multiplier; dive kills, bullet-time kills and
  explosion kills pay bonus points (¡Bueno! → ¡Órale! → ¡TOTAL LOCURA!).
- Every 5th wave: **EL JEFE** and his minigun.
- Red barrels explode. Chain them.

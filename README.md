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

## Multiplayer (LAN)

Up to **8 players** on the same network — **Free-For-All** or **Team Deathmatch**
(RED vs GREEN, friendly fire off). Still a pure static site: there is no game
server. Peers connect directly over WebRTC; the join handshake is signaled through
free public Nostr relays via [Trystero](https://github.com/dmotz/trystero), loaded
from a CDN at runtime.

1. Everyone opens the same URL (the `http://<host-lan-ip>:8000` of whoever runs the
   static server, or a deployed copy such as GitHub Pages).
2. One player hits **MULTIPLAYER (LAN) → CREATE MATCH** and reads out the
   5-letter room code.
3. Everyone else joins with **JOIN WITH CODE**.
4. The host picks the mode, **map**, frag limit and time limit, then **GO!**

### Maps

Five arenas, each with its own play style (pick on the title screen for solo,
or in the lobby as host — everyone's lobby previews the arena live):

| Map | Twist |
| --- | --- |
| **The Plaza** | the balanced border-town classic |
| **Powder Depot** | barrel stacks and powder trails — one shot chains the whole yard |
| **Back Alleys** | an adobe maze; every corner is a shotgun ambush |
| **The Bullring** | almost no cover, +15% move speed and faster dives — pure duels |
| **Night Market** | you see only your lantern's glow; hunt by muzzle flash |

Notes: internet is needed only at join time (signaling + the CDN import) —
gameplay traffic stays on the LAN at ~1-5 ms. Bullet time, the Rebound and Loco
Moves are single-player-only (global time manipulation can't be shared); the
shootdodge keeps its i-frames. Weapon/health pickups spawn at fixed points.
Hold **Tab** for the scoreboard, **Esc** to quit to the lobby.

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

# Nitromafia

A browser car soccer game with solo freeplay, 1v1/2v2 matchmaking, public/private rooms and persistent guest profiles. Uses **VirxEC/rocketsim-rs**, RocketSim 2.2.1, and Bullet compiled together to WebAssembly for practice, and the same engine in a native Rust server for multiplayer. Three.js draws the resulting state.

## Run

```sh
npm ci
npm run setup
npm run dev
```

Open the URL Vite prints. A source checkout requires Git, Node.js 22.12+, Rust/rustup and Python 3. Setup fetches checksum-pinned collision inputs, installs Emscripten 4.0.23, and compiles physics and the engine-sound generator. Compiled physics and imported game assets are not included in source control. After setup, build a static distribution with `npm run build`; serve `dist/` over HTTP. WebGL 2 and WebAssembly exception handling must be supported by the browser.

The Octane GLB and recorded game sounds are optional. The game supplies a procedural car and generated sound effects by default. Use `npm run build:basic` to make that build even after installing optional assets. The physics binaries and render arena contain externally obtained collision data. See the [asset setup and source export instructions](assets/README.md).

### Local multiplayer

Keep Vite running and start the matchmaking server in a second terminal:

```sh
npm run server
```

`server/` is a separate Rust executable in the same repository as the browser client. They share RocketSim, collision inputs, and game data under `shared/`, so a single checkout keeps those pieces in sync. To build just the server, run `npm run assets:setup` and `npm run server` with Rust and a C++20 compiler.

Select **Play online** from the main menu or practice settings. Choose **1v1** or **2v2**, or create/join a room. By default, you wait in the lobby without playing. Choose **Practise in freeplay** before searching or **Practise while waiting** during a search; **Just wait in the lobby** switches back without losing your queue position. A full queue or room takes everyone into the match automatically. Queue counts, public rooms, room rosters, cancellation and copyable invite links are available in the lobby. Public invite codes are the exact room name (including case); those rooms reopen empty after a match and keep their name until they have been empty for 30 minutes or the server restarts. Private rooms use random codes/links that expire after one match; leaving an empty private lobby also removes it. Rooms start with two or four players. In 2v2, a remaining teammate can continue after a disconnect; an empty team forfeits.

The **Play online** menu badge counts unique players waiting in a queue or room, or participating in a match. Browsing menus, solo practice and result screens do not count. A player practising while queued still counts. Older clients' menu heartbeats cannot add to the count. An unavailable server displays **—** instead of a stale count.

Each browser saves a secret guest-session token and display name; the server persists profiles, played matches and wins in `--data-dir` (default `data/players.json`). Display names are editable in the lobby and are not reserved: multiple profiles can use the same name. Profiles are identified by their session token and player ID. Use separate browser profiles for distinct local players: one guest session has one active connection. Clearing browser storage loses access to that guest profile, but its display name can be used again; these are guest identities, without password login or cross-device recovery. A reserved customization object is stored with each profile for future car customization. Back up the data directory independently of game releases. Rooms/queues are temporary and reset with the server.

Room creators can select **Daylight**, **Twilight** or **Night** and **50–150% brightness**. These settings are sent to every participant when the match starts. **Graphics → This match** allows a personal lighting/brightness override that resets on leaving the match; ordinary saved graphics preferences are preserved.

Text chat is available during online matches: **Enter** opens a message to everyone and **Y** opens team chat. Type and press Enter to send, or Escape to close. The on-screen **Text chat** button also opens the composer, which has an audience selector and supports the controller keyboard. Opening chat releases driving controls while the match continues. Text is limited to 280 characters and rendered as plain text. The shortcuts can be remapped in Controls.

Quick chat remains available during online matches. Tap a D-pad direction to open a group, then a direction to send one of its four messages; keyboard defaults are **1–4**, or **T** to browse all groups. The on-screen Quick Chat button supports the mouse. Compliments, apologies and reactions go to everyone; **Team play** messages go to your team. All five shortcuts can be remapped in Controls. Text and quick chat share a reliable WebTransport stream and a server limit of four messages per player per four seconds. Team messages are delivered only to teammates.

The server listens on UDP `127.0.0.1:4433` for WebTransport and HTTP `127.0.0.1:4434` for the lobby, profiles, discovery and `/health`. Vite proxies `/api` to that HTTP endpoint. Set `NITRO_DISCOVERY_URL` before starting Vite to point the proxy at a different discovery server. Alternatively, `npm run build` followed by `npm run server` serves the production game directly at `http://127.0.0.1:4434`.

Matches use an authoritative native RocketSim simulation at 120 Hz, 60 Hz input/state datagrams, and a reliable event stream for matchmaking, goals and results. Clients send controls only; they cannot place the ball, teleport cars, enable unlimited boost or change match speed. Inputs are range checked and sequenced; stale controls are released after 300 ms. Disconnects or a ten-second input timeout forfeit the match. The server limits connections and input rate, removes disconnected queue entries, and can run multiple isolated matches. Defaults: five minutes, three-second kickoffs, two-second goal pauses, 33⅓ kickoff boost, standard pad respawns and sudden-death overtime on a tie.

The client supports both the current `datagrams.createWritable()` API used by Safari and the older `datagrams.writable` API. Current clients send neutral input while connecting/queued and opt into a readiness check: the server requires a valid input datagram before admitting them to matchmaking, so a client that cannot initialize its datagram writer cannot create an immediate disconnect forfeit. Existing clients remain compatible. Server logs record readiness failures, transport/control-stream errors and match input timeouts; connection-loss screens retain the actual client error. Safari WebTransport support requires iPadOS/Safari 26.4 or newer.

Multiplayer predicts motion locally in a separate 120 Hz RocketSim WASM arena, so steering, throttle, boost and jumps respond without waiting for a server round trip. Protocol 2 includes every car's full state (angular velocity, jump/flip timers, contacts and previous controls), ball spin, boost-pad cooldowns and the physics tick. A 1v1 snapshot is 1,110 bytes; a 2v2 snapshot is 1,886 bytes, split into two bounded datagrams and reassembled by tick. Incomplete snapshots expire without blocking newer ones. On arrival, the client restores the authoritative world, replays recent local inputs, and blends the visual correction without changing server authority. All cars and the ball share the same predicted timeline; remote cars use their last known controls until the next snapshot. Input/server clock alignment is calibrated during kickoff and slewed slowly during play, so jitter cannot change the replay horizon on every packet. The extra arena shares the physics module and leaves the practice simulation untouched. Legacy 1v1 clients remain supported.

Clients without prediction support keep the original snapshot protocol and use a monotonic render clock, adaptive jitter buffering and up to 100 ms of bounded extrapolation. Packet arrival never resets the render playhead. The server still accepts inputs only and owns collisions, scoring, boost and results; it does not rewind past authoritative collisions. Large unexpected contacts or long outages can still require corrections. Opening settings releases your controls while the match continues; leaving the tab opens settings too.

Local development uses an automatically generated, in-memory P-256 certificate valid for 13 days, pinned through the discovery response. Use a browser with WebTransport and certificate-hash support, such as current Chromium. For other machines, the page must be served in a secure context (normally HTTPS), UDP must be reachable, and the public endpoint and permitted page origin must be configured. For example, with your own trusted TLS certificate and HTTPS frontend:

```sh
npm run server -- --bind 0.0.0.0:4433 --http 127.0.0.1:4434 \
  --public-url https://game.example.com:4433/play \
  --origin https://game.example.com \
  --cert /path/to/fullchain.pem --key /path/to/privkey.pem
```

`--origin` may be repeated and replaces the default local allowlist. PEM certificates use normal browser certificate validation; `--pin-certificate` opts into hash pinning for a supplied short-lived P-256 certificate. Hash-pinned certificates must meet the browser's WebTransport certificate requirements. Other options: `--match-seconds 300`, `--max-players 64` (maximum 128), and `--help`. This repository does not provision or publish hosting.

## Controls

**Keyboard + mouse** is the default: W/S drives and pitches in the air, A/D steers and yaws, Space/RMB jumps, LMB/B boosts, Shift powerslides (and rolls in the air), and Q/E provides dedicated air roll. Mouse movement does not steer in this mode.

**Mouse Pilot** uses relative movement: move left/right to steer and yaw, and up/down to pitch. Input responds immediately with no initial deadzone; it returns to straight after you stop moving. The default response curve boosts small movements while quick flicks reach full steering. Click the arena to capture the mouse so screen edges do not limit movement; raw input is used when supported. Esc releases the pointer and pauses. The centred indicator shows steering/pitch deflection rather than the desktop cursor location. W/S keyboard pitch, keyboard throttle and A/D steering remain available in Mouse Pilot.

Open **Esc → Controls** and choose **Keyboard**, **Mouse Pilot**, or **Gamepad**. The editor shows only that device's bindings and options. Keyboard and mouse buttons have independent slots, so rebinding a mouse button cannot replace a keyboard key. Restore defaults affects the selected device only. Mouse sensitivity supports **0.1–30×**, with a slider and an editable numeric value; response curve, return time, movement deadzone and inverted pitch are configurable. Below 1, the response curve gives more steering from small movements; 1 is linear. Controller deadzone and button/stick remapping are shown under Gamepad. Esc cancels capture and Delete clears a slot. Settings save automatically; old mixed keyboard/mouse bindings are migrated without losing custom keys. Controls is a System Options tab; the main-menu Controls choice and help shortcut open that same tab.

Gamepads can take over automatically in either keyboard or mouse mode. Selecting Gamepad explicitly uses the controller for driving while keyboard Esc remains available for menus. Moving the mouse takes over again in Mouse Pilot. Mouse button bindings also work in Keyboard mode. Keyboard remains the default.

| Action | Keyboard / mouse | Standard controller |
|---|---|---|
| Accelerate / reverse | W / S or up / down | RT / LT |
| Steer / airborne yaw | A / D or left / right; Mouse X in Mouse pilot | Left stick X |
| Airborne pitch | W / S; Mouse Y in Mouse pilot | Left stick Y |
| Jump / double jump / flip | Space or right mouse | A |
| Boost | B or left mouse | B |
| Powerslide / free air roll | Shift (+ A / D in air) | X (+ stick X in air) |
| Air roll left / right | Q / E | Unbound |
| Ball / car camera | C | Y |
| Camera swivel | Unbound | Right stick |
| Look behind | V | Right stick press |
| Players / connection | Hold Tab | Hold LB |
| Reset arena | R | RB (practice) |
| Ball in front / pop / pass / recover | 1 / 2 / 3 / 4 | D-pad down / up / left / right |
| Pause / settings | Esc | Start / Menu |
| Control reference | H | — |

Hold jump for additional height; release before the second press. Directional input on the second press performs a dodge. Touch devices receive a joystick, jump, boost, and drift buttons. Select **Freeplay** to practice. Losing browser focus or switching tabs releases held controls without opening Pause. Esc or the controller Menu button still opens Pause manually.

## Main menu and audio

The main menu uses an inward-facing textured cellwall, a glass emblem, and selection rows that move together along an elliptical orbit when the selection changes, inspired by early console dashboards. The background follows TeamUIX's Three.js approach: a repeating cellular texture, off-center camera, fog and slow rotation. Its colour stays steady. Use mouse/touch, up/down + Enter, or the connected gamepad D-pad/stick + A to navigate. Controller menus have their own selection state and highlight. Directions follow the visual rows and columns; held directions repeat. Left/right adjusts sliders, checkboxes and selects. A confirms buttons or opens an in-game option picker; B cancels or returns to the parent menu. LB/RB switches tabs and remembers the selected control on each page. A on a text field opens the on-screen keyboard; Menu saves and B cancels. Controllers without a browser standard mapping are accepted too; generic devices use the usual first stick and first two buttons. Controls, settings, and credits can be opened before playing. Returning restores the original main-menu selection. The pause menu can return to the main menu while preserving the current practice session. Reduced-motion preferences snap menu selections into place and stop the background animation and continuous menu rendering.

The engine uses [Antonio-R1's engine-sound-generator](https://github.com/Antonio-R1/engine-sound-generator), matching the upstream WASM demo's four-cylinder preset, waveguide lengths, equal intake/block/exhaust mix and output clamp. RPM follows road speed, throttle, airborne revs, boost and virtual gear changes with hysteresis. The engine remains audible while coasting and idling; lifting the throttle eases the revs down rather than muting combustion. The worklet preallocates its buffers and bypasses synthesis while inactive, keeping audio generation off the rendering thread. Local fixes initialize its delay lines/crank phase; combustion synthesis is unchanged. Source, MIT license and build notes are in `vendor/engine-sound-generator/`; rebuild with `npm run build:engine` using the existing Emscripten toolchain.

When installed through the [local audio importer](assets/README.md#optional-original-sound-effects), boost start/loop/release, car/ball impacts, goals and menu sounds use the selected ItsBrank/RocketLeague-Audio clips. Recorded motor layers provide a fallback if the worklet cannot run. The default build uses synthetic impacts and goals alongside the generated engine. Ball impacts keep their pitch and change volume with relative impact speed. Game sounds load after the first interaction and can be muted independently of the radio.

A dark, self-contained startup screen covers the page until styles, physics, models and the first menu frame are ready. Missing scripts or styles show a readable error and Reload button. Larger, heavier UI type is used throughout the menu, settings, controls and radio. Gameplay uses an orange segmented boost gauge, a lower-left Ball Cam indicator with its configured binding, and blue/orange match scores. The decorative goal frames have rounded upper corners, and fence supports stay outside their openings.

The Octane has continuous volumetric blue exhaust with warm orange shock cells and burner glow. The WebGL shader adapts [aeronautic](https://github.com/Romainlg29/aeronautic)'s plume field, shock lozenges/barrel sheets, gradient-noise volume and radiative-transfer approach. Each rear burner stack emits into one smooth volume, replacing the overlapping flame planes. The five physical outlets merge into the plume near the model. A single instanced draw uses 16–32 bounded ray samples per pixel and one shared 32³ noise texture. Short idle plumes grow into boost jets over 90 ms and return to idle over 120 ms. At top speed, separate white/blue/purple trails originate at the model's actual rear-tire bottom centres, follow the driven path and fade over time. These effects work for both cars and respect **Animated effects**. The source revision, adapted files and MIT license are bundled under `public/effects/` and `public/licenses/`. Goals consume the visible ball in a bright burst with expanding shockwaves and 320 flying sparks. Car controls and physics continue during the celebration, in both practice and multiplayer; held practice inputs survive the automatic arena reset.

System Options has **Gameplay**, **Graphics**, **Controls**, **Engine Sound** and **Jet Exhaust** tabs. Gameplay and Graphics use a single column, with practice, camera, audio, rendering, lighting and detail options grouped by type. The Controls tab contains the selected device’s keybindings, including **Toggle music**; there is no separate music-shortcut editor in Gameplay. Engine Sound and Jet Exhaust retain their existing tuning controls and layouts. **Reset to default** restores the engine sound configuration. **Start rev sweep** cycles from 850 to 7,500 RPM and back every 2.8 seconds while tuning, including when game sounds are muted; it stops when leaving the tab/settings or switching away from the game.

**LB/RB** switches menu tabs (also Search/Queue in music); keyboard **[ / ]** does the same. D-pad/arrow navigation, repeated held directions, A/Enter activation and B/Esc back work across the settings, lobby and music player. Tab/Shift+Tab stays within the open dialog. Select a text field with A to use the on-screen keyboard: X deletes (hold to repeat), Y inserts a space, bumpers change case, Menu accepts and B cancels. Room names can be left blank to use the profile's name. R3 opens/closes music in menus; during gameplay it holds rear view. Opening the music player can be assigned another controller binding. Gameplay Audio also has an Open music player button. Controller binding capture accepts LB+RB to cancel and LB+X to clear.

Controller defaults follow the standard Rocket League layout, including left D-pad for compliments and up for team information in online matches. Saved bindings that match the previous defaults migrate to the corrected layout; other custom bindings remain. The Jet Exhaust tab offers Automatic, Full detail and Simple jets, with configurable close-up distance and screen coverage limits for Automatic. Graphics includes optional 3D grass: one instanced batch of nearby opaque blades, faded out at distance and altitude and disabled by the Performance preset.

The exhaust preview uses the actual arena, car, exhaust instance, saved tuning, lighting, resolution, anti-aliasing, tone mapping and gameplay frame limit. A separate orbit camera lets you drag around the car, inspect it from above or below, zoom with the scroll wheel and reset the view. The arena is not darkened by a preview overlay, and the preview camera never changes ball cam or the gameplay camera. Slider changes apply immediately to the same exhaust instance used in play.

The preview also supports **right stick** rotation and **LT/RT** zoom; keyboard uses **Alt + arrows** and **Page Up/Down**. Its Reset view button is reachable from keyboard/controller navigation. Boost retains simple blue jet meshes when Animated effects is off, and the boost gauge lights up whenever boost is active.

**Gameplay → Camera** exposes distance, height, angle, stiffness and transition speed alongside horizontal FOV. Ball Cam tracks the ball with the car's bounds kept inside the frame and holds its orbit heading when the ball is nearly overhead. Car Cam uses stable wheel contact and horizontal travel to follow aerials, speed flips and recoveries. The camera can retract and move along the arena boundary to keep the car visible near walls and corners.

## Music widget

When enabled, the radio starts with the first click or key press after loading. Borderless now-playing artwork, title and artist appear at the bottom centre during gameplay, with a compact layout on narrow screens. Metadata loads before playback. Click now playing or press **M** to open the search, queue and volume player. If playback is blocked, it retries on a later gesture. The player remembers Pause and the volume across reloads. Opening the widget pauses practice and releases mouse capture. Multiplayer keeps running while your driving inputs are released.

Backtick toggles music on/off without opening any panel. Change **Toggle music** in **Settings → Controls**, under the appropriate device. The Gameplay tab also has a Music switch.

API calls go directly to the configured Spotifm server. Play and Queue affect that shared station. The API must return CORS headers permitting the game's origin. Connection errors appear in the widget.

To enable the widget, copy `.env.example` to `.env.local` and enter your own API and stream URLs:

```dotenv
VITE_RADIO_ENABLED=true
VITE_RADIO_API_BASE=https://radio.example.com
VITE_RADIO_STREAM_URL=https://radio.example.com/listen
```

Restart Vite or rebuild after changing the radio settings.

## Performance settings

Open **Settings → Graphics**. **Quality** and **Twilight** are the defaults: **100% render scale, anti-aliasing completely off**, full car materials, reflections, detailed fences, scenery and effects. Existing custom display choices are preserved. **Balanced** offers FXAA, simpler car lighting, reflections off and 85% render scale. **Performance** reduces render scale to 65% and disables anti-aliasing, detailed fences, distant scenery, animated effects and menu animation. All options can be adjusted individually and save locally:

- **Render scale (50–125%)** is the biggest GPU control. It changes the 3D drawing resolution while the HUD stays sharp. Device pixel ratio is capped at 1.25 before scaling.
- **Frame limit (30/60/120/unlimited)** controls rendering. Lowering it reduces load; it does not change the 120 Hz simulation.
- **Anti-aliasing** offers Off, lighter FXAA, or sharper 4× MSAA for gameplay. MSAA is limited to the GPU's supported sample count, with FXAA as a fallback. Resolution changes resize the anti-aliasing buffers too. Performance mode bypasses postprocessing entirely.
- **Arena lighting** switches between Daylight and Twilight immediately. Twilight adds a warm horizon, stars, a moon, darker hills and cool stadium lighting; instanced floodlight fixtures appear with scenery enabled. Lighting is independent of graphics presets, and keeps the field and ball readable. The turf also has fine procedural texture.
- **Car lighting, reflections, detailed fences, scenery and animated effects** reduce rendering cost. Low-detail fences are hidden above the lower ramps; their collision remains intact.
- **Animated menu** can be disabled. Gamepad input continues to work while the menu image is static.

The borderless FPS counter is at the top right. Sustained rendering below the chosen frame limit/display refresh rate shows a suggestion after two three-second windows. Choose **Auto adjust** or press **F8** while the suggestion is visible to opt into gradual render-scale/effect reductions, or open Graphics settings. The shortcut also works while the mouse is captured. Automatic performance is a saved checkbox in Graphics and can be disabled there. Menus, paused/hidden tabs and long resume stalls do not trigger the suggestion. Frame-limit scheduling preserves its phase across display refreshes, avoiding unnecessary lost frames on refresh rates such as 144 Hz without reducing visual quality.

Boost pads, ball patches and repeated arena pieces use instanced draws; camera collision checks are bounded and throttled. Active pads have animated gold halos, and full boost pads add floating cores and rising energy. These effects take two shared draws and are disabled with **Animated effects** (including the Performance preset). At a 1.5× display scale, Balanced draws about half as many pixels as the original default. These are workload reductions, not a guaranteed FPS increase on every GPU. Graphics options do not change collision geometry, tick rate, steering, ball physics or boost rules.

The prominent bottom-right FPS counter measures rendered frames over elapsed wall time, and is visible in the menu, gameplay and on phones. An unanimated menu is marked **STATIC**; it only draws when something changes, so its rendered FPS can be zero. Menu and pause rendering is capped at 30 FPS; the exhaust preview uses the gameplay frame-limit setting.

## Mechanics

- Fixed 120 Hz simulation, independent of display frame rate, with interpolated rendering.
- Standard gravity, ball physics, Octane hitbox/suspension, acceleration, speed caps, braking, powerslide, variable jump, double jump, directional dodge, air control, wall/ceiling driving, and car/ball collisions are handled by RocketSim.
- All 34 standard boost pads, including six full boost pads, use RocketSim pickup and respawn behavior. Unlimited boost is enabled by default; disable it in pause settings for normal consumption.
- Both goals detect scoring; orange-goal shots increase the practice counter, own goals reset the arena. Automatic reset follows after two simulation seconds.
- Ball tools, camera mode, horizontal FOV, sound, and 50%/75% simulation speed are available. Settings persist locally; session time and goals are session-only.
- The supplied Octane GLB, with its original materials/textures and four animated wheel groups, is aligned to RocketSim's chassis. Its rendering does not replace or change the engine's Octane hitbox or suspension.
- The arena has daylight, blue sky/clouds, distant hills, and see-through diamond mesh fences. Walls/goals use the exact collision triangles, plus RocketSim's floor, side-wall, and ceiling planes. The ceiling is visually transparent; the regulation collision height remains 2048 units. Decoration does not affect physics.
- RocketSim approximates Rocket League mechanics; this is not a claim of perfect parity with the original game. No Rocket League game code is used.

## Rebuild the Rust/C++ WebAssembly module

Install Rust/rustup, Python 3, Git, and Node.js first, then:

```sh
npm run assets:setup
npm run setup:physics
npm run build:physics
npm run build:engine
npm run build
```

The setup pins Emscripten **4.0.23** and installs Rust's `wasm32-unknown-emscripten` target. Set `EMSDK` to reuse a custom SDK path. The build compiles the original Rust bindings and C++ engine, exports a small C ABI, and produces `public/physics/rocketsim.js`, `public/physics/nitromafia_physics.wasm`, and `public/arena.json`. `Cargo.lock` pins crate dependencies. Native C++ LTO and `-march=native` are disabled on WASM; C++ uses WASM exceptions to match Rust's target. Physics stepping and state live in `physics/src/main.rs`; simulation equations remain upstream.

## Validation

`npm test` runs the built WASM module in Node and checks ground contact, pads, acceleration/speed limits, boost consumption/pickup, jump hold height, flips/double jump, floor/side-wall/backboard ball bounces, curved-wall driving, goal detection, car/ball momentum transfer, and 6,000 mixed-input stability ticks.

With the development server running, `npm run test:browser` tests loading, right-hand steering, driving, jumping, boost, pause, settings, cameras/rear view, goal scoring, help, ball tools, touch, and controller inputs, and captures screenshots. It uses an existing Chromium at `/usr/bin/chromium`; set `CHROMIUM_PATH` or install Playwright's browser and adjust that path for other systems. `TEST_URL` overrides the local URL. The inspection-based steering, rear-view, and goal checks require the development build; other checks also run against the production build.

`npm run test:controls` checks relative/raw mouse capture, immediate small-input response and return to neutral, actual steering and airborne pitch, keyboard pitch in Mouse Pilot, high sensitivity, separate device views/bindings/defaults, controller takeover/remapping, persistence, legacy migration and the short-screen editor. `npm run test:mouse` checks the input transfer curve, polling/frame-rate independence, return behaviour and high-sensitivity bounds.

`npm run test:menu` checks keyboard/gamepad navigation, pregame controls/settings/credits, mute, the actual goal audio callback, and returning from practice. It renders the goal sound in an OfflineAudioContext, checks attack/decay, stereo spread and output headroom, and writes `test-results/goal-impact.wav` for listening.

`npm run test:gamepad-ui` checks directional geometry and exercises the controller menus: selection independent of browser focus, grids, held sliders, checkboxes, option confirmation/cancellation, bumper tabs, parent selection restoration, virtual keyboard editing, manual Pause and focus loss without an automatic pause screen.

`npm run test:startup` delays JavaScript and WASM downloads, tests missing module/stylesheet recovery, verifies the startup cover and responsive arc menu, and exercises held D-pad navigation and slider adjustment. `npm run test:audio` renders the actual recorded motor mix offline to check idle, acceleration, coasting, paused silence and headroom, and verifies consistent impact pitch with strength-dependent volume.

`npm run test:effects` checks boost-only exhaust and intermediate animation frames, goal-effect shader compilation, ball visibility, driving through goal celebrations and held inputs through the practice reset, and captures the goal frame, exhaust and explosion.

`npm run test:radio` exercises the radio widget with mocked API calls and media playback. Import the optional sound effects first, then start Vite with `VITE_RADIO_ENABLED=true VITE_RADIO_API_BASE=https://radio.example.test VITE_RADIO_STREAM_URL=https://radio.example.test/listen npm run dev`. The test decodes the local Ogg clips and checks game audio independently of the radio.

`npm run test:engine` renders the actual WASM AudioWorklet offline and checks idle, load, coasting, RPM response, paused silence, finite samples and output headroom. It writes `test-results/generated-engine-drive.wav` for listening.

`npm run test:performance` checks the keyboard default and migration, removal of the sound preview, nonstandard gamepad menu/settings navigation, static menu input, graphics presets, render resolution, material switches, persisted settings and unchanged collision geometry. It reports actual draw calls and drawing-buffer size, rather than inferring hardware FPS from a software renderer.

`npm run test:server` checks native match kickoffs, scoring, reset, snapshots, overtime, demolition/respawn, invalid input, sequence wrapping and fragmented/bounded chat commands. `npm run test:multiplayer` opens two real Chromium game clients and checks menu presence, waiting without playing, switching to practice without losing queue position, cancellation/requeue, team assignment, identical authoritative snapshots, input acknowledgements, driving, boost consumption, settings restrictions, live pause, text/quick chat, typing input isolation, disconnect forfeits, public room names/reuse (including Unicode and URL-sensitive names) and private invite expiry. Four additional transport clients verify 2v2 team-chat privacy and chat rate limits. It starts a local server if none is running, and needs the Vite development server on port 5173. `MATCH_SERVER` overrides its health-check URL. Run browser suites sequentially on software rendering machines.

`npm run test:network` checks render-clock monotonicity through jitter, loss and packet bunching, then opens two real WebTransport clients with roughly 80 ms added round-trip delay, 0–20 ms per-direction jitter, reordering and 2% loss. It measures local versus authoritative input response, backward-motion events and steady-driving speed variation, and exercises predicted jumps/air roll and authoritative match completion. Rasterization is bypassed for these timing measurements while scene transforms, networking and RocketSim remain active.

## Sources and attribution

- [rocketsim-rs](https://github.com/VirxEC/rocketsim-rs), MIT, vendored at `c7623a1155b452a99667c45b823d1bc0fd41f397`.
- [RocketSim](https://github.com/ZealanL/RocketSim), MIT, vendored from `f80f9d90f922315c5877a81987845d3242ff1780` (2.2.1). Bullet includes its own license under `vendor/rocketsim-rs/RocketSim/libsrc/`.
- The 16 unencrypted standard Soccar collision meshes come from [RLGym/rlgym](https://github.com/RLGym/rlgym/tree/2fc8d435663454b7fe45d2556777efd65cba8c2d/rlgym/rocket_league/sim/collision_meshes/soccar). Their pinned origin and SHA-256 checksums are recorded in `physics/meshes/source.json`. These are externally sourced game geometry; the Rust wrapper's license does not establish ownership of those assets.
- Three.js (MIT), Orbitron and Share Tech Mono (SIL Open Font License). The build bundles fonts from the pinned Fontsource npm packages. Font license texts are under `public/fonts/`.
- Sound effects: optional local imports identified in `assets/rocket-league-audio.json`. The source is [ItsBrank/RocketLeague-Audio](https://github.com/ItsBrank/RocketLeague-Audio) at revision `af49f0471dcf0b5ba02bc6a9c753b81f7d231b82`. Rocket League audio belongs to its respective rights holders.
- Radio integration: the opt-in widget uses the [Spotifm API](https://waveplate.github.io/spotifm/) and your configured stream.
- Menu cellwall reference: [TeamUIX's Three.js implementation](https://teamuix.net/assets/cellwall.js), which credits horrible.dev / xbox-content, and [xemu.app's mesh motif](https://github.com/xemu-project/xemu-website/blob/master/resources/mesh_pattern.svg). The tile is redrawn procedurally and uses the project's existing Three.js renderer. [Theseus](https://github.com/MrMilenko/Theseus) was consulted as a reference for the original dashboard's scene and material system.
- [Octane - Rocket League Car](https://sketchfab.com/3d-models/octane-rocket-league-car-9910f0a5d158425bbc7deb60c7a81f69) by [Jako](https://sketchfab.com/fairlight51), [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/), supplied by the user. The original GLB is unchanged; runtime transforms align it to the physics chassis and animate its wheels. Credit is included in the game and `public/models/README.txt`.

Rocket League is a trademark of Psyonix/Epic Games. This is an independent practice project.

# Testing the TV app

## Unit tests

- `npm test` (repository root) includes `tests/tv.test.ts`: the controller adapter `tv/tv.js` (standard
  mapping of buttons, d-pad, hat, sticks and triggers; the right stick from Z / RZ, or RX / RY on gamepads
  without them; the remote's devices merged into one "TV remote" gamepad; quick taps kept until a display frame
  has seen them, then let go (a tap reads as long as it lasted, as a key's); a d-pad contact that bounces within
  24 ms is no second press; a flick of a stick between two frames read once; key repeats; Back meaning B in the menus and between rounds, Start in a round; releasing everything when the
  app goes to the background; one snapshot per display frame; the events waiting in the app fetched when the
  game reads its controllers, acted on once each; a remote press the game saw only once taken for a tap), and
  `tests/pads-tv.test.ts` (the same taps and holds as a key, the d-pad on the hat axes and the left stick, through
  `tv.js` and the game's readers, hold "right" for the same ticks; a stick wobbling near half way is one press;
  `virtual-search` and `virtual-remote` are no gamepads, never JOY 0), `tests/pacing.test.ts` (a round's ticks per
  refresh at 30 to 165 Hz, with refreshes missed and timestamps that wobble), `tests/between.test.ts` (at 50, 100,
  120 and 144 Hz a walking bomber is drawn where it is at each refresh; at 60 Hz each picture is a tick),
  `tests/e2e/renderer.spec.ts` (the picture is the former sharp shader's to 1/255, at 1920 x 1080 and 3840 x 2160),
  and
  `tests/controls.test.ts` (gamepads known by name, halves of a gamepad — A / RB bomb and B / RT special on the
  right one — the 1997 menus' KEY n / JOY n L / R).
- `npm run e2e` includes `tests/e2e/controls.spec.ts`, with made-up gamepads in Chrome: holding a button
  joins a gamepad whole, a short press is a menu press, a second hold shares it (left half, right half) while
  the first hold on a gamepad that already plays only says so, the controls dialog draws the controller it is
  about, the Controls screen shows everything the arrows reach on a television-sized screen, sticks in the pause
  menus, the d-pad in the fast-forward and the 1997 pause box, the modern line-up in the 1997 player setup.
- `gradlew.bat test lint` (in `android/`): `DisplayPolicy` (which display mode is 4K at the current refresh
  rate), `InputMath` (stick dead zones, the box's own input devices told from controllers), `NativeAudio.assetPath` (game URLs to packaged files, nothing outside
  them).

## Google TV emulators

Two Android 36 Google TV AVDs (image `system-images;android-36;google-tv;x86_64`): `pongwars_tv_qa`
(`tv_720p`) and `pongwars_tv_4k_qa` (`tv_4k`, run with `-memory 4096`). Headless:

```powershell
$env:ANDROID_TMP = 'D:\Temp\boombuds-emulator'   # the read-only overlay grows to a few GB; keep it off a full drive
emulator -avd pongwars_tv_qa -port 5556 -no-window -read-only -no-snapshot-save -no-audio -no-boot-anim
emulator -avd pongwars_tv_4k_qa -port 5558 -memory 4096 -no-window -read-only -no-snapshot-save -no-audio -no-boot-anim
```

Stop them with `adb -s emulator-5556 emu kill` (a killed process leaves its overlay files in the temp folder).

`tests/emulator-driver.cjs` (Node 22) drives the debug APK: it refuses anything but an emulator, attaches to the
app's own WebView through its DevTools socket, and creates a virtual TV remote (d-pad, OK, Back) and virtual
gamepads with AOSP's `uinput` tool, so their events go through Android's input stack, `MainActivity` and
`tv.js` like a paired controller's.

```powershell
cd android; .\gradlew.bat assembleSideloadDebug; cd ..
$env:BB_QA_SERIAL = 'emulator-5556'; node android/tests/emulator-smoke.cjs
$env:BB_QA_SERIAL = 'emulator-5558'; node android/tests/emulator-smoke.cjs
```

`emulator-smoke.cjs` checks, from a fresh install: the remote and the gamepad show up as gamepads; the remote's
arrows move the menu focus and OK opens Local Game; player 1 is the gamepad, a short OK of the remote does not
join but a held one does, a button held on the gamepad says it already plays and held again shares it (its left
half for player 1, its right half for a third player) until removing that player gives player 1 the whole gamepad
back; a round starts with gamepad, remote and computer players; both move their bombers;
with trigger bombs the gamepad's A still drops one at once and B sets it off; the remote's OK drops a bomb at
once, and with trigger bombs a short OK drops one when let go while a long OK (the special) sets it off; every effect and voice is preloaded in `SoundPool` (one at a time in the menus, on every pool once the round starts) and the bombs play there (no Web
Audio fallback); Back pauses (the simulation stops), Back resumes; between two rounds (a draw) Back asks whether to leave the
match, Back again stays and OK plays the next round; Quit returns to the lobby at once (the record says how many
milliseconds that took) and the curtain over the way back goes; nothing asked the TURN credentials API until then;
Network Game asks it and checks the relay (the answer, the check and any note on the screen are recorded, when the
build has a credentials API); Back returns to the main screen and, there, leaves the app; the WebView covers the whole output and the game canvas has one pixel per
physical pixel; no page errors. Screenshots and a JSON record go to `app/build/qa/<serial>/`.

`emulator-keyboard.cjs` plays with a virtual keyboard: the menus follow the arrows and Enter, the arrow keys and
E S D F play two bombers, Esc pauses.

`emulator-1997.cjs` plays 1997 mode with the remote: OK goes through the original menus to a round, "Back to
today" stays hidden during it, Back opens the original's pause box and its arrows and OK choose in it.

`emulator-screenshots.cjs` makes the store screenshots on the 4K emulator (the main screen, a lobby where a
second player took the right half of the gamepad by holding a button twice, two rounds); look at them, then send them with
`publishing/7-update-play-listing.bat -Screenshots`. `emulator-release-smoke.cjs` plays the signed release APK (no
DevTools there) with the virtual remote and takes screenshots to look at.

The emulators render with SwiftShader at a few frames per second: they prove input paths, sound routing and
pixels, not smoothness or real audio latency (HDMI, soundbars and a TV's own processing are outside the app).

## Performance on a TV box: `tools/dev/tv-trace.ts`

Frame times and long tasks of the debug APK on the emulator or on a real box, through adb and the WebView's
DevTools. It presses nothing: it drives the page through `window.__boombuds`.

```powershell
node tools\dev	v-trace.ts --serial <box> --phases launch,startup,home,level,end    # a real box (--trace: Chrome traces too)
node tools\dev	v-trace.ts --serial emulator-5556 --throttle 4                       # the emulator, CPU slowed 4 times
```

`launch` restarts the app (Android's launch time, then the page's long tasks), `startup` reloads the page,
`home` is 10 s of the main menu, `level` 15 s of a round of four computer players (skill 5, fast-forward off),
`end` that match to its end and back to the menus (the results wait 6 s when only computers play). For each:
pictures a second, the time between pictures (median, 95th and 99th percentile, longest), refreshes missed, long
tasks, the scripts that took the time, and how often `tv.js` asked the app for events. It writes
`tmp/tv-trace/<serial>/summary.json`. Chrome's tracing (`--trace`) costs a box a lot itself: compare runs made the
same way. A box left alone goes to sleep (and puts the television in standby over HDMI-CEC): the page then
stops, and the numbers of that run are not the game's.

## Results (5 December 2026, a Google TV Streamer)

On a Google TV Streamer (Android 14, MediaTek MT8696, WebView 158; its UI is composed at 1920 x 1080, the page sees
960 x 540 at a device pixel ratio of 2, the TV gets 4K), the debug build of 1.0.10, then the fixed one:

- **Rounds ran at 35 pictures a second** (the main menu at 60). The present pass looked up index and palette for
  four neighbours at every pixel of the 1920 x 1080 canvas (sharp edges at a scale of 2.25): eight dependent reads
  at 2 million pixels a frame. The picture is now turned into colours once at 640 x 480, then enlarged with one
  filtered read per pixel, the same sharp edges: **rounds at 60 (59.8 to 60.0), 95th percentile 16.8 ms**. The
  desynchronized canvas also kept the WebView's graphics thread busy 98 % of the time (30 % without it, the same 60
  pictures a second): the TV app's canvas is a normal one now; the website keeps its low-latency canvas.
- **The controllers**: `tv.js` asked the app for its events at every reading of the gamepads (about once a
  picture, 1 ms each) and held every press for 60 ms and two display frames, so a quick tap of the d-pad walked a
  bomber three or four ticks against a key's one; the box's `virtual-search` and two `virtual-remote` (remote keys
  and one gamepad button: Android counts them as gamepads; `dumpsys input`) showed up as gamepads and took the 1997
  menus' JOY 0. Now: a press reads as long as it lasted, the app is asked once a picture and only for a second after
  a controller event, a stick has hysteresis, and the box's own devices are part of the TV remote.
- Measured with `tv-trace.ts` without `--trace`, 1.0.10: main menu 60 pictures a second; a round 35.3 (median
  33.3 ms); its end to the menus with tasks up to 830 ms; launch: Android 1.4 s, the menus at 2.8 s, a 776 ms task.
  Fixed, before the box went to standby: rounds 59.8 to 60.0; the end of a round to the menus without a long task
  (a CPU profile of it on the box); launch: the menus at 2.6 s, longest task 658 ms.
- 6 December 2026, the whole of `tv-trace.ts` in one piece: home 60, a round 58.9 to 59.5 (95th percentile 16.8 ms),
  but the end of a round to the menus still had 11 long tasks up to 768 ms. The Local Game screen draws a picture
  of every arena: all eleven at once, each read back with a synchronous `readPixels` (up to 160 ms while the GPU
  caught up) and encoded with `toDataURL('image/webp')` (95 ms each, on the main thread). They are now drawn one
  at a time, a display frame apart, read back through a pixel buffer and a fence, and encoded with `toBlob` (off
  the main thread; the same WebP at 0.9). After: the end of a round to the menus 59.6 pictures a second, one long
  task of 134 ms (the Local Game screen built and laid out the first time it shows); launch: Android 1.3 s, the
  menus at 2.8 s.
- 10 December 2026: a controller is known by its Android descriptor, not its device id, which Android changes at
  every reconnection (seen with two Xbox controllers on a Google TV Streamer, in Capsule: after the box slept they
  moved the menus, but the game no longer read them, and A held in the lobby added a third controller). `tv.js`
  gives a returning controller its own gamepad and place back, a late removal of its old id changes nothing, and
  coming back to the front the app lists its devices so that a controller whose removal was lost (the app frozen
  in the background) is let go. Tests: `tests/tv.test.ts`, "a controller that comes back under a new device id".
- Startup, the same day: one task of 0.5 to 0.7 s before the menus first showed. The menus' pictures (power-up
  icons, the ten bombers, the main menu's walking bombers) were read back from the GPU with `readPixels` (about
  220 ms, the GPU still busy with the sprite textures) and encoded with `toDataURL` (about 130 ms), all in one
  task. They are now made before the menus show by `MenuArt.prepare()`: every read-back queued through a pixel
  buffer and a fence, the PNGs encoded with `toBlob`. Longest task: launch 690 to 710 ms before, 180 to 210 ms
  after; a page reload 490 to 570 ms before, 80 to 115 ms after. The menus come up about 0.1 to 0.3 s later
  (the splash stays meanwhile).
- The first opening of Local Game (60 to 130 ms) is the screen's first render and layout (cold layout 40 to
  95 ms, 21 to 26 ms the next time). Left as is: building the screen ahead of time would mount it, with its
  join-by-key listeners and arena pictures, while the main menu is on screen.

## Results (18 October 2026)

- `npm test` (88 tests), `npm run e2e` (20), JVM tests and lint pass.
- On the 720p emulator: `emulator-smoke.cjs`, `emulator-keyboard.cjs` and `emulator-1997.cjs` pass. Leaving a
  match reached the lobby in about 0.3 s there (it used to wait a second on the round's last picture before the
  menus were even built).
- Ten single taps of the remote and of a gamepad all reached the menus (the emulator falls seconds behind while
  it loads, so the test driver now waits for what a press should do instead of pressing once and hoping).
- The diagnostics overlay was read on the 720p emulator through its Options toggle: 60 fps, frame 16.7 ms,
  press to frame 19 ms, app to page 19 ms (that emulator's own input stack). A press is counted against the
  frame handed over after it, not the one already being drawn, which read as 0 ms at first.
- The input path was shortened for this release: Android hands a press to the page as soon as it has it instead
  of waiting for the next display frame, and the page takes whatever is waiting at the moment it reads its
  controllers (`AndroidHost.drainInput`), so a press lands in the frame that follows it.

## Results (15 October 2026)

- `npm test` (85 tests), `npm run e2e` (18), JVM tests and lint pass.
- On both emulators: `emulator-smoke.cjs` (a short OK of the remote is a menu press and a held one joins it; LB
  held on the gamepad adds a player on its left half; that player's ✕ gives the whole gamepad back),
  `emulator-keyboard.cjs` and `emulator-1997.cjs` pass. The smoke test now keeps players 1 and 2 from dying
  (their own trigger bombs, or a computer player's, could end the round before the pause step).
- Found and fixed on the way (reviews of the TV path): a held Back on Android 9–12 left the app (its repeats
  read as new presses); quick taps of a d-pad on the hat axes, or of a trigger, could be merged away between two
  frames; a gamepad whose Z / RZ are triggers (no key layout of its own) read its right stick as pushed up-left;
  the search key of remotes was swallowed; a dying page renderer closed the app (it now starts again).

## Results (14 October 2026, version 1.0.0)

- `npm test`, JVM tests and lint pass.
- Smoke test passes on both emulators. 720p: output 1280 x 720, WebView 1280 x 720, canvas 1280 x 720 at
  devicePixelRatio 1.33. 4K: output 3840 x 2160 at 60 Hz (the app's 4K request granted), WebView
  3840 x 2160, canvas 3840 x 2160 at devicePixelRatio 4; the arena is drawn at 4.5x with sharp pixel edges.
  Sound: 125 sounds (the session's effects and the announcers' next voices) loaded natively in about 5 s in
  the background on the idle 720p emulator (16.5 s for 238 sounds on one pool before: SoundPool creates a
  decoder for every file), 0 failures; every effect of the test round and the announcers played by
  `SoundPool`.
- Found and fixed on the way: the Android build unpacks `.gz` assets (the app now serves them under their
  web names); a menu bug that kept gamepads from joining a lobby when the browser hands out new gamepad
  objects on each poll (also fixed for the website); remote taps shorter than a slow frame were missed.

Before a release, try on the real TV: the remote, one and two gamepads, a network game against the website,
and whether the sound is in time with the picture through the TV's speakers and through a soundbar.

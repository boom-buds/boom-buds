# Boom Buds vs. the original game

Boom Buds rebuilds Atomic Bomberman (Interplay / Hudson Soft, 1997) rule by rule, from a written specification
of the original (spec), and uses the original's pictures, sounds, music and levels. The game itself — rounds,
pictures, sprites, fonts, palettes, sounds, music, levels, schemes, rules, timings and the screens between
rounds (draw, results, victory, Gold Bud roulette) — follows the original pixel for pixel, except for the
Hockey Rink's ice, which is only for show outside 1997 mode (§0b), one power-up of Boom Buds' own, the
Angel (§0c), and a few more additions of its own: idle animations, poop bombs, Revenge Carts, an arena with
a wind-up toy car, a choice of music and voices, controller vibration and HD artwork (§0d), all of which 1997 mode
leaves out. The menus are new
(§0); the original menus and dialogs are still available and are reproduced pixel for pixel too. This file
lists every place where Boom Buds differs on purpose, and the original behaviours that cannot be carried
over to a browser.

## 0. Modern menus

By default Boom Buds starts with its own menus, an HTML layer with new artwork (logo, loading screen,
main-menu picture) built for mouse, touch, keyboard and gamepad: *Local Game* (the players of the device, up
to four on a keyboard and two on each gamepad, plus computer players, the arena with a snapshot of each, the
rules), *Network Game* (games on your
network, room codes, a lobby), *Controls* (control sets), *How to Play* and *Options*. They replace the
original title → main menu → control selection → map selection → settings chain. The rounds and the screens
between them are the original ones. The original program flow, menus and dialogs are still there, unchanged
except for the network screens (§4): see 1997 mode below. A small line at the bottom of the main menu says that
Boom Buds is a fan remake of Atomic Bomberman (Interplay, 1997), not affiliated with Interplay or Konami.

New in the modern menus: every player picks a colour (the bomber picture on their card) and, in team games, a
team; in network games everybody does it for their own players and the host for the computer players (the
original tied colour and team to the player's row). In team games the players' cards are white or red, and the
list shows how many play for each side. A pause
menu during rounds (Esc: resume, end the round in a draw, Options, quit the match; Options there are the
menus' own, without what would leave the round); between rounds, where the original
left the match at the first Esc, Esc asks first (keep playing, or quit). In a network game the pause stops
the round for everybody: the host's command channel carries it, so every machine's simulation stops and goes
on at the same tick, and the machines keep exchanging inputs meanwhile (nobody is given up on, however long the
pause); every machine shows who paused, anyone can resume, and a countdown (3, 2, 1) starts everybody at once.
The arena can also be a random special one (the arenas with arrows, warp holes, conveyor belts, trampolines
or bricks that grow back) or a random one among a list the player ticks (lists can be named and kept). The
network lobby has a chat (with who comes and goes); the players who are not the host may change the rules and
the computer players too, as requests: their screen marks them "asked", the chat shows them to everybody, and the
host grants one with a click. The host can remove a machine from the room. *Extras* in Options reach the
original level editor and campaign mode.

During rounds the modern menus show score lines of their own instead of the original's "S:0 K:0": each
player's name in the colour of their bomber (dark grey for the black one), a trophy with the rounds won and a
skull with the kills; in team games the team scores come first (red, then white) and the players are grouped by
team, the red team on the first row and the white team on the second, with their kills. The players are in
columns whose colons line up, the names as long as the space allows (the longest are cut first, with "…"), and
a player out of the round has their name struck through. At the start of each round, a machine that has a single player marks that bomber for three seconds (it
glows, under a bobbing "YOU" and arrow). 1997 mode keeps the original's score lines.

**Fast-forward.** Once every person in a round is out (in a network game, on every machine) and computer
players play on, the round runs four times as fast; ← and → change the speed from 1× to 8×, ↑ or ↓ pauses
and resumes (in a network game the host decides, for everybody), and a badge over the game shows it. The end
of the round always plays at normal speed (one player or team left, or the last 5 s of the clock), so that
everybody sees how it ended. It works in 1997 mode too; Options can turn it off.

## 0b. 1997 mode

Boom Buds plays like a game of today by default; *1997 mode* brings back the original's ways all at once for
one visit (the *1997 mode* link on the main screen, *Play like it's 1997* in Options, or `?1997` in the
address, which makes a link that opens the game that way). The settings stay as they are; the *Back to today*
button in the top right corner (or Ctrl+M) ends it. It means:

* the original menus from the title picture on, pixel for pixel;
* the original mouse: no cursor outside dialogs, and clicks ignored on the menu screens (by default the
  cursor shows on every screen of the original menus once the mouse moves, until a key is pressed, and a click
  acts like a tap on a touch screen: it selects and activates);
* the original minimum waits before the draw, results and setup screens can be left (1 s, 3 s in network
  games; by default there is none, so Enter starts the next round at once), and its pause at the end of a match
  (1 s on the round's last picture; by default the menus come back at once, under a curtain while they are drawn);
* the original's ice on the Hockey Rink: a person's bomber starts, stops and changes direction 250 ms after
  the input (VALUELST 452; the computer players are not delayed, spec: extras-levels §8.1). By default
  the ice is only for show: the delay made the arena feel like lag, more so on a TV, whose picture and
  controllers already add their own. In a network game the host's choice holds for everybody;
* the original's power-ups only: no Angel (§0c);
* none of §0d's additions, and the intro movie of the CD before the title (§0d).

Each of these can also be kept for good, on its own, under *Keep some of the original's ways* in Options.
Whatever the mode, the system's mouse cursor shows beside the game picture (in the bars around it), so that
the buttons there can be reached; Esc during a round opens a pause box in the original's style over the game
(resume, end the round in a draw, quit the match; in a network game it pauses everybody, like the modern
menus' pause menu); and the player setup
screen tells how to set a computer player's skill (+ and − from 0, the original's, to 5, the keys 1 to 5, or a
click on "AI n").
Two small changes stay in 1997 mode too: the main menu says **V1.1** (the original says V1.0), and the
*Set Default Network Protocol* list starts with **Internet**, which is how Boom Buds always connects (picking
IPX, Modem or Serial earns a wink and changes nothing). The credits start with the people behind Boom Buds
and a link to its repository, then introduce the original game's credits as such.

## 0c. The Angel power-up

Boom Buds adds one power-up to the original's: the **Angel**, a winged bomb with a halo, drawn in the style of
the original tiles (`tools/brand/angel_power.py`). Picked up, it keeps the player safe from flames for as long
as a disease lasts (VALUELST 130: 15 s); the enclosement's falling blocks still kill, and so do the campaign's
aliens. Meanwhile the bomber flashes blue (cyan for the blue bomber), twice as fast in the last 3 s, where a
disease flickers in random colours. An Angel cures a disease; catching a disease (a skull, or by touching a sick
player) ends the Angel. A second Angel starts the time again. It is not a power-up count: the player does not
drop it at death, does not lose it to a bomb on the head, and the Random power-up never gives it.

Angels hide under bricks four times as often as the Golden Flame, by the Golden Flame's own count (VALUELST 408
or the scheme's override): a count n > 0 hides 4n Angels, n < 0 gives 4|n| one-in-ten chances. They are placed
after the original's power-ups, so the original's random draws come first. Lying in the open, an Angel burns
like any power-up. Picked up, it plays the warp holes' shimmer (`transin`). Network games include it (the host's
choice holds for everybody); 1997 mode leaves it out, and its rounds are the original's to the last random draw.

## 0d. Boom Buds' other additions

None of these is in 1997 mode, whose rounds stay the original's to the last random draw.

* **Idle animations.** A bomber left standing for 5 s plays one of the original's unused idle animations
  (ZEN, HEADWIPE, APPLBITE, NUCKBLOW.ANI on the CD, never loaded by the game), in turn, until it moves. They come
  from the deterministic simulation (no random draw), so network games see them too.
* **Poop bombs** (Options > Game, off by default): a bomb laid during the Poops or Crack Poops disease is drawn as
  a poop (original artwork, `tools/brand/sprites/poop.png`). Only the picture changes, and only on the devices
  that want it.
* **Revenge Carts** (Rules, off by default; Throw bombs, or Throw & return; called Bad Bomber until 1.0.16): a person
  whose bomber is out of the round rides a hover cart round the arena's edge (left and right, or up and down on the
  sides) and throws one bomb at a time into the arena (flame 2). With Throw & return, a kill from the cart brings the rider back where the victim stood, with one
  bomb and flame 1 and 2 s of protection. Computer players and the campaign have no carts; the carts leave when
  the walls start closing in. The rider is the player's own bomber in its standing pose; the cart is original
  artwork (`tools/brand/sprites/cart.png`). Fast-forward to the end waits while a cart rides.
* **The Toy Box**, a twelfth arena of Boom Buds' own (wooden floorboards, toy-block solids, cardboard-box bricks;
  original artwork, `tools/brand/arena-toybox.ts`). No extras; it plays Green Acres' tune. Its special: a
  **wind-up toy car** (`src/game/sim/toycar.ts`). Ten seconds into a round, then every 14 to 20 s, a car is wound up
  for 1.5 s at the end of a row or column (its ratchet is heard, it rocks), then races across at 160 px/s. It
  shoves the bombs in its way ahead of it like a kick, knocks the bombers it runs into dizzy (a bomb-on-the-head
  stun, without losing a power-up) and tips over against a wall, a box or a bomb that cannot move; a flame burns
  it up. It picks lanes where it can go at least four cells when there are some. No car once the closing walls
  start. The Toy Box now counts as a special arena (Random special arena). Its three sounds are made from formulas
  (`tools/brand/sounds.ts`).
* **Vibration** (Options > Game, on by default; 1997 mode too, as it changes nothing in the game): gamepads that
  can rumble (and phones played on their touch screen, strong effects only) feel what happens to their player's
  bomber: its death, a kill, bombs going off nearby (the nearer, the stronger), power-ups and diseases, a bomb on
  the head or the toy car, the closing walls, a win (`src/app/rumble.ts`). The TV app passes it to the
  controllers' motors (two strengths on Android 12 and later).
* **Usage statistics** (website only, Options > About, on by default): the website measures basic usage
  (Tidesight; the deploy adds its script, `.github/workflows/pages.yml`); the TV app has none. Turned off, the
  script's own switch (`ts_ignore` in the browser's storage) stops it, and Reset all settings leaves the choice
  as it is (`src/app/analytics.ts`). The page's text is masked for it (`ts-mask` on the page), so player names,
  chat and room codes are never sent.
* **Music:** the five tunes that repeat their opening at their end (MENU, NETWORK, PYRAMID, BATTLE, SEWER) loop
  from the point where the repeat starts, so the opening is not heard twice (`tools/music-loops.ts`,
  `public/data/audio/loops.json`). *Round music* in Options picks which arena tracks play, in the arenas'
  order or shuffled.
* **Sounds & Voices** (Options > Sound): every recording of the CD can be heard, and every voice line and
  effect of the game turned on or off. The CD has 2,027 recordings; SOUNDLST names 971 of them. The other 1,056
  (alternate takes, lines the game never used, effects) can be listened to, and the *Extended* set (the default)
  lets the 304 alternate takes of lines the game does use play too. The original keeps only a few takes of each
  line at random each time it starts; that stays.
* **HD artwork** (Options > Display; on by default on a device with 1 GB of memory or more whose browser is not
  saving data, settings stored before 1.0.36 included; not in 1997 mode): the game is drawn at three times its size
  (1920 x 1440) with the original's pictures remastered: the bomber in its animations, idles, deaths and heads, bombs,
  flames, power-ups (the Angel too), extras, the aliens, the effects, every arena's tiles and fields, the clock's digits, the
  original menus' cursor, and the full-screen pictures:
  the original menus' title and main menu, the backdrops of their screens (and of the campaign and the editor), the
  results, a draw, the bonus wheel and the winners. Each was redrawn by an image model from the original enlarged
  and blurred (so that it draws every edge, material and detail itself instead of copying the pixels; the dust a
  figure crumbles into given as fine round grains, the headings striped in 256 colours as smooth gradients, the
  magenta the arenas' tiles were rendered over taken off their edges; each arena's tiles with a screenshot of the
  remastered game, so that it knows what they are; the robot as the hero of a modern 3D animated film is rendered, every
  part clean and well defined), as a definitive edition remakes a classic game (redrawn at full resolution, not upscaled, nothing added), then
  checked against it: its outline must cover the original's, its colours are pulled back to the original's, and it
  must not follow the original's pixel grid (`tools/hd/`). The burning bomber's pale, see-through flames are bright,
  opaque cartoon fire. The blast's flames are drawn by a program with no asset (`tools/hd/flames.ts`): one fire
  that runs on from cell to cell without a seam, with the original's black charred rim and white-hot core in every
  player's colour, and a centre drawn for each set of arms, so that nothing stops square at a wall. The bomber's shadow is a soft ellipse, the conveyor
  belts the original's flat bands; every line of the game's letters is drawn in a real typeface (Saira), fitted to
  the original letters, the score lines' icons enlarged to smooth outlines. It is shown in true colour, with
  smooth shading and soft edges, the player colours (one colour transform per player fitted to the original's colour
  tables, so that shading stays smooth: taken colour by colour, a bomb came out in bands), the fades and everything drawn in the palette over it working as
  before (HD colours: true colour unless the device has under 1 GB of memory), or turned into the game's 256 colours
  (a picture into its own palette) by error diffusion. The modern menus' bombers, power-ups and arena pictures are
  made from it too. The sprites load when it is turned on (15 MB in true colour, 12 MB in 256 colours), then the
  arenas and pictures in the background; Options > Display shows how far it has got.
  Boom Buds' own pictures (the Toy Box, its car, the cart) are drawn at 3x from their sources. Off, nothing of it is
  loaded and the picture is made exactly as before.
* **The intro movie of the CD** (`INTRO/BMINTRO`, re-encoded to `public/data/intro/intro.mp4`) plays before the
  title in 1997 mode only (Options can turn it off). It ends with the original logo, as the CD did. Any key,
  click, tap or button skips it.

## 1. Name and branding

| Original | Boom Buds |
|---|---|
| The name in pictures: title picture (TITLE), main-menu items "About Bomberman" / "Exit Bomberman" (MAINMENU), "A.B." tiles (GLUE1), brick-wall graffiti (GLUE2), results header (RESULTS), manhole-cover engraving of level 10 (FIELD10) | "Boom Buds" / "B.B." redrawn in the same style, with each picture's own palette (`tools/brand/`, scripts and notes in its README) |
| Interplay and Hudson Soft logo screens before the title | not shown (they presented the original product) |
| Announcer line "Atomic Bomberman!" (voice group 2800) before the title | not played (it says the old name) |
| Texts mentioning the game name: messages 256, 500, 700, 900, 1300, 1321, 1323; the online manual (`*.BM`) | "Boom Buds", "Gold Bud", "bud(s)" (`tools/lib/rebrand.ts`); scheme `BMAN93.SCH` is listed as "Buds '93 (10)" |
| README.BM (installation from CD, DirectX, customer service, licence) and NETWORK.BM (IPX / modem / serial) | rewritten for the web version (`tools/brand/help/`) |

## 2. Timing

* **Game speed.** The original renders as fast as the PC allows and scales movement by the elapsed time,
  but advances some counters once per *rendered* frame, so parts of the game ran faster on faster PCs.
  Boom Buds runs the original frame function at a fixed **60 frames per second** (frame times 17, 16, 17 ms),
  i.e. exactly what the original does at 60 fps. The per-rendered-frame counters that only affect visuals
  or short timings (extra and power-up animations, the HURRY blink, gold sparkles, stun and disease
  "freshness" counters, the jelly-bounce sound throttle, the post-death taunt check) run at the game's
  nominal 20 reference frames per second (VALUELST 25/30) instead of at the display rate.
* **Menus** run 60 iterations per second (the original's menu loops were unthrottled: the main-menu bomb,
  the cursor blink and the roulette spun at whatever speed the PC reached).
* **Dud bombs** are scheduled in game seconds instead of wall-clock `time()` seconds.
* **Display rate.** The picture is presented at the display's refresh rate (60–240 Hz); the simulation does
  not depend on it. On a screen of about 60 Hz a round makes one tick per refresh, also at 59.94 Hz (then 0.1 %
  slow, evenly, instead of two ticks in one refresh every 8 s or so), and a refresh the page missed is made up at the
  next one (src/app/pacing.ts). On other screens (50, 100, 120, 144 Hz...) a local round draws its bombers where
  they are between two ticks, to the whole pixel, at every refresh, so that they walk evenly; bombs that slide or
  fly, flames and the rest stay as at the last tick. At 60 Hz every picture is a tick, as the original drew it.

## 3. Original bugs that are fixed

| # | Original behaviour | Boom Buds |
|---|---|---|
| 1 | Picking up a power-up shows only the first frame of the pickup animation (`pickup[walk/3]` with a counter that is reset every frame; player.md Q3) | the pickup animation plays |
| 2 | Carrying a bomb zeroes the carrier's walk counter every frame, freezing the "walkbomb" animation (bombs.md Q11, player.md Q4) | the carry walk animates |
| 3 | A player's "held bomb" pointer survives into the next round / after death (player.md Q2, bombs.md Q8) | cleared |
| 4 | Streamed voices longer than 512 KiB are cut (the "draw game" line `gump1` stops after 5.94 s of 6.80 s) | played completely |
| 5 | Joystick navigation mostly fails on the setup, options, settings and roulette screens (the screens poll the joysticks twice per frame, so the menu never sees an edge; screens.md quirk 2) | gamepads navigate every screen |

Quirks that players can notice and that are kept on purpose: the help viewer's tab expansion, the
"AWESOME" voice on the 7th, 12th, 17th... pickup, kills can go negative, the level preview using random tiles of all levels for "Random Each Game", the main-menu music
restarting after every sub-screen, the team gold-player computation, in the hidden campaign mode a
time-out saying "Campaign unsuccessful!" and then going on to the next stage (and the campaign's scheme and
level staying the current settings afterwards), and the others listed in the specification (spec).

## 4. Network games

* **Transport.** The original offered IPX, modem and serial links on a local network. Boom Buds connects
  browsers anywhere with WebRTC data channels. The machines meet under a 6-character room code on free
  public MQTT brokers (the handshake only, encrypted with a key derived from the code); games on the same
  network (same public address) are listed automatically, so a LAN needs no code. No player runs a server.
  In the original menus, *Start Network Game* shows the room code and *Join Network Game* asks for it
  instead of listing servers. The protocol and modem settings rows are kept in the original Options screen
  but have no effect. Where a network blocks direct connections, the machines go through a TURN relay; when it
  is unavailable (or its monthly allowance is used up), the Network Game screens say so in a small note,
  checking again every minute while they are open.
* **Lobby (modern menus).** Every machine brings players of its own (as many as the ten slots leave room for)
  and picks their control sets; the host picks the arena and rules and adds computer players; the host's *Start* starts the match on
  every machine, and after the match everybody is back in the lobby (new machines may join between matches).
* **Netcode.** Every machine runs the same deterministic simulation from everybody's inputs (rollback
  netcode with one frame of input delay), so all machines show exactly the same game.
* **Same rules as single-computer games.** The original disabled several features in network games because
  its netcode could not keep them in sync: trampolines, the swap disease, the random power-up, dud bombs,
  the stun and power-up loss when a bomb lands on a head, the relocation of over-powerful power-ups during
  the first 40 s, and some animations of other players. Boom Buds keeps all of them in network games. Still
  as in the original: no Gold Bud roulette in network games, diseases are always destroyable, Ctrl-A and
  computer-player selection are server-only, and the server advances all screens (in 1997 mode after a
  minimum time of 3 s on each, like the original).
* **Ownership.** Each machine sets up its own players (in the original menus on the control selection
  screen, where they show as "NET" on the other machines); computer players run on the host.
* **Lost players.** When a machine leaves during a round its players stand still (or, with "Lost net players
  revert to AIs", become computer players) until the end of the round, and are switched off (or stay
  computer players) from the next round on. The original switched them off immediately. The host decides who is
  out of a match, and every machine takes that player's moves from the host from the same frame on: a machine
  that leaves the match (its player chose *Leave the match*), one the host lost its connection to, and one that
  another machine lost its link to (two machines that cannot reach each other cannot play on together; the one
  reported first is out). A machine that is out and still in the room says so ("The game went on without you!")
  and goes back to the lobby; one that lost a link and hears nothing from the host leaves the match after 15 s.
* **Losing focus** no longer aborts a network game (the original aborted when its window lost focus). A
  machine that closes its page says goodbye at once. One that goes silent (a phone locking its screen or
  switching apps, a busy or suspended page) is shown as "connection lost" after 3 s and counts as gone after
  8 s during a match, where everybody waits for it, or 20 s in the lobby (2 minutes when its page said it
  went to the background); a page that was itself stalled does not count the others' silence. A client that
  loses the host in the lobby gets back into the room by itself. A page in the background stops playing (the
  browser stops its frames) but keeps answering, so it would never count as gone: the others' games say
  "<name> left the game window" while they wait for it, and after 10 s of an unpaused round the host takes its
  players over (a pause waits for everybody, however long).

## 5. Computer players

The original's computer player is there, rebuilt from the specification (spec: ai-original:
its eight strategies in their order, its walker search, its random draws and its quirks), and it is the default:
"AI 0", *Original 1997* in the modern menus. It thinks at the game's nominal 20 frames a second (the original
thought once per rendered frame) and sees the state as the original did at that moment of a frame. Next to it,
Boom Buds adds computer players of its own with **five skill levels** (Rookie, Casual, Skilled, Expert,
Master), chosen with stars in the modern menus (the *1997* chip in front of them is the original's). In the
original menus, [right] on the control selection screen still steps OFF → AI → KEY 0 → KEY 1 → JOY 0 … → OFF,
with Boom Buds' other control sets in between (§6): its other keyboard sets after KEY 1 (KEY 2, KEY 3…), each
half of a gamepad after it (JOY 0 L, JOY 0 R), then the mouse (unless 1997's mouse is on) and the touch
controls; with the original's two keyboard layouts and no gamepad the cycle is the original's. A team chosen in
the modern menus, or with [T] here, stays for the next match setups (the original gave every slot its scheme's
team again at each setup);
[+] and [−] step the skill of the selected computer player from 0 to 5, the keys [1]–[5] set it (the key [0]
keeps its original meaning, off), and so does a tap on the "AI n" text on a touch screen; the rows read
"AI 0" … "AI 5" instead of "AI". The attract-mode demo uses the original's computer player.

## 6. Input

* **Control sets (modern menus).** Each player plays with a control set: a keyboard layout (four built in, so
  that four players can share a keyboard: E S D F to move with A = bomb and Q = special, the arrow keys with
  . = bomb and , = special, I J K L with ; and P, the numpad's 8 4 5 6 with 0 and Enter; more can be recorded),
  a gamepad or one half of it (two players on one gamepad: the left stick or the d-pad with LB = bomb and
  LT = special, and the right stick with A or RB = bomb and B or RT = special — the whole gamepad's A and B,
  so that the right thumb never needs a trigger), the mouse (the bomber walks toward the pointer, left button = bomb, right button =
  special) or the on-screen touch controls: one panel per player, the special (blue) above the bomb key (red), left
  of the arrows in an inverted T or of the stick (phones start with the stick, tablets with the arrows), a key per
  finger, a finger sliding from arrow to arrow turns, a held key lit by a faint layer (Material Design's pressed
  state). One player on a phone or tablet plays upright, the picture above the panel, drawn turned where the device is
  held sideways and the browser cannot lock it (`src/engine/upright.ts`); two players play sideways, a panel in each
  bottom corner, and a third in the middle on a tablet that takes five fingers or more; on a phone, too small for two
  panels, two players always "Drag anywhere", and a small one has no arrow keys. The menus are laid out for
  either and follow the device as it is held; only a match played sideways asks for a device held upright to be turned,
  and a round of that device alone waits for it (`src/engine/mobile.ts`). Chosen in Options > Game >
  *On-screen controls*, "Drag anywhere" makes the player's zone, the whole screen or half of it, a stick that starts
  under the finger and follows it during rounds; only the bomb key lays a bomb (`src/engine/touch.ts`). Keyboard sets use physical key positions, so they work on any keyboard layout; their labels follow
  the keyboard. The original menus' two keyboard layouts KEY 0 and KEY 1 are the sets "Keyboard right" and
  "Keyboard left": the same keys in both menus, changed from either (the original kept them in options.ini);
  *Return to default keys* gives them back as Boom Buds ships them (arrows with . and , ; E S D F with A and Q).
  The other sets are KEY 2, KEY 3… there, and the player setup offers every set of the device (§5). Both menus
  share one line-up, kept with the settings: the players set up in one show in the other. Gamepads are known by
  name, so a player finds their gamepad again after it reconnects or at the next visit; a player whose device
  is missing is left out of the line-up until it comes back.
* **Joining (modern menus).** A key of a free keyboard set adds its player at once; a gamepad (or the TV
  remote's OK) joins when any of its buttons is held for 0.8 s, so that a short press stays a menu press, and it
  joins whole. A button held on a gamepad that already plays says so on screen; held again (1.2 s) it shares that
  gamepad between two players, whichever button it is: the player who had it keeps the left half, the newcomer
  takes the right half, and when one of them leaves the other gets the whole gamepad back.
* **What a control set looks like.** The controls of a player (their card's controls button, and the Controls
  menu) are drawn: the gamepad, remote, mouse or touch screen with its move, bomb and special buttons marked and
  named, because "LB" and "LT" mean nothing until you have seen where they are.
* **Menu navigation (modern menus).** The arrows, a d-pad or a stick always move to the nearest control in
  that direction. A player's card is one stop: Enter (A) goes into it, the arrows reach its colour, team,
  controls and ✕, Escape (B) or an arrow past its edge comes out. Settings with values to go through (steppers,
  stars, the arena) change with ← → only after Enter, until Enter, Escape, ↑ or ↓.
* Keys are read from the browser; GNW's key repeat (500 ms, then every 80 ms) is reproduced in the original
  menus.
* A key pressed and released between two game frames still counts for one frame (the original could miss
  it).
* Joysticks are browser gamepads (standard mapping: d-pad or left stick, A/X = action 1, B/Y = action 2;
  in menus either stick or the d-pad move and B is also Esc; during a round Start or Select pauses, the d-pad,
  a stick, A and B work the 1997 pause box (after a moment: another player may be pressing a bomb button), the
  d-pad sets the fast-forward, and A, B or Start end the attract-mode demo). They are numbered JOY 0,
  JOY 1... in the order the browser reports them. A stick counts from half way and as let go only back under
  0.3 (a thumb resting near half way is one press). The input devices a TV box makes for itself and shows as
  gamepads (a Google TV Streamer's `virtual-search` and `virtual-remote`) are no gamepads: in no list, never JOY 0.
* Phones and tablets get on-screen controls (stick, A, B) that play KEY 0; taps select and activate menu entries
  and dismiss the title picture. The browser's Back pauses a match played by touch, as Esc does
  (`src/app/backPause.ts`); an iPhone's or iPad's home-screen app has no Back, so there a tap on the picture pauses
  (with "Drag anywhere", on the timer), with a hint that fades at the start of each match. Full screen is at the top
  right of the main menu and in the pause menu. In an app the game runs in that asks for it (a car's), a pause key and
  the app's own key stand flush in a top corner during a round, never over the picture. The original ignored
  the mouse on menu screens; Boom Buds treats a click there like a tap, except in 1997 mode (§0b).
* Text fields (node name, modem settings) open the device's keyboard on touch screens.
* The GNW mouse cursor (drawn by the game in dialogs, the help viewer, the keyboard layouts screen and the
  editor) sits where the real mouse is, instead of moving by the mouse's relative motion from the screen
  centre; before the mouse is first moved it starts at the centre like the original, so a list that opens
  under it highlights that row as in the original. Touch screens show no mouse cursor. A cursor pushed
  into the bottom-right corner (only its 2×2 top-left pixels visible) is drawn at once in text-input boxes;
  the original showed that sliver only after the first key press.

## 7. Program-level differences

* **Start-up:** there is no first-run "memory model" question (the setting is still in the Options
  screen); the "Loading data..." progress window shows the download of the sprite data.
* **Sound:** browsers only allow sound after the first key press or tap; if that happens on the title
  picture, the title music starts then (and the picture stays its full 7 s).
* **Exit:** a web page cannot close itself. After "Yes" the music stops and the quit voice plays as in the
  original; the screen then stays black until a key or tap restarts the game. Changing the memory model
  reloads the page instead of exiting.
* **Settings** are stored in the browser (localStorage) whenever they change instead of in `options.ini`
  at exit. The default level is "Random Each Game".
* **Alt-C** (screen dump) downloads `scrNNNNN.bmp` instead of writing it next to the program.
* **Alt-D** (debug window) shows the browser's memory figures; network ids are 0.
* **Window:** the 640×480 picture is scaled to the browser window (sharp pixels at any size); the original
  ran in a 640×480 full-screen mode.
* **Level editor** (Ctrl-E six times on the main menu, or *Scheme editor* in Options): schemes it saves are
  kept in the browser (localStorage) in the original `.SCH` text format and are listed together with the
  shipped ones (first, with a star, in the modern menus); *My schemes* in Options plays, exports (one `.SCH`
  file, or all of them in one file), imports and deletes them; a saved
  scheme with the name of a shipped one replaces it, as overwriting the file did. Their header comment
  says "Boom Buds Scheme File". Pressing Cancel at the file-name question saves under the current name
  like the original, but a name without extension ("Newfile") gets ".sch" (the original wrote such a file
  outside the scheme directory, where it could not be loaded again). On touch screens a tap paints like
  the left mouse button, holding a finger for half a second moves the selected player's start like the
  right button, and the d-pad up/down selects the player like '+' / '-' (the original ignores the cursor
  keys there).

## 8. Windows-specific artefacts not reproduced

* DirectDraw palette quirks on modern Windows (wrong colours without a compatibility shim) — Boom Buds shows
  the palette the game sets, 6-bit values expanded as `v << 2`, which is what the original displays on a
  correctly working DirectDraw.
* The 7th simultaneous sound effect "stealing" artefacts of particular DirectSound drivers; Boom Buds drops
  it like the code intends.

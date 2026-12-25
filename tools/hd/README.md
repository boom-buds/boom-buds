# HD artwork pipeline

Options > Display > **HD artwork** draws the game at three times its size (1920 x 1440) with remastered pictures:
the bomber in every animation and its shadow, bombs, flames, power-ups (Boom Buds' Angel too), extras, each arena's tiles and fields, the original menus' cursor, the
clock's digits, the letters and icons of the scores, and the full-screen
pictures of the menus and between rounds (the original menus' title, main menu and backdrops, the results, a draw,
the bonus wheel, the winners), in **true colour** or in the game's **256 colours** (Options > Display > HD colours;
`src/app/hdColours.ts`: true colour unless the device says it has under 1 GB of memory, or true colour stopped the
game while it loaded the last time). Not in 1997 mode. Off, nothing of it is loaded or compiled, and the picture is
made exactly as before. On, the sprites load at once (`sprites.json` and `tc/atlas<n>`: 15 MB; in 256
colours `atlas<n>`: 12 MB), then the screens one after the other in the background (`tc/screens/`: 18 MB;
`screens/`: 38 MB), so that each shows at once when it comes; Options > Display shows how far it has got.
The modern menus draw their bombers, power-ups and arena pictures with the game's renderer (`src/menu/art.ts`): with
HD on they are read back at its size (in true colour with their soft edges), and made again when it changes.

## How the game draws it

Why true colour: the 2K pictures the model returns are real remakes (clean glossy bombs, a bomber with rivets and
vents), but turned into the game's 256 colours every pixel is one of the palette's, dithered, and an edge is all
or nothing: shading turns grainy, edges jagged, and an area whose colour the palette lacks (a stone's neutral grey)
gets a texture of its own. In true colour the picture is the model's, with its soft edges.

**In true colour**, the renderer (`src/engine/gl/Renderer.ts`, `setHdScale(s, true)`, SPRITE_TC_FS) keeps the
index buffer and adds a colour target beside it: colours premultiplied by their coverage, shown over the indices'
colours. An HD frame (`public/data/hd/tc/atlas<n>`, RGBA: tools/hd/colour.ts `encodeTc`) is blended onto the
colours alone, so under its soft edge the indices drawn before show through; whatever is drawn in indices (a frame
without an HD version, a font, a dialog, a fill) clears the colours where it draws, so it covers what was there; an
HD screen (`tc/screens/<name>.webp`) writes the original's indices and its colours; a snapshot (under dialogs) keeps
both. The player colours: each HD pixel of the player's colour is marked (step 3), and goes through
a colour table of its draw's remap row (a 32 x 32 x 32 table per row, read with linear filtering: the colour of the
nearest player-colour index in that row's colour, as light or dark as the pixel). The palette fades fade the colours
too, and the silhouettes ("you" glow) are drawn in indices where a frame covers half a pixel or more. True colour
needs about four times the graphics memory of 256 colours (the sprites' pages: 16 MB each instead of 4); when the
GPU has no room for them, the game takes 256 colours.

**In 256 colours**, the HD pictures are palette indices in the game palette, like the original's, at 3x. The renderer
(`src/engine/gl/Renderer.ts`, `setHdScale`) then keeps everything that depends on indices: the player colours
(remap tables), the palette fades, the "you" glow, fonts and dialogs. Its index buffer is 3x the game's size, every
quad 3x as large; an HD texture is read texel for texel, any other one (an original frame without an HD version, a
font, a dialog) each texel 3 x 3 times. `src/engine/gfx.ts` (`setHd`) loads `public/data/hd/` and draws a frame's HD
version when there is one, the original's otherwise. It does not wait for all of it: the game goes on, and each page's
frames turn HD as soon as that page is on the GPU (the pages download together, each is put on the GPU as it comes),
with no reload.

## Making it

Five steps, each one resumable; what they make is kept in two folders beside the scripts:

- **`tools/hd/work/`: cannot be made again, never clean it up.** The generated pictures the
  shipped artwork is built from (`gen/`: the model never draws the same picture twice, and they were paid for; the takes
  nothing uses, the earlier rounds `gen-v1` to `gen-v3` and the pilots of December 2026 were thrown away on 2026-12-25,
  after a rebuild from the others alone gave every cel and screen byte for byte), a few of a pilot (`gen-remake/`), and the references of past pilots and second passes, which no script makes any more
  (`ref-pass2/`, `ref-dust/`, `ref-soft25/`, `pass2/`...; `ref-soft-old/` and `ref-blur-old/`: the few sent before `dust.ts`
  and `flames.ts` were as they are now). These folders are not in git (hundreds of megabytes): they are in the
  project folder, so they are backed up with it, but a new clone does not have them and `git clean -x` would delete
  them. In git: the choices made by eye (`pick.json`, `reject.json`, and those of the earlier rounds, `-v2`, `-v3`), the
  style anchors (`anchor-bomber*.png`) and the job list (`jobs.json`).
- **`tools/hd/cache/`: made again by the scripts, not in git, free to delete.** The references (`ref/`, `ref-nn/`,
  `ref-blur/`, `ref-soft/`: `plan.ts`), the game's screenshots (`context/`: `context.mjs`, taken from the game as it is
  now, so not the same pixels), the cut cels and screens and their QA pictures (`cels*/`, `screens*/`, `qa/`:
  `register.ts`, and `tools/brand/` for Boom Buds' own artwork). **Emptied on 2026-12-25: before `pack.ts`, make all of it
  again** (`tools/brand/arena-toybox.ts`, `tools/brand/boombuds-sprites.ts`, `plan.ts`, then `register.ts` without `--only`),
  or the artwork that is missing there is left out of `public/data/hd/`.

Below, `cache/` and `work/` are these two.

1. `node tools/hd/plan.ts [--only <prefix, or ids with commas>]`: the jobs (`work/jobs.json`) and their reference pictures (`cache/ref/`). Every sprite
   frame the game draws in a round is cut to its opaque part and laid out on a 341 x 341 sheet with gutters, the
   frames of one subject together and in animation order (the bomber walking, its actions, idles, deaths, its head;
   bombs; flames; Boom Buds' Angel tile (`lib.ts` `manifest` adds it as the game does), on a sheet of its own; power-ups;
   extras; the clock's digits; each arena's tiles; the original menus' cursor), on a flat magenta background, and
   enlarged 3x four ways: with xBR (`cache/ref/`: smooth shapes), as blocks (`cache/ref-nn/`: the original's pixels
   only), blurred over half an original pixel (`cache/ref-blur/`), and the one sent, `cache/ref-soft/` (`soft.ts`):
   the colours blurred within the outline over more than an original pixel (3.5 pixels at 3x), the outline itself
   only over half of one (1.6), a full-screen picture blurred over 3.5 throughout. The flames are not sent (below).
   Given the blocks, the model copies them one by one, the bomber's dust, the fields' grain and the pictures'
   starfields included; given xBR's, it keeps their smoothed, posterised look; given `ref-blur`, it traces the
   dithered shading as flat facets (a helmet of polygons) and the grain as a maze of specks; given `ref-soft`, told
   that it only shows where everything is, it draws every edge, material and detail itself (a glossy helmet, real
   sand, grass and brick) while the shapes, poses and specks stay where they are. Three things the blur cannot
   carry are given apart. Dust (`dust.ts`, the jobs of `DUST`: a body crumbling into ash, flecks blown off it,
   earth flying from a shovel): blurred, the model drew it as smudges and blotches, a dissolving body as a blurred
   core with holes; its loose pixels (outside the solid part, found by an opening; per job also every pixel of a
   crumbling frame, colour specks lying on the figure, brown earth, but never a flat shard) are drawn over the blur
   as crisp round shaded grains, three per pixel off the pixel grid, which the model keeps (a prompt line tells it
   to), and a grain on the figure leaves the figure's own colour under it. Fire that rose as pale specks
   (`soft.ts` `FIRE`): blurred more (5 and 3), or the model traced the specks into a ragged haze. The headings
   striped in 256 colours (`deband.ts`: results, bonus game, draw, a team's victory): their letters' pink to yellow
   faces blurred up and down first, or the model drew the stripes again, however asked. The arenas' tiles' magenta
   fringe (`fringe.ts`: pixels of the 1997 renders tinted by the magenta they were rendered over, along cracks and
   among sparks): in their neighbours' colours, or the model, whose background is that very magenta, drew them as
   holes and as cracks glowing magenta, however the prompt called them flaws. A few jobs are sent `ref-blur` instead
   (`prompts.ts` `REF_OF`: arenas 0, 1 and 6, whose fireballs and goo the model drew as soft as `ref-soft`'s blur,
   whatever the prompt said). The blast's flames are not the model's: drawn cel by cel, by it or in 1997, their tongues broke off at every cell's edge and the arms changed width; painted by it as one long fire, they looked like steam in white and lost the 1997 black rim and white core. `flames.ts` draws them with no asset at all: noise periodic along the arm (one cell) and in time (the five flicker states loop), warped so that the fire flows outward, gives a heat field, its tongues long along the arm and its width swelling and narrowing; the 1997 green ramp colours it in flat bands (the player's colour; a smooth ramp made it a cloud), a jagged charred rim and soot specks outline it in black and a crackling line runs white-hot down its middle, as in the original, for every player. The centre is a fireball with a white star; it is drawn in 16 variants, one for each set of arms the blast has (`cache/cels-var/`), so that no stub of an arm stops square at a wall, and an arm's middle with nothing burning beyond it (a power-up burnt there) is drawn as its tip: the game picks them from the cells around (`sprites.json` `variants`). Every frame lies at even coordinates of its page, as lossy WebP keeps one colour for 2x2 pixels: shared with the next frame, it drew a line where two flame cels meet. A flame cel fills its whole cell, so `pack.ts` gives it its own box (`sprites.json`: `[page, x, y, w, h, ox, oy]`). `register.ts` draws them (`flames(j)`), and `batch.ts` and `generate.ts` never send them. Each arena's field is one job,
   and each full-screen picture (`PICTURES`; the publishers' logos and the pictures the game never shows are left out).
2. `node tools/hd/generate.ts [--only <prefix>] [--again <job>,<job>...] [--api]`: asks Antigravity (`tools/dev/agy-image.mjs`, Nano
   Banana 3, free but about 50 pictures a week) or, with `--api`, the paid Gemini API (`tools/dev/gemini-image.mjs`, the same
   model at 2K, about $0.05 a picture; needs `GEMINI_API_KEY`, `GEMINI_IMAGE_SIZE` changes the size) for each job, with one fixed prompt per subject (`prompts.ts`: same pose, place, size, silhouette and
   colours; remade the way a definitive edition remakes a classic game, as if drawn today at full resolution, never
   an upscale, adding nothing the original does not show; flat magenta kept; a sheet that is not what its subject
   says asked as another, such as the deaths that are only flying bits, and a line of its own for a sheet where the
   model got something wrong; the robot and the bombs smooth glossy plastic, no facets; dots, specks and stars round
   flecks, never square pixels; for each arena's tiles, what its block does when blown up, frame by frame, and a
   screenshot of the remastered game on that arena as a second picture, `CONTEXT`, so that the model knows what the
   tiles are for: `node tools/hd/context.mjs <url of the game served>` takes them into `cache/context/`, three and a half
   seconds into a demo round, before any block is blown up). The style anchor (`work/anchor-bomber.png`, an approved take of the walking
   sheet) goes only with a job of `ANCHORED` (one the filter refused without it): given it, the model took poses,
   faces and the layout from it too (arms raised became arms down, backs became faces). The most seen
   jobs go first. When the quota is used up it waits until the time the error gives, then goes on. Takes are written
   outside Dropbox first, then copied in (Dropbox may hold a new file for a moment). Every answer is
   kept (`work/gen/<job>.<n>.png`, numbered after the highest take there) with a log line (`work/gen/log.jsonl`:
   prompt, references, time, outcome). `pick-v2.json`, `reject-v2.json` and the `-v3` ones are
   the choices of two earlier rounds (made from the blocks, then from `ref-blur` with the anchor).

   Or, at half the API's price, `node tools/hd/batch.ts [--only <prefix>] [--again <job>,...] [--all] [--skip <job>,...]`:
   every job still to do (or all of them) in one Gemini Batch API job, same prompts and references, 2K (about $0.03 a
   picture with its tokens; 125 sheets came back in 4 minutes). `--resume batches/<id>` fetches one sent before.
   The 2K takes are sharper and more faithful than Antigravity's (1K), so every sheet was remade with it (December
   2026). The model's own filter refuses some pictures (`PROHIBITED_CONTENT`), and no setting turns it off (the batch
   turns off the filters that can be): the words matter, so the prompts speak of a toy robot and cartoon gags, never
   of a bomber that dies, of bones or a skull, and a head on its own is asked as a head, not a death. The
   picture alone can set it off too, at random: `--prompts <file.json> [--no-anchor]` sends each job once per
   prompt of the file's array ("" for the picture with no text), or of its own list (`{ "<job>": [...] }`);
   `--refs <dir>` sends the reference pictures of another folder of `cache/` or `work/` (by default `ref-soft`; `ref-blur`,
   `ref-nn` for the blocks, `ref` for the xBR ones; a folder of approved takes for another pass); `--anchor` sends
   every job with its anchor; `--no-context` without its screenshot; `--out <dir>` keeps the takes there instead of in `work/gen/`.

   **Try a change on a few jobs first.** A new prompt, reference or anchor goes to a pilot of a dozen or two jobs,
   one of each kind (the walking, an idle, a death with dust, a debris sheet, a head, the flames, the power-ups, the
   extras, the clock, two arenas' tiles, a field, a backdrop, a picture with lettering): `batch.ts --out
   work/trials/<name> --only <job>,<job>,...`, `register.ts --gen work/trials/<name> --out
   work/trials/<name>-reg --only ...`, then every result looked at at full size (`qa/<job>.png`'s right third,
   `screens-tc/`), never only on a reduced sheet, where blocks, facets and grain do not show. Only then all the
   jobs. (December 2026: the takes from `ref-blur` with the anchor passed the checks on a reduced contact sheet and
   were blocky, faceted and grainy at full size; a pilot of 24 jobs found it, at a dollar. The arenas' explosions,
   in pilots of one to five jobs: the words and the screenshot alone redrew the stone tablets' burst of light and the
   level editor's frames, not the fireballs and the goo, which also needed `ref-blur`, nor the magenta fringe.) A
   sheet whose other cels are approved takes only the redone ones from the new take: `pick.json`'s `cels` (the
   arenas' standing tiles stay as they were, their explosions are new). The burning bomber (`bomber-death-5`, the
   fire row of `-6`): asked to keep the 1997 flames' pale, see-through colours, every take (pilots of two to four
   pictures, also redrawing an approved take as a draft) drew a haze with the robot showing through it; told it may
   do better than the original, with bright opaque cartoon fire, it drew it crisp. Such jobs are `RECOLOURED`
   (`prompts.ts`): their colours are not pulled back to the original's, and only their green pixels take the player's
   colour. The robot's sheets end with `RENDER`, asking for it as the hero of a modern 3D animated film is rendered,
   every part clean and well defined, with what the 1997 art smears (a blob for a glove, a smudge on the chest)
   drawn as the part it stands for: without it the takes were faithful but soft, and looked upscaled in the game
   (December 2026, a pilot of 13 sheets, then all 89 sheets of the robot but the burning, exploding and debris ones).
   `--only` with one id is a prefix (`bomber-death-5` is also `-50` to `-53`): give two, with a comma.
3. `node tools/hd/register.ts [--only <prefix, or ids with commas>] [--gen <dir> --out <dir>]` (several can run side by
   side on different jobs; `--gen`, `--out`: a trial's takes, everything written under `--out`): each sheet's latest take (or the one `work/pick.json` names, `{ "<job>": n }`,
   or `{ "<job>": { "take": n, "cels": { "<frame>": n } } }` for cels chosen by eye from another take; never one
   `work/reject.json` turns down after a look, `{ "<job>": [<take n>] }`) is
   brought to the sheet's HD size, its magenta keyed out (`tools/lib/cutout.ts`: the background is what joins the
   border, and only near it is the magenta's spill taken out, so a purple jelly stays purple), and every cel moved
   (up to 16 pixels) to where its outline best covers the original's; when that fails, scaled back about the frame's
   centre (the model often draws a sparse sheet's figures 10 to 45% larger, pushed apart) and moved up to 32 pixels. A cel is kept when the outlines overlap enough (IoU 0.78
   or more; a cel of specks, dust or flying bits, whose specks no redrawing puts back pixel for pixel: when 70% of its
   specks and of the original's lie within one original pixel of the other's; a figure among specks, such as the dust
   falling from it: when its solid part, compared alone, overlaps that well), its colours, shrunk back to 1x, are close to the original's (60 or less, out of 255), and
   the original fills at most 4% of it (below), and it is drawn anew rather than the original's blocks copied
   (`grid.ts`: of the lightness differences between neighbouring pixels inside it, at most half on the original's
   pixel grid; a third for a picture drawn anew, 0.6 to 1 for blocks; specks of an original pixel or two, which land
   on the grid wherever they are drawn, and a field's score box are left out; nor the level editor's line drawings,
   `LINES`, whose white frames lie on it by design; it does not see facets: look); otherwise the same cel of
   another take of the sheet, the newest that passes, or else the original smoothly enlarged (xBR), so its animation stays HD throughout, and the job can be generated
   again (`generate.ts --again <job>`). A kept cel is cut
   to the original frame's box at 3x (so the hotspot is the original's): a figure drawn a little larger than the
   original, which would lose the top of its antenna or the soles of its boots there, flat, is shrunk by 3 to 15%
   until it fits. Its outline is the generated one with its soft
   edge, up to 2 original pixels out of the original's and fading out over 3 more (in an arena's tiles, out of the original's outline rounded: the burning pit's ring was cut in its stair steps); a speck the model drew (dust, a
   spark, a flying chip: up to 12 x 12 pixels) is kept whole when it lies near one of the original's, dropped whole
   otherwise (cut to the original's outline, the specks it put a little elsewhere were square crumbs) (the edge's pixels take the colour
   of the solid ones beside them: keyed out of magenta they are a mix of both, which the spill removal left grey, a
   dark dotted rim). Only a hole deep inside (where the original's pixel and its 24 neighbours, two around, are all
   opaque) is filled from the original (with its 8 neighbours only, the fill put the original's stair steps back
   along the edge of a figure drawn a little smaller than the original): until December 2026 every pixel of the original's blocky outline that the take left
   clear was, which put the stair steps and the dark rim back around the bomb and the bomber. Its colours are pulled
   back towards the original's, broadly (the difference, smoothed over 7 x 7 pixels at 1x and not counting the
   original's outline, taken out at 50%: the model's detail and shading stay, a drift of hue does not, such as a grey
   slab turned lavender). Then two versions (`colour.ts`): in true colour
   (`cache/cels-tc/`, the player's pixels marked), and in palette indices (`cache/cels/`), by error diffusion with the
   exact nearest colour: the player's pixels one of the player-colour indices (the bomber still takes every player's
   colour), the others any other one. A pixel is the player's when it is over one of the original's player-colour
   pixels, or has the colour of one (its nearest is a player-colour index) with one within an original pixel: the HD
   outline of the bomber's green parts is not the original's pixel for pixel, and their edge stayed green otherwise;
   in the robot's and the bombs' sheets, any clearly green pixel at all (none of their 1997 frames has a green that is
   not the player's, and the model's rims and glossy edges reach further out: they were green lines on every bomber). Fields
   are enlarged to 3x and corrected the same way (`cache/screens-tc/<name>.png`, and indices: the box of the scores
   stays black), a full-screen picture into its own palette's indices (the title, a victory) or the game's. Until
   December 2026 sprites and fields had an ordered dithering through a 15-bit table: it stippled smooth areas in a
   fixed pattern and darkened or tinted the darks (the sewer's black bolt holes came out dark red, the main menu's
   navy sky dark); diffusion keeps each area's average colour, as the original's own dithering does. `cache/qa/<job>.png` shows the original and the HD version side by side (red lines: cels dropped),
   `cache/qa/report.json` every cel's figures (the QA picture: the original, the 256 colours, the true colour).
   The conveyor belts' tiles (flat bands with straight edges, `FLAT`) are the original's pixels enlarged, their HD
   look already. The bomber's shadow, a black ellipse in the original, is drawn rather than generated: a soft-edged ellipse,
   darker at its middle (true colour), or its indices where it covers half a pixel.
4. `node tools/hd/text.ts`: the game's letters (font6, 1 bit) drawn in a real typeface, Saira Bold
   (`tools/hd/fonts/`, SIL Open Font License), by the browser (Playwright), each fitted to the original letter's
   pixels so that every line keeps its place, and the score lines' icons (`src/game/render/hudIcons.ts`) enlarged
   with xBR, as coverage at 3x (`public/data/hd/text/font6.json`, `font6.bin.gz`): in true colour drawn as coverage
   tinted with the line's colour, so their edges are smooth; in 256 colours where they cover half a pixel.
   `node tools/hd/audit.ts` then measures every HD cel and screen as it ships for the original's blocks (`grid.ts`)
   and lists the jobs to draw again, with the cels registration dropped, and in the robot's sheets the cels that
   stray from the original far more than the rest of their sheet (`STRAY`: a figure the model turned round, which
   registration's bound, made for every kind of sheet, let through) (exit 1 while there are any). The figures
   are not enough: every job's QA picture is also looked at at full size before it ships.
5. `node tools/hd/pack.ts`: packs the HD frames into 2048 x 2048 pages of indices and writes `public/data/hd/`
   (`sprites.json`, `atlas<n>.bin.gz`, `screens/<name>.bin.gz`), and the same in true colour, laid out alike
   (`tc/atlas<n>.webp`: RGBA, its colours lossy at quality 95, a fifth of the size of the same packed losslessly,
   and its alpha, which marks the player's colour, exact; `tc/screens/<name>.webp`, quality 90), and the files' sizes
   in `sprites.json` (`bytes`: Options > Display). An animation is HD whole or not at all: while
   one of its frames has no HD cel yet (its sheet not generated), all of it stays the original's, so that it never
   flickers between the two.

Boom Buds' own artwork (the Toy Box, its car, the cart, the poop) has high-resolution sources: its HD versions are
made from them by `tools/brand/boombuds-sprites.ts` and `tools/brand/arena-toybox.ts` (`cache/cels-own/`,
`cels-own-tc/`, `cache/screens/FIELD11.bin`, `screens-tc/FIELD11.png`), and packed with the rest.

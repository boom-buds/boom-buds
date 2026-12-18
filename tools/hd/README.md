# HD artwork pipeline

Options > Display > **HD artwork** draws the game at three times its size (1920 x 1440) with remastered pictures:
the bomber in every animation and its shadow, bombs, flames, power-ups, extras, each arena's tiles and fields, the
clock's digits, the letters and icons of the scores, and the full-screen
pictures of the menus and between rounds (the original menus' title, main menu and backdrops, the results, a draw,
the bonus wheel, the winners), in **true colour** or in the game's **256 colours** (Options > Display > HD colours;
`src/app/hdColours.ts`: true colour unless the device says it has under 4 GB of memory, or true colour stopped the
game while it loaded the last time). Not in 1997 mode. Off, nothing of it is loaded or compiled, and the picture is
made exactly as before. On, the sprites load at once (`sprites.json` and `tc/atlas<n>`: 16 MB; in 256
colours `atlas<n>`: 12 MB), then the screens one after the other in the background (`tc/screens/`: 19 MB;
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
version when there is one, the original's otherwise.

## Making it

Five steps, each one resumable; the work is kept in `tools/hd/cache/` (not in git: tens of megabytes of
generated pictures; it is in the project folder, so it is backed up with it).

1. `node tools/hd/plan.ts`: the jobs (`cache/jobs.json`) and their reference pictures (`cache/ref/`). Every sprite
   frame the game draws in a round is cut to its opaque part and laid out on a 341 x 341 sheet with gutters, the
   frames of one subject together and in animation order (the bomber walking, its actions, idles, deaths, its head;
   bombs; flames; power-ups; extras; the clock's digits; each arena's tiles); the sheet is enlarged 3x with xBR
   (`cache/ref/`: smooth shapes) and as blocks (`cache/ref-nn/`: the original's pixels only, which the model takes
   for a low-resolution picture to redraw; given the xBR one it keeps its smoothed, posterised look), on a flat
   magenta background. Each arena's field is one job, and each full-screen picture
   (`PICTURES`; the publishers' logos and the pictures the game never shows are left out).
2. `node tools/hd/generate.ts [--only <prefix>] [--again <job>,<job>...] [--api]`: asks Antigravity (`tools/dev/agy-image.mjs`, Nano
   Banana 3, free but about 50 pictures a week) or, with `--api`, the paid Gemini API (`tools/dev/gemini-image.mjs`, the same
   model at 2K, about $0.05 a picture; needs `GEMINI_API_KEY`, `GEMINI_IMAGE_SIZE` changes the size) for each job, with one fixed prompt per subject (`prompts.ts`: same pose, place, size, silhouette and
   colours; remade the way a definitive edition remakes a classic game, as if drawn today at full resolution, never
   an upscale, adding nothing the original does not show; flat magenta kept; a sheet that is not what its subject
   says asked as another, such as the deaths that are only flying bits, and a line of its own for a sheet where the
   model got something wrong) and, for the bomber, a style anchor
   (`cache/anchor-bomber.png`: the approved definitive-edition take of the walking sheet, so that every later sheet
   matches it). The most seen
   jobs go first. When the quota is used up it waits until the time the error gives, then goes on. Takes are written
   outside Dropbox first, then copied in (Dropbox may hold a new file for a moment). Every answer is
   kept (`cache/gen/<job>.<n>.png`, numbered after the highest take there) with a log line (`cache/gen/log.jsonl`:
   prompt, references, time, outcome). The takes made before the definitive-edition prompt are in `cache/gen-v1/`.

   Or, at half the API's price, `node tools/hd/batch.ts [--only <prefix>] [--again <job>,...] [--all] [--skip <job>,...]`:
   every job still to do (or all of them) in one Gemini Batch API job, same prompts and references, 2K (about $0.03 a
   picture with its tokens; 125 sheets came back in 4 minutes). `--resume batches/<id>` fetches one sent before.
   The 2K takes are sharper and more faithful than Antigravity's (1K), so every sheet was remade with it (December
   2026). The model's own filter refuses some pictures (`PROHIBITED_CONTENT`), and no setting turns it off (the batch
   turns off the filters that can be): the words matter, so the prompts speak of a toy robot and cartoon gags, never
   of a bomber that dies, of bones or a skull, and a head on its own is asked as a head, not a death. The
   picture alone can set it off too, at random: `--prompts <file.json> [--no-anchor]` sends each job once per
   prompt of the file's array ("" for the picture with no text), or of its own list (`{ "<job>": [...] }`);
   `--refs <dir>` sends the reference pictures of another folder of the cache (by default `ref-nn`; `ref` for the
   xBR ones; a folder of approved takes for another pass, the model asked to finish what it left blocky). Two
   fields kept the original's grain through every prompt (the mine's earth, the jungle's vines): their last pass was
   sent from the best take reduced to 800 x 600, where its blocks blur away, with "Make an HD version of this image
   at full resolution..."; the blast's flames never came out redrawn and are made by register.ts (step 3). The two sheets refused or drawn wrong under the
   long prompt (a body without its head: the model gave it one back; a head on its own) came out right with
   "Make an HD version of this image." and no anchor, 2 of 4 tries each.
3. `node tools/hd/register.ts [--only <prefix>]`: each sheet's latest take (or the one `cache/pick.json` names, `{ "<job>": n }`,
   or `{ "<job>": { "take": n, "cels": { "<frame>": n } } }` for cels chosen by eye from another take; never one
   `cache/reject.json` turns down after a look, `{ "<job>": [<take n>] }`) is
   brought to the sheet's HD size, its magenta keyed out (`tools/lib/cutout.ts`: the background is what joins the
   border, and only near it is the magenta's spill taken out, so a purple jelly stays purple), and every cel moved
   (up to 16 pixels) to where its outline best covers the original's; when that fails, scaled back about the frame's
   centre (the model often draws a sparse sheet's figures 10 to 45% larger, pushed apart) and moved up to 32 pixels. A cel is kept when the outlines overlap enough (IoU 0.78
   or more; a cel of specks, dust or flying bits, whose specks no redrawing puts back pixel for pixel: when 70% of its
   specks and of the original's lie within one original pixel of the other's; a figure among specks, such as the dust
   falling from it: when its solid part, compared alone, overlaps that well), its colours, shrunk back to 1x, are close to the original's (60 or less, out of 255), and
   the original fills at most 4% of it (below); otherwise the same cel of
   another take of the sheet, the newest that passes, or else the original smoothly enlarged (xBR), so its animation stays HD throughout, and the job can be generated
   again (`generate.ts --again <job>`). A kept cel is cut
   to the original frame's box at 3x (so the hotspot is the original's), its outline the generated one with its soft
   edge, up to 2 original pixels out of the original's and fading out over 3 more (the edge's pixels take the colour
   of the solid ones beside them: keyed out of magenta they are a mix of both, which the spill removal left grey, a
   dark dotted rim). Only a hole deep inside (where the original's pixel and its 8 neighbours are all opaque) is
   filled from the original: until December 2026 every pixel of the original's blocky outline that the take left
   clear was, which put the stair steps and the dark rim back around the bomb and the bomber. Its colours are pulled
   back towards the original's, broadly (the difference, smoothed over 7 x 7 pixels at 1x and not counting the
   original's outline, taken out at 50%: the model's detail and shading stay, a drift of hue does not, such as a grey
   slab turned lavender). Then two versions (`colour.ts`): in true colour
   (`cache/cels-tc/`, the player's pixels marked), and in palette indices (`cache/cels/`), by error diffusion with the
   exact nearest colour: the player's pixels one of the player-colour indices (the bomber still takes every player's
   colour), the others any other one. A pixel is the player's when it is over one of the original's player-colour
   pixels, or has the colour of one (its nearest is a player-colour index) with one within an original pixel: the HD
   outline of the bomber's green parts is not the original's pixel for pixel, and their edge stayed green otherwise. Fields
   are enlarged to 3x and corrected the same way (`cache/screens-tc/<name>.png`, and indices: the box of the scores
   stays black), a full-screen picture into its own palette's indices (the title, a victory) or the game's. Until
   December 2026 sprites and fields had an ordered dithering through a 15-bit table: it stippled smooth areas in a
   fixed pattern and darkened or tinted the darks (the sewer's black bolt holes came out dark red, the main menu's
   navy sky dark); diffusion keeps each area's average colour, as the original's own dithering does. `cache/qa/<job>.png` shows the original and the HD version side by side (red lines: cels dropped),
   `cache/qa/report.json` every cel's figures (the QA picture: the original, the 256 colours, the true colour).
   The blast's flames (`SOFT`) are made from the original, not from a take: they fill their cels edge to edge
   with dithered grain, and every take copied the blocks (from `ref-nn`) or xBR's flat bands (from `ref`), even
   sent back with a take as reference. Glowing fire has no hard detail to remaster, so its HD version is the
   original reconstructed smoothly: colours and coverage sampled with a cubic B-spline, the colours half blurred
   into a glow (over 1.2 original pixels), the rim softened.
   The bomber's shadow, a black ellipse in the original, is drawn rather than generated: a soft-edged ellipse,
   darker at its middle (true colour), or its indices where it covers half a pixel.
4. `node tools/hd/text.ts`: the score lines' letters (font6, 1 bit) and icons (`src/game/render/hudIcons.ts`)
   enlarged with xBR to their coverage at 3x (`public/data/hd/text/font6.json`, `font6.bin.gz`, 13 kB): in true
   colour drawn as coverage tinted with the line's colour, so their edges are smooth; in 256 colours where they
   cover half a pixel.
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

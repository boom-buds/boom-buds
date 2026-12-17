# HD artwork pipeline

Options > Display > **HD artwork** draws the game at three times its size (1920 x 1440) with remastered pictures:
the bomber in every animation, bombs, flames, power-ups, extras, each arena's tiles and fields, and the full-screen
pictures of the menus and between rounds (the original menus' title, main menu and backdrops, the results, a draw,
the bonus wheel, the winners). Not in 1997 mode. Off, nothing of it is loaded or compiled, and the picture is made
exactly as before. On, the sprites load at once (`sprites.json`, `atlas<n>`: 11 MB), each screen when it is first
shown. The modern menus draw their bombers, power-ups and arena pictures with the game's renderer
(`src/menu/art.ts`): with HD on they are read back at its size, and made again when it is turned on or off.

## How the game draws it

The HD pictures are **palette indices in the game palette**, like the original's, at 3x. The renderer
(`src/engine/gl/Renderer.ts`, `setHdScale`) then keeps everything that depends on indices: the player colours
(remap tables), the palette fades, the "you" glow, fonts and dialogs. Its index buffer is 3x the game's size, every
quad 3x as large; an HD texture is read texel for texel, any other one (an original frame without an HD version, a
font, a dialog) each texel 3 x 3 times. `src/engine/gfx.ts` (`setHd`) loads `public/data/hd/` and draws a frame's HD
version when there is one, the original's otherwise.

## Making it

Four steps, each one resumable; the work is kept in `tools/hd/cache/` (not in git: tens of megabytes of
generated pictures; it is in the project folder, so it is backed up with it).

1. `node tools/hd/plan.ts`: the jobs (`cache/jobs.json`) and their reference pictures (`cache/ref/`). Every sprite
   frame the game draws in a round is cut to its opaque part and laid out on a 341 x 341 sheet with gutters, the
   frames of one subject together and in animation order (the bomber walking, its actions, idles, deaths, its head;
   bombs; flames; power-ups; extras; each arena's tiles); the sheet is enlarged 3x with xBR (smooth shapes, not
   blocks), on a flat magenta background. Each arena's field is one job, and each full-screen picture
   (`PICTURES`; the publishers' logos and the pictures the game never shows are left out).
2. `node tools/hd/generate.ts [--only <prefix>] [--again <job>,<job>...] [--api]`: asks Antigravity (`tools/dev/agy-image.mjs`, Nano
   Banana 3, free but about 50 pictures a week) or, with `--api`, the paid Gemini API (`tools/dev/gemini-image.mjs`, the same
   model at 2K, about $0.05 a picture; needs `GEMINI_API_KEY`, `GEMINI_IMAGE_SIZE` changes the size) for each job, with one fixed prompt per subject (`prompts.ts`: same pose, place, size, silhouette and
   colours; remastered detail; flat magenta kept; a sheet that is not what its subject says asked as another, such
   as the deaths that are only flying bits, and a line of its own for a sheet where the model got something wrong)
   and, for the bomber, a style anchor
   (`cache/anchor-bomber.png`: the first approved bomber sheet, so that every later sheet matches it). The most seen
   jobs go first. When the quota is used up it waits until the time the error gives, then goes on. Takes are written
   outside Dropbox first, then copied in (Dropbox may hold a new file for a moment). Every answer is
   kept (`cache/gen/<job>.<n>.png`) with a log line (`cache/gen/log.jsonl`: prompt, references, time, outcome).

   Or, at half the API's price, `node tools/hd/batch.ts [--only <prefix>] [--again <job>,...] [--all] [--skip <job>,...]`:
   every job still to do (or all of them) in one Gemini Batch API job, same prompts and references, 2K (about $0.03 a
   picture with its tokens; 125 sheets came back in 4 minutes). `--resume batches/<id>` fetches one sent before.
   The 2K takes are sharper and more faithful than Antigravity's (1K), so every sheet was remade with it (December
   2026). The model's own filter refuses some pictures (`PROHIBITED_CONTENT`), and no setting turns it off (the batch
   turns off the filters that can be): the words matter, so the prompts speak of a toy robot and cartoon gags, never
   of a bomber that dies, of bones or a skull, and a head on its own is asked as a head, not a death. The
   picture alone can set it off too, at random: `--prompts <file.json> [--no-anchor]` sends each job once per
   prompt of the file's array ("" for the picture with no text). The two sheets refused or drawn wrong under the
   long prompt (a body without its head: the model gave it one back; a head on its own) came out right with
   "Make an HD version of this image." and no anchor, 2 of 4 tries each.
3. `node tools/hd/register.ts [--only <prefix>]`: each sheet's latest take (or the one `cache/pick.json` names, `{ "<job>": n }`,
   or `{ "<job>": { "take": n, "cels": { "<frame>": n } } }` for cels chosen by eye from another take; never one
   `cache/reject.json` turns down after a look, `{ "<job>": [<take n>] }`) is
   brought to the sheet's HD size, its magenta keyed out (`tools/lib/cutout.ts`: the background is what joins the
   border, and only near it is the magenta's spill taken out, so a purple jelly stays purple), and every cel moved
   (up to 16 pixels) to where its outline best covers the original's. A cel is kept when the outlines overlap enough (IoU 0.78
   or more; a cel of specks, dust or flying bits, whose specks no redrawing puts back pixel for pixel: when 80% of its
   specks and of the original's lie within one original pixel of the other's) and its colours, shrunk back to 1x, are close to the original's (48 or less, out of 255); otherwise the same cel of
   another take of the sheet, the newest that passes, or else the original smoothly enlarged (xBR), so its animation stays HD throughout, and the job can be generated
   again (`generate.ts --again <job>`). A kept cel is cut
   to the original frame's box at 3x (so the hotspot is the original's), its outline the generated one inside the
   original's grown by 3 pixels, holes filled from the original. Its colours are pulled back towards the original's,
   broadly (the difference, smoothed over 5 x 5 pixels at 1x, taken out at 75%: the model's detail and shading stay,
   a drift of hue does not, such as a grey slab turned lavender). They become palette indices, with a light ordered
   dithering (as the original's shading is; without it gradients turn into bands): over the
   original's player-colour pixels one of the player-colour indices (the bomber still takes every player's colour),
   elsewhere any other one. Fields are enlarged to 3x, corrected and turned into indices the same way; the box of the scores
   stays black. A full-screen picture is turned into its own palette's indices (the title, a victory) or the game's,
   every pixel of it, by error diffusion with the exact nearest colour: those palettes often lack an area's colour
   (the main menu's navy sky, a neutral black among reds), which the ordered dithering's nearest colours darkened or
   tinted, where diffusion keeps each area's average, as the original's own dithering does. `cache/qa/<job>.png` shows the original and the HD version side by side (red lines: cels dropped),
   `cache/qa/report.json` every cel's figures.
4. `node tools/hd/pack.ts`: packs the HD frames into 2048 x 2048 pages of indices and writes `public/data/hd/`
   (`sprites.json`, `atlas<n>.bin.gz`, `screens/<name>.bin.gz`). An animation is HD whole or not at all: while
   one of its frames has no HD cel yet (its sheet not generated), all of it stays the original's, so that it never
   flickers between the two.

Boom Buds' own artwork (the Toy Box, its car, the cart, the poop) has high-resolution sources: its HD versions are
made from them by `tools/brand/boombuds-sprites.ts` and `tools/brand/arena-toybox.ts` (`cache/cels-own/`,
`cache/screens/FIELD11.bin`), and packed with the rest.

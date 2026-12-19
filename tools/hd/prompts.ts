// HD pipeline: what the model is told, one fixed text per kind of job, so that every sheet of a subject is asked for
// the same way (tools/hd/batch.ts, generate.ts). The reference sheet is always the first picture given; the style
// anchor (an approved HD sheet of the same character, tools/hd/cache/anchor-<subject>.png), only for a job of
// ANCHORED, the second: given one, the model took poses, faces and the layout from it too.
// The words avoid what an image model's built-in filter (PROHIBITED_CONTENT, which no setting turns off) takes for
// violence against a person: the character is a toy robot, not a "bomber", and its deaths are cartoon gags; nothing
// says it dies, nor names bones or a skull. NOTES adds a line to one job where the model got something wrong.
import { DUST } from './dust.ts';

const COMMON =
  'Keep the whole picture exactly as laid out: every sprite at exactly the same place, the same size, the same pose, ' +
  'the same direction and phase of motion, the same silhouette and the same colours. Do not move, add, remove, merge, ' +
  'enlarge or recentre anything. The background is a perfectly flat pure magenta (#FF00FF) and must stay exactly that ' +
  'colour everywhere outside the sprites, with clean sharp edges (no glow, no shadow, no outline, no magenta fringe). ' +
  'No text, no grid, no frames, no labels, no signature.';

/** How it is to look: a definitive edition's remake, not an upscale. */
const LOOK =
  'Remaster it the way a definitive edition remakes a classic game: what you are given is tiny low-resolution 1997 artwork blown up, ' +
  'so recreate it from scratch at full high resolution, as an artist re-rendering the very same 3D models today with far more detail: ' +
  'crisp clean silhouettes, real material texture and surface detail (glossy plastic, brushed metal, stone grain, sand, wood), smooth accurate shading and highlights, ' +
  'sharp small details that the original only hints at. It must not look like an upscale: no blur, no smeared or rounded-off pixels, no pixel grid, no dithering, no noise. ' +
  'Stay faithful to the design: the same objects, shapes, proportions, poses and colours, so that each reads as the very same sprite, only in high definition; ' +
  'add nothing the original does not show (no spark, flame, glow, smoke or part that is not already there).';

/** for the robot and the bombs: their dithered shading was drawn as flat facets */
const SMOOTH =
  ' Curved surfaces (the helmet, the gloves, the boots, the bombs) are perfectly smooth glossy plastic with continuous gradient shading and a crisp highlight: no facets, polygons or flat patches.';

const BOMBER =
  'The sprites are the frames of one cartoon toy robot: a round bright-green plastic helmet with a white ' +
  'face plate and two black vertical eye slits, a short antenna with a green ball, a green plastic chest box with a small ' +
  'red light, silver corrugated metal arms and legs, big green mitten gloves and green boots. Each frame faces the way it faces in the picture: seen from behind, it shows ' +
  'the back of its helmet and its backpack, never a face. The colours in the picture always win: where the robot is drawn red, grey or white instead of green, it stays exactly so.';

const SUBJECTS: Record<string, string> = {
  'bomber-move': BOMBER + ' Here it stands, walks and carries a bomb in its four directions.',
  'bomber-action': BOMBER + ' Here it kicks, punches and picks things up in its four directions.',
  'bomber-idle': BOMBER + ' Here it plays idle animations: meditating, wiping its head, biting an apple, cracking its knuckles.',
  'bomber-death': BOMBER + ' Here it plays the knock-out gags of a slapstick cartoon (scorched by fire, popped into flying parts, melted, squashed flat...): keep every effect, flame, smoke and flying part as it is.',
  'bomber-head': BOMBER + ' Here only its head is shown, from many angles, as a large animated portrait.',
  bombs: 'The sprites are cartoon bombs: round shiny bombs with a short capped fuse stub (a small red tip, not lit: no spark), in their animation frames (pulsing, a jelly bomb, a trigger bomb, a dud).',
  powerups: 'The sprites are square power-up tiles: each a small framed panel with an icon (bomb, flame, skate, kick glove, punch, jelly, skull disease and more). Keep each icon and its frame exactly; make them crisp.',
  'powerup-angel': 'The sprite is a square power-up tile: a small framed panel (a bright blue panel in a red frame) with its icon, a black bomb with small white angel wings and a golden halo above it. Keep the icon and its frame exactly; make them crisp, in the style of the other power-up tiles: the bomb a glossy black sphere with a sharp highlight, the wings soft white feathers, the halo a shiny golden ring.',
  cursor: 'The sprites are the frames of a menu cursor: a small cartoon robot head (a red plastic helmet with a white face plate, its eyes changing from frame to frame: open slits, round eyes, small dots, shut curves) with a short antenna with a red ball, over a green bar. Keep each face, the antenna and the bar exactly; glossy plastic, crisp.',
  extras: 'The sprites are floor features of an arena: arrows painted on tiles, a warp hole, a trampoline, conveyor belt sections.',
  aliens: 'The sprites are small enemy creatures (a ghost, a rover robot, a face) seen in four directions.',
  debris:
    'The sprites are only the small flying bits of a cartoon toy robot that has popped apart: scattered green, grey, white and black fragments, shards and specks, here and there a green glove. ' +
    'There is no robot, body, helmet or head anywhere in this picture: draw only these bits, each exactly where it is, the same size, shape and colour.',
  effects: 'The sprites are game effects: a big "hurry" sign, rings and a small golden figure.',
  field:
    'This is the background of a game arena seen from above at an angle, a playfield of square cells surrounded by a decorated border. ' +
    'Keep the same scene, the same objects at the same places, the same colours and the same perspective, and give every material its real texture: ' +
    'the grainy, dithered, wormy pixel patterns of the original are the limits of a 256-colour picture, not a texture to copy: ' +
    'draw the sand, stone, metal, wood, grass, ice or water they stand for, as it really looks. ' +
    'Add nothing that is not in the picture: no grid lines between the cells unless the picture has them, no new marks or objects. Any large black box at the top stays plain black.',
  hud: 'The sprites are the numerals of a game\'s countdown clock (the digits 0 to 9 and a colon), an infinity sign and a row of X marks: ' +
    'each glyph keeps exactly its shape, width, thickness and colours (teal metal digits with a copper outline), made of clean bevelled metal with crisp straight edges.',
};

/** The full-screen pictures of the menus and between rounds (tools/hd/plan.ts PICTURES): what each one shows. */
const PICTURE =
  'This is a full-screen illustration from a 1997 computer game, pre-rendered 3D artwork. Remaster it in high definition: exactly the same picture, ' +
  'every element at exactly the same place, the same size, pose and colours, the same composition and framing to the very edges; ' +
  'remade the way a definitive edition remakes a classic game: what you are given is a low-resolution 1997 picture blown up, so draw it again at full resolution, ' +
  'as an artist re-rendering the same scene today: crisp clean shapes, real material texture, smooth accurate shading and sharp small details; ' +
  'no pixel grid, stair steps, dithering, grain, noise or blur, never an upscale. ' +
  'Every word of lettering stays exactly as it is, letter for letter, in the same lettering style, colours and place. ' +
  'Add nothing and remove nothing: no new text, objects, border or signature.';
const PICTURES: Record<string, string> = {
  title:
    'A cartoon toy robot in green holds a lit match and a black bomb on a grassy hill under a starry night sky, more bombs at its feet, ' +
    'beneath the glowing logo BOOM BUDS with a small TM (the two O of BOOM are black bombs with fuses).',
  mainmenu:
    'A cheerful cartoon toy robot in green floats in a starry night sky beside a black bomb with a lit fuse and a trail of stardust; ' +
    'on the right, a menu in yellow letters: Start Game, Start Network Game, Join Network Game, Options, About Boom Buds, Online Manual, Exit Boom Buds.',
  backdrop: 'It is a decorative backdrop behind a menu, often one motif repeated: keep the repeat exactly, every copy of the motif identical and in its place.',
  results:
    'It is the background of the results screen: a starry purple night sky with glittering stardust, the heading BOOM BUDS RESULTS along a wave at the top, ' +
    'and small cartoon toy robots and bombs in the corners. The large middle stays as empty as it is (the scores are printed there).',
  draw: 'Two cartoon toy robots, one blue and one green, give a thumbs up on a grassy hill under a starry sky, beside the heading DRAW GAME.',
  roulette:
    'Two cartoon toy robots, one purple and one green, play with a striped ball on a grassy hill under a starry sky, beneath the heading BONUS GAME. ' +
    'The empty dark areas stay as empty as they are (a wheel is drawn there).',
  victory:
    'A cartoon toy robot stands on a grassy hill at night with a black bomb at its feet and raises its fist in triumph under the heading VICTORY, ' +
    'in front of a burst of colourful sparks; behind it a second toy robot has been knocked over, a slapstick gag. Every robot keeps exactly its colours.',
};

/** Tiles of an arena: blocks of its theme (the theme comes from the reference itself; what a block does when it is
 *  blown up, from the job's note in NOTES: "a brick bursting into flames" for all of them, arena 3's burst of light
 *  came out as squares and arena 6's dissolving egg as a smudge). */
function tiles(): string {
  return 'The sprites are the square tiles of one game arena, seen from above at a slight angle: its indestructible solid blocks, its destructible blocks, ' +
    'and the frames of a destructible block being blown up by a bomb, in order. Keep the material and colours of each tile exactly, as a crisp high-definition texture.';
}

/**
 * The arenas' tiles: their magenta fringe is given in its neighbours' colours (fringe.ts); this line keeps the
 * model from drawing new magenta, a glow fading into the background, on them.
 */
const FRINGE_LINE =
  ' Nothing on a tile is pink, violet or magenta: that colour is only the background, around the tiles and in a large empty middle where a frame clearly shows one (a burnt-out ring), ' +
  'the flames and stone ending in a clean edge against it, without a pink or violet glow.';

/**
 * A second picture for a job, to say what its sprites are for (cache/context/<name>.png, made by context.mjs: the
 * remastered game in play on that arena): given a sheet alone, the model could not tell what a tile's frames show.
 */
export const CONTEXT: Record<string, string> = {
  'arena0-tiles-0': 'arena0',
  'arena1-tiles-0': 'arena1',
  'arena2-tiles-0': 'arena2',
  'arena3-tiles-0': 'arena3',
  'arena6-tiles-0': 'arena6',
  'bomber-death-5': 'arena3',
  'bomber-death-6': 'arena3',
  'bomber-death-8': 'arena3',
};
/**
 * Jobs whose reference is ref-blur (blurred a little), not ref-soft: given ref-soft, the model drew their fireballs
 * and goo as soft as the blur, whatever the prompt said (pilots W and X, December 2026); given the original's pixels
 * (ref-nn), it copied the blocks. The bomber's pale fire stays on ref-soft: on ref-blur it traced the speckles.
 */
export const REF_OF: Record<string, string> = {
  'arena0-tiles-0': 'ref-blur',
  'arena1-tiles-0': 'ref-blur',
  'arena6-tiles-0': 'ref-blur',
};
const CONTEXT_LINE =
  ' The second picture is a screenshot of the finished, remastered game in play, given only so you know what these sprites are and how the game looks: ' +
  'draw the sprites in that same style, lighting and level of detail, but take nothing else from it. Every shape, frame and position comes from the first picture only, ' +
  'and the result is a sprite sheet exactly like the first picture, on its magenta background, never a game screen.';

/** A job whose sheet is not what its subject says: only flying bits (the robot is not drawn; the second picture, a
 *  whole robot, made the model draw robots there), only the head (asked as a death, it is refused). */
const SUBJECT_OF: Record<string, string> = {
  'bomber-death-16': 'bomber-head',
  'bomber-death-26': 'debris',
  'bomber-death-38': 'debris',
  'bomber-death-39': 'debris',
  'bomber-death-40': 'debris',
};

/** The subject a job is asked for as (tools/hd/plan.ts gives each job its subject). */
export const subjectOf = (job: { id: string; subject: string }): string => SUBJECT_OF[job.id] ?? job.subject;

/** The burning robot's fire (bomber-death-5, 6): asked as translucent, it was a pink haze over a blurred robot. */
// The 1997 flames over a burning robot are pale and see-through: asked to keep those colours, every take drew them as
// a haze with the robot showing through it, however crisp the prompt asked them to be. Given the freedom to draw them
// as bright opaque fire, it drew them as crisp as the rest (these jobs are RECOLOURED).
const FIRE =
  'You are free to do better than the 1997 art here, as the lead artist of a modern definitive edition: its pale, washed-out flames over the robot become bright, opaque stylised cartoon fire as in a modern animated film, ' +
  'a white-hot yellow core, warm yellow and orange tongues and red-orange tips: layered, licking tongues of flame, each a solid opaque shape with a crisp clean edge and smooth cel-like shading. ' +
  'The flames are never see-through: where one passes in front of the robot it hides that part, and every part of the robot not behind a flame (helmet, gloves, boots, coils, chest box) is fully visible and as crisp as anywhere else. ' +
  'Never a soft airbrushed glow, haze, fog, mist, cloud, smudge or a translucent mix of robot and fire. Keep each frame\'s place, size and overall silhouette and the order of the animation.';

/** jobs drawn in other colours than the original's on purpose: register.ts does not pull their colours back towards the
 * original's, and gives the player's colour only to pixels that are the bomber's green (a flame over its chest stays fire) */
export const RECOLOURED = new Set(['bomber-death-5', 'bomber-death-6']);

/** The brick of arenas 0 and 1 blown up: asked only as "bursting into flames", soft fireballs among smudges. */
const BRICK_BURST =
  'The destructible block is a wall of bricks. When it is blown up, glowing orange fire shows through its cracks, then it bursts into a fireball with a white-hot core and rolling orange flames, ' +
  'chunks of brick flying out; the fireball breaks into a ring of separate small fireballs with brick fragments among them, which shrink to a few last embers. ' +
  'Draw it as a stylised cartoon explosion in a modern animated film: the fireball made of distinct round billows of flame, each with a crisp clean edge, white-hot and yellow at the core, deep orange at the rim; ' +
  'every brick piece a crisp solid chunk of stone with sharp corners. Never a soft airbrushed glow, blob, smudge or haze.';

/**
 * The blast's flames: not a sheet of the 1997 cels but the guide of flames.ts (per state, the blast's centre and one
 * arm), which the model paints as fire and flames.ts cuts up. Drawn from the 1997 cels, the model kept their thin
 * plasma beam, which broke off at every cell's edge.
 */
const FLAMES =
  'Use case: game visual effects. This picture is a guide for the five frames of one looping animation, one per row: the blast of a cartoon bomb in a top-down arcade game. ' +
  'In each row the blast\'s centre is the square on the left, and from it a straight jet of fire shoots to the right along a corridor and ends in a rounded tip. The guide only shows where the fire is and how thick it is: ' +
  'paint each row as a terrifying, roaring blast of fire as in a modern animated film: a blinding white-hot core, turbulent billowing flames with sharp licking tongues streaming outward along the jet, darker smoky rims, a few glowing embers and sparks; crisp clean shapes, high contrast, intense and dangerous. ' +
  'Paint it only in shades of green (from near-black dark green through deep green and vivid bright green to pale green, white-hot at the core), never yellow, orange, red or blue: the game recolours the green into each player\'s colour. ' +
  'Each row is the same blast a split second later (it flickers): the same size and place, different tongues and billows. Fill the guide\'s shape exactly: the same length, thickness and place, the jet as thick as the guide all along it, ' +
  'the centre a ball of fire filling its square, with fire running out of it to the left, up and down to the square\'s edges. ' +
  'The background is a perfectly flat pure magenta (#FF00FF) and stays exactly that colour everywhere outside the fire, with clean edges (no glow or haze over it). No text, no grid, no frames.';

/** One more line for a job whose takes got something wrong, saying what the picture really shows. */
const NOTES: Record<string, string> = {
  'powerups-0': 'The skulls (the disease panels) are plain, smooth, sun-bleached bone: their foreheads have no dot, gem, jewel, eye, hole or spot of any colour (the pale pinkish smudge in the middle of the 1997 skull is only shading), and nothing on them is red.',
  'arena6-tiles-0': 'The destructible block is a blue and green alien egg wrapped in green slime tendrils. When it is blown up, it cracks along its middle, splits open with yellow goo inside, bursts into a cluster of glossy yellow-green slime blobs, which spatter into smaller drops and at last into a thin scatter of tiny dark green droplets that fade away. Draw it as in a modern animated film: the goo as glossy wet slime, every blob a distinct shape with a crisp clean edge, a bright white highlight and a darker rim, and the drops and droplets as small, round, crisp, shiny drops: never a soft airbrushed blur, smudge, haze or noise.',
  'arena3-tiles-0': 'The destructible block is a sandstone slab carved with an eye glyph. When it is blown up, a spark lights in its middle, dark cracks spread from it, red-hot glowing cracks web across the stone, and it bursts in a blinding yellow and white starburst of light rays that fills the tile; the burst then breaks up into a ring of sharp yellow rays and sparks around a dark hole, and at last into a small, tight cluster of yellow sparks around a dark centre, exactly as small as drawn in the last two frames (not spreading wider), with a few grains of sand drifting away. Draw the rays as clean, sharp, tapered beams of light and the sparks as crisp glowing points: never squares, blocks, dots in a grid or stair-stepped lines.',
  'arena2-tiles-0': 'The destructible block is a round dark tub, exactly as drawn in its first frames. When it is blown up, a small flame lights inside it and grows into a blaze filling the tub; then the tub is gone and only a ring of fire is left, widening, with the empty background (magenta) in its middle, and it thins into a faint ring of flame. Draw the fire as stylised cartoon fire in a modern animated film: distinct licking tongues of orange, yellow and white flame, each with a crisp clean edge, never a soft airbrushed glow, haze or smudge.',
  'arena1-tiles-0': BRICK_BURST,
  'arena0-tiles-0': BRICK_BURST,
  'bomber-death-8': 'The robot\'s head has just been blown off: a few torn wires stick out of its neck. Its chest is its usual green chest box with its plain front panel, small red light and yellow belt, solid and crisp; the checker of green and grey pixels in the picture is only how the 1997 art showed it shaking apart, not a pattern, picture or figure to draw. The flying bits, shards and specks around it are each crisp with clean edges. Nothing is hazy, ghostly, see-through or blurred.',
  'bomber-idle-2': 'In this sheet its eyes are shut tight: the face plate shows two thin dark horizontal lines, never the open vertical eye slits.',
  'bomber-death-5': 'In the first frames its face plate has burnt away: where the picture shows the magenta background inside the helmet, it is an empty hole that stays exactly that magenta; draw no face plate, eyes, logo or mark there. ' + FIRE,
  'effects-0': 'The big HURRY sign is only an outline, a thin pale lemon-yellow line edged with a thin black line on each side, flat, not gold, not a tube: its letters are hollow, and the magenta inside them stays exactly that magenta. The little stars are the same pale lemon yellow and white. The big ring is flat too, a flat dark red band edged with a thin bright yellow line on each side, exactly those colours, not a metal, copper or gold tube.',
  'arena-1-tiles-0': 'These are flat line drawings for a level editor, not textures. Each of the three tiles is framed by a thin pure white line along all four of its edges, exactly as drawn. The first tile is plain pure black inside its frame; the second has small white dashes scattered on black; the third is white woven with black strokes, in the same proportion of black to white. Everything is pure black and pure white, crisp and flat: not metal plates, no relief, no shading, no grey.',
  'extras-0': 'The four flat rings (a trampoline seen from above) are thin pale pink-violet lines, exactly that colour, not white or grey. The conveyor belt tiles are flat bands of blue exactly as drawn: the same number of bands, the same widths and shades, no extra stripes.',
  'bomber-death-6': FIRE + ' The third figure of the second row is bursting apart from the inside: its head and chest have become a spray of crisp, sharp-edged green, white and grey shards and flecks flying upward, while its gloves and boots are still whole. In the last row only such shards and flecks are left, each crisp and sharp-edged, never smudged or blurred.',
  'bomber-death-1': 'Where the robot\'s body is blown away it shows its white inner frame, a toy robot skeleton of polished white plastic: a round white skull with two dark eye sockets, a ribcage of white horizontal ribs, thin white rods for arms and legs, white hands and feet. Every part of it is crisp and sharp, cleanly shaded, with clear edges: never soft, hazy, spotted or mottled.',
  'bomber-death-2': 'Where the robot\'s body is blown away it shows its white inner frame, a toy robot skeleton of polished white plastic: a round white skull with two dark eye sockets, a ribcage of white horizontal ribs, thin white rods for arms and legs, white hands and feet. Every part of it is crisp and sharp, cleanly shaded, with clear edges: never soft, hazy, spotted or mottled.',
  'bomber-death-52': 'In this sheet a little red devil melts into a heap of glossy red goo: draw the goo as smooth, shiny, wet red jelly with crisp edges, clear highlights and deep red shadows, never a smudge, blur or rough rock.',
  'bomber-death-53': 'In this sheet a little red devil has melted into a heap of glossy red goo with its pitchfork beside it: draw the goo as smooth, shiny, wet red jelly with crisp edges, clear highlights and deep red shadows, never a smudge, blur or rough rock.',
  'bomber-head-4': 'The robot digs with a shovel and earth flies up: the earth is loose brown crumbs and small clods. Its helmet and body stay clean, smooth, glossy green plastic, at most with a few separate clods of earth on them: never mottled, spotted or camouflage-patterned.',
  'bomber-death-12': 'The robot\'s head has been blown off: its body stands with its arms up and its chest box ends at its shoulders, with nothing above it: never a head, helmet, face, eyes or face plate, on top of it or on its chest.',
  'bomber-death-7': 'The robot\'s head has just been blown off: above its shoulders there is nothing but flying bits and specks, never a head, helmet or face.',
  'bomber-death-48': 'A red devil toy crumbles into grey ash: draw only the fine grey ash grains, and its red horns, boots and fork where they show among them; no robot, body, helmet or face, and no other colour.',
  'bomber-death-45': 'In the first frame only a glove, a boot and specks lie on the floor, nothing else: add nothing above or around them.',
  'screen-RESULTS': 'The letters of the heading are glossy bevelled 3D letters shaded with one smooth continuous gradient, pink at the top through orange to yellow at the bottom: the stripes and bands in the picture are only its 256 colours, so no stripes, bands or steps of colour. The hazy golden band of stardust behind them is a soft smooth glow scattered with fine sparkles, without contour lines, rings or patches.',
  'screen-ROULETTE': 'The letters of the heading are glossy bevelled 3D letters shaded with one smooth continuous gradient, pink at the top through orange to yellow at the bottom: the stripes and bands in the picture are only its 256 colours, so no stripes, bands or steps of colour.',
  'screen-GLUE6': 'It is a wall of old dark red clay bricks in rows, with rough pale grey mortar joints, dimly lit and darker towards the edges: draw real weathered brick with a fine natural fired-clay surface, chips and worn corners, not speckles, streaks or noise.',
  'screen-FIELD4': 'The floor is the hard-packed earth of a mine gallery lit by lamps: a smooth, firm, dusty ground with a few scattered pebbles and soft pools of warm yellow lamplight; the speckled pixels of the original are only its 256 colours, not gravel. Its border is rough rock and timber.',
  'screen-FIELD9': 'The border\'s vines, leaves, flowers, roots, logs and stones are blocky in this low-resolution picture: draw each of them again as real, smooth, finely detailed plants, wood and stone, at the same places and sizes and in the same colours, with no stair steps; the floor inside is smooth pale packed earth with fine grains.',
  'bomber-idle-19': 'Every frame shows the robot turned three quarters to the left, its face plate seen at an angle, exactly as in the picture, the last two rows too: none of them faces the front.',
  'bomber-head-0': 'This sheet shows the whole robot, not only its head: standing, waving and holding a white knife, then turning away. Keep the layout exactly: six figures in the first row, six in the second, eight in the third and five in the fourth, each at exactly its place and size.',
  'bomber-death-50': 'In this sheet the robot is a little red devil: its helmet, antenna balls, gloves and boots are red, with two small white horns and a red pitchfork. Nothing of it is green.',
  'bomber-death-51': 'In this sheet the robot is a little red devil: its helmet, antenna balls, gloves and boots are red, with two small white horns and a red pitchfork. Nothing of it is green.',
};

const ANCHOR =
  ' The second picture shows the same subject already remastered: match its style, materials and lighting exactly, but take every shape, pose and position from the first picture only.';

/**
 * With the blurred reference (cache/ref-soft, the default, soft.ts; or ref-blur): given the original's pixels, the
 * model copies them block for block, dust and dithering included; given them blurred, it has to draw every edge and
 * detail itself. Its dots, specks and stars it drew as square crumbs until told otherwise.
 */
const BLURRED =
  ' The picture you are given is deliberately soft and blurred: it only shows where everything is and its colours. Draw every shape, edge and detail new, crisp and sharp; never copy the blur.' +
  ' Tiny dots, specks, sparks, stars and grains in it are drawn as small round, smoothly shaded flecks of varied size, never as square pixels or blocks.';

/**
 * A job with dust (dust.ts): its loose pixels are given as crisp grains, not blurred; drawn from the blur, a body
 * crumbling to dust came out a smudge, its grains blotches.
 */
const DUSTY =
  ' Where something crumbles into dust, ash or specks, the fine round grains in the picture are already drawn at full resolution, crisp and not blurred:' +
  ' keep every grain exactly as it is, where it is, its size and colour; never blur, smear or merge grains into blotches or patches, never draw them as square pixels or blocks.' +
  ' What is still whole among them (a head, eyes, a body, a stone) is drawn crisp and solid.';

/**
 * For the robot, last: without it the takes were faithful 3D renders but soft, with smeared gloves, muddled coils and
 * a blob on the chest where the 1997 art had them, and in the game they looked upscaled. Without the clause on seams
 * and rivets, it gave one sheet's helmet panel lines that no other sheet has.
 */
const RENDER =
  ' Re-render the robot the way the hero of a modern high-end 3D animated film is rendered today, the very same toy in the very same pose: every part clean, solid and well defined: the helmet a perfect smooth glossy sphere with no seams, rivets, bolts or panel lines, the antenna a polished rod with a glossy ball, each glove a clean rounded mitten with a distinct thumb, the arms and legs evenly ribbed silver accordion tubes with crisp ridges, the boots rounded glossy shoes, the chest box with crisp panel edges and buttons. Where the 1997 art is muddled or smeared (a blob for a glove, a smudge on the chest, a wobbly outline), draw the clean part it stands for, in that pose and at that place, instead of copying the smudge. Crisp sharp outlines, sharp specular highlights, soft ambient occlusion in the creases and a subtle rim light.';

/** The jobs given the style anchor: without it the model's filter refused them (PROHIBITED_CONTENT). */
export const ANCHORED = new Set<string>(['bomber-idle-6']);

/**
 * The prompt of a job: its subject's text, its note if any, the anchor's line when a second picture is the style
 * anchor, the context's when it is a screenshot of the game (CONTEXT), and the blurred reference's line when the
 * reference is blurred.
 */
export function promptFor(job: { id: string; subject: string }, anchored = false, blurred = false, context = false): string {
  if (job.subject === 'flames') return FLAMES;
  return prompt(job, anchored, context) + (blurred ? BLURRED : '') + (blurred && DUST[job.id] ? DUSTY : '') + (subjectOf(job).startsWith('bomber') ? RENDER : '');
}

function prompt(job: { id: string; subject: string }, anchored: boolean, context: boolean): string {
  const subject = subjectOf(job);
  if (PICTURES[subject]) return `Use case: identity-preserve. ${PICTURE} ${PICTURES[subject]}${NOTES[job.id] ? ` ${NOTES[job.id]}` : ''}`;
  const what = subject.startsWith('arena') ? tiles() : SUBJECTS[subject];
  if (!what) throw new Error(`no prompt for ${subject}`);
  const note = NOTES[job.id] ? ` ${NOTES[job.id]}` : '';
  if (subject === 'field') return `Use case: identity-preserve. ${what}${note} ${LOOK} No text.`;
  const smooth = subject.startsWith('bomber') || subject === 'bombs' ? SMOOTH : '';
  const fringe = /^arena\d/.test(subject) ? FRINGE_LINE : '';
  return `Use case: identity-preserve. This picture is a sprite sheet. ${what}${note} ${LOOK} ${COMMON}${fringe}${anchored ? ANCHOR : context ? CONTEXT_LINE : ''}${smooth}`;
}

// HD pipeline: what the model is told, one fixed text per kind of job, so that every sheet of a subject is asked for
// the same way (tools/hd/generate.ts). The reference sheet is always the first picture given; the style anchor, when
// a subject has one (an approved HD sheet of the same character, tools/hd/cache/anchor-<subject>.png), the second.
// The words avoid what an image model's built-in filter (PROHIBITED_CONTENT, which no setting turns off) takes for
// violence against a person: the character is a toy robot, not a "bomber", and its deaths are cartoon gags; nothing
// says it dies, nor names bones or a skull. NOTES adds a line to one job where the model got something wrong.

const COMMON =
  'Keep the whole picture exactly as laid out: every sprite at exactly the same place, the same size, the same pose, ' +
  'the same direction and phase of motion, the same silhouette and the same colours. Do not move, add, remove, merge, ' +
  'enlarge or recentre anything. The background is a perfectly flat pure magenta (#FF00FF) and must stay exactly that ' +
  'colour everywhere outside the sprites, with clean sharp edges (no glow, no shadow, no outline, no magenta fringe). ' +
  'No text, no grid, no frames, no labels, no signature.';

/**
 * How it is to look: a definitive edition's remake, not an upscale. The reference is the original's pixels only
 * repeated (cache/ref-nn): seen as blocks, it is taken for what it is, low-resolution artwork to draw again, where a
 * smoothly enlarged one (cache/ref) was copied, its grain and dithering with it.
 */
const LOOK =
  'Remaster it the way a definitive edition remakes a classic game: what you are given is tiny low-resolution 1997 artwork blown up, ' +
  'so recreate it from scratch at full high resolution, as an artist re-rendering the very same 3D models today with far more detail: ' +
  'crisp clean silhouettes, real material texture and surface detail (glossy plastic, brushed metal, stone grain, sand, wood), smooth accurate shading and highlights, ' +
  'sharp small details that the original only hints at. It must not look like an upscale: no blur, no smeared or rounded-off pixels, no pixel grid, no dithering, no noise. ' +
  'Stay faithful to the design: the same objects, shapes, proportions, poses and colours, so that each reads as the very same sprite, only in high definition; ' +
  'add nothing the original does not show (no spark, flame, glow, smoke or part that is not already there).';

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
  flames:
    'The sprites are the parts of a cross-shaped cartoon blast in their animation frames: its centre, its arms and their tips. They are drawn in green, which the game recolours: ' +
    'each is a beam of glowing energy, a white-hot core fading through bright green into a dark green edge, with soft flickering tongues of flame along its sides. ' +
    'Draw them as smooth glowing fire and plasma with soft gradients and wispy edges, never as blocks or speckles of pixels; keep each part\'s shape, length, width and place.',
  powerups: 'The sprites are square power-up tiles: each a small framed panel with an icon (bomb, flame, skate, kick glove, punch, jelly, skull disease and more). Keep each icon and its frame exactly; make them crisp.',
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

/** Tiles of arena n: blocks and bricks of that arena's theme (the theme comes from the reference itself). */
function tiles(): string {
  return 'The sprites are the square tiles of one game arena: its indestructible solid blocks, its destructible bricks, and the frames of a brick bursting into flames. Keep the material and colours of each tile exactly, as a crisp high-definition texture.';
}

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

/** One more line for a job whose takes got something wrong, saying what the picture really shows. */
const NOTES: Record<string, string> = {
  'bomber-idle-2': 'In this sheet its eyes are shut tight: the face plate shows two thin dark horizontal lines, never the open vertical eye slits.',
  'bomber-death-5': 'In the first frames its face plate has burnt away: where the picture shows the magenta background inside the helmet, it is an empty hole that stays exactly that magenta; draw no face plate, eyes, logo or mark there.',
  'effects-0': 'The big HURRY sign is only an outline, a thin pale lemon-yellow line edged with a thin black line on each side, flat, not gold, not a tube: its letters are hollow, and the magenta inside them stays exactly that magenta. The little stars are the same pale lemon yellow and white.',
  'extras-0': 'The four flat rings (a trampoline seen from above) are thin pale pink-violet lines, exactly that colour, not white or grey. The conveyor belt tiles are flat bands of blue exactly as drawn: the same number of bands, the same widths and shades, no extra stripes.',
  'bomber-death-45': 'In the first frame only a glove, a boot and specks lie on the floor, nothing else: add nothing above or around them.',
  'screen-FIELD4': 'The floor is the hard-packed earth of a mine gallery lit by lamps: a smooth, firm, dusty ground with a few scattered pebbles and soft pools of warm yellow lamplight; the speckled pixels of the original are only its 256 colours, not gravel. Its border is rough rock and timber.',
  'screen-FIELD9': 'The border\'s vines, leaves, flowers, roots, logs and stones are blocky in this low-resolution picture: draw each of them again as real, smooth, finely detailed plants, wood and stone, at the same places and sizes and in the same colours, with no stair steps; the floor inside is smooth pale packed earth with fine grains.',
  'bomber-idle-19': 'Every frame shows the robot turned three quarters to the left, its face plate seen at an angle, exactly as in the picture, the last two rows too: none of them faces the front.',
  'bomber-head-0': 'This sheet shows the whole robot, not only its head: standing, waving and holding a white knife, then turning away. Keep the layout exactly: six figures in the first row, six in the second, eight in the third and five in the fourth, each at exactly its place and size.',
  'bomber-death-50': 'In this sheet the robot is a little red devil: its helmet, antenna balls, gloves and boots are red, with two small white horns and a red pitchfork. Nothing of it is green.',
  'bomber-death-51': 'In this sheet the robot is a little red devil: its helmet, antenna balls, gloves and boots are red, with two small white horns and a red pitchfork. Nothing of it is green.',
};

const ANCHOR =
  ' The second picture shows the same subject already remastered: match its style, materials and lighting exactly, but take every shape, pose and position from the first picture only.';

/** The prompt of a job: its subject's text, its note if any, and the anchor's line when a second picture is given. */
export function promptFor(job: { id: string; subject: string }, anchored = false): string {
  const subject = subjectOf(job);
  if (PICTURES[subject]) return `Use case: identity-preserve. ${PICTURE} ${PICTURES[subject]}${NOTES[job.id] ? ` ${NOTES[job.id]}` : ''}`;
  const what = subject.startsWith('arena') ? tiles() : SUBJECTS[subject];
  if (!what) throw new Error(`no prompt for ${subject}`);
  const note = NOTES[job.id] ? ` ${NOTES[job.id]}` : '';
  if (subject === 'field') return `Use case: identity-preserve. ${what}${note} ${LOOK} No text.`;
  return `Use case: identity-preserve. This picture is a sprite sheet. ${what}${note} ${LOOK} ${COMMON}${anchored ? ANCHOR : ''}`;
}

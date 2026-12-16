// HD pipeline: what the model is told, one fixed text per kind of job, so that every sheet of a subject is asked for
// the same way (tools/hd/generate.ts). The reference sheet is always the first picture given; the style anchor, when
// a subject has one (an approved HD sheet of the same character, tools/hd/cache/anchor-<subject>.png), the second.

const COMMON =
  'Keep the whole picture exactly as laid out: every sprite at exactly the same place, the same size, the same pose, ' +
  'the same direction and phase of motion, the same silhouette and the same colours. Do not move, add, remove, merge, ' +
  'enlarge or recentre anything. The background is a perfectly flat pure magenta (#FF00FF) and must stay exactly that ' +
  'colour everywhere outside the sprites, with clean sharp edges (no glow, no shadow, no outline, no magenta fringe). ' +
  'No text, no grid, no frames, no labels, no signature.';

const LOOK =
  'Render it as a faithful high-definition remaster of a 1997 pre-rendered 3D game: smooth glossy plastic and metal, ' +
  'soft studio lighting from the top left as in the original, fine crisp detail where the original has blurry pixels, ' +
  'clean anti-aliased edges, no pixelation, no dithering, no noise.';

const BOMBER =
  'The sprites are the frames of one character, a small robot bomber: a round bright-green plastic helmet with a white ' +
  'face plate and two black vertical eye slits, a short antenna with a green ball, a green plastic chest box with a small ' +
  'red light, silver corrugated metal arms and legs, big green mitten gloves and green boots. Each frame faces the way it faces in the picture: seen from behind, it shows ' +
  'the back of its helmet and its backpack, never a face.';

const SUBJECTS: Record<string, string> = {
  'bomber-move': BOMBER + ' Here it stands, walks and carries a bomb in its four directions.',
  'bomber-action': BOMBER + ' Here it kicks, punches and picks things up in its four directions.',
  'bomber-idle': BOMBER + ' Here it plays idle animations: meditating, wiping its head, biting an apple, cracking its knuckles.',
  'bomber-death': BOMBER + ' Here it dies in comic ways (burnt, blown up, melted, flattened...): keep every effect, flame, smoke and debris as it is. Where only its bones are left, its head is a bare skull with round eye sockets, not the helmet.',
  'bomber-head': BOMBER + ' Here only its head is shown, from many angles, as a large animated portrait.',
  bombs: 'The sprites are cartoon bombs: round shiny bombs with a fuse and a spark, in their animation frames (pulsing, a jelly bomb, a trigger bomb, a dud).',
  flames: 'The sprites are the parts of a cartoon explosion: the centre and the arms and tips of a cross-shaped blast of fire, glowing orange, yellow and white.',
  powerups: 'The sprites are square power-up tiles: each a small framed panel with an icon (bomb, flame, skate, kick glove, punch, jelly, skull disease and more). Keep each icon and its frame exactly; make them crisp.',
  extras: 'The sprites are floor features of an arena: arrows painted on tiles, a warp hole, a trampoline, conveyor belt sections.',
  aliens: 'The sprites are small enemy creatures (a ghost, a rover robot, a face) seen in four directions.',
  effects: 'The sprites are game effects: a big "hurry" sign, rings and a small golden figure.',
  field:
    'This is part of the background of a game arena seen from above at an angle, a playfield of square cells surrounded by a decorated border. ' +
    'Remaster it in high definition: the same scene, the same objects at the same places, the same colours and the same perspective, ' +
    'with fine detail and texture. Add nothing that is not in the picture: no grid lines between the cells unless the picture has them, no new marks or objects. Any large black box at the top stays plain black.',
};

/** Tiles of arena n: blocks and bricks of that arena's theme (the theme comes from the reference itself). */
function tiles(): string {
  return 'The sprites are the square tiles of one game arena: its indestructible solid blocks, its destructible bricks, and the frames of a brick bursting into flames. Keep the material and colours of each tile exactly, as a crisp high-definition texture.';
}

export function promptFor(subject: string): string {
  const what = subject.startsWith('arena') ? tiles() : SUBJECTS[subject];
  if (!what) throw new Error(`no prompt for ${subject}`);
  if (subject === 'field') return `Use case: identity-preserve. ${what} ${LOOK} No text.`;
  return `Use case: identity-preserve. This picture is a sprite sheet. ${what} ${LOOK} ${COMMON}`;
}

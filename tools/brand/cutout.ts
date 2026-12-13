// Cut the objects of a generated picture (flat magenta background) into sprite sources of their own, left to right:
//   node tools/brand/cutout.ts <generated.png|jpg> <name1.png> [name2.png ...]
// writes tools/brand/sprites/<name>.png, each with a 4-pixel margin (see tools/lib/cutout.ts).
import { join } from 'node:path';
import { decodeImage, keyOut, objects, crop } from '../lib/cutout.ts';
import { writeRgbaPng } from '../lib/png.ts';

const [src, ...names] = process.argv.slice(2);
if (!src || !names.length) {
  console.error('usage: node tools/brand/cutout.ts <generated picture> <name.png>...');
  process.exit(1);
}
const img = keyOut(decodeImage(src));
const found = objects(img);
if (found.length !== names.length) throw new Error(`${src}: ${found.length} objects, ${names.length} names`);
found.forEach((b, i) => {
  const c = crop(img, b, 4);
  writeRgbaPng(join('tools/brand/sprites', names[i]), c.w, c.h, c.rgba);
  console.log(`${names[i]}: ${c.w}x${c.h}`);
});

// Draws the status characters: one heart, many moods. Run: node design/status-icons.mjs
// Writes assets/status/<id>.png (and a contact sheet to the path given as the first argument).
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const sharp = require('sharp');

const C = { rose: '#E8456B', soft: '#F48BA3', pale: '#F7B5C3', ink: '#3A1F2A', white: '#FFFFFF', gold: '#FFC24B', blue: '#8CC7F2', mint: '#A9CFA4', cream: '#FFF1DC', dark: '#C7304F' };
const line = (d, w = 4.5, c = C.ink) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const HEART = 'M60 104C50 96 16 76 16 48C16 31 29 20 42 20C50 20 57 24 60 30C63 24 70 20 78 20C91 20 104 31 104 48C104 76 70 96 60 104Z';
const body = (fill = C.rose) => shape(HEART, fill) + `<path d="M27 46C28 37 34 31 41 30" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="5" stroke-linecap="round"/>`;
const cheeks = `<ellipse cx="36" cy="63" rx="6" ry="4" fill="#fff" fill-opacity=".32"/><ellipse cx="84" cy="63" rx="6" ry="4" fill="#fff" fill-opacity=".32"/>`;
const eyes = `<circle cx="46" cy="53" r="4.6" fill="${C.ink}"/><circle cx="74" cy="53" r="4.6" fill="${C.ink}"/><circle cx="47.6" cy="51.3" r="1.5" fill="#fff"/><circle cx="75.6" cy="51.3" r="1.5" fill="#fff"/>`;
const joy = line('M40 55Q46 47 52 55') + line('M68 55Q74 47 80 55');
const shut = line('M40 53Q46 59 52 53') + line('M68 53Q74 59 80 53');
const smile = line('M52 64Q60 72 68 64');
const frown = line('M52 71Q60 63 68 71');
const open = shape('M49 63H71Q70 78 60 78Q50 78 49 63Z', C.ink) + `<ellipse cx="60" cy="74" rx="5.5" ry="3.4" fill="${C.soft}"/>`;
const mini = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k}) translate(-60 -62)">${shape(HEART, c)}</g>`;
const spark = (x, y, r, c = C.gold) => shape(`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`, c);
const z = (x, y, k) => line(`M${x} ${y}h${8 * k}l${-8 * k} ${9 * k}h${8 * k}`, 3.6 * Math.max(k, 0.8), C.soft);

const ICONS = {
  happy: body() + cheeks + eyes + smile,
  overjoyed: body() + cheeks + joy + open + spark(12, 22, 10) + spark(108, 18, 12) + spark(106, 92, 8),
  missing: body() + cheeks + line('M39 45L47 41', 3.5) + line('M81 45L73 41', 3.5) + `<circle cx="46" cy="54" r="6" fill="${C.ink}"/><circle cx="74" cy="54" r="6" fill="${C.ink}"/><circle cx="48" cy="51.5" r="2.2" fill="#fff"/><circle cx="76" cy="51.5" r="2.2" fill="#fff"/>` + line('M55 69Q60 66 65 69') + mini(104, 22, 0.24, C.soft) + mini(90, 9, 0.14, C.pale),
  sad: body(C.soft) + cheeks + eyes + frown + shape('M80 60C80 60 88 69 88 74.500A8 8 0 0 1 72 74.500C72 69 80 60 80 60Z', C.blue),
  upset: body(C.dark) + eyes + line('M38 42L52 47') + line('M82 42L68 47') + line('M52 70L57 66L63 70L68 66') + line('M98 14l6 -6M104 22h9M92 8v-6', 4, C.dark),
  hungry: body() + cheeks + eyes + line('M50 64Q60 72 70 64') + shape('M60 68H69Q70 78 64.500 78Q60 78 60 68Z', C.pale) + `<g transform="translate(98 84) rotate(18)">${line('M0 -16V18M-7 -16V-7Q-7 -2 0 -2Q7 -2 7 -7V-16', 4.5, C.ink)}</g>`,
  tired: body(C.soft) + cheeks + line('M40 53H52') + line('M68 53H80') + line('M41 60Q46 62.500 51 60', 2.5) + line('M69 60Q74 62.500 79 60', 2.5) + `<ellipse cx="60" cy="71" rx="5.500" ry="6.500" fill="${C.ink}"/>`,
  sick: body(C.pale) + line('M41 49L50 54L41 58') + line('M79 49L70 54L79 58') + line('M50 70Q55 65 60 70Q65 75 70 70') + `<g transform="rotate(-28 66 70)"><rect x="66" y="66.500" width="36" height="7.500" rx="3.750" fill="#fff" stroke="${C.ink}" stroke-width="3"/><path d="M84 70.200h13" stroke="${C.rose}" stroke-width="3.200" stroke-linecap="round"/></g>`,
  eating: body() + cheeks + joy + `<ellipse cx="60" cy="67" rx="5" ry="4" fill="${C.ink}"/>` + shape('M30 82H90Q88 106 68 108H52Q32 106 30 82Z', C.white) + line('M30 82H90Q88 106 68 108H52Q32 106 30 82Z', 4) + line('M42 74Q38 69 42 64M78 74Q82 69 78 64', 3.2, C.white),
  out: body() + cheeks + `<rect x="33" y="44" width="25" height="18" rx="8" fill="${C.ink}"/><rect x="62" y="44" width="25" height="18" rx="8" fill="${C.ink}"/>` + line('M56 50H64M33 50L22 46M87 50L98 46', 4) + line('M39 50L44 48M68 50L73 48', 3, '#8C6B77') + line('M51 71Q61 79 70 69'),
  sleeping: body(C.soft) + cheeks + shut + line('M56 68Q60 71 64 68') + shape('M22 35Q34 4 76 8Q92 10 102 22Q90 20 84 27Q88 30 90 34Q58 22 22 35Z', C.ink) + `<circle cx="104" cy="25" r="7.500" fill="${C.white}" stroke="${C.ink}" stroke-width="3"/>` + z(98, 46, 1) + z(109, 34, 0.7),
  family: `<g transform="translate(-14 -6) scale(.72)">${body()}${cheeks}${eyes}${smile}</g><g transform="translate(47 0) scale(.66)">${body(C.soft)}${cheeks}${joy}${smile}</g><g transform="translate(36 58) scale(.46)">${body(C.gold)}${eyes}${smile}</g>`,
  working: body() + cheeks + eyes + line('M55 66H65') + shape('M26 78Q26 74 30 74H90Q94 74 94 78V106H26Z', C.white) + line('M26 106V78Q26 74 30 74H90Q94 74 94 78V106Z', 4) + line('M16 108H104', 6) + mini(60, 90, 0.15, C.rose),
  studying: body() + cheeks + `<circle cx="45" cy="53" r="10.500" fill="#fff" fill-opacity=".85" stroke="${C.ink}" stroke-width="3.500"/><circle cx="75" cy="53" r="10.500" fill="#fff" fill-opacity=".85" stroke="${C.ink}" stroke-width="3.500"/>` + line('M56 52Q60 49 64 52', 3.5) + `<circle cx="45" cy="55" r="3.800" fill="${C.ink}"/><circle cx="75" cy="55" r="3.800" fill="${C.ink}"/>` + shape('M60 84Q44 74 24 78V106Q44 102 60 110Q76 102 96 106V78Q76 74 60 84Z', C.cream) + line('M60 84Q44 74 24 78V106Q44 102 60 110Q76 102 96 106V78Q76 74 60 84ZM60 84V110', 4),
  // Shown as "Playing"; it keeps its first id so phones with an older version still know it.
  watching: body() + cheeks + eyes + smile + shape('M38 77H82Q94 77 97 89L101 103Q103 113 94 113Q88 113 84 107L81 103H39L36 107Q32 113 26 113Q17 113 19 103L23 89Q26 77 38 77Z', C.white) + line('M38 77H82Q94 77 97 89L101 103Q103 113 94 113Q88 113 84 107L81 103H39L36 107Q32 113 26 113Q17 113 19 103L23 89Q26 77 38 77Z', 4) + line('M42 84V96M36 90H48', 4.5) + `<circle cx="74" cy="94" r="3.600" fill="${C.rose}"/><circle cx="83" cy="86" r="3.600" fill="${C.gold}"/>` + line('M57 90H63', 3.5, C.soft),
  driving: `<g transform="translate(13 -2) scale(.78)">${body()}${cheeks}${eyes}${smile}</g>` + shape('M12 92Q12 76 28 74H92Q108 76 108 92V100H12Z', C.gold) + line('M12 92Q12 76 28 74H92Q108 76 108 92V100H12Z', 4) + `<circle cx="33" cy="101" r="9.500" fill="${C.ink}"/><circle cx="87" cy="101" r="9.500" fill="${C.ink}"/><circle cx="33" cy="101" r="3.500" fill="#fff"/><circle cx="87" cy="101" r="3.500" fill="#fff"/>` + line('M50 86H70', 4),
  // Two of them cheek to cheek, one little heart above.
  together: `<g transform="translate(-10 22) rotate(-9 36 40) scale(.72)">${body()}${cheeks}${shut}${smile}</g><g transform="translate(47 22) rotate(9 40 40) scale(.72)">${body(C.soft)}${cheeks}${shut}${smile}</g>` + mini(60, 15, 0.22, C.rose),
  cooking: body() + cheeks + eyes + smile + shape('M36 30Q22 27 25 14Q29 3 42 6Q48 -2 60 -2Q72 -2 78 6Q91 3 95 14Q98 27 84 30V38H36Z', C.white) + line('M36 30Q22 27 25 14Q29 3 42 6Q48 -2 60 -2Q72 -2 78 6Q91 3 95 14Q98 27 84 30V38H36ZM50 28V22M60 28V20M70 28V22', 4) + shape('M24 86H78Q77 107 62 107H40Q25 107 24 86Z', C.gold) + line('M24 86H78Q77 107 62 107H40Q25 107 24 86ZM78 90H104', 4),
  break: body() + cheeks + shut + smile + shape('M34 80H82V94Q82 109 67 109H49Q34 109 34 94Z', C.white) + line('M34 80H82V94Q82 109 67 109H49Q34 109 34 94ZM82 85H88Q96 85 96 92Q96 99 88 99H82', 4) + mini(58, 95, 0.14, C.rose) + line('M100 74Q95 68 100 62Q105 56 100 50M111 72Q107 67 111 62Q115 57 111 52', 3.5, C.pale),
  selfcare: body() + shape('M27 48C27 36 38 33 60 38C82 33 93 36 93 48C93 68 74 82 60 88C46 82 27 68 27 48Z', C.mint) + `<circle cx="45" cy="52" r="9.500" fill="#E9F6D8" stroke="#6FA668" stroke-width="3.500"/><circle cx="75" cy="52" r="9.500" fill="#E9F6D8" stroke="#6FA668" stroke-width="3.500"/><g fill="#8FBF7F"><circle cx="45" cy="48.500" r="1.400"/><circle cx="42" cy="54" r="1.400"/><circle cx="48" cy="54" r="1.400"/><circle cx="75" cy="48.500" r="1.400"/><circle cx="72" cy="54" r="1.400"/><circle cx="78" cy="54" r="1.400"/></g>` + smile + spark(108, 20, 10) + spark(14, 90, 8),
  // Arms wide open.
  hug: line('M24 66Q8 62 3 44', 7) + line('M96 66Q112 62 117 44', 7) + body() + cheeks + line('M39 45L47 41', 3.5) + line('M81 45L73 41', 3.5) + `<circle cx="46" cy="54" r="5.500" fill="${C.ink}"/><circle cx="74" cy="54" r="5.500" fill="${C.ink}"/><circle cx="48" cy="51.700" r="2" fill="#fff"/><circle cx="76" cy="51.700" r="2" fill="#fff"/>` + line('M54 66Q60 71 66 66') + mini(18, 16, 0.14, C.pale) + mini(102, 14, 0.18, C.soft),
  bored: body(C.soft) + cheeks + `<circle cx="46" cy="54" r="6" fill="#fff"/><circle cx="74" cy="54" r="6" fill="#fff"/><circle cx="48.500" cy="51.500" r="3.200" fill="${C.ink}"/><circle cx="76.500" cy="51.500" r="3.200" fill="${C.ink}"/>` + line('M39 48H53M67 48H81', 4) + line('M53 71L67 68') + `<circle cx="95" cy="23" r="3.200" fill="${C.soft}"/><circle cx="105" cy="18" r="3.200" fill="${C.soft}"/><circle cx="115" cy="13" r="3.200" fill="${C.soft}"/>`,
  // A blanket over its head, held together in front.
  cozy: shape('M60 4Q108 6 110 56Q111 88 116 108H4Q9 88 10 56Q12 6 60 4Z', C.gold) + line('M60 4Q108 6 110 56Q111 88 116 108H4Q9 88 10 56Q12 6 60 4Z', 4) + `<g transform="translate(9 9) scale(.85)">${body()}${cheeks}${shut}${line('M55 66Q60 70 65 66')}</g>` + shape('M12 74Q34 90 60 88Q86 90 108 74Q111 92 116 108H4Q9 92 12 74Z', C.gold) + line('M12 74Q34 90 60 88Q86 90 108 74M60 88V108', 4) + line('M29 98V101M43 101V104M77 101V104M91 98V101', 4, C.white),
  // Hearts for eyes.
  inlove: body() + cheeks + mini(44, 52, 0.22, C.white) + mini(76, 52, 0.22, C.white) + open + mini(104, 20, 0.24, C.soft) + mini(14, 24, 0.17, C.pale) + mini(110, 86, 0.14, C.pale),
};

const out = fileURLToPath(new URL('../assets/status/', import.meta.url));
const tiles = [];
let i = 0;
for (const [id, art] of Object.entries(ICONS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="-4 -4 128 128">${art}</svg>`;
  const png = await sharp(Buffer.from(svg), { density: 144 }).resize(256, 256).png().toBuffer();
  // One file per screen density, so phones never have to shrink them (that makes the lines jagged).
  for (const [suffix, size] of [['', 64], ['@2x', 128], ['@3x', 192], ['@4x', 256]]) {
    await sharp(png).resize(size, size).png({ palette: true, quality: 90 }).toFile(`${out}${id}${suffix}.png`);
  }
  tiles.push({ input: await sharp(png).resize(150, 150).toBuffer(), left: 15 + (i % 8) * 180, top: 15 + Math.floor(i / 8) * 180 });
  i++;
}
if (process.argv[2]) await sharp({ create: { width: 1440, height: 180 * Math.ceil(tiles.length / 8), channels: 3, background: '#FFF7F8' } }).composite(tiles).png().toFile(process.argv[2]);

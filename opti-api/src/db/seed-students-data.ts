// Demonstration people for the DEMO school (seed-students-cli.ts): fictitious names, drawn
// portraits and unassigned phone numbers. Nothing here describes a real person.

export type Random = () => number;
type NonEmpty<T> = readonly [T, ...T[]];

/** Deterministic generator: the dry run and the real run of a seed draw the same people. */
export function seededRandom(seed: string): Random {
  let hash = 1779033703 ^ seed.length;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(random: Random, items: NonEmpty<T>): T =>
  items[Math.floor(random() * items.length)] ?? items[0];

export const between = (random: Random, min: number, max: number): number =>
  min + Math.floor(random() * (max - min + 1));

export const LAST_NAMES = [
  'Diallo',
  'Barry',
  'Bah',
  'Camara',
  'Sylla',
  'Condé',
  'Keita',
  'Touré',
  'Soumah',
  'Bangoura',
  'Sow',
  'Kaba',
  'Traoré',
  'Cissé',
  'Kourouma',
  'Baldé',
  'Fofana',
  'Conté',
  'Doumbouya',
  'Sacko',
  'Kouyaté',
  'Dramé',
  'Sidibé',
  'Yattara',
  'Guilavogui',
  'Haba',
  'Loua',
  'Kamano',
  'Millimono',
  'Béavogui',
] as const;

export const MALE_FIRST_NAMES = [
  'Mamadou',
  'Ibrahima',
  'Alpha',
  'Ousmane',
  'Thierno',
  'Abdoulaye',
  'Amadou',
  'Sékou',
  'Moussa',
  'Mohamed',
  'Boubacar',
  'Fodé',
  'Lansana',
  'Aboubacar',
  'Souleymane',
  'Ismaël',
  'Saïdou',
  'Kerfalla',
  'Naby',
  'Aliou',
  'Cheick',
  'Facinet',
  'Mory',
  'Salif',
  'Yaya',
  'Elhadj',
  'Oumar',
  'Karamoko',
  'Daouda',
  'Bangaly',
] as const;

export const FEMALE_FIRST_NAMES = [
  'Fatoumata',
  'Mariama',
  'Aïssatou',
  'Kadiatou',
  'Aminata',
  'Hawa',
  'Mariame',
  'Djénabou',
  'Oumou',
  'Binta',
  'Hadja',
  'Fanta',
  'Saran',
  'Nènè',
  'Ramatoulaye',
  'Salimatou',
  'Adama',
  'Bintou',
  'Kankou',
  'Mabinty',
  'Aïcha',
  'Safiatou',
  'Tiguidanké',
  'Maïmouna',
  'Halimatou',
  'Rouguiatou',
  'Makalé',
  'Yarie',
  'Djéné',
  'Assiatou',
] as const;

export const BIRTH_PLACES = [
  'Conakry',
  'Conakry',
  'Conakry',
  'Kindia',
  'Labé',
  'Kankan',
  'Mamou',
  'Boké',
  "N'Zérékoré",
  'Faranah',
  'Coyah',
  'Dubréka',
] as const;

export const NEIGHBORHOODS = [
  'Kaloum',
  'Dixinn',
  'Matam',
  'Ratoma',
  'Matoto',
  'Kipé',
  'Lambanyi',
  'Nongo',
  'Cosa',
  'Bambéto',
  'Hamdallaye',
  'Taouyah',
  'Madina',
  'Gbessia',
  'Sangoyah',
] as const;

export const OCCUPATIONS = [
  'Commerçant',
  'Enseignant',
  'Chauffeur',
  'Infirmier',
  'Fonctionnaire',
  'Couturier',
  'Mécanicien',
  'Comptable',
  'Agriculteur',
  'Menuisier',
  'Électricien',
  'Pharmacien',
] as const;

const SKIN_TONES = ['#8d5524', '#7a4a21', '#6b3e1c', '#a0673a', '#5c3317', '#93602f'] as const;
const HAIR_TONES = ['#1c1410', '#241a14', '#15100c'] as const;
const SHIRTS = ['#f4f4f0', '#bcd4f0', '#d8c9a3', '#f0d9e0', '#cfe6d2'] as const;
const FEMALE_STYLES = ['PUFFS', 'BRAIDS', 'SCARF'] as const;

const CAP = 'M164 226 C150 96 362 96 348 226 C330 168 182 168 164 226 Z';

function hair(random: Random, gender: 'MALE' | 'FEMALE', tone: string, hue: number): string {
  if (gender === 'MALE') return `<path d="${CAP}" fill="${tone}"/>`;
  const style = pick(random, FEMALE_STYLES);
  if (style === 'PUFFS')
    return `<circle cx="150" cy="150" r="46" fill="${tone}"/><circle cx="362" cy="150" r="46" fill="${tone}"/><path d="${CAP}" fill="${tone}"/>`;
  if (style === 'BRAIDS')
    return `<rect x="138" y="190" width="30" height="190" rx="15" fill="${tone}"/><rect x="344" y="190" width="30" height="190" rx="15" fill="${tone}"/><path d="${CAP}" fill="${tone}"/>`;
  const scarf = `hsl(${(hue + 150) % 360} 45% 62%)`;
  return `<path d="M150 250 C120 70 392 70 362 250 C352 180 160 180 150 250 Z" fill="${scarf}"/><path d="M150 240 C140 300 150 350 176 372 L176 250 Z M362 240 C372 300 362 350 336 372 L336 250 Z" fill="${scarf}"/>`;
}

/**
 * Drawn portrait of a fictitious student, 512 px: a plain face on a pastel ground. A drawing
 * and never a photograph, so that no picture of a real child enters a demonstration school.
 */
export function portraitSvg(random: Random, gender: 'MALE' | 'FEMALE'): string {
  const hue = between(random, 0, 359);
  const skin = pick(random, SKIN_TONES);
  const tone = pick(random, HAIR_TONES);
  const shirt = pick(random, SHIRTS);
  const smile = between(random, 300, 316);
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">',
    `<rect width="512" height="512" fill="hsl(${hue} 55% 86%)"/>`,
    `<path d="M88 512 C88 404 172 366 256 366 C340 366 424 404 424 512 Z" fill="${shirt}"/>`,
    `<rect x="224" y="300" width="64" height="92" rx="26" fill="${skin}"/>`,
    `<path d="M224 372 L256 410 L288 372 Z" fill="${skin}"/>`,
    `<circle cx="166" cy="240" r="22" fill="${skin}"/><circle cx="346" cy="240" r="22" fill="${skin}"/>`,
    `<ellipse cx="256" cy="232" rx="92" ry="106" fill="${skin}"/>`,
    hair(random, gender, tone, hue),
    '<circle cx="220" cy="240" r="9" fill="#1a1a1a"/><circle cx="292" cy="240" r="9" fill="#1a1a1a"/>',
    `<path d="M224 286 Q256 ${smile} 288 286" fill="none" stroke="#3b1d12" stroke-width="6" stroke-linecap="round"/>`,
    '</svg>',
  ].join('');
}

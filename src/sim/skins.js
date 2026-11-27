// Apparence des joueurs : partagée par l'atelier (menu), le serveur (validation) et le rendu des avatars.
// Couleurs libres (0xRRGGBB) + choix dans des listes. Tout ce qui arrive du réseau passe par normSkin().

// palettes proposées dans l'atelier (on peut aussi choisir n'importe quelle couleur)
export const PALETTE = {
  tone: [0xf3d6c0, 0xe6bb9a, 0xc9956c, 0xa06a45, 0x7a4b2e, 0x4e2f1d, 0xb9c4b0, 0xd9d4ec],
  hair: [0x1a1412, 0x3b2617, 0x6b4426, 0xa8743f, 0xd9b26a, 0xe9e2cf, 0x8a8a8a, 0xb3261e, 0x2f6fb5, 0x7e3fb0, 0x3e9b57, 0xe05fa0],
  cloth: [0x15161a, 0x2b2d33, 0x6b6e74, 0xe8e6e0, 0x2f6fb5, 0x1f3a66, 0xd9622b, 0xc23b3b, 0x7a1616, 0x3e9b57, 0x2f4a2a, 0x8a55b8, 0xd8c24a, 0xe05fa0, 0x6b4e33, 0x2fb5a8],
  lamp: [0xfff0c0, 0xffffff, 0xbfe0ff, 0xffb070, 0xff6a5a, 0x9dff9a, 0xc8a0ff],
};

export const OPT = {
  height: ['Petit', 'Moyen', 'Grand'],
  build: ['Mince', 'Normal', 'Costaud'],
  hair: ['Rasé', 'Court', 'Mi-long', 'Long', 'Queue de cheval', 'Chignon', 'Crête', 'Afro', 'Chauve'],
  beard: ['Aucune', 'De 3 jours', 'Barbe', 'Moustache', 'Bouc'],
  hat: ['Rien', 'Casquette', 'Casquette à l’envers', 'Bonnet', 'Capuche', 'Bob', 'Casque audio', 'Bandeau', 'Cornes'],
  face: ['Rien', 'Lunettes', 'Lunettes de soleil', 'Masque blanc', 'Masque à gaz', 'Bandana', 'Crâne', 'Cache-œil'],
  top: ['T-shirt', 'Sweat à capuche', 'Veste', 'Chemise', 'Débardeur', 'Blouse'],
  pattern: ['Uni', 'Rayures', 'Logo', 'Numéro', 'Bandes', 'Éclaboussures'],
  legs: ['Jean', 'Jogging', 'Short', 'Jupe'],
  bag: ['Rien', 'Sac à dos', 'Sacoche'],
};

export const DEFAULT_SKIN = {
  v: 2, tone: 0xe6bb9a, height: 1, build: 1,
  hair: 1, hairColor: 0x3b2617, beard: 0,
  hat: 0, hatColor: 0x15161a, face: 0,
  top: 1, topColor: 0x2f6fb5, top2Color: 0xe8e6e0, pattern: 0, number: 7,
  legs: 0, legsColor: 0x1f3a66, shoes: 0x15161a,
  bag: 0, bagColor: 0x2b2d33, lamp: 0xfff0c0,
};

const COLORS = ['tone', 'hairColor', 'hatColor', 'topColor', 'top2Color', 'legsColor', 'shoes', 'bagColor', 'lamp'];
const CHOICES = { height: OPT.height, build: OPT.build, hair: OPT.hair, beard: OPT.beard, hat: OPT.hat, face: OPT.face, top: OPT.top, pattern: OPT.pattern, legs: OPT.legs, bag: OPT.bag };

// ancien format (v1 : indices dans de petites palettes) -> nouveau
const OLD = { tops: [0x2f6fb5, 0xd9622b, 0x3e9b57, 0x8a55b8, 0xc23b3b, 0xd8c24a, 0x2b2d33, 0xe8e6e0], legs: [0x23252c, 0x3b4f7a, 0x5a4a38, 0x6b6e74], tones: [0xf0cfb5, 0xc9a48a, 0x9a6b4c, 0x5e3d2a] };

/** Apparence valide quelle que soit l'entrée (réseau, localStorage, ancienne version). fallback : variation de couleur par joueur. */
export function normSkin(s, fallback = 0) {
  const o = s && typeof s === 'object' ? s : {};
  const out = { ...DEFAULT_SKIN, topColor: PALETTE.cloth[(fallback * 5 + 4) % PALETTE.cloth.length] };
  if (o.v !== 2 && (o.top !== undefined || o.hat !== undefined)) { // v1
    const pick = (v, list) => (Number.isInteger(v) && list[v] !== undefined ? list[v] : undefined);
    out.topColor = pick(o.top, OLD.tops) ?? out.topColor;
    out.legsColor = pick(o.legs, OLD.legs) ?? out.legsColor;
    out.tone = pick(o.tone, OLD.tones) ?? out.tone;
    if (o.hat === 1) out.hat = 1; else if (o.hat === 2) out.hat = 3; else if (o.hat === 3) out.hat = 4; else if (o.hat === 4) out.face = 3;
    out.hatColor = out.topColor;
    return out;
  }
  for (const k of COLORS) if (Number.isInteger(o[k]) && o[k] >= 0 && o[k] <= 0xffffff) out[k] = o[k];
  for (const [k, list] of Object.entries(CHOICES)) if (Number.isInteger(o[k]) && o[k] >= 0 && o[k] < list.length) out[k] = o[k];
  if (Number.isInteger(o.number) && o.number >= 0 && o.number <= 99) out.number = o.number;
  return out;
}

/** Tirage au hasard (bouton « Au hasard » de l'atelier). */
export function randomSkin(rnd = Math.random) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const idx = (list) => Math.floor(rnd() * list.length);
  return normSkin({
    v: 2, tone: pick(PALETTE.tone), height: idx(OPT.height), build: idx(OPT.build),
    hair: idx(OPT.hair), hairColor: pick(PALETTE.hair), beard: rnd() < 0.7 ? 0 : idx(OPT.beard),
    hat: rnd() < 0.45 ? 0 : idx(OPT.hat), hatColor: pick(PALETTE.cloth), face: rnd() < 0.6 ? 0 : idx(OPT.face),
    top: idx(OPT.top), topColor: pick(PALETTE.cloth), top2Color: pick(PALETTE.cloth), pattern: idx(OPT.pattern), number: Math.floor(rnd() * 100),
    legs: idx(OPT.legs), legsColor: pick(PALETTE.cloth), shoes: pick(PALETTE.cloth), bag: idx(OPT.bag), bagColor: pick(PALETTE.cloth), lamp: rnd() < 0.7 ? PALETTE.lamp[0] : pick(PALETTE.lamp),
  });
}

/** Couleur principale (pastille dans le salon, nom au-dessus de la tête). */
export const mainColor = (s) => normSkin(s).topColor;

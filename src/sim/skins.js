// Apparence des joueurs (coop) : partagée par le menu, le serveur (validation) et le rendu des avatars.
export const SKIN = {
  tops: [0x2f6fb5, 0xd9622b, 0x3e9b57, 0x8a55b8, 0xc23b3b, 0xd8c24a, 0x2b2d33, 0xe8e6e0], // sweat / veste
  legs: [0x23252c, 0x3b4f7a, 0x5a4a38, 0x6b6e74], // pantalon
  tones: [0xf0cfb5, 0xc9a48a, 0x9a6b4c, 0x5e3d2a], // peau
  hats: ['Rien', 'Casquette', 'Bonnet', 'Capuche', 'Masque'],
};

/** Apparence valide (entiers dans les bornes), quelle que soit l'entrée (réseau, localStorage). */
export function normSkin(s, fallback = 0) {
  const o = s && typeof s === 'object' ? s : {};
  const pick = (v, n, d) => (Number.isInteger(v) && v >= 0 && v < n ? v : d);
  return {
    top: pick(o.top, SKIN.tops.length, fallback % SKIN.tops.length),
    legs: pick(o.legs, SKIN.legs.length, 0),
    tone: pick(o.tone, SKIN.tones.length, 1),
    hat: pick(o.hat, SKIN.hats.length, 0),
  };
}

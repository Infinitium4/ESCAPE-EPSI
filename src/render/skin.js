// Apparence des élèves (joueurs) : configuration compacte, validée, partagée entre menu, réseau et rendu.
export const HAIR = [['Court', 'Courts'], ['Long', 'Longs'], ['Queue', 'Queue de cheval'], ['Boucle', 'Bouclés'], ['', 'Aucun']];
export const TOPS = [['Hoodie', 'Hoodie'], ['Tee', 'T-shirt'], ['Veste', 'Veste + T-shirt']];
export const BOTTOMS = [['Jean', 'Jean slim'], ['PantLarge', 'Pantalon large']];
export const BAGS = [['', 'Aucun'], ['SacADos', 'Sac à dos'], ['Sacoche', 'Sacoche bandoulière']];
export const SLIDERS = [['fe', 'Morphologie féminine'], ['mi', 'Mince'], ['co', 'Costaud'], ['vl', 'Visage allongé'], ['vr', 'Visage rond'], ['ma', 'Mâchoire'], ['ne', 'Nez'], ['h', 'Taille'], ['tone', 'Teint']];
export const COLOR_FIELDS = [['hc', 'Cheveux'], ['tc', 'Haut'], ['bc', 'Bas'], ['sc', 'Chaussures']];
export const SWATCH = {
  hc: ['#16100c', '#3a2414', '#6b4a2b', '#b8894a', '#c9c4bd', '#8a2a1e'],
  tc: ['#1b2a4f', '#222222', '#8a2b2b', '#4a5f3c', '#d9d6cf', '#5a4a7a', '#c9822b'],
  bc: ['#14161a', '#2c3e5c', '#7b8ea8', '#3b3a36', '#6b5a45'],
  sc: ['#8c8c8c', '#f0f0f0', '#222222', '#6b4a2b'],
};
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : d);
const num = (v, d, a = 0, b = 1) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v * 100) / 100)) : d);
const pick = (v, list, d) => (list.some((x) => x[0] === v) ? v : d);

export function sanitize(s = {}) {
  return {
    hair: pick(s.hair, HAIR, 'Court'), hc: hex(s.hc, '#3a2414'),
    top: pick(s.top, TOPS, 'Hoodie'), tc: hex(s.tc, '#1b2a4f'),
    bot: pick(s.bot, BOTTOMS, 'Jean'), bc: hex(s.bc, '#14161a'), sc: hex(s.sc, '#8c8c8c'),
    gl: s.gl ? 1 : 0, bag: pick(s.bag, BAGS, ''),
    fe: num(s.fe, 0), mi: num(s.mi, 0), co: num(s.co, 0), vl: num(s.vl, 0), vr: num(s.vr, 0), ma: num(s.ma, 0), ne: num(s.ne, 0),
    h: num(s.h, 0.5), tone: num(s.tone, 0.25),
  };
}
export const defaultSkin = () => sanitize({});
export const PRESETS = [
  ['Hoodie marine', { hair: 'Court', hc: '#3a2414', top: 'Hoodie', tc: '#1b2a4f', bot: 'Jean', bc: '#14161a', sc: '#8c8c8c', bag: 'Sacoche', mi: 0.5, h: 0.55 }],
  ['Cheveux longs', { hair: 'Long', hc: '#6b4a2b', top: 'Tee', tc: '#d9d6cf', bot: 'Jean', bc: '#2c3e5c', sc: '#f0f0f0', fe: 1, h: 0.3, tone: 0.1 }],
  ['Lunettes', { hair: 'Boucle', hc: '#16100c', top: 'Tee', tc: '#4a5f3c', bot: 'Jean', bc: '#3b3a36', sc: '#222222', gl: 1, co: 0.3, vr: 0.4, tone: 0.6, h: 0.5 }],
  ['Sac à dos', { hair: 'Court', hc: '#b8894a', top: 'Hoodie', tc: '#8a2b2b', bot: 'PantLarge', bc: '#6b5a45', sc: '#f0f0f0', bag: 'SacADos', co: 0.5, h: 0.7 }],
  ['Veste + large', { hair: 'Queue', hc: '#16100c', top: 'Veste', tc: '#4a5f3c', bot: 'PantLarge', bc: '#7b8ea8', sc: '#f0f0f0', fe: 0.8, h: 0.35, tone: 0.45 }],
  ['Tout en noir', { hair: 'Court', hc: '#16100c', top: 'Hoodie', tc: '#222222', bot: 'Jean', bc: '#14161a', sc: '#222222', mi: 0.7, vl: 0.5, h: 0.8, tone: 0.2 }],
].map(([name, s]) => ({ name, skin: sanitize(s) }));
export function randomSkin() {
  const r = (a) => a[Math.floor(Math.random() * a.length)];
  const fem = Math.random() < 0.45;
  return sanitize({ hair: r(HAIR)[0], hc: r(SWATCH.hc), top: r(TOPS)[0], tc: r(SWATCH.tc), bot: r(BOTTOMS)[0], bc: r(SWATCH.bc), sc: r(SWATCH.sc), gl: Math.random() < 0.3, bag: r(BAGS)[0],
    fe: fem ? 0.7 + Math.random() * 0.3 : 0, mi: Math.random() < 0.4 ? Math.random() : 0, co: Math.random() < 0.3 ? Math.random() : 0, vl: Math.random(), vr: Math.random(), ma: Math.random(), ne: Math.random(), h: Math.random(), tone: Math.random() });
}
export function parseSkin(str) { try { return sanitize(typeof str === 'string' ? JSON.parse(str) : str); } catch { return defaultSkin(); } }
export const serializeSkin = (s) => JSON.stringify(sanitize(s));
export function loadSkin() { try { const v = localStorage.getItem('lg_skin'); return v ? parseSkin(v) : PRESETS[0].skin; } catch { return PRESETS[0].skin; } }
export function saveSkin(s) { try { localStorage.setItem('lg_skin', serializeSkin(s)); } catch { /* stockage indisponible */ } }

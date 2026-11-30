// Code du menu caché : on ne garde que son empreinte (FNV-1a 32 bits) et sa longueur, jamais le code en clair.
// Partagé par le client (ouverture du menu) et le serveur (il vérifie le code avant de donner quoi que ce soit).
export const SECRET_LEN = 15;
const PRINT = 0x2aeb69ee;
export const fnv = (s) => { let x = 0x811c9dc5; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 0x01000193) >>> 0; } return x; };
export const isSecret = (s) => typeof s === 'string' && s.length === SECRET_LEN && fnv(s) === PRINT;

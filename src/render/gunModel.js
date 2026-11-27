// Modèles 3D des armes (tous sous licence CC0), intégrés au build en data URI, chargés une fois puis clonés.
//  - Pistolet : « cc0 glock » par vladqc — https://vladqc.itch.io/glock
//  - M4A1, fusil à pompe, grenade, C4 : « Free CC0 Guns & Explosives Pack » par 3dmodelscc0
//    — https://3dmodelscc0.itch.io/free-cc0-guns-explosives-pack (convertis FBX -> GLB, textures réduites en 1024/512 px)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glockUrl from '../assets/models/glock.glb?url';
import m4Url from '../assets/models/m4a1.glb?url';
import shotgunUrl from '../assets/models/shotgun.glb?url';
import grenadeUrl from '../assets/models/grenade.glb?url';
import c4Url from '../assets/models/c4.glb?url';

// --- Glock : repère natif +Z = avant, unités Blender (~3,9 de long) ---
export const GUN_SCALE = 0.0475; // ~18 cm de long, comme une vraie Glock 17
export const GUN_OFFSET = 0.06; // recule l'arme pour que la poignée tombe dans la main (repère +X avant)
const SLIDE_NODES = new Set(['slider', 'slide.002', 'rearsight', 'frontsight']);

// --- pack CC0 : repère natif -Z = avant (bouche), +Y haut, centimètres ---
export const PACK = {
  rifle: { url: m4Url, scale: 0.01 }, // M4A1 : 86 cm
  shotgun: { url: shotgunUrl, scale: 0.009 }, // fusil à pompe : ~1,1 m
  grenade: { url: grenadeUrl, scale: 0.01 },
  c4: { url: c4Url, scale: 0.01 },
};

const templates = {};
let template = null; // Glock

/** Matériaux d'origine de la Glock trop noirs pour une scène de nuit : polymère gris anthracite, acier bronzé. */
function tune(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    const m = o.material;
    switch (m.name) {
      case 'PLASTIC': m.color.setRGB(0.06, 0.06, 0.065); m.roughness = 0.62; m.metalness = 0; break;
      case 'plastic trim': m.color.setRGB(0.07, 0.07, 0.075); m.roughness = 0.55; break;
      case 'slider metal': m.color.setRGB(0.16, 0.16, 0.17); m.metalness = 0.8; m.roughness = 0.32; break;
      case 'barrel': m.color.setRGB(0.12, 0.11, 0.1); m.metalness = 0.9; m.roughness = 0.28; break;
      case 'trou': m.color.setRGB(0, 0, 0); m.roughness = 1; break;
      default: // points des organes de visée : légèrement luminescents
        m.color.setRGB(0.85, 0.85, 0.8); m.emissive = new THREE.Color(0x3a5a40); m.emissiveIntensity = 0.6;
    }
  });
}

const loader = new GLTFLoader();
const warn = (what) => (e) => { console.warn(`Modèle ${what} indisponible, repli procédural`, e); return null; };

export const gunReady = loader.loadAsync(glockUrl)
  .then((gltf) => { template = gltf.scene; tune(template); return template; })
  .catch(warn('pistolet'));

/** Tous les modèles prêts (pistolet + pack). */
export const modelsReady = Promise.all([
  gunReady,
  ...Object.entries(PACK).map(([k, d]) => loader.loadAsync(d.url)
    .then((g) => { g.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; }); templates[k] = g.scene; return g.scene; })
    .catch(warn(k))),
]);

export function hasGunModel() { return !!template; }
export function hasModel(k) { return !!templates[k]; }

/** Clone d'un modèle du pack, à l'échelle en mètres, bouche vers -Z. null tant qu'il n'est pas chargé. */
export function makeModel(k) {
  const t = templates[k];
  if (!t) return null;
  const g = new THREE.Group(), m = t.clone(true);
  m.scale.setScalar(PACK[k].scale);
  g.add(m);
  g.userData.model = m;
  return g;
}

/** Place un clone (ou une partie) de la Glock dans le repère "pistolet" du jeu : +X avant, +Y haut, en mètres. */
function fit(obj) {
  const c = new THREE.Group();
  c.rotation.y = Math.PI / 2; // +Z natif -> +X
  c.scale.setScalar(GUN_SCALE);
  c.position.x = GUN_OFFSET;
  c.add(obj);
  return c;
}

/**
 * Deux groupes dans le repère "pistolet" : la carcasse (fixe) et la culasse (qui recule au tir).
 * Retourne null tant que le modèle n'est pas chargé.
 */
export function makeGunParts() {
  if (!template) return null;
  const frame = template.clone(true), slide = new THREE.Group();
  for (const name of SLIDE_NODES) {
    const n = frame.getObjectByName(name);
    if (n) slide.add(n); // déplacé (pas copié) : il n'est plus dans la carcasse
  }
  return { frame: fit(frame), slide: fit(slide) };
}

/** Le pistolet entier (objet à ramasser au sol). */
export function makeGunProp() {
  if (!template) return null;
  return fit(template.clone(true));
}

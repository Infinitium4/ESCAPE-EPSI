// Modèles 3D créés dans Blender (models/*.glb), intégrés en base64 dans le build (un seul fichier HTML).
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import gardienneUrl from '../assets/gardienne_nonne.glb?inline';
import etudiantsUrl from '../assets/etudiants.glb?inline';

export const models = { gardienne: null, gardienneAnims: [], soldat: null, etudiants: null, etudiantsAnims: [] };
const loader = new GLTFLoader();
const load = (url, full) => new Promise((res) => loader.load(url, (g) => res(full ? g : g.scene), undefined, (e) => { console.warn('modèle non chargé', e); res(null); }));
export const modelsReady = Promise.all([
  load(gardienneUrl, true).then((g) => { if (g) { models.gardienne = g.scene; models.gardienneAnims = g.animations; } }),
  load(etudiantsUrl, true).then((g) => { if (g) { models.etudiants = g.scene; models.etudiantsAnims = g.animations; } }),
]);
export function shadows(root) { root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } }); }

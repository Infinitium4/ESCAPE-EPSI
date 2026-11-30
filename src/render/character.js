// Personnage d'un joueur : élève 3D réaliste (Blender, squelette + animations partagés) habillé selon son apparence (src/sim/skins.js).
// Repli automatique sur le personnage simple (character_basic.js) tant que le modèle n'est pas chargé.
// Pieds en y = 0, regard vers -Z. Retourne { root, body, head, skin, rigged, update(dt, état), play(nom) }.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import etudiantsUrl from '../assets/etudiants_v2.glb?inline';
import { normSkin } from '../sim/skins.js';
import { buildBasicCharacter, addHeadgear } from './character_basic.js';

export const studentModel = { scene: null, anims: [] };
/** Résolue quand le modèle est chargé (les écrans qui affichent un personnage se reconstruisent à ce moment). */
export const studentsReady = new Promise((res) => {
  new GLTFLoader().load(etudiantsUrl, (g) => { studentModel.scene = g.scene; studentModel.anims = g.animations; res(true); },
    undefined, (e) => { console.warn('modèle des élèves non chargé', e); res(false); });
});

const HS = [0.93, 1, 1.07];
// options de l'atelier -> pièces du modèle
const HAIR = ['', 'CheveuxCourt', 'CheveuxBoucle', 'CheveuxLong', 'CheveuxQueue', 'CheveuxQueue', 'CheveuxCourt', 'CheveuxBoucle', ''];
const TOP = ['Tee', 'Hoodie', 'Veste', 'Veste', 'Tee', 'Veste'];
const LEGS = ['Jean', 'PantLarge', 'Short', 'Jupe'];
const BAG = ['', 'SacADos', 'Sacoche'];
const ALL = ['CheveuxCourt', 'CheveuxLong', 'CheveuxQueue', 'CheveuxBoucle', 'Hoodie', 'Tee', 'Veste', 'Jean', 'PantLarge', 'Short', 'Jupe', 'SacADos', 'Sacoche', 'Lunettes', 'Telephone'];
const MORPH = ['Mince', 'Costaud', 'Feminin', 'Visage_long', 'Visage_rond', 'Machoire', 'Nez'];
const REF_TONE = new THREE.Color(0xe6bb9a);
const ONCE = new Set(['Fall', 'Startle']);

export function buildCharacter(skin) {
  if (!studentModel.scene) return buildBasicCharacter(skin);
  const s = normSkin(skin);
  const mats = [];
  const model = SkeletonUtils.clone(studentModel.scene);
  const meshes = {};
  model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.material = o.material.clone(); mats.push(o.material); meshes[o.name] = o; } });
  const show = (n, on) => { if (meshes[n]) meshes[n].visible = on; };
  for (const n of ALL) show(n, false);

  const covered = [1, 2, 3, 4, 5].includes(s.hat);
  const hair = HAIR[s.hair];
  if (hair && (!covered || s.hair === 7)) show(hair, true);
  show(TOP[s.top], true); if (TOP[s.top] === 'Veste') show('Tee', true);
  show(LEGS[s.legs], true);
  if (BAG[s.bag]) show(BAG[s.bag], true);
  show('Lunettes', s.face === 1);

  const col = (n, c) => { if (meshes[n]) meshes[n].material.color.set(c); };
  for (const n of ['CheveuxCourt', 'CheveuxLong', 'CheveuxQueue', 'CheveuxBoucle']) col(n, s.hairColor);
  const top = TOP[s.top];
  col(top, s.topColor); col('Tee', top === 'Veste' ? s.top2Color : s.topColor);
  col(LEGS[s.legs], s.legsColor); col('Baskets', s.shoes); if (BAG[s.bag]) col(BAG[s.bag], s.bagColor);
  if (meshes.Sourcils) meshes.Sourcils.material.color.set(s.hairColor).multiplyScalar(0.6);
  // teint : rapport entre la couleur choisie et la teinte de référence de la texture de peau
  const t = new THREE.Color(s.tone);
  if (meshes.Peau) meshes.Peau.material.color.setRGB(Math.min(1.15, t.r / REF_TONE.r), Math.min(1.15, t.g / REF_TONE.g), Math.min(1.15, t.b / REF_TONE.b));
  // carrure : morphs (Mince / Costaud) ; le modèle est déjà de morphologie moyenne
  for (const m of Object.values(meshes)) {
    const d = m.morphTargetDictionary; if (!d) continue;
    if (s.build === 0 && d.Mince !== undefined) m.morphTargetInfluences[d.Mince] = 1;
    if (s.build === 2 && d.Costaud !== undefined) m.morphTargetInfluences[d.Costaud] = 1;
  }
  model.scale.setScalar(HS[s.height]);

  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  root.add(body); body.add(model);

  // barbe, couvre-chef et masques : attachés à l'os de la tête pour suivre les animations
  const bone = model.getObjectByName('head');
  if (bone) {
    model.updateMatrixWorld(true);
    const hw = new THREE.Vector3(), q = new THREE.Quaternion(); bone.getWorldPosition(hw); bone.getWorldQuaternion(q);
    const qi = q.clone().invert();
    const g = new THREE.Group(); g.quaternion.copy(qi);
    g.position.copy(new THREE.Vector3(0, 1.665 * HS[s.height], -0.025).sub(hw).applyQuaternion(qi));
    g.scale.setScalar(0.82);
    bone.add(g);
    const std = (color, roughness = 0.85, extra = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra }); mats.push(m); return m; };
    const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };
    addHeadgear(g, { ...s, face: s.face === 1 ? 0 : s.face }, { std, mesh, hairM: std(s.hairColor, 0.95), hatM: std(s.hatColor, 0.8), top2M: std(s.top2Color), mats });
  }

  // animations
  const mixer = new THREE.AnimationMixer(model), actions = {};
  for (const c of studentModel.anims) actions[c.name] = mixer.clipAction(c);
  const C = { root, body, head, skin: s, rigged: true, mixer, cur: null, idleT: 3 };
  C.play = (name, fade = 0.25, speed = 1) => {
    const a = actions[name]; if (!a) return;
    a.timeScale = speed;
    if (C.cur === a) return;
    a.reset(); a.setLoop(ONCE.has(name) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = true;
    a.enabled = true; a.setEffectiveWeight(1); a.fadeIn(fade).play();
    if (C.cur) C.cur.fadeOut(fade);
    C.cur = a; C.curName = name; show('Telephone', name === 'WalkPhone');
  };
  /** st : { speed, crouching, sprinting, down, fear } */
  C.update = (dt, st = {}) => {
    let n = 'Idle', sp = 1;
    if (st.down) n = 'Fall';
    else if (st.crouching) { n = 'Crouch'; sp = (st.speed || 0) > 0.3 ? Math.min(1.6, st.speed / 0.9) : 0.001; }
    else if (st.sprinting && (st.speed || 0) > 1.5) { n = st.fear ? 'PanicRun' : 'Run'; sp = Math.max(0.8, st.speed / 4.2); }
    else if ((st.speed || 0) > 0.3) { n = 'Walk'; sp = Math.min(2, Math.max(0.6, st.speed / 1.6)); }
    else if (st.fear) n = 'Fear';
    else {
      C.idleT -= dt;
      if (C.idleT < 0) { C.idleT = 5 + Math.random() * 5; C.fidget = Math.random() < 0.5 ? 'HeadTurn' : 'LookAround'; C.fidgetT = 3; }
      if (C.fidgetT > 0) { C.fidgetT -= dt; n = C.fidget; }
    }
    C.play(n, 0.25, sp); mixer.update(dt);
  };
  C.play('Idle', 0);
  root.userData.dispose = () => { mixer.stopAllAction(); for (const m of mats) { m.dispose(); } };
  return C;
}

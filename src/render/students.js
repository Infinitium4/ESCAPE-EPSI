// Élève jouable : un seul glb (squelette + animations partagés), apparence pilotée par une config (skin.js).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { models } from './models.js';
import { sanitize } from './skin.js';

const MORPH = { fe: 'Feminin', mi: 'Mince', co: 'Costaud', vl: 'Visage_long', vr: 'Visage_rond', ma: 'Machoire', ne: 'Nez' };
const ALL_HAIR = ['CheveuxCourt', 'CheveuxLong', 'CheveuxQueue', 'CheveuxBoucle'];
export const ANIMS = ['Idle', 'Walk', 'Run', 'Crouch', 'Fear', 'Startle', 'PanicRun', 'Fall', 'HeadTurn', 'LookAround', 'Talk', 'SitChair', 'WallLean', 'WalkPhone'];
const ONCE = new Set(['Fall', 'Startle']);

export function studentsReady() { return !!models.etudiants; }

export function makeStudent(skin) {
  const root = SkeletonUtils.clone(models.etudiants);
  const meshes = {};
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false; o.castShadow = true;
    o.material = o.material.clone(); meshes[o.name] = o;
  });
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const c of models.etudiantsAnims) actions[c.name] = mixer.clipAction(c);
  const S = { root, mixer, actions, cur: null, skin: null, idleT: 4, fp: false };

  S.setSkin = (raw) => {
    const s = sanitize(raw); S.skin = s;
    const vis = (n, on) => { if (meshes[n]) meshes[n].visible = on; };
    ALL_HAIR.forEach((n) => vis(n, n === 'Cheveux' + s.hair));
    vis('Hoodie', s.top === 'Hoodie'); vis('Tee', s.top === 'Tee' || s.top === 'Veste'); vis('Veste', s.top === 'Veste');
    vis('Jean', s.bot === 'Jean'); vis('PantLarge', s.bot === 'PantLarge');
    vis('Lunettes', !!s.gl); vis('SacADos', s.bag === 'SacADos'); vis('Sacoche', s.bag === 'Sacoche'); vis('Telephone', false);
    const col = (n, c) => { if (meshes[n]) meshes[n].material.color.set(c); };
    ALL_HAIR.forEach((n) => col(n, s.hc)); col('Hoodie', s.tc); col('Veste', s.tc); col('Jean', s.bc); col('PantLarge', s.bc); col('Baskets', s.sc);
    col('Tee', s.top === 'Veste' ? '#d9d6cf' : s.tc);
    // teint : du clair au foncé (multiplie la texture de peau)
    if (meshes.Peau) meshes.Peau.material.color.setRGB(1 - 0.58 * s.tone, 1 - 0.7 * s.tone, 1 - 0.78 * s.tone);
    for (const m of Object.values(meshes)) {
      const d = m.morphTargetDictionary; if (!d) continue;
      for (const k in MORPH) { const i = d[MORPH[k]]; if (i !== undefined) m.morphTargetInfluences[i] = s[k]; }
    }
    if (S.fp) for (const n of [...ALL_HAIR, 'Yeux', 'Sourcils', 'Lunettes']) if (meshes[n]) meshes[n].visible = false;
    S.height = 0.93 + 0.14 * s.h; root.scale.setScalar(S.height);
  };
  S.setPhone = (on) => { if (meshes.Telephone) meshes.Telephone.visible = on; };
  S.play = (name, fade = 0.25, speed = 1) => {
    const a = actions[name]; if (!a) return;
    a.timeScale = speed;
    if (S.cur === a) return;
    a.reset(); a.setLoop(ONCE.has(name) ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = true;
    a.enabled = true; a.setEffectiveWeight(1); a.fadeIn(fade).play();
    if (S.cur) S.cur.fadeOut(fade);
    S.cur = a; S.curName = name; S.setPhone(name === 'WalkPhone');
  };
  /** st : { speed, crouching, sprinting, down, fear } */
  S.update = (dt, st) => {
    let n = 'Idle', sp = 1;
    if (st.down) n = 'Fall';
    else if (st.crouching) { n = 'Crouch'; sp = st.speed > 0.3 ? Math.min(1.6, st.speed / 0.9) : 0.0; if (sp === 0) sp = 0.001; }
    else if (st.sprinting && st.speed > 1.5) { n = st.fear ? 'PanicRun' : 'Run'; sp = Math.max(0.8, st.speed / 4.2); }
    else if (st.speed > 0.3) { n = 'Walk'; sp = Math.min(2, Math.max(0.6, st.speed / 1.6)); }
    else if (st.fear) n = 'Fear';
    else {
      S.idleT -= dt;
      if (S.idleT < 0) { S.idleT = 5 + Math.random() * 5; S.fidget = Math.random() < 0.5 ? 'HeadTurn' : 'LookAround'; S.fidgetT = 3; }
      if (S.fidgetT > 0) { S.fidgetT -= dt; n = S.fidget; }
    }
    S.play(n, 0.25, sp);
    mixer.update(dt);
  };
  S.setSkin(skin);
  S.play('Idle', 0);
  return S;
}

// Toutes les valeurs d'équilibrage au même endroit (pas de "magic numbers" dans la logique).
export const CFG = {
  player: {
    radius: 0.35,
    walk: 2.6,
    sprint: 4.6,
    crouch: 1.3,
    accel: 14,
    eye: 1.65,
    eyeCrouch: 1.05,
    stamina: { max: 100, drain: 24, regen: 15, regenDelay: 1.0, minToSprint: 20 },
    stepDist: { walk: 1.6, sprint: 2.1, crouch: 1.2 },
    interactRange: 2.4,
    startBottles: 2,
    startBatteries: 1,
  },
  // Rayon (en mètres) dans lequel un son peut être entendu par l'ennemie.
  noise: {
    walk: 5.5,
    sprint: 11,
    crouch: 2.2,
    doorOpen: 5,
    doorClose: 8,
    unlock: 8,
    bottle: 17,
    wardrobe: 3,
    locked: 3,
    throwSelf: 1.5,
  },
  enemy: {
    radius: 0.38,
    patrol: 1.7,
    investigate: 2.3,
    search: 2.0,
    chase: 3.6,
    vision: 13, // mètres
    fov: (105 * Math.PI) / 180,
    crouchVisMul: 0.6,
    darkVisMul: 0.7, // lampe éteinte = plus difficile à repérer
    senseRadius: 1.8, // elle te "sent" à très courte portée
    react: { min: 0.3, max: 1.3 }, // secondes pour te repérer (proche -> loin)
    suspicionDecay: 0.5,
    loseTime: 3.5,
    wallMuffle: 0.55, // chaque mur traversé réduit la portée sonore
    captureDist: 1.05,
    checkHideChance: 0.35,
    turnRate: 6,
    wardrobeOpenTime: 1.0,
    doorPause: 0.7, // temps qu'elle perd à ouvrir une porte fermée (fermer derrière soi sert à quelque chose)
    lightRange: 22, // elle repère le faisceau de ta lampe braqué sur elle jusqu'à cette distance
    lightCone: 0.42, // demi-angle (rad) du faisceau
    lightNotice: 2.2, // secondes de faisceau pour passer "méfiante"
    lightCap: 0.85, // le faisceau seul ne déclenche jamais la poursuite
    // points de vie : trop de balles d'un coup -> elle hurle, s'enfuit loin des joueurs et se régénère avant de revenir
    hp: 100,
    fleeSpeed: 4.2,
    regen: 9, // PV/s une fois à l'abri
    passiveRegen: 2.5, // PV/s le reste du temps, 6 s après la dernière blessure
    passiveDelay: 6,
    bleedBelow: 0.6, // sous 60 % de PV elle laisse une traînée de sang
  },
  // Retenir son souffle dans un casier (Espace)
  breath: { max: 6, regen: 0.6, gaspNoise: 6, gaspLock: 2.5, breatheNoise: 2.4, breatheEvery: 1.3, breatheNear: 5 },
  // Montée en tension : chaque étape franchie (courant, clé, porte) la rend plus dangereuse
  rage: { chase: 0.04, hearing: 0.08, vision: 0.04, finaleDelay: 6 },
  bottle: { range: 10, speed: 14 },
  flashlight: { drain: 1 / 170, low: 0.2, batteryGain: 0.65, range: 20 }, // une pile dure ~2 min 50 de lampe allumée ; portée max 20 m (moins quand la pile faiblit)
  items: { maxBottles: 5, maxBatteries: 3, maxMedkits: 2 },
  revive: { time: 3, reach: 2.2, hp: 1 },
  // mode imposteur (coop 3+) : un joueur tiré au sort empêche les autres de sortir. La Gardienne l'ignore.
  impostor: {
    minPlayers: 3,
    lureCooldown: 40, lureRange: 16, // appât : un bruit qu'elle seule entend, là où il vise
    trapCooldown: 45, maxTraps: 2, trapNoise: 40, trapLock: 5, // casier piégé : claque, bloque la porte, l'attire
    // témoin : un survivant debout qui le regarde (cône ±50°, ligne de vue). Dans le noir, il faut être tout près.
    witnessRange: 11, witnessDark: 4, witnessCone: 0.87,
  },
  gun: { range: 30, noise: 38, stun: 3.5, immune: 9, cooldown: 0.45, ammoMax: 24, pack: 6, radius: 0.5 },
  // true : tout l'arsenal est posé autour du point de départ (pratique pour tester) ; false : caché dans les étages 1 à 3
  startArsenal: false,
  // Arsenal. L'ennemie ne meurt jamais : les armes l'étourdissent (puis immunité courte), et chaque tir s'entend de loin.
  //  ammo = clé d'inventaire ; max/pack = munitions portées / par boîte ; stun = secondes d'étourdissement
  weapons: {
    pistol: { slot: 1, name: 'Pistolet', ammo: 'ammo', max: 24, pack: 6, cooldown: 0.45, range: 30, radius: 0.5, stun: 3.5, noise: 38, dmg: 14 },
    shotgun: { slot: 2, name: 'Fusil à pompe', ammo: 'shells', max: 12, pack: 4, cooldown: 1.0, range: 13, pellets: 8, spread: 0.11, radius: 0.45, stun: 5.5, fullHits: 3, noise: 46, dmg: 6 }, // dmg par plomb
    rifle: { slot: 3, name: 'M4', ammo: 'rifle', max: 90, pack: 30, cooldown: 0.095, range: 35, radius: 0.4, spread: 0.022, stun: 3, stagger: 0.2, staggerDecay: 0.5, noise: 40, auto: true, dmg: 6 },
    grenade: { slot: 4, name: 'Grenade', ammo: 'grenades', max: 3, pack: 1, cooldown: 1.1, throwRange: 13, speed: 11, fuse: 2.3, blast: 5.5, stun: 7, lethal: 2.6, noise: 60, dmg: 55 },
    c4: { slot: 5, name: 'C4', ammo: 'c4', max: 2, pack: 1, cooldown: 0.6, blast: 6.5, stun: 8, lethal: 3, noise: 70, dmg: 75 },
  },
  quest: { fuses: 2, powerNoise: 40 },
  // directeur d'événements : quelque chose se passe dans l'école à intervalles irréguliers
  events: { first: 45, min: 55, max: 95, alarm: 22, alarmHearing: 0.35 },
};

// Presets de difficulté : multiplicateurs appliqués à l'ennemie.
export const DIFFICULTY = {
  facile: { vision: 0.75, hearing: 0.75, chase: 0.85, lose: 0.7 },
  normal: { vision: 0.9, hearing: 0.9, chase: 0.93, lose: 0.85 },
  cauchemar: { vision: 1.2, hearing: 1.25, chase: 1.05, lose: 1.3 },
};

// Variantes de l'ennemie : une par nuit. mul = multiplicateurs (vision, hearing, chase, lose, speed = ronde/enquête/fouille).
//  blind : elle ne voit qu'à cette distance (tout autour d'elle), la lampe ne la gêne pas.
//  blink : elle disparaît et réapparaît près d'un joueur, hors de sa vue ; un faisceau braqué sur elle la fait s'évanouir.
export const VARIANTS = {
  gardienne: { name: 'La Gardienne', tag: 'La surveillante. Elle voit, elle entend, elle fouille les casiers.', mul: {} },
  coureuse: { name: 'La Coureuse', tag: 'Elle court — bien plus vite que toi à pied. Mais elle voit moins loin et abandonne plus tôt. Casse la ligne de vue.',
    mul: { chase: 1.24, speed: 1.15, vision: 0.85, lose: 0.55 } },
  aveugle: { name: "L'Aveugle", tag: 'Les yeux cousus. Elle ne voit rien… et entend tout. Accroupis-toi, ne cours jamais.',
    mul: { hearing: 1.7, chase: 0.95 }, blind: 3.2 },
  revenante: { name: 'La Revenante', tag: 'Elle disparaît et réapparaît là où tu ne regardes pas. Braque ta lampe sur elle : elle s\'évanouit.',
    mul: { chase: 0.88, speed: 0.9 }, away: 0.6, blink: { every: [20, 38], min: 9, max: 18, lightTime: 1.1, lightRange: 14 } },
};

// Objectifs supplémentaires : 2 tirés au hasard chaque nuit (3 en cauchemar). Tous doivent être faits avant d'ouvrir la porte.
//  item = objet à ramasser (n exemplaires) ; where = 'upper' (jamais au rez-de-chaussée) ou 'any'
//  noise = bruit fait en ramassant (elle l'entend) ; rage = elle s'énerve quand l'objectif est rempli
export const OBJECTIVES = {
  badge: { title: 'Récupérer le badge de la surveillante', item: 'badge', n: 1, where: 'upper', hint: 'Sans son badge, la porte refuse de s\'ouvrir. Il est dans les étages.' },
  code: { title: "Reconstituer le code de l'alarme", item: 'code', n: 3, where: 'any', hint: 'Trois bouts de papier griffonnés : sans le code, l\'alarme de la porte se déclenche.' },
  relay: { title: 'Réarmer le relais de secours', item: 'relay', n: 1, where: 'any', noise: 30, hint: 'Le relais claque très fort quand on le réarme : elle va l\'entendre.' },
  photos: { title: 'Retrouver ses 3 photos', item: 'photo', n: 3, where: 'any', noise: 13, rage: true, hint: 'Elle sent qu\'on touche à ses photos… et elle n\'aime pas ça.' },
};
export const DOOR_NEEDS = { badge: 'le badge de la surveillante', code: "le code de l'alarme", relay: 'le relais de secours réarmé', photos: 'ses photos' };

/** Tirage d'une nuit (hors graine partagée : le serveur l'envoie tel quel aux clients). */
export function rollNight(rnd = Math.random, difficulty = 'normal', variant = 'hasard') {
  const keys = Object.keys(VARIANTS);
  const v = VARIANTS[variant] ? variant : keys[Math.floor(rnd() * keys.length)];
  const pool = Object.keys(OBJECTIVES), out = [];
  const n = difficulty === 'cauchemar' ? 3 : difficulty === 'facile' ? 1 : 2;
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return { variant: v, objectives: out };
}

// Petit PRNG déterministe (utile pour les tests).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

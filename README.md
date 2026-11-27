# La Gardienne — horreur first-person (navigateur)

Jouer : ouvrir `la-gardienne.html` (double-clic) — ou, depuis le projet : `npm install && npm run dev`.

Commandes : WASD déplacement · Maj courir · C accroupi · E interagir · F lampe · G lancer une bouteille · F3 debug · Échap pause.

Architecture
- `src/sim/` : logique pure, testable sans navigateur (niveau ASCII, A*, vue/ouïe, IA de l'ennemie, cachettes, progression)
- `src/render/` : Three.js (scène, textures procédurales, ennemie), audio WebAudio procédural
- `src/main.js` : boucle, entrées, HUD
- `test/` : `npm test` (13 tests : anti-softlock, IA, sons, cachettes, parcours complet)

Équilibrage : tout est dans `src/sim/config.js`. Le niveau se modifie dans `src/sim/level.js` (carte ASCII).

## Campus EPSI Nantes (4 niveaux)
- Plan simplifié inspiré des plans d'évacuation (niveaux 0 à 3), généré par `tools/gen_maps.py` → `src/sim/maps.js`.
- Clé cachée dans un des étages 1–3 ; la porte d'entrée est au rez-de-chaussée (hall). Deux cages d'escalier (ouest et est) avec de vraies volées : on les monte à pied, la caméra monte avec toi.
- L'ennemie te suit dans les escaliers si elle te poursuit, et finit par rejoindre ton étage toute seule.
- Fresques = créations originales (pas les vraies fresques de l'école).

## Coop 2-4 joueurs, quêtes, objets (v3)

**Solo** : double-clic sur `la-gardienne.html`.

**Coop** (un joueur héberge sur son PC) :
```
npm install          # une seule fois (installe three, vite, ws)
npm run play         # build + serveur  (ou: npm run build puis npm run server)
```
Le serveur affiche les adresses à donner aux amis (`http://<ip>:3000`). Même Wi-Fi / Tailscale : direct. Sinon : `ngrok http 3000`.
Chacun ouvre l'adresse, met son prénom, « Rejoindre / créer un salon » ; le premier arrivé (hôte) lance la partie.
Le serveur fait tourner l'ennemie, les objets et les quêtes ; les clients envoient leur position (30 Hz) et reçoivent l'état (20 Hz).

**Quêtes** : 3 fusibles (étages) → baie de brassage du hall (le bruit attire l'ennemie) → clé de l'entrée → porte → sortie.
Optionnel : 3 clés USB (BDE, Mydil, Studio TV) → +2 piles et une trousse pour chacun.
**Objets** : fusible, clé USB, pile (R, la lampe dure ~200 s), bouteille (G), trousse de secours (te sauve une fois + elle est sonnée).
**Coop** : attrapé sans trousse = à terre ; un ami te relève en maintenant E 3 s. Tous à terre = perdu ; au moins un dehors à la fin = gagné.
**Son** : réverbération de couloir, murs/étages qui étouffent les sons (pas au plafond, portes lointaines), nappe de tension, bruits d'ambiance aléatoires, sons d'objets.

**Pistolet** : à trouver dans l'école (+ boîtes de munitions). Clic gauche = tir. Touchée, la Gardienne est étourdie ~3,5 s (pas tuée, et plus de tir en rafale pendant ~9 s) puis fonce sur toi : le coup s'entend de très loin. Tirer sur un ami le met à terre.

Tests : `npm test` (sim + réseau à 2 clients).

# La Gardienne — horreur first-person (navigateur)

Jouer : ouvrir `la-gardienne.html` (double-clic) — ou, depuis le projet : `npm install && npm run dev`.

Commandes : WASD déplacement · Maj courir · C accroupi · E interagir · F lampe · G lancer une bouteille · F3 debug · Échap pause.

Architecture
- `src/sim/` : logique pure, testable sans navigateur (niveau ASCII, A*, vue/ouïe, IA de l'ennemie, cachettes, progression)
- `src/render/` : Three.js (scène, textures procédurales, ennemie), audio WebAudio procédural
- `src/main.js` : boucle, entrées, HUD
- `test/` : `npm test` (13 tests : anti-softlock, IA, sons, cachettes, parcours complet)

Équilibrage : tout est dans `src/sim/config.js`. Le niveau se modifie dans `src/sim/level.js` (carte ASCII).

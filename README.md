# La Gardienne — horreur first-person (navigateur)

Jouer : ouvrir `la-gardienne.html` (double-clic) — ou, depuis le projet : `npm install && npm run dev`.

Commandes : WASD déplacement · Maj courir · C accroupi · E interagir · Espace retenir son souffle (casier) · F lampe · G lancer une bouteille · F3 debug · Échap pause.

Architecture
- `src/sim/` : logique pure, testable sans navigateur (niveau ASCII, A*, vue/ouïe, IA de l'ennemie, cachettes, progression)
- `src/render/` : Three.js (scène, textures procédurales, ennemie), audio WebAudio procédural
- `src/main.js` : boucle, entrées, HUD
- `test/` : `npm test` (anti-softlock, IA, sons, cachettes, coop, parcours complet)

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

**Quêtes** : 2 fusibles (étages) → baie de brassage du hall (le bruit attire l'ennemie) → clé de l'entrée → porte → sortie.
Optionnel : 3 clés USB (BDE, Mydil, Studio TV) → +2 piles et une trousse pour chacun.
**Objets** : fusible, clé USB, pile (R, la lampe dure ~200 s), bouteille (G), trousse de secours (te sauve une fois + elle est sonnée).
**Coop** : attrapé sans trousse = à terre (tu lâches la clé et tes fusibles, un ami peut les ramasser) ; un ami te relève en maintenant E 3 s. Un joueur qui se déconnecte reste à terre. Tous à terre = perdu ; au moins un dehors à la fin = gagné.
**Son** : réverbération de couloir, murs/étages qui étouffent les sons (pas au plafond, portes lointaines), nappe de tension, bruits d'ambiance aléatoires, sons d'objets.

**Armes** (à trouver dans l'école, munitions à part) — la Gardienne n'est jamais tuée, seulement étourdie, puis immunisée quelques secondes ; chaque tir s'entend de très loin et touche aussi tes amis.
| Touche | Arme | Effet |
|---|---|---|
| 1 | Pistolet | ~3,5 s d'étourdissement |
| 2 | Fusil à pompe | 8 plombs, courte portée, jusqu'à ~5,5 s ; très bruyant ; pompe entre deux tirs |
| 3 | M4 | automatique (maintenir le clic) ; plusieurs balles de suite pour l'étourdir |
| 4 | Grenade | lancée, explose ~2 s après : ~7 s dans le souffle ; met à terre les amis trop proches (un casier protège) |
| 5 | C4 | clic = poser, re-clic = faire sauter à distance (piège + bouteille) |

Molette = arme suivante. Les explosions ouvrent les portes proches.
Armes et munitions sont posées **à plat sur le sol**, n'importe où dans l'école (jamais près du départ), sans halo : on les trouve à la lampe.

**Blessures** : la Gardienne a 100 PV (pistolet 14, plomb 6, balle de M4 6, grenade 55, C4 75). Elle saigne (gerbes, éclaboussures au sol et aux murs) et, blessée, laisse une traînée de sang.
À 0 PV elle **hurle et s'enfuit** à l'autre bout de l'étage, se régénère à l'abri (~10 s), puis reprend la chasse. Elle ne meurt jamais.

**Traces** : chaque étage garde ses trous de balles, entailles de rafale dans le placo, brûlures de grenade (sol **et murs**) et taches de sang.
Un joueur à terre se vide dans une **flaque qui grandit** (plus vite et plus grande s'il est achevé) ; qui marche dedans laisse une dizaine d'**empreintes de sang** qui pâlissent.
**Fumée** : fumée de poudre à chaque tir (et le canon chaud fume après une rafale), nuage de placo aux impacts, fumée noire épaisse et petits feux qui couvent ~10 s après une explosion.

**Menu** : derrière le menu, un vrai couloir de l'école en 3D ; elle est au bout, et à chaque coupure de lumière elle est plus près (on entend sa berceuse, la souris fait tourner la tête). Sous-menus Multijoueur, Apparence, Options, Commandes, L'histoire ; « Menu principal » depuis la pause, la mort ou la victoire.

**Immersion** :
- **HUD discret** (option, activée par défaut) : objectif, inventaire, lampe, bruit et équipe s'effacent quand rien ne change ; **maintenir Tab** affiche tout (et la liste des quêtes).
- **10 notes** punaisées aux murs dans tout le bâtiment (E pour lire, E pour reposer — le jeu continue pendant la lecture) : l'histoire de la surveillante, et des conseils de survie.
- **Graffitis** peints aux murs (6 par étage, les mêmes pour tous les joueurs).
- **La berceuse** : pendant sa ronde, elle fredonne (son spatialisé, étouffé par les murs). On l'entend venir ; quand elle te voit, elle se tait.
- **Apparitions** : de temps en temps (~toutes les 2 à 4 min), une silhouette pâle au bout du couloir, du coin de l'œil… elle s'évanouit si on la fixe. Seul celui qui la voit la voit.
- La tête **penche** légèrement en pas chassé ; face à un mur tout proche, la lampe ne brûle plus l'image (adaptation de l'œil).

**Guidage** : une flèche en haut de l'écran pointe vers le prochain objectif (fusible, baie, clé, sortie — ou le coéquipier qui l'a) avec la distance ; si c'est à un autre étage, elle indique l'escalier à prendre.

**Événements** (toutes les ~1 min à 1 min 30, jamais deux fois le même d'affilée) :
| Événement | Effet |
|---|---|
| Casier de secours | pile + munitions + trousse apparaissent à quelques salles d'un joueur (étage et salle annoncés) |
| Indice | « un fusible est au Niveau 2, près de … » (ou la clé) |
| Fracas lointain | elle part à l'étage le plus éloigné de vous et y reste un moment |
| Alarme incendie | 22 s de sonnerie sur un étage : elle y court, et elle n'entend presque plus vos pas |
| Elle flaire quelqu'un | elle se dirige vers un survivant au hasard (lui seul est prévenu) |
| Les lampes grésillent | 6 s de lampes qui clignotent |

**Lampe** : une pile dure ~2 min 50 (6 piles dans l'école) ; la portée (20 m max) et l'intensité baissent avec la pile, et sous 15 % elle grésille.

**Atelier de personnage** (menu → Apparence) : aperçu 3D (glisser pour tourner, molette pour zoomer, zoom auto sur la tête), bouton « Au hasard ».
Peau (couleur libre), taille, carrure · 9 coiffures + couleur, barbes, 8 accessoires de visage (lunettes, masque blanc, masque à gaz, bandana, crâne, cache-œil…) ·
9 couvre-chefs + couleur · 6 hauts (t-shirt, sweat, veste, chemise, débardeur, blouse) avec 6 motifs (rayures, logo, numéro au choix, bandes, éclaboussures) et 2 couleurs ·
4 bas + chaussures · sac à dos / sacoche · couleur du faisceau de la lampe. Tout est validé par le serveur (couleurs, listes) ; gardé dans le navigateur.

**Mode imposteur** (case à cocher dans le salon, 3 joueurs minimum) : le serveur tire au sort un imposteur ; chacun ne connaît que son propre rôle (une petite ligne grise en bas de l'écran, même aspect pour tous).
Chacun se réveille **seul, ailleurs dans l'école** (étages différents, loin des autres et d'elle). Tout le monde peut ramasser des armes et tirer sur tout le monde.
- **Survivants** : chacun pour soi — tu gagnes si **tu** sors vivant.
- **Imposteur** : il doit empêcher tout le monde de sortir. Il ne peut pas passer la porte. Tant qu'il n'est **pas démasqué**, la Gardienne l'ignore.
  - Pas de couteau : il élimine **avec les armes** comme tout le monde. En mode imposteur, tirer sur un joueur **à terre l'achève** (plus relevable).
  - `B` **appât** (40 s) : un bruit qu'elle seule entend, là où il vise ; elle change d'étage s'il le faut.
  - `N` **piéger le casier** visé (45 s, 2 max) : le prochain survivant qui s'y cache reste coincé 5 s, la porte claque et elle vient l'ouvrir.
  - **Démasqué** s'il tire sur quelqu'un ou piège un casier sous les yeux d'un survivant (face à lui, ligne de vue, 11 m ; 4 m si les deux lampes sont éteintes) :
    tout le monde l'apprend, son nom passe en rouge et **la Gardienne le chasse aussi**. Son HUD indique en direct s'il est vu.
  Aucune information réseau ne révèle le tueur ; l'imposteur est révélé à la fin. Les survivants peuvent l'abattre (tir ami).

## Chaque nuit est différente (v4)

**Variantes** (Options → « Elle, cette nuit » ; au hasard par défaut, annoncée en début de partie) :
| Variante | Comportement | Comment survivre |
|---|---|---|
| La Gardienne | l'originale : vue, ouïe, fouille des casiers | — |
| La Coureuse | poursuite +24 %, ronde +15 %, hurle en démarrant ; voit moins loin et abandonne beaucoup plus vite | casser la ligne de vue, portes |
| L'Aveugle | yeux cousus : ne voit qu'à ~3 m (tout autour d'elle), la lampe ne la gêne pas ; ouïe ×1,7 | accroupi, jamais courir, bouteilles |
| La Revenante | disparaît et réapparaît à 9–18 m d'un joueur, hors de sa vue (toutes les 20–38 s) ; change d'étage plus souvent ; translucide | **braquer la lampe sur elle ~1 s** : elle s'évanouit loin de vous |

**Objectifs tirés au hasard** (1 en facile, 2 en normal, 3 en cauchemar), à faire avant que la porte accepte la clé :
badge de la surveillante (étages), code de l'alarme (3 fragments), relais de secours (très bruyant), ses 3 photos (chaque photo l'attire ; toutes = elle s'énerve).
Le guidage les indique ; le serveur tire la nuit et l'envoie aux clients (`rollNight` dans `src/sim/config.js`).

**Jumpscares** (option, activés par défaut ; seulement pour soi, jamais quand elle est à moins de 14 m ou en poursuite, ~1 toutes les 2-3 min) :
la lampe meurt puis elle se jette sur toi · une porte claque derrière toi · un casier s'ouvre tout seul · des pas qui courent dans ton dos puis plus rien · un chuchotement à l'oreille · trois coups contre la porte de ton casier.

## Héberger sur une VM

Ressources suffisantes : **1 vCPU, 512 Mo de RAM** (une partie à 4 ≈ 5 % CPU, ~40 Mo RAM, ~20 Ko/s par joueur).
Le serveur sert la page compressée (5,6 Mo → 2,1 Mo en brotli, revalidation 304 ensuite), compresse les WebSockets,
coupe les connexions mortes (ping 15 s), limite le débit de messages par client et s'arrête proprement (SIGTERM).

**Avec Docker (recommandé)** — sur la VM (Debian/Ubuntu) :
```
curl -fsSL https://get.docker.com | sh               # une seule fois
git clone <ton-dépôt> la-gardienne && cd la-gardienne   # ou scp -r du dossier
cp deploy/.env.example .env                            # puis remplir si besoin
docker compose up -d --build                           # → http://IP_DE_LA_VM:3000
```
Le build de l'image lance les tests et construit la page ; l'image finale ne contient que Node, `ws`, `server/` et `src/sim/`, et tourne sans root.

**HTTPS avec un nom de domaine** (enregistrement DNS A → IP de la VM, ports 80/443 ouverts) :
```
echo "DOMAIN=jeu.exemple.fr" >> .env
docker compose --profile https up -d --build           # → https://jeu.exemple.fr (certificat Let's Encrypt automatique)
```
Le jeu se connecte tout seul en `wss://` quand la page est servie en HTTPS.

**Salon privé** : `ACCESS_CODE=monsecret` dans `.env` ; les joueurs ouvrent `https://jeu.exemple.fr/?code=monsecret`.

**Pare-feu** : ouvrir 3000/tcp (sans domaine) ou 80+443/tcp (avec Caddy), par ex. `sudo ufw allow 3000/tcp`, et la règle équivalente chez l'hébergeur.

**Mise à jour** : `git pull && docker compose up -d --build`. **Journaux** : `docker compose logs -f game`. **État** : `curl localhost:3000/health`.

**Sans Docker** : Node ≥ 20, `npm ci && npm run build`, puis le service systemd fourni (`deploy/la-gardienne.service`, instructions en tête du fichier).

## Mécaniques d'infiltration
- **Souffle** : dans un casier, maintiens Espace pour retenir ton souffle (~6 s). Si elle ouvre le casier sans t'avoir vu entrer, elle ne te trouve pas. Si tu respires alors qu'elle passe tout près, elle t'entend et vient ouvrir. Tenir trop longtemps = tu reprends ton souffle bruyamment.
- **Lampe** : un faisceau braqué sur elle la rend méfiante jusqu'à ~22 m, même de dos. Elle se retourne vers la lumière.
- **Portes** : elle perd ~0,7 s à chaque porte fermée. Ferme derrière toi pendant une poursuite.
- **Tension** : courant rétabli, clé trouvée, porte ouverte : à chaque étape elle court plus vite et entend mieux. Quand la porte s'ouvre, elle fonce vers le hall.

Tests : `npm test` (sim + réseau à 2 clients).

## Crédits
- Modèle 3D du pistolet : « cc0 glock » par vladqc, licence CC0 — https://vladqc.itch.io/glock
- M4A1, fusil à pompe, grenade, C4 : « Free CC0 Guns & Explosives Pack » par 3dmodelscc0, licence CC0 — https://3dmodelscc0.itch.io/free-cc0-guns-explosives-pack (convertis FBX → GLB, textures réduites)

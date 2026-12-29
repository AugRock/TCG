# Partout

Un jeu de conduite qui fonctionne partout dans le monde : on tape une adresse, on conduit là-bas, avec l'heure et la météo du moment.
Tout est construit dans le navigateur à partir de données ouvertes, sans clé d'accès, sans serveur et sans étape de compilation.

## Lancer

```
cd partout && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000. Ouvrir `index.html` directement par double-clic ne marche pas (modules et workers).
Il faut un navigateur récent avec WebGL 2.

Au démarrage, `index.html` redemande chaque fichier au serveur : une version publiée est jouée tout de suite, même si le navigateur avait gardé l'ancienne.
La date de la version est écrite en bas du menu.

### Une partie n'est jamais perdue

- `src/main.js` (`note`) écrit toutes les deux secondes où en est la partie ; si la page est coupée ou rechargée, le petit script en tête de `index.html` la reprend au même endroit, dans le même sens.
- Une coupure nette (sans adieu de la page) veut dire que le téléphone manquait de mémoire : l'affichage est allégé pendant trois jours, et le menu le dit à côté de la version.
- `go` peut être appelé deux fois de suite (le menu charge déjà une ville) : le départ dépassé s'arrête (`tour`).

### Mémoire

Un téléphone coupe la page au-delà d'une certaine mémoire. Tout ce qui est gardé a donc une limite : tuiles brutes, fonds et quartiers traduits dans `src/worker.js` (`serre` : réglage téléphone),
relief (`src/dem.js`), routes laissées derrière (`onLost` dans `src/world.js`), murs quittés (`sweep` dans `src/street.js`). Un maillage ou une image parti dans la carte graphique
perd sa copie en mémoire (`livre` et `rend` dans `src/geo.js`) : pour relire un attribut plus tard, il faut le nommer dans `garde` (`World.geo`).

Commandes : flèches ou ZQSD/WASD, espace pour le frein à main ; boutons à l'écran sur téléphone.

## D'où vient le décor

| Élément | Source | Couverture |
|---|---|---|
| Routes, bâtiments, eau, arbres, commerces | Overture Maps (dont OpenStreetMap) | Monde |
| Dessin des façades | Mesuré sur les photos à 360° de Panoramax, puis redessiné | Surtout la France ; ailleurs, façades générées selon le pays |
| Hauteurs, formes de toit, silhouettes, arbres | Relevé laser LiDAR HD de l'IGN | France |
| Relief | IGN (France), Terrain Tiles sur AWS (ailleurs) | Monde |
| Couleur du sol et des toits | Photos aériennes publiques, réduites à une couleur par facette : IGN, swisstopo, PDOK, PNOA, basemap.at, GSI, USGS | France, Suisse, Pays-Bas, Espagne, Autriche, Japon, États-Unis |
| Recherche d'adresse | Photon ; en secours la Géoplateforme (France) | Monde |
| Météo | Open-Meteo | Monde |

Le bouton « Voir en vrai » ouvre Google Street View à l'endroit exact où se trouve la voiture. Les images de Google ne sont pas utilisées
dans le jeu : ses conditions interdisent d'en tirer des modèles 3D ou des textures.

## Un monde redessiné, sans aucune photo à l'écran

Tout ce qui s'affiche est de la géométrie à facettes avec les couleurs du jeu. Les photos ne servent qu'à mesurer.

1. `src/street.js` cherche dans Panoramax les photos prises en face de chaque mur, sans bâtiment entre les deux.
2. `src/studio.js` redresse la photo sur le mur, hors écran, et la recale si besoin sur la ligne des toits.
3. `src/facade.js` en tire une fiche : couleur du mur, étages, colonnes de fenêtres, volets, balcons, arcs, vitrines, colonnade.
4. `src/facadegeo.js` construit la façade à partir de cette fiche : encadrements, garde-corps, devantures avec le vrai nom du commerce, stores,
   portique et marches des monuments.

La photo donne la couleur et le caractère du mur ; le reste (fenêtres creusées, matière, toit, volets) suit le style de la région ou du pays.
Un mur sans photo utilisable reçoit une façade plausible pour le pays, l'époque et le nombre d'étages (`src/buildings.js`).

Autres repères : les théâtres, églises, mairies, musées et gares sont reconnus par leur nom dans la carte ; les colonnes commémoratives ont leur propre
forme ; les centres anciens sous ardoise ont de grands combles, des lucarnes et des souches de brique.
Les petites détections automatiques de « bâtiments » (tentes, camions, sculptures) sont écartées là où le quartier a été cartographié à la main.

### Volumes, monuments et vie

- `src/lidar.js` lit le relevé laser : vraie hauteur, vraie forme de toit, clochers, et chaque arbre à sa place et à sa taille.
- `src/lieux.js` liste les monuments sculptés à la main et `src/monuments.js` les construit : ceux dont la carte ne donne qu'un volume plein
  (tour Eiffel, tour de Tokyo, statue de la Liberté, Christ rédempteur, pyramide du Louvre, grande roue de Londres, Atomium, tour de Pise,
  Golden Gate, pont de Brooklyn, pont Gustave-Flaubert, Gros-Horloge). Pour en ajouter un : une ligne dans `LIEUX`, une fonction dans `FAIT`.
- `src/people.js` anime les passants dans le shader (un seul appel de dessin) ; terrasses et bacs à fleurs sont posés devant les vrais cafés.
- Un grand pont passe au-dessus de l'eau à une hauteur qui dépend de la largeur à franchir (`tirant` dans `src/roads.js`).
- **Ponts** (`croisements` et `prepareRoads` dans `src/roads.js`) : la carte dit où est un pont en fraction de la route entière, or chaque case la coupe. `lireRoutes` (`src/tiles.js`)
  recale ces fractions, au besoin avec la case voisine. Le tablier va jusqu'au haut du talus, laisse 5,3 m à la route du dessous et ne dépasse pas 10 % de pente.
  Ses garde-corps arrêtent la voiture (`para`), et ce qui est dessous ne la gêne plus (`collide` dans `src/world.js`).
- **Rues planes** (`src/relief.js`) : chaque route reçoit un profil en long régulier (`profils`) et le terrain est aplani dessous d'un bord à l'autre (`aplanir`). Au carrefour, la petite rue se cale sur la grande.
  Deux quais superposés gardent chacun leur niveau, avec un talus entre eux. Près d'une limite de tuile, on n'utilise que ce que les deux voisines connaissent : elles trouvent la même hauteur.
  Une route coupée par la limite n'est jamais prolongée vers l'intérieur de la tuile (`recale` dans `src/tiles.js`) : cela dessinait des rues qui n'existent pas.
- **Rien sur la chaussée** (`src/gabarit.js`) : arbres, buissons, mobilier, voitures garées et tables passent par `Gabarit`, qui les déplace, les rapetisse ou les retire s'ils débordent sur une rue, un tram ou un pont.
- **Un pont = un seul ouvrage** : les tabliers côte à côte se rejoignent à la même hauteur, murets, trottoirs et lignes s'arrêtent aux carrefours (`croise`, `libres` dans `src/roads.js`), et tout garde-corps retient la voiture.
- **Sol sans trou** : `land` (`src/roads.js`) est tout ce qui n'est ni route, ni trottoir, ni eau ; il est cousu à leurs bords et remplace le relief grossier autour de la voiture.
- **Stationnement** : `r.pk` n'est rempli que s'il reste 5,3 m pour se croiser (3,1 m en sens unique) ; la circulation prend le milieu de la place libre (`voie` dans `src/traffic.js`).
- **Rouen est la ville de référence** : la Sud III, le pont Flaubert, le Gros-Horloge et la cathédrale sont les premiers endroits à revoir après un changement.

Limites connues : une façade cachée par des arbres ou des terrasses est mal mesurée ; les autres statues et les fontaines ne sont pas modelées ;
hors de France, presque toutes les façades sont devinées, seuls les emprises, hauteurs, rues et commerces y sont réels.

## Réglages dans l'adresse

`lat`, `lon`, `name`, `drive=1`, `q=low|med|high`, `t=` (heure, ex. `21.5`), `wx=live|clear|clouds|rain|snow`, `car`, `season`,
`photo=0` (sans mesure des façades), `ortho=0` (sans couleurs aériennes).

Exemple : `?lat=45.7672&lon=4.8343&name=Lyon&drive=1&t=14&wx=clear`

## Licences des données

- © contributeurs OpenStreetMap (ODbL) et Overture Maps Foundation
- Panoramax : Licence Ouverte 2.0 (collectivités, IGN) ou CC BY-SA 4.0 (contributeurs), selon la photo
- IGN, Géoplateforme : Licence Ouverte 2.0
- Terrain Tiles (AWS) : voir https://github.com/tilezen/joerd/blob/master/docs/attribution.md
- Open-Meteo : CC BY 4.0

## Bibliothèques (`vendor/`)

three.js 0.188 (MIT), pmtiles 4.5, pbf 5.2 et @mapbox/vector-tile 3.0 (BSD-3-Clause), earcut 3.3 (ISC), clipper-lib 6.4 (BSL-1.0), fflate 0.8 (MIT).

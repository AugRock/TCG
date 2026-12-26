# Partout

Un jeu de conduite qui fonctionne partout dans le monde : on tape une adresse, on conduit là-bas, avec l'heure et la météo du moment.
Tout est construit dans le navigateur à partir de données ouvertes, sans clé d'accès, sans serveur et sans étape de compilation.

## Lancer

```
cd partout && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000. Ouvrir `index.html` directement par double-clic ne marche pas (modules et workers).
Il faut un navigateur récent avec WebGL 2.

Commandes : flèches ou ZQSD/WASD, espace pour le frein à main ; boutons à l'écran sur téléphone.

## D'où vient le décor

| Élément | Source | Couverture |
|---|---|---|
| Routes, bâtiments, eau, arbres, commerces | Overture Maps (dont OpenStreetMap) | Monde |
| Façades réelles | Photos à 360° de Panoramax, projetées sur les murs | Surtout la France ; ailleurs, façades générées selon le pays |
| Relief | IGN (France), Terrain Tiles sur AWS (ailleurs) | Monde |
| Sol lointain et couleur des toits | Photos aériennes publiques : IGN, swisstopo, PDOK, PNOA, basemap.at, GSI, USGS | France, Suisse, Pays-Bas, Espagne, Autriche, Japon, États-Unis |
| Recherche d'adresse | Photon ; en secours la Géoplateforme (France) | Monde |
| Météo | Open-Meteo | Monde |

Le bouton « Voir en vrai » ouvre Google Street View à l'endroit exact où se trouve la voiture. Les images de Google ne sont pas utilisées
dans le jeu : ses conditions interdisent d'en tirer des modèles 3D ou des textures.

## Comment les photos de rue deviennent des façades (`src/street.js`)

1. Les photos proches sont lues dans les tuiles vectorielles de Panoramax ; les plus récentes et les mieux localisées sont préférées.
2. Pour chaque mur, on retient les photos prises en face et sans bâtiment entre les deux.
3. Les photos d'amateurs, moins bien orientées, sont recalées : leur ligne de toits doit coïncider avec celle des bâtiments de la carte.
4. La carte graphique redresse la photo sur le mur ; le ciel est retiré et l'exposition corrigée, puis le jeu applique son propre éclairage.

Limites connues : ce qui se trouvait devant la façade (voitures, terrasses, passants floutés) reste peint sur le mur ; un mur sans photo
bien placée garde une façade générée.

## Réglages dans l'adresse

`lat`, `lon`, `name`, `drive=1`, `q=low|med|high`, `t=` (heure, ex. `21.5`), `wx=live|clear|clouds|rain|snow`, `car`, `season`,
`photo=0` (sans photos de rue), `ortho=0` (sans photos aériennes).

Exemple : `?lat=45.7672&lon=4.8343&name=Lyon&drive=1&t=14&wx=clear`

## Licences des données

- © contributeurs OpenStreetMap (ODbL) et Overture Maps Foundation
- Panoramax : Licence Ouverte 2.0 (collectivités, IGN) ou CC BY-SA 4.0 (contributeurs), selon la photo
- IGN, Géoplateforme : Licence Ouverte 2.0
- Terrain Tiles (AWS) : voir https://github.com/tilezen/joerd/blob/master/docs/attribution.md
- Open-Meteo : CC BY 4.0

## Bibliothèques (`vendor/`)

three.js 0.188 (MIT), pmtiles 4.5, pbf 5.2 et @mapbox/vector-tile 3.0 (BSD-3-Clause), earcut 3.3 (ISC), clipper-lib 6.4 (BSL-1.0), fflate 0.8 (MIT).

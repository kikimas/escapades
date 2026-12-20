# Escapades

Application web de sorties autour de Caen : 50 lieux, 13 randos nature, 80 tracés avec profil altimétrique, carte IGN, tirage au sort selon la météo et carnet de bord.

## Lancer

En local :

```
cd escapades
python -m http.server 8766
```

puis ouvrir http://localhost:8766/

L'app doit être servie par un serveur web (pas en ouvrant `index.html` directement), car elle charge ses données et les cartes IGN.

## Contenu de `app/`

- `index.html`, `css/`, `js/` : l'application (sans build, modules JavaScript natifs, MapLibre GL).
- `data/places.js` : les lieux et randos (textes, infos pratiques, sources).
- `data/traces.json` : tracés (GPX officiels Normandie Tourisme, sentiers OpenStreetMap, boucles proposées), altitudes recalculées sur le relief IGN.
- `data/photos.json` et `img/photos/` : photos Wikimedia Commons, avec auteur et licence affichés sur chaque fiche.
- `sw.js` : cache hors connexion (app, données, tuiles déjà vues).

## Données et limites

- Cartes : IGN Géoplateforme (Plan IGN, relief LiDAR HD, courbes de niveau, photos aériennes, carte de 1950). La carte SCAN 25 (carte de rando papier) demande une clé personnelle à créer sur geoservices.ign.fr, à coller dans le menu des fonds de carte.
- Météo : Open-Meteo, sans clé.
- Le carnet est stocké dans le navigateur (localStorage). Pense à l'exporter de temps en temps.

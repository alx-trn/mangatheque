# Mangathèque

Application personnelle pour suivre les mangas, animes et films d'animation **japonais** lus ou vus.
PWA installable (iPhone, PC), qui fonctionne hors ligne. Site : https://alx-trn.github.io/mangatheque/

- Recherche en ligne, fiches, saisons, calendrier de diffusion, import de liste : [AniList](https://anilist.co) (filtre `countryOfOrigin: JP`).
- Catalogue anime hors ligne : `data/anime-catalog.json`, dérivé de [anime-offline-database](https://github.com/manami-project/anime-offline-database) (manami-project), licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) / DbCL 1.0. Version réduite, contenus adultes et productions non japonaises (chinoises, coréennes, taïwanaises…) retirés.
- Catalogue manga hors ligne : téléchargé depuis AniList sur l'appareil, à la demande (Profil → Réglages).
- Police Dela Gothic One (SIL OFL, voir `fonts/OFL.txt`).
- Les données de la bibliothèque restent dans le navigateur (IndexedDB). Sauvegarde/transfert par export JSON, import AniList et MyAnimeList.

Aucun build : fichiers statiques servis tels quels (GitHub Pages). Penser à changer `VERSION` dans `sw.js` et `js/app.js` à chaque publication.

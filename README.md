# Mangathèque

Application personnelle pour suivre les mangas, animes et films d'animation japonais lus ou vus.
PWA installable (iPhone, PC), qui fonctionne hors ligne.

- Recherche en ligne : [AniList](https://anilist.co) (API publique).
- Catalogue anime hors ligne : `data/anime-catalog.json`, dérivé de [anime-offline-database](https://github.com/manami-project/anime-offline-database) (manami-project), sous licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) / DbCL 1.0. Version réduite (titres, ids AniList/MAL, type, épisodes, année, image, synonymes, note), contenus adultes retirés.
- Les données de la bibliothèque restent dans le navigateur (IndexedDB). Sauvegarde/transfert par export JSON.

Aucun build : fichiers statiques servis tels quels (GitHub Pages).

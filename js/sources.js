// Sources du catalogue, uniquement des œuvres japonaises :
//  - AniList (API GraphQL publique) : recherche, fiches, saisons, calendrier, import de liste ;
//  - catalogue anime embarqué (anime-offline-database, ODbL), filtré sur le Japon ;
//  - catalogue manga téléchargé depuis AniList directement sur l'appareil (hors ligne ensuite).
import { db } from './db.js';

const ANILIST = 'https://graphql.anilist.co';
export class RateLimitError extends Error {}

export const FIELDS = `id idMal type format status episodes chapters volumes duration season seasonYear
  startDate{year month day} title{romaji english native} synonyms
  coverImage{extraLarge large medium color} bannerImage averageScore popularity genres countryOfOrigin isAdult
  nextAiringEpisode{airingAt episode}`;

export async function gql(query, variables, { retry = 1 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: ctrl.signal,
    });
    if (r.status === 429) {
      const wait = Number(r.headers.get('Retry-After')) || 60;
      if (retry > 0 && wait <= 5) { await sleep(wait * 1000); return gql(query, variables, { retry: retry - 1 }); }
      const e = new RateLimitError('AniList limite le nombre de recherches. Réessaie dans une minute.'); e.wait = wait; throw e;
    }
    const j = await r.json();
    if (j.errors && !j.data) throw new Error(j.errors[0]?.message || 'Erreur AniList');
    return j.data;
  } finally { clearTimeout(timer); }
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const keyOf = m => (m.type === 'MANGA' ? 'M' : 'A') + '-al-' + m.id;

// Fiche AniList -> fiche interne
export function fromAniList(m) {
  const manga = m.type === 'MANGA';
  const kind = manga ? 'manga' : m.format === 'MOVIE' ? 'film' : 'anime';
  return {
    key: keyOf(m), kind, anilistId: m.id, malId: m.idMal || null,
    title: m.title.romaji || m.title.english || m.title.native,
    titleEn: m.title.english || '', titleJa: m.title.native || '',
    altTitles: [...new Set((m.synonyms || []).filter(Boolean))].slice(0, 5),
    format: m.format || '', year: m.seasonYear || m.startDate?.year || null,
    season: m.season || '', total: (manga ? m.chapters : m.episodes) || null, volumes: m.volumes || null,
    duration: m.duration || null,
    cover: m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || '',
    coverSm: m.coverImage?.large || m.coverImage?.medium || '',
    color: m.coverImage?.color || '', banner: m.bannerImage || '',
    score: m.averageScore ? m.averageScore / 10 : null, popularity: m.popularity || 0,
    genres: m.genres || [], airing: m.status || '', country: m.countryOfOrigin || 'JP',
    nextEp: m.nextAiringEpisode ? { at: m.nextAiringEpisode.airingAt, ep: m.nextAiringEpisode.episode } : null,
  };
}

function remember(items) { db.putMany('media', items.map(i => ({ ...i, seenAt: Date.now() }))).catch(() => {}); }

// Recherche / exploration : toujours limitée aux œuvres japonaises
export async function explore({ term = '', kind = 'anime', page = 1, genre = '', year = '', season = '', format = '', sort = '', airing = '' } = {}) {
  const vars = { page, type: kind === 'manga' ? 'MANGA' : 'ANIME' };
  const decl = ['$page:Int', '$type:MediaType'];
  const args = ['type:$type', 'isAdult:false', 'countryOfOrigin:"JP"'];
  const add = (name, type, val, arg) => { vars[name] = val; decl.push(`$${name}:${type}`); args.push(`${arg}:$${name}`); };
  if (term) add('search', 'String', term, 'search');
  if (genre) add('genre', 'String', genre, 'genre');
  if (year) add('year', 'Int', Number(year), kind === 'manga' ? 'startDate_like' : 'seasonYear');
  if (year && kind === 'manga') { vars.year = `${year}%`; decl[decl.length - 1] = '$year:String'; }
  if (season && kind !== 'manga') add('season', 'MediaSeason', season, 'season');
  if (airing) add('status', 'MediaStatus', airing, 'status');
  if (format) add('formatIn', '[MediaFormat]', [format], 'format_in');
  else if (kind === 'film') add('formatIn', '[MediaFormat]', ['MOVIE'], 'format_in');
  else if (kind === 'anime') add('formatNot', '[MediaFormat]', ['MOVIE', 'MUSIC'], 'format_not_in');
  const s = sort || (term ? 'SEARCH_MATCH' : 'POPULARITY_DESC');
  const q = `query(${decl.join(',')}){ Page(page:$page,perPage:30){ pageInfo{hasNextPage}
    media(${args.join(',')}, sort:[${s},POPULARITY_DESC]){ ${FIELDS} } } }`;
  const data = await gql(q, vars);
  const items = data.Page.media.filter(m => m.countryOfOrigin === 'JP').map(fromAniList);
  remember(items);
  return { items, hasNext: data.Page.pageInfo.hasNextPage };
}

export async function details(id) {
  const q = `query($id:Int){ Media(id:$id){ ${FIELDS} description(asHtml:false)
    studios(isMain:true){nodes{id name}}
    tags{name rank isMediaSpoiler}
    externalLinks{ site url type language }
    trailer{ id site }
    characters(perPage:14, sort:[ROLE, RELEVANCE, ID]){ edges{ role node{ name{full native} image{medium} }
      voiceActors(language:JAPANESE, sort:[RELEVANCE, ID]){ id name{full native} } } }
    relations{ edges{ relationType node{ ${FIELDS} } } }
    recommendations(perPage:12, sort:RATING_DESC){ nodes{ mediaRecommendation{ ${FIELDS} } } } } }`;
  const m = (await gql(q, { id })).Media;
  const base = fromAniList(m);
  base.synopsis = cleanDesc(m.description || '');
  base.studios = (m.studios?.nodes || []).map(n => n.name);
  base.studioRefs = (m.studios?.nodes || []).map(n => ({ id: n.id, name: n.name }));
  base.tags = (m.tags || []).filter(t => !t.isMediaSpoiler && t.rank >= 60).slice(0, 10).map(t => t.name);
  base.links = (m.externalLinks || []).filter(l => l.url && (l.type === 'STREAMING' || l.type === 'INFO' && /manga|book|kindle|izneo/i.test(l.site)))
    .map(l => ({ site: l.site, url: l.url, lang: l.language || '' })).slice(0, 12);
  base.trailer = m.trailer?.site === 'youtube' ? 'https://www.youtube.com/watch?v=' + m.trailer.id : m.trailer?.site === 'dailymotion' ? 'https://www.dailymotion.com/video/' + m.trailer.id : '';
  base.chars = (m.characters?.edges || []).filter(e => e.node).map(e => ({ name: e.node.name.full, ja: e.node.name.native || '', img: e.node.image?.medium || '', role: e.role, va: e.voiceActors?.[0]?.name.full || '', vaId: e.voiceActors?.[0]?.id || 0 }));
  base.relations = (m.relations?.edges || []).filter(e => e.node && e.node.countryOfOrigin === 'JP' && !e.node.isAdult && REL[e.relationType])
    .map(e => ({ rel: e.relationType, ...fromAniList(e.node) }));
  base.recos = (m.recommendations?.nodes || []).map(n => n.mediaRecommendation).filter(x => x && x.countryOfOrigin === 'JP' && !x.isAdult).map(fromAniList);
  remember([...base.relations, ...base.recos]);
  return base;
}
export const REL = { PREQUEL: 'Préquelle', SEQUEL: 'Suite', ADAPTATION: 'Adaptation', SOURCE: 'Œuvre originale', SIDE_STORY: 'Histoire annexe', SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Version alternative', PARENT: 'Histoire principale', SUMMARY: 'Résumé', COMPILATION: 'Compilation' };

function cleanDesc(s) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/&mdash;/g, '—').trim();
}

// Épisodes à venir pour une liste d'animes (calendrier)
export async function airing(ids, fromSec, toSec) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const q = `query($ids:[Int],$a:Int,$b:Int,$p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage}
      airingSchedules(mediaId_in:$ids, airingAt_greater:$a, airingAt_lesser:$b, sort:TIME){ airingAt episode mediaId } } }`;
    let p = 1, more = true;
    while (more && p < 6) {
      const d = await gql(q, { ids: ids.slice(i, i + 50), a: fromSec, b: toSec, p });
      out.push(...d.Page.airingSchedules); more = d.Page.pageInfo.hasNextPage; p++;
    }
  }
  return out;
}

// Programme de la saison (pour le calendrier « découverte »)
export async function seasonSchedule(fromSec, toSec) {
  const out = [];
  const q = `query($a:Int,$b:Int,$p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage}
    airingSchedules(airingAt_greater:$a, airingAt_lesser:$b, sort:TIME){ airingAt episode media{ ${FIELDS} } } } }`;
  let p = 1, more = true;
  while (more && p < 8) {
    const d = await gql(q, { a: fromSec, b: toSec, p });
    out.push(...d.Page.airingSchedules.filter(s => s.media && s.media.countryOfOrigin === 'JP' && !s.media.isAdult)
      .map(s => ({ airingAt: s.airingAt, episode: s.episode, media: fromAniList(s.media) })));
    more = d.Page.pageInfo.hasNextPage; p++;
  }
  remember(out.map(o => o.media));
  return out;
}

// Import d'une liste AniList publique
export async function anilistUserLists(userName) {
  const q = `query($u:String,$t:MediaType){ MediaListCollection(userName:$u, type:$t){ lists{ entries{
    status progress progressVolumes score(format:POINT_10_DECIMAL) repeat notes updatedAt
    startedAt{year month day} completedAt{year month day} media{ ${FIELDS} } } } } }`;
  const res = [];
  for (const t of ['ANIME', 'MANGA']) {
    const d = await gql(q, { u: userName, t });
    for (const l of d.MediaListCollection?.lists || []) res.push(...l.entries);
  }
  return res;
}

// Correspondance d'identifiants MyAnimeList -> fiches AniList
export async function byMalIds(ids, type) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const q = `query($ids:[Int],$t:MediaType){ Page(perPage:50){ media(idMal_in:$ids, type:$t){ ${FIELDS} } } }`;
    const d = await gql(q, { ids: ids.slice(i, i + 50), t: type });
    out.push(...d.Page.media);
    await sleep(800);
  }
  return out;
}

// Toute une franchise (saisons, films, OAV…) dans l'ordre de sortie, en suivant les liens AniList
const FR_FOLLOW = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'ALTERNATIVE', 'SUMMARY', 'COMPILATION'];
export async function franchise(id, type, { max = 60 } = {}) {
  const q = `query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids){ ${FIELDS}
    relations{ edges{ relationType node{ id type countryOfOrigin isAdult } } } } } }`;
  const got = new Map(), queue = [id], queued = new Set([id]);
  while (queue.length && got.size < max) {
    const batch = queue.splice(0, 50);
    const d = await gql(q, { ids: batch });
    for (const m of d.Page.media || []) {
      got.set(m.id, m);
      for (const e of m.relations?.edges || []) {
        const n = e.node;
        if (!n || queued.has(n.id) || n.type !== type || n.countryOfOrigin !== 'JP' || n.isAdult || !FR_FOLLOW.includes(e.relationType)) continue;
        queued.add(n.id); queue.push(n.id);
      }
    }
    if (queue.length) await sleep(700);
  }
  const date = m => (m.startDate?.year || 9999) * 10000 + (m.startDate?.month || 12) * 100 + (m.startDate?.day || 28);
  const list = [...got.values()].filter(m => m.countryOfOrigin === 'JP' && !m.isAdult && m.format !== 'MUSIC').sort((a, b) => date(a) - date(b) || a.id - b.id);
  const out = list.map(m => ({ ...fromAniList(m), date: date(m), released: m.status !== 'NOT_YET_RELEASED' }));
  remember(out);
  return out;
}

// Recommandations AniList de plusieurs œuvres d'un coup (requête avec alias)
export async function recosFor(ids) {
  if (!ids.length) return {};
  const q = `query{ ${ids.map((id, i) => `m${i}: Media(id:${Number(id)}){ id recommendations(perPage:12, sort:RATING_DESC){ nodes{ rating mediaRecommendation{ ${FIELDS} } } } }`).join(' ')} }`;
  const d = await gql(q, {});
  const out = {};
  ids.forEach((id, i) => {
    out[id] = (d['m' + i]?.recommendations?.nodes || []).filter(n => n.mediaRecommendation && n.mediaRecommendation.countryOfOrigin === 'JP' && !n.mediaRecommendation.isAdult)
      .map(n => ({ r: n.rating || 0, m: fromAniList(n.mediaRecommendation) }));
  });
  return out;
}
// Tous les animes d'une saison (jusqu'à 300)
export async function seasonAll(season, year) {
  const q = `query($s:MediaSeason,$y:Int,$p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage}
    media(type:ANIME, season:$s, seasonYear:$y, countryOfOrigin:"JP", isAdult:false, format_not_in:[MUSIC], sort:[POPULARITY_DESC]){ ${FIELDS} } } }`;
  const out = []; let p = 1, more = true;
  while (more && p <= 6) { const d = await gql(q, { s: season, y: year, p }); out.push(...d.Page.media.map(fromAniList)); more = d.Page.pageInfo.hasNextPage; p++; if (more) await sleep(500); }
  remember(out);
  return out;
}
// ISBN -> titre du livre (Google Books, puis Open Library)
export async function isbnLookup(isbn) {
  try {
    const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);
    const j = await r.json();
    const v = j.items?.[0]?.volumeInfo;
    if (v?.title) return { title: [v.title, v.subtitle].filter(Boolean).join(' - '), authors: v.authors || [], cover: v.imageLinks?.thumbnail?.replace('http:', 'https:') || '' };
  } catch {}
  try {
    const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
    const j = await r.json(); const v = j['ISBN:' + isbn];
    if (v?.title) return { title: [v.title, v.subtitle].filter(Boolean).join(' - '), authors: (v.authors || []).map(a => a.name), cover: v.cover?.medium || '' };
  } catch {}
  return null;
}

// Studio : toutes ses œuvres japonaises
export async function studio(id, page = 1) {
  const q = `query($id:Int,$p:Int){ Studio(id:$id){ id name isAnimationStudio favourites
    media(sort:START_DATE_DESC, isMain:true, page:$p, perPage:50){ pageInfo{hasNextPage} nodes{ ${FIELDS} } } } }`;
  const d = (await gql(q, { id, p: page })).Studio;
  const items = (d.media?.nodes || []).filter(m => m.countryOfOrigin === 'JP' && !m.isAdult).map(fromAniList);
  remember(items);
  return { id: d.id, name: d.name, items, hasNext: d.media?.pageInfo?.hasNextPage };
}
// Seiyuu : rôles dans les animes japonais
export async function staff(id, page = 1) {
  const q = `query($id:Int,$p:Int){ Staff(id:$id){ id name{full native} image{large} age homeTown dateOfBirth{year month day} favourites
    characterMedia(sort:START_DATE_DESC, page:$p, perPage:50){ pageInfo{hasNextPage} edges{ characterRole characters{ name{full} image{medium} } node{ ${FIELDS} } } } } }`;
  const d = (await gql(q, { id, p: page })).Staff;
  const seenM = new Set(), items = [];
  for (const e of d.characterMedia?.edges || []) {
    const m = e.node; if (!m || m.countryOfOrigin !== 'JP' || m.isAdult || m.type !== 'ANIME' || seenM.has(m.id)) continue;
    seenM.add(m.id);
    items.push({ ...fromAniList(m), role: e.characterRole, char: e.characters?.[0]?.name?.full || '', charImg: e.characters?.[0]?.image?.medium || '' });
  }
  remember(items);
  return { id: d.id, name: d.name.full, native: d.name.native || '', img: d.image?.large || '', home: d.homeTown || '', items, hasNext: d.characterMedia?.pageInfo?.hasNextPage };
}
// Recherche par capture d'écran (trace.moe)
export async function traceSearch(blob) {
  const r = await fetch('https://api.trace.moe/search?anilistInfo&cutBorders', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'image/jpeg' } });
  if (r.status === 402 || r.status === 429) throw new Error('Trop de recherches pour le moment, réessaie plus tard.');
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'Recherche impossible (' + r.status + ')');
  return (j.result || []).filter(x => x.anilist && !x.anilist.isAdult).map(x => ({ id: typeof x.anilist === 'object' ? x.anilist.id : x.anilist, title: x.anilist.title || {}, episode: x.episode, from: x.from, to: x.to, sim: x.similarity, image: x.image, video: x.video }));
}

// ---------- Catalogues hors ligne ----------
export const norm = s => (s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9぀-ヿ一-鿿]+/g, ' ').trim();

const A_FMT = ['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL', '', 'TV_SHORT', 'MUSIC'];
const M_FMT = ['MANGA', 'NOVEL', 'ONE_SHOT'];

function animePic(p) {
  if (!p) return '';
  if (p.startsWith('m:')) return 'https://cdn.myanimelist.net/images/anime/' + p.slice(2) + '.jpg';
  if (p.startsWith('a:')) return 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/' + p.slice(2);
  return p;
}

const cat = { anime: null, dlAnime: null, manga: null };
let animeP = null;

export function loadAnimeCatalog() {
  if (cat.anime) return Promise.resolve(cat.anime);
  if (!animeP) animeP = fetch('data/anime-catalog.json').then(r => { if (!r.ok) throw new Error('catalogue'); return r.json(); })
    .then(j => { j.index = j.items.map(it => ' ' + norm(it[2] + ' ' + it[7].replace(/\|/g, ' ')) + ' '); cat.anime = j; return j; })
    .catch(e => { animeP = null; throw e; });
  return animeP;
}

// Catalogues téléchargés depuis AniList, rangés par pages : clés « MANGA:n » et « ANIME:n »
async function migrateV2() {
  const old = await db.get('kv', 'mcat-state').catch(() => null);
  if (!old) return;
  const keys = await db.keys('mcat');
  for (const k of keys) if (typeof k === 'number') { const v = await db.get('mcat', k); await db.put('mcat', v, 'MANGA:' + k); await db.del('mcat', k); }
  await db.put('kv', old, 'cat-MANGA'); await db.del('kv', 'mcat-state');
}
const migrated = migrateV2().catch(() => {});

async function loadDownloaded(type) {
  await migrated;
  const keys = (await db.keys('mcat')).filter(k => String(k).startsWith(type + ':'));
  const items = [];
  for (const k of keys) items.push(...((await db.get('mcat', k)) || []));
  return { items, index: items.map(it => ' ' + norm(it[2] + ' ' + it[7].replace(/\|/g, ' ')) + ' ') };
}
export async function catalogState(type) { await migrated; return (await db.get('kv', 'cat-' + type)) || { page: 1, total: 0, done: false }; }

function fromAnimeItem(it) {
  const [al, mal, title, t, eps, year, pic, syn, score, src] = it;
  const format = A_FMT[t] || '';
  return {
    key: 'A-' + (al ? 'al-' + al : mal ? 'mal-' + mal : 'x-' + src),
    kind: format === 'MOVIE' ? 'film' : 'anime', anilistId: al || null, malId: mal || null,
    title, altTitles: syn ? syn.split('|') : [], format, year: year || null,
    total: eps || null, cover: animePic(pic), score: score || null, genres: [],
  };
}
function fromMangaItem(it) {
  const [al, mal, title, f, ch, year, pic, syn, score, vol] = it;
  return {
    key: 'M-al-' + al, kind: 'manga', anilistId: al, malId: mal || null, title,
    altTitles: syn ? syn.split('|') : [], format: M_FMT[f] || 'MANGA', year: year || null,
    total: ch || null, volumes: vol || null, cover: pic || '', score: score || null, genres: [],
  };
}

function searchIn(c, term, filter, conv, limit) {
  const q = norm(term);
  const toks = q.split(' ').filter(Boolean);
  if (!toks.length) return [];
  const hits = [];
  for (let i = 0; i < c.items.length; i++) {
    const it = c.items[i];
    if (filter && !filter(it)) continue;
    const idx = c.index[i];
    if (!toks.every(t => idx.includes(t))) continue;
    const nt = ' ' + norm(it[2]) + ' ';
    const yr = it[5] || 0;
    let rank = (it[8] || 0) * 2 - (it[0] || it[1] ? 0 : 30) - nt.length * 0.35 - (yr > new Date().getFullYear() ? 12 : 0);
    if (nt.trim() === q) rank += 100; else if (nt.startsWith(' ' + q)) rank += 50; else if (nt.includes(' ' + q)) rank += 25;
    hits.push([rank, it]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  return hits.slice(0, limit).map(h => conv(h[1]));
}

export async function searchOffline(term, kind, limit = 60) {
  if (kind === 'manga') {
    if (!cat.manga) cat.manga = await loadDownloaded('MANGA');
    return searchIn(cat.manga, term, null, fromMangaItem, limit);
  }
  const film = kind === 'film';
  const c = await loadAnimeCatalog();
  if (!cat.dlAnime) cat.dlAnime = await loadDownloaded('ANIME');
  const a = searchIn(c, term, it => film === (it[3] === 1), fromAnimeItem, limit);
  const b = searchIn(cat.dlAnime, term, it => film === (it[3] === 1), fromAnimeItem, limit);
  const out = new Map();
  for (const x of [...b, ...a]) {
    const dup = out.has(x.key) || (x.malId && [...out.values()].some(y => y.malId === x.malId));
    if (!dup) out.set(x.key, x);
  }
  return [...out.values()].sort((x, y) => rankOf(y, term) - rankOf(x, term)).slice(0, limit);
}
function rankOf(m, term) {
  const q = norm(term), t = norm(m.title);
  return (m.score || 0) * 2 + (t === q ? 100 : t.startsWith(q) ? 50 : t.includes(q) ? 25 : 0) - (m.anilistId || m.malId ? 0 : 30) - t.length * 0.35 - ((m.year || 0) > new Date().getFullYear() ? 12 : 0);
}

export async function searchSeen(term, kind) {
  const q = norm(term).split(' ').filter(Boolean);
  if (!q.length) return [];
  const all = await db.all('media');
  return all.filter(m => (kind === 'all' || m.kind === kind) && (m.country || 'JP') === 'JP' &&
    q.every(t => norm([m.title, m.titleEn, m.titleJa, ...(m.altTitles || [])].join(' ')).includes(t))).slice(0, 60);
}

// Téléchargement d'un catalogue japonais complet depuis AniList, page par page (reprend là où il s'est arrêté)
const dls = {};
export function downloadState(type) { return dls[type]; }
export function anyDownloadRunning() { return Object.values(dls).some(d => d?.running); }
// AniList refuse d'aller au-delà de 5 000 résultats par requête (100 pages de 50) :
// phase 1 = les 5 000 plus populaires ; phase 2 = tout le catalogue découpé par date de début
// (tranches d'un an, recoupées en mois si une tranche dépasse 5 000 titres), sans doublons.
const POP_PAGES = 100;
const ix = (y, m = 0) => y * 13 + m;                       // index "mois" (0 = mois inconnu)
const fz = i => Math.floor(i / 13) * 10000 + (i % 13) * 100; // index -> FuzzyDateInt
function initialSlices() {
  const now = new Date().getFullYear(), out = ['nodate', [ix(1800), ix(1960)]];
  for (let y = 1960; y <= now + 2; y++) out.push([ix(y), ix(y + 1)]);
  out.push([ix(now + 3), ix(2999)]);
  return out;
}
const sliceFilter = sl => sl === 'nodate' ? 'startDate:null' : `startDate_greater:${fz(sl[0]) - 1}, startDate_lesser:${fz(sl[1])}`;

export async function downloadCatalog(type, { maxPages = Infinity, onProgress } = {}) {
  if (dls[type]?.running) { if (onProgress) dls[type].onProgress = onProgress; return; }
  const st = await catalogState(type);
  const dl = dls[type] = { running: true, page: st.page, total: st.total, done: false, error: '', onProgress,
    slices: st.slices || null, sp: st.sp || 1 };
  const fields = type === 'MANGA' ? 'chapters volumes' : 'episodes';
  const F = `id idMal format ${fields} startDate{year} title{romaji english native} synonyms coverImage{medium} averageScore`;
  const base = `type:${type}, countryOfOrigin:"JP", isAdult:false`;
  const qPop = `query($p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage} media(${base}, sort:[POPULARITY_DESC, ID]){ ${F} } } }`;
  const qSl = sl => `query($p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage} media(${base}, ${sliceFilter(sl)}, sort:ID){ ${F} } } }`;
  const qProbe = sl => `query{ Page(page:${POP_PAGES},perPage:50){ pageInfo{hasNextPage} media(${base}, ${sliceFilter(sl)}, sort:ID){ id } } }`;
  const emit = () => dl.onProgress?.(dl);
  const save = done => db.put('kv', { page: dl.page, done, total: dl.total, slices: dl.slices, sp: dl.sp, updated: Date.now() }, 'cat-' + type);
  const call = async (q, v) => {
    for (;;) {
      try { return await gql(q, v, { retry: 0 }); }
      catch (e) {
        if (!(e instanceof RateLimitError)) throw e;
        dl.wait = e.wait || 60; emit(); await sleep(dl.wait * 1000); dl.wait = 0;
        if (!dl.running) return null;
      }
    }
  };
  const deep = e => /depth|5000/i.test(e?.message || '');
  let seenIds = null;
  try {
    while (dl.running && dl.page <= maxPages) {
      const phase2 = dl.page > POP_PAGES;
      let media, more;
      if (!phase2) {
        let d;
        try { d = await call(qPop, { p: dl.page }); }
        catch (e) { if (deep(e)) { dl.page = POP_PAGES + 1; continue; } throw e; }
        if (!d) break;
        media = d.Page.media || []; more = true;
        if (!d.Page.pageInfo.hasNextPage || !media.length) { dl.page = POP_PAGES; } // tout tient en phase 1
      } else {
        if (!dl.slices) { dl.slices = initialSlices(); dl.sp = 1; }
        if (!dl.slices.length) { dl.done = true; await save(true); break; }
        if (!seenIds) { // identifiants déjà enregistrés, pour éviter les doublons
          seenIds = new Set();
          for (const k of await db.keys('mcat')) if (String(k).startsWith(type + ':')) ((await db.get('mcat', k)) || []).forEach(it => seenIds.add(it[0]));
        }
        const sl = dl.slices[0];
        let d;
        try { d = await call(qSl(sl), { p: dl.sp }); }
        catch (e) { if (deep(e)) { dl.slices.shift(); dl.sp = 1; await save(!dl.slices.length); continue; } throw e; }
        if (!d) break;
        media = d.Page.media || [];
        const next = d.Page.pageInfo.hasNextPage && media.length > 0;
        // Tranche trop grosse (plus de 5 000 titres) ? on la coupe en deux avant d'aller plus loin
        if (next && dl.sp === 1 && sl !== 'nodate' && sl[1] - sl[0] > 1) {
          await sleep(1200);
          const p = await call(qProbe(sl)).catch(e => { if (deep(e)) return { Page: { pageInfo: { hasNextPage: true } } }; throw e; });
          if (!p) break;
          if (p.Page.pageInfo.hasNextPage) { const mid = Math.floor((sl[0] + sl[1]) / 2); dl.slices.splice(0, 1, [sl[0], mid], [mid, sl[1]]); }
        }
        if (dl.slices[0] === sl) { if (next && dl.sp < POP_PAGES) dl.sp++; else { dl.slices.shift(); dl.sp = 1; } }
        media = media.filter(m => !seenIds.has(m.id));
        media.forEach(m => seenIds.add(m.id));
        more = dl.slices.length > 0;
      }
      const items = media.map(m => {
        const syn = [m.title.english, m.title.native, ...(m.synonyms || [])].filter(t => t && t !== m.title.romaji);
        const b = [m.id, m.idMal || 0, m.title.romaji || m.title.english || m.title.native];
        const s = [...new Set(syn)].slice(0, 5).join('|'), sc = m.averageScore ? Math.round(m.averageScore) / 10 : 0;
        return type === 'MANGA'
          ? [...b, Math.max(0, M_FMT.indexOf(m.format)), m.chapters || 0, m.startDate?.year || 0, m.coverImage?.medium || '', s, sc, m.volumes || 0]
          : [...b, Math.max(0, A_FMT.indexOf(m.format)), m.episodes || 0, m.startDate?.year || 0, m.coverImage?.medium || '', s, sc];
      });
      if (items.length) { await db.put('mcat', items, type + ':' + dl.page); dl.page++; }
      else if (!phase2) dl.page++;
      dl.total += items.length;
      await save(!more);
      emit();
      if (!more) { dl.done = true; break; }
      await sleep(items.length ? 2200 : 1200);
    }
  } catch (e) { dl.error = e.message || String(e); }
  dl.running = false;
  if (type === 'MANGA') cat.manga = null; else cat.dlAnime = null;
  emit();
}
export function stopDownload(type) { if (dls[type]) dls[type].running = false; }
export async function resetCatalog(type) {
  stopDownload(type);
  for (const k of await db.keys('mcat')) if (String(k).startsWith(type + ':')) await db.del('mcat', k);
  await db.del('kv', 'cat-' + type);
  if (type === 'MANGA') cat.manga = null; else cat.dlAnime = null;
}

// Tome suivant d'une série (éditions françaises, Google Books)
export async function findVolume(name, n, parse) {
  const q = encodeURIComponent(`intitle:"${name}" ${n}`);
  const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${q}&langRestrict=fr&printType=books&maxResults=20`);
  if (!r.ok) return null;
  const j = await r.json();
  const nn = norm(name);
  for (const it of j.items || []) {
    const v = it.volumeInfo || {};
    const t = [v.title, v.subtitle].filter(Boolean).join(' - ');
    const p = parse(t);
    if (p.vol !== n) continue;
    const s = norm(p.series);
    if (!s || !(s.includes(nn) || nn.includes(s))) continue;
    return { title: t, date: v.publishedDate || '' };
  }
  return null;
}

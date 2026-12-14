// Sources du catalogue, uniquement des œuvres japonaises :
//  - AniList (API GraphQL publique) : recherche, fiches, saisons, calendrier, import de liste ;
//  - catalogue anime embarqué (anime-offline-database, ODbL), filtré sur le Japon ;
//  - catalogue manga téléchargé depuis AniList directement sur l'appareil (hors ligne ensuite).
import { db } from './db.js';

const ANILIST = 'https://graphql.anilist.co';
export class RateLimitError extends Error {}

const FIELDS = `id idMal type format status episodes chapters volumes duration season seasonYear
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
    studios(isMain:true){nodes{name}}
    tags{name rank isMediaSpoiler}
    relations{ edges{ relationType node{ ${FIELDS} } } }
    recommendations(perPage:12, sort:RATING_DESC){ nodes{ mediaRecommendation{ ${FIELDS} } } } } }`;
  const m = (await gql(q, { id })).Media;
  const base = fromAniList(m);
  base.synopsis = cleanDesc(m.description || '');
  base.studios = (m.studios?.nodes || []).map(n => n.name);
  base.tags = (m.tags || []).filter(t => !t.isMediaSpoiler && t.rank >= 60).slice(0, 10).map(t => t.name);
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

const cat = { anime: null, manga: null };
let animeP = null;

export function loadAnimeCatalog() {
  if (cat.anime) return Promise.resolve(cat.anime);
  if (!animeP) animeP = fetch('data/anime-catalog.json').then(r => { if (!r.ok) throw new Error('catalogue'); return r.json(); })
    .then(j => { j.index = j.items.map(it => ' ' + norm(it[2] + ' ' + it[7].replace(/\|/g, ' ')) + ' '); cat.anime = j; return j; })
    .catch(e => { animeP = null; throw e; });
  return animeP;
}

export async function loadMangaCatalog(force) {
  if (cat.manga && !force) return cat.manga;
  const pages = await db.all('mcat');
  const items = pages.flat();
  cat.manga = { items, index: items.map(it => ' ' + norm(it[2] + ' ' + it[7].replace(/\|/g, ' ')) + ' ') };
  return cat.manga;
}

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
    let rank = (it[8] || 0) * 2 - (it[0] || it[1] ? 0 : 30);
    if (nt.trim() === q) rank += 100; else if (nt.startsWith(' ' + q)) rank += 50; else if (nt.includes(' ' + q)) rank += 25;
    hits.push([rank, it]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  return hits.slice(0, limit).map(h => conv(h[1]));
}

export async function searchOffline(term, kind, limit = 60) {
  if (kind === 'manga') {
    const c = await loadMangaCatalog();
    return searchIn(c, term, null, fromMangaItem, limit);
  }
  const c = await loadAnimeCatalog();
  return searchIn(c, term, it => (kind === 'film') === (it[3] === 1), fromAnimeItem, limit);
}

export async function searchSeen(term, kind) {
  const q = norm(term).split(' ').filter(Boolean);
  if (!q.length) return [];
  const all = await db.all('media');
  return all.filter(m => (kind === 'all' || m.kind === kind) && (m.country || 'JP') === 'JP' &&
    q.every(t => norm([m.title, m.titleEn, m.titleJa, ...(m.altTitles || [])].join(' ')).includes(t))).slice(0, 60);
}

// Téléchargement du catalogue manga japonais depuis AniList, page par page (reprend là où il s'est arrêté)
let dl = null;
export function mangaDownloadState() { return dl; }
export async function downloadMangaCatalog({ maxPages = Infinity, onProgress } = {}) {
  if (dl?.running) return;
  const st = (await db.get('kv', 'mcat-state')) || { page: 1, done: false, total: 0 };
  dl = { running: true, page: st.page, total: st.total, done: false, error: '' };
  const q = `query($p:Int){ Page(page:$p,perPage:50){ pageInfo{hasNextPage total}
    media(type:MANGA, countryOfOrigin:"JP", isAdult:false, sort:[POPULARITY_DESC, ID]){
      id idMal format chapters volumes startDate{year} title{romaji english native} synonyms coverImage{medium} averageScore } } }`;
  try {
    while (dl.running && dl.page <= maxPages) {
      let d;
      try { d = await gql(q, { p: dl.page }, { retry: 0 }); }
      catch (e) {
        if (e instanceof RateLimitError) { dl.wait = e.wait; onProgress?.(dl); await sleep((e.wait || 60) * 1000); dl.wait = 0; continue; }
        throw e;
      }
      const items = d.Page.media.map(m => {
        const syn = [m.title.english, m.title.native, ...(m.synonyms || [])].filter(t => t && t !== m.title.romaji);
        return [m.id, m.idMal || 0, m.title.romaji || m.title.english || m.title.native, Math.max(0, M_FMT.indexOf(m.format)),
          m.chapters || 0, m.startDate?.year || 0, m.coverImage?.medium || '', [...new Set(syn)].slice(0, 5).join('|'),
          m.averageScore ? Math.round(m.averageScore) / 10 : 0, m.volumes || 0];
      });
      await db.put('mcat', items, dl.page);
      dl.total += items.length;
      const more = d.Page.pageInfo.hasNextPage;
      dl.page++;
      await db.put('kv', { page: dl.page, done: !more, total: dl.total, updated: Date.now() }, 'mcat-state');
      onProgress?.(dl);
      if (!more) { dl.done = true; break; }
      await sleep(2200);
    }
  } catch (e) { dl.error = e.message || String(e); }
  dl.running = false;
  cat.manga = null;
  onProgress?.(dl);
}
export function stopMangaDownload() { if (dl) dl.running = false; }
export async function resetMangaCatalog() { stopMangaDownload(); await db.clear('mcat'); await db.del('kv', 'mcat-state'); cat.manga = null; }

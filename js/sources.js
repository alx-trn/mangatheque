// Sources du catalogue :
//  - AniList (API publique GraphQL) pour chercher animes, mangas et films quand on est en ligne ;
//  - catalogue anime hors ligne (anime-offline-database, licence ODbL) embarqué dans l'app.
import { db } from './db.js';

const ANILIST = 'https://graphql.anilist.co';

const FIELDS = `id idMal type format status episodes chapters volumes duration seasonYear
  startDate{year} title{romaji english native userPreferred} synonyms
  coverImage{large medium color} averageScore genres countryOfOrigin`;

export class RateLimitError extends Error {}

async function gql(query, variables) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: ctrl.signal,
    });
    if (r.status === 429) throw new RateLimitError('Trop de recherches, patiente une minute.');
    const j = await r.json();
    if (j.errors && !j.data) throw new Error(j.errors[0]?.message || 'Erreur AniList');
    return j.data;
  } finally { clearTimeout(timer); }
}

// Convertit une fiche AniList en fiche interne
export function fromAniList(m) {
  const isMovie = m.type === 'ANIME' && m.format === 'MOVIE';
  const kind = m.type === 'MANGA' ? 'manga' : isMovie ? 'film' : 'anime';
  const titles = [m.title.english, m.title.native, ...(m.synonyms || [])].filter(t => t && t !== m.title.romaji);
  return {
    key: (m.type === 'MANGA' ? 'M' : 'A') + '-al-' + m.id,
    kind,
    anilistId: m.id,
    malId: m.idMal || null,
    title: m.title.romaji || m.title.userPreferred || m.title.english,
    altTitles: [...new Set(titles)].slice(0, 6),
    format: m.format || '',
    year: m.seasonYear || m.startDate?.year || null,
    total: (m.type === 'MANGA' ? m.chapters : m.episodes) || null,
    volumes: m.volumes || null,
    duration: m.duration || null,
    cover: m.coverImage?.large || m.coverImage?.medium || '',
    color: m.coverImage?.color || '',
    score: m.averageScore ? m.averageScore / 10 : null,
    genres: m.genres || [],
    airing: m.status || '',
    country: m.countryOfOrigin || '',
  };
}

export async function searchAniList(term, kind, page = 1) {
  const type = kind === 'manga' ? 'MANGA' : 'ANIME';
  const vars = { page, type };
  const decl = ['$page:Int', '$type:MediaType'];
  let filter = '';
  if (term) { vars.search = term; decl.push('$search:String'); filter += ', search:$search'; }
  if (kind === 'film') { vars.formatIn = ['MOVIE']; decl.push('$formatIn:[MediaFormat]'); filter += ', format_in:$formatIn'; }
  if (kind === 'anime') { vars.formatNot = ['MOVIE', 'MUSIC']; decl.push('$formatNot:[MediaFormat]'); filter += ', format_not_in:$formatNot'; }
  const sort = term ? 'SEARCH_MATCH' : 'TRENDING_DESC';
  const q = `query(${decl.join(',')}){
    Page(page:$page,perPage:30){ pageInfo{hasNextPage}
      media(type:$type, isAdult:false, sort:[${sort}, POPULARITY_DESC]${filter}){ ${FIELDS} } } }`;
  const data = await gql(q, vars);
  const items = data.Page.media.map(fromAniList);
  // On garde chaque fiche vue en ligne pour pouvoir la retrouver hors ligne
  db.putMany('media', items).catch(() => {});
  return { items, hasNext: data.Page.pageInfo.hasNextPage };
}

export async function detailsAniList(id) {
  const q = `query($id:Int){ Media(id:$id){ ${FIELDS} description(asHtml:false) bannerImage
    studios(isMain:true){nodes{name}} } }`;
  const data = await gql(q, { id });
  const m = data.Media;
  const base = fromAniList(m);
  base.synopsis = cleanDesc(m.description || '');
  base.studios = (m.studios?.nodes || []).map(n => n.name);
  return base;
}

function cleanDesc(s) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;/g, "'").trim();
}

// ---------- Catalogue anime hors ligne ----------
let catalog = null, catalogP = null;
const TYPE_FMT = ['TV', 'MOVIE', 'OVA', 'ONA', 'SPECIAL', ''];

export const norm = s => (s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9぀-ヿ一-鿿]+/g, ' ').trim();

function picUrl(p) {
  if (!p) return '';
  if (p.startsWith('m:')) return 'https://cdn.myanimelist.net/images/anime/' + p.slice(2) + '.jpg';
  if (p.startsWith('a:')) return 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/' + p.slice(2);
  return p;
}

export function loadCatalog() {
  if (catalog) return Promise.resolve(catalog);
  if (!catalogP) catalogP = fetch('data/anime-catalog.json').then(r => {
    if (!r.ok) throw new Error('catalogue indisponible');
    return r.json();
  }).then(j => {
    j.index = j.items.map(it => ' ' + norm(it[2] + ' ' + it[7].replace(/\|/g, ' ')) + ' ');
    catalog = j;
    return j;
  }).catch(e => { catalogP = null; throw e; });
  return catalogP;
}

function fromCatalog(it) {
  const [al, mal, title, t, eps, year, pic, syn, score] = it;
  const format = TYPE_FMT[t];
  return {
    key: 'A-' + (al ? 'al-' + al : 'mal-' + mal),
    kind: format === 'MOVIE' ? 'film' : 'anime',
    anilistId: al || null, malId: mal || null,
    title, altTitles: syn ? syn.split('|') : [], format, year: year || null,
    total: eps || null, cover: picUrl(pic), score: score || null, genres: [],
  };
}

export async function searchCatalog(term, kind, limit = 60) {
  const c = await loadCatalog();
  const q = norm(term);
  const toks = q.split(' ').filter(Boolean);
  if (!toks.length) return [];
  const hits = [];
  for (let i = 0; i < c.items.length; i++) {
    const it = c.items[i];
    const isMovie = it[3] === 1;
    if (kind === 'film' && !isMovie) continue;
    if (kind === 'anime' && isMovie) continue;
    const idx = c.index[i];
    if (!toks.every(t => idx.includes(t))) continue;
    const nt = ' ' + norm(it[2]) + ' ';
    let rank = 0;
    if (nt.trim() === q) rank += 100;
    else if (nt.startsWith(' ' + q)) rank += 50;
    else if (nt.includes(' ' + q)) rank += 25;
    rank += (it[8] || 0) * 2 + Math.min(it[5] ? (it[5] - 1990) / 10 : 0, 4);
    hits.push([rank, it]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  return hits.slice(0, limit).map(h => fromCatalog(h[1]));
}

// Recherche hors ligne dans les fiches déjà vues (utile pour les mangas)
export async function searchSeen(term, kind) {
  const q = norm(term).split(' ').filter(Boolean);
  if (!q.length) return [];
  const all = await db.all('media');
  return all.filter(m => (kind === 'all' || m.kind === kind) &&
    q.every(t => norm(m.title + ' ' + (m.altTitles || []).join(' ')).includes(t))).slice(0, 60);
}

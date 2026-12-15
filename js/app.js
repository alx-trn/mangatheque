import { db } from './db.js';
import * as S from './sources.js';
import * as Sync from './sync.js';

const VERSION = '3.5.3';

// ================= État =================
const $main = document.getElementById('main');
const $modal = document.getElementById('modal');
const lib = new Map();          // bibliothèque : key -> fiche
const coverUrls = new Map();    // key -> objectURL des couvertures enregistrées
const seen = new Map();         // fiches vues pendant la session (résultats, recos…)
const P = Object.assign({ theme: 'auto', titleLang: 'romaji', libKind: 'all', libStatus: 'all', libSort: 'updated', libView: 'grid', exKind: 'anime', calMode: 'mine' },
  JSON.parse(localStorage.getItem('prefs2') || '{}'));
const savePrefs = () => localStorage.setItem('prefs2', JSON.stringify(P));
const ex = { term: '', genre: '', format: '', year: '', season: '', airing: '', sort: '', page: 1, items: [], hasNext: false, mode: '', loading: false, err: '', showFilters: false };
const libQ = { q: '', genre: '', label: '' };

const KINDS = { anime: 'Animes', manga: 'Mangas', film: 'Films' };
const KIND1 = { anime: 'Anime', manga: 'Manga', film: 'Film' };
const STATUSES = ['current', 'planning', 'completed', 'paused', 'dropped'];
const stLabel = (s, k) => ({ current: k === 'manga' ? 'En lecture' : 'En cours', planning: k === 'manga' ? 'À lire' : 'À voir', completed: k === 'film' ? 'Vu' : 'Terminé', paused: 'En pause', dropped: 'Abandonné' }[s] || s);
const FMT = { TV: 'Série TV', TV_SHORT: 'Format court', MOVIE: 'Film', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Spécial', MUSIC: 'Clip', MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot', CUSTOM: 'Ajout perso' };
const AIR = { RELEASING: 'En cours de parution', FINISHED: 'Terminé', NOT_YET_RELEASED: 'À venir', CANCELLED: 'Annulé', HIATUS: 'En pause' };
const SEASONS = { WINTER: 'Hiver', SPRING: 'Printemps', SUMMER: 'Été', FALL: 'Automne' };
const GENRES = { Action: 'Action', Adventure: 'Aventure', Comedy: 'Comédie', Drama: 'Drame', Ecchi: 'Ecchi', Fantasy: 'Fantasy', Horror: 'Horreur', 'Mahou Shoujo': 'Magical girl', Mecha: 'Mecha', Music: 'Musique', Mystery: 'Mystère', Psychological: 'Psychologique', Romance: 'Romance', 'Sci-Fi': 'Science-fiction', 'Slice of Life': 'Tranche de vie', Sports: 'Sport', Supernatural: 'Surnaturel', Thriller: 'Thriller' };
const unit = (k, n = 2) => k === 'manga' ? (n > 1 ? 'chapitres' : 'chapitre') : (n > 1 ? 'épisodes' : 'épisode');
const short = k => k === 'manga' ? 'ch.' : 'ép.';

// ================= Utilitaires =================
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const enc = k => encodeURIComponent(k);
let toastT;
function toast(msg, action) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('show'); void t.offsetWidth;
  t.classList.toggle('act', !!action);
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.classList.remove('show'); action.fn(); }; t.append(b); }
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 4500 : 2600);
}
const I = (d, extra = '') => `<svg class="i" viewBox="0 0 24 24" ${extra}>${d}</svg>`;
const ICON = {
  quiz: I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 015 .8c0 1.8-2.5 2.2-2.5 4M12 17.2v.3"/>'), moon: I('<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>'), camera: I('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  dl: I('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'), save: I('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  book: I('<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 20.5A2.5 2.5 0 016.5 18H20v3H6.5"/>'),
  phone: I('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'), palette: I('<path d="M12 3a9 9 0 100 18c1.1 0 1.6-.8 1.6-1.6 0-1.3-1-1.5-1-2.6 0-.9.7-1.6 1.6-1.6H17a4 4 0 004-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  info: I('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'), warn: I('<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17h.01"/>'),
  share: I('<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a1 1 0 001 1h12a1 1 0 001-1v-7"/>'), flame: I('<path d="M12 21c-4 0-7-2.7-7-6.5 0-3.5 2.6-5.4 3.6-8.5 2.2 1.4 3 3.3 3 5 .9-.6 1.6-1.8 1.7-3.3 2.6 1.8 4.7 4.6 4.7 7.2 0 3.6-2.8 6.1-6 6.1z"/>'),
  play: I('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'), check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), star: I('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z"/>'),
  heart: I('<path d="M12 20s-7.5-4.4-7.5-10A4.5 4.5 0 0112 7a4.5 4.5 0 017.5 3c0 5.6-7.5 10-7.5 10z"/>'), trash: I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'), tag: I('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3" fill="currentColor"/>'),
  clock: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  check2: I('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'), x2: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'), minus: I('<path d="M5 12h14"/>'), back: I('<path d="M15 18l-6-6 6-6"/>'),
  search: I('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'), filter: I('<path d="M4 6h16M7 12h10M10 18h4"/>'),
  grid: I('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  list: I('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'), dice: I('<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r=".8" fill="currentColor"/><circle cx="15" cy="15" r=".8" fill="currentColor"/><circle cx="15" cy="9" r=".8" fill="currentColor"/><circle cx="9" cy="15" r=".8" fill="currentColor"/>'),
  edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/>'), ext: I('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>'),
  sync: I('<path d="M20 11a8 8 0 00-14.3-4.9L4 8"/><path d="M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16"/><path d="M20 20v-4h-4"/>'), target: I('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>'),
  layers: I('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  bell: I('<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 004 0"/>'), cal: I('<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
  scan: I('<path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/>'), flag: I('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  image: I('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5-5 3 3 3-3 5 5"/>'), eye: I('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  wifi: I('<path d="M2 2l20 20M8.5 16.5a5 5 0 017 0M5 12.9a10 10 0 015.2-2.8M19 12.9a10 10 0 00-2.4-1.7M12 20h.01"/>'),
};

const titleOf = e => (P.titleLang === 'en' && e.titleEn) || (P.titleLang === 'ja' && e.titleJa) || e.title;
const altOf = e => [e.title, e.titleEn, e.titleJa, ...(e.altTitles || [])].filter((t, i, a) => t && t !== titleOf(e) && a.indexOf(t) === i);
function initials(t) { return h((t || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '?'); }
function art(e, big) {
  const src = coverUrls.get(e.key) || (big ? e.cover : (e.coverSm || e.cover));
  const ph = `<div class="ph">${initials(titleOf(e))}<small>${h(KIND1[e.kind] || '')}</small></div>`;
  if (!src) return ph;
  return `<img src="${h(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'${initials(titleOf(e))}'}))">`;
}
function rel(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return "à l'instant"; if (d < 3600) return `il y a ${Math.floor(d / 60)} min`; if (d < 86400) return `il y a ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 7) return `il y a ${Math.floor(d / 86400)} j`; return new Date(ts).toLocaleDateString('fr');
}
function countdown(sec) {
  const d = sec - Date.now() / 1000;
  if (d <= 0) return 'disponible';
  const j = Math.floor(d / 86400), hh = Math.floor(d % 86400 / 3600), m = Math.floor(d % 3600 / 60);
  return j ? `dans ${j} j ${hh} h` : hh ? `dans ${hh} h ${m} min` : `dans ${m} min`;
}
const remember = items => items.forEach(i => { if (!seen.has(i.key) || !seen.get(i.key).synopsis) seen.set(i.key, i); });

// ================= Données =================
async function boot() {
  const [items, keys] = await Promise.all([db.all('library'), db.keys('covers')]);
  items.forEach(e => lib.set(e.key, e));
  for (const k of keys) { const b = await db.get('covers', k); if (b instanceof Blob) coverUrls.set(k, URL.createObjectURL(b)); }
}

const coverQueue = []; let coverBusy = 0;
function storeCover(e) { if (e.cover && !coverUrls.has(e.key)) { coverQueue.push(e); pumpCovers(); } }
async function pumpCovers() {
  while (coverBusy < 3 && coverQueue.length) {
    const e = coverQueue.shift(); coverBusy++;
    (async () => {
      try {
        const r = await fetch(e.cover, { mode: 'cors', referrerPolicy: 'no-referrer' });
        if (!r.ok) throw 0;
        const b = await r.blob(); await db.put('covers', b, e.key); coverUrls.set(e.key, URL.createObjectURL(b));
      } catch {
        try { const c = await caches.open('covers-v1'); await c.put(e.cover, await fetch(e.cover, { mode: 'no-cors', referrerPolicy: 'no-referrer' })); } catch {}
      }
    })().finally(() => { coverBusy--; pumpCovers(); });
  }
}

function log(e, type, value) {
  if (type === 'remove') { tomb(e.key); syncSoon(); }
  db.add('history', { key: e.key, title: e.title, kind: e.kind, type, value, at: Date.now() }).catch(() => {});
}

async function save(e, { quiet } = {}) {
  e.updatedAt = Date.now();
  lib.set(e.key, e);
  await db.put('library', e);
  syncSoon(); checkBadgesSoon();
  if (!quiet) refresh();
}

const LIB_FIELDS = ['key', 'kind', 'anilistId', 'malId', 'title', 'titleEn', 'titleJa', 'altTitles', 'format', 'year', 'season', 'total', 'volumes', 'duration', 'cover', 'coverSm', 'color', 'banner', 'score', 'genres', 'airing', 'nextEp', 'synopsis', 'studios', 'tags'];
function pick(m) { const o = {}; LIB_FIELDS.forEach(f => { if (m[f] !== undefined) o[f] = m[f]; }); return o; }

async function addToLib(m, status = 'planning', extra = {}) {
  if (lib.has(m.key)) return lib.get(m.key);
  const e = { ...pick(m), status, progress: 0, volProgress: 0, owned: 0, rating: 0, notes: '', favorite: false, rewatch: 0,
    startDate: status === 'current' ? today() : '', endDate: '', addedAt: Date.now(), ...extra };
  if (status === 'completed' && !extra.progress) { e.progress = e.total || (e.kind === 'film' ? 1 : 0); e.endDate = e.endDate || today(); }
  await save(e, { quiet: true });
  log(e, 'add', status);
  storeCover(e);
  navigator.storage?.persist?.().catch(() => {});
  return e;
}

function setProgress(e, v) {
  v = Math.max(0, Math.round(Number(v) || 0));
  if (e.total) v = Math.min(v, e.total);
  const before = e.progress || 0;
  e.progress = v;
  if (v > 0 && e.status === 'planning') { e.status = 'current'; if (!e.startDate) e.startDate = today(); }
  if (e.total && v >= e.total && e.status !== 'completed') { e.status = 'completed'; if (!e.endDate) e.endDate = today(); log(e, 'status', 'completed'); }
  if (v !== before) log(e, 'progress', v);
}
async function plusOne(key) {
  const e = lib.get(key); if (!e) return;
  const before = { progress: e.progress, status: e.status, startDate: e.startDate, endDate: e.endDate };
  setProgress(e, (e.progress || 0) + 1);
  await save(e);
  const undo = { label: 'Annuler', fn: async () => { Object.assign(e, before); await save(e); toast('Annulé'); } };
  if (e.status !== 'completed') toast(`${titleOf(e)} · ${e.progress}${e.total ? '/' + e.total : ''} ${short(e.kind)}`, undo);
  else { toast(`« ${titleOf(e)} » terminé ! 🎉`, undo); askRating(e); }
}
async function quickAdd(key) {
  if (ex.term) rememberSearch(ex.term);
  const m = seen.get(key) || await db.get('media', key);
  if (!m) return;
  if (lib.has(key)) { location.hash = '#/m/' + enc(key); return; }
  await addToLib(m, 'planning');
  toast(`Ajouté à « ${stLabel('planning', m.kind)} »`, { label: 'Modifier', fn: () => openSheet(key) });
  refresh();
}

// ================= Routage =================
const routeParts = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/');
function render() {
  const [r, arg] = routeParts();
  document.querySelectorAll('.rail a[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === r || (r === 'm' && a.dataset.r === prevTab)));
  if (r !== 'm') prevTab = r;
  document.body.dataset.route = r;
  const view = { home: vHome, library: vLibrary, explore: vExplore, calendar: vCalendar, profile: vProfile, m: () => vDetail(decodeURIComponent(arg || '')), season: () => vSeason(arg), studio: () => vPerson('studio', arg), staff: () => vPerson('staff', arg), lists: vLists, list: () => vList(arg), soir: vSoir, quiz: vQuiz }[r] || vHome;
  view();
  if (r === 'explore' && arg === 'search') setTimeout(() => document.getElementById('x-q')?.focus(), 80);
  $main.classList.remove('enter'); void $main.offsetWidth; $main.classList.add('enter');
  syncAppbar();
}
// Barre de titre compacte qui apparaît au défilement
const $ab = document.getElementById('appbar');
function syncAppbar() {
  if (!$ab) return;
  const r = routeParts()[0];
  const t = r === 'm' ? $main.querySelector('.d-head h1')?.textContent : $main.querySelector('.top h1')?.textContent;
  $ab.querySelector('.ab-t').textContent = t || 'Mangathèque';
  $ab.classList.toggle('has-back', r === 'm');
  document.body.classList.toggle('scrolled', scrollY > (r === 'm' ? 220 : 56));
}
addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > (routeParts()[0] === 'm' ? 220 : 56)), { passive: true });
$ab?.querySelector('.ab-back')?.addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = '#/' + prevTab; });
$ab?.querySelector('.ab-t')?.addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
let prevTab = 'home';
function refresh() { const y = scrollY; render(); requestAnimationFrame(() => scrollTo(0, y)); }
const scrollMem = new Map();
let curHash = location.hash;
addEventListener('scroll', () => { scrollMem.set(curHash, scrollY); }, { passive: true });
addEventListener('hashchange', () => {
  const from = curHash; curHash = location.hash;
  const back = from.startsWith('#/m/') && !location.hash.startsWith('#/m/') && scrollMem.has(location.hash);
  const y = scrollMem.get(location.hash);
  render();
  if (back) { requestAnimationFrame(() => scrollTo(0, y)); setTimeout(() => { if (Math.abs(scrollY - y) > 40) scrollTo(0, y); }, 400); }
  else scrollTo(0, 0);
});

// Délégation globale des clics
document.addEventListener('click', ev => {
  const plus = ev.target.closest('[data-plus]');
  if (plus && libSel && plus.closest('#l-body')) { ev.preventDefault(); ev.stopPropagation(); plus.closest('[data-open]')?.click(); return; }
  if (plus) { ev.preventDefault(); ev.stopPropagation(); plusOne(plus.dataset.plus); return; }
  const qa = ev.target.closest('[data-quick]');
  if (qa) { ev.preventDefault(); ev.stopPropagation(); quickAdd(qa.dataset.quick); return; }
  const nav = ev.target.closest('[data-sh]');
  if (nav) {
    ev.preventDefault(); ev.stopPropagation();
    const sh = nav.closest('.shelf-w').querySelector('.shelf, .hero-track');
    const step = sh.classList.contains('hero-track') ? heroStep(sh) : Math.max(160, sh.clientWidth * .8);
    sh.scrollBy({ left: Number(nav.dataset.sh) * step, behavior: 'smooth' }); return;
  }
  const dot = ev.target.closest('[data-hd]');
  if (dot) { ev.preventDefault(); ev.stopPropagation(); const tr = dot.closest('.hero-c').querySelector('.hero-track'); tr.scrollTo({ left: Number(dot.dataset.hd) * heroStep(tr), behavior: 'smooth' }); return; }
  const op = ev.target.closest('[data-open]');
  if (op && libSel && op.closest('#l-body')) { ev.preventDefault(); const k = op.dataset.open; libSel.has(k) ? libSel.delete(k) : libSel.add(k); op.classList.toggle('sel', libSel.has(k)); drawSelBar(); return; }
  if (op) { ev.preventDefault(); location.hash = '#/m/' + enc(op.dataset.open); }
});

// ================= Composants =================
function poster(e, { browse = false } = {}) {
  const L = lib.get(e.key);
  const x = L || e;
  const pct = L ? (L.total ? Math.min(100, 100 * L.progress / L.total) : L.status === 'completed' ? 100 : 0) : 0;
  let meta;
  if (L && !browse) meta = L.kind === 'film' ? stLabel(L.status, 'film') : `${L.progress || 0}${L.total ? '/' + L.total : ''} ${short(L.kind)}${L.rating ? ' · ★ ' + L.rating : ''}`;
  else meta = [FMT[x.format] || KIND1[x.kind], x.year].filter(Boolean).join(' · ');
  const canPlus = L && !browse && L.kind !== 'film' && L.status !== 'completed' && !(L.total && L.progress >= L.total);
  return `<div class="poster fade-in" data-open="${h(e.key)}">
    <div class="art">${art(x)}
      ${L ? `<span class="tag s-${L.status}"><span class="dot"></span>${h(stLabel(L.status, L.kind))}</span>` : ''}
      ${L?.favorite ? '<span class="heart">❤️</span>' : L?.prio === 1 && L.status === 'planning' ? `<span class="prio-b" aria-label="Priorité haute">${ICON.flag}</span>` : ''}
      ${!L && x.score ? `<span class="score">★ ${x.score.toFixed(1)}</span>` : ''}
      ${canPlus ? `<button class="plus" data-plus="${h(e.key)}" aria-label="Ajouter 1 ${unit(L.kind, 1)}">+1</button>` : ''}
      ${browse ? (L ? `<span class="add in" aria-label="Dans ma bibliothèque">${ICON.check}</span>` : `<button class="add" data-quick="${h(e.key)}" aria-label="Ajouter à ma liste">${ICON.plus}</button>`) : ''}
      ${L && !browse ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ''}
    </div>
    <div class="t">${h(titleOf(x))}</div><div class="m">${h(meta)}</div></div>`;
}
function listRow(e) {
  const pct = e.total ? Math.min(100, 100 * e.progress / e.total) : e.status === 'completed' ? 100 : 0;
  const canPlus = e.kind !== 'film' && e.status !== 'completed' && !(e.total && e.progress >= e.total);
  return `<div class="li" data-open="${h(e.key)}"><div class="art">${art(e)}</div>
    <div class="info"><div class="t">${h(titleOf(e))}</div>
      <div class="m s-${e.status}"><span class="dot"></span>${h(stLabel(e.status, e.kind))} · ${e.kind === 'film' ? (FMT[e.format] || 'Film') : `${e.progress || 0}${e.total ? '/' + e.total : ''} ${short(e.kind)}`}${e.rating ? ' · ★ ' + e.rating : ''}</div>
      <div class="pbar"><i style="width:${pct}%"></i></div></div>
    ${canPlus ? `<button class="iconbtn shu" data-plus="${h(e.key)}" aria-label="+1">+1</button>` : ''}</div>`;
}
const top = (title, sub = '', right = '') => `<div class="top"><div class="grow">${sub ? `<div class="sub">${sub}</div>` : ''}<h1>${title}</h1></div>${right}</div>`;
const shelf = (items, cls = '') => `<div class="shelf-w"><div class="shelf ${cls}">${items.join('')}</div><div class="scrub"><button class="sb-btn" data-sh="-1" aria-label="Précédent">${ICON.back}</button><div class="sb-track"><i></i></div><button class="sb-btn nx" data-sh="1" aria-label="Suivant">${ICON.back}</button></div></div>`;
// Flèches gauche/droite + centrage des rangées courtes
function syncShelf(sh) {
  const w = sh.parentElement; if (!w?.classList.contains('shelf-w')) return;
  const max = sh.scrollWidth - sh.clientWidth;
  w.classList.toggle('fit', max <= 2);
  w.classList.toggle('at-start', sh.scrollLeft <= 4);
  w.classList.toggle('at-end', sh.scrollLeft >= max - 4);
  const th = w.querySelector(':scope>.scrub .sb-track i');
  if (th && max > 2) { const f = sh.clientWidth / sh.scrollWidth; th.style.width = (f * 100) + '%'; th.style.transform = `translateX(${(sh.scrollLeft / max) * (1 / f - 1) * 100}%)`; }
}
// Glisser à la souris (PC) + barre de défilement cliquable / déplaçable
let dragMoved = false;
document.addEventListener('pointerdown', ev => {
  if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
  const track = ev.target.closest('.sb-track');
  const sh = track ? track.closest('.shelf-w').querySelector('.shelf, .hero-track') : ev.target.closest('.shelf, .hero-track');
  if (!sh) return;
  const max = sh.scrollWidth - sh.clientWidth;
  if (track) {
    const r = track.getBoundingClientRect();
    const jump = x => { sh.style.scrollBehavior = 'auto'; sh.style.scrollSnapType = 'none'; sh.scrollLeft = Math.max(0, Math.min(1, (x - r.left) / r.width)) * max; };
    jump(ev.clientX); ev.preventDefault();
    const mv = e => jump(e.clientX), up = () => { sh.style.scrollBehavior = ''; sh.style.scrollSnapType = ''; removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); return;
  }
  const x0 = ev.clientX, l0 = sh.scrollLeft;
  dragMoved = false;
  const mv = e => {
    const dx = e.clientX - x0;
    if (!dragMoved && Math.abs(dx) < 6) return;
    if (!dragMoved) { dragMoved = true; sh.style.scrollSnapType = 'none'; sh.style.scrollBehavior = 'auto'; sh.classList.add('dragging'); }
    sh.scrollLeft = l0 - dx;
  };
  const up = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
    if (dragMoved) { sh.classList.remove('dragging'); sh.style.scrollBehavior = ''; sh.style.scrollSnapType = ''; setTimeout(() => { dragMoved = false; }, 0); }
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
});
document.addEventListener('click', ev => { if (dragMoved) { ev.preventDefault(); ev.stopPropagation(); dragMoved = false; } }, true);
document.addEventListener('dragstart', ev => { if (ev.target.closest?.('.shelf, .hero-track')) ev.preventDefault(); });
function initShelves(root = $main) {
  root.querySelectorAll('.shelf, .hero-track').forEach(sh => {
    if (!sh._init) { sh._init = 1; sh.addEventListener('scroll', () => { syncShelf(sh); if (sh.classList.contains('hero-track')) syncHero(sh); }, { passive: true }); shelfRO.observe(sh); }
    syncShelf(sh);
  });
}
const shelfRO = new ResizeObserver(es => es.forEach(e => syncShelf(e.target)));
new MutationObserver(() => requestAnimationFrame(() => initShelves())).observe($main, { childList: true, subtree: true });
const heroStep = tr => (tr.firstElementChild?.offsetWidth || tr.clientWidth) + (parseFloat(getComputedStyle(tr).columnGap) || 0);
function syncHero(tr) {
  const i = Math.round(tr.scrollLeft / Math.max(1, heroStep(tr)));
  tr.parentElement.querySelectorAll('.hero-dots button').forEach((b, k) => b.classList.toggle('on', k === i));
}
const skelShelf = n => shelf(Array.from({ length: n }, () => `<div class="poster"><div class="art skel"></div><div class="t skel" style="height:14px;border-radius:6px"></div></div>`));

// Petites réponses AniList gardées pour l'affichage hors ligne
async function cached(key, maxAgeMin, fn) {
  const c = await db.get('cache', key).catch(() => null);
  if (c && (Date.now() - c.at < maxAgeMin * 6e4 || !navigator.onLine)) return c.data;
  try { const data = await fn(); db.put('cache', { at: Date.now(), data }, key); return data; }
  catch (e) { if (c) return c.data; throw e; }
}

// ================= Accueil =================
async function vHome() {
  const all = [...lib.values()];
  const current = all.filter(e => e.status === 'current').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const planning = all.filter(e => e.status === 'planning').sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  const heroes = current.slice(0, 10);
  const year = new Date().getFullYear();
  const doneYear = all.filter(e => e.status === 'completed' && (e.endDate || '').startsWith(String(year))).length;
  const eps = all.filter(e => e.kind === 'anime').reduce((s, e) => s + (e.progress || 0), 0);
  const ch = all.filter(e => e.kind === 'manga').reduce((s, e) => s + (e.progress || 0), 0);
  const hr = new Date().getHours();
  const hello = hr < 5 ? 'Bonne nuit' : hr < 18 ? 'Bonjour' : 'Bonsoir';
  const aired = e => e.nextEp ? (e.nextEp.at * 1000 <= Date.now() ? e.nextEp.ep : e.nextEp.ep - 1) : 0;
  const fresh = all.filter(e => e.kind === 'anime' && e.status === 'current' && aired(e) > (e.progress || 0) && aired(e) - (e.progress || 0) <= 3);
  const lastB = Number(localStorage.getItem('lastBackup') || 0);
  const needBackup = lib.size >= 10 && Date.now() - lastB > 30 * 864e5 && Date.now() - Number(localStorage.getItem('backupSnooze') || 0) > 7 * 864e5;
  const upcoming = all.filter(e => e.nextEp && e.nextEp.at * 1000 > Date.now() && ['current', 'planning', 'paused'].includes(e.status)).sort((a, b) => a.nextEp.at - b.nextEp.at);
  $main.innerHTML = `
    <div class="top"><span class="hanko" aria-hidden="true">漫</span><div class="grow"><div class="sub">${hello} · ${new Date().toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Mangathèque</h1><div class="h-chips"><span id="h-streak"></span>${current.length ? `<a class="soir-chip" href="#/soir">${ICON.moon}Mode soirée</a>` : ''}</div></div>
      <a class="iconbtn" href="#/explore" aria-label="Rechercher">${ICON.search}</a>${seasonDeco()}</div>
    ${heroes.length ? heroCarousel(heroes)
      : `<div class="empty-hero"><span class="hanko" style="margin:0 auto">始</span><h3>${lib.size ? 'Rien en cours' : 'Commence ta collection'}</h3>
          <p class="muted">${lib.size ? 'Lance un titre de ta liste « À voir », ou trouve ta prochaine pépite.' : 'Ajoute les animes, mangas et films que tu as vus ou lus. Tout reste sur ton appareil, même hors ligne.'}</p>
          <div class="row" style="justify-content:center;margin-top:14px"><a class="btn shu" href="#/explore">${ICON.search} Explorer le catalogue</a>${lib.size ? '' : `<a class="btn" href="#/profile/settings">Importer ma liste</a>`}</div></div>`}
    <div class="h-duo">${goalCard()}${lib.size ? `<button class="fr-btn pick-c" id="h-pick"><span class="pi">${ICON.dice}</span><span class="grow"><b>Que regarder ce soir ?</b><span class="tiny muted">Une idée tirée de ta liste, selon ton temps dispo</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</button>` : ''}</div>
    ${marathonShelf()}
    <div id="h-vol"></div>
    ${needBackup ? `<div class="notice" style="align-items:center">💾<div class="grow">${lastB ? 'Ta dernière sauvegarde date de plus d\'un mois.' : 'Tu n\'as encore jamais sauvegardé ta bibliothèque.'} Tes données ne sont que sur cet appareil.</div><button class="btn sm shu" id="h-bk">Sauvegarder</button><button class="btn sm ghost" id="h-bk-x" aria-label="Plus tard">Plus tard</button></div>` : ''}
    ${fresh.length ? `<h2 class="sec">Nouveaux épisodes <small>sortis au Japon</small></h2>${shelf(fresh.map(e => `<div class="poster" data-open="${h(e.key)}"><div class="art">${art(e)}<span class="tag s-completed"><span class="dot"></span>Ép. ${(e.progress || 0) + 1} dispo</span><button class="plus" data-plus="${h(e.key)}" aria-label="Épisode vu">+1</button></div><div class="t">${h(titleOf(e))}</div><div class="m">vu ${e.progress || 0}/${e.total || '?'}</div></div>`))}` : ''}
    ${current.length > heroes.length ? `<h2 class="sec">Aussi en cours <small>${current.length - heroes.length}</small><a class="more" href="#/library" data-st="current">Tout voir</a></h2>${shelf(current.slice(heroes.length, 40).map(e => poster(e)))}` : ''}
    ${upcoming.length ? `<h2 class="sec">Prochains épisodes <small>diffusion japonaise</small></h2>${shelf(upcoming.slice(0, 15).map(e => posterNext(e)))}` : ''}
    ${planning.length ? `<h2 class="sec">Ta liste <small>${planning.length} à découvrir</small><a class="more" href="#/library" data-plan>Tout voir</a></h2>${shelf(planning.slice(0, 20).map(e => poster(e)))}` : ''}
    <div id="h-reco"></div>
    <div id="h-online"></div>`;
  $main.querySelector('[data-plan]')?.addEventListener('click', () => { P.libStatus = 'planning'; savePrefs(); });
  $main.querySelector('#h-pick')?.addEventListener('click', openPicker);
  $main.querySelector('#h-bk')?.addEventListener('click', () => { exportJSON(); setTimeout(vHome, 300); });
  $main.querySelector('#h-bk-x')?.addEventListener('click', () => { localStorage.setItem('backupSnooze', Date.now()); vHome(); });
  $main.querySelector('[data-st]')?.addEventListener('click', () => { P.libStatus = 'current'; savePrefs(); });
  activity().then(a => { const el = document.getElementById('h-streak'); if (el && a.streak >= 2) el.innerHTML = `<a class="streak" href="#/profile">${ICON.flame}${a.streak} jours d'affilée</a>`; });
  homeRecos();
  homeVolumes();
  homeOnline();
  refreshAiring();
}
function heroSlide(hero) {
  const left = timeLeft(hero);
  return `<div class="hero" data-open="${h(hero.key)}">
    <div class="bg" style="background-image:url('${h(hero.banner || coverUrls.get(hero.key) || hero.cover)}')"></div>
    <div class="in"><div class="cv">${art(hero, true)}</div>
      <div class="grow" style="min-width:0"><div class="kick">Reprendre ${hero.kind === 'manga' ? 'la lecture' : 'le visionnage'}</div>
        <h3>${h(titleOf(hero))}</h3>
        <div class="small hero-meta">${hero.kind === 'manga' ? 'Chapitre' : 'Épisode'} ${hero.progress || 0}${hero.total ? ' sur ' + hero.total : ''}${hero.nextEp && hero.nextEp.at * 1000 > Date.now() ? ` · <span class="nw">prochain ${countdown(hero.nextEp.at)}</span>` : ''}${left ? ` · <span class="nw">encore ${left}</span>` : ''}</div>
        <div class="pbar"><i style="width:${hero.total ? Math.min(100, 100 * hero.progress / hero.total) : 0}%"></i></div>
        ${hero.kind !== 'film' ? `<button class="btn shu" data-plus="${h(hero.key)}">${ICON.plus} ${hero.kind === 'manga' ? 'Chapitre' : 'Épisode'} ${(hero.progress || 0) + 1} ${hero.kind === 'manga' ? 'lu' : 'vu'}</button>` : ''}
      </div></div></div>`;
}
function heroCarousel(list) {
  if (list.length === 1) return `<div class="hero-c single">${heroSlide(list[0])}</div>`;
  return `<div class="hero-c shelf-w">
    <div class="hero-track">${list.map(heroSlide).join('')}</div>
    <div class="hero-dots"><button class="sb-btn" data-sh="-1" aria-label="Précédent">${ICON.back}</button>${list.map((e, k) => `<button data-hd="${k}" class="${k ? '' : 'on'}" aria-label="${h(titleOf(e))}"></button>`).join('')}<button class="sb-btn nx" data-sh="1" aria-label="Suivant">${ICON.back}</button></div></div>`;
}
// Temps restant estimé (animes) : épisodes restants × durée
function timeLeft(e) {
  if (e.kind !== 'anime' || !e.total || !e.duration) return '';
  const min = (e.total - (e.progress || 0)) * e.duration;
  if (min <= 0) return '';
  const hh = Math.floor(min / 60), mm = Math.round(min % 60);
  return hh ? `~${hh} h${mm ? ' ' + String(mm).padStart(2, '0') : ''}` : `~${mm} min`;
}
function posterNext(e) {
  return `<div class="poster" data-open="${h(e.key)}"><div class="art">${art(e)}<span class="tag s-current"><span class="dot"></span>Ép. ${e.nextEp.ep}</span></div>
    <div class="t">${h(titleOf(e))}</div><div class="m" style="color:var(--shu);font-weight:700">${countdown(e.nextEp.at)}</div></div>`;
}
async function homeOnline() {
  const box = document.getElementById('h-online'); if (!box) return;
  const season = curSeason();
  const sections = [
    ['tr-anime', 'Tendances anime', 'au Japon cette semaine', () => S.explore({ kind: 'anime', sort: 'TRENDING_DESC' })],
    ['season', `Saison ${SEASONS[season.season].toLowerCase()} ${season.year}`, 'les nouveautés', () => S.explore({ kind: 'anime', season: season.season, year: season.year, sort: 'POPULARITY_DESC' })],
    ['tr-manga', 'Tendances manga', 'les plus lus', () => S.explore({ kind: 'manga', sort: 'TRENDING_DESC' })],
    ['tr-film', 'Films populaires', 'cinéma d\'animation japonais', () => S.explore({ kind: 'film', sort: 'POPULARITY_DESC' })],
  ];
  box.innerHTML = sections.map(([id, t, s]) => `<h2 class="sec">${t} <small>${s}</small>${id === 'season' ? '<a class="more" href="#/season">Tout voir</a>' : ''}</h2><div id="hs-${id}">${skelShelf(8)}</div>`).join('');
  for (const [id, , , fn] of sections) {
    try {
      const res = await cached('home-' + id, 180, fn);
      remember(res.items);
      const el = document.getElementById('hs-' + id);
      if (el) el.innerHTML = shelf(res.items.slice(0, 20).map(m => poster(m, { browse: true })));
    } catch {
      const el = document.getElementById('hs-' + id);
      if (el) el.innerHTML = `<p class="muted small">Disponible avec une connexion.</p>`;
    }
  }
}
function curSeason(d = new Date()) {
  const m = d.getMonth();
  return { season: m < 3 ? 'WINTER' : m < 6 ? 'SPRING' : m < 9 ? 'SUMMER' : 'FALL', year: d.getFullYear() };
}
// Met à jour les dates des prochains épisodes des animes suivis (au plus toutes les 3 h)
async function refreshAiring(force) {
  if (!navigator.onLine) return;
  const last = Number(localStorage.getItem('airingAt') || 0);
  if (!force && Date.now() - last < 3 * 3600e3) return;
  const list = [...lib.values()].filter(e => e.anilistId && e.key.startsWith('A-al') && ['current', 'planning', 'paused'].includes(e.status) && e.airing !== 'FINISHED');
  if (!list.length) return;
  localStorage.setItem('airingAt', Date.now());
  try {
    for (let i = 0; i < list.length; i += 50) {
      const q = `query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids){ id status episodes nextAiringEpisode{airingAt episode} } } }`;
      const d = await S.gql(q, { ids: list.slice(i, i + 50).map(e => e.anilistId) });
      for (const m of d.Page.media) {
        const e = lib.get('A-al-' + m.id); if (!e) continue;
        e.airing = m.status; if (m.episodes) e.total = m.episodes;
        e.nextEp = m.nextAiringEpisode ? { at: m.nextAiringEpisode.airingAt, ep: m.nextAiringEpisode.episode } : null;
        await db.put('library', e);
      }
    }
    if (routeParts()[0] === 'home') refresh();
  } catch {}
  checkNewEpisodes();
}

// ================= Bibliothèque =================
function vLibrary() {
  const all = [...lib.values()];
  const byKind = all.filter(e => P.libKind === 'all' || e.kind === P.libKind);
  const counts = { all: byKind.length, fav: byKind.filter(e => e.favorite).length };
  STATUSES.forEach(s => counts[s] = byKind.filter(e => e.status === s).length);
  const genres = [...new Set(byKind.flatMap(e => e.genres || []))].sort();
  let list = byKind;
  if (P.libStatus === 'fav') list = list.filter(e => e.favorite); else if (P.libStatus !== 'all') list = list.filter(e => e.status === P.libStatus);
  if (libQ.genre) list = list.filter(e => (e.genres || []).includes(libQ.genre));
  if (libQ.label) list = list.filter(e => (e.labels || []).includes(libQ.label));
  const labels = [...new Set(byKind.flatMap(e => e.labels || []))].sort();
  const q = S.norm(libQ.q);
  if (q) list = list.filter(e => q.split(' ').every(t => S.norm([e.title, e.titleEn, e.titleJa, ...(e.altTitles || [])].join(' ')).includes(t)));
  const sorters = {
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0), added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    title: (a, b) => titleOf(a).localeCompare(titleOf(b), 'fr'), rating: (a, b) => (b.rating || 0) - (a.rating || 0) || titleOf(a).localeCompare(titleOf(b), 'fr'),
    next: (a, b) => (a.nextEp?.at || 9e12) - (b.nextEp?.at || 9e12),
    prio: (a, b) => (b.prio || 0) - (a.prio || 0) || (b.addedAt || 0) - (a.addedAt || 0), short: (a, b) => (planMinutes(a) ?? 9e9) - (planMinutes(b) ?? 9e9),
    year: (a, b) => (b.year || 0) - (a.year || 0), progress: (a, b) => ((b.total ? b.progress / b.total : 0) - (a.total ? a.progress / a.total : 0)),
  };
  list.sort(sorters[P.libSort] || sorters.updated);
  const k = P.libKind === 'all' ? 'anime' : P.libKind;
  const chips = [['all', 'Tout'], ...STATUSES.map(s => [s, stLabel(s, k)]), ['fav', '❤️ Favoris']]
    .map(([s, l]) => `<button class="chip ${P.libStatus === s ? 'on' : ''} ${STATUSES.includes(s) ? 's-' + s : ''}" data-s="${s}">${STATUSES.includes(s) ? '<span class="dot"></span>' : ''}${h(l)} <i>${counts[s] || 0}</i></button>`).join('');
  const body = !lib.size
    ? `<div class="empty"><div class="big">空</div><p><b>Ta bibliothèque est vide.</b></p><p>Trouve tes œuvres dans le catalogue ou importe ta liste AniList / MyAnimeList.</p><div class="row" style="justify-content:center"><a class="btn shu" href="#/explore">Explorer</a><a class="btn" href="#/profile/settings">Importer</a></div></div>`
    : !list.length ? `<div class="empty"><div class="big">無</div>Rien ici avec ces filtres.</div>`
    : P.libView === 'list' ? `<div class="list">${list.map(listRow).join('')}</div>` : `<div class="posters">${list.map(e => poster(e)).join('')}</div>`;
  const focused = document.activeElement?.id === 'l-q';
  $main.innerHTML = `${top('Ma liste', `${lib.size} œuvre${lib.size > 1 ? 's' : ''}`, `${lib.size ? `<button class="iconbtn ${libSel ? 'shu' : ''}" id="l-sel" aria-label="${libSel ? 'Terminer la sélection' : 'Sélectionner plusieurs'}" title="${libSel ? 'Terminer' : 'Sélectionner'}">${libSel ? ICON.x2 : ICON.check2}</button>` : ''}<a class="iconbtn" href="#/lists" aria-label="Mes listes" title="Mes listes et favoris">${ICON.layers}</a><button class="iconbtn" id="l-view" aria-label="Changer l'affichage">${P.libView === 'list' ? ICON.grid : ICON.list}</button><a class="iconbtn shu" href="#/explore" aria-label="Ajouter">${ICON.plus}</a>`)}
    <div class="tabs" id="l-kind">${[['all', 'Tout'], ...Object.entries(KINDS)].map(([k2, v]) => `<button data-k="${k2}" class="${P.libKind === k2 ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="chips" id="l-chips">${chips}</div>
    <div class="libbar">
      <div class="search">${ICON.search}<input class="input" id="l-q" type="search" placeholder="Filtrer…" value="${h(libQ.q)}" autocomplete="off"></div>
      <select class="input" id="l-genre" aria-label="Genre ou étiquette" ><option value="">Tous les genres</option>
        ${labels.length ? `<optgroup label="Mes étiquettes">${labels.map(t => `<option value="L:${h(t)}" ${libQ.label === t ? 'selected' : ''}>🏷 ${h(t)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Genres">${genres.map(g => `<option value="${h(g)}" ${libQ.genre === g ? 'selected' : ''}>${h(GENRES[g] || g)}</option>`).join('')}</optgroup></select>
      <select class="input" id="l-sort" aria-label="Trier">${[['updated', 'Récents'], ['added', 'Ajout'], ['title', 'A → Z'], ['rating', 'Ma note'], ['progress', 'Avancement'], ['next', 'Prochain épisode'], ['year', 'Année'], ['prio', 'Priorité'], ['short', 'Plus court d\'abord']].map(([v, l]) => `<option value="${v}" ${P.libSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
    ${P.libStatus === 'planning' && list.length ? watchlistSummary(list) : ''}
    <div id="l-body" class="${libSel ? 'selecting' : ''}">${body}</div>`;
  if (libSel) { libSel.forEach(k => { if (!lib.has(k)) libSel.delete(k); }); $main.querySelectorAll('#l-body [data-open]').forEach(el => el.classList.toggle('sel', libSel.has(el.dataset.open))); }
  drawSelBar(list);
  $main.querySelector('#l-sel')?.addEventListener('click', () => { libSel = libSel ? null : new Set(); vLibrary(); });
  const qEl = $main.querySelector('#l-q');
  if (focused) { qEl.focus(); qEl.setSelectionRange(qEl.value.length, qEl.value.length); }
  $main.querySelector('#l-kind').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.libKind = b.dataset.k; savePrefs(); vLibrary(); };
  $main.querySelector('#l-chips').onclick = ev => { const b = ev.target.closest('[data-s]'); if (!b) return; P.libStatus = b.dataset.s; savePrefs(); vLibrary(); };
  qEl.oninput = debounce(() => { libQ.q = qEl.value; vLibrary(); }, 200);
  $main.querySelector('#l-genre').onchange = ev => { const v = ev.target.value; libQ.label = v.startsWith('L:') ? v.slice(2) : ''; libQ.genre = v.startsWith('L:') ? '' : v; vLibrary(); };
  $main.querySelector('#l-sort').onchange = ev => { P.libSort = ev.target.value; savePrefs(); vLibrary(); };
  $main.querySelector('#wl-pick')?.addEventListener('click', () => { P.picker = { ...(P.picker || {}), from: 'planning', kind: P.libKind === 'all' ? 'all' : P.libKind }; openPicker(); });
  $main.querySelector('#l-view').onclick = () => { P.libView = P.libView === 'list' ? 'grid' : 'list'; savePrefs(); vLibrary(); };
}

// Sélection multiple : changer le statut ou retirer plusieurs œuvres d'un coup
let libSel = null, selVisible = [];
addEventListener('hashchange', () => { if (!location.hash.startsWith('#/library')) { libSel = null; document.getElementById('selbar')?.remove(); } });
function drawSelBar(list) {
  if (list) selVisible = list.map(e => e.key);
  let bar = document.getElementById('selbar');
  if (!libSel) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'selbar'; bar.className = 'selbar'; document.body.appendChild(bar); }
  const n = libSel.size;
  bar.innerHTML = `<div class="row" style="flex-wrap:nowrap"><b>${n} sélectionnée${n > 1 ? 's' : ''}</b><span class="grow"></span>
      <button class="btn sm ghost" data-b="all">${n && n === selVisible.length ? 'Aucune' : 'Tout'}</button></div>
    <div class="row selacts">
      <select class="input" data-b="status" ${n ? '' : 'disabled'} aria-label="Changer le statut"><option value="">Statut…</option>${STATUSES.map(s => `<option value="${s}">${stLabel(s, 'anime')}</option>`).join('')}</select>
      <button class="btn sm" data-b="fav" ${n ? '' : 'disabled'}>❤️ Favori</button>
      <button class="btn sm danger" data-b="del" ${n ? '' : 'disabled'}>Retirer</button></div>`;
  bar.onclick = async ev => {
    const b = ev.target.closest('button[data-b]'); if (!b) return;
    const items = [...libSel].map(k => lib.get(k)).filter(Boolean);
    if (b.dataset.b === 'all') { libSel = new Set(n && n === selVisible.length ? [] : selVisible); vLibrary(); }
    if (b.dataset.b === 'fav') { const v = !items.every(e => e.favorite); for (const e of items) { e.favorite = v; await save(e, { quiet: true }); } toast(v ? `${items.length} en favoris` : 'Favoris retirés'); libSel = null; vLibrary(); }
    if (b.dataset.b === 'del') {
      const snap = items.map(e => ({ ...e }));
      for (const e of items) { lib.delete(e.key); await db.del('library', e.key); log(e, 'remove'); }
      libSel = null; vLibrary();
      toast(`${snap.length} œuvre${snap.length > 1 ? 's' : ''} retirée${snap.length > 1 ? 's' : ''}`, { label: 'Annuler', fn: async () => { for (const e of snap) { lib.set(e.key, e); await db.put('library', e); } toast('Restaurées'); refresh(); } });
    }
  };
  bar.querySelector('[data-b=status]').onchange = async ev => {
    const st = ev.target.value; if (!st) return;
    const items = [...libSel].map(k => lib.get(k)).filter(Boolean);
    for (const e of items) {
      if (e.status === st) continue;
      e.status = st;
      if (st === 'current' && !e.startDate) e.startDate = today();
      if (st === 'completed') { if (e.total) e.progress = e.total; else if (e.kind === 'film') e.progress = 1; if (!e.endDate) e.endDate = today(); }
      log(e, 'status', st); await save(e, { quiet: true });
    }
    toast(`${items.length} → ${stLabel(st, 'anime')}`); libSel = null; vLibrary();
  };
}

// ================= Explorer =================
function vExplore() {
  const k = P.exKind;
  const fmts = k === 'manga' ? ['MANGA', 'NOVEL', 'ONE_SHOT'] : k === 'film' ? [] : ['TV', 'TV_SHORT', 'OVA', 'ONA', 'SPECIAL'];
  const nf = [ex.genre, ex.format, ex.year, ex.season, ex.airing, ex.sort].filter(Boolean).length;
  $main.innerHTML = `${top('Explorer', 'Catalogue japonais', `<a class="iconbtn" href="#/season" aria-label="Saison en cours" title="Saison en cours">${ICON.cal}</a><button class="iconbtn" id="x-trace" aria-label="Retrouver un anime depuis une image" title="Retrouver un anime depuis une image">${ICON.image}</button><button class="iconbtn" id="x-scan" aria-label="Scanner un tome" title="Scanner un tome">${ICON.scan}</button>`)}
    <div class="tabs" id="x-kind">${Object.entries(KINDS).map(([k2, v]) => `<button data-k="${k2}" class="${k === k2 ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="bar2">
      <div class="search">${ICON.search}<input class="input" id="x-q" type="search" enterkeyhint="search" placeholder="Rechercher un titre…" value="${h(ex.term)}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
      <button class="btn ${nf ? 'shu' : ''}" id="x-filt">${ICON.filter}<span>Filtres${nf ? ' · ' + nf : ''}</span></button>
    </div>
 <div class="chips gchips" id="x-genres">${Object.entries(GENRES).filter(([g]) => g !== 'Ecchi').map(([g, l]) => `<button class="chip ${ex.genre === g ? 'on' : ''}" data-g="${g}">${l}</button>`).join('')}</div>
    <div id="x-filters" class="panel fade-in" style="margin-top:10px;${ex.showFilters ? '' : 'display:none'}">
      <div class="two" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">
        <label><div class="lbl">Genre</div><select class="input" data-f="genre"><option value="">Tous</option>${Object.entries(GENRES).map(([g, l]) => `<option value="${g}" ${ex.genre === g ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${fmts.length ? `<label><div class="lbl">Format</div><select class="input" data-f="format"><option value="">Tous</option>${fmts.map(f => `<option value="${f}" ${ex.format === f ? 'selected' : ''}>${FMT[f]}</option>`).join('')}</select></label>` : ''}
        <label><div class="lbl">Année</div><input class="input" data-f="year" type="number" inputmode="numeric" min="1917" max="2030" placeholder="ex. 2019" value="${h(ex.year)}"></label>
        ${k !== 'manga' ? `<label><div class="lbl">Saison</div><select class="input" data-f="season"><option value="">Toutes</option>${Object.entries(SEASONS).map(([s, l]) => `<option value="${s}" ${ex.season === s ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        <label><div class="lbl">Parution</div><select class="input" data-f="airing"><option value="">Toutes</option>${['RELEASING', 'FINISHED', 'NOT_YET_RELEASED', 'HIATUS'].map(s => `<option value="${s}" ${ex.airing === s ? 'selected' : ''}>${AIR[s]}</option>`).join('')}</select></label>
        <label><div class="lbl">Trier par</div><select class="input" data-f="sort"><option value="">${ex.term ? 'Pertinence' : 'Popularité'}</option>${[['SCORE_DESC', 'Meilleures notes'], ['TRENDING_DESC', 'Tendances'], ['START_DATE_DESC', 'Plus récents'], ['POPULARITY_DESC', 'Popularité'], ['TITLE_ROMAJI', 'A → Z']].map(([s, l]) => `<option value="${s}" ${ex.sort === s ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="row" style="margin-top:12px"><button class="btn sm ghost" id="x-reset">Réinitialiser</button><span class="grow"></span><span class="tiny muted">Filtres disponibles en ligne</span></div>
    </div>
    <div id="x-res"></div>
    <div style="text-align:center;margin-top:26px"><button class="btn ghost sm" id="x-manual">${ICON.edit} Introuvable ? L'ajouter à la main</button></div>`;
  const qEl = $main.querySelector('#x-q');
  $main.querySelector('#x-scan').onclick = openScanner;
  $main.querySelector('#x-trace').onclick = openTrace;
  $main.querySelector('#x-kind').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.exKind = b.dataset.k; savePrefs(); ex.format = ''; if (P.exKind === 'manga') ex.season = ''; vExplore(); runExplore(true); };
  qEl.oninput = debounce(() => { ex.term = qEl.value.trim(); runExplore(true); }, 450);
  qEl.onchange = () => rememberSearch(qEl.value.trim());
  qEl.onkeydown = ev => { if (ev.key === 'Enter') { qEl.blur(); ex.term = qEl.value.trim(); runExplore(true); } };
  $main.querySelector('#x-filt').onclick = () => { ex.showFilters = !ex.showFilters; document.getElementById('x-filters').style.display = ex.showFilters ? '' : 'none'; };
  $main.querySelector('#x-filters').onchange = ev => { const f = ev.target.dataset.f; if (!f) return; ex[f] = ev.target.value; vExplore(); runExplore(true); };
  $main.querySelector('#x-genres').onclick = ev => { const b = ev.target.closest('[data-g]'); if (!b) return; ex.genre = ex.genre === b.dataset.g ? '' : b.dataset.g; const y = $main.querySelector('#x-genres').scrollLeft; vExplore(); $main.querySelector('#x-genres').scrollLeft = y; runExplore(true); };
  $main.querySelector('#x-reset').onclick = () => { Object.assign(ex, { genre: '', format: '', year: '', season: '', airing: '', sort: '' }); vExplore(); runExplore(true); };
  $main.querySelector('#x-manual').onclick = openManual;
  $main.querySelector('#x-res').addEventListener('click', ev => {
    if (ev.target.closest('#x-more')) { ex.page++; runExplore(false); return; }
    const rs = ev.target.closest('[data-rs]');
    if (rs) { if (rs.dataset.rs === '__clear') { localStorage.removeItem('recentSearch'); drawExplore(); return; } ex.term = rs.dataset.rs; qEl.value = ex.term; runExplore(true); }
  });
  if (ex.items.length && ex.kind === P.exKind) drawExplore(); else runExplore(true);
  if (!ex.term && matchMedia('(hover:hover)').matches) qEl.focus();
}
let exSeq = 0;
async function runExplore(reset) {
  const seq = ++exSeq;
  if (reset) { ex.page = 1; ex.items = []; }
  ex.loading = true; ex.err = ''; ex.kind = P.exKind; drawExplore();
  let items = [], hasNext = false, mode = 'online';
  try {
    if (!navigator.onLine) throw new TypeError('offline');
    ({ items, hasNext } = await S.explore({ term: ex.term, kind: P.exKind, page: ex.page, genre: ex.genre, year: ex.year, season: ex.season, format: ex.format, sort: ex.sort, airing: ex.airing }));
  } catch (err) {
    if (seq !== exSeq) return;
    mode = 'offline';
    if (err instanceof S.RateLimitError) ex.err = err.message + ' En attendant : résultats hors ligne.';
    if (ex.term) {
      const [seenR, catR] = await Promise.all([S.searchSeen(ex.term, P.exKind).catch(() => []), S.searchOffline(ex.term, P.exKind).catch(() => [])]);
      const keys = new Set(seenR.map(s => s.key));
      items = [...seenR, ...catR.filter(c => !keys.has(c.key))];
    }
  }
  if (seq !== exSeq) return;
  remember(items);
  ex.items = reset ? items : [...ex.items, ...items.filter(i => !ex.items.some(x => x.key === i.key))];
  ex.hasNext = hasNext; ex.mode = mode; ex.loading = false;
  drawExplore();
}
function rememberSearch(t) {
  if (!t || t.length < 2) return;
  const r = JSON.parse(localStorage.getItem('recentSearch') || '[]').filter(x => x.toLowerCase() !== t.toLowerCase());
  localStorage.setItem('recentSearch', JSON.stringify([t, ...r].slice(0, 8)));
}
async function drawExplore() {
  const box = document.getElementById('x-res'); if (!box) return;
  let head = '';
  const recent = JSON.parse(localStorage.getItem('recentSearch') || '[]');
  if (!ex.term && recent.length) head += `<div class="chips" id="x-recent" style="margin-top:12px"><span class="tiny muted" style="align-self:center">Récents</span>${recent.map(t => `<button class="chip" data-rs="${h(t)}">${h(t)}</button>`).join('')}<button class="chip" data-rs="__clear" aria-label="Effacer l'historique">✕</button></div>`;
  if (ex.mode === 'offline') {
    let what = '';
    if (P.exKind === 'manga') {
      const st = await S.catalogState('MANGA').catch(() => null);
      what = st?.total ? `dans ton catalogue manga hors ligne (${st.total.toLocaleString('fr')} titres)` : `parmi les mangas déjà consultés. <a href="#/profile/settings" style="color:var(--shu);font-weight:700">Télécharge le catalogue manga</a> pour chercher partout sans connexion`;
    } else what = 'dans le catalogue embarqué de 30 000+ animes et films japonais';
    head = `<div class="notice">${ICON.wifi}<div>Mode hors ligne : recherche ${what}.</div></div>`;
  } else if (!ex.term && ex.items.length) {
    head = `<p class="res-h">${[ex.sort ? '' : 'Les plus populaires', ex.genre && (GENRES[ex.genre] || ex.genre), ex.year, ex.season && SEASONS[ex.season]].filter(Boolean).join(' · ')}</p>`;
  }
  const err = ex.err ? `<div class="notice">${h(ex.err)}</div>` : '';
  let tail = '';
  if (ex.loading) tail = ex.items.length ? '<div class="spin"></div>' : `<div class="posters">${Array.from({ length: 12 }, () => `<div class="poster"><div class="art skel"></div></div>`).join('')}</div>`;
  else if (!ex.items.length) tail = ex.term ? `<div class="empty"><div class="big">？</div>Aucune œuvre japonaise trouvée pour « ${h(ex.term)} ».</div>` : ex.mode === 'offline' ? `<div class="empty"><div class="big">検</div>Tape un titre pour chercher hors ligne.</div>` : '';
  else if (ex.hasNext) tail = `<div style="text-align:center;margin-top:20px"><button class="btn" id="x-more">Plus de résultats</button></div>`;
  box.innerHTML = head + err + (ex.items.length ? `<div class="posters">${ex.items.map(m => poster(m, { browse: true })).join('')}</div>` : '') + tail;
}

function openManual() {
  $modal.innerHTML = `<div class="mh"><h3>Ajout manuel</h3><button class="iconbtn" data-x aria-label="Fermer">✕</button></div>
    <form class="mb" id="mf">
      <p class="muted small" style="margin-top:0">Pour une œuvre japonaise absente du catalogue.</p>
      <div class="lbl">Type</div><div class="tabs" id="mf-k">${Object.entries(KIND1).map(([k, v]) => `<button type="button" data-k="${k}" class="${(P.exKind || 'anime') === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="lbl">Titre</div><input class="input" name="title" required value="${h(ex.term)}">
      <div class="lbl">Titre japonais (optionnel)</div><input class="input jp" name="titleJa" placeholder="例：進撃の巨人">
      <div class="two"><div><div class="lbl">Année</div><input class="input" name="year" type="number" inputmode="numeric"></div>
        <div><div class="lbl">Épisodes / chapitres</div><input class="input" name="total" type="number" inputmode="numeric"></div></div>
      <div class="lbl">Image (lien, optionnel)</div><input class="input" name="cover" type="url" placeholder="https://…">
      <div class="lbl">Statut</div><select class="input" name="status">${STATUSES.map(s => `<option value="${s}">${stLabel(s, 'anime')}</option>`).join('')}</select>
      <button class="btn shu" style="width:100%;margin-top:20px">Ajouter à ma bibliothèque</button>
    </form>`;
  let kind = P.exKind || 'anime';
  $modal.querySelector('#mf-k').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; kind = b.dataset.k; $modal.querySelectorAll('#mf-k button').forEach(x => x.classList.toggle('on', x === b)); };
  $modal.querySelector('#mf').onsubmit = async ev => {
    ev.preventDefault(); const f = ev.target;
    const m = { key: 'C-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, title: f.title.value.trim(), titleJa: f.titleJa.value.trim(), altTitles: [],
      format: kind === 'film' ? 'MOVIE' : 'CUSTOM', year: parseInt(f.year.value) || null, total: parseInt(f.total.value) || (kind === 'film' ? 1 : null), cover: f.cover.value.trim(), genres: [] };
    const e = await addToLib(m, f.status.value);
    $modal.close(); toast('Ajouté'); location.hash = '#/m/' + enc(e.key);
  };
  openModal();
}
// ===== Actions rapides (appui long / clic droit) et note de fin =====
function applyStatus(L, st) {
  if (L.status === st) return;
  L.status = st;
  if (st === 'current' && !L.startDate) L.startDate = today();
  if (st === 'completed') { if (L.total) L.progress = L.total; else if (L.kind === 'film') L.progress = 1; if (!L.endDate) L.endDate = today(); }
  log(L, 'status', st);
}
async function openSheet(key) {
  const L = lib.get(key);
  const m = L || seen.get(key) || await db.get('media', key).catch(() => null);
  if (!m) return;
  const k = m.kind;
  $modal.innerHTML = `<div class="mh sheet-h"><div class="sc">${art(m)}</div><div class="grow" style="min-width:0"><h3>${h(titleOf(m))}</h3>
      <div class="small muted">${h([FMT[m.format] || KIND1[k], m.year].filter(Boolean).join(' · '))}${L ? ` · <span class="s-${L.status}"><span class="dot"></span> ${h(stLabel(L.status, k))}</span>` : ''}</div></div>
      <button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><div class="lbl">${L ? 'Statut' : 'Ajouter à ma liste'}</div>
      <div class="status-row" id="sh-st">${STATUSES.map(st => `<button data-st="${st}" class="s-${st} ${L?.status === st ? 'on' : ''}"><span class="dot"></span>${h(stLabel(st, k))}</button>`).join('')}</div>
      <div class="acts">
        ${L && k !== 'film' && L.status !== 'completed' && !(L.total && L.progress >= L.total) ? `<button class="qa" data-a="plus">${ICON.plus}<span>${k === 'manga' ? 'Chapitre' : 'Épisode'} ${(L.progress || 0) + 1} ${k === 'manga' ? 'lu' : 'vu'}</span><small>${L.progress || 0}${L.total ? '/' + L.total : ''}</small></button>` : ''}
        ${L && L.status === 'planning' ? `<button class="qa" data-a="prio">${ICON.flag}<span>${L.prio === 1 ? 'Retirer la priorité' : 'Priorité haute'}</span></button>` : ''}
        ${L ? `<button class="qa" data-a="fav">${ICON.heart}<span>${L.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}</span></button>` : ''}
        <button class="qa" data-a="list">${ICON.list}<span>Ajouter à une liste</span></button>
        <button class="qa" data-a="open">${ICON.ext}<span>Ouvrir la fiche</span></button>
        ${L ? `<button class="qa danger" data-a="del">${ICON.trash}<span>Retirer de ma liste</span></button>` : ''}
      </div></div>`;
  openModal();
  $modal.querySelector('#sh-st').onclick = async ev => {
    const b = ev.target.closest('[data-st]'); if (!b) return;
    const st = b.dataset.st;
    $modal.close();
    if (!L) { const e = await addToLib(m, st); toast(`Ajouté à « ${stLabel(st, k)} »`); refresh(); if (st === 'completed') askRating(e); return; }
    const was = L.status; applyStatus(L, st); await save(L);
    toast(`${titleOf(L)} → ${stLabel(st, k)}`);
    if (was !== 'completed' && st === 'completed') askRating(L);
  };
  $modal.querySelector('.acts').onclick = async ev => {
    const b = ev.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a; $modal.close();
    if (a === 'plus') plusOne(key);
    if (a === 'prio') { L.prio = L.prio === 1 ? 0 : 1; await save(L); toast(L.prio ? 'Priorité haute' : 'Priorité retirée'); }
    if (a === 'fav') { L.favorite = !L.favorite; await save(L); toast(L.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris'); }
    if (a === 'open') location.hash = '#/m/' + enc(key);
    if (a === 'list') setTimeout(() => openAddToList(L || m), 50);
    if (a === 'del') {
      const snap = { ...L };
      lib.delete(key); await db.del('library', key); log(L, 'remove'); refresh();
      toast('Retiré de ta liste', { label: 'Annuler', fn: async () => { lib.set(key, snap); await db.put('library', snap); refresh(); } });
    }
  };
}
function askRating(L) {
  if (!L) return;
  const rate = !L.rating && !(L.kind === 'manga' && !L.total);
  setTimeout(() => {
    if ($modal.open) return;
    $modal.innerHTML = `<div class="mh"><h3>Terminé ! 🎉</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
      <div class="mb rate-sh"><div class="sc">${art(L, true)}</div>
        ${rate ? `<p>Quelle note donnes-tu à <b>${h(titleOf(L))}</b> ?</p>
        <div class="pips" id="rs">${Array.from({ length: 10 }, (_, i) => `<button data-r="${i + 1}">${i + 1}</button>`).join('')}</div>` : `<p>Garde un souvenir de <b>${h(titleOf(L))}</b>.</p>`}
        ${memoHtml(L)}
        <button class="btn ghost sm" data-x style="margin-top:14px">${rate ? 'Plus tard' : 'Fermer'}</button></div>`;
    openModal();
    bindMemo($modal, L, () => { if (routeParts()[0] === 'm') refresh(); });
    if (!rate) return;
    const pips = [...$modal.querySelectorAll('#rs button')];
    pips.forEach((b, i) => { b.onmouseenter = () => pips.forEach((x, j) => x.classList.toggle('on', j <= i)); });
    $modal.querySelector('#rs').onmouseleave = () => pips.forEach(x => x.classList.remove('on'));
    $modal.querySelector('#rs').onclick = async ev => {
      const b = ev.target.closest('[data-r]'); if (!b) return;
      L.rating = Number(b.dataset.r); log(L, 'rating', L.rating);
      pips.forEach((x, j) => x.classList.toggle('on', j < L.rating));
      await save(L); toast(`Noté ${L.rating}/10`);
    };
  }, 450);
}
// Appui long (mobile) et clic droit (PC) sur une œuvre
let lpT = null;
document.addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'mouse') return;
  const el = ev.target.closest('[data-open]'); if (!el || libSel || el.closest('dialog')) return;
  const x0 = ev.clientX, y0 = ev.clientY;
  clearTimeout(lpT);
  lpT = setTimeout(() => { dragMoved = true; navigator.vibrate?.(12); openSheet(el.dataset.open); }, 480);
  const cancel = e => { if (!e || e.type !== 'pointermove' || Math.hypot(e.clientX - x0, e.clientY - y0) > 10) { clearTimeout(lpT); removeEventListener('pointermove', cancel); removeEventListener('pointerup', cancel); removeEventListener('pointercancel', cancel); } };
  addEventListener('pointermove', cancel, { passive: true }); addEventListener('pointerup', cancel); addEventListener('pointercancel', cancel);
}, { passive: true });
document.addEventListener('contextmenu', ev => {
  const el = ev.target.closest('[data-open]'); if (!el || libSel || el.closest('dialog')) return;
  ev.preventDefault();
  if (!$modal.open) openSheet(el.dataset.open);
});
function openModal() { if (!$modal.open) $modal.showModal(); }
$modal.addEventListener('click', ev => {
  if (ev.target.closest('[data-x]')) return $modal.close();
  if (ev.target !== $modal) return;
  const r = $modal.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) $modal.close();
});

// ================= Fiche =================
let detailSeq = 0;
async function vDetail(key) {
  const seq = ++detailSeq;
  let m = lib.get(key) || seen.get(key) || await db.get('media', key).catch(() => null);
  if (!m && key.includes('-al-')) m = { key, kind: key[0] === 'M' ? 'manga' : 'anime', anilistId: Number(key.split('-al-')[1]), title: '…', genres: [] };
  if (!m) { $main.innerHTML = `<div class="empty"><div class="big">迷</div>Œuvre introuvable.<br><br><a class="btn" href="#/home">Retour</a></div>`; return; }
  const full = seen.get(key)?.relations ? seen.get(key) : await db.get('media', key).catch(() => null);
  drawDetail(key, full?.relations ? { ...m, ...pickExtra(full), ...(lib.get(key) ? {} : {}) } : m);
  // Compléter avec AniList (synopsis, suites, recommandations…)
  if (m.anilistId && navigator.onLine && (!full?.relations || !full.chars || Date.now() - (full.fetchedAt || 0) > 3 * 864e5)) {
    try {
      const d = await S.details(m.anilistId);
      d.fetchedAt = Date.now();
      seen.set(key, d); remember([...d.relations, ...d.recos]);
      db.put('media', d).catch(() => {});
      const L = lib.get(key);
      if (L) {
        Object.assign(L, pickExtra(d), { total: L.total || d.total, cover: d.cover || L.cover, titleEn: d.titleEn, titleJa: d.titleJa });
        await db.put('library', L);
      }
      if (seq === detailSeq && routeParts()[0] === 'm') {
        const typing = $main.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
        if (!typing) { const y = scrollY; drawDetail(key, { ...(L || m), ...d, ...(L ? pick(L) : {}) }); scrollTo(0, y); }
      }
    } catch {}
  }
}
const pickExtra = d => ({ synopsis: d.synopsis, studios: d.studios, studioRefs: d.studioRefs, tags: d.tags, genres: d.genres, banner: d.banner, score: d.score, volumes: d.volumes, duration: d.duration, nextEp: d.nextEp, airing: d.airing, relations: d.relations, recos: d.recos, links: d.links, trailer: d.trailer, chars: d.chars, season: d.season, year: d.year, altTitles: d.altTitles, color: d.color });

function drawDetail(key, m) {
  const L = lib.get(key);
  const e = { ...m, ...(L || {}) };
  if (L) { e.relations = m.relations; e.recos = m.recos; e.links = m.links; e.trailer = m.trailer; e.chars = m.chars; }
  const facts = [
    `<span class="fact">${h(FMT[e.format] || KIND1[e.kind] || '')}</span>`,
    e.year ? `<span class="fact">${e.season && SEASONS[e.season] ? SEASONS[e.season] + ' ' : ''}${e.year}</span>` : '',
    e.total ? `<span class="fact">${e.total} ${unit(e.kind, e.total)}</span>` : '',
    e.volumes ? `<span class="fact">${e.volumes} tomes</span>` : '',
    e.duration && e.kind !== 'manga' ? `<span class="fact">${e.duration} min</span>` : '',
    e.airing ? `<span class="fact">${h(AIR[e.airing] || e.airing)}</span>` : '',
    e.score ? `<span class="fact gold">★ ${e.score.toFixed(1)}</span>` : '',
  ].join('');
  const alts = altOf(e).slice(0, 2);
  const pct = L && L.total ? Math.min(100, 100 * L.progress / L.total) : (L?.status === 'completed' ? 100 : 0);
  const bannerSrc = e.banner || coverUrls.get(key) || e.cover || '';
  $main.innerHTML = `
    <div class="d-banner" style="${bannerSrc ? `background-image:url('${h(bannerSrc)}');${e.banner ? '' : 'filter:blur(0)'}` : ''}"><button class="iconbtn d-back" id="d-back" aria-label="Retour">${ICON.back}</button>${e.anilistId ? `<button class="iconbtn d-share" id="d-share" aria-label="Partager">${ICON.share}</button>` : ''}</div>
    <div class="d-head fade-in"><div class="cv">${art(e, true)}</div>
      <div style="min-width:0;padding-bottom:4px"><h1>${h(titleOf(e))}</h1>
        ${alts.length ? `<div class="alt jp">${h(alts.join(' · '))}</div>` : ''}
        ${e.studioRefs?.length ? `<div class="alt">${e.studioRefs.map(s => `<a class="stu" href="#/studio/${s.id}">${h(s.name)}</a>`).join(', ')}</div>` : e.studios?.length ? `<div class="alt">${h(e.studios.join(', '))}</div>` : ''}</div></div>
    <div class="facts">${facts}</div>
    ${e.nextEp && e.nextEp.at * 1000 > Date.now() ? `<div class="next-ep"><span class="ne-n"><small>Ép.</small>${e.nextEp.ep}</span><div><b>Prochain épisode ${countdown(e.nextEp.at)}</b><div class="muted small">${new Date(e.nextEp.at * 1000).toLocaleString('fr', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · heure locale</div></div></div>` : ''}
    <div class="d-grid">
      <div>${L ? trackCard(L, pct) : `<div class="card"><h3>Ajouter à ma bibliothèque</h3><div class="status-row" id="d-add">${STATUSES.map(s => `<button data-add="${s}" class="s-${s}"><span class="dot"></span>${h(stLabel(s, e.kind))}</button>`).join('')}</div></div>`}</div>
      <div>
        ${e.anilistId && (e.relations?.some(r => ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY'].includes(r.rel)) || (!e.relations && navigator.onLine)) ? `<button class="fr-btn" id="d-fr"><span class="pi">${ICON.layers}</span><span class="grow"><b>${e.kind === 'manga' ? 'Ordre de lecture' : 'Ordre de visionnage'}</b><span class="tiny muted">Saisons, films et OAV de la franchise, dans l'ordre</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</button>` : ''}
        ${watchCard(e)}
        ${e.synopsis ? `<div class="card" style="margin-top:${e.links?.length || e.trailer ? 14 : 0}px"><h3>Synopsis <span style="text-transform:none;letter-spacing:0;font-weight:600">(anglais)</span></h3><div class="synopsis clamp ${P.spoiler && L?.status !== 'completed' ? 'spoil' : ''}" id="d-syn">${h(e.synopsis)}</div>${P.spoiler && L?.status !== 'completed' ? `<button class="btn sm ghost" id="d-spoil" style="margin-top:8px">${ICON.eye} Afficher (mode spoiler)</button>` : ''}${e.synopsis.length > 380 ? `<button class="btn sm ghost" style="margin-top:8px" id="d-more">Lire la suite</button>` : ''}</div>` : (e.anilistId && navigator.onLine ? `<div class="card"><div class="skel" style="height:90px;border-radius:12px"></div></div>` : '')}
        ${(e.genres?.length || e.tags?.length) ? `<div class="card" style="margin-top:14px"><h3>Genres et thèmes</h3><div class="tags">${(e.genres || []).map(g => `<span>${h(GENRES[g] || g)}</span>`).join('')}${(e.tags || []).map(t => `<span class="muted">${h(t)}</span>`).join('')}</div></div>` : ''}
        <div class="row" style="margin-top:14px">
          ${e.anilistId ? `<a class="btn sm" href="https://anilist.co/${key[0] === 'M' ? 'manga' : 'anime'}/${e.anilistId}" target="_blank" rel="noopener">AniList ${ICON.ext}</a>` : ''}
          ${e.malId ? `<a class="btn sm" href="https://myanimelist.net/${key[0] === 'M' ? 'manga' : 'anime'}/${e.malId}" target="_blank" rel="noopener">MyAnimeList ${ICON.ext}</a>` : ''}
          <button class="btn sm" id="d-list">${ICON.list} Ajouter à une liste</button>
          ${L ? `<span class="grow"></span><button class="btn sm danger" id="d-del">Retirer</button>` : ''}
        </div>
      </div>
    </div>
    <div id="d-hist"></div>
    ${e.chars?.length ? `<h2 class="sec">Personnages <small>voix japonaises</small></h2>${shelf(e.chars.map(c => `<div class="char" ${c.vaId ? `data-staff="${c.vaId}"` : ''}><div class="ci">${c.img ? `<img src="${h(c.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><div class="t">${h(c.name)}</div><div class="m">${c.role === 'MAIN' ? 'Principal' : 'Secondaire'}</div>${c.va ? `<div class="m va ${c.vaId ? 'va-l' : ''}">${h(c.va)}</div>` : ''}</div>`), 'chars')}` : ''}
    ${e.relations?.length ? `<h2 class="sec">Suites et liens <small>${e.relations.length}</small>${P.spoiler && L?.status !== 'completed' ? '<button class="more" id="d-relshow" style="background:none;border:0">Afficher</button>' : ''}</h2><div class="${P.spoiler && L?.status !== 'completed' ? 'rel-hide' : ''}" id="d-rel">${shelf(e.relations.map(r => poster(r, { browse: true }).replace('<div class="t">', `<div class="rel-kind">${h(S.REL[r.rel] || r.rel)}</div><div class="t">`)))}</div>` : ''}
    ${e.recos?.length ? `<h2 class="sec">Si tu as aimé <small>recommandations</small></h2>${shelf(e.recos.map(r => poster(r, { browse: true })))}` : ''}`;
  $main.querySelector('#d-share')?.addEventListener('click', async () => {
    const url = `https://anilist.co/${e.kind === 'manga' ? 'manga' : 'anime'}/${e.anilistId}`;
    const text = `${titleOf(e)}${L?.rating ? ` · ma note ${L.rating}/10` : ''}`;
    if (navigator.share) return navigator.share({ title: titleOf(e), text, url }).catch(() => {});
    try { await navigator.clipboard.writeText(`${text} — ${url}`); toast('Lien copié'); } catch { toast(url); }
  });
  $main.querySelector('#d-fr')?.addEventListener('click', () => openFranchise(e));
  $main.querySelector('#d-list').onclick = () => openAddToList(L || e);
  $main.querySelector('#d-spoil')?.addEventListener('click', ev => { document.getElementById('d-syn').classList.remove('spoil'); ev.target.closest('button').remove(); });
  $main.querySelector('#d-relshow')?.addEventListener('click', ev => { document.getElementById('d-rel').classList.remove('rel-hide'); ev.target.remove(); });
  $main.querySelectorAll('[data-staff]').forEach(el => el.onclick = () => { if (!dragMoved) location.hash = '#/staff/' + el.dataset.staff; });
  $main.querySelector('#d-back').onclick = () => { if (history.length > 1) history.back(); else location.hash = '#/' + prevTab; };
  $main.querySelector('#d-more')?.addEventListener('click', ev => { document.getElementById('d-syn').classList.remove('clamp'); ev.target.remove(); });
  $main.querySelector('#d-add')?.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-add]'); if (!b) return;
    await addToLib(e, b.dataset.add); toast('Ajouté à ta bibliothèque'); refresh();
  });
  $main.querySelector('#d-del')?.addEventListener('click', async () => {
    if (!confirm(`Retirer « ${titleOf(e)} » de ta bibliothèque ?`)) return;
    lib.delete(key); await db.del('library', key); await db.del('covers', key); log(e, 'remove'); toast('Retiré'); refresh();
  });
  if (L) { bindTrack(L); drawHist(key); }
}

const SITE_FR = /crunchyroll|adn|animation digital|netflix|prime|amazon|disney|wakanim|hidive|youtube|manga plus|mangaplus|izneo|kindle|bookwalker|viz|shonen jump/i;
// Historique de cette œuvre (dates de visionnage / lecture)
async function drawHist(key) {
  const ev = (await db.all('history').catch(() => [])).filter(x => x.key === key).sort((a, b) => b.at - a.at);
  const host = document.getElementById('d-hist');
  if (!host || ev.length < 2) return;
  const fmt = t => new Date(t).toLocaleDateString('fr', { day: 'numeric', month: 'short', year: 'numeric' });
  const shown = ev.slice(0, 8);
  host.innerHTML = `<h2 class="sec">Mon historique <small>${ev.length} évènement${ev.length > 1 ? 's' : ''}</small></h2>
    <div class="panel journal hist">${shown.map(x => `<div class="ev"><span class="dot s-${x.type === 'status' || x.type === 'add' ? x.value : 'current'}" style="background:var(--c)"></span><span class="muted">${h(evTxt(x))}</span><span class="when">${fmt(x.at)}</span></div>`).join('')}
    ${ev.length > shown.length ? `<div class="ev" style="justify-content:center"><a class="small" href="#/profile/journal" style="color:var(--shu);font-weight:700">Voir tout le journal</a></div>` : ''}</div>`;
}
function watchCard(e) {
  const links = (e.links || []).slice().sort((a, b) => (/^fr|french/i.test(b.lang) ? 2 : 0) - (/^fr|french/i.test(a.lang) ? 2 : 0) || (SITE_FR.test(b.site) ? 1 : 0) - (SITE_FR.test(a.site) ? 1 : 0));
  if (!links.length && !e.trailer) return '';
  const seenSite = new Set();
  const btns = links.filter(l => { const k = l.site + (l.lang || ''); if (seenSite.has(k)) return false; seenSite.add(k); return true; }).slice(0, 8)
    .map(l => `<a class="btn sm" href="${h(l.url)}" target="_blank" rel="noopener">${h(l.site)}${l.lang ? ` <span class="muted tiny">${h(LANG[l.lang] || l.lang)}</span>` : ''}</a>`).join('');
  return `<div class="card"><h3>${e.kind === 'manga' ? 'Où lire' : 'Où regarder'}</h3><div class="row">
    ${e.trailer ? `<a class="btn sm shu" href="${h(e.trailer)}" target="_blank" rel="noopener">▶ Bande-annonce</a>` : ''}${btns}</div>
    ${links.length ? '<p class="tiny muted" style="margin:10px 0 0">Liens officiels, disponibilité selon les pays.</p>' : ''}</div>`;
}
const LANG = { Japanese: 'JP', English: 'EN', French: 'FR', German: 'DE', Spanish: 'ES', Italian: 'IT', Portuguese: 'PT', Korean: 'KR', Chinese: 'CN' };
const TAG_SUGG = ['Coup de cœur', 'À acheter', 'À revoir', 'Avec des amis', 'Collection', 'Prêté'];
function trackCard(L, pct) {
  const k = L.kind;
  return `<div class="card"><h3>Mon suivi</h3>
    <div class="status-row" id="t-status">${STATUSES.map(s => `<button data-st="${s}" class="s-${s} ${L.status === s ? 'on' : ''}"><span class="dot"></span>${h(stLabel(s, k))}</button>`).join('')}</div>
    ${k !== 'film' ? `<div class="lbl">${k === 'manga' ? 'Chapitres lus' : 'Épisodes vus'}</div>
      <div class="stepper"><button class="iconbtn" data-step="-1" aria-label="moins">${ICON.minus}</button>
        <input class="num" id="t-prog" type="number" inputmode="numeric" min="0" value="${L.progress || 0}" aria-label="Progression">
        <span class="of">/ ${L.total || '?'}</span><span class="grow"></span>
        <button class="iconbtn shu" data-step="1" aria-label="plus">${ICON.plus}</button></div>
      <div class="pbar-lg"><i style="width:${pct}%"></i></div>
      ${L.total && L.total <= 220 ? `<details class="epg" ${P.epOpen ? 'open' : ''}><summary>${k === 'manga' ? 'Grille des chapitres' : 'Grille des épisodes'}<span class="muted">touche un numéro</span></summary><div class="epgrid" id="t-eps">${Array.from({ length: L.total }, (_, i) => `<button data-ep="${i + 1}" class="${i < (L.progress || 0) ? 'on' : ''} ${i === (L.progress || 0) ? 'nx' : ''} ${L.epNotes?.[i + 1] ? 'nt' : ''}" ${L.epNotes?.[i + 1] ? `title="${h(L.epNotes[i + 1])}"` : ''}>${i + 1}</button>`).join('')}</div></details>` : ''}
      ${L.status !== 'completed' && timeLeft(L) ? `<div class="tiny muted" style="margin-top:6px">Encore ${timeLeft(L)} de visionnage pour finir</div>` : ''}
      ${L.status !== 'completed' && L.total ? `<div class="row" style="margin-top:10px"><button class="btn sm ghost" id="t-done">✓ Tout marquer comme ${k === 'manga' ? 'lu' : 'vu'}</button><button class="btn sm ${L.marathon ? 'shu' : ''}" id="t-mara">${ICON.flame} ${L.marathon ? 'Marathon · ' + new Date(L.marathon.end + 'T12:00').toLocaleDateString('fr', { day: 'numeric', month: 'short' }) : 'Marathon'}</button></div>` : ''}
      ${!L.total || L.key.startsWith('C-') ? `<div class="row" style="margin-top:10px"><span class="small muted">Total :</span><input class="input" id="t-total" type="number" inputmode="numeric" min="0" style="width:110px;padding:8px 12px" value="${L.total || ''}" placeholder="?"></div>` : ''}
      ${k === 'manga' ? `<div class="two" style="margin-top:4px"><div><div class="lbl">Tomes lus</div><input class="input" id="t-vol" type="number" inputmode="numeric" min="0" value="${L.volProgress || 0}"></div>
        <div><div class="lbl">Tomes possédés</div><input class="input" id="t-owned" type="number" inputmode="numeric" min="0" value="${L.owned || 0}"></div></div>
        ${L.volumes && L.volumes <= 150 ? `<details class="epg vg" ${P.volOpen ? 'open' : ''}><summary>Ma collection papier<span class="muted">touche les tomes que tu as</span></summary><div class="epgrid" id="t-vols">${Array.from({ length: L.volumes }, (_, i) => `<button data-v="${i + 1}" class="${i < (L.owned || 0) ? 'on' : ''}">${i + 1}</button>`).join('')}</div></details>` : ''}
        ${L.volumes && L.owned && L.owned < L.volumes ? `<p class="tiny muted" style="margin:6px 0 0">Il te manque ${L.volumes - L.owned} tome${L.volumes - L.owned > 1 ? 's' : ''} sur ${L.volumes} (tomes ${L.owned + 1} à ${L.volumes}).</p>` : L.volumes && L.owned >= L.volumes ? '<p class="tiny" style="margin:6px 0 0;color:var(--matcha)">Collection complète ✓</p>' : ''}` : ''}` : ''}
    ${['planning', 'paused'].includes(L.status) ? `<div class="lbl">Priorité</div><div class="tabs" id="t-prio" style="max-width:340px">${[[-1, 'Basse'], [0, 'Normale'], [1, 'Haute']].map(([v, l]) => `<button data-v="${v}" class="${(L.prio || 0) === v ? 'on' : ''}">${l}</button>`).join('')}</div>${planMinutes(L) ? `<p class="tiny muted" style="margin:6px 0 0">À prévoir : ${L.kind === 'manga' ? `${L.total - (L.progress || 0)} chapitres (~${fmtMin(planMinutes(L))})` : fmtMin(planMinutes(L))}</p>` : ''}` : ''}
    <div class="lbl">Ma note ${L.rating ? `<b style="color:var(--gold)">${L.rating}/10</b>` : ''}</div>
    <div class="pips" id="t-rate">${Array.from({ length: 10 }, (_, i) => `<button data-r="${i + 1}" class="${L.rating >= i + 1 ? 'on' : ''}" aria-label="${i + 1} sur 10">${i + 1}</button>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn sm fav ${L.favorite ? 'on' : ''}" id="t-fav">${ICON.heart}${L.favorite ? 'Coup de cœur' : 'Coup de cœur ?'}</button></div>
    ${L.status === 'completed' ? memoHtml(L) : ''}
    <details class="more-d" id="t-more" ${P.trackMore ? 'open' : ''}><summary>Dates, étiquettes et notes<span class="muted">${[L.startDate && 'dates', (L.labels || []).length && (L.labels.length + ' étiquette' + (L.labels.length > 1 ? 's' : '')), L.notes && 'note', Object.keys(L.epNotes || {}).length && (Object.keys(L.epNotes).length + ' note' + (Object.keys(L.epNotes).length > 1 ? 's' : '') + ' par ' + (k === 'manga' ? 'chapitre' : 'épisode'))].filter(Boolean).join(' · ')}</span></summary>
    <div class="two"><div><div class="lbl">Commencé le</div><input class="input" id="t-start" type="date" value="${h(L.startDate || '')}"></div>
      <div><div class="lbl">Terminé le</div><input class="input" id="t-end" type="date" value="${h(L.endDate || '')}"></div></div>
    <div class="lbl">${k === 'manga' ? 'Relectures' : 'Revisionnages'}</div><input class="input" id="t-rw" type="number" inputmode="numeric" min="0" value="${L.rewatch || 0}" style="max-width:140px">
    <div class="lbl">Étiquettes</div>
    <div class="tags" id="t-tags">${(L.labels || []).map(t => `<button class="tagx on" data-tag="${h(t)}">${h(t)} ✕</button>`).join('')}
      ${TAG_SUGG.filter(t => !(L.labels || []).includes(t)).map(t => `<button class="tagx" data-tag="${h(t)}">+ ${h(t)}</button>`).join('')}
      <button class="tagx" data-tag="__new">+ Autre…</button></div>
    <div class="lbl">Mes notes</div><textarea class="input" id="t-notes" placeholder="Ton avis, ton passage préféré, où tu t'es arrêté…">${h(L.notes || '')}</textarea>
    ${epNotesBlock(L)}
    </details>
  </div>`;
}
function bindTrack(L) {
  const up = async () => { await save(L); };
  bindMemo($main, L);
  $main.querySelector('#t-status').onclick = async ev => {
    const b = ev.target.closest('[data-st]'); if (!b || b.dataset.st === L.status) return;
    L.status = b.dataset.st;
    if (L.status === 'completed') { if (L.total) L.progress = L.total; else if (L.kind === 'film') L.progress = 1; if (!L.endDate) L.endDate = today(); }
    if (L.status === 'current' && !L.startDate) L.startDate = today();
    log(L, 'status', L.status); await up();
    if (L.status === 'completed') askRating(L);
  };
  $main.querySelectorAll('[data-step]').forEach(b => b.onclick = async () => {
    const was = L.status; setProgress(L, (L.progress || 0) + Number(b.dataset.step)); await up();
    if (was !== 'completed' && L.status === 'completed') { toast(`« ${titleOf(L)} » terminé ! 🎉`); askRating(L); }
  });
  $main.querySelector('.epg:not(.vg)')?.addEventListener('toggle', ev => { P.epOpen = ev.target.open; savePrefs(); });
  $main.querySelector('.epg.vg')?.addEventListener('toggle', ev => { P.volOpen = ev.target.open; savePrefs(); });
  $main.querySelector('#t-vols')?.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-v]'); if (!b) return;
    const n = Number(b.dataset.v); L.owned = n === L.owned ? n - 1 : n; await up();
  });
  $main.querySelector('#t-eps')?.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-ep]'); if (!b) return;
    const n = Number(b.dataset.ep), was = L.status;
    setProgress(L, n === L.progress ? n - 1 : n); await up();
    if (was !== 'completed' && L.status === 'completed') { toast(`« ${titleOf(L)} » terminé ! 🎉`); askRating(L); }
  });
  $main.querySelector('#t-done')?.addEventListener('click', async () => { setProgress(L, L.total); if (L.kind === 'manga' && L.volumes) L.volProgress = L.volumes; await up(); toast(`« ${titleOf(L)} » terminé ! 🎉`); askRating(L); });
  $main.querySelector('#t-tags').onclick = async ev => {
    const b = ev.target.closest('[data-tag]'); if (!b) return;
    let t = b.dataset.tag;
    if (t === '__new') { t = (prompt('Nouvelle étiquette :') || '').trim().slice(0, 30); if (!t) return; }
    const set = new Set(L.labels || []);
    set.has(t) ? set.delete(t) : set.add(t);
    L.labels = [...set]; await up();
  };
  $main.querySelector('#t-rate').onclick = async ev => { const b = ev.target.closest('[data-r]'); if (!b) return; const r = Number(b.dataset.r); L.rating = L.rating === r ? 0 : r; log(L, 'rating', L.rating); await up(); };
  $main.querySelector('#t-more')?.addEventListener('toggle', ev => { P.trackMore = ev.target.open; savePrefs(); });
  $main.querySelector('#t-fav').onclick = async () => { L.favorite = !L.favorite; await up(); };
  const num = (id, fn) => { const el = $main.querySelector(id); if (el) el.onchange = async () => { fn(el.value); await up(); }; };
  num('#t-prog', v => setProgress(L, v));
  num('#t-total', v => { L.total = parseInt(v) || null; });
  num('#t-vol', v => { L.volProgress = Math.max(0, parseInt(v) || 0); });
  num('#t-owned', v => { L.owned = Math.max(0, parseInt(v) || 0); });
  num('#t-rw', v => { L.rewatch = Math.max(0, parseInt(v) || 0); });
  num('#t-start', v => { L.startDate = v; });
  num('#t-end', v => { L.endDate = v; });
  $main.querySelector('#t-mara')?.addEventListener('click', () => openMarathon(L));
  $main.querySelector('#t-prio')?.addEventListener('click', async ev => { const b = ev.target.closest('[data-v]'); if (!b) return; L.prio = Number(b.dataset.v); await up(); });
  bindEpNotes(L, up);
  const notes = $main.querySelector('#t-notes');
  const saveNotes = debounce(() => save(L, { quiet: true }), 500);
  notes.oninput = () => { L.notes = notes.value; saveNotes(); };
}

// ================= Calendrier =================
const JDAYS = ['日', '月', '火', '水', '木', '金', '土'];
async function vCalendar() {
  $main.innerHTML = `${top('Calendrier', 'Sorties de la semaine')}
    <div class="tabs" id="c-mode" style="max-width:420px">${[['mine', 'Mes animes'], ['all', 'Toute la saison']].map(([k, v]) => `<button data-k="${k}" class="${P.calMode === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <p class="muted small row" style="margin:10px 2px 16px;justify-content:space-between">Heure de diffusion au Japon, affichée dans ton fuseau horaire.<a class="tlink" href="#/season">Toute la saison →</a></p>
    <div id="c-body"><div class="spin"></div></div>`;
  $main.querySelector('#c-mode').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.calMode = b.dataset.k; calDay = null; savePrefs(); vCalendar(); };
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const a = Math.floor(start / 1000), b = a + 7 * 86400;
  const body = document.getElementById('c-body');
  let slots = [];
  try {
    if (P.calMode === 'mine') {
      const mine = [...lib.values()].filter(e => e.anilistId && e.key.startsWith('A-al') && ['current', 'planning', 'paused'].includes(e.status));
      if (!mine.length) { body.innerHTML = `<div class="empty"><div class="big">暦</div>Ajoute des animes en cours de diffusion à ta liste pour voir leurs sorties ici.<br><br><button class="btn" id="c-all">Voir toute la saison</button></div>`; body.querySelector('#c-all').onclick = () => { P.calMode = 'all'; savePrefs(); vCalendar(); }; return; }
      const ids = mine.map(e => e.anilistId).sort();
      const res = await cached('cal-mine-' + ids.join('.').slice(0, 200) + '-' + a, 120, () => S.airing(ids, a, b));
      slots = res.map(s => ({ airingAt: s.airingAt, episode: s.episode, media: lib.get('A-al-' + s.mediaId) })).filter(s => s.media);
    } else {
      const res = await cached('cal-all-' + a, 180, () => S.seasonSchedule(a, b));
      slots = res; remember(res.map(r => r.media));
    }
  } catch {
    body.innerHTML = `<div class="empty"><div class="big">電</div>Le calendrier a besoin d'une connexion la première fois.</div>`; return;
  }
  if (routeParts()[0] !== 'calendar') return;
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const per = days.map(d => slots.filter(s => { const t = new Date(s.airingAt * 1000); return t >= d && t < new Date(+d + 864e5); }).sort((x, y) => x.airingAt - y.airingAt));
  if (calDay == null || calDay > 6) { calDay = per[0].length ? 0 : Math.max(0, per.findIndex(x => x.length)); }
  const now = Date.now() / 1000;
  body.innerHTML = `<div class="wk" id="c-wk">${days.map((d, i) => `<button data-d="${i}" class="${i === calDay ? 'on' : ''} ${i === 0 ? 'today' : ''}"><span class="jp">${JDAYS[d.getDay()]}</span><b>${d.getDate()}</b><small>${d.toLocaleDateString('fr', { weekday: 'short' }).replace('.', '')}</small>${per[i].length ? `<i>${per[i].length}</i>` : ''}</button>`).join('')}</div>
    <div class="days ${P.calMode === 'mine' ? 'compact' : ''}">${days.map((d, i) => {
    const list = per[i];
    return `<div class="day ${i === 0 ? 'today' : ''} ${i === calDay ? 'sel' : ''} ${list.length ? '' : 'noday'}"><h3><span class="jp">${JDAYS[d.getDay()]}</span>${i === 0 ? "Aujourd'hui" : d.toLocaleDateString('fr', { weekday: 'long', day: 'numeric' })}<small>${list.length ? list.length + ' sortie' + (list.length > 1 ? 's' : '') : ''}</small></h3>
      ${list.length ? list.map(s => `<div class="slot ${lib.has(s.media.key) ? 'mine' : ''} ${s.airingAt < now ? 'past' : ''}" data-open="${h(s.media.key)}"><span class="hr">${new Date(s.airingAt * 1000).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}</span><div class="art">${art(s.media)}</div>
        <div style="min-width:0"><div class="t">${h(titleOf(s.media))}</div><div class="m">Épisode ${s.episode}${s.media.total ? ' sur ' + s.media.total : ''}${s.airingAt < now ? ' · <span class="ok">sorti</span>' : ''}</div></div></div>`).join('') : `<div class="none">${i === 0 ? 'Rien de prévu aujourd\'hui' : 'Aucune sortie'}</div>`}</div>`;
  }).join('')}</div>`;
  body.querySelector('#c-wk').onclick = ev => { const b = ev.target.closest('[data-d]'); if (!b) return; calDay = Number(b.dataset.d); body.querySelectorAll('#c-wk button').forEach((x, k) => x.classList.toggle('on', k === calDay)); body.querySelectorAll('.day').forEach((x, k) => x.classList.toggle('sel', k === calDay)); };
}
let calDay = null;

// ================= Activité : jours actifs et série =================
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
async function activity() {
  const ev = await db.all('history').catch(() => []);
  const days = {};
  ev.filter(e => e.type === 'progress' || e.type === 'status' || e.type === 'rating').forEach(e => { const k = dayKey(e.at); days[k] = (days[k] || 0) + 1; });
  let streak = 0; const d = new Date();
  if (!days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (days[dayKey(d)]) { streak++; d.setDate(d.getDate() - 1); }
  return { days, streak };
}
function heatmap(days, weeks = 26) {
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - (weeks * 7 - 1) - ((end.getDay() + 6) % 7 === 6 ? 0 : 0));
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // lundi
  const cells = []; const mx = Math.max(1, ...Object.values(days));
  let active = 0, total = 0;
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const n = days[dayKey(d)] || 0; if (n) { active++; total += n; }
    const lv = n ? Math.min(4, 1 + Math.floor(3 * n / mx)) : 0;
    cells.push(`<i class="l${lv}" title="${d.toLocaleDateString('fr', { day: 'numeric', month: 'short' })} : ${n} action${n > 1 ? 's' : ''}"></i>`);
  }
  return { html: `<div class="heat">${cells.join('')}</div><div class="heat-leg"><span>${active} jour${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''} sur ${weeks > 30 ? '12' : '6'} mois</span><span class="grow"></span>Moins <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> Plus</div>`, active };
}

// ================= Profil : stats, journal, réglages =================
async function vProfile() {
  const tab = routeParts()[1] || 'stats';
  $main.innerHTML = `${top('Profil', '', `<a class="iconbtn" href="#/quiz" aria-label="Quiz" title="Quiz">${ICON.quiz}</a>`)}
    <div class="tabs ptabs">${[['stats', 'Stats'], ['recap', 'Récap'], ['collection', 'Collection'], ['journal', 'Journal'], ['settings', 'Réglages']].map(([k, v]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div id="p-body" style="margin-top:18px"></div>`;
  $main.querySelector('.tabs').onclick = ev => { const b = ev.target.closest('button'); if (b) location.replace('#/profile/' + b.dataset.t); };
  ({ stats: pStats, recap: pRecap, collection: pCollection, journal: pJournal, settings: pSettings })[tab]?.(document.getElementById('p-body'));
}

async function pStats(box) {
  const all = [...lib.values()];
  const by = k => all.filter(e => e.kind === k);
  const year = new Date().getFullYear();
  const done = all.filter(e => e.status === 'completed');
  const goal = Number(localStorage.getItem('goal-' + year) || 0);
  const doneYear = done.filter(e => (e.endDate || '').startsWith(String(year))).length;
  const eps = by('anime').reduce((s, e) => s + (e.progress || 0) * (1 + (e.rewatch || 0)), 0);
  const min = by('anime').reduce((s, e) => s + (e.progress || 0) * (e.duration || 24) * (1 + (e.rewatch || 0)), 0)
    + by('film').filter(e => e.status === 'completed').reduce((s, e) => s + (e.duration || 105) * (1 + (e.rewatch || 0)), 0);
  const ch = by('manga').reduce((s, e) => s + (e.progress || 0), 0);
  const vols = by('manga').reduce((s, e) => s + (e.owned || 0), 0);
  const rated = all.filter(e => e.rating);
  const avg = rated.length ? (rated.reduce((s, e) => s + e.rating, 0) / rated.length).toFixed(1) : '–';
  const g = {}; all.filter(e => e.status !== 'dropped' && e.status !== 'planning').forEach(e => (e.genres || []).forEach(x => g[x] = (g[x] || 0) + 1));
  const topG = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const st = STATUSES.map(s => [s, all.filter(e => e.status === s).length]);
  const ys = {}; done.forEach(e => { const y = (e.endDate || '').slice(0, 4); if (y) ys[y] = (ys[y] || 0) + 1; });
  const years = Object.entries(ys).sort((a, b) => b[0] - a[0]).slice(0, 6);
  const dist = Array.from({ length: 10 }, (_, i) => rated.filter(e => e.rating === i + 1).length);
  const bars = (rows, cls = '') => { const mx = Math.max(1, ...rows.map(r => r[1])); return rows.map(([l, n, c]) => `<div class="hbar ${c || ''}"><span>${h(l)}</span><span class="b"><i style="width:${100 * n / mx}%"></i></span><b>${n}</b></div>`).join(''); };
  const hours = Math.round(min / 60);
  const act = await activity();
  const hm = heatmap(act.days, innerWidth >= 960 ? 52 : 26);
  box.innerHTML = `
    <div class="kpis">
      <div class="kpi"><b>${by('anime').length}</b><span>animes</span></div><div class="kpi"><b>${by('manga').length}</b><span>mangas</span></div>
      <div class="kpi"><b>${by('film').length}</b><span>films</span></div><div class="kpi shu"><b>${done.length}</b><span>terminés</span></div>
      <div class="kpi"><b>${eps.toLocaleString('fr')}</b><span>épisodes vus</span></div><div class="kpi"><b>${ch.toLocaleString('fr')}</b><span>chapitres lus</span></div>
      <div class="kpi"><b>${hours.toLocaleString('fr')} h</b><span>≈ ${(hours / 24).toFixed(1)} jours d'écran</span></div><div class="kpi"><b>${avg}</b><span>note moyenne</span></div>
    </div>
    <div class="panel heat-p"><h3 class="ph3"><span class="pi">${ICON.flame}</span>Activité<span class="grow"></span>${act.streak ? `<span class="streak">${ICON.flame}${act.streak} jour${act.streak > 1 ? 's' : ''} d'affilée</span>` : ''}</h3>${hm.html}</div>
    <div class="sgrid">
      <div class="panel"><h3>Objectif ${year}</h3>
        <div class="row" style="gap:18px;margin-top:10px"><div class="ring" style="--p:${goal ? Math.min(100, 100 * doneYear / goal) : 0}"><div><b>${doneYear}</b><span class="tiny muted">${goal ? 'sur ' + goal : 'terminés'}</span></div></div>
          <div class="grow"><p class="small muted">${goal ? (doneYear >= goal ? 'Objectif atteint, bravo ! 🎉' : `Encore ${goal - doneYear} œuvre${goal - doneYear > 1 ? 's' : ''} à terminer cette année.`) : 'Fixe-toi un nombre d\'œuvres à terminer cette année.'}</p>
          <div class="row"><input class="input" id="goal" type="number" inputmode="numeric" min="0" value="${goal || ''}" placeholder="ex. 50" style="width:110px;padding:9px 12px"><button class="btn sm" id="goal-s">OK</button></div></div></div></div>
      <div class="panel"><h3>Par statut</h3>${bars(st.map(([s, n]) => [stLabel(s, 'anime'), n, 's-' + s]))}</div>
      ${topG.length ? `<div class="panel"><h3>Genres favoris</h3>${bars(topG.map(([x, n]) => [GENRES[x] || x, n]))}</div>` : ''}
      ${rated.length ? `<div class="panel"><h3>Mes notes <span class="muted small" style="font-weight:600">· moyenne ${avg}</span></h3><div class="vbars">${dist.map((n, i) => `<div class="vb${n ? '' : ' z'}"><b>${n || ''}</b><span><i style="height:${100 * n / Math.max(1, ...dist)}%"></i></span><small>${i + 1}</small></div>`).join('')}</div></div>` : ''}
      ${years.length ? `<div class="panel"><h3>Terminés par année</h3>${bars(years)}</div>` : ''}
      ${vols ? `<div class="panel"><h3>Collection</h3><p><b style="font-family:var(--display);font-size:28px;font-weight:400">${vols}</b> tomes possédés</p></div>` : ''}
    </div>`;
  const hEl = box.querySelector('.heat'); if (hEl) hEl.scrollLeft = hEl.scrollWidth;
  Promise.all([badgeData(), advancedStats()]).then(([bd, ad]) => {
    if (!box.isConnected) return;
    const g = box.querySelector('.sgrid');
    g.insertAdjacentHTML('beforeend', advancedPanels(ad));
    g.insertAdjacentHTML('afterend', `<div class="sgrid" style="margin-top:16px">${badgesPanel(bd)}</div>`);
    box.querySelector('#bdg-all')?.addEventListener('click', ev => { box.querySelector('.badges').classList.toggle('all'); ev.target.textContent = box.querySelector('.badges.all') ? 'Masquer' : `Voir les ${bd.B.length} badges`; });
  });
  box.querySelector('#goal-s').onclick = () => { localStorage.setItem('goal-' + year, box.querySelector('#goal').value || 0); localStorage.setItem('goalAt-' + year, Date.now()); syncSoon(2000); pStats(box); };
}

const evTxt = e => {
    if (e.type === 'add') return `a ajouté à « ${stLabel(e.value, e.kind)} »`;
    if (e.type === 'status') return `→ ${stLabel(e.value, e.kind)}`;
    if (e.type === 'progress') return `${e.kind === 'manga' ? 'chapitre' : 'épisode'} ${e.value}`;
    if (e.type === 'rating') return e.value ? `noté ${e.value}/10` : 'note retirée';
    if (e.type === 'remove') return 'retiré de la bibliothèque';
    if (e.type === 'import') return 'importé';
    if (e.type === 'mood') { const m = moodOf(e.value); return m ? `souvenir : ${m[1]} ${m[2].toLowerCase()}` : 'souvenir'; }
    return e.type;
};
async function pJournal(box) {
  const ev = (await db.all('history').catch(() => [])).sort((a, b) => b.at - a.at).slice(0, 150);
  const txt = evTxt;
  const EVI = { progress: ICON.play, status: ICON.check, rating: ICON.star, add: ICON.plus, remove: ICON.trash, import: ICON.dl };
  const groups = [];
  ev.forEach(e => { const k = dayKey(e.at); if (!groups.length || groups.at(-1).k !== k) groups.push({ k, at: e.at, list: [] }); groups.at(-1).list.push(e); });
  const dayLbl = t => { const k = dayKey(t), d = new Date(); if (k === dayKey(d)) return "Aujourd'hui"; d.setDate(d.getDate() - 1); if (k === dayKey(d)) return 'Hier'; return new Date(t).toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' }); };
  const memos = [...lib.values()].filter(L => L.hasPhoto || L.mood).sort((a, b) => (b.endDate || '').localeCompare(a.endDate || '') || (b.updatedAt || 0) - (a.updatedAt || 0));
  const memoShelf = memos.length ? `<h2 class="sec" style="margin-top:0">Mes souvenirs <small>${memos.length}</small></h2>${shelf(memos.slice(0, 40).map(L => `<div class="memo-c" data-open="${h(L.key)}"><div class="mc-art" data-ph="${L.hasPhoto ? h(L.key) : ''}">${art(L)}${L.mood ? `<span class="mc-mood">${moodOf(L.mood)?.[1] || ''}</span>` : ''}</div><div class="t">${h(titleOf(L))}</div><div class="m">${L.endDate ? frDate(L.endDate) : ''}</div></div>`))}` : '';
  box.innerHTML = memoShelf + (ev.length ? groups.map(g => `<div class="jday"><div class="jd-h">${dayLbl(g.at)}<span>${g.list.length}</span></div><div class="panel journal">${g.list.map(e => {
      const L = lib.get(e.key);
      return `<div class="ev s-${e.type === 'status' || e.type === 'add' ? e.value : 'current'}" ${L ? `data-open="${h(e.key)}"` : ''}>
      <span class="evi t-${e.type}">${EVI[e.type] || ICON.info}</span>
      ${L ? `<span class="evc">${art(L)}</span>` : ''}
      <span class="evx"><b>${h(L ? titleOf(L) : e.title)}</b><span class="muted">${h(txt(e))}${e.type === 'status' && e.value === 'completed' && L?.mood ? ' · ' + moodOf(L.mood)?.[1] : ''}</span></span><span class="when">${new Date(e.at).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}</span></div>`; }).join('')}</div></div>`).join('')
    : `<div class="empty"><div class="big">記</div>Ton activité apparaîtra ici.</div>`);
  box.querySelectorAll('[data-ph]:not([data-ph=""])').forEach(async el => { const u = await photoUrl(el.dataset.ph); if (u) { const i = new Image(); i.src = u; i.alt = ''; i.className = 'mc-ph'; el.appendChild(i); } });
}

async function pSettings(box) {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const cs = { MANGA: await S.catalogState('MANGA'), ANIME: await S.catalogState('ANIME') };
  const lastBackup = localStorage.getItem('lastBackup');
  box.innerHTML = `<div class="sgrid">
    ${syncPanel()}
    ${remindPanel()}
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.dl}</span>Importer et sauvegarder</h3>
      <div class="lbl" style="margin-top:4px">Importer depuis AniList</div>
      <div class="row"><input class="input grow" id="al-user" placeholder="Ton pseudo AniList" autocapitalize="off" autocomplete="off" style="flex:1;min-width:160px"><button class="btn shu" id="al-go">Importer</button></div>
      <div class="lbl">Autres imports</div>
      <div class="row"><button class="btn sm" id="mal-go">Fichier MyAnimeList</button><button class="btn sm" id="imp">Sauvegarde (.json)</button></div>
      <input type="file" id="mal-f" accept=".xml,.gz,application/xml,text/xml,application/gzip" hidden><input type="file" id="imp-f" accept=".json,application/json" hidden>
      <p class="tiny muted" style="margin:8px 0 0">MyAnimeList : Profil → Export, puis choisis le fichier .xml. Seules les œuvres japonaises sont importées.</p>
      <div id="imp-st" class="small" style="margin-top:6px"></div>
      <div class="lbl">Sauvegarder</div>
      <div class="row"><button class="btn sm shu" id="exp">Exporter (.json)</button><button class="btn sm ghost" id="csv">Tableur (.csv)</button><button class="btn sm ghost" id="al-exp">Vers AniList</button></div>
      <p class="tiny muted" style="margin:8px 0 0">${lib.size} œuvres · dernière sauvegarde : ${lastBackup ? new Date(+lastBackup).toLocaleDateString('fr') : 'jamais'}</p></div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.book}</span>Catalogue hors ligne</h3>
      <p class="small muted">Déjà intégrés : <b style="color:var(--text)">30 700 animes et films</b>. Ajoute les catalogues AniList complets pour tout chercher sans réseau.</p>
      ${catBlock('MANGA', cs.MANGA, 'Mangas, light novels et one-shots', '≈ 60 000 titres · 45 min environ')}
      ${catBlock('ANIME', cs.ANIME, 'Animes et films (fiches AniList)', '≈ 20 000 titres · 15 min environ · complète le catalogue intégré')}
      ${coversBlock()}
    </div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.palette}</span>Affichage</h3>
      <div class="lbl">Thème</div><div class="tabs" id="s-theme">${[['auto', 'Auto'], ['dark', 'Encre'], ['light', 'Papier']].map(([k, v]) => `<button data-v="${k}" class="${P.theme === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="lbl">Couleur d'accent</div><div class="swatches" id="s-acc">${Object.entries(ACCENTS).map(([k, [n, c]]) => `<button data-v="${k}" class="${(P.accent || 'shu') === k ? 'on' : ''}" style="--sw:${c}" aria-label="${n}"><i></i><span>${n}</span></button>`).join('')}</div>
      <div class="lbl">Mode spoiler</div><div class="tabs" id="s-spoil">${[[0, 'Tout afficher'], [1, 'Masquer les spoilers']].map(([k, v]) => `<button data-v="${k}" class="${(P.spoiler ? 1 : 0) === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <p class="tiny muted" style="margin:6px 0 0">Cache le synopsis et les suites des œuvres que tu n'as pas terminées.</p>
      <div class="lbl">Titres affichés</div><div class="tabs" id="s-lang">${[['romaji', 'Rōmaji'], ['en', 'Anglais'], ['ja', '日本語']].map(([k, v]) => `<button data-v="${k}" class="${P.titleLang === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.gear}</span>Application</h3>
      <p class="small muted">Version ${VERSION} · stockage utilisé ${est ? (est.usage / 1048576).toFixed(1) + ' Mo' : '?'}</p>
      <div class="row"><button class="btn sm" id="upd">Chercher une mise à jour</button><button class="btn sm ghost" id="air">Rafraîchir les diffusions</button></div>
      <details class="more-d" style="margin-top:12px"><summary>Sources et licences</summary><p class="tiny muted">Données : <a href="https://anilist.co" target="_blank" rel="noopener" style="color:var(--shu)">AniList</a> (œuvres d'origine japonaise uniquement). Catalogue hors ligne : <a href="https://github.com/manami-project/anime-offline-database" target="_blank" rel="noopener" style="color:var(--shu)">anime-offline-database</a> (manami-project), licence ODbL 1.0. Recherche par image : trace.moe. Livres : Google Books, Open Library. Scanner : ZXing (MIT). Police Dela Gothic One (SIL OFL). Couvertures © leurs ayants droit.</p></details>
      <div class="danger-z"><span class="small muted grow">Effacer toute la bibliothèque et le journal de cet appareil.</span><button class="btn danger sm" id="wipe">Tout effacer</button></div></div>
  </div>`;
  const $ = s => box.querySelector(s);
  bindSync(box);
  bindRemind(box);
  $('#cov-go')?.addEventListener('click', () => downloadCovers(box));
  $('#exp').onclick = exportJSON; $('#csv').onclick = exportCSV; $('#al-exp').onclick = openExportAL;
  $('#imp').onclick = () => $('#imp-f').click(); $('#imp-f').onchange = ev => ev.target.files[0] && importJSON(ev.target.files[0]);
  $('#al-go').onclick = () => importAniList($('#al-user').value.trim(), $('#imp-st'));
  $('#mal-go').onclick = () => $('#mal-f').click(); $('#mal-f').onchange = ev => ev.target.files[0] && importMAL(ev.target.files[0], $('#imp-st'));
  $('#s-theme').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.theme = b.dataset.v; savePrefs(); applyTheme(); pSettings(box); };
  $('#s-acc').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.accent = b.dataset.v; savePrefs(); applyTheme(); pSettings(box); };
  $('#s-spoil').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.spoiler = b.dataset.v === '1'; savePrefs(); pSettings(box); };
  $('#s-lang').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.titleLang = b.dataset.v; savePrefs(); pSettings(box); };
  $('#upd').onclick = async () => { const r = await navigator.serviceWorker?.getRegistration(); if (!r) return toast('Indisponible'); await r.update().catch(() => {}); toast(r.installing || r.waiting ? 'Mise à jour en cours…' : 'Tu as la dernière version'); };
  $('#air').onclick = async () => { await refreshAiring(true); toast('Diffusions à jour'); };
  $('#wipe').onclick = async () => {
    if (!confirm('Effacer toute la bibliothèque de cet appareil ? Pense à exporter avant.')) return;
    if (prompt('Tape EFFACER pour confirmer') !== 'EFFACER') return;
    await Promise.all(['library', 'covers', 'history'].map(s => db.clear(s))); lib.clear(); coverUrls.clear(); toast('Bibliothèque effacée'); pSettings(box);
  };
  box.querySelectorAll('[data-cat]').forEach(btn => btn.onclick = async () => {
    const [type, act] = btn.dataset.cat.split(':');
    if (act === 'stop') { S.stopDownload(type); localStorage.setItem('autoCatOff', 1); toast('Pause après la page en cours'); return; }
    if (act === 'reset') { if (!confirm('Effacer ce catalogue téléchargé ?')) return; await S.resetCatalog(type); return pSettings(box); }
    if (!navigator.onLine) return toast('Connexion nécessaire');
    if (act === 'redo') await S.resetCatalog(type);
    const st = await S.catalogState(type);
    S.downloadCatalog(type, { maxPages: act === 'ess' ? Math.max(100, st.page + 99) : Infinity, onProgress: catProgress });
    localStorage.removeItem('autoCatOff');
    setTimeout(() => pSettings(box), 60);
  });
  for (const t of ['MANGA', 'ANIME']) { const d = S.downloadState(t); if (d?.running) d.onProgress = catProgress; }
}
function catBlock(type, st, label, hint) {
  const d = S.downloadState(type);
  const run = d?.running;
  const total = run ? d.total : st.total;
  const pct = st.done && !run ? 100 : Math.min(99, total / (type === 'MANGA' ? 600 : 200));
  return `<div class="catblk" id="cat-${type}">
    <div class="row"><b class="grow">${label}</b><span class="small" data-c="count">${total ? total.toLocaleString('fr') + ' titres' : '—'}${st.done && !run ? ' ✓' : ''}</span></div>
    <div class="dl"><i data-c="bar" style="width:${pct}%"></i></div>
    <p class="tiny muted" data-c="info">${!run && d?.error ? 'Interrompu : ' + h(d.error) + ' — « Télécharger le reste » reprend là où ça s\'est arrêté.' : run ? (d.wait ? `Pause demandée par AniList (${d.wait} s), reprise automatique…` : 'Téléchargement en cours… garde l\'app ouverte.') : st.done ? 'Complet. « Mettre à jour » ajoute les nouveautés.' : hint}</p>
    <div class="row">${run ? `<button class="btn sm" data-cat="${type}:stop">Pause</button>`
      : st.done ? `<button class="btn sm" data-cat="${type}:redo">Mettre à jour</button>`
      : `<button class="btn sm shu" data-cat="${type}:${st.total ? 'all' : 'ess'}">${st.total ? (st.page > 100 || st.total >= 4900 ? 'Télécharger le reste' : 'Continuer') : 'Les essentiels'}</button>${st.total ? '' : `<button class="btn sm" data-cat="${type}:all">Tout télécharger</button>`}`}
      ${st.total && !run ? `<button class="btn sm ghost" data-cat="${type}:reset">Effacer</button>` : ''}</div></div>`;
}
function catProgress(d) {
  for (const type of ['MANGA', 'ANIME']) {
    if (S.downloadState(type) !== d) continue;
    const el = document.getElementById('cat-' + type);
    if (!el) return;
    if (!d.running) { const pb = document.getElementById('p-body'); if (pb && routeParts()[1] === 'settings') pSettings(pb); return; }
    el.querySelector('[data-c=count]').textContent = d.total.toLocaleString('fr') + ' titres';
    el.querySelector('[data-c=bar]').style.width = Math.min(99, d.total / (type === 'MANGA' ? 600 : 200)) + '%';
    el.querySelector('[data-c=info]').textContent = d.error ? 'Interrompu : ' + d.error : d.wait ? `Pause demandée par AniList (${d.wait} s), reprise automatique…` : 'Téléchargement en cours… garde l\'app ouverte.';
  }
}

// ---------- Import / export ----------
function download(name, content, type) {
  const file = new File([content], name, { type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer:coarse)').matches) {
    return navigator.share({ files: [file], title: name }).catch(e => { if (e.name !== 'AbortError') fallback(); });
  }
  fallback();
  function fallback() { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
}
function exportJSON() {
  const data = { app: 'mangatheque', version: 2, exportedAt: new Date().toISOString(), items: [...lib.values()].map(({ relations, recos, ...e }) => e) };
  localStorage.setItem('lastBackup', Date.now());
  download(`mangatheque-${today()}.json`, JSON.stringify(data, null, 1), 'application/json');
  toast('Sauvegarde exportée');
}
function exportCSV() {
  const cols = ['title', 'titleJa', 'kind', 'format', 'year', 'status', 'progress', 'total', 'volProgress', 'owned', 'rating', 'favorite', 'startDate', 'endDate', 'rewatch', 'notes', 'anilistId', 'malId'];
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [cols.join(';'), ...[...lib.values()].map(e => cols.map(c => esc(c === 'status' ? stLabel(e.status, e.kind) : e[c])).join(';'))];
  download(`mangatheque-${today()}.csv`, '﻿' + rows.join('\n'), 'text/csv');
}
async function mergeItems(items, source) {
  let added = 0, updated = 0;
  for (const it of items) {
    if (!it?.key || !it.title) continue;
    const cur = lib.get(it.key);
    if (!cur) added++; else if ((it.updatedAt || 0) > (cur.updatedAt || 0)) updated++; else continue;
    const e = cur ? { ...cur, ...it } : it;
    lib.set(e.key, e); await db.put('library', e); storeCover(e);
    if (!cur) db.add('history', { key: e.key, title: e.title, kind: e.kind, type: 'import', value: source, at: Date.now() }).catch(() => {});
  }
  if (added || updated) syncSoon(2000);
  return { added, updated };
}
async function importJSON(file) {
  try {
    const d = JSON.parse(await file.text());
    const items = Array.isArray(d) ? d : d.items;
    if (!Array.isArray(items)) throw 0;
    const r = await mergeItems(items, 'fichier');
    toast(`Import : ${r.added} ajoutées, ${r.updated} mises à jour`); refresh();
  } catch { toast('Fichier invalide'); }
}
const fuzzy = d => d?.year ? `${d.year}-${String(d.month || 1).padStart(2, '0')}-${String(d.day || 1).padStart(2, '0')}` : '';
const AL_ST = { CURRENT: 'current', PLANNING: 'planning', COMPLETED: 'completed', PAUSED: 'paused', DROPPED: 'dropped', REPEATING: 'current' };
async function importAniList(user, st) {
  if (!user) return toast('Indique ton nom AniList');
  if (!navigator.onLine) return toast('Connexion nécessaire');
  st.textContent = 'Lecture de ta liste AniList…';
  try {
    const entries = await S.anilistUserLists(user);
    const items = entries.filter(x => x.media && x.media.countryOfOrigin === 'JP' && !x.media.isAdult).map(x => {
      const m = S.fromAniList(x.media);
      return { ...pick(m), status: AL_ST[x.status] || 'planning', progress: x.progress || 0, volProgress: x.progressVolumes || 0, owned: 0,
        rating: x.score ? Math.round(x.score) : 0, notes: x.notes || '', favorite: false, rewatch: x.repeat || 0,
        startDate: fuzzy(x.startedAt), endDate: fuzzy(x.completedAt), addedAt: Date.now(), updatedAt: (x.updatedAt || 0) * 1000 || Date.now() };
    });
    const skipped = entries.length - items.length;
    const r = await mergeItems(items, 'AniList');
    st.innerHTML = `✓ ${r.added} œuvres ajoutées, ${r.updated} mises à jour${skipped ? `, ${skipped} non japonaises ignorées` : ''}.`;
    toast('Import AniList terminé');
  } catch (e) { st.textContent = e.message?.includes('Not Found') || e.message?.includes('User') ? 'Utilisateur introuvable ou liste privée.' : 'Erreur : ' + e.message; }
}
async function importMAL(file, st) {
  try {
    let text;
    if (file.name.endsWith('.gz')) {
      if (!('DecompressionStream' in window)) throw new Error('Décompresse le fichier .gz avant de l\'importer.');
      text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } else text = await file.text();
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const val = (n, t) => n.getElementsByTagName(t)[0]?.textContent?.trim() || '';
    const MST = { Watching: 'current', Reading: 'current', Completed: 'completed', 'On-Hold': 'paused', Dropped: 'dropped', 'Plan to Watch': 'planning', 'Plan to Read': 'planning', 1: 'current', 2: 'completed', 3: 'paused', 4: 'dropped', 6: 'planning' };
    const date = s => s && !s.startsWith('0000') ? s.replace(/-00/g, '-01') : '';
    const rows = [];
    for (const [tag, type] of [['anime', 'ANIME'], ['manga', 'MANGA']]) {
      for (const n of doc.getElementsByTagName(tag)) {
        const id = Number(val(n, type === 'ANIME' ? 'series_animedb_id' : 'manga_mangadb_id')); if (!id) continue;
        rows.push({ type, mal: id, title: val(n, type === 'ANIME' ? 'series_title' : 'manga_title'), status: MST[val(n, 'my_status')] || 'planning',
          progress: Number(val(n, type === 'ANIME' ? 'my_watched_episodes' : 'my_read_chapters')) || 0, vol: Number(val(n, 'my_read_volumes')) || 0,
          rating: Number(val(n, 'my_score')) || 0, start: date(val(n, 'my_start_date')), end: date(val(n, 'my_finish_date')),
          rewatch: Number(val(n, type === 'ANIME' ? 'my_times_watched' : 'my_times_read')) || 0, notes: val(n, 'my_comments') });
      }
    }
    if (!rows.length) throw new Error('Aucune entrée trouvée dans ce fichier.');
    st.textContent = `${rows.length} entrées trouvées, recherche des fiches…`;
    const found = new Map();
    if (navigator.onLine) {
      for (const type of ['ANIME', 'MANGA']) {
        const ids = rows.filter(r => r.type === type).map(r => r.mal);
        const media = await S.byMalIds(ids, type);
        media.forEach(m => found.set(type + m.idMal, m));
        st.textContent = `${found.size} fiches retrouvées…`;
      }
    }
    const items = []; let skipped = 0;
    for (const r of rows) {
      const m = found.get(r.type + r.mal);
      let base;
      if (m) { if (m.countryOfOrigin !== 'JP' || m.isAdult) { skipped++; continue; } base = pick(S.fromAniList(m)); }
      else base = { key: (r.type === 'ANIME' ? 'A' : 'M') + '-mal-' + r.mal, kind: r.type === 'ANIME' ? 'anime' : 'manga', malId: r.mal, title: r.title, genres: [] };
      items.push({ ...base, status: r.status, progress: r.progress, volProgress: r.vol, owned: 0, rating: r.rating, notes: r.notes, favorite: false, rewatch: r.rewatch, startDate: r.start, endDate: r.end, addedAt: Date.now(), updatedAt: Date.now() });
    }
    const res = await mergeItems(items, 'MyAnimeList');
    st.textContent = `✓ ${res.added} œuvres ajoutées, ${res.updated} mises à jour${skipped ? `, ${skipped} non japonaises ignorées` : ''}.`;
    toast('Import MyAnimeList terminé');
  } catch (e) { st.textContent = 'Erreur : ' + (e.message || e); }
}

// ================= Synchronisation entre appareils (Gist GitHub) =================
const SYNC_DROP = ['synopsis', 'chars', 'links', 'relations', 'recos', 'trailer', 'tags', 'banner', 'studios', 'fetchedAt', 'seenAt'];
let syncBusy = false, syncTimer = 0, syncErr = '';
const goalsLocal = () => { const g = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); const m = /^goal-(\d{4})$/.exec(k); if (m) g[m[1]] = { n: Number(localStorage.getItem(k)) || 0, at: Number(localStorage.getItem('goalAt-' + m[1]) || 0) }; } return g; };
async function syncPayload(del) {
  const hist = (await db.all('history').catch(() => [])).sort((a, b) => b.at - a.at).slice(0, 5000).map(({ id, ...x }) => x);
  const lists = await getLists();
  return { app: 'mangatheque', v: 1, at: Date.now(), lists, favPeople: { at: Number(localStorage.getItem('favPeopleAt') || 0), data: favP() }, items: [...lib.values()].map(e => { const o = { ...e }; SYNC_DROP.forEach(k => delete o[k]); return o; }), deleted: del || {}, history: hist, goals: goalsLocal() };
}
function syncSoon(ms = 12000) { if (!Sync.getGist()) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(), ms); }
async function tomb(key) { const d = (await db.get('kv', 'sync-del').catch(() => null)) || {}; d[key] = Date.now(); await db.put('kv', d, 'sync-del').catch(() => {}); }
async function syncNow({ manual } = {}) {
  if (!Sync.getGist() || syncBusy) return;
  if (!navigator.onLine) { if (manual) toast('Connexion nécessaire'); return; }
  clearTimeout(syncTimer); syncBusy = true; syncErr = ''; drawSyncState();
  let changed = 0;
  try {
    let remote = null;
    try { remote = await Sync.pull(); }
    catch (e) { if (e.status === 404) await Sync.connect(Sync.getToken(), await syncPayload()); else throw e; }
    const del = (await db.get('kv', 'sync-del').catch(() => null)) || {};
    for (const k of Object.keys(del)) if (lib.has(k) || Date.now() - del[k] > 400 * 864e5) delete del[k];
    if (remote) {
      for (const [k, ts] of Object.entries(remote.deleted || {})) {
        const cur = lib.get(k);
        if (cur && (cur.updatedAt || 0) < ts) { lib.delete(k); await db.del('library', k); await db.del('covers', k).catch(() => {}); changed++; }
        if (!lib.has(k) && Date.now() - ts < 400 * 864e5) del[k] = Math.max(del[k] || 0, ts);
      }
      for (const it of remote.items || []) {
        if (!it?.key || !it.title) continue;
        if (del[it.key] && del[it.key] >= (it.updatedAt || 0)) continue;
        const cur = lib.get(it.key);
        if (cur && (cur.updatedAt || 0) >= (it.updatedAt || 0)) continue;
        const e = cur ? { ...cur, ...it } : it;
        lib.set(e.key, e); await db.put('library', e); storeCover(e); changed++;
      }
      if (remote.history?.length) {
        const sig = x => `${x.key}|${x.type}|${x.value}|${x.at}`;
        const have = new Set((await db.all('history').catch(() => [])).map(sig));
        for (const x of remote.history) if (!have.has(sig(x))) { have.add(sig(x)); await db.add('history', x).catch(() => {}); }
      }
      if (remote.lists && (remote.lists.at || 0) > ((await getLists()).at || 0)) { await db.put('kv', remote.lists, 'lists'); changed++; }
      if (remote.favPeople && (remote.favPeople.at || 0) > Number(localStorage.getItem('favPeopleAt') || 0)) { localStorage.setItem('favPeople', JSON.stringify(remote.favPeople.data)); localStorage.setItem('favPeopleAt', remote.favPeople.at); }
      for (const [y, g] of Object.entries(remote.goals || {})) {
        if ((g.at || 0) > Number(localStorage.getItem('goalAt-' + y) || 0) || !localStorage.getItem('goal-' + y)) { localStorage.setItem('goal-' + y, g.n); localStorage.setItem('goalAt-' + y, g.at || 0); }
      }
    }
    await db.put('kv', del, 'sync-del');
    const pl = await syncPayload(del), body = JSON.stringify({ ...pl, at: 0 });
    let hsh = 0; for (let i = 0; i < body.length; i++) hsh = (hsh * 31 + body.charCodeAt(i)) | 0;
    const sig = body.length + ':' + hsh;
    if (sig !== localStorage.getItem('syncSig') || !remote) { await Sync.push(pl); localStorage.setItem('syncSig', sig); }
    else localStorage.setItem('syncAt', Date.now());
    if (manual) toast(changed ? `Synchronisé · ${changed} œuvre${changed > 1 ? 's' : ''} mise${changed > 1 ? 's' : ''} à jour` : 'Synchronisé, tout est à jour');
  } catch (e) { syncErr = e.message || String(e); if (manual) toast(syncErr); }
  syncBusy = false;
  drawSyncState();
  if (changed) { const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName); if (!typing && !$modal.open) refresh(); }
}
function drawSyncState() {
  const el = document.getElementById('sync-st'); if (!el) return;
  const at = Number(localStorage.getItem('syncAt') || 0);
  el.innerHTML = syncBusy ? 'Synchronisation…' : syncErr ? `<span style="color:var(--danger)">${h(syncErr)}</span>` : at ? `Dernière synchro ${rel(at)}` : 'Pas encore synchronisé';
}
function syncPanel() {
  const on = !!Sync.getGist();
  return `<div class="panel" id="sync-p"><h3 class="ph3"><span class="pi">${ICON.sync}</span>Synchroniser mes appareils</h3>
    ${on ? `<p class="small muted">Ta bibliothèque, ton journal et tes objectifs sont synchronisés entre tous tes appareils connectés, automatiquement, via un espace privé sur ton compte GitHub${localStorage.getItem('syncUser') ? ` (<b style="color:var(--text)">@${h(localStorage.getItem('syncUser'))}</b>)` : ''}.</p>
      <p class="tiny muted" id="sync-st"></p>
      <div class="row"><button class="btn shu sm" id="sync-now">${ICON.sync} Synchroniser</button><button class="btn ghost sm" id="sync-off">Déconnecter</button></div>`
    : `<p class="small muted">La même liste sur ton iPhone et ton PC, via un espace privé de ton compte GitHub.</p>
      <ol class="steps small">
        <li><a href="https://github.com/settings/tokens/new?scopes=gist&description=Mangath%C3%A8que" target="_blank" rel="noopener" style="color:var(--shu);font-weight:750">Crée un jeton GitHub ${ICON.ext}</a> : la case <b>gist</b> est déjà cochée, choisis « No expiration » puis « Generate token ».</li>
        <li>Copie le jeton (il commence par <code>ghp_</code>) et colle-le ici.</li>
        <li>Sur ton autre appareil, colle le même jeton.</li></ol>
      <div class="row"><input class="input" id="sync-tok" type="password" placeholder="ghp_…" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:180px"><button class="btn shu" id="sync-go">Connecter</button></div>
      <p class="tiny muted" id="sync-st" style="margin-top:8px"></p>`}</div>`;
}
function bindSync(box) {
  const $ = s => box.querySelector(s);
  drawSyncState();
  $('#sync-now')?.addEventListener('click', () => syncNow({ manual: true }));
  $('#sync-off')?.addEventListener('click', () => { if (!confirm('Déconnecter cet appareil ? Tes données restent ici et sur GitHub.')) return; Sync.forget(); pSettings(box); });
  $('#sync-go')?.addEventListener('click', async () => {
    const tok = $('#sync-tok').value.trim();
    if (!tok) return toast('Colle ton jeton GitHub');
    if (!navigator.onLine) return toast('Connexion nécessaire');
    const st = $('#sync-st'); st.textContent = 'Connexion à GitHub…';
    try {
      const r = await Sync.connect(tok, await syncPayload());
      st.textContent = `Connecté (@${r.user}), première synchronisation…`;
      await syncNow();
      toast('Synchronisation activée'); pSettings(box);
    } catch (e) { st.innerHTML = `<span style="color:var(--danger)">${h(e.message || e)}</span>`; }
  });
}

// ================= Objectif de l'année =================
function goalInfo(year = new Date().getFullYear()) {
  const goal = Number(localStorage.getItem('goal-' + year) || 0);
  const done = [...lib.values()].filter(e => e.status === 'completed' && (e.endDate || '').startsWith(String(year))).length;
  const now = new Date(), start = new Date(year, 0, 1), end = new Date(year + 1, 0, 1);
  const frac = year === now.getFullYear() ? (now - start) / (end - start) : 1;
  const expected = goal * frac, ahead = Math.round(done - expected);
  const monthsLeft = Math.max(1, Math.ceil((1 - frac) * 12));
  return { goal, done, ahead, pct: goal ? Math.min(100, 100 * done / goal) : 0, expPct: Math.min(100, frac * 100), perMonth: goal > done ? Math.ceil((goal - done) / monthsLeft) : 0 };
}
function goalCard() {
  const year = new Date().getFullYear(), g = goalInfo(year);
  if (!g.goal) return lib.size ? `<a class="goal-c empty-goal" href="#/profile/stats"><span class="pi">${ICON.target}</span><span class="grow"><b>${g.done} terminé${g.done > 1 ? 's' : ''} en ${year}</b><span class="tiny muted">Fixe-toi un objectif pour l'année</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</a>` : '';
  const msg = g.done >= g.goal ? 'Objectif atteint, bravo ! 🎉' : g.ahead > 0 ? `En avance de ${g.ahead} sur le rythme` : g.ahead < 0 ? `${-g.ahead} de retard · ~${g.perMonth} par mois pour y arriver` : 'Pile dans le rythme';
  return `<a class="goal-c" href="#/profile/stats"><span class="pi">${ICON.target}</span><span class="grow"><span class="row" style="gap:6px;justify-content:space-between"><b>Objectif ${year}</b><span class="gn"><b>${g.done}</b> / ${g.goal}</span></span>
    <span class="gbar"><i style="width:${g.pct}%"></i><em style="left:${g.expPct}%"></em></span><span class="tiny muted">${msg}</span></span></a>`;
}

// ================= « Que regarder ce soir ? » =================
const pick0 = { kind: 'all', time: 'any', from: 'planning' };
function openPicker() {
  const P0 = Object.assign({}, pick0, P.picker || {});
  const pool = () => [...lib.values()].filter(e => {
    if (P0.from === 'planning' ? e.status !== 'planning' : P0.from === 'current' ? !['current', 'paused'].includes(e.status) : !['planning', 'current', 'paused'].includes(e.status)) return false;
    if (P0.kind !== 'all' && e.kind !== P0.kind) return false;
    if (P0.time !== 'any') {
      const max = Number(P0.time);
      if (e.kind === 'manga') return max >= 30;
      const d = e.kind === 'film' ? (e.duration || 105) : (e.duration || 24);
      if (d > max) return false;
    }
    return true;
  });
  let last = '';
  const draw = () => {
    const list = pool();
    let e = null;
    if (list.length) { const c = list.length > 1 ? list.filter(x => x.key !== last) : list; e = c[Math.floor(Math.random() * c.length)]; last = e.key; }
    const seg = (id, opts, cur) => `<div class="tabs pk" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    $modal.innerHTML = `<div class="mh"><h3>Que regarder ce&nbsp;soir&nbsp;?</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
      <div class="mb">
        <div class="lbl" style="margin-top:6px">Quoi</div>${seg('pk-kind', [['all', 'Tout'], ['anime', 'Anime'], ['film', 'Film'], ['manga', 'Manga']], P0.kind)}
        <div class="lbl">Temps dispo</div>${seg('pk-time', [['any', 'Peu importe'], ['15', '≤ 15 min'], ['30', '≤ 30 min'], ['120', '≤ 2 h']], P0.time)}
        <div class="lbl">Dans</div>${seg('pk-from', [['planning', 'À voir / À lire'], ['current', 'En cours'], ['both', 'Les deux']], P0.from)}
        <div class="pk-res">${e ? `<div class="pk-card" data-go="${h(e.key)}"><div class="sc">${art(e, true)}</div><div class="grow" style="min-width:0">
            <div class="tiny muted" style="font-weight:750;letter-spacing:.08em;text-transform:uppercase">${h(FMT[e.format] || KIND1[e.kind])}${e.year ? ' · ' + e.year : ''}</div>
            <h4>${h(titleOf(e))}</h4>
            <div class="small muted">${e.kind === 'film' ? (e.duration ? e.duration + ' min' : 'Film') : e.kind === 'manga' ? `${e.progress ? 'Reprendre au chapitre ' + (e.progress + 1) : 'Chapitre 1'}${e.total ? ' sur ' + e.total : ''}` : `${e.progress ? 'Épisode ' + (e.progress + 1) : 'Épisode 1'}${e.total ? ' sur ' + e.total : ''}${e.duration ? ' · ' + e.duration + ' min' : ''}`}</div>
            ${e.score ? `<div class="small" style="color:var(--gold);font-weight:750;margin-top:4px">★ ${e.score.toFixed(1)}</div>` : ''}</div></div>
          <div class="row" style="margin-top:14px"><button class="btn shu grow" id="pk-go" style="flex:1">${ICON.play} C'est parti</button><button class="btn" id="pk-again">${ICON.dice} Une autre idée</button></div>
          <p class="tiny muted" style="text-align:center;margin:10px 0 0">${list.length} possibilité${list.length > 1 ? 's' : ''} avec ces filtres</p>`
        : `<div class="empty" style="padding:26px 10px">Rien ne correspond.<br>Élargis les filtres ou ajoute des titres à ta liste « À voir ».</div>`}</div></div>`;
    openModal();
    const segBind = (id, key) => $modal.querySelector('#' + id).onclick = ev => { const b = ev.target.closest('[data-v]'); if (!b) return; P0[key] = b.dataset.v; P.picker = { ...P0 }; savePrefs(); draw(); };
    segBind('pk-kind', 'kind'); segBind('pk-time', 'time'); segBind('pk-from', 'from');
    $modal.querySelector('#pk-again')?.addEventListener('click', draw);
    const go = async () => {
      if (!e) return; $modal.close();
      if (e.status === 'planning') { applyStatus(e, 'current'); await save(e, { quiet: true }); toast(`Bon visionnage ! « ${titleOf(e)} » passe en cours`); }
      location.hash = '#/m/' + enc(e.key);
    };
    $modal.querySelector('#pk-go')?.addEventListener('click', go);
    $modal.querySelector('[data-go]')?.addEventListener('click', () => { $modal.close(); location.hash = '#/m/' + enc(e.key); });
  };
  draw();
}

// ================= Ordre de visionnage d'une franchise =================
async function openFranchise(m) {
  const type = m.kind === 'manga' ? 'MANGA' : 'ANIME';
  $modal.innerHTML = `<div class="mh"><h3>${m.kind === 'manga' ? 'Ordre de lecture' : 'Ordre de visionnage'}</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><p class="small muted" style="margin-top:0">Toute la franchise dans l'ordre de sortie.</p><div class="list fr-list">${Array.from({ length: 4 }, () => '<div class="skel" style="height:70px;border-radius:14px"></div>').join('')}</div></div>`;
  openModal();
  let list;
  try {
    list = await cached('fr-' + type + m.anilistId, 60 * 24 * 7, async () => ({ items: await S.franchise(m.anilistId, type) }));
    list = list.items;
  } catch (err) {
    const box = $modal.querySelector('.fr-list'); if (box) box.innerHTML = `<div class="empty" style="padding:24px">${navigator.onLine ? 'AniList ne répond pas, réessaie dans un instant.' : 'Disponible avec une connexion.'}</div>`;
    return;
  }
  list.forEach(x => seen.set(x.key, x));
  const draw = () => {
    const box = $modal.querySelector('.fr-list'); if (!box || !$modal.open) return;
    const inLib = list.filter(x => lib.has(x.key));
    const doneN = inLib.filter(x => lib.get(x.key).status === 'completed').length;
    $modal.querySelector('.mb>p').innerHTML = `${list.length} œuvre${list.length > 1 ? 's' : ''} dans l'ordre de sortie · <b style="color:var(--text)">${doneN} terminée${doneN > 1 ? 's' : ''}</b>`;
    box.innerHTML = list.map((x, i) => {
      const L = lib.get(x.key);
      const meta = [FMT[x.format] || KIND1[x.kind], x.year, x.total ? `${x.total} ${short(x.kind)}` : x.duration && x.kind === 'film' ? x.duration + ' min' : ''].filter(Boolean).join(' · ');
      return `<div class="li fr ${x.key === m.key ? 'cur' : ''} ${L?.status === 'completed' ? 'done' : ''}" data-fr="${h(x.key)}"><span class="fr-n">${i + 1}</span><div class="art">${art(L || x)}</div>
        <div class="info"><div class="t">${h(titleOf(L || x))}</div><div class="m">${h(meta)}${x.released ? '' : ' · <span style="color:var(--shu)">à venir</span>'}</div>
        ${L ? `<div class="m s-${L.status}"><span class="dot"></span>${h(stLabel(L.status, L.kind))}${L.kind !== 'film' && L.status !== 'completed' ? ` · ${L.progress || 0}${L.total ? '/' + L.total : ''}` : ''}</div>` : ''}</div>
        ${L ? (L.status === 'completed' ? `<span class="iconbtn ok" aria-label="Terminé">${ICON.check}</span>` : '') : `<button class="iconbtn" data-fadd="${h(x.key)}" aria-label="Ajouter à ma liste">${ICON.plus}</button>`}</div>`;
    }).join('');
  };
  draw();
  $modal.querySelector('.fr-list').onclick = async ev => {
    const add = ev.target.closest('[data-fadd]');
    if (add) { const x = list.find(y => y.key === add.dataset.fadd); await addToLib(x, 'planning'); toast(`Ajouté à « ${stLabel('planning', x.kind)} »`); draw(); return; }
    const row = ev.target.closest('[data-fr]'); if (!row) return;
    $modal.close(); location.hash = '#/m/' + enc(row.dataset.fr);
  };
}

// ================= Collection papier =================
async function pCollection(box) {
  const mangas = [...lib.values()].filter(e => e.kind === 'manga');
  const al = await volAlerts();
  const coll = mangas.filter(e => (e.owned || 0) > 0 || (e.labels || []).includes('Collection') || (e.labels || []).includes('À acheter'));
  const owned = coll.reduce((s, e) => s + (e.owned || 0), 0);
  const missing = e => e.volumes ? Math.max(0, e.volumes - (e.owned || 0)) : 0;
  const complete = coll.filter(e => e.volumes && (e.owned || 0) >= e.volumes);
  const todo = coll.filter(e => !e.volumes || (e.owned || 0) < e.volumes).sort((a, b) => (b.airing === 'RELEASING') - (a.airing === 'RELEASING') || missing(a) - missing(b));
  const miss = coll.reduce((s, e) => s + missing(e), 0);
  const shop = todo.filter(e => !e.volumes || (e.owned || 0) < e.volumes).map(e => ({ e, n: (e.owned || 0) + 1 }));
  const row = e => {
    const pct = e.volumes ? Math.min(100, 100 * (e.owned || 0) / e.volumes) : 0;
    const m = missing(e);
    const txt = e.volumes ? (m ? `${e.owned || 0}/${e.volumes} tomes · il manque ${m === 1 ? 'le tome ' + e.volumes : `les tomes ${(e.owned || 0) + 1} à ${e.volumes}`}` : `${e.volumes} tomes · collection complète ✓`)
      : `${e.owned || 0} tome${(e.owned || 0) > 1 ? 's' : ''}${e.airing === 'RELEASING' ? ' · série en cours au Japon' : ''}`;
    return `<div class="li" data-open="${h(e.key)}"><div class="art">${art(e)}</div><div class="info"><div class="t">${h(titleOf(e))}</div>
      <div class="m">${h(txt)}</div>${al[e.key]?.n && al[e.key].n === (e.owned || 0) + 1 ? `<div class="m vol-m">${h(volTxt(al[e.key]))}</div>` : ''}${e.volumes ? `<div class="pbar"><i style="width:${pct}%;${m ? '' : 'background:var(--matcha)'}"></i></div>` : ''}</div>
      <button class="iconbtn shu" data-vol="${h(e.key)}" aria-label="J'ai acheté le tome suivant">+1</button></div>`;
  };
  const scanBtn = `<button class="fr-btn" id="c-scan"><span class="pi">${ICON.scan}</span><span class="grow"><b>Scanner un tome</b><span class="tiny muted">Vise le code-barres au dos : le tome s'ajoute à ta collection</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</button>`;
  const lastV = Number(localStorage.getItem('volCheck') || 0);
  const volBtn = `<div class="row vol-chk"><span class="tiny muted grow">Nouveaux tomes : ${lastV ? 'vérifié le ' + new Date(lastV).toLocaleDateString('fr', { day: 'numeric', month: 'short' }) : 'jamais vérifié'} (Google Books, éditions françaises)</span><button class="btn sm ghost" id="c-vchk">${ICON.bell} Vérifier</button></div>`;
  box.innerHTML = coll.length ? `${scanBtn}${volBtn}
    <div class="kpis"><div class="kpi shu"><b>${owned.toLocaleString('fr')}</b><span>tomes possédés</span></div><div class="kpi"><b>${coll.length}</b><span>séries</span></div>
      <div class="kpi"><b>${complete.length}</b><span>complètes</span></div><div class="kpi"><b>${miss}</b><span>tomes manquants</span></div></div>
    ${shop.length ? `<div class="panel" style="margin-top:14px"><h3 class="ph3"><span class="pi">${ICON.tag}</span>Liste de courses<span class="grow"></span><button class="btn sm ghost" id="c-copy">Copier</button></h3>
      <div class="shop">${shop.slice(0, 30).map(({ e, n }) => `<div class="sh-i"><span class="grow">${h(titleOf(e))}</span><b>tome ${n}</b></div>`).join('')}</div></div>` : ''}
    ${todo.length ? `<h2 class="sec">À compléter <small>${todo.length}</small></h2><div class="list" style="margin-top:0">${todo.map(row).join('')}</div>` : ''}
    ${complete.length ? `<h2 class="sec">Complètes <small>${complete.length}</small></h2><div class="list" style="margin-top:0">${complete.map(row).join('')}</div>` : ''}
    <p class="tiny muted" style="margin-top:18px">Sur la fiche d'un manga, touche les tomes que tu possèdes. Le « +1 » ajoute le tome suivant.</p>`
    : `<div class="empty"><div class="big">蔵</div>Ta collection papier apparaîtra ici.<br>Sur la fiche d'un manga de ta liste, indique les <b>tomes possédés</b>.<br><br><div class="row" style="justify-content:center"><button class="btn shu" id="c-scan">${ICON.scan} Scanner un tome</button><a class="btn" href="#/library">Ouvrir ma liste</a></div></div>`;
  box.querySelector('#c-scan')?.addEventListener('click', openScanner);
  box.querySelector('#c-vchk')?.addEventListener('click', async ev => {
    if (!navigator.onLine) return toast('Hors ligne');
    ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Recherche…';
    const n = await checkNewVolumes(true).catch(() => 0);
    toast(n ? `${n} nouveau${n > 1 ? 'x' : ''} tome${n > 1 ? 's' : ''} trouvé${n > 1 ? 's' : ''}` : 'Rien de nouveau pour l\'instant'); pCollection(box);
  });
  box.querySelector('#c-copy')?.addEventListener('click', async () => {
    const txt = shop.map(({ e, n }) => `- ${titleOf(e)} : tome ${n}`).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Liste copiée'); } catch { toast('Copie impossible'); }
  });
  box.querySelectorAll('[data-vol]').forEach(b => b.onclick = async ev => {
    ev.stopPropagation();
    const e = lib.get(b.dataset.vol); if (!e) return;
    if (e.volumes && (e.owned || 0) >= e.volumes) return toast('Collection déjà complète');
    e.owned = (e.owned || 0) + 1; await save(e, { quiet: true }); toast(`${titleOf(e)} · tome ${e.owned} ajouté`); pCollection(box);
  });
}

// ================= Récap de l'année =================
async function recapData(year) {
  const Y = String(year);
  const all = [...lib.values()];
  const done = all.filter(e => e.status === 'completed' && (e.endDate || '').startsWith(Y)).sort((a, b) => (a.endDate || '').localeCompare(b.endDate || ''));
  const hist = (await db.all('history').catch(() => [])).sort((a, b) => a.at - b.at);
  const last = new Map(); let eps = 0, chs = 0, min = 0;
  const months = Array(12).fill(0); const days = new Set();
  for (const x of hist) {
    if (x.type !== 'progress') continue;
    const prev = last.get(x.key) || 0; last.set(x.key, x.value);
    const d = new Date(x.at); if (d.getFullYear() !== year) continue;
    const delta = Math.max(0, (x.value || 0) - prev);
    if (!delta) continue;
    days.add(dayKey(x.at)); months[d.getMonth()] += delta;
    const L = lib.get(x.key);
    if (x.kind === 'manga') chs += delta; else { eps += delta; min += delta * (L?.duration || 24); }
  }
  for (const x of hist) if (new Date(x.at).getFullYear() === year && x.type !== 'import') days.add(dayKey(x.at));
  done.filter(e => e.kind === 'film').forEach(e => { min += e.duration || 105; });
  const g = {}; done.forEach(e => (e.genres || []).forEach(x => g[x] = (g[x] || 0) + 1));
  const topG = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const best = done.filter(e => e.rating).sort((a, b) => b.rating - a.rating || (b.score || 0) - (a.score || 0)).slice(0, 5);
  const bm = months.indexOf(Math.max(...months));
  const sorted = [...days].sort(); let streak = 0, cur = 0, prevD = null;
  for (const k of sorted) { const d = new Date(k); cur = prevD && (d - prevD) / 864e5 === 1 ? cur + 1 : 1; streak = Math.max(streak, cur); prevD = d; }
  return { year, done, n: { anime: done.filter(e => e.kind === 'anime').length, manga: done.filter(e => e.kind === 'manga').length, film: done.filter(e => e.kind === 'film').length },
    eps, chs, hours: Math.round(min / 60), topG, best, bestMonth: months[bm] ? bm : -1, months, activeDays: days.size, streak, first: done[0], lastD: done.at(-1), goal: goalInfo(year) };
}
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
async function pRecap(box) {
  const now = new Date();
  const years = new Set([now.getFullYear()]);
  [...lib.values()].forEach(e => { const y = Number((e.endDate || '').slice(0, 4)); if (y > 1990 && y <= now.getFullYear()) years.add(y); });
  const ys = [...years].sort((a, b) => b - a).slice(0, 6);
  if (!P.recapYear || !ys.includes(P.recapYear)) P.recapYear = now.getMonth() === 0 && ys.includes(now.getFullYear() - 1) ? now.getFullYear() - 1 : now.getFullYear();
  const r = await recapData(P.recapYear);
  const tot = r.n.anime + r.n.manga + r.n.film;
  const mx = Math.max(1, ...r.months);
  box.innerHTML = `<div class="row" style="justify-content:center;margin-bottom:16px"><div class="tabs" id="rc-y" style="flex:0 1 auto">${ys.map(y => `<button data-y="${y}" class="${y === r.year ? 'on' : ''}">${y}</button>`).join('')}</div></div>
    <div class="recap">
      <div class="rc-hero"><span class="hanko" aria-hidden="true">年</span><div class="sub">Mon année ${r.year}</div><b class="rc-big">${tot}</b><span>œuvre${tot > 1 ? 's' : ''} terminée${tot > 1 ? 's' : ''}</span>
        <div class="rc-split"><span><b>${r.n.anime}</b> anime${r.n.anime > 1 ? 's' : ''}</span><span><b>${r.n.manga}</b> manga${r.n.manga > 1 ? 's' : ''}</span><span><b>${r.n.film}</b> film${r.n.film > 1 ? 's' : ''}</span></div></div>
      <div class="rc-grid">
        <div class="rc-c"><b>${r.eps.toLocaleString('fr')}</b><span>épisodes vus</span></div>
        <div class="rc-c"><b>${r.chs.toLocaleString('fr')}</b><span>chapitres lus</span></div>
        <div class="rc-c"><b>${r.hours.toLocaleString('fr')} h</b><span>devant l'écran</span></div>
        <div class="rc-c"><b>${r.activeDays}</b><span>jours actifs · série de ${r.streak}</span></div>
      </div>
      ${r.bestMonth >= 0 ? `<div class="panel"><h3>Mois le plus actif : ${MONTHS[r.bestMonth]}</h3><div class="rc-months">${r.months.map((n, i) => `<div class="${i === r.bestMonth ? 'on' : ''}"><span><i style="height:${100 * n / mx}%"></i></span><small>${MONTHS[i][0].toUpperCase()}</small></div>`).join('')}</div></div>` : ''}
      ${r.topG.length ? `<div class="panel"><h3>Mes genres de l'année</h3><div class="rc-genres">${r.topG.map(([g, n], i) => `<div><span class="rk">${i + 1}</span><b>${h(GENRES[g] || g)}</b><span class="muted small">${n} œuvre${n > 1 ? 's' : ''}</span></div>`).join('')}</div></div>` : ''}
      ${r.best.length ? `<div class="panel"><h3>Mon top ${r.best.length}</h3><div class="rc-top">${r.best.map((e, i) => `<div data-open="${h(e.key)}"><div class="art">${art(e)}<span class="rk">${i + 1}</span></div><div class="t">${h(titleOf(e))}</div><div class="m">★ ${e.rating}/10</div></div>`).join('')}</div></div>` : ''}
      ${r.goal.goal ? `<div class="panel"><h3>Objectif ${r.year} : ${r.goal.done} / ${r.goal.goal}</h3><div class="gbar" style="margin:10px 0 4px"><i style="width:${r.goal.pct}%"></i></div><p class="small muted">${r.goal.done >= r.goal.goal ? 'Objectif atteint ! 🎉' : `${Math.round(r.goal.pct)} % de l'objectif`}</p></div>` : ''}
      ${r.first ? `<div class="panel small"><p style="margin:0">Premier titre terminé : <b>${h(titleOf(r.first))}</b>${r.lastD && r.lastD !== r.first ? `<br>Dernier en date : <b>${h(titleOf(r.lastD))}</b>` : ''}</p></div>` : ''}
      ${tot ? `<div class="row" style="justify-content:center;margin-top:6px"><button class="btn shu" id="rc-share">${ICON.share} Partager en image</button></div>`
        : `<div class="empty" style="padding:30px 10px">Termine des œuvres en ${r.year} pour remplir ton récap.<br>Les dates de fin servent à le construire.</div>`}
    </div>`;
  box.querySelector('#rc-y').onclick = ev => { const b = ev.target.closest('[data-y]'); if (!b) return; P.recapYear = Number(b.dataset.y); savePrefs(); pRecap(box); };
  box.querySelector('#rc-share')?.addEventListener('click', () => shareRecap(r));
}
async function shareRecap(r) {
  const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  await document.fonts?.load?.('80px "Dela Gothic One"').catch(() => {});
  const cs = getComputedStyle(document.documentElement);
  const shu = cs.getPropertyValue('--shu').trim() || '#ff3d2e';
  const DISP = '"Dela Gothic One", system-ui, sans-serif', BODY = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#16131a'); g.addColorStop(1, '#0b0b0e'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.globalAlpha = .12; x.fillStyle = shu; x.beginPath(); x.arc(W - 120, 260, 420, 0, 7); x.fill(); x.globalAlpha = 1;
  x.fillStyle = shu; x.beginPath(); x.roundRect(80, 110, 110, 110, 26); x.fill();
  x.fillStyle = '#fff'; x.font = `64px ${DISP}`; x.textAlign = 'center'; x.fillText('年', 135, 188);
  x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,.6)'; x.font = `700 34px ${BODY}`; x.fillText('MANGATHÈQUE', 220, 155);
  x.fillStyle = '#fff'; x.font = `52px ${DISP}`; x.fillText(`Mon année ${r.year}`, 220, 212);
  const tot = r.n.anime + r.n.manga + r.n.film;
  x.font = `260px ${DISP}`; x.fillStyle = shu; x.fillText(String(tot), 76, 520);
  x.fillStyle = '#fff'; x.font = `800 52px ${BODY}`; x.fillText(`œuvre${tot > 1 ? 's' : ''} terminée${tot > 1 ? 's' : ''}`, 84, 600);
  x.fillStyle = 'rgba(255,255,255,.7)'; x.font = `600 40px ${BODY}`; const pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`; x.fillText(`${pl(r.n.anime, 'anime')} · ${pl(r.n.manga, 'manga')} · ${pl(r.n.film, 'film')}`, 84, 664);
  const box = (bx, by, big, lbl) => { x.fillStyle = 'rgba(255,255,255,.07)'; x.beginPath(); x.roundRect(bx, by, 440, 190, 34); x.fill(); x.fillStyle = '#fff'; x.font = `72px ${DISP}`; x.fillText(big, bx + 34, by + 102); x.fillStyle = 'rgba(255,255,255,.6)'; x.font = `650 32px ${BODY}`; x.fillText(lbl, bx + 36, by + 152); };
  box(80, 730, r.eps.toLocaleString('fr'), 'épisodes vus'); box(560, 730, r.chs.toLocaleString('fr'), 'chapitres lus');
  box(80, 950, r.hours.toLocaleString('fr') + ' h', "devant l'écran"); box(560, 950, String(r.activeDays), 'jours actifs');
  let y = 1240;
  if (r.topG.length) { x.fillStyle = 'rgba(255,255,255,.6)'; x.font = `800 30px ${BODY}`; x.fillText('GENRES FAVORIS', 84, y); x.fillStyle = '#fff'; x.font = `48px ${DISP}`; x.fillText(r.topG.map(([gg]) => GENRES[gg] || gg).join(' · '), 84, y + 70); y += 150; }
  if (r.best.length) {
    x.fillStyle = 'rgba(255,255,255,.6)'; x.font = `800 30px ${BODY}`; x.fillText('MON TOP', 84, y); y += 30;
    const cw = 168, chh = 240;
    for (let i = 0; i < Math.min(5, r.best.length); i++) {
      const e = r.best[i], bx = 84 + i * (cw + 18);
      x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.roundRect(bx, y, cw, chh, 18); x.fill();
      const url = coverUrls.get(e.key);
      if (url) { try { const im = new Image(); im.src = url; await im.decode(); x.save(); x.beginPath(); x.roundRect(bx, y, cw, chh, 18); x.clip(); const s = Math.max(cw / im.width, chh / im.height); x.drawImage(im, bx + (cw - im.width * s) / 2, y + (chh - im.height * s) / 2, im.width * s, im.height * s); x.restore(); } catch {} }
      x.fillStyle = shu; x.beginPath(); x.arc(bx + 26, y + 26, 22, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = `800 26px ${BODY}`; x.textAlign = 'center'; x.fillText(String(i + 1), bx + 26, y + 35); x.textAlign = 'left';
      x.fillStyle = '#fff'; x.font = `700 24px ${BODY}`; let t = titleOf(e); while (x.measureText(t).width > cw && t.length > 3) t = t.slice(0, -2); if (t !== titleOf(e)) t = t.replace(/.$/, '…'); x.fillText(t, bx, y + chh + 36);
    }
  }
  x.fillStyle = 'rgba(255,255,255,.4)'; x.font = `600 28px ${BODY}`; x.fillText('Fait avec Mangathèque', 84, H - 80);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const file = new File([blob], `mangatheque-recap-${r.year}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title: `Mon année ${r.year}` }).catch(() => {});
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// ================= Couvertures hors ligne =================
let coverJob = null;
const missingCovers = () => [...lib.values()].filter(e => e.cover && !coverUrls.has(e.key));
function coversBlock() {
  const total = [...lib.values()].filter(e => e.cover).length, miss = missingCovers().length;
  return `<div class="catblk" id="cov-blk"><div class="row"><b class="grow">Couvertures de ma liste</b><span class="small" data-c="n">${(total - miss).toLocaleString('fr')} / ${total.toLocaleString('fr')}${!miss && total ? ' ✓' : ''}</span></div>
    <div class="dl"><i data-c="bar" style="width:${total ? 100 * (total - miss) / total : 0}%"></i></div>
    <p class="tiny muted" data-c="info">${coverJob ? 'Téléchargement des couvertures…' : miss ? `${miss} couverture${miss > 1 ? 's' : ''} pas encore enregistrée${miss > 1 ? 's' : ''} sur l'appareil.` : 'Toutes les couvertures s\'affichent même sans réseau.'}</p>
    ${miss && !coverJob ? `<div class="row"><button class="btn sm shu" id="cov-go">Tout enregistrer</button></div>` : ''}</div>`;
}
async function downloadCovers(box) {
  if (coverJob || !navigator.onLine) return navigator.onLine || toast('Connexion nécessaire');
  const list = missingCovers(); const total = [...lib.values()].filter(e => e.cover).length;
  coverJob = { done: 0, failed: 0 };
  const upd = () => { const el = document.getElementById('cov-blk'); if (!el) return; const ok = total - missingCovers().length; el.querySelector('[data-c=n]').textContent = `${ok.toLocaleString('fr')} / ${total.toLocaleString('fr')}`; el.querySelector('[data-c=bar]').style.width = 100 * ok / Math.max(1, total) + '%'; el.querySelector('[data-c=info]').textContent = coverJob ? `Téléchargement… ${coverJob.done}/${list.length}` : ''; el.querySelector('#cov-go')?.remove(); };
  upd();
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const e = list[i++];
      try {
        const r = await fetch(e.cover, { mode: 'cors', referrerPolicy: 'no-referrer' });
        if (!r.ok) throw 0;
        const b = await r.blob(); await db.put('covers', b, e.key); coverUrls.set(e.key, URL.createObjectURL(b));
      } catch { coverJob.failed++; }
      coverJob.done++; upd();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const f = coverJob.failed; coverJob = null;
  toast(f ? `Couvertures enregistrées (${f} introuvable${f > 1 ? 's' : ''})` : 'Toutes les couvertures sont enregistrées');
  const pb = document.getElementById('p-body'); if (pb && routeParts()[1] === 'settings') pSettings(pb);
}

// ================= Recommandations perso =================
async function personalRecos() {
  const all = [...lib.values()];
  const seeds = all.filter(e => e.anilistId && (e.rating >= 7 || e.favorite || (e.status === 'completed' && !e.rating) || (e.status === 'current' && (e.progress || 0) >= 3)))
    .sort((a, b) => (b.favorite - a.favorite) || (b.rating || 0) - (a.rating || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 10);
  if (!seeds.length) return null;
  const gw = {};
  all.forEach(e => { if (e.status === 'planning') return; const w = e.rating ? (e.rating - 5.5) / 4.5 : e.status === 'dropped' ? -0.6 : 0.3; (e.genres || []).forEach(g => gw[g] = (gw[g] || 0) + w); });
  const ids = seeds.map(s => s.anilistId);
  const data = await cached('recos-' + ids.join(','), 60 * 24, () => S.recosFor(ids));
  const score = new Map();
  seeds.forEach(s => (data[s.anilistId] || []).forEach(({ r, m }) => {
    if (lib.has(m.key)) return;
    const c = score.get(m.key) || { m, sc: 0, from: [] };
    c.sc += ((s.rating || 7.5) / 10 + (s.favorite ? .3 : 0)) * (1 + Math.log1p(Math.max(0, r)) / 3);
    if (!c.from.includes(s)) c.from.push(s);
    score.set(m.key, c);
  }));
  for (const c of score.values()) { const gs = c.m.genres || []; c.sc += gs.reduce((a, g) => a + (gw[g] || 0), 0) / Math.max(1, gs.length) * .5 + (c.m.score || 6) / 20; }
  return [...score.values()].sort((a, b) => b.sc - a.sc).slice(0, 24);
}
async function homeRecos() {
  if (!document.getElementById('h-reco')) return;
  try {
    const recs = await personalRecos();
    const el = document.getElementById('h-reco'); if (!el) return;
    if (!recs?.length) { el.innerHTML = ''; return; }
    recs.forEach(c => seen.set(c.m.key, c.m));
    el.innerHTML = `<h2 class="sec">Pour toi <small>selon tes goûts</small></h2>${shelf(recs.map(c => poster(c.m, { browse: true }).replace('<div class="t">', `<div class="rel-kind">Comme ${h(titleOf(c.from[0]))}</div><div class="t">`)))}`;
    initShelves(el);
  } catch { const el = document.getElementById('h-reco'); if (el) el.innerHTML = ''; }
}

// ================= Saison anime =================
const SORDER = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
async function vSeason(arg) {
  const cur = curSeason();
  let [y, s] = arg && /^\d{4}-[A-Z]+$/.test(arg) ? arg.split('-') : [cur.year, cur.season];
  y = Number(y); if (!SORDER.includes(s)) s = cur.season;
  const shift = d => { let i = SORDER.indexOf(s) + d, yy = y; if (i < 0) { i = 3; yy--; } if (i > 3) { i = 0; yy++; } return yy + '-' + SORDER[i]; };
  const F = P.seasonFmt || 'all';
  $main.innerHTML = `${top(`${SEASONS[s]} ${y}`, 'Saison anime', `<a class="iconbtn" href="#/season/${shift(-1)}" aria-label="Saison précédente">${ICON.back}</a><a class="iconbtn" href="#/season/${shift(1)}" aria-label="Saison suivante">${ICON.back.replace('class="i"', 'class="i" style="transform:rotate(180deg)"')}</a>`)}
    <div class="tabs" id="se-f" style="max-width:520px">${[['all', 'Tout'], ['TV', 'Séries TV'], ['MOVIE', 'Films'], ['other', 'OVA · ONA']].map(([k, v]) => `<button data-k="${k}" class="${F === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="row se-bar"><span class="small muted grow" id="se-n"></span><button class="chip ${P.seasonHide ? 'on' : ''}" id="se-hide">Masquer ma liste</button>
      <select class="input" id="se-sort" style="width:auto;padding:8px 12px"><option value="pop">Popularité</option><option value="score" ${P.seasonSort === 'score' ? 'selected' : ''}>Note</option><option value="date" ${P.seasonSort === 'date' ? 'selected' : ''}>Date de sortie</option></select></div>
    <div id="se-body"><div class="posters">${Array.from({ length: 12 }, () => '<div class="poster"><div class="art skel"></div></div>').join('')}</div></div>`;
  $main.querySelector('#se-f').onclick = ev => { const b = ev.target.closest('[data-k]'); if (!b) return; P.seasonFmt = b.dataset.k; savePrefs(); vSeason(arg); };
  $main.querySelector('#se-hide').onclick = () => { P.seasonHide = !P.seasonHide; savePrefs(); vSeason(arg); };
  $main.querySelector('#se-sort').onchange = ev => { P.seasonSort = ev.target.value; savePrefs(); vSeason(arg); };
  let list;
  try { list = await cached(`season-${y}-${s}`, 360, () => S.seasonAll(s, y)); }
  catch { const b = document.getElementById('se-body'); if (b) b.innerHTML = `<div class="empty"><div class="big">季</div>${navigator.onLine ? 'AniList ne répond pas, réessaie dans un instant.' : 'Disponible avec une connexion.'}</div>`; return; }
  if (routeParts()[0] !== 'season') return;
  list.forEach(m => seen.set(m.key, m));
  const mine = list.filter(m => lib.has(m.key)).length;
  let shown = list.filter(m => F === 'all' || (F === 'other' ? !['TV', 'TV_SHORT', 'MOVIE'].includes(m.format) : F === 'TV' ? ['TV', 'TV_SHORT'].includes(m.format) : m.format === F));
  if (P.seasonHide) shown = shown.filter(m => !lib.has(m.key));
  if (P.seasonSort === 'score') shown.sort((a, b) => (b.score || 0) - (a.score || 0));
  if (P.seasonSort === 'date') shown.sort((a, b) => (a.nextEp?.at || 9e12) - (b.nextEp?.at || 9e12));
  document.getElementById('se-n').textContent = `${list.length} animes · ${mine} dans ta liste`;
  document.getElementById('se-body').innerHTML = shown.length ? `<div class="posters">${shown.map(m => poster(m, { browse: true })).join('')}</div>` : `<div class="empty"><div class="big">季</div>Rien à afficher avec ces filtres.</div>`;
}

// ================= Watchlist intelligente =================
const PRIO = { 1: 'Haute', 0: 'Normale', '-1': 'Basse' };
function planMinutes(e) {
  if (e.kind === 'film') return e.duration || 105;
  if (e.kind === 'manga') return e.total ? (e.total - (e.progress || 0)) * 5 : null;
  return e.total ? (e.total - (e.progress || 0)) * (e.duration || 24) : null;
}
const fmtMin = m => { if (m == null) return '?'; const hh = Math.floor(m / 60); return hh >= 1 ? `${hh.toLocaleString('fr')} h${m % 60 && hh < 10 ? ' ' + String(Math.round(m % 60)).padStart(2, '0') : ''}` : `${Math.round(m)} min`; };
function watchlistSummary(list) {
  const mins = list.map(planMinutes), known = mins.filter(m => m != null);
  const tot = known.reduce((a, b) => a + b, 0);
  const hi = list.filter(e => e.prio === 1).length;
  return `<div class="wl-sum"><div><b>${list.length}</b><span>titres</span></div><div><b>${fmtMin(tot)}</b><span>à prévoir${known.length < list.length ? ' (≈)' : ''}</span></div><div><b>${hi}</b><span>priorité haute</span></div>
    <button class="btn sm shu" id="wl-pick">${ICON.dice} Que choisir ?</button></div>`;
}

// ================= Notes par épisode / chapitre =================
function epNotesBlock(L) {
  if (L.kind === 'film') return '';
  const u = L.kind === 'manga' ? 'Ch.' : 'Ép.';
  const notes = Object.entries(L.epNotes || {}).sort((a, b) => b[0] - a[0]);
  return `<div class="lbl">Notes par ${L.kind === 'manga' ? 'chapitre' : 'épisode'} ${notes.length ? `<b style="color:var(--text)">${notes.length}</b>` : ''}</div>
    <div class="epn" id="t-epn">${notes.map(([n, t]) => `<div class="epn-i"><span class="epn-n">${u} ${n}</span><span class="grow">${h(t)}</span><button class="iconbtn" data-epdel="${n}" aria-label="Supprimer">${ICON.x2}</button></div>`).join('')}
      <div class="epn-f"><input class="input" id="t-epn-n" type="number" inputmode="numeric" min="1" value="${Math.max(1, L.progress || 1)}" aria-label="Numéro"><input class="input grow" id="t-epn-t" placeholder="Ton avis sur ${L.kind === 'manga' ? 'ce chapitre' : 'cet épisode'}…" maxlength="400"><button class="btn sm shu" id="t-epn-go">Ajouter</button></div></div>`;
}
function bindEpNotes(L, up) {
  const box = $main.querySelector('#t-epn'); if (!box) return;
  const add = async () => {
    const n = parseInt($main.querySelector('#t-epn-n').value) || 0, t = $main.querySelector('#t-epn-t').value.trim();
    if (!n || !t) return toast('Indique un numéro et une note');
    L.epNotes = { ...(L.epNotes || {}), [n]: t }; await up(); toast(`Note ajoutée (${L.kind === 'manga' ? 'chapitre' : 'épisode'} ${n})`);
  };
  $main.querySelector('#t-epn-go').onclick = add;
  $main.querySelector('#t-epn-t').onkeydown = ev => { if (ev.key === 'Enter') add(); };
  box.onclick = async ev => { const b = ev.target.closest('[data-epdel]'); if (!b) return; const o = { ...(L.epNotes || {}) }; delete o[b.dataset.epdel]; L.epNotes = o; await up(); };
}

// ================= Rappels de sortie =================
const notifOK = () => 'Notification' in window && Notification.permission === 'granted' && P.notif;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
async function notify(title, body, url, tag) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url } };
    if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
  } catch {}
}
const airedOf = e => e.nextEp ? (e.nextEp.at * 1000 <= Date.now() ? e.nextEp.ep : e.nextEp.ep - 1) : (e.airing === 'FINISHED' ? e.total || 0 : 0);
let notifTimers = [];
function checkNewEpisodes() {
  if (!notifOK()) return;
  const seenEp = JSON.parse(localStorage.getItem('notifEp') || '{}');
  const follow = [...lib.values()].filter(e => e.kind === 'anime' && ['current', 'planning'].includes(e.status) && (e.nextEp || e.airing === 'RELEASING'));
  for (const e of follow) {
    const a = airedOf(e);
    if (seenEp[e.key] == null) { seenEp[e.key] = a; continue; }
    if (a > seenEp[e.key] && a > (e.progress || 0)) notify(`Épisode ${a} disponible`, `${titleOf(e)} vient de sortir au Japon.`, '#/m/' + enc(e.key), 'ep-' + e.key);
    seenEp[e.key] = Math.max(seenEp[e.key], a);
  }
  localStorage.setItem('notifEp', JSON.stringify(seenEp));
  notifTimers.forEach(clearTimeout); notifTimers = [];
  for (const e of follow) if (e.nextEp) { const dt = e.nextEp.at * 1000 - Date.now(); if (dt > 0 && dt < 12 * 3600e3) notifTimers.push(setTimeout(() => { refreshAiring(true).then(checkNewEpisodes); }, dt + 60e3)); }
}
async function exportIcs(btn) {
  if (!navigator.onLine) return toast('Connexion nécessaire');
  const follow = [...lib.values()].filter(e => e.kind === 'anime' && e.anilistId && e.key.startsWith('A-al') && ['current', 'planning', 'paused'].includes(e.status) && e.airing !== 'FINISHED');
  if (!follow.length) return toast('Aucun anime en cours de diffusion dans ta liste');
  btn.disabled = true; btn.textContent = 'Préparation…';
  try {
    const a = Math.floor(Date.now() / 1000), b = a + 28 * 86400;
    const slots = await S.airing(follow.map(e => e.anilistId), a, b);
    const st = d => new Date(d * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const esc = t => String(t).replace(/[\\,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const ev = slots.map(s => { const e = lib.get('A-al-' + s.mediaId); const t = e ? titleOf(e) : (s.media?.title?.romaji || 'Anime'); const dur = (e?.duration || 24) * 60;
      return ['BEGIN:VEVENT', `UID:mangatheque-${s.mediaId}-${s.episode}@alx-trn.github.io`, `DTSTAMP:${st(a)}`, `DTSTART:${st(s.airingAt)}`, `DTEND:${st(s.airingAt + dur)}`,
        `SUMMARY:${esc(`${t} · épisode ${s.episode}`)}`, `DESCRIPTION:${esc('Diffusion au Japon · Mangathèque')}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t + ' · nouvel épisode')}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'].join('\r\n'); });
    if (!ev.length) { toast('Aucune diffusion prévue dans les 4 semaines'); return; }
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mangatheque//FR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Mangathèque · sorties', ...ev, 'END:VCALENDAR'].join('\r\n');
    download(`mangatheque-sorties-${today()}.ics`, ics, 'text/calendar');
    toast(`${ev.length} épisode${ev.length > 1 ? 's' : ''} ajouté${ev.length > 1 ? 's' : ''} au fichier agenda`);
  } catch { toast('AniList ne répond pas, réessaie'); }
  finally { btn.disabled = false; btn.innerHTML = `${ICON.cal} Ajouter à mon agenda`; }
}
function remindPanel() {
  const sup = 'Notification' in window;
  const perm = sup ? Notification.permission : 'unsupported';
  const on = notifOK();
  return `<div class="panel"><h3 class="ph3"><span class="pi">${ICON.bell}</span>Rappels de sortie</h3>
    <p class="small muted">Sois prévenu quand un nouvel épisode d'un anime que tu suis sort au Japon.</p>
    <div class="row" style="margin-top:10px">${on ? `<button class="btn sm" id="nt-off">${ICON.bell} Notifications activées · couper</button>`
      : `<button class="btn sm shu" id="nt-on" ${!sup || perm === 'denied' ? 'disabled' : ''}>${ICON.bell} Activer les notifications</button>`}
      <button class="btn sm" id="nt-ics">${ICON.cal} Ajouter à mon agenda</button></div>
    <p class="tiny muted" style="margin-top:10px">${!sup ? (isIOS && !standalone ? 'Sur iPhone, installe d\'abord l\'app sur l\'écran d\'accueil (Partager → Sur l\'écran d\'accueil) pour activer les notifications.' : 'Les notifications ne sont pas disponibles dans ce navigateur.')
      : perm === 'denied' ? 'Notifications bloquées : autorise-les dans les réglages du navigateur.'
      : 'Les notifications arrivent quand l\'app est ouverte. Pour être prévenu même app fermée, ajoute les 4 prochaines semaines de sorties à ton agenda.'}</p></div>`;
}
function bindRemind(box) {
  box.querySelector('#nt-on')?.addEventListener('click', async () => {
    const r = await Notification.requestPermission().catch(() => 'denied');
    if (r === 'granted') { P.notif = true; savePrefs(); localStorage.removeItem('notifEp'); checkNewEpisodes(); notify('Rappels activés', 'Tu seras prévenu des nouveaux épisodes.', '#/calendar', 'hello'); toast('Notifications activées'); }
    else toast('Notifications refusées');
    pSettings(box);
  });
  box.querySelector('#nt-off')?.addEventListener('click', () => { P.notif = false; savePrefs(); pSettings(box); });
  box.querySelector('#nt-ics').onclick = ev => exportIcs(ev.currentTarget);
}

// ================= Scanner un tome (code-barres ISBN) =================
let scanStop = null;
function parseVolume(title) {
  const r = parseVolume0(title);
  r.series = r.series.replace(/\s*[-–—:,(]\s*(?:nouvelle |new )?(?:é|e)dition.*$/i, '').replace(/\s*[-–—:,(]?\s*\b(?:perfect|deluxe|ultimate|collector|double|kanzenban|int[ée]grale|coffret)\b.*$/i, '').trim() || r.series;
  return r;
}
function parseVolume0(title) {
  const t = title.replace(/\s+/g, ' ').trim();
  let m = t.match(/^(.*?)[\s,.:\-–—(]*\b(?:tome|t|vol(?:ume)?|n°|no|#|book)\.?\s*(\d{1,3})\b/i);
  if (m && m[1]) return { series: m[1].replace(/[\s\-–—,:.]+$/, ''), vol: +m[2] };
  m = t.match(/^(.*?)[\s,.:\-–—#]+(\d{1,3})\s*$/);
  if (m && m[1]) return { series: m[1].replace(/[\s\-–—,:.]+$/, ''), vol: +m[2] };
  return { series: t, vol: 0 };
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function openScanner() {
  $modal.innerHTML = `<div class="mh"><h3>Scanner un tome</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><div class="scan-v"><video id="sc-v" playsinline muted autoplay></video><div class="scan-frame"><i></i></div><p class="scan-msg" id="sc-msg">Démarrage de la caméra…</p></div>
      <p class="small muted" style="margin:12px 0 6px">Vise le code-barres au dos du tome (ISBN). Ou tape-le :</p>
      <div class="row"><input class="input" id="sc-isbn" inputmode="numeric" placeholder="978…" maxlength="17" style="flex:1;min-width:150px"><button class="btn shu" id="sc-go">Chercher</button></div>
      <div id="sc-res"></div></div>`;
  openModal();
  const msg = t => { const el = document.getElementById('sc-msg'); if (el) el.textContent = t; };
  const go = isbn => { isbn = String(isbn).replace(/\D/g, ''); if (!/^97[89]\d{10}$/.test(isbn) && !/^\d{9}[\dX]$/.test(isbn)) return toast('ISBN invalide'); stopScan(); handleIsbn(isbn); };
  $modal.querySelector('#sc-go').onclick = () => go($modal.querySelector('#sc-isbn').value);
  $modal.querySelector('#sc-isbn').onkeydown = ev => { if (ev.key === 'Enter') go(ev.target.value); };
  $modal.addEventListener('close', stopScan, { once: true });
  const video = $modal.querySelector('#sc-v');
  if (!navigator.mediaDevices?.getUserMedia) { msg('Caméra indisponible ici : tape l\'ISBN.'); return; }
  try {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats?.() || []).includes('ean_13')) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = stream; await video.play().catch(() => {});
      const det = new BarcodeDetector({ formats: ['ean_13'] }); let alive = true;
      scanStop = () => { alive = false; stream.getTracks().forEach(t => t.stop()); };
      msg('Cadre le code-barres');
      const loop = async () => { if (!alive) return; try { const r = await det.detect(video); const c = r.find(x => /^97[89]/.test(x.rawValue)); if (c) { navigator.vibrate?.(30); return go(c.rawValue); } } catch {} setTimeout(loop, 250); };
      loop();
    } else {
      await loadScript('vendor/zxing.min.js');
      const hints = new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13]]]);
      const reader = new ZXing.BrowserMultiFormatReader(hints, 250);
      scanStop = () => { try { reader.reset(); } catch {} };
      msg('Cadre le code-barres');
      await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, res => { if (res && /^97[89]/.test(res.getText())) { navigator.vibrate?.(30); go(res.getText()); } });
    }
  } catch (e) { msg(e?.name === 'NotAllowedError' ? 'Accès à la caméra refusé : tape l\'ISBN.' : 'Caméra indisponible : tape l\'ISBN.'); }
}
function stopScan() { try { scanStop?.(); } catch {} scanStop = null; const v = document.getElementById('sc-v'); if (v?.srcObject) { v.srcObject.getTracks().forEach(t => t.stop()); v.srcObject = null; } }
async function handleIsbn(isbn) {
  const res = document.getElementById('sc-res'); if (!res) return;
  document.querySelector('.scan-v')?.classList.add('done');
  res.innerHTML = `<div class="spin" style="margin:20px auto"></div>`;
  const book = navigator.onLine ? await S.isbnLookup(isbn) : null;
  let series = '', vol = 0;
  if (book) ({ series, vol } = parseVolume(book.title));
  const draw = async () => {
    const q = S.norm(series);
    const mine = q ? [...lib.values()].filter(e => e.kind === 'manga' && [e.title, e.titleEn, e.titleJa, ...(e.altTitles || [])].some(t => { const n = S.norm(t); return n && (n.includes(q) || q.includes(n)); })) : [];
    let found = [];
    if (q) { try { found = navigator.onLine ? (await S.explore({ term: series, kind: 'manga' })).items.slice(0, 6) : await S.searchOffline(series, 'manga', 6); } catch {} }
    const cands = [...mine, ...found.filter(m => !mine.some(x => x.key === m.key))].slice(0, 8);
    cands.forEach(m => { if (!lib.has(m.key)) seen.set(m.key, m); });
    const el = document.getElementById('sc-res'); if (!el) return;
    el.innerHTML = `<div class="scan-book">${book ? `<b>${h(book.title)}</b><span class="tiny muted">ISBN ${isbn}${book.authors?.length ? ' · ' + h(book.authors.slice(0, 2).join(', ')) : ''}</span>` : `<b>Livre introuvable</b><span class="tiny muted">ISBN ${isbn} · cherche la série ci-dessous</span>`}</div>
      <div class="two" style="grid-template-columns:1fr 100px;margin-top:10px"><div><div class="lbl" style="margin-top:0">Série</div><input class="input" id="sc-s" value="${h(series)}" placeholder="Nom de la série"></div><div><div class="lbl" style="margin-top:0">Tome</div><input class="input" id="sc-n" type="number" inputmode="numeric" min="1" value="${vol || ''}"></div></div>
      <div class="lbl">C'est lequel ?</div>
      <div class="list" style="margin-top:0">${cands.length ? cands.map(m => { const L = lib.get(m.key); return `<div class="li" data-pick="${h(m.key)}"><div class="art">${art(L || m)}</div><div class="info"><div class="t">${h(titleOf(L || m))}</div><div class="m">${L ? `Dans ta liste · ${L.owned || 0} tome${(L.owned || 0) > 1 ? 's' : ''}` : h([FMT[m.format], m.year, m.volumes ? m.volumes + ' tomes' : ''].filter(Boolean).join(' · '))}</div></div><span class="iconbtn shu" aria-hidden="true">${ICON.plus}</span></div>`; }).join('')
        : `<p class="small muted">Aucune série trouvée. Corrige le nom ci-dessus.</p>`}</div>
      <button class="btn ghost sm" id="sc-again" style="margin-top:12px">${ICON.scan} Scanner un autre tome</button>`;
    const sEl = el.querySelector('#sc-s');
    sEl.onchange = () => { series = sEl.value.trim(); vol = parseInt(el.querySelector('#sc-n').value) || vol; draw(); };
    el.querySelector('#sc-n').onchange = ev => { vol = parseInt(ev.target.value) || 0; };
    el.querySelector('#sc-again').onclick = openScanner;
    el.querySelector('.list').onclick = async ev => {
      const row = ev.target.closest('[data-pick]'); if (!row) return;
      const m = lib.get(row.dataset.pick) || seen.get(row.dataset.pick);
      const n = parseInt(el.querySelector('#sc-n').value) || 0;
      const L = lib.get(m.key) || await addToLib(m, 'planning');
      const before = L.owned || 0;
      L.owned = Math.max(before, n || before + 1); if (L.volumes && L.owned > L.volumes) L.volumes = L.owned;
      if (!L.labels?.includes('Collection')) L.labels = [...(L.labels || []), 'Collection'];
      const ser = el.querySelector('#sc-s').value.trim(); if (ser) L.bookSeries = ser;
      await save(L, { quiet: true });
      toast(L.owned > before ? `${titleOf(L)} · ${n && n > before + 1 ? `tomes 1 à ${L.owned}` : `tome ${L.owned}`} dans ta collection` : `Tu avais déjà le tome ${n}`);
      openScanner();
    };
  };
  draw();
}

// ================= Recherche par capture d'écran =================
async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 720 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
  } catch { return file; }
}
const tc = sec => { sec = Math.max(0, Math.floor(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
function openTrace() {
  $modal.innerHTML = `<div class="mh"><h3>Quel est cet anime ?</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><p class="small muted" style="margin-top:0">Envoie une capture d'écran d'un anime : l'app retrouve l'œuvre, l'épisode et le moment exact.</p>
      <label class="drop" id="tr-drop"><input type="file" accept="image/*" id="tr-f" hidden>${ICON.image}<b>Choisir une image</b><span class="tiny muted">${matchMedia('(pointer:fine)').matches ? 'ou glisse-la ici, ou colle-la (Ctrl+V)' : 'depuis tes photos ou tes captures'}</span></label>
      <div id="tr-res"></div><p class="tiny muted" style="margin:12px 0 0">Recherche par <a href="https://trace.moe" target="_blank" rel="noopener" style="color:var(--shu)">trace.moe</a>. Marche mieux avec une image plein écran, sans recadrage.</p></div>`;
  openModal();
  const run = async file => {
    if (!file || !file.type.startsWith('image/')) return;
    if (!navigator.onLine) return toast('Connexion nécessaire');
    const res = document.getElementById('tr-res'); if (!res) return;
    const url = URL.createObjectURL(file);
    res.innerHTML = `<div class="tr-prev"><img src="${url}" alt=""></div><div class="spin" style="margin:18px auto"></div>`;
    try {
      const list = (await S.traceSearch(await shrinkImage(file))).slice(0, 4);
      if (!list.length) throw new Error('Aucun anime reconnu.');
      const ids = [...new Set(list.map(x => x.id))];
      let media = [];
      try { const d = await S.gql(`query($ids:[Int]){ Page(perPage:10){ media(id_in:$ids){ ${S.FIELDS} } } }`, { ids }); media = d.Page.media.filter(m => m.countryOfOrigin === 'JP').map(S.fromAniList); media.forEach(m => seen.set(m.key, m)); } catch {}
      const el = document.getElementById('tr-res'); if (!el) return;
      const best = list[0];
      el.innerHTML = `<div class="tr-prev"><img src="${url}" alt=""></div>
        <div class="lbl">${best.sim >= .9 ? 'Trouvé !' : 'Résultats possibles'}</div><div class="list" style="margin-top:0">${list.map(x => {
          const m = media.find(y => y.anilistId === x.id); const L = m && lib.get(m.key);
          const t = m ? titleOf(L || m) : (x.title.romaji || x.title.english || x.title.native || 'Anime');
          return `<div class="li tr-i" ${m ? `data-tr="${h(m.key)}"` : ''}><div class="art tr-a">${x.image ? `<img src="${h(x.image)}" alt="" loading="lazy">` : m ? art(m) : ''}</div>
            <div class="info"><div class="t">${h(t)}</div><div class="m">${x.episode ? `Épisode ${x.episode} · ` : ''}${tc(x.from)}${m?.year ? ' · ' + m.year : ''}</div>
            <div class="m"><span class="simb"><i style="width:${Math.round(x.sim * 100)}%"></i></span>${Math.round(x.sim * 100)} %${L ? ` · <span class="s-${L.status}"><span class="dot"></span> ${h(stLabel(L.status, L.kind))}</span>` : ''}</div></div>
            ${m && !L ? `<button class="iconbtn shu" data-tradd="${h(m.key)}" aria-label="Ajouter">${ICON.plus}</button>` : ''}</div>`; }).join('')}</div>
        ${list[0].sim < .85 ? '<p class="tiny muted">Ressemblance faible : essaie avec une autre image.</p>' : ''}`;
      el.querySelector('.list').onclick = async ev => {
        const a = ev.target.closest('[data-tradd]');
        if (a) { ev.stopPropagation(); const m = seen.get(a.dataset.tradd); await addToLib(m, 'planning'); toast(`Ajouté à « ${stLabel('planning', m.kind)} »`); a.remove(); return; }
        const row = ev.target.closest('[data-tr]'); if (!row) return;
        $modal.close(); location.hash = '#/m/' + enc(row.dataset.tr);
      };
    } catch (e) { const el = document.getElementById('tr-res'); if (el) el.innerHTML = `<div class="tr-prev"><img src="${url}" alt=""></div><p class="small" style="color:var(--danger)">${h(e.message || 'Erreur')}</p>`; }
  };
  const f = $modal.querySelector('#tr-f');
  f.onchange = () => run(f.files[0]);
  const drop = $modal.querySelector('#tr-drop');
  drop.ondragover = ev => { ev.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = ev => { ev.preventDefault(); drop.classList.remove('over'); run(ev.dataTransfer.files[0]); };
  const paste = ev => { if (!$modal.open || !document.getElementById('tr-drop')) return removeEventListener('paste', paste); const it = [...(ev.clipboardData?.items || [])].find(i => i.type.startsWith('image/')); if (it) run(it.getAsFile()); };
  addEventListener('paste', paste);
}

// ================= Planificateur de marathon =================
const dayDiff = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
function marathonInfo(L) {
  const M = L.marathon; if (!M || !L.total) return null;
  const days = Math.max(1, dayDiff(M.start, M.end) + 1);
  const elapsed = Math.min(days, Math.max(0, dayDiff(M.start, today()) + 1));
  const todo = L.total - M.from;
  const target = Math.min(L.total, M.from + Math.ceil(todo * elapsed / days));
  const prevTarget = Math.min(L.total, M.from + Math.ceil(todo * (elapsed - 1) / days));
  const left = L.total - (L.progress || 0);
  const daysLeft = Math.max(0, dayDiff(today(), M.end) + 1);
  const perDay = daysLeft ? Math.ceil(left / daysLeft) : left;
  const done = (L.progress || 0) >= L.total, late = !done && today() > M.end;
  return { days, elapsed, target, left, daysLeft, perDay, done, late, diff: (L.progress || 0) - target, behind: Math.max(0, prevTarget - (L.progress || 0)), pct: Math.min(100, 100 * ((L.progress || 0) - M.from) / Math.max(1, todo)), expPct: 100 * elapsed / days };
}
function openMarathon(L) {
  const u = L.kind === 'manga' ? 'chapitres' : 'épisodes';
  const left = L.total - (L.progress || 0);
  const def = new Date(Date.now() + 14 * 864e5); const defS = new Date(def - def.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  $modal.innerHTML = `<div class="mh"><h3>Planifier un marathon</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><p class="small muted" style="margin-top:0">Encore <b style="color:var(--text)">${left} ${u}</b> pour finir <b style="color:var(--text)">${h(titleOf(L))}</b>${timeLeft(L) ? ` (${timeLeft(L)})` : ''}.</p>
      <div class="lbl">Je veux finir avant le</div><input class="input" type="date" id="mr-d" min="${today()}" value="${h(L.marathon?.end || defS)}">
      <div class="row" style="margin-top:10px">${[[3, '3 jours'], [7, '1 semaine'], [14, '2 semaines'], [30, '1 mois']].map(([n, l]) => `<button class="chip" data-mr="${n}">${l}</button>`).join('')}</div>
      <div class="mr-plan" id="mr-plan"></div>
      <div class="row" style="margin-top:14px"><button class="btn shu" id="mr-go" style="flex:1">${ICON.flame} Lancer le marathon</button>${L.marathon ? `<button class="btn ghost" id="mr-stop">Arrêter</button>` : ''}</div></div>`;
  openModal();
  const d = $modal.querySelector('#mr-d');
  const plan = () => {
    const n = Math.max(1, dayDiff(today(), d.value) + 1), per = Math.ceil(left / n);
    const mins = L.kind === 'anime' ? per * (L.duration || 24) : L.kind === 'manga' ? per * 5 : 0;
    $modal.querySelector('#mr-plan').innerHTML = d.value < today() ? '<p class="small" style="color:var(--danger)">Choisis une date à venir.</p>'
      : `<div class="mr-big"><b>${per}</b><span>${per > 1 ? u : u.slice(0, -1)} par jour</span></div><p class="small muted" style="text-align:center;margin:0">pendant ${n} jour${n > 1 ? 's' : ''}${mins ? ` · environ ${fmtMin(mins)} par jour` : ''}</p>`;
  };
  d.oninput = plan; plan();
  $modal.querySelectorAll('[data-mr]').forEach(b => b.onclick = () => { const x = new Date(Date.now() + (Number(b.dataset.mr) - 1) * 864e5); d.value = new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); plan(); });
  $modal.querySelector('#mr-go').onclick = async () => {
    if (!d.value || d.value < today()) return toast('Choisis une date à venir');
    L.marathon = { start: today(), end: d.value, from: L.progress || 0 };
    if (L.status === 'planning' || L.status === 'paused') applyStatus(L, 'current');
    $modal.close(); await save(L); toast('Marathon lancé ! Suis-le depuis l\'Accueil');
  };
  $modal.querySelector('#mr-stop')?.addEventListener('click', async () => { delete L.marathon; $modal.close(); await save(L); toast('Marathon arrêté'); });
}
function marathonShelf() {
  const ms = [...lib.values()].filter(e => e.marathon && e.total && !((e.progress || 0) >= e.total && today() > e.marathon.end));
  if (!ms.length) return '';
  return `<h2 class="sec">Marathons <small>${ms.length} en cours</small></h2><div class="mr-list">${ms.map(e => {
    const i = marathonInfo(e); const u = short(e.kind);
    const msg = i.done ? 'Terminé, bravo ! 🎉' : i.late ? `Date dépassée · encore ${i.left} ${u}` : i.diff >= 0 ? (i.diff > 0 ? `En avance de ${i.diff} ${u}` : 'Objectif du jour atteint ✓') + ` · ${i.perDay}/jour` : i.behind ? `${i.behind} ${u} de retard · objectif du jour : ${u} ${i.target}` : `Aujourd'hui : encore ${-i.diff} (jusqu'à l'${u} ${i.target})`;
    return `<div class="mr-c" data-open="${h(e.key)}"><div class="sc">${art(e)}</div><div class="grow" style="min-width:0"><div class="row" style="justify-content:space-between;gap:6px;flex-wrap:nowrap"><b class="ell">${h(titleOf(e))}</b><span class="tiny muted" style="white-space:nowrap">${i.done ? '' : `J-${i.daysLeft}`}</span></div>
      <span class="gbar" style="margin:8px 0 6px"><i style="width:${i.pct}%"></i><em style="left:${i.expPct}%"></em></span><div class="tiny ${i.behind && !i.done ? '' : 'muted'}" ${i.behind && !i.done ? 'style="color:var(--gold)"' : ''}>${msg}</div></div>
      ${!i.done ? `<button class="iconbtn shu" data-plus="${h(e.key)}" aria-label="+1">+1</button>` : ''}</div>`; }).join('')}</div>`;
}

// ================= Studios et seiyuu =================
const favP = () => JSON.parse(localStorage.getItem('favPeople') || '{"studios":[],"staff":[]}');
function setFavP(f) { localStorage.setItem('favPeople', JSON.stringify(f)); localStorage.setItem('favPeopleAt', Date.now()); syncSoon(); }
async function vPerson(kind, id) {
  id = Number(id);
  const isStudio = kind === 'studio';
  $main.innerHTML = `<div class="top"><button class="iconbtn" id="pp-back" aria-label="Retour">${ICON.back}</button><div class="grow"><div class="sub">${isStudio ? 'Studio' : 'Seiyuu · voix japonaise'}</div><h1 id="pp-t">…</h1></div><button class="iconbtn" id="pp-fav" aria-label="Favori">${ICON.heart}</button></div>
    <div id="pp-body"><div class="posters">${Array.from({ length: 10 }, () => '<div class="poster"><div class="art skel"></div></div>').join('')}</div></div>`;
  $main.querySelector('#pp-back').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/home');
  let d;
  try { d = await cached(`${kind}-${id}`, 60 * 24 * 3, () => isStudio ? S.studio(id) : S.staff(id)); }
  catch { const b = document.getElementById('pp-body'); if (b) b.innerHTML = `<div class="empty"><div class="big">人</div>${navigator.onLine ? 'AniList ne répond pas, réessaie.' : 'Disponible avec une connexion.'}</div>`; return; }
  if (!document.getElementById('pp-body')) return;
  d.items.forEach(m => seen.set(m.key, m));
  const key = isStudio ? 'studios' : 'staff';
  const isFav = () => favP()[key].some(x => x.id === id);
  const favBtn = $main.querySelector('#pp-fav');
  const drawFav = () => { favBtn.classList.toggle('shu', isFav()); favBtn.setAttribute('aria-label', isFav() ? 'Retirer des favoris' : 'Ajouter aux favoris'); };
  drawFav();
  favBtn.onclick = () => { const f = favP(); f[key] = isFav() ? f[key].filter(x => x.id !== id) : [...f[key], { id, name: d.name, img: d.img || '' }]; setFavP(f); drawFav(); toast(isFav() ? 'Ajouté à tes favoris' : 'Retiré des favoris'); };
  document.getElementById('pp-t').textContent = d.name;
  const mine = d.items.filter(m => lib.has(m.key));
  const done = mine.filter(m => lib.get(m.key).status === 'completed').length;
  const rated = mine.map(m => lib.get(m.key).rating).filter(Boolean);
  const cardP = m => poster(m, { browse: true }).replace('<div class="t">', m.char ? `<div class="rel-kind">${h(m.char)}${m.role === 'MAIN' ? ' · principal' : ''}</div><div class="t">` : '<div class="t">');
  document.getElementById('pp-body').innerHTML = `${!isStudio && d.img ? `<div class="pp-head"><img src="${h(d.img)}" alt="" referrerpolicy="no-referrer"><div>${d.native ? `<div class="jp" style="font-size:18px">${h(d.native)}</div>` : ''}${d.home ? `<div class="small muted">${h(d.home)}</div>` : ''}</div></div>` : ''}
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)"><div class="kpi"><b>${d.items.length}${d.hasNext ? '+' : ''}</b><span>${isStudio ? 'œuvres' : 'rôles'}</span></div><div class="kpi shu"><b>${mine.length}</b><span>dans ta liste</span></div><div class="kpi"><b>${rated.length ? (rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1) : done}</b><span>${rated.length ? 'ma moyenne' : 'terminées'}</span></div></div>
    ${mine.length ? `<h2 class="sec">Dans ta liste <small>${mine.length}</small></h2>${shelf(mine.map(cardP))}` : ''}
    <h2 class="sec">${isStudio ? 'Toutes les œuvres' : 'Tous les rôles'} <small>du plus récent au plus ancien</small></h2><div class="posters">${d.items.map(cardP).join('')}</div>`;
  initShelves(document.getElementById('pp-body'));
}

// ================= Listes thématiques =================
async function getLists() { return ((await db.get('kv', 'lists').catch(() => null)) || { at: 0, data: [] }); }
async function putLists(data) { await db.put('kv', { at: Date.now(), data }, 'lists'); syncSoon(); }
const snap = m => ({ key: m.key, title: m.title, titleEn: m.titleEn, titleJa: m.titleJa, kind: m.kind, format: m.format, year: m.year, cover: m.cover, coverSm: m.coverSm, anilistId: m.anilistId });
const LIST_EMO = ['📚', '⭐', '🔥', '🌸', '🎬', '😭', '⚔️', '👻', '❤️', '🍿'];
async function vLists() {
  const L = (await getLists()).data;
  const f = favP();
  $main.innerHTML = `${top('Mes listes', 'Listes perso et favoris', `<button class="iconbtn shu" id="ls-new" aria-label="Nouvelle liste">${ICON.plus}</button>`)}
    ${L.length ? `<div class="lists-g">${L.map(l => { const its = l.items.slice(0, 4); return `<a class="lst-c" href="#/list/${h(l.id)}"><div class="lst-cv">${its.map(i => `<span>${art(lib.get(i.key) || i)}</span>`).join('')}${Array.from({ length: 4 - its.length }, () => '<span></span>').join('')}</div><div class="lst-i"><b>${h(l.emoji || '📚')} ${h(l.name)}</b><span class="tiny muted">${l.items.length} œuvre${l.items.length > 1 ? 's' : ''}</span></div></a>`; }).join('')}</div>`
      : `<div class="empty"><div class="big">列</div>Crée des listes à ta façon : « Top Ghibli », « À montrer à mes potes »…<br><br><button class="btn shu" id="ls-new2">${ICON.plus} Créer une liste</button></div>`}
    <h2 class="sec">Studios favoris <small>${f.studios.length}</small></h2>
    ${f.studios.length ? `<div class="chips" style="flex-wrap:wrap">${f.studios.map(s => `<a class="chip" href="#/studio/${s.id}">🎬 ${h(s.name)}</a>`).join('')}</div>` : '<p class="small muted">Sur une fiche, touche le nom du studio puis ❤ pour le suivre.</p>'}
    <h2 class="sec">Seiyuu favoris <small>${f.staff.length}</small></h2>
    ${f.staff.length ? `<div class="va-g">${f.staff.map(s => `<a class="va-c" href="#/staff/${s.id}"><span class="va-i">${s.img ? `<img src="${h(s.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span><span class="t">${h(s.name)}</span></a>`).join('')}</div>` : '<p class="small muted">Dans les personnages d\'une fiche, touche un comédien puis ❤ pour le suivre.</p>'}`;
  const nw = async () => { const n = (prompt('Nom de la nouvelle liste :') || '').trim().slice(0, 40); if (!n) return; const id = 'l' + Date.now().toString(36); await putLists([...L, { id, name: n, emoji: LIST_EMO[L.length % LIST_EMO.length], items: [], at: Date.now() }]); location.hash = '#/list/' + id; };
  $main.querySelector('#ls-new').onclick = nw; $main.querySelector('#ls-new2')?.addEventListener('click', nw);
}
async function vList(id) {
  const all = (await getLists()).data; const l = all.find(x => x.id === id);
  if (!l) { $main.innerHTML = `<div class="empty"><div class="big">迷</div>Liste introuvable.<br><br><a class="btn" href="#/lists">Mes listes</a></div>`; return; }
  const ed = !!P.listEdit;
  $main.innerHTML = `<div class="top"><a class="iconbtn" href="#/lists" aria-label="Retour">${ICON.back}</a><div class="grow"><div class="sub">${l.items.length} œuvre${l.items.length > 1 ? 's' : ''}</div><h1>${h(l.emoji || '📚')} ${h(l.name)}</h1></div>
      <button class="iconbtn" id="li-share" aria-label="Partager">${ICON.share}</button><button class="iconbtn ${ed ? 'shu' : ''}" id="li-ed" aria-label="Modifier">${ed ? ICON.check : ICON.edit}</button></div>
    ${ed ? `<div class="row" style="margin-bottom:14px"><div class="emo" id="li-emo">${LIST_EMO.map(e => `<button class="${l.emoji === e ? 'on' : ''}">${e}</button>`).join('')}</div><span class="grow"></span><button class="btn sm" id="li-ren">Renommer</button><button class="btn sm danger" id="li-del">Supprimer</button></div>` : ''}
    ${l.items.length ? `<div class="list rank">${l.items.map((i, k) => { const x = lib.get(i.key) || i; return `<div class="li" ${ed ? '' : `data-open="${h(i.key)}"`}><span class="fr-n">${k + 1}</span><div class="art">${art(x)}</div><div class="info"><div class="t">${h(titleOf(x))}</div><div class="m">${h([FMT[x.format] || KIND1[x.kind], x.year].filter(Boolean).join(' · '))}${lib.get(i.key)?.rating ? ' · ★ ' + lib.get(i.key).rating : ''}</div></div>
        ${ed ? `<div class="ord"><button class="iconbtn" data-mv="${k}:-1" aria-label="Monter" ${k ? '' : 'disabled'}>${ICON.back.replace('class="i"', 'class="i" style="transform:rotate(90deg)"')}</button><button class="iconbtn" data-mv="${k}:1" aria-label="Descendre" ${k < l.items.length - 1 ? '' : 'disabled'}>${ICON.back.replace('class="i"', 'class="i" style="transform:rotate(-90deg)"')}</button><button class="iconbtn" data-rm="${k}" aria-label="Retirer">${ICON.x2}</button></div>` : ''}</div>`; }).join('')}</div>`
      : `<div class="empty"><div class="big">空</div>Liste vide. Sur une fiche, touche « Ajouter à une liste ».</div>`}`;
  const saveL = async () => { l.at = Date.now(); await putLists(all); vList(id); };
  $main.querySelector('#li-ed').onclick = () => { P.listEdit = !ed; savePrefs(); vList(id); };
  $main.querySelector('#li-emo')?.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; l.emoji = b.textContent; saveL(); });
  $main.querySelector('#li-ren')?.addEventListener('click', () => { const n = (prompt('Nouveau nom :', l.name) || '').trim().slice(0, 40); if (n) { l.name = n; saveL(); } });
  $main.querySelector('#li-del')?.addEventListener('click', async () => { if (!confirm(`Supprimer la liste « ${l.name} » ?`)) return; P.listEdit = false; savePrefs(); await putLists(all.filter(x => x !== l)); location.hash = '#/lists'; });
  $main.querySelector('.list')?.addEventListener('click', ev => {
    const mv = ev.target.closest('[data-mv]'), rm = ev.target.closest('[data-rm]');
    if (mv) { const [k, d] = mv.dataset.mv.split(':').map(Number); const [it] = l.items.splice(k, 1); l.items.splice(k + d, 0, it); saveL(); }
    if (rm) { l.items.splice(Number(rm.dataset.rm), 1); saveL(); }
  });
  $main.querySelector('#li-share').onclick = () => shareList(l);
}
async function shareList(l) {
  const txt = `${l.emoji || '📚'} ${l.name}\n` + l.items.map((i, k) => `${k + 1}. ${titleOf(lib.get(i.key) || i)}`).join('\n');
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  await document.fonts?.load?.('60px "Dela Gothic One"').catch(() => {});
  const shu = getComputedStyle(document.documentElement).getPropertyValue('--shu').trim() || '#ff3d2e';
  x.fillStyle = '#0e0d12'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff'; x.font = '64px "Dela Gothic One", system-ui'; let t = `${l.emoji || ''} ${l.name}`; while (x.measureText(t).width > W - 140 && t.length > 4) t = t.slice(0, -2); x.fillText(t, 70, 130);
  x.fillStyle = 'rgba(255,255,255,.55)'; x.font = '700 30px system-ui'; x.fillText(`${l.items.length} œuvres · Mangathèque`, 72, 180);
  const cols = 3, cw = 290, ch = 400, gap = 30, y0 = 230;
  for (let k = 0; k < Math.min(6, l.items.length); k++) {
    const i = l.items[k], bx = 70 + (k % cols) * (cw + gap), by = y0 + Math.floor(k / cols) * (ch + 120);
    x.fillStyle = 'rgba(255,255,255,.07)'; x.beginPath(); x.roundRect(bx, by, cw, ch, 22); x.fill();
    const url = coverUrls.get(i.key); if (url) { try { const im = new Image(); im.src = url; await im.decode(); x.save(); x.beginPath(); x.roundRect(bx, by, cw, ch, 22); x.clip(); const s = Math.max(cw / im.width, ch / im.height); x.drawImage(im, bx + (cw - im.width * s) / 2, by + (ch - im.height * s) / 2, im.width * s, im.height * s); x.restore(); } catch {} }
    x.fillStyle = shu; x.beginPath(); x.arc(bx + 34, by + 34, 26, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = '800 28px system-ui'; x.textAlign = 'center'; x.fillText(String(k + 1), bx + 34, by + 44); x.textAlign = 'left';
    x.font = '700 28px system-ui'; let tt = titleOf(lib.get(i.key) || i); const full = tt; while (x.measureText(tt).width > cw && tt.length > 3) tt = tt.slice(0, -2); if (tt !== full) tt = tt.replace(/.$/, '…'); x.fillStyle = '#fff'; x.fillText(tt, bx, by + ch + 44);
  }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], `liste-${S.norm(l.name).replace(/ /g, '-') || 'mangatheque'}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], text: txt }).catch(() => {});
  try { await navigator.clipboard.writeText(txt); toast('Liste copiée en texte, image téléchargée'); } catch {}
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
async function openAddToList(m) {
  const draw = async () => {
    const all = (await getLists()).data;
    $modal.innerHTML = `<div class="mh"><h3>Ajouter à une liste</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
      <div class="mb"><div class="acts" style="margin-top:4px">${all.map(l => { const on = l.items.some(i => i.key === m.key); return `<button class="qa ${on ? 'on' : ''}" data-l="${h(l.id)}"><span style="font-size:18px;width:20px;text-align:center">${h(l.emoji || '📚')}</span><span>${h(l.name)}</span><small>${on ? '✓ dedans' : l.items.length}</small></button>`; }).join('')}
        <button class="qa" data-l="__new">${ICON.plus}<span>Nouvelle liste…</span></button></div></div>`;
    openModal();
    $modal.querySelector('.acts').onclick = async ev => {
      const b = ev.target.closest('[data-l]'); if (!b) return;
      if (b.dataset.l === '__new') { const n = (prompt('Nom de la nouvelle liste :') || '').trim().slice(0, 40); if (!n) return; all.push({ id: 'l' + Date.now().toString(36), name: n, emoji: LIST_EMO[all.length % LIST_EMO.length], items: [snap(m)], at: Date.now() }); await putLists(all); toast(`Ajouté à « ${n} »`); return draw(); }
      const l = all.find(x => x.id === b.dataset.l);
      const k = l.items.findIndex(i => i.key === m.key);
      if (k >= 0) l.items.splice(k, 1); else l.items.push(snap(m));
      l.at = Date.now(); await putLists(all); toast(k >= 0 ? `Retiré de « ${l.name} »` : `Ajouté à « ${l.name} »`); draw();
    };
  };
  draw();
}

// ================= Badges et défis =================
async function badgeData() {
  const all = [...lib.values()];
  const done = all.filter(e => e.status === 'completed');
  const hist = (await db.all('history').catch(() => [])).sort((a, b) => a.at - b.at);
  const last = new Map(); const byMonth = {}; const now = new Date(); const mk = `${now.getFullYear()}-${now.getMonth()}`;
  const monthNow = { ep: 0, ch: 0, done: 0, film: 0 };
  for (const x of hist) {
    const d = new Date(x.at), k = `${d.getFullYear()}-${d.getMonth()}`;
    if (x.type === 'progress') { const prev = last.get(x.key) || 0; last.set(x.key, x.value); const dl = Math.max(0, (x.value || 0) - prev); if (x.kind !== 'manga') byMonth[k] = (byMonth[k] || 0) + dl; if (k === mk) { if (x.kind === 'manga') monthNow.ch += dl; else monthNow.ep += dl; } }
    if (x.type === 'status' && x.value === 'completed' && k === mk) { monthNow.done++; if (x.kind === 'film') monthNow.film++; }
  }
  const act = await activity();
  const genresDone = new Set(done.flatMap(e => e.genres || []));
  const ghibli = done.filter(e => (e.studios || []).some(s => /ghibli/i.test(s))).length;
  const cs = curSeason();
  const B = [
    ['first', '🌱', 'Premier pas', 'Terminer une œuvre', done.length, 1],
    ['c10', '📗', 'Habitué', 'Terminer 10 œuvres', done.length, 10],
    ['c50', '📘', 'Passionné', 'Terminer 50 œuvres', done.length, 50],
    ['c100', '📕', 'Otaku confirmé', 'Terminer 100 œuvres', done.length, 100],
    ['films', '🎬', 'Cinéphile', 'Voir 10 films', done.filter(e => e.kind === 'film').length, 10],
    ['ghibli', '🌳', 'Esprit Ghibli', 'Voir 5 films du Studio Ghibli', ghibli, 5],
    ['ep100', '📺', 'Marathonien', '100 épisodes en un mois', Math.max(0, ...Object.values(byMonth)), 100],
    ['ch1000', '📖', 'Rat de bibliothèque', 'Lire 1 000 chapitres', all.filter(e => e.kind === 'manga').reduce((s, e) => s + (e.progress || 0), 0), 1000],
    ['genres', '🎨', 'Éclectique', 'Finir une œuvre dans 8 genres', genresDone.size, 8],
    ['critic', '✍️', 'Critique', 'Donner 25 notes', all.filter(e => e.rating).length, 25],
    ['fav', '❤️', 'Cœur d\'artichaut', '10 coups de cœur', all.filter(e => e.favorite).length, 10],
    ['s7', '🔥', 'Assidu', '7 jours d\'affilée', act.streak, 7],
    ['s30', '☄️', 'Inarrêtable', '30 jours d\'affilée', act.streak, 30],
    ['vol', '🗃️', 'Bibliothécaire', 'Posséder 25 tomes', all.reduce((s, e) => s + (e.owned || 0), 0), 25],
    ['full', '🏆', 'Complétiste', 'Une collection papier complète', all.filter(e => e.volumes && (e.owned || 0) >= e.volumes).length, 1],
    ['old', '📼', 'Vétéran', 'Finir une œuvre d\'avant 1990', done.filter(e => e.year && e.year < 1990).length, 1],
    ['season', '🌸', 'Défricheur', 'Suivre 5 animes de la saison', all.filter(e => e.year === cs.year && e.season === cs.season && e.status !== 'planning').length, 5],
    ['rewatch', '🔁', 'Fidèle', 'Revoir ou relire une œuvre', all.filter(e => (e.rewatch || 0) > 0).length, 1],
  ].map(([id, ico, name, desc, v, goal]) => ({ id, ico, name, desc, v: Math.min(v, goal), goal, ok: v >= goal }));
  const T = [
    ['m-done', 'Terminer 3 œuvres', monthNow.done, 3], ['m-ep', 'Regarder 30 épisodes', monthNow.ep, 30], ['m-ch', 'Lire 60 chapitres', monthNow.ch, 60],
    ['m-film', 'Voir 2 films', monthNow.film, 2], ['m-done5', 'Terminer 5 œuvres', monthNow.done, 5], ['m-ep60', 'Regarder 60 épisodes', monthNow.ep, 60],
  ];
  const seed = now.getFullYear() * 12 + now.getMonth();
  const ch = [0, 1, 2].map(k => T[(seed * 7 + k * 5) % T.length]).filter((v, i, a) => a.indexOf(v) === i)
    .map(([id, name, v, goal]) => ({ id, name, v: Math.min(v, goal), goal, ok: v >= goal }));
  return { B, ch };
}
async function checkBadges() {
  const { B } = await badgeData();
  const had = JSON.parse(localStorage.getItem('badges') || 'null');
  const now = B.filter(b => b.ok).map(b => b.id);
  localStorage.setItem('badges', JSON.stringify(now));
  if (!had) return;
  const fresh = B.filter(b => b.ok && !had.includes(b.id));
  if (fresh.length) setTimeout(() => toast(`${fresh[0].ico} Badge débloqué : ${fresh[0].name} !`, { label: 'Voir', fn: () => { location.hash = '#/profile/stats'; } }), 900);
}
const checkBadgesSoon = debounce(checkBadges, 1500);
function badgesPanel(d) {
  const got = d.B.filter(b => b.ok).length;
  const left = Math.max(0, new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1) - Date.now()) / 864e5;
  return `<div class="panel"><h3 class="ph3"><span class="pi">${ICON.target}</span>Défis du mois<span class="grow"></span><span class="tiny muted">encore ${Math.ceil(left)} j</span></h3>
      ${d.ch.map(c => `<div class="chl ${c.ok ? 'ok' : ''}"><span class="grow">${c.ok ? '✅' : '◻️'} ${h(c.name)}</span><b>${c.v}/${c.goal}</b></div><span class="gbar" style="height:6px;margin:6px 0 10px"><i style="width:${100 * c.v / c.goal}%;${c.ok ? 'background:var(--matcha)' : ''}"></i></span>`).join('')}</div>
    <div class="panel badges-p"><h3 class="ph3"><span class="pi">${ICON.star}</span>Badges<span class="grow"></span><span class="tiny muted">${got} / ${d.B.length}</span></h3>
      <div class="badges">${d.B.slice().sort((a, b) => b.ok - a.ok || (b.v / b.goal) - (a.v / a.goal)).map((b, i) => `<div class="bdg ${b.ok ? 'ok' : ''} ${b.ok || i < d.B.filter(x => x.ok).length + 3 ? 'top' : ''}" title="${h(b.desc)}"><span class="bi">${b.ico}</span><b>${h(b.name)}</b><span class="tiny muted">${h(b.desc)}</span>${b.ok ? '' : `<span class="gbar" style="height:5px;margin-top:6px"><i style="width:${100 * b.v / b.goal}%"></i></span><span class="tiny muted">${b.v}/${b.goal}</span>`}</div>`).join('')}</div>
      <button class="btn sm ghost" id="bdg-all" style="margin-top:10px">Voir les ${d.B.length} badges</button></div>`;
}

// ================= Stats avancées =================
async function advancedStats() {
  const all = [...lib.values()];
  const hist = (await db.all('history').catch(() => [])).sort((a, b) => a.at - b.at);
  const last = new Map(); const months = {};
  for (const x of hist) {
    if (x.type !== 'progress') continue;
    const prev = last.get(x.key) || 0; last.set(x.key, x.value);
    const dl = Math.max(0, (x.value || 0) - prev); if (!dl) continue;
    const L = lib.get(x.key); const d = new Date(x.at); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months[k] = (months[k] || 0) + dl * (x.kind === 'manga' ? 5 : (L?.duration || 24));
  }
  all.filter(e => e.kind === 'film' && e.status === 'completed' && e.endDate).forEach(e => { const k = e.endDate.slice(0, 7); months[k] = (months[k] || 0) + (e.duration || 105); });
  const now = new Date(); const ml = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; ml.push([MONTHS[d.getMonth()].slice(0, 3), Math.round((months[k] || 0) / 60)]); }
  const st = {}; all.filter(e => e.status !== 'planning').forEach(e => (e.studioRefs || (e.studios || []).map(n => ({ name: n }))).forEach(s => { const o = st[s.name] = st[s.name] || { n: 0, r: [], id: s.id }; o.n++; if (e.rating) o.r.push(e.rating); if (s.id) o.id = s.id; }));
  const studios = Object.entries(st).sort((a, b) => b[1].n - a[1].n || (b[1].r.length ? b[1].r.reduce((x, y) => x + y) / b[1].r.length : 0) - (a[1].r.length ? a[1].r.reduce((x, y) => x + y) / a[1].r.length : 0)).slice(0, 6);
  const dec = {}; all.filter(e => e.year && e.status !== 'planning').forEach(e => { const k = Math.floor(e.year / 10) * 10; dec[k] = (dec[k] || 0) + 1; });
  const decs = Object.entries(dec).sort((a, b) => a[0] - b[0]);
  const cmp = all.filter(e => e.rating && e.score).map(e => ({ e, d: e.rating - e.score }));
  const avgD = cmp.length ? cmp.reduce((s, x) => s + x.d, 0) / cmp.length : 0;
  return { ml, studios, decs, cmp, avgD, gen: cmp.slice().sort((a, b) => b.d - a.d).slice(0, 3), sev: cmp.slice().sort((a, b) => a.d - b.d).slice(0, 3) };
}
function advancedPanels(a) {
  const mx = Math.max(1, ...a.ml.map(x => x[1]));
  const bars = (rows) => { const m = Math.max(1, ...rows.map(r => r[1])); return rows.map(([l, n, href]) => `<div class="hbar">${href ? `<a class="hb-l" href="${href}">${h(l)}</a>` : `<span>${h(l)}</span>`}<span class="b"><i style="width:${100 * n / m}%"></i></span><b>${n}</b></div>`).join(''); };
  const sign = d => (d > 0 ? '+' : '') + d.toFixed(1);
  return `${a.ml.some(x => x[1]) ? `<div class="panel"><h3>Temps passé par mois <span class="muted small" style="font-weight:600">· en heures</span></h3><div class="vbars">${a.ml.map(([l, n]) => `<div class="vb${n ? '' : ' z'}"><b>${n || ''}</b><span><i style="height:${100 * n / mx}%"></i></span><small>${l}</small></div>`).join('')}</div></div>` : ''}
    ${a.studios.length ? `<div class="panel"><h3>Studios préférés</h3>${bars(a.studios.map(([n, o]) => [n + (o.r.length ? ` · ★ ${(o.r.reduce((x, y) => x + y) / o.r.length).toFixed(1)}` : ''), o.n, o.id ? '#/studio/' + o.id : '']))}</div>` : ''}
    ${a.decs.length ? `<div class="panel"><h3>Par décennie</h3>${bars(a.decs.map(([d, n]) => [`Années ${+d >= 2000 ? d : String(d).slice(2)}`, n]))}</div>` : ''}
    ${a.cmp.length >= 3 ? `<div class="panel"><h3>Toi vs la moyenne AniList</h3><p class="small muted">En moyenne, tu notes <b style="color:var(--text)">${sign(a.avgD)}</b> point${Math.abs(a.avgD) >= 2 ? 's' : ''} ${a.avgD >= 0 ? 'au-dessus' : 'en dessous'} des autres (${a.cmp.length} œuvres comparées).</p>
      <div class="vs"><div><div class="lbl" style="margin-top:8px">Tu as plus aimé</div>${a.gen.filter(x => x.d > 0).map(x => `<a class="vs-i" href="#/m/${enc(x.e.key)}"><span class="ell">${h(titleOf(x.e))}</span><b style="color:var(--matcha)">${sign(x.d)}</b></a>`).join('') || '<p class="tiny muted">—</p>'}</div>
        <div><div class="lbl" style="margin-top:8px">Tu as moins aimé</div>${a.sev.filter(x => x.d < 0).map(x => `<a class="vs-i" href="#/m/${enc(x.e.key)}"><span class="ell">${h(titleOf(x.e))}</span><b style="color:var(--danger)">${sign(x.d)}</b></a>`).join('') || '<p class="tiny muted">—</p>'}</div></div></div>` : ''}`;
}

// ================= v3.5 : mode soirée =================
let wakeLock = null;
async function vSoir() {
  const all = [...lib.values()];
  const aired = e => airedOf(e);
  const cur = all.filter(e => e.status === 'current' && e.kind !== 'film')
    .sort((a, b) => ((aired(b) > (b.progress || 0)) - (aired(a) > (a.progress || 0))) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const card = e => {
    const avail = e.kind === 'anime' && aired(e) > (e.progress || 0);
    const done = e.total && (e.progress || 0) >= e.total;
    const pct = e.total ? Math.min(100, 100 * (e.progress || 0) / e.total) : 0;
    return `<div class="sr-c" data-k="${h(e.key)}"><div class="sr-art" data-open="${h(e.key)}">${art(e, true)}</div>
      <div class="sr-i"><b class="sr-t">${h(titleOf(e))}</b>
        <span class="sr-p"><b>${e.progress || 0}</b>${e.total ? ' / ' + e.total : ''} ${short(e.kind)}</span>
        ${e.total ? `<span class="pbar"><i style="width:${pct}%"></i></span>` : ''}
        <span class="tiny muted">${avail ? `Ép. ${(e.progress || 0) + 1} disponible` : e.nextEp ? 'Ép. ' + e.nextEp.ep + ' ' + countdown(e.nextEp.at) : timeLeft(e) ? 'Encore ' + timeLeft(e) : ''}</span></div>
      <button class="sr-plus" data-plus="${h(e.key)}" ${done ? 'disabled' : ''} aria-label="${e.kind === 'manga' ? 'Chapitre lu' : 'Épisode vu'}">+1</button></div>`;
  };
  $main.innerHTML = `<div class="soir">
    <div class="sr-h"><span class="sr-moon">${ICON.moon}</span><div class="grow"><div class="sub">Mode soirée</div><h1>Ce soir</h1></div>
      <a class="iconbtn" href="#/home" aria-label="Quitter le mode soirée">${ICON.x2}</a></div>
    ${cur.length ? `<div class="sr-list">${cur.slice(0, 30).map(card).join('')}</div>`
      : `<div class="empty"><div class="big">夜</div>Rien en cours pour l'instant.<br><br><button class="btn shu" id="sr-pick">${ICON.dice} Que regarder ?</button></div>`}
    ${cur.length ? `<button class="btn ghost sr-pk" id="sr-pick">${ICON.dice} Autre chose ? Que regarder</button>` : ''}
  </div>`;
  $main.querySelector('#sr-pick')?.addEventListener('click', openPicker);
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
}
addEventListener('hashchange', () => { if (routeParts()[0] !== 'soir' && wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } });

// ================= v3.5 : thème saisonnier =================
const KISETSU = { haru: ['Printemps', 'sakura', '春'], natsu: ['Été', 'ai', '夏'], aki: ['Automne', 'kin', '秋'], fuyu: ['Hiver', 'yuki', '冬'] };
function kisetsuNow(d = new Date()) { const m = d.getMonth(); return m >= 2 && m <= 4 ? 'haru' : m >= 5 && m <= 7 ? 'natsu' : m >= 8 && m <= 10 ? 'aki' : 'fuyu'; }
function seasonDeco() {
  if (P.accent !== 'kisetsu' || matchMedia('(prefers-reduced-motion: reduce)').matches) return '';
  const k = kisetsuNow();
  return `<div class="kdeco k-${k}" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<i style="--x:${(i * 11 + 4) % 100}%;--d:${7 + (i * 7) % 6}s;--w:${-(i * 1.3).toFixed(1)}s"></i>`).join('')}</div>`;
}

// ================= v3.5 : souvenirs (humeur + photo) =================
const MOODS = [['wow', '🤩', 'Génial'], ['bien', '😊', 'Bien'], ['emu', '😭', 'Ému'], ['choc', '🤯', 'Retourné'], ['bof', '😐', 'Bof']];
const moodOf = id => MOODS.find(m => m[0] === id);
const photoUrls = new Map();
async function photoUrl(key) {
  if (photoUrls.has(key)) return photoUrls.get(key);
  const b = await db.get('kv', 'photo:' + key).catch(() => null);
  const u = b ? URL.createObjectURL(b) : ''; photoUrls.set(key, u); return u;
}
async function setPhoto(L, file) {
  if (!file) return;
  const b = await shrinkImage(file);
  await db.put('kv', b, 'photo:' + L.key);
  const old = photoUrls.get(L.key); if (old) URL.revokeObjectURL(old); photoUrls.delete(L.key);
  L.hasPhoto = true; await save(L, { quiet: true });
}
async function delPhoto(L) { await db.del('kv', 'photo:' + L.key).catch(() => {}); photoUrls.delete(L.key); L.hasPhoto = false; await save(L, { quiet: true }); }
function memoHtml(L) {
  return `<div class="memo"><div class="lbl">Mon souvenir <span class="muted">humeur et photo</span></div>
    <div class="moods" role="group" aria-label="Humeur">${MOODS.map(([k, em, l]) => `<button data-mood="${k}" class="${L.mood === k ? 'on' : ''}" aria-pressed="${L.mood === k}"><span>${em}</span>${l}</button>`).join('')}</div>
    <div class="memo-ph"><span class="ph-thumb" ${L.hasPhoto ? '' : 'hidden'}><img alt="Photo souvenir"><button class="iconbtn" data-ph-del aria-label="Retirer la photo">${ICON.x2}</button></span>
      <label class="btn sm ghost"><input type="file" accept="image/*" hidden data-ph-in>${ICON.camera}${L.hasPhoto ? 'Changer la photo' : 'Ajouter une photo'}</label></div></div>`;
}
function bindMemo(root, L, after) {
  const box = root.querySelector('.memo'); if (!box) return;
  if (L.hasPhoto) photoUrl(L.key).then(u => { const i = box.querySelector('.ph-thumb img'); if (i && u) i.src = u; });
  box.querySelector('.moods').onclick = async ev => {
    const b = ev.target.closest('[data-mood]'); if (!b) return;
    L.mood = L.mood === b.dataset.mood ? '' : b.dataset.mood;
    if (L.mood) log(L, 'mood', L.mood);
    box.querySelectorAll('[data-mood]').forEach(x => { x.classList.toggle('on', x.dataset.mood === L.mood); x.setAttribute('aria-pressed', x.dataset.mood === L.mood); });
    await save(L, { quiet: true }); after?.();
  };
  box.querySelector('[data-ph-in]').onchange = async ev => {
    await setPhoto(L, ev.target.files?.[0]); toast('Photo ajoutée');
    const u = await photoUrl(L.key); const t = box.querySelector('.ph-thumb'); t.hidden = false; t.querySelector('img').src = u;
    box.querySelector('label.btn').lastChild.textContent = 'Changer la photo'; after?.();
  };
  box.querySelector('[data-ph-del]').onclick = async () => { await delPhoto(L); box.querySelector('.ph-thumb').hidden = true; box.querySelector('label.btn').lastChild.textContent = 'Ajouter une photo'; toast('Photo retirée'); after?.(); };
}

// ================= v3.5 : alertes nouveaux tomes =================
async function volAlerts() { return (await db.get('kv', 'vol-alerts').catch(() => null)) || {}; }
async function checkNewVolumes(force) {
  if (!navigator.onLine) return;
  const last = Number(localStorage.getItem('volCheck') || 0);
  if (!force && Date.now() - last < 2 * 864e5) return;
  localStorage.setItem('volCheck', Date.now());
  const al = await volAlerts();
  const series = [...lib.values()].filter(e => e.kind === 'manga' && (e.owned || 0) > 0 && !['dropped'].includes(e.status) && !(e.volumes && e.owned >= e.volumes && e.airing === 'FINISHED'))
    .sort((a, b) => (al[a.key]?.at || 0) - (al[b.key]?.at || 0)).slice(0, force ? 25 : 10);
  let fresh = [];
  for (const e of series) {
    const n = (e.owned || 0) + 1;
    const names = [...new Set([e.bookSeries, e.titleEn, e.title].filter(Boolean))];
    let hit = null;
    for (const name of names) {
      try { hit = await S.findVolume(name, n, parseVolume); } catch {}
      if (hit) break;
    }
    const prev = al[e.key];
    if (hit) {
      if (!prev || prev.n !== n) fresh.push({ e, ...hit, n });
      al[e.key] = { n, date: hit.date || '', title: hit.title, at: Date.now(), seen: prev?.n === n ? prev.seen : false };
    } else al[e.key] = { n: 0, at: Date.now() };
  }
  await db.put('kv', al, 'vol-alerts');
  const today0 = today();
  if (fresh.length && notifOK()) fresh.slice(0, 3).forEach(f => notify(`Tome ${f.n} de ${titleOf(f.e)}`, f.date && f.date > today0 ? `Sortie prévue le ${frDate(f.date)}` : 'Il est sorti, ajoute-le à ta liste de courses', '#/m/' + enc(f.e.key), 'vol-' + f.e.key));
  if (fresh.length && routeParts()[0] === 'home') refresh();
  return fresh.length;
}
const frDate = d => d.length === 4 ? d : new Date((d.length === 7 ? d + '-01' : d) + 'T12:00').toLocaleDateString('fr', d.length === 7 ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
async function volShelf() {
  const al = await volAlerts();
  const rows = Object.entries(al).map(([k, a]) => ({ e: lib.get(k), ...a })).filter(r => r.e && r.n && r.n === (r.e.owned || 0) + 1 && !r.seen);
  return rows;
}
function volTxt(r) { return r.date && r.date > today() ? `Tome ${r.n} · sort le ${frDate(r.date)}` : `Tome ${r.n} disponible${r.date ? ' · ' + frDate(r.date) : ''}`; }
async function homeVolumes() {
  const box = document.getElementById('h-vol'); if (!box) return;
  const rows = await volShelf(); if (!rows.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<h2 class="sec">Nouveaux tomes <small>pour ta collection</small><a class="more" href="#/profile/collection">Collection</a></h2>
    <div class="vol-list">${rows.slice(0, 6).map(r => `<div class="li" data-open="${h(r.e.key)}"><div class="art">${art(r.e)}</div><div class="info"><div class="t">${h(titleOf(r.e))}</div><div class="m vol-m">${h(volTxt(r))}</div></div>
      <button class="iconbtn shu" data-vbuy="${h(r.e.key)}" aria-label="Je l'ai acheté" title="Je l'ai acheté">${ICON.check}</button><button class="iconbtn" data-vx="${h(r.e.key)}" aria-label="Masquer" title="Masquer">${ICON.x2}</button></div>`).join('')}</div>`;
  box.onclick = async ev => {
    const b = ev.target.closest('[data-vbuy],[data-vx]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const al = await volAlerts(); const k = b.dataset.vbuy || b.dataset.vx; const e = lib.get(k);
    if (b.dataset.vbuy && e) { e.owned = (e.owned || 0) + 1; if (e.volumes && e.owned > e.volumes) e.volumes = e.owned; await save(e, { quiet: true }); toast(`${titleOf(e)} · tome ${e.owned} ajouté`); al[k] = { n: 0, at: 0 }; }
    else if (al[k]) al[k].seen = true;
    await db.put('kv', al, 'vol-alerts'); homeVolumes();
  };
}

// ================= v3.5 : export pour AniList / MyAnimeList =================
function exportMAL() {
  const x = s => `<![CDATA[${String(s ?? '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const d = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : '0000-00-00';
  const items = [...lib.values()];
  const ST = { anime: { current: 'Watching', planning: 'Plan to Watch', completed: 'Completed', paused: 'On-Hold', dropped: 'Dropped' }, manga: { current: 'Reading', planning: 'Plan to Read', completed: 'Completed', paused: 'On-Hold', dropped: 'Dropped' } };
  const an = items.filter(e => e.kind !== 'manga' && e.malId), mg = items.filter(e => e.kind === 'manga' && e.malId);
  const skipped = items.length - an.length - mg.length;
  const anime = an.map(e => `<anime><series_animedb_id>${e.malId}</series_animedb_id><series_title>${x(e.title)}</series_title><my_watched_episodes>${e.progress || 0}</my_watched_episodes><my_start_date>${d(e.startDate)}</my_start_date><my_finish_date>${d(e.endDate)}</my_finish_date><my_score>${e.rating || 0}</my_score><my_status>${ST.anime[e.status] || 'Plan to Watch'}</my_status><my_times_watched>${e.rewatch || 0}</my_times_watched><my_comments>${x(e.notes)}</my_comments><update_on_import>1</update_on_import></anime>`).join('\n');
  const manga = mg.map(e => `<manga><manga_mangadb_id>${e.malId}</manga_mangadb_id><manga_title>${x(e.title)}</manga_title><my_read_volumes>${e.volProgress || 0}</my_read_volumes><my_read_chapters>${e.progress || 0}</my_read_chapters><my_start_date>${d(e.startDate)}</my_start_date><my_finish_date>${d(e.endDate)}</my_finish_date><my_score>${e.rating || 0}</my_score><my_status>${ST.manga[e.status] || 'Plan to Read'}</my_status><my_times_read>${e.rewatch || 0}</my_times_read><my_comments>${x(e.notes)}</my_comments><update_on_import>1</update_on_import></manga>`).join('\n');
  const doc = (type, body) => `<?xml version="1.0" encoding="UTF-8" ?>\n<myanimelist>\n<myinfo><user_export_type>${type}</user_export_type></myinfo>\n${body}\n</myanimelist>\n`;
  if (an.length) download(`mangatheque-anime-${today()}.xml`, doc(1, anime), 'application/xml');
  if (mg.length) setTimeout(() => download(`mangatheque-manga-${today()}.xml`, doc(2, manga), 'application/xml'), 400);
  return { anime: an.length, manga: mg.length, skipped };
}
function openExportAL() {
  const items = [...lib.values()];
  const ok = items.filter(e => e.malId).length;
  $modal.innerHTML = `<div class="mh"><h3>Envoyer ma liste sur AniList</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
    <div class="mb"><ol class="steps">
      <li><b>Télécharge tes fichiers</b> : un pour les animes et films, un pour les mangas (format MyAnimeList, accepté par AniList).<br><button class="btn sm shu" id="al-x" style="margin-top:8px">${ICON.dl} Télécharger (${ok} titre${ok > 1 ? 's' : ''})</button></li>
      <li><b>Ouvre l'import d'AniList</b>, connecté à ton compte.<br><a class="btn sm ghost" href="https://anilist.co/settings/import" target="_blank" rel="noopener" style="margin-top:8px">anilist.co/settings/import ${ICON.ext}</a></li>
      <li>Dans « Import MyAnimeList », choisis le fichier anime, puis le fichier manga. Coche « Overwrite » pour remplacer ce qui existe déjà.</li></ol>
      <p class="tiny muted" id="al-note">${items.length - ok ? `${items.length - ok} titre${items.length - ok > 1 ? 's' : ''} sans identifiant MyAnimeList ne pourra pas être envoyé.` : 'Tous tes titres sont compatibles.'} Marche aussi pour MyAnimeList (Profil → Import).</p></div>`;
  openModal();
  $modal.querySelector('#al-x').onclick = () => { const r = exportMAL(); toast(`${r.anime} anime${r.anime > 1 ? 's' : ''} et ${r.manga} manga${r.manga > 1 ? 's' : ''} exportés`); };
}

// ================= v3.5 : quiz =================
let QZ = null;
async function quizPool(mode) {
  const lp = [...lib.values()];
  let pool = lp;
  if (mode === 'all') { const media = (await db.all('media').catch(() => [])).filter(m => !lib.has(m.key)); pool = [...lp, ...media]; }
  return pool.filter(m => (m.cover || m.coverSm) && m.title && m.kind);
}
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function makeQuestion(pool, used) {
  const cands = shuffle(pool.filter(m => !used.has(m.key)));
  for (const m of cands) {
    const types = ['cover', 'cover'];
    if (m.year) types.push('year');
    if (m.kind !== 'manga' && m.studios?.length) types.push('studio');
    if (m.synopsis && m.synopsis.length > 120) types.push('syn');
    const t = types[Math.floor(Math.random() * types.length)];
    const others = shuffle(pool.filter(o => o.key !== m.key && titleOf(o) !== titleOf(m)));
    if (t === 'cover' || t === 'syn') {
      if (others.length < 3) continue;
      const opts = shuffle([m, ...others.slice(0, 3)]).map(o => titleOf(o));
      let syn = '';
      if (t === 'syn') {
        syn = m.synopsis.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        const words = [m.title, m.titleEn, ...(m.altTitles || [])].filter(Boolean).flatMap(x => x.split(/[\s:!?.,-]+/)).filter(w => w.length > 3);
        words.forEach(w => { syn = syn.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '▇▇▇'); });
        syn = syn.slice(0, 230).replace(/\s\S*$/, '') + '…';
      }
      return { m, t, q: t === 'cover' ? 'Quel est ce titre ?' : 'De quelle œuvre parle ce résumé ?', syn, opts, ans: titleOf(m) };
    }
    if (t === 'year') {
      const set = new Set([m.year]); const d = [-3, -2, -1, 1, 2, 3, 4, -4];
      shuffle(d).forEach(x => { if (set.size < 4 && m.year + x <= new Date().getFullYear() + 1) set.add(m.year + x); });
      return { m, t, q: `En quelle année est sorti « ${titleOf(m)} » ?`, opts: shuffle([...set]).map(String), ans: String(m.year) };
    }
    if (t === 'studio') {
      const st = m.studios[0]; const os = [...new Set(pool.flatMap(o => o.studios || []).filter(s => s && !m.studios.includes(s)))];
      if (os.length < 3) continue;
      return { m, t, q: `Quel studio a animé « ${titleOf(m)} » ?`, opts: shuffle([st, ...shuffle(os).slice(0, 3)]), ans: st };
    }
  }
  return null;
}
async function vQuiz() {
  const pl = await quizPool('mine'), pa = await quizPool('all');
  const best = JSON.parse(localStorage.getItem('quizBest') || '{}');
  $main.innerHTML = `${top('Quiz', 'Teste ta mémoire', `<a class="iconbtn" href="#/profile" aria-label="Fermer">${ICON.x2}</a>`)}
    <div class="quiz" id="qz">${QZ && !QZ.over ? '' : `<div class="qz-start"><div class="hanko qz-h">問</div><p class="muted">10 questions : couvertures floutées, résumés masqués, années, studios.</p>
      <div class="qz-modes">
        <button class="fr-btn" data-qm="mine" ${pl.length < 6 ? 'disabled' : ''}><span class="pi">${ICON.list}</span><span class="grow"><b>Ma liste</b><span class="tiny muted">${pl.length < 6 ? 'Il faut au moins 6 titres dans ta liste' : `${pl.length} titres${best.mine != null ? ' · record ' + best.mine + '/10' : ''}`}</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</button>
        <button class="fr-btn" data-qm="all" ${pa.length < 6 ? 'disabled' : ''}><span class="pi">${ICON.grid}</span><span class="grow"><b>Tout ce que j'ai consulté</b><span class="tiny muted">${pa.length} titres${best.all != null ? ' · record ' + best.all + '/10' : ''}</span></span>${ICON.back.replace('class="i"', 'class="i chev"')}</button>
      </div></div>`}</div>`;
  const box = $main.querySelector('#qz');
  box.onclick = async ev => {
    const b = ev.target.closest('[data-qm]'); if (!b) return;
    QZ = { mode: b.dataset.qm, pool: b.dataset.qm === 'mine' ? pl : pa, i: 0, score: 0, used: new Set(), over: false };
    quizStep(box);
  };
  if (QZ && !QZ.over) quizStep(box, true);
}
function quizStep(box, redraw) {
  if (!redraw || !QZ.cur) {
    if (QZ.i >= 10) return quizEnd(box);
    QZ.cur = makeQuestion(QZ.pool, QZ.used) || (QZ.used.clear(), makeQuestion(QZ.pool, QZ.used)); QZ.answered = null;
    if (!QZ.cur) return quizEnd(box);
    QZ.used.add(QZ.cur.m.key);
  }
  const c = QZ.cur;
  const showArt = c.t !== 'syn' || QZ.answered;
  box.innerHTML = `<div class="qz-top"><span class="qz-n">Question ${QZ.i + 1}/10</span><span class="qz-s">${ICON.star} ${QZ.score}</span></div>
    <div class="qz-bar"><i style="width:${QZ.i * 10}%"></i></div>
    <div class="qz-card">${showArt ? `<div class="qz-art ${c.t === 'cover' && !QZ.answered ? 'blur' : ''}">${art(c.m, true)}</div>` : ''}
      <div class="qz-q"><h2>${h(c.q)}</h2>${c.syn ? `<p class="qz-syn">${h(c.syn)}</p>` : ''}
      <div class="qz-opts">${c.opts.map(o => `<button data-o="${h(o)}" class="${QZ.answered ? (o === c.ans ? 'ok' : o === QZ.answered ? 'ko' : 'dim') : ''}" ${QZ.answered ? 'disabled' : ''}>${h(o)}</button>`).join('')}</div>
      ${QZ.answered ? `<div class="qz-after"><span>${QZ.answered === c.ans ? '✓ Bien joué !' : `✗ C'était « ${h(c.ans)} »`}</span><button class="btn shu" id="qz-next">${QZ.i >= 9 ? 'Voir mon score' : 'Suivante'}</button></div>` : ''}</div></div>`;
  box.querySelector('.qz-opts').onclick = ev => {
    const b = ev.target.closest('[data-o]'); if (!b || QZ.answered) return;
    QZ.answered = b.dataset.o; if (QZ.answered === c.ans) QZ.score++;
    navigator.vibrate?.(QZ.answered === c.ans ? 15 : [30, 40, 30]);
    quizStep(box, true);
  };
  box.querySelector('#qz-next')?.addEventListener('click', () => { QZ.i++; QZ.cur = null; quizStep(box); scrollTo(0, 0); });
}
function quizEnd(box) {
  QZ.over = true;
  const best = JSON.parse(localStorage.getItem('quizBest') || '{}');
  const rec = best[QZ.mode] == null || QZ.score > best[QZ.mode];
  if (rec) { best[QZ.mode] = QZ.score; localStorage.setItem('quizBest', JSON.stringify(best)); }
  const n = Math.max(1, QZ.i);
  const msg = QZ.score >= 9 ? 'Otaku légendaire !' : QZ.score >= 7 ? 'Très fort !' : QZ.score >= 4 ? 'Pas mal du tout' : 'Il est temps de faire un marathon';
  box.innerHTML = `<div class="qz-end"><div class="qz-big">${QZ.score}<small>/${n}</small></div><h2>${msg}</h2>${rec ? '<p class="qz-rec">Nouveau record !</p>' : `<p class="muted">Record : ${best[QZ.mode]}/10</p>`}
    <div class="row" style="justify-content:center;margin-top:16px"><button class="btn shu" id="qz-again">Rejouer</button><a class="btn" href="#/profile">Terminer</a></div></div>`;
  box.querySelector('#qz-again').onclick = () => { QZ = { mode: QZ.mode, pool: QZ.pool, i: 0, score: 0, used: new Set(), over: false }; quizStep(box); };
}

// ================= Thème, installation, hors ligne =================
const ACCENTS = { shu: ['Shu', '#ff3d2e'], sakura: ['Sakura', '#ff5c93'], ai: ['Ai', '#6d7bff'], matcha: ['Matcha', '#2fbf7a'], kin: ['Kin', '#e9a23b'], fuji: ['Fuji', '#a66bff'], kisetsu: ['Saison', 'conic-gradient(#ff4f8b 0 25%,#5b6cff 0 50%,#e9a23b 0 75%,#4aa8e0 0)'] };
function applyTheme() {
  if (P.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = P.theme;
  const acc = P.accent === 'kisetsu' ? KISETSU[kisetsuNow()][1] : P.accent;
  if (!acc || acc === 'shu') delete document.documentElement.dataset.accent; else document.documentElement.dataset.accent = acc;
  if (P.accent === 'kisetsu') document.documentElement.dataset.kisetsu = kisetsuNow(); else delete document.documentElement.dataset.kisetsu;
  const dark = P.theme === 'dark' || (P.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0b0b0e' : '#f4efe5';
}
let deferredInstall = null;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); deferredInstall = ev; });
const onlineState = () => { document.getElementById('offline').hidden = navigator.onLine; document.body.classList.toggle('is-offline', !navigator.onLine); };
addEventListener('online', () => { onlineState(); refreshAiring(); syncSoon(1500); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && syncTimer) syncNow(); else if (document.visibilityState === 'visible') syncSoon(1500); });
addEventListener('offline', onlineState);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && !S.anyDownloadRunning()) { reloaded = true; location.reload(); } });
}

applyTheme(); onlineState();
// iOS 27 : flou système sous la barre d'état des apps installées → on descend le contenu
if (isIOS && standalone) document.documentElement.classList.add('ios-pwa');
// À l'ouverture de l'app installée, on arrive toujours sur l'Accueil
if (standalone && !sessionStorage.getItem('opened')) { sessionStorage.setItem('opened', 1); if (/^#\/(library)?$/.test(location.hash || '#/')) history.replaceState(null, '', '#/home'); }
await boot().catch(err => { console.error(err); toast('Stockage local indisponible (navigation privée ?)'); });
render();
setTimeout(() => S.loadAnimeCatalog().catch(() => {}), 2500);
if (Sync.getGist()) setTimeout(() => syncNow(), 1800);
setTimeout(checkNewEpisodes, 4000);
setTimeout(checkBadges, 5000);
setTimeout(() => checkNewVolumes().catch(() => {}), 12000);
setInterval(() => { if (notifOK() && document.visibilityState === 'visible') refreshAiring(Date.now() - Number(localStorage.getItem('airingAt') || 0) > 30 * 60e3); }, 10 * 60e3);
// Couvertures manquantes de la bibliothèque : enregistrées en arrière-plan pour l'affichage hors ligne
setTimeout(() => { if (navigator.onLine) missingCovers().slice(0, 60).forEach(storeCover); }, 6000);
// Télécharge discrètement les 5 000 mangas les plus populaires pour la recherche hors ligne
setTimeout(async () => {
  if (!navigator.onLine || localStorage.getItem('autoCatOff') || S.anyDownloadRunning()) return;
  const st = await S.catalogState('MANGA').catch(() => null);
  if (st && !st.done && st.total < 5000) S.downloadCatalog('MANGA', { maxPages: 100, onProgress: catProgress });
}, 8000);

// Raccourcis clavier (PC) : / recherche, ← → carrousel de l'accueil, Échap
document.addEventListener('keydown', ev => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]')) return;
  if (ev.key === '/') { ev.preventDefault(); if (!location.hash.startsWith('#/explore')) location.hash = '#/explore'; setTimeout(() => document.getElementById('x-q')?.focus(), 60); }
  else if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && routeParts()[0] === 'home') {
    const tr = $main.querySelector('.hero-track'); if (!tr) return;
    tr.scrollBy({ left: (ev.key === 'ArrowRight' ? 1 : -1) * heroStep(tr), behavior: 'smooth' });
  } else if (ev.key === 'Escape' && libSel) { libSel = null; vLibrary(); }
});

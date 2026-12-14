import { db } from './db.js';
import * as S from './sources.js';

const VERSION = '3.1.1';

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
  db.add('history', { key: e.key, title: e.title, kind: e.kind, type, value, at: Date.now() }).catch(() => {});
}

async function save(e, { quiet } = {}) {
  e.updatedAt = Date.now();
  lib.set(e.key, e);
  await db.put('library', e);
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
  const view = { home: vHome, library: vLibrary, explore: vExplore, calendar: vCalendar, profile: vProfile, m: () => vDetail(decodeURIComponent(arg || '')) }[r] || vHome;
  view();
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
      ${L?.favorite ? '<span class="heart">❤️</span>' : ''}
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
    <div class="top"><span class="hanko" aria-hidden="true">漫</span><div class="grow"><div class="sub">${hello} · ${new Date().toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Mangathèque</h1><div id="h-streak"></div></div>
      <a class="iconbtn" href="#/explore" aria-label="Rechercher">${ICON.search}</a></div>
    ${heroes.length ? heroCarousel(heroes)
      : `<div class="empty-hero"><span class="hanko" style="margin:0 auto">始</span><h3>${lib.size ? 'Rien en cours' : 'Commence ta collection'}</h3>
          <p class="muted">${lib.size ? 'Lance un titre de ta liste « À voir », ou trouve ta prochaine pépite.' : 'Ajoute les animes, mangas et films que tu as vus ou lus. Tout reste sur ton appareil, même hors ligne.'}</p>
          <div class="row" style="justify-content:center;margin-top:14px"><a class="btn shu" href="#/explore">${ICON.search} Explorer le catalogue</a>${lib.size ? '' : `<a class="btn" href="#/profile/settings">Importer ma liste</a>`}</div></div>`}
    <div class="kpis" style="margin-top:14px">
      <div class="kpi shu"><b>${current.length}</b><span>en cours</span></div>
      <div class="kpi"><b>${doneYear}</b><span>terminés en ${year}</span></div>
      <div class="kpi"><b>${eps.toLocaleString('fr')}</b><span>épisodes vus</span></div>
      <div class="kpi"><b>${ch.toLocaleString('fr')}</b><span>chapitres lus</span></div>
    </div>
    ${needBackup ? `<div class="notice" style="align-items:center">💾<div class="grow">${lastB ? 'Ta dernière sauvegarde date de plus d\'un mois.' : 'Tu n\'as encore jamais sauvegardé ta bibliothèque.'} Tes données ne sont que sur cet appareil.</div><button class="btn sm shu" id="h-bk">Sauvegarder</button><button class="btn sm ghost" id="h-bk-x" aria-label="Plus tard">Plus tard</button></div>` : ''}
    ${fresh.length ? `<h2 class="sec">Nouveaux épisodes <small>sortis au Japon</small></h2>${shelf(fresh.map(e => `<div class="poster" data-open="${h(e.key)}"><div class="art">${art(e)}<span class="tag s-completed"><span class="dot"></span>Ép. ${(e.progress || 0) + 1} dispo</span><button class="plus" data-plus="${h(e.key)}" aria-label="Épisode vu">+1</button></div><div class="t">${h(titleOf(e))}</div><div class="m">vu ${e.progress || 0}/${e.total || '?'}</div></div>`))}` : ''}
    ${current.length > heroes.length ? `<h2 class="sec">Aussi en cours <small>${current.length - heroes.length}</small><a class="more" href="#/library" data-st="current">Tout voir</a></h2>${shelf(current.slice(heroes.length, 40).map(e => poster(e)))}` : ''}
    ${upcoming.length ? `<h2 class="sec">Prochains épisodes <small>diffusion japonaise</small></h2>${shelf(upcoming.slice(0, 15).map(e => posterNext(e)))}` : ''}
    ${planning.length ? `<h2 class="sec">Ta liste <small>${planning.length} à découvrir</small><button class="more" id="dice" style="background:none;border:0;display:flex;gap:6px;align-items:center">${ICON.dice} Au hasard</button></h2>${shelf(planning.slice(0, 20).map(e => poster(e)))}` : ''}
    <div id="h-online"></div>`;
  $main.querySelector('#dice')?.addEventListener('click', () => {
    const p = planning[Math.floor(Math.random() * planning.length)];
    toast(`Et pourquoi pas… « ${titleOf(p)} » ?`); location.hash = '#/m/' + enc(p.key);
  });
  $main.querySelector('#h-bk')?.addEventListener('click', () => { exportJSON(); setTimeout(vHome, 300); });
  $main.querySelector('#h-bk-x')?.addEventListener('click', () => { localStorage.setItem('backupSnooze', Date.now()); vHome(); });
  $main.querySelector('[data-st]')?.addEventListener('click', () => { P.libStatus = 'current'; savePrefs(); });
  activity().then(a => { const el = document.getElementById('h-streak'); if (el && a.streak >= 2) el.innerHTML = `<a class="streak" href="#/profile">${ICON.flame}${a.streak} jours d'affilée</a>`; });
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
  box.innerHTML = sections.map(([id, t, s]) => `<h2 class="sec">${t} <small>${s}</small></h2><div id="hs-${id}">${skelShelf(8)}</div>`).join('');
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
  $main.innerHTML = `${top('Bibliothèque', `${lib.size} œuvre${lib.size > 1 ? 's' : ''}`, `${lib.size ? `<button class="iconbtn ${libSel ? 'shu' : ''}" id="l-sel" aria-label="${libSel ? 'Terminer la sélection' : 'Sélectionner plusieurs'}" title="${libSel ? 'Terminer' : 'Sélectionner'}">${libSel ? ICON.x2 : ICON.check2}</button>` : ''}<button class="iconbtn" id="l-view" aria-label="Changer l'affichage">${P.libView === 'list' ? ICON.grid : ICON.list}</button><a class="iconbtn shu" href="#/explore" aria-label="Ajouter">${ICON.plus}</a>`)}
    <div class="tabs" id="l-kind">${[['all', 'Tout'], ...Object.entries(KINDS)].map(([k2, v]) => `<button data-k="${k2}" class="${P.libKind === k2 ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="chips" id="l-chips">${chips}</div>
    <div class="libbar">
      <div class="search">${ICON.search}<input class="input" id="l-q" type="search" placeholder="Filtrer…" value="${h(libQ.q)}" autocomplete="off"></div>
      <select class="input" id="l-genre" aria-label="Genre ou étiquette" ><option value="">Tous les genres</option>
        ${labels.length ? `<optgroup label="Mes étiquettes">${labels.map(t => `<option value="L:${h(t)}" ${libQ.label === t ? 'selected' : ''}>🏷 ${h(t)}</option>`).join('')}</optgroup>` : ''}
        <optgroup label="Genres">${genres.map(g => `<option value="${h(g)}" ${libQ.genre === g ? 'selected' : ''}>${h(GENRES[g] || g)}</option>`).join('')}</optgroup></select>
      <select class="input" id="l-sort" aria-label="Trier">${[['updated', 'Récents'], ['added', 'Ajout'], ['title', 'A → Z'], ['rating', 'Ma note'], ['progress', 'Avancement'], ['next', 'Prochain épisode'], ['year', 'Année']].map(([v, l]) => `<option value="${v}" ${P.libSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>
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
  $main.innerHTML = `${top('Explorer', 'Catalogue japonais')}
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
        ${L ? `<button class="qa" data-a="fav">${ICON.heart}<span>${L.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}</span></button>` : ''}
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
    if (a === 'fav') { L.favorite = !L.favorite; await save(L); toast(L.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris'); }
    if (a === 'open') location.hash = '#/m/' + enc(key);
    if (a === 'del') {
      const snap = { ...L };
      lib.delete(key); await db.del('library', key); log(L, 'remove'); refresh();
      toast('Retiré de ta liste', { label: 'Annuler', fn: async () => { lib.set(key, snap); await db.put('library', snap); refresh(); } });
    }
  };
}
function askRating(L) {
  if (!L || L.rating || L.kind === 'manga' && !L.total) return;
  setTimeout(() => {
    if ($modal.open) return;
    $modal.innerHTML = `<div class="mh"><h3>Terminé ! 🎉</h3><button class="iconbtn" data-x aria-label="Fermer">${ICON.x2}</button></div>
      <div class="mb rate-sh"><div class="sc">${art(L, true)}</div><p>Quelle note donnes-tu à <b>${h(titleOf(L))}</b> ?</p>
        <div class="pips" id="rs">${Array.from({ length: 10 }, (_, i) => `<button data-r="${i + 1}">${i + 1}</button>`).join('')}</div>
        <button class="btn ghost sm" data-x style="margin-top:14px">Plus tard</button></div>`;
    openModal();
    const pips = [...$modal.querySelectorAll('#rs button')];
    pips.forEach((b, i) => { b.onmouseenter = () => pips.forEach((x, j) => x.classList.toggle('on', j <= i)); });
    $modal.querySelector('#rs').onmouseleave = () => pips.forEach(x => x.classList.remove('on'));
    $modal.querySelector('#rs').onclick = async ev => {
      const b = ev.target.closest('[data-r]'); if (!b) return;
      L.rating = Number(b.dataset.r); log(L, 'rating', L.rating);
      pips.forEach((x, j) => x.classList.toggle('on', j < L.rating));
      await save(L); setTimeout(() => $modal.close(), 250); toast(`Noté ${L.rating}/10`);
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
const pickExtra = d => ({ synopsis: d.synopsis, studios: d.studios, tags: d.tags, genres: d.genres, banner: d.banner, score: d.score, volumes: d.volumes, duration: d.duration, nextEp: d.nextEp, airing: d.airing, relations: d.relations, recos: d.recos, links: d.links, trailer: d.trailer, chars: d.chars, season: d.season, year: d.year, altTitles: d.altTitles, color: d.color });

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
        ${e.studios?.length ? `<div class="alt">${h(e.studios.join(', '))}</div>` : ''}</div></div>
    <div class="facts">${facts}</div>
    ${e.nextEp && e.nextEp.at * 1000 > Date.now() ? `<div class="next-ep"><span class="ne-n"><small>Ép.</small>${e.nextEp.ep}</span><div><b>Prochain épisode ${countdown(e.nextEp.at)}</b><div class="muted small">${new Date(e.nextEp.at * 1000).toLocaleString('fr', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · heure locale</div></div></div>` : ''}
    <div class="d-grid">
      <div>${L ? trackCard(L, pct) : `<div class="card"><h3>Ajouter à ma bibliothèque</h3><div class="status-row" id="d-add">${STATUSES.map(s => `<button data-add="${s}" class="s-${s}"><span class="dot"></span>${h(stLabel(s, e.kind))}</button>`).join('')}</div></div>`}</div>
      <div>
        ${watchCard(e)}
        ${e.synopsis ? `<div class="card" style="margin-top:${e.links?.length || e.trailer ? 14 : 0}px"><h3>Synopsis <span style="text-transform:none;letter-spacing:0;font-weight:600">(anglais)</span></h3><div class="synopsis clamp" id="d-syn">${h(e.synopsis)}</div>${e.synopsis.length > 380 ? `<button class="btn sm ghost" style="margin-top:8px" id="d-more">Lire la suite</button>` : ''}</div>` : (e.anilistId && navigator.onLine ? `<div class="card"><div class="skel" style="height:90px;border-radius:12px"></div></div>` : '')}
        ${(e.genres?.length || e.tags?.length) ? `<div class="card" style="margin-top:14px"><h3>Genres et thèmes</h3><div class="tags">${(e.genres || []).map(g => `<span>${h(GENRES[g] || g)}</span>`).join('')}${(e.tags || []).map(t => `<span class="muted">${h(t)}</span>`).join('')}</div></div>` : ''}
        <div class="row" style="margin-top:14px">
          ${e.anilistId ? `<a class="btn sm" href="https://anilist.co/${key[0] === 'M' ? 'manga' : 'anime'}/${e.anilistId}" target="_blank" rel="noopener">AniList ${ICON.ext}</a>` : ''}
          ${e.malId ? `<a class="btn sm" href="https://myanimelist.net/${key[0] === 'M' ? 'manga' : 'anime'}/${e.malId}" target="_blank" rel="noopener">MyAnimeList ${ICON.ext}</a>` : ''}
          ${L ? `<span class="grow"></span><button class="btn sm danger" id="d-del">Retirer</button>` : ''}
        </div>
      </div>
    </div>
    <div id="d-hist"></div>
    ${e.chars?.length ? `<h2 class="sec">Personnages <small>voix japonaises</small></h2>${shelf(e.chars.map(c => `<div class="char"><div class="ci">${c.img ? `<img src="${h(c.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><div class="t">${h(c.name)}</div><div class="m">${c.role === 'MAIN' ? 'Principal' : 'Secondaire'}${c.va ? ' · ' + h(c.va) : ''}</div></div>`), 'chars')}` : ''}
    ${e.relations?.length ? `<h2 class="sec">Suites et liens <small>${e.relations.length}</small></h2>${shelf(e.relations.map(r => poster(r, { browse: true }).replace('<div class="t">', `<div class="rel-kind">${h(S.REL[r.rel] || r.rel)}</div><div class="t">`)))}` : ''}
    ${e.recos?.length ? `<h2 class="sec">Si tu as aimé <small>recommandations</small></h2>${shelf(e.recos.map(r => poster(r, { browse: true })))}` : ''}`;
  $main.querySelector('#d-share')?.addEventListener('click', async () => {
    const url = `https://anilist.co/${e.kind === 'manga' ? 'manga' : 'anime'}/${e.anilistId}`;
    const text = `${titleOf(e)}${L?.rating ? ` · ma note ${L.rating}/10` : ''}`;
    if (navigator.share) return navigator.share({ title: titleOf(e), text, url }).catch(() => {});
    try { await navigator.clipboard.writeText(`${text} — ${url}`); toast('Lien copié'); } catch { toast(url); }
  });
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
      ${L.total && L.total <= 220 ? `<details class="epg" ${P.epOpen ? 'open' : ''}><summary>${k === 'manga' ? 'Grille des chapitres' : 'Grille des épisodes'}<span class="muted">touche un numéro</span></summary><div class="epgrid" id="t-eps">${Array.from({ length: L.total }, (_, i) => `<button data-ep="${i + 1}" class="${i < (L.progress || 0) ? 'on' : ''} ${i === (L.progress || 0) ? 'nx' : ''}">${i + 1}</button>`).join('')}</div></details>` : ''}
      ${L.status !== 'completed' && timeLeft(L) ? `<div class="tiny muted" style="margin-top:6px">Encore ${timeLeft(L)} de visionnage pour finir</div>` : ''}
      ${L.status !== 'completed' && L.total ? `<button class="btn sm ghost" id="t-done" style="margin-top:10px">✓ Tout marquer comme ${k === 'manga' ? 'lu' : 'vu'}</button>` : ''}
      ${!L.total || L.key.startsWith('C-') ? `<div class="row" style="margin-top:10px"><span class="small muted">Total :</span><input class="input" id="t-total" type="number" inputmode="numeric" min="0" style="width:110px;padding:8px 12px" value="${L.total || ''}" placeholder="?"></div>` : ''}
      ${k === 'manga' ? `<div class="two" style="margin-top:4px"><div><div class="lbl">Tomes lus</div><input class="input" id="t-vol" type="number" inputmode="numeric" min="0" value="${L.volProgress || 0}"></div>
        <div><div class="lbl">Tomes possédés</div><input class="input" id="t-owned" type="number" inputmode="numeric" min="0" value="${L.owned || 0}"></div></div>
        ${L.volumes && L.owned && L.owned < L.volumes ? `<p class="tiny muted" style="margin:6px 0 0">Il te manque ${L.volumes - L.owned} tome${L.volumes - L.owned > 1 ? 's' : ''} sur ${L.volumes} (tomes ${L.owned + 1} à ${L.volumes}).</p>` : L.volumes && L.owned >= L.volumes ? '<p class="tiny" style="margin:6px 0 0;color:var(--matcha)">Collection complète ✓</p>' : ''}` : ''}` : ''}
    <div class="lbl">Ma note ${L.rating ? `<b style="color:var(--gold)">${L.rating}/10</b>` : ''}</div>
    <div class="pips" id="t-rate">${Array.from({ length: 10 }, (_, i) => `<button data-r="${i + 1}" class="${L.rating >= i + 1 ? 'on' : ''}" aria-label="${i + 1} sur 10">${i + 1}</button>`).join('')}</div>
    <div class="two"><div><div class="lbl">Commencé le</div><input class="input" id="t-start" type="date" value="${h(L.startDate || '')}"></div>
      <div><div class="lbl">Terminé le</div><input class="input" id="t-end" type="date" value="${h(L.endDate || '')}"></div></div>
    <div class="two"><div><div class="lbl">${k === 'manga' ? 'Relectures' : 'Revisionnages'}</div><input class="input" id="t-rw" type="number" inputmode="numeric" min="0" value="${L.rewatch || 0}"></div>
      <div><div class="lbl">Coup de cœur</div><button class="btn fav ${L.favorite ? 'on' : ''}" id="t-fav">${ICON.heart}${L.favorite ? 'Favori' : 'Ajouter'}</button></div></div>
    <div class="lbl">Étiquettes</div>
    <div class="tags" id="t-tags">${(L.labels || []).map(t => `<button class="tagx on" data-tag="${h(t)}">${h(t)} ✕</button>`).join('')}
      ${TAG_SUGG.filter(t => !(L.labels || []).includes(t)).map(t => `<button class="tagx" data-tag="${h(t)}">+ ${h(t)}</button>`).join('')}
      <button class="tagx" data-tag="__new">+ Autre…</button></div>
    <div class="lbl">Mes notes</div><textarea class="input" id="t-notes" placeholder="Ton avis, ton passage préféré, où tu t'es arrêté…">${h(L.notes || '')}</textarea>
  </div>`;
}
function bindTrack(L) {
  const up = async () => { await save(L); };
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
  $main.querySelector('.epg')?.addEventListener('toggle', ev => { P.epOpen = ev.target.open; savePrefs(); });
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
  $main.querySelector('#t-fav').onclick = async () => { L.favorite = !L.favorite; await up(); };
  const num = (id, fn) => { const el = $main.querySelector(id); if (el) el.onchange = async () => { fn(el.value); await up(); }; };
  num('#t-prog', v => setProgress(L, v));
  num('#t-total', v => { L.total = parseInt(v) || null; });
  num('#t-vol', v => { L.volProgress = Math.max(0, parseInt(v) || 0); });
  num('#t-owned', v => { L.owned = Math.max(0, parseInt(v) || 0); });
  num('#t-rw', v => { L.rewatch = Math.max(0, parseInt(v) || 0); });
  num('#t-start', v => { L.startDate = v; });
  num('#t-end', v => { L.endDate = v; });
  const notes = $main.querySelector('#t-notes');
  const saveNotes = debounce(() => save(L, { quiet: true }), 500);
  notes.oninput = () => { L.notes = notes.value; saveNotes(); };
}

// ================= Calendrier =================
const JDAYS = ['日', '月', '火', '水', '木', '金', '土'];
async function vCalendar() {
  $main.innerHTML = `${top('Calendrier', 'Sorties de la semaine')}
    <div class="tabs" id="c-mode" style="max-width:420px">${[['mine', 'Mes animes'], ['all', 'Toute la saison']].map(([k, v]) => `<button data-k="${k}" class="${P.calMode === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <p class="muted small" style="margin:10px 2px 16px">Heure de diffusion au Japon, affichée dans ton fuseau horaire.</p>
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
  $main.innerHTML = `${top('Profil')}
    <div class="tabs" style="max-width:480px">${[['stats', 'Statistiques'], ['journal', 'Journal'], ['settings', 'Réglages']].map(([k, v]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div id="p-body" style="margin-top:18px"></div>`;
  $main.querySelector('.tabs').onclick = ev => { const b = ev.target.closest('button'); if (b) location.replace('#/profile/' + b.dataset.t); };
  ({ stats: pStats, journal: pJournal, settings: pSettings })[tab]?.(document.getElementById('p-body'));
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
  box.querySelector('#goal-s').onclick = () => { localStorage.setItem('goal-' + year, box.querySelector('#goal').value || 0); pStats(box); };
}

const evTxt = e => {
    if (e.type === 'add') return `a ajouté à « ${stLabel(e.value, e.kind)} »`;
    if (e.type === 'status') return `→ ${stLabel(e.value, e.kind)}`;
    if (e.type === 'progress') return `${e.kind === 'manga' ? 'chapitre' : 'épisode'} ${e.value}`;
    if (e.type === 'rating') return e.value ? `noté ${e.value}/10` : 'note retirée';
    if (e.type === 'remove') return 'retiré de la bibliothèque';
    if (e.type === 'import') return 'importé';
    return e.type;
};
async function pJournal(box) {
  const ev = (await db.all('history').catch(() => [])).sort((a, b) => b.at - a.at).slice(0, 150);
  const txt = evTxt;
  const EVI = { progress: ICON.play, status: ICON.check, rating: ICON.star, add: ICON.plus, remove: ICON.trash, import: ICON.dl };
  const groups = [];
  ev.forEach(e => { const k = dayKey(e.at); if (!groups.length || groups.at(-1).k !== k) groups.push({ k, at: e.at, list: [] }); groups.at(-1).list.push(e); });
  const dayLbl = t => { const k = dayKey(t), d = new Date(); if (k === dayKey(d)) return "Aujourd'hui"; d.setDate(d.getDate() - 1); if (k === dayKey(d)) return 'Hier'; return new Date(t).toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' }); };
  box.innerHTML = ev.length ? groups.map(g => `<div class="jday"><div class="jd-h">${dayLbl(g.at)}<span>${g.list.length}</span></div><div class="panel journal">${g.list.map(e => {
      const L = lib.get(e.key);
      return `<div class="ev s-${e.type === 'status' || e.type === 'add' ? e.value : 'current'}" ${L ? `data-open="${h(e.key)}"` : ''}>
      <span class="evi t-${e.type}">${EVI[e.type] || ICON.info}</span>
      ${L ? `<span class="evc">${art(L)}</span>` : ''}
      <span class="evx"><b>${h(L ? titleOf(L) : e.title)}</b><span class="muted">${h(txt(e))}</span></span><span class="when">${new Date(e.at).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}</span></div>`; }).join('')}</div></div>`).join('')
    : `<div class="empty"><div class="big">記</div>Ton activité apparaîtra ici.</div>`;
}

async function pSettings(box) {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const cs = { MANGA: await S.catalogState('MANGA'), ANIME: await S.catalogState('ANIME') };
  const lastBackup = localStorage.getItem('lastBackup');
  box.innerHTML = `<div class="grid2"><div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.dl}</span>Importer ma liste</h3>
      <p class="small muted">Récupère d'un coup ce que tu as déjà noté ailleurs. Seules les œuvres japonaises sont importées.</p>
      <div class="lbl">Depuis AniList (profil public)</div>
      <div class="row"><input class="input grow" id="al-user" placeholder="Nom d'utilisateur AniList" autocapitalize="off" autocomplete="off" style="flex:1;min-width:160px"><button class="btn shu" id="al-go">Importer</button></div>
      <div class="lbl">Depuis MyAnimeList</div>
      <p class="small muted" style="margin-top:0">Sur MyAnimeList : Profil → Export, puis choisis le fichier .xml (ou .xml.gz) ici.</p>
      <button class="btn" id="mal-go">Choisir le fichier MAL</button><input type="file" id="mal-f" accept=".xml,.gz,application/xml,text/xml,application/gzip" hidden>
      <div id="imp-st" class="small" style="margin-top:10px"></div></div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.save}</span>Sauvegarde et transfert</h3>
      <p class="small muted">Tes données sont sur cet appareil. Exporte pour sauvegarder ou pour passer de l'iPhone au PC (iCloud Drive, AirDrop, mail…). L'import fusionne en gardant la version la plus récente de chaque œuvre.</p>
      <div class="row"><button class="btn shu" id="exp">Exporter (.json)</button><button class="btn" id="imp">Importer un fichier</button><button class="btn ghost" id="csv">Tableur (.csv)</button><input type="file" id="imp-f" accept=".json,application/json" hidden></div>
      <p class="tiny muted">${lib.size} œuvres · dernière sauvegarde : ${lastBackup ? new Date(+lastBackup).toLocaleDateString('fr') : 'jamais'}</p></div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.book}</span>Catalogue hors ligne</h3>
      <p class="small muted">Intégré à l'app : <b style="color:var(--text)">30 700 animes et films japonais</b>. Tu peux y ajouter les catalogues complets d'AniList pour tout chercher sans réseau (téléchargés une fois, du plus populaire au moins connu, avec reprise automatique).</p>
      ${catBlock('MANGA', cs.MANGA, 'Mangas, light novels et one-shots', '≈ 60 000 titres · 45 min environ')}
      ${catBlock('ANIME', cs.ANIME, 'Animes et films (fiches AniList)', '≈ 20 000 titres · 15 min environ · complète le catalogue intégré')}
    </div>
  </div><div>
    ${!standalone ? `<div class="panel"><h3 class="ph3"><span class="pi">${ICON.phone}</span>Installer l'app</h3>${isIOS ? `<p class="small">Dans <b>Safari</b> : bouton <b>Partager</b> puis <b>« Sur l'écran d'accueil »</b>. Elle s'ouvrira en plein écran et marchera sans réseau.</p>` : `<p class="small">Dans Chrome ou Edge : icône d'installation dans la barre d'adresse, ou menu ⋮ → <b>Installer Mangathèque</b>.</p>`}${deferredInstall ? '<button class="btn shu" id="inst">Installer maintenant</button>' : ''}</div>` : ''}
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.palette}</span>Affichage</h3>
      <div class="lbl">Thème</div><div class="tabs" id="s-theme">${[['auto', 'Auto'], ['dark', 'Encre'], ['light', 'Papier']].map(([k, v]) => `<button data-v="${k}" class="${P.theme === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="lbl">Couleur d'accent</div><div class="swatches" id="s-acc">${Object.entries(ACCENTS).map(([k, [n, c]]) => `<button data-v="${k}" class="${(P.accent || 'shu') === k ? 'on' : ''}" style="--sw:${c}" aria-label="${n}"><i></i><span>${n}</span></button>`).join('')}</div>
      <div class="lbl">Titres affichés</div><div class="tabs" id="s-lang">${[['romaji', 'Rōmaji'], ['en', 'Anglais'], ['ja', '日本語']].map(([k, v]) => `<button data-v="${k}" class="${P.titleLang === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <div class="panel"><h3 class="ph3"><span class="pi">${ICON.gear}</span>Application</h3>
      <p class="small muted">Version ${VERSION} · stockage utilisé ${est ? (est.usage / 1048576).toFixed(1) + ' Mo' : '?'}</p>
      <div class="row"><button class="btn sm" id="upd">Chercher une mise à jour</button><button class="btn sm ghost" id="air">Rafraîchir les diffusions</button></div></div>
    <div class="panel small muted"><h3 class="ph3"><span class="pi">${ICON.info}</span><span style="color:var(--text)">Sources et licences</span></h3>
      <p>Données : <a href="https://anilist.co" target="_blank" rel="noopener" style="color:var(--shu)">AniList</a> (œuvres d'origine japonaise uniquement). Catalogue hors ligne : <a href="https://github.com/manami-project/anime-offline-database" target="_blank" rel="noopener" style="color:var(--shu)">anime-offline-database</a> (manami-project), licence ODbL 1.0. Police Dela Gothic One, licence SIL OFL. Couvertures © leurs ayants droit.</p></div>
    <div class="panel danger-p"><h3 class="ph3"><span class="pi">${ICON.warn}</span>Zone sensible</h3><p class="small muted">Efface toute la bibliothèque et le journal de cet appareil.</p><button class="btn danger sm" id="wipe">Tout effacer</button></div>
  </div></div>`;
  const $ = s => box.querySelector(s);
  $('#exp').onclick = exportJSON; $('#csv').onclick = exportCSV;
  $('#imp').onclick = () => $('#imp-f').click(); $('#imp-f').onchange = ev => ev.target.files[0] && importJSON(ev.target.files[0]);
  $('#al-go').onclick = () => importAniList($('#al-user').value.trim(), $('#imp-st'));
  $('#mal-go').onclick = () => $('#mal-f').click(); $('#mal-f').onchange = ev => ev.target.files[0] && importMAL(ev.target.files[0], $('#imp-st'));
  $('#s-theme').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.theme = b.dataset.v; savePrefs(); applyTheme(); pSettings(box); };
  $('#s-acc').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.accent = b.dataset.v; savePrefs(); applyTheme(); pSettings(box); };
  $('#s-lang').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; P.titleLang = b.dataset.v; savePrefs(); pSettings(box); };
  $('#inst')?.addEventListener('click', () => { deferredInstall?.prompt(); deferredInstall = null; });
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
    <p class="tiny muted" data-c="info">${run ? (d.wait ? `Pause demandée par AniList (${d.wait} s), reprise automatique…` : 'Téléchargement en cours… garde l\'app ouverte.') : st.done ? 'Complet. « Mettre à jour » ajoute les nouveautés.' : hint}</p>
    <div class="row">${run ? `<button class="btn sm" data-cat="${type}:stop">Pause</button>`
      : st.done ? `<button class="btn sm" data-cat="${type}:redo">Mettre à jour</button>`
      : `<button class="btn sm shu" data-cat="${type}:${st.total ? 'all' : 'ess'}">${st.total ? 'Continuer' : 'Les essentiels'}</button>${st.total ? '' : `<button class="btn sm" data-cat="${type}:all">Tout télécharger</button>`}`}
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

// ================= Thème, installation, hors ligne =================
const ACCENTS = { shu: ['Shu', '#ff3d2e'], sakura: ['Sakura', '#ff5c93'], ai: ['Ai', '#6d7bff'], matcha: ['Matcha', '#2fbf7a'], kin: ['Kin', '#e9a23b'], fuji: ['Fuji', '#a66bff'] };
function applyTheme() {
  if (P.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = P.theme;
  if (!P.accent || P.accent === 'shu') delete document.documentElement.dataset.accent; else document.documentElement.dataset.accent = P.accent;
  const dark = P.theme === 'dark' || (P.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0b0b0e' : '#f4efe5';
}
let deferredInstall = null;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); deferredInstall = ev; });
const onlineState = () => { document.getElementById('offline').hidden = navigator.onLine; document.body.classList.toggle('is-offline', !navigator.onLine); };
addEventListener('online', () => { onlineState(); refreshAiring(); });
addEventListener('offline', onlineState);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && !S.anyDownloadRunning()) { reloaded = true; location.reload(); } });
}

applyTheme(); onlineState();
await boot().catch(err => { console.error(err); toast('Stockage local indisponible (navigation privée ?)'); });
render();
setTimeout(() => S.loadAnimeCatalog().catch(() => {}), 2500);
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

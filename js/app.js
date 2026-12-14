import { db } from './db.js';
import { searchAniList, detailsAniList, searchCatalog, searchSeen, loadCatalog, RateLimitError, norm } from './sources.js';

// ---------------- État ----------------
const $main = document.getElementById('main');
const $sheet = document.getElementById('sheet');
const lib = new Map();               // bibliothèque : key -> fiche
const coverUrls = new Map();         // key -> objectURL des couvertures stockées
const ui = {
  kind: 'all', status: 'all', q: '', sort: 'updated',
  sKind: 'anime', sTerm: '', sPage: 1, sItems: [], sHasNext: false, sMode: '', sLoading: false, sError: '',
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem('ui') || '{}'); } catch {}
Object.assign(ui, saved);
const persistUi = () => localStorage.setItem('ui', JSON.stringify({ kind: ui.kind, status: ui.status, sort: ui.sort, sKind: ui.sKind }));

const KINDS = { all: 'Tout', anime: 'Animes', manga: 'Mangas', film: 'Films' };
const STATUSES = ['current', 'planning', 'completed', 'paused', 'dropped'];
function stLabel(s, kind) {
  const manga = kind === 'manga';
  return { current: manga ? 'En lecture' : 'En cours', planning: manga ? 'À lire' : 'À voir', completed: 'Terminé', paused: 'En pause', dropped: 'Abandonné' }[s] || s;
}
const FMT = { TV: 'Série TV', TV_SHORT: 'Format court', MOVIE: 'Film', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Spécial', MUSIC: 'Clip', MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot', CUSTOM: 'Perso' };
const KIND_LBL = { anime: 'Anime', manga: 'Manga', film: 'Film' };
const unit = (kind, n = 2) => kind === 'manga' ? (n > 1 ? 'chapitres' : 'chapitre') : (n > 1 ? 'épisodes' : 'épisode');

// ---------------- Utilitaires ----------------
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
let toastT;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function initials(t) { return h((t || '?').replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'); }
function coverHtml(e, cls = 'cover') {
  const src = coverUrls.get(e.key) || e.cover;
  if (!src) return `<div class="${cls} ph">${initials(e.title)}</div>`;
  return `<img class="${cls}" src="${h(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=&quot;${cls} ph&quot;>${initials(e.title)}</div>'">`;
}

// ---------------- Données ----------------
async function loadLibrary() {
  const [items, keys] = await Promise.all([db.all('library'), openCoverKeys()]);
  items.forEach(e => lib.set(e.key, e));
  for (const k of keys) {
    const b = await db.get('covers', k);
    if (b instanceof Blob) coverUrls.set(k, URL.createObjectURL(b));
  }
}
function openCoverKeys() {
  return new Promise(res => {
    const r = indexedDB.open('mangatheque');
    r.onsuccess = () => {
      const t = r.result.transaction('covers').objectStore('covers').getAllKeys();
      t.onsuccess = () => res(t.result); t.onerror = () => res([]);
    };
    r.onerror = () => res([]);
  });
}

// Garde une copie de la couverture sur l'appareil pour l'affichage hors ligne
async function storeCover(e) {
  if (!e.cover || coverUrls.has(e.key)) return;
  try {
    const r = await fetch(e.cover, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw 0;
    const b = await r.blob();
    await db.put('covers', b, e.key);
    coverUrls.set(e.key, URL.createObjectURL(b));
  } catch {
    // Le serveur d'images refuse le CORS : on passe par le cache du service worker
    try {
      const c = await caches.open('covers-v1');
      const r = await fetch(e.cover, { mode: 'no-cors', referrerPolicy: 'no-referrer' });
      await c.put(e.cover, r);
    } catch {}
  }
}

async function saveEntry(e, { quiet } = {}) {
  e.updatedAt = Date.now();
  lib.set(e.key, e);
  await db.put('library', e);
  if (!quiet && route() === 'library') renderLibrary(true);
}

async function addToLibrary(m, status = 'planning') {
  if (lib.has(m.key)) return lib.get(m.key);
  const e = {
    ...m, status, progress: 0, volProgress: 0, rating: 0, notes: '', favorite: false,
    rewatch: 0, startDate: status === 'current' ? today() : '', endDate: '',
    addedAt: Date.now(),
  };
  if (status === 'completed') { e.progress = e.total || 0; e.endDate = today(); }
  await saveEntry(e, { quiet: true });
  storeCover(e);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return e;
}

function setProgress(e, val) {
  val = Math.max(0, Math.round(Number(val) || 0));
  if (e.total) val = Math.min(val, e.total);
  e.progress = val;
  if (val > 0 && e.status === 'planning') { e.status = 'current'; if (!e.startDate) e.startDate = today(); }
  if (e.total && val >= e.total && e.status !== 'completed') {
    e.status = 'completed'; if (!e.endDate) e.endDate = today();
    toast(`« ${e.title} » terminé 🎉`);
  }
}

// ---------------- Routage ----------------
const route = () => (location.hash.replace('#/', '') || 'library').split('?')[0];
function render() {
  const r = route();
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.route === r));
  ({ library: renderLibrary, search: renderSearch, stats: renderStats, settings: renderSettings }[r] || renderLibrary)();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ---------------- Bibliothèque ----------------
function filtered() {
  const q = norm(ui.q);
  let list = [...lib.values()].filter(e => (ui.kind === 'all' || e.kind === ui.kind));
  const counts = { all: list.length, fav: list.filter(e => e.favorite).length };
  STATUSES.forEach(s => counts[s] = list.filter(e => e.status === s).length);
  if (ui.status === 'fav') list = list.filter(e => e.favorite);
  else if (ui.status !== 'all') list = list.filter(e => e.status === ui.status);
  if (q) list = list.filter(e => q.split(' ').every(t => norm(e.title + ' ' + (e.altTitles || []).join(' ')).includes(t)));
  const sorters = {
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    title: (a, b) => a.title.localeCompare(b.title, 'fr'),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title, 'fr'),
    year: (a, b) => (b.year || 0) - (a.year || 0),
    added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
  };
  list.sort(sorters[ui.sort] || sorters.updated);
  return { list, counts };
}

function cardHtml(e) {
  const pct = e.total ? Math.round(100 * e.progress / e.total) : (e.status === 'completed' ? 100 : 0);
  const prog = e.kind === 'film' ? (e.status === 'completed' ? 'Vu' : stLabel(e.status, e.kind))
    : `${e.progress || 0}${e.total ? ' / ' + e.total : ''} ${e.kind === 'manga' ? 'ch.' : 'ép.'}`;
  const canPlus = e.kind !== 'film' && e.status !== 'completed' && !(e.total && e.progress >= e.total);
  return `<div class="card" data-key="${h(e.key)}">
    ${coverHtml(e)}
    <span class="badge st-${e.status}">${h(stLabel(e.status, e.kind))}</span>
    ${e.favorite ? '<span class="fav">❤️</span>' : ''}
    ${canPlus ? `<button class="plus" data-plus="${h(e.key)}" aria-label="+1 ${unit(e.kind, 1)}">+1</button>` : ''}
    <div class="body"><div class="t">${h(e.title)}</div>
      <div class="m">${h(prog)}${e.rating ? ' · ★ ' + e.rating : ''}</div>
      <div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
}

function renderLibrary(onlyGrid) {
  const { list, counts } = filtered();
  const gridHtml = list.length ? `<div class="grid">${list.map(cardHtml).join('')}</div>`
    : lib.size ? `<div class="empty"><div class="big">🔍</div>Rien ici avec ces filtres.</div>`
    : `<div class="empty"><div class="big">📚</div><p><b>Ta bibliothèque est vide.</b></p><p>Ajoute ton premier anime, manga ou film.</p><a class="btn primary" href="#/search">+ Ajouter</a></div>`;
  if (onlyGrid === true && document.getElementById('lib-grid')) {
    document.getElementById('lib-grid').innerHTML = gridHtml;
    document.getElementById('lib-chips').innerHTML = chipsHtml(counts);
    return;
  }
  $main.innerHTML = `
    <div class="row"><h1>Bibliothèque</h1><span class="spacer"></span><a class="btn primary sm" href="#/search">+ Ajouter</a></div>
    <div class="seg" id="lib-kind">${Object.entries(KINDS).map(([k, v]) => `<button data-k="${k}" class="${ui.kind === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="chips" id="lib-chips">${chipsHtml(counts)}</div>
    <div class="toolbar">
      <input class="field" id="lib-q" type="search" placeholder="Filtrer ma bibliothèque…" value="${h(ui.q)}" autocomplete="off">
      <select class="field" id="lib-sort" aria-label="Trier">
        ${[['updated', 'Récents'], ['added', 'Ajout'], ['title', 'Titre'], ['rating', 'Note'], ['year', 'Année']].map(([k, v]) => `<option value="${k}" ${ui.sort === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
    </div>
    <div id="lib-grid">${gridHtml}</div>`;
  $main.querySelector('#lib-kind').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    ui.kind = b.dataset.k; persistUi(); renderLibrary();
  };
  $main.querySelector('#lib-chips').onclick = ev => {
    const b = ev.target.closest('[data-s]'); if (!b) return;
    ui.status = b.dataset.s; persistUi(); renderLibrary(true);
  };
  $main.querySelector('#lib-q').oninput = debounce(ev => { ui.q = ev.target.value; renderLibrary(true); }, 150);
  $main.querySelector('#lib-sort').onchange = ev => { ui.sort = ev.target.value; persistUi(); renderLibrary(true); };
  $main.querySelector('#lib-grid').onclick = async ev => {
    const plus = ev.target.closest('[data-plus]');
    if (plus) {
      ev.stopPropagation();
      const e = lib.get(plus.dataset.plus);
      setProgress(e, (e.progress || 0) + 1);
      await saveEntry(e);
      toast(`${e.title} : ${e.progress}${e.total ? '/' + e.total : ''} ${unit(e.kind, e.progress)}`);
      return;
    }
    const c = ev.target.closest('.card'); if (c) openSheet(lib.get(c.dataset.key));
  };
}
function chipsHtml(counts) {
  const k = ui.kind === 'all' ? 'anime' : ui.kind;
  const items = [['all', 'Tout'], ...STATUSES.map(s => [s, stLabel(s, k)]), ['fav', '❤️ Favoris']];
  return items.map(([s, l]) => `<button class="chip ${ui.status === s ? 'on' : ''}" data-s="${s}">${h(l)}<b>${counts[s] || 0}</b></button>`).join('');
}

// ---------------- Recherche / ajout ----------------
function renderSearch() {
  $main.innerHTML = `
    <h1>Ajouter</h1>
    <div class="seg" id="s-kind">${['anime', 'manga', 'film'].map(k => `<button data-k="${k}" class="${ui.sKind === k ? 'on' : ''}">${KINDS[k]}</button>`).join('')}</div>
    <div class="toolbar" style="grid-template-columns:1fr auto">
      <input class="field" id="s-q" type="search" enterkeyhint="search" placeholder="Titre (japonais, anglais, français…)" value="${h(ui.sTerm)}" autocomplete="off" autocapitalize="off">
      <button class="btn" id="s-manual" title="Ajouter une œuvre à la main">✏️ Manuel</button>
    </div>
    <div id="s-res"></div>`;
  const input = $main.querySelector('#s-q');
  $main.querySelector('#s-kind').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    ui.sKind = b.dataset.k; persistUi();
    $main.querySelectorAll('#s-kind button').forEach(x => x.classList.toggle('on', x === b));
    runSearch(true);
  };
  input.oninput = debounce(() => { ui.sTerm = input.value.trim(); runSearch(true); }, 450);
  input.onkeydown = ev => { if (ev.key === 'Enter') { input.blur(); ui.sTerm = input.value.trim(); runSearch(true); } };
  $main.querySelector('#s-manual').onclick = () => openManual();
  $main.querySelector('#s-res').onclick = ev => {
    const more = ev.target.closest('#s-more');
    if (more) { ui.sPage++; runSearch(false); return; }
    const add = ev.target.closest('[data-add]');
    const r = ev.target.closest('.res');
    if (!r) return;
    const m = ui.sItems.find(x => x.key === r.dataset.key);
    if (!m) return;
    if (add) { ev.stopPropagation(); quickAdd(m, add); return; }
    openSheet(lib.get(m.key) || m);
  };
  if (ui.sItems.length && ui.sMode) drawResults(); else runSearch(true);
  if (!ui.sTerm && matchMedia('(hover:hover)').matches) input.focus();
}

async function quickAdd(m, btn) {
  const e = await addToLibrary(m, 'planning');
  btn.outerHTML = `<span class="in">✓ Ajouté</span>`;
  toast(`Ajouté à « ${stLabel('planning', e.kind)} »`);
  openSheet(e);
}

let searchSeq = 0;
async function runSearch(reset) {
  const seq = ++searchSeq;
  if (reset) { ui.sPage = 1; ui.sItems = []; }
  ui.sLoading = true; ui.sError = ''; drawResults();
  const term = ui.sTerm, kind = ui.sKind;
  let items = [], hasNext = false, mode = 'online';
  try {
    if (!navigator.onLine) throw new TypeError('offline');
    ({ items, hasNext } = await searchAniList(term, kind, ui.sPage));
  } catch (err) {
    if (seq !== searchSeq) return;
    mode = 'offline';
    if (err instanceof RateLimitError) ui.sError = err.message + ' En attendant, résultats hors ligne.';
    if (term) {
      try {
        const seen = await searchSeen(term, kind);
        const cat = kind === 'manga' ? [] : await searchCatalog(term, kind).catch(() => []);
        const keys = new Set(seen.map(s => s.key));
        items = [...seen, ...cat.filter(c => !keys.has(c.key))];
      } catch {}
    }
  }
  if (seq !== searchSeq) return;
  ui.sItems = reset ? items : [...ui.sItems, ...items.filter(i => !ui.sItems.some(x => x.key === i.key))];
  ui.sHasNext = hasNext; ui.sMode = mode; ui.sLoading = false;
  drawResults();
}

function drawResults() {
  const box = document.getElementById('s-res'); if (!box) return;
  const head = ui.sMode === 'offline'
    ? `<div class="notice">📴 Mode hors ligne : ${ui.sKind === 'manga' ? 'recherche parmi les mangas déjà consultés' : 'recherche dans le catalogue anime embarqué (' + (ui.catalogCount || '30 000+') + ' titres)'}${ui.sKind === 'manga' ? '. Reconnecte-toi pour chercher dans tout le catalogue manga.' : '.'}</div>`
    : (!ui.sTerm && ui.sItems.length ? `<p class="muted small" style="margin:14px 2px 0">Tendances du moment sur AniList</p>` : '');
  const err = ui.sError ? `<div class="notice">${h(ui.sError)}</div>` : '';
  const rows = ui.sItems.map(m => {
    const inLib = lib.get(m.key);
    const meta = [FMT[m.format] || m.format, m.year, m.total ? `${m.total} ${m.kind === 'manga' ? 'ch.' : 'ép.'}` : '', m.score ? '★ ' + m.score.toFixed(1) : ''].filter(Boolean).join(' · ');
    return `<div class="res" data-key="${h(m.key)}">${coverHtml(m)}
      <div class="info"><div class="t">${h(m.title)}</div>
      ${m.altTitles?.[0] ? `<div class="alt">${h(m.altTitles[0])}</div>` : ''}
      <div class="m">${h(meta)}</div></div>
      ${inLib ? `<span class="in">✓ ${h(stLabel(inLib.status, inLib.kind))}</span>` : `<button class="btn sm primary" data-add aria-label="Ajouter">+</button>`}</div>`;
  }).join('');
  let tail = '';
  if (ui.sLoading) tail = '<div class="spin"></div>';
  else if (!ui.sItems.length) tail = ui.sTerm
    ? `<div class="empty"><div class="big">🤔</div>Aucun résultat pour « ${h(ui.sTerm)} ».<br><br><button class="btn" onclick="document.getElementById('s-manual').click()">✏️ L'ajouter à la main</button></div>`
    : ui.sMode === 'offline' ? `<div class="empty"><div class="big">📴</div>Tape un titre pour chercher hors ligne.</div>` : '';
  else if (ui.sHasNext) tail = `<div style="text-align:center;margin:16px"><button class="btn" id="s-more">Plus de résultats</button></div>`;
  box.innerHTML = head + err + `<div class="results">${rows}</div>` + tail;
}

// ---------------- Fiche détaillée ----------------
async function openSheet(entry) {
  let e = entry;
  const inLib = () => lib.has(e.key);
  const draw = () => {
    const L = inLib() ? lib.get(e.key) : null;
    const meta = [KIND_LBL[e.kind], FMT[e.format] || e.format, e.year, e.total ? `${e.total} ${unit(e.kind, e.total)}` : '', e.volumes ? e.volumes + ' tomes' : '', e.duration && e.kind !== 'manga' ? e.duration + ' min' : ''].filter(Boolean).join(' · ');
    const stars = L ? Array.from({ length: 10 }, (_, i) => `<button data-star="${i + 1}" class="${L.rating >= i + 1 ? 'on' : ''}" aria-label="${i + 1}/10">★</button>`).join('') : '';
    $sheet.innerHTML = `<div class="grab"></div>
      <div class="head">${coverHtml(e)}
        <div style="min-width:0"><h3>${h(e.title)}</h3>
          ${e.altTitles?.length ? `<div class="muted small">${h(e.altTitles.slice(0, 2).join(' · '))}</div>` : ''}
          <div class="muted small" style="margin-top:6px">${h(meta)}</div>
          ${e.score ? `<div class="small" style="margin-top:4px">★ ${e.score.toFixed(1)} <span class="muted">moyenne publique</span></div>` : ''}
          ${e.studios?.length ? `<div class="muted small">${h(e.studios.join(', '))}</div>` : ''}
        </div>
        <button class="close" data-close aria-label="Fermer">✕</button></div>
      <div class="scroll">
      ${!L ? `<div class="lbl">Ajouter à ma bibliothèque</div>
        <div class="status-pick">${STATUSES.map(s => `<button data-add="${s}">${h(stLabel(s, e.kind))}</button>`).join('')}</div>`
      : `<div class="lbl">Statut</div>
        <div class="status-pick">${STATUSES.map(s => `<button data-status="${s}" class="${L.status === s ? 'on st-' + s : ''}">${h(stLabel(s, L.kind))}</button>`).join('')}</div>
        ${L.kind !== 'film' ? `<div class="lbl">Progression (${unit(L.kind)})</div>
        <div class="stepper"><button class="icon-btn" data-step="-1" aria-label="moins">−</button>
          <input class="field" type="number" inputmode="numeric" min="0" id="f-prog" value="${L.progress || 0}">
          <span class="muted">/ ${L.total || '?'}</span>
          <button class="icon-btn" data-step="1" aria-label="plus">+</button></div>
        ${L.kind === 'manga' ? `<div class="lbl">Tomes lus</div><div class="stepper"><input class="field" type="number" inputmode="numeric" min="0" id="f-vol" value="${L.volProgress || 0}"><span class="muted">/ ${L.volumes || '?'}</span></div>` : ''}
        ${!e.total ? `<div class="lbl">Nombre total (${unit(L.kind)})</div><input class="field" style="width:120px" type="number" inputmode="numeric" min="0" id="f-total" value="${L.total || ''}" placeholder="?">` : ''}` : ''}
        <div class="lbl">Ma note ${L.rating ? `<span style="color:var(--text)">${L.rating}/10</span>` : ''}</div>
        <div class="stars">${stars}${L.rating ? '<button data-star="0" class="small" style="font-size:13px;color:var(--muted);margin-left:8px">effacer</button>' : ''}</div>
        <div class="two" style="margin-top:6px">
          <div><div class="lbl">Commencé le</div><input class="field" type="date" id="f-start" value="${h(L.startDate || '')}"></div>
          <div><div class="lbl">Terminé le</div><input class="field" type="date" id="f-end" value="${h(L.endDate || '')}"></div>
        </div>
        <div class="two">
          <div><div class="lbl">${L.kind === 'manga' ? 'Relectures' : 'Revisionnages'}</div><input class="field" type="number" inputmode="numeric" min="0" id="f-rw" value="${L.rewatch || 0}"></div>
          <div><div class="lbl">Favori</div><button class="btn" style="width:100%" data-fav>${L.favorite ? '❤️ Favori' : '🤍 Ajouter'}</button></div>
        </div>
        <div class="lbl">Notes perso</div>
        <textarea class="field" id="f-notes" placeholder="Ton avis, où tu en es, ce que tu as aimé…">${h(L.notes || '')}</textarea>`}
      ${e.genres?.length ? `<div class="lbl">Genres</div><div class="tags">${e.genres.map(g => `<span>${h(g)}</span>`).join('')}</div>` : ''}
      ${e.synopsis ? `<div class="lbl">Synopsis <span style="text-transform:none;letter-spacing:0">(anglais)</span></div><div class="synopsis">${h(e.synopsis)}</div>` : ''}
      <div class="row" style="margin-top:18px">
        ${e.anilistId ? `<a class="btn sm" href="https://anilist.co/${e.key.startsWith('M') ? 'manga' : 'anime'}/${e.anilistId}" target="_blank" rel="noopener">AniList ↗</a>` : ''}
        ${e.malId ? `<a class="btn sm" href="https://myanimelist.net/${e.key.startsWith('M') ? 'manga' : 'anime'}/${e.malId}" target="_blank" rel="noopener">MyAnimeList ↗</a>` : ''}
        <span class="spacer"></span>
        ${L ? `<button class="btn sm danger" data-del>Retirer</button>` : ''}
      </div></div>`;
  };
  draw();
  if (!$sheet.open) $sheet.showModal();
  $sheet.scrollTop = 0;

  // Compléter la fiche avec le synopsis quand on est en ligne
  if (e.anilistId && !e.synopsis && navigator.onLine) {
    detailsAniList(e.anilistId).then(async d => {
      const L = lib.get(e.key);
      const extra = { synopsis: d.synopsis, studios: d.studios, genres: d.genres, score: d.score, volumes: d.volumes, duration: d.duration, altTitles: d.altTitles };
      if (!e.total && d.total) extra.total = d.total;
      if (L) { Object.assign(L, extra); await saveEntry(L, { quiet: true }); e = L; }
      else e = { ...e, ...extra };
      const typing = $sheet.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if ($sheet.open && $sheet.dataset.key === e.key && !typing) {
        const st = $sheet.querySelector('.scroll')?.scrollTop; draw(); const sc = $sheet.querySelector('.scroll'); if (sc) sc.scrollTop = st;
      }
    }).catch(() => {});
  }
  $sheet.dataset.key = e.key;

  const commit = async () => { const L = lib.get(e.key); await saveEntry(L); };
  $sheet.onclick = async ev => {
    if (outside(ev)) { $sheet.close(); return; }
    const t = ev.target.closest('button'); if (!t) return;
    const L = lib.get(e.key);
    if (t.dataset.close !== undefined) $sheet.close();
    else if (t.dataset.add) { e = await addToLibrary(e, t.dataset.add); toast('Ajouté à ta bibliothèque'); draw(); if (route() === 'search') drawResults(); }
    else if (t.dataset.status) {
      L.status = t.dataset.status;
      if (L.status === 'completed') { if (L.total) L.progress = L.total; if (!L.endDate) L.endDate = today(); }
      if (L.status === 'current' && !L.startDate) L.startDate = today();
      await commit(); draw();
    } else if (t.dataset.step) { setProgress(L, (L.progress || 0) + Number(t.dataset.step)); await commit(); draw(); }
    else if (t.dataset.star !== undefined) { L.rating = Number(t.dataset.star); await commit(); draw(); }
    else if (t.dataset.fav !== undefined) { L.favorite = !L.favorite; await commit(); draw(); }
    else if (t.dataset.del !== undefined) {
      if (!confirm(`Retirer « ${L.title} » de ta bibliothèque ?`)) return;
      lib.delete(L.key); await db.del('library', L.key); await db.del('covers', L.key);
      $sheet.close(); toast('Retiré'); render();
    }
  };
  $sheet.onchange = async ev => {
    const L = lib.get(e.key); if (!L) return;
    const id = ev.target.id, v = ev.target.value;
    if (id === 'f-prog') { setProgress(L, v); await commit(); draw(); }
    else if (id === 'f-vol') { L.volProgress = Math.max(0, parseInt(v) || 0); await commit(); }
    else if (id === 'f-total') { L.total = parseInt(v) || null; e.total = L.total; await commit(); draw(); }
    else if (id === 'f-start') { L.startDate = v; await commit(); }
    else if (id === 'f-end') { L.endDate = v; await commit(); }
    else if (id === 'f-rw') { L.rewatch = Math.max(0, parseInt(v) || 0); await commit(); }
  };
  const saveNotes = debounce(L => saveEntry(L, { quiet: true }), 400);
  $sheet.oninput = ev => {
    if (ev.target.id !== 'f-notes') return;
    const L = lib.get(e.key); if (!L) return;
    L.notes = ev.target.value; saveNotes(L);
  };
}
function outside(ev) {
  if (ev.target !== $sheet) return false;
  const r = $sheet.getBoundingClientRect();
  return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
}
$sheet.addEventListener('close', () => { if (route() === 'library') renderLibrary(true); });

function openManual() {
  $sheet.dataset.key = '';
  $sheet.innerHTML = `<div class="grab"></div><div class="head"><h3>Ajouter à la main</h3><button class="close" data-close>✕</button></div>
    <form class="scroll" id="manual">
      <p class="muted small" style="margin-top:0">Pour une œuvre introuvable dans le catalogue.</p>
      <div class="lbl">Type</div>
      <select class="field" name="kind"><option value="anime">Anime</option><option value="manga">Manga</option><option value="film">Film</option></select>
      <div class="lbl">Titre</div><input class="field" name="title" required>
      <div class="two"><div><div class="lbl">Année</div><input class="field" name="year" type="number" inputmode="numeric"></div>
      <div><div class="lbl">Épisodes / chapitres</div><input class="field" name="total" type="number" inputmode="numeric"></div></div>
      <div class="lbl">Image de couverture (lien, optionnel)</div><input class="field" name="cover" type="url" placeholder="https://…">
      <div class="lbl">Statut</div>
      <select class="field" name="status">${STATUSES.map(s => `<option value="${s}">${stLabel(s, 'anime')}</option>`).join('')}</select>
      <button class="btn primary" style="width:100%;margin-top:18px">Ajouter</button>
    </form>`;
  const f = $sheet.querySelector('#manual');
  f.kind.value = ui.sKind; if (ui.sTerm) f.title.value = ui.sTerm;
  $sheet.onclick = ev => { if (outside(ev) || ev.target.closest('[data-close]')) $sheet.close(); };
  $sheet.onchange = null; $sheet.oninput = null;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const kind = f.kind.value;
    const m = { key: 'C-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, title: f.title.value.trim(), altTitles: [], format: kind === 'film' ? 'MOVIE' : 'CUSTOM',
      year: parseInt(f.year.value) || null, total: parseInt(f.total.value) || (kind === 'film' ? 1 : null), cover: f.cover.value.trim(), genres: [] };
    const e = await addToLibrary(m, f.status.value);
    toast('Ajouté'); openSheet(e);
  };
  if (!$sheet.open) $sheet.showModal();
}

// ---------------- Statistiques ----------------
function renderStats() {
  const all = [...lib.values()];
  const by = k => all.filter(e => e.kind === k);
  const done = all.filter(e => e.status === 'completed');
  const eps = by('anime').reduce((s, e) => s + (e.progress || 0) * (1 + (e.rewatch || 0)), 0);
  const animeMin = by('anime').reduce((s, e) => s + (e.progress || 0) * (e.duration || 24) * (1 + (e.rewatch || 0)), 0);
  const films = by('film').filter(e => e.status === 'completed' || e.progress > 0);
  const filmMin = films.reduce((s, e) => s + (e.duration || 100) * (1 + (e.rewatch || 0)), 0);
  const chapters = by('manga').reduce((s, e) => s + (e.progress || 0), 0);
  const rated = all.filter(e => e.rating);
  const avg = rated.length ? (rated.reduce((s, e) => s + e.rating, 0) / rated.length).toFixed(1) : '–';
  const hours = Math.round((animeMin + filmMin) / 60);
  const genres = {};
  done.concat(all.filter(e => e.status === 'current')).forEach(e => (e.genres || []).forEach(g => genres[g] = (genres[g] || 0) + 1));
  const topG = Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxG = topG[0]?.[1] || 1;
  const stCount = STATUSES.map(s => [s, all.filter(e => e.status === s).length]);
  const maxS = Math.max(1, ...stCount.map(x => x[1]));
  const years = {};
  all.forEach(e => { const y = (e.endDate || '').slice(0, 4); if (e.status === 'completed' && y) years[y] = (years[y] || 0) + 1; });
  const ys = Object.entries(years).sort((a, b) => b[0] - a[0]).slice(0, 6);
  const maxY = Math.max(1, ...ys.map(x => x[1]));
  const kpi = (v, k) => `<div class="kpi"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  $main.innerHTML = `<h1>Statistiques</h1>
    <div class="kpis">
      ${kpi(by('anime').length, 'animes')}${kpi(by('manga').length, 'mangas')}${kpi(by('film').length, 'films')}
      ${kpi(done.length, 'terminés')}${kpi(eps.toLocaleString('fr'), 'épisodes vus')}${kpi(chapters.toLocaleString('fr'), 'chapitres lus')}
      ${kpi(hours.toLocaleString('fr') + ' h', 'devant l\'écran (≈ ' + (hours / 24).toFixed(1) + ' jours)')}${kpi(avg, 'note moyenne')}
    </div>
    <h2>Par statut</h2><div class="panel">${stCount.map(([s, n]) => `<div class="hbar"><span>${stLabel(s, 'anime')}</span><span class="b"><i style="width:${100 * n / maxS}%"></i></span><b>${n}</b></div>`).join('')}</div>
    ${topG.length ? `<h2>Genres favoris</h2><div class="panel">${topG.map(([g, n]) => `<div class="hbar"><span>${h(g)}</span><span class="b"><i style="width:${100 * n / maxG}%"></i></span><b>${n}</b></div>`).join('')}</div>` : ''}
    ${ys.length ? `<h2>Terminés par année</h2><div class="panel">${ys.map(([y, n]) => `<div class="hbar"><span>${y}</span><span class="b"><i style="width:${100 * n / maxY}%"></i></span><b>${n}</b></div>`).join('')}</div>` : ''}
    ${!all.length ? '<div class="empty">Ajoute des œuvres pour voir tes statistiques.</div>' : ''}`;
}

// ---------------- Réglages / sauvegarde ----------------
async function renderSettings() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const lastBackup = localStorage.getItem('lastBackup');
  const theme = localStorage.getItem('theme') || 'auto';
  $main.innerHTML = `<h1>Réglages</h1>
    <div class="panel"><b>Sauvegarde et transfert</b>
      <p class="muted small">Tes données sont enregistrées sur cet appareil uniquement. Exporte un fichier pour faire une sauvegarde ou pour transférer ta bibliothèque entre ton iPhone et ton PC (via iCloud Drive, AirDrop, mail…). L'import fusionne : pour chaque œuvre, la version modifiée le plus récemment est gardée.</p>
      <div class="row"><button class="btn primary" id="exp">⬇️ Exporter</button><button class="btn" id="imp">⬆️ Importer</button><input type="file" id="impf" accept=".json,application/json" hidden></div>
      <p class="muted small">${lib.size} œuvres · dernière sauvegarde : ${lastBackup ? new Date(+lastBackup).toLocaleDateString('fr') : 'jamais'}</p></div>
    ${!standalone ? `<div class="panel"><b>📲 Installer l'application</b>
      ${isIOS ? `<p class="small">Dans Safari : touche <b>Partager</b> <svg class="share-ico" viewBox="0 0 24 24"><path d="M12 2l4 4-1.4 1.4L13 5.8V15h-2V5.8L9.4 7.4 8 6zM5 10h3v2H6v8h12v-8h-2v-2h3a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1V11a1 1 0 011-1z"/></svg> puis <b>« Sur l'écran d'accueil »</b>. L'app s'ouvrira alors en plein écran et fonctionnera sans connexion.</p>`
      : `<p class="small">Dans Chrome ou Edge : clique sur l'icône d'installation dans la barre d'adresse (ou menu ⋮ → <b>Installer Mangathèque</b>).</p>`}
      ${deferredInstall ? '<button class="btn primary" id="inst">Installer maintenant</button>' : ''}</div>` : ''}
    <div class="panel"><b>Apparence</b><div class="seg" id="theme" style="margin-top:8px">${[['auto', 'Auto'], ['dark', 'Sombre'], ['light', 'Clair']].map(([k, v]) => `<button data-t="${k}" class="${theme === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <div class="panel"><b>Hors ligne</b>
      <p class="small" id="cat-state">Catalogue anime embarqué : chargement…</p>
      <p class="small muted">Recherche en ligne : AniList (animes, mangas, films). Hors ligne : catalogue anime embarqué + toutes les fiches déjà consultées. Ta bibliothèque et ses couvertures sont toujours disponibles sans connexion.</p>
      <p class="small muted">Stockage utilisé : ${est ? (est.usage / 1048576).toFixed(1) + ' Mo' : '?'}${persisted ? ' · stockage persistant ✓' : ''}</p>
      <button class="btn sm" id="upd">Vérifier les mises à jour</button></div>
    <div class="panel small muted"><b style="color:var(--text)">Sources</b>
      <p>Données en ligne : <a href="https://anilist.co" target="_blank" rel="noopener">AniList</a>. Catalogue hors ligne : <a href="https://github.com/manami-project/anime-offline-database" target="_blank" rel="noopener">anime-offline-database</a> (manami-project), sous licence <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>. Couvertures © leurs ayants droit.</p>
      <p>Mangathèque v${VERSION}</p></div>
    <div class="panel"><b>Zone sensible</b><p class="small muted">Efface toute la bibliothèque de cet appareil.</p><button class="btn danger sm" id="wipe">Tout effacer</button></div>`;
  loadCatalog().then(c => { ui.catalogCount = c.meta.count.toLocaleString('fr'); const el = document.getElementById('cat-state'); if (el) el.textContent = `Catalogue anime embarqué : ✓ ${ui.catalogCount} titres (mis à jour le ${new Date(c.meta.updated).toLocaleDateString('fr')})`; })
    .catch(() => { const el = document.getElementById('cat-state'); if (el) el.textContent = 'Catalogue anime embarqué : pas encore téléchargé (ouvre l\'app une fois avec une connexion).'; });
  $main.querySelector('#exp').onclick = exportData;
  $main.querySelector('#imp').onclick = () => $main.querySelector('#impf').click();
  $main.querySelector('#impf').onchange = ev => ev.target.files[0] && importData(ev.target.files[0]);
  $main.querySelector('#theme').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; localStorage.setItem('theme', b.dataset.t); applyTheme(); renderSettings(); };
  $main.querySelector('#inst')?.addEventListener('click', async () => { deferredInstall.prompt(); deferredInstall = null; });
  $main.querySelector('#upd').onclick = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return toast('Service worker indisponible');
    await reg.update().catch(() => {}); toast(reg.installing || reg.waiting ? 'Mise à jour en cours…' : 'Tu as la dernière version');
  };
  $main.querySelector('#wipe').onclick = async () => {
    if (!confirm('Effacer toute la bibliothèque de cet appareil ? Pense à exporter avant.')) return;
    if (prompt('Tape EFFACER pour confirmer') !== 'EFFACER') return;
    await db.clear('library'); await db.clear('covers'); lib.clear(); coverUrls.clear(); toast('Bibliothèque effacée'); renderSettings();
  };
}

async function exportData() {
  const data = { app: 'mangatheque', version: 1, exportedAt: new Date().toISOString(), items: [...lib.values()] };
  const name = `mangatheque-${today()}.json`;
  const file = new File([JSON.stringify(data, null, 1)], name, { type: 'application/json' });
  localStorage.setItem('lastBackup', Date.now());
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ files: [file], title: 'Sauvegarde Mangathèque' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Sauvegarde exportée');
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    const items = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(items)) throw new Error();
    let added = 0, updated = 0;
    for (const it of items) {
      if (!it?.key || !it.title) continue;
      const cur = lib.get(it.key);
      if (!cur) added++; else if ((it.updatedAt || 0) > (cur.updatedAt || 0)) updated++; else continue;
      lib.set(it.key, it); await db.put('library', it); storeCover(it);
    }
    toast(`Import : ${added} ajoutées, ${updated} mises à jour`);
    renderSettings();
  } catch { toast('Fichier invalide'); }
}

// ---------------- Thème, installation, hors ligne ----------------
const VERSION = '1.0.0';
function applyTheme() {
  const t = localStorage.getItem('theme') || 'auto';
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); deferredInstall = ev; });
function onlineState() {
  document.getElementById('offline-pill').hidden = navigator.onLine;
}
window.addEventListener('online', onlineState);
window.addEventListener('offline', onlineState);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || $sheet.open) return; reloaded = true; location.reload();
  });
}

applyTheme();
onlineState();
await loadLibrary().catch(err => { console.error(err); toast('Stockage local indisponible (navigation privée ?)'); });
render();
// Précharge le catalogue en arrière-plan pour le hors ligne
setTimeout(() => loadCatalog().then(c => ui.catalogCount = c.meta.count.toLocaleString('fr')).catch(() => {}), 1500);

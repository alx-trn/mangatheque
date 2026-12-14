// Synchronisation entre appareils via un Gist secret de l'utilisateur (GitHub).
// Le jeton reste sur l'appareil (localStorage) et n'est envoyé qu'à api.github.com.
const API = 'https://api.github.com';
const FILE = 'mangatheque-sync.json';

export const getToken = () => localStorage.getItem('syncToken') || '';
export const getGist = () => localStorage.getItem('syncGist') || '';
export function forget() { ['syncToken', 'syncGist', 'syncAt', 'syncUser', 'syncSig'].forEach(k => localStorage.removeItem(k)); }

async function gh(path, { method = 'GET', body, token = getToken() } = {}) {
  const r = await fetch(API + path, {
    method, cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) throw new Error('Jeton refusé par GitHub (expiré ou mal copié).');
  if (r.status === 403 || r.status === 404 && method !== 'GET') throw new Error('Le jeton n\'a pas la permission « gist ».');
  if (!r.ok) { const e = new Error('GitHub : erreur ' + r.status); e.status = r.status; throw e; }
  return r.status === 204 ? null : r.json();
}

// Vérifie le jeton et retrouve (ou crée) le Gist de synchronisation
export async function connect(token, initial) {
  const me = await gh('/user', { token });
  let id = '';
  for (let page = 1; page <= 5 && !id; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`, { token });
    id = list.find(g => g.files?.[FILE])?.id || '';
    if (list.length < 100) break;
  }
  if (!id) {
    const g = await gh('/gists', { method: 'POST', token, body: { description: 'Mangathèque · synchronisation (ne pas supprimer)', public: false, files: { [FILE]: { content: JSON.stringify(initial) } } } });
    id = g.id;
  }
  localStorage.setItem('syncToken', token);
  localStorage.setItem('syncGist', id);
  localStorage.setItem('syncUser', me.login || '');
  return { user: me.login, id };
}

export async function pull() {
  const g = await gh('/gists/' + getGist());
  const f = g.files?.[FILE];
  if (!f) return null;
  let text = f.content;
  if (f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
  try { return JSON.parse(text); } catch { return null; }
}

export async function push(data) {
  await gh('/gists/' + getGist(), { method: 'PATCH', body: { files: { [FILE]: { content: JSON.stringify(data) } } } });
  localStorage.setItem('syncAt', Date.now());
}

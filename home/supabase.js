// Student games live in Supabase: a "games" table and a public "games" bucket.
// The key below is the publishable one, which is meant to be in client code.
// Never put a service-role or secret key in this repo.
const SUPABASE_URL = 'https://owxgkopzbmrrdwsptbof.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ZLcl4_ffdL4CamEjWgXqnw__M__yXYl';
const PUBLIC_FILES = `${SUPABASE_URL}/storage/v1/object/public/games/`;

async function request(path, options = {}, timeout = 15000) {
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}${path}`, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        ...options.headers,
      },
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error('The arcade database is not responding.');
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const error = new Error(`The arcade database refused the request (${response.status}).`);
    error.code = detail.code;
    throw error;
  }
  return response;
}

const json = (method, body, prefer) => ({
  method,
  headers: { 'Content-Type': 'application/json', Prefer: prefer },
  body: JSON.stringify(body),
});

const row = (id) => `/rest/v1/games?id=eq.${encodeURIComponent(id)}`;

export async function listGames() {
  const response = await request('/rest/v1/games?select=*&order=created_at.desc');
  const games = await response.json();
  return Array.isArray(games) ? games : [];
}

// Uploads a file and returns its public address.
export async function uploadFile(file, { prefix = '', type }) {
  const name = `${prefix}${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  await request(`/storage/v1/object/games/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body: file,
  }, 120000);
  return PUBLIC_FILES + name;
}

// Best effort: a leftover file is harmless, so failures are ignored.
export async function removeFiles(addresses) {
  for (const address of addresses) {
    if (!address?.startsWith(PUBLIC_FILES)) continue;
    const name = address.slice(PUBLIC_FILES.length);
    await request(`/storage/v1/object/games/${name}`, { method: 'DELETE' }).catch(() => {});
  }
}

// Returns { coverSaved }. If the table has no cover_image column, the game is
// still saved and coverSaved is false.
export async function insertGame(game) {
  const { cover_image: cover, ...record } = game;
  if (!cover) {
    await request('/rest/v1/games', json('POST', record, 'return=minimal'));
    return { coverSaved: true };
  }
  try {
    await request('/rest/v1/games', json('POST', game, 'return=minimal'));
    return { coverSaved: true };
  } catch (error) {
    if (error.code !== 'PGRST204') throw error; // PGRST204: unknown column
    await request('/rest/v1/games', json('POST', record, 'return=minimal'));
    return { coverSaved: false };
  }
}

// Supabase answers "OK" even when its rules blocked the change, so ask for the
// changed rows back and check that there are some.
async function changeRow(id, options) {
  const response = await request(row(id), options);
  const rows = await response.json();
  if (!rows.length) throw new Error('The arcade database did not allow this change.');
}

export const updateGame = (id, changes) => changeRow(id, json('PATCH', changes, 'return=representation'));

export const deleteGame = (id) => changeRow(id, { method: 'DELETE', headers: { Prefer: 'return=representation' } });

export const isStoredFile = (address) => address.startsWith(PUBLIC_FILES);

export async function readStoredFile(address) {
  const response = await request(address.slice(SUPABASE_URL.length), {}, 60000);
  return response.text();
}

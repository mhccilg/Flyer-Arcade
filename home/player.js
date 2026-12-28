// Runs a student game in a full-screen dialog.
import { isStoredFile, readStoredFile } from './supabase.js';

const dialog = document.getElementById('player');
const stage = document.getElementById('player-stage');
const title = document.getElementById('player-title');
const note = document.getElementById('player-note');
let opened = 0;

// Uploaded files run in a sandbox without access to the arcade's own storage.
// Browsers throw when such a page touches localStorage, which would crash many
// games, so give them a stand-in that lasts until the game is closed.
const STORAGE_STAND_IN = `<script>
for (const name of ['localStorage', 'sessionStorage']) {
  try { window[name]; } catch {
    const data = new Map();
    Object.defineProperty(window, name, { value: {
      getItem: (k) => data.has(String(k)) ? data.get(String(k)) : null,
      setItem: (k, v) => { data.set(String(k), String(v)); },
      removeItem: (k) => { data.delete(String(k)); },
      clear: () => data.clear(),
      key: (i) => [...data.keys()][i] ?? null,
      get length() { return data.size; },
    } });
  }
}
</script>`;

// Keep the doctype first, or the game would render in quirks mode.
export function withStorage(html) {
  const doctype = html.match(/^\s*<!doctype[^>]*>/i)?.[0] ?? '';
  return doctype + STORAGE_STAND_IN + html.slice(doctype.length);
}

function makeFrame(game, sandbox) {
  const frame = document.createElement('iframe');
  frame.title = game.title;
  frame.allow = 'fullscreen; autoplay; gamepad';
  frame.setAttribute('sandbox', sandbox);
  return frame;
}

export async function openPlayer(game) {
  opened += 1;
  const ticket = opened;
  title.textContent = game.title;
  note.textContent = 'Loading...';
  stage.replaceChildren();
  dialog.showModal();

  if (game.url && !isStoredFile(game.url)) {
    if (!/^https?:\/\//i.test(game.url)) {
      note.textContent = 'This game has a broken link.';
      return;
    }
    const frame = makeFrame(game, 'allow-scripts allow-same-origin allow-forms allow-pointer-lock');
    frame.src = game.url;
    stage.append(frame);
    note.textContent = '';
    return;
  }

  // Supabase serves uploaded HTML as plain text, so pointing the frame at the
  // file would show its source code. Read it and hand it to the frame instead.
  try {
    const html = game.html || await readStoredFile(game.url ?? '');
    if (ticket !== opened) return;
    const frame = makeFrame(game, 'allow-scripts allow-forms allow-pointer-lock allow-modals');
    frame.srcdoc = withStorage(html);
    stage.append(frame);
    note.textContent = '';
  } catch {
    if (ticket === opened) note.textContent = 'This game could not be loaded. Try again later.';
  }
}

dialog.addEventListener('close', () => {
  opened += 1;
  stage.replaceChildren(); // stops the game and its sound
});
document.getElementById('player-close').addEventListener('click', () => dialog.close());
document.getElementById('player-fullscreen').addEventListener('click', () => {
  const frame = stage.querySelector('iframe');
  (frame?.requestFullscreen ?? frame?.webkitRequestFullscreen)?.call(frame);
});

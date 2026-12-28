import { CATEGORIES, builtInGames } from '../games/registry.js';
import { el } from '../shared/dom.js';
import { exitDevMode, isDevMode, unlockDevMode } from './dev-mode.js';
import { openPlayer } from './player.js';
import { deleteGame, insertGame, listGames, removeFiles, updateGame, uploadFile } from './supabase.js';

const $ = (id) => document.getElementById(id);

let studentGames = [];
let category = 'all';
let tab = 'discover';
let selected = null; // the game being edited or deleted

/* ---------- Messages ---------- */

let toastTimer;
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 6000);
}

/* ---------- Library ---------- */

function cover(game) {
  const box = el('div', { class: 'cover' });
  const image = game.thumbnail || game.cover_image;
  const showMark = () => box.replaceChildren(el('img', { class: 'mark', src: '/assets/block-c.png', alt: '' }));
  if (game.color) box.style.backgroundColor = game.color;
  if (image) box.append(el('img', { src: image, alt: '', loading: 'lazy', onerror: showMark }));
  else showMark();
  return box;
}

function card(game) {
  const label = `Play ${game.title}`;
  const play = game.slug
    ? el('a', { class: 'btn btn-primary', href: `/${game.slug}`, 'aria-label': label }, 'Play')
    : el('button', { type: 'button', class: 'btn btn-primary', 'aria-label': label, onclick: () => openPlayer(game) }, 'Play');

  return el('li', { class: 'card' },
    cover(game),
    el('div', { class: 'card-body' },
      el('h2', {}, game.title),
      el('p', {}, game.description || 'Uploaded by a Chaminade student.'),
      el('div', { class: 'card-foot' }, el('span', { class: 'meta' }, game.category || 'Misc.'), play)),
    isDevMode() && !game.slug && el('div', { class: 'dev-row' },
      el('button', { type: 'button', class: 'btn', 'aria-label': `Edit ${game.title}`, onclick: () => openEdit(game) }, 'Edit'),
      el('button', { type: 'button', class: 'btn', 'aria-label': `Delete ${game.title}`, onclick: () => openDelete(game) }, 'Delete')));
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  const pool = tab === 'my-uploads'
    ? studentGames.filter((game) => game.badge === 'Student Upload')
    : [...builtInGames, ...studentGames];
  const shown = pool.filter((game) => (category === 'all' || game.category === category)
    && `${game.title} ${game.description ?? ''}`.toLowerCase().includes(query));

  $('count').textContent = `${shown.length} ${shown.length === 1 ? 'game' : 'games'}`;
  $('grid').replaceChildren(
    ...shown.map(card),
    el('li', { class: 'card add-card' },
      el('button', { type: 'button', onclick: openUpload },
        el('strong', {}, 'The next one is yours.'),
        'Add a game file or a link.')),
  );
}

async function loadStudentGames() {
  $('retry').disabled = true;
  try {
    studentGames = (await listGames()).map((game) => ({ ...game, title: String(game.title ?? 'Untitled') }));
    $('notice').hidden = true;
  } catch (error) {
    $('notice-text').textContent = `Student games could not be loaded. ${error.message}`;
    $('notice').hidden = false;
  }
  $('retry').disabled = false;
  render();
}

function buildFilters() {
  const buttons = ['all', ...CATEGORIES].map((name) => el('button', {
    type: 'button',
    'aria-pressed': String(name === category),
    onclick: (event) => {
      category = name;
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === event.currentTarget));
      render();
    },
  }, name === 'all' ? 'All games' : name));
  $('filters').append(...buttons);

  for (const id of ['game-category', 'edit-game-category']) {
    $(id).append(...CATEGORIES.map((name) => el('option', { value: name }, name)));
  }
}

const TABS = {
  discover: ['Game Library', 'Published and shared by Chaminade students.'],
  'my-uploads': ['My Uploads', 'Games uploaded by students.'],
};

for (const button of document.querySelectorAll('[data-tab]')) {
  button.addEventListener('click', () => {
    tab = button.dataset.tab;
    for (const other of document.querySelectorAll('[data-tab]')) other.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'true');
    [$('library-title').textContent, $('library-sub').textContent] = TABS[tab];
    render();
  });
}

/* ---------- Dev Mode ---------- */

function renderDevMode() {
  $('dev-toggle').textContent = isDevMode() ? 'Dev Mode (on)' : 'Dev Mode';
  $('dev-form').hidden = isDevMode();
  $('dev-active').hidden = !isDevMode();
}

function showDevBox(open) {
  $('dev-box').hidden = !open;
  $('dev-toggle').setAttribute('aria-expanded', String(open));
}

$('dev-toggle').addEventListener('click', () => {
  showDevBox($('dev-box').hidden);
  if (!$('dev-box').hidden && !isDevMode()) $('dev-pass').focus();
});

$('dev-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const unlocked = await unlockDevMode($('dev-pass').value).catch(() => false);
  $('dev-pass').value = '';
  $('dev-error').textContent = unlocked ? '' : 'Wrong passcode. It is case-sensitive.';
  if (!unlocked) return;
  renderDevMode();
  render();
  $('dev-exit').focus();
});

$('dev-exit').addEventListener('click', () => {
  exitDevMode();
  renderDevMode();
  showDevBox(false);
  render();
  $('dev-toggle').focus();
});

/* ---------- Dialogs ---------- */

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// Runs a save with the button locked, and shows any failure in the dialog.
async function withButton(button, busyText, errorBox, work) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  errorBox.textContent = '';
  try {
    await work();
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/* ---------- Upload ---------- */

function setMethod(method) {
  const html = method === 'html';
  $('method-html').hidden = !html;
  $('method-url').hidden = html;
  $('game-file').required = html;
  $('game-url').required = !html;
}

function openUpload() {
  $('upload-error').textContent = '';
  $('upload-dialog').showModal();
}

$('add-game').addEventListener('click', openUpload);
$('upload-form').addEventListener('change', (event) => {
  if (event.target.name === 'method') setMethod(event.target.value);
});

$('upload-form').addEventListener('submit', (event) => {
  event.preventDefault();
  withButton($('upload-submit'), 'Adding...', $('upload-error'), async () => {
    const byFile = $('method-url').hidden;
    const coverFile = $('game-cover').files[0];
    const game = {
      id: String(Date.now()),
      title: $('game-title').value.trim(),
      category: $('game-category').value,
      badge: 'Student Upload',
      color: 'var(--crimson)',
      url: '',
      cover_image: '',
    };
    if (!game.title) throw new Error('Give the game a title.');

    const uploaded = [];
    let saved;
    try {
      if (coverFile) {
        game.cover_image = await uploadFile(coverFile, { prefix: 'cover-', type: coverFile.type || 'image/png' });
        uploaded.push(game.cover_image);
      }
      if (byFile) {
        game.url = await uploadFile($('game-file').files[0], { type: 'text/html' });
        uploaded.push(game.url);
      } else {
        game.url = $('game-url').value.trim();
      }
      saved = await insertGame(game);
    } catch (error) {
      removeFiles(uploaded);
      throw new Error(`${error.message} The game was not added.`, { cause: error });
    }

    studentGames.unshift(game);
    $('upload-dialog').close();
    $('upload-form').reset();
    setMethod('html');
    render();
    toast(saved.coverSaved
      ? `${game.title} is in the arcade.`
      : `${game.title} is in the arcade, but the cover photo could not be saved.`);
  });
});

/* ---------- Edit and delete ---------- */

function openEdit(game) {
  selected = game;
  $('edit-error').textContent = '';
  $('edit-game-title').value = game.title;
  $('edit-game-category').value = CATEGORIES.includes(game.category) ? game.category : 'Misc.';
  $('edit-dialog').showModal();
}

$('edit-form').addEventListener('submit', (event) => {
  event.preventDefault();
  withButton($('edit-submit'), 'Saving...', $('edit-error'), async () => {
    const changes = { title: $('edit-game-title').value.trim(), category: $('edit-game-category').value };
    if (!changes.title) throw new Error('Give the game a title.');
    await updateGame(selected.id, changes);
    Object.assign(selected, changes);
    $('edit-dialog').close();
    render();
    toast('Changes saved.');
  });
});

function openDelete(game) {
  selected = game;
  $('delete-error').textContent = '';
  $('delete-name').textContent = game.title;
  $('delete-dialog').showModal();
}

$('delete-confirm').addEventListener('click', () => {
  withButton($('delete-confirm'), 'Deleting...', $('delete-error'), async () => {
    const game = selected;
    await deleteGame(game.id);
    studentGames = studentGames.filter((other) => other !== game);
    $('delete-dialog').close();
    render();
    toast(`${game.title} was deleted.`);
    removeFiles([game.url, game.cover_image]);
  });
});

/* ---------- Start ---------- */

$('search').addEventListener('input', render);
$('retry').addEventListener('click', loadStudentGames);
buildFilters();
renderDevMode();
render();
loadStudentGames();

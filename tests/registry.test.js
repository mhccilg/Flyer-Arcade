import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATEGORIES, builtInGames } from '../games/registry.js';

const path = (name) => new URL(`..${name}`, import.meta.url);

test('slugs are unique', () => {
  const slugs = builtInGames.map((game) => game.slug);
  assert.equal(new Set(slugs).size, slugs.length);
});

for (const game of builtInGames) {
  test(`${game.slug} is registered correctly`, () => {
    assert.match(game.slug, /^[a-z0-9-]+$/);
    assert.ok(game.title);
    assert.ok(game.description);
    assert.ok(CATEGORIES.includes(game.category), 'unknown category');
    assert.ok(existsSync(path(game.thumbnail)), 'missing thumbnail');
    assert.ok(!existsSync(path(`/${game.slug}`)), 'a top-level file or folder hides this address');

    // Pages are served at /<slug>, so relative links would break.
    const html = readFileSync(path(`/games/${game.slug}/index.html`), 'utf8');
    for (const [, link] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.match(link, /^(\/|#|https:)/, `use an absolute path instead of ${link}`);
    }
    assert.match(html, /shared\/header\.js/);
  });
}

# Chaminade Arcade

Games made and shared by Chaminade students. The site is plain HTML, CSS and JavaScript with no build step. Vercel serves the files as they are.

## Run it locally

You need Node 20.19 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. Double-clicking `index.html` does not work, because browsers block JavaScript modules on `file://` pages.

## Check your changes

```
npm run check
```

This runs the linter and the tests. `npm test` and `npm run lint` run them separately.

## Layout

| Path | What it is |
| --- | --- |
| `index.html`, `home/` | Home page: game library, uploads, Dev Mode |
| `games/registry.js` | The list of built-in games and the categories |
| `games/<slug>/` | One folder per built-in game |
| `shared/` | Styles and header used by every page |
| `assets/` | Block C and fonts |
| `404.html`, `vercel.json` | Not-found page and routes |
| `tests/`, `scripts/` | Tests and the local server. Not deployed |

Do not replace `index.html` with an older single-file copy of the arcade. That would remove the built-in games.

## How to add a new game

For a game that lives in this repo:

1. Create `games/<slug>/index.html`. Use lowercase letters, numbers and hyphens for the slug, for example `connect-four`.
2. Start from this page. Links must begin with `/`, because the game is served at `/<slug>`.

   ```html
   <!DOCTYPE html>
   <html lang="en">
   <head>
     <meta charset="UTF-8">
     <meta name="viewport" content="width=device-width, initial-scale=1">
     <title>Connect Four | Chaminade Arcade</title>
     <link rel="icon" type="image/png" href="/assets/block-c.png">
     <link rel="stylesheet" href="/shared/arcade.css">
     <link rel="stylesheet" href="/games/connect-four/style.css">
     <script type="module" src="/shared/header.js"></script>
     <script type="module" src="/games/connect-four/main.js"></script>
   </head>
   <body>
     <header class="site-bar" data-back></header>
     <main>
       <h1>Connect Four</h1>
     </main>
   </body>
   </html>
   ```

   `header.js` fills in the logo and the Back to arcade button.

3. Add a thumbnail to the folder, about 640 by 360 pixels.
4. Add one entry to `games/registry.js`:

   ```js
   {
     slug: 'connect-four',
     title: 'Connect Four',
     description: 'Line up four before your opponent does.',
     category: 'Puzzle',
     thumbnail: '/games/connect-four/thumbnail.webp',
   },
   ```

5. Run `npm run check`. It catches a missing thumbnail, a wrong category and relative links.

Put the rules in their own file, separate from the page code, so they can be tested. `games/blackjack/engine.js` and `tests/blackjack-engine.test.js` show how.

Students can also use Add a game on the home page to upload one HTML file or share a link. That needs no code change.

## Student uploads

Uploads are stored in Supabase, in a `games` table and a public `games` storage bucket. `home/supabase.js` holds the address and the publishable key. Never commit a secret or service-role key.

Uploaded files run in a sandbox. They cannot read the arcade's saved data, and their own saves last only until the game is closed.

## Dev Mode

Dev Mode shows Edit and Delete on student games. The passcode is checked in the browser, so it is not real security. Protecting the data needs Supabase Auth and row level security rules.

To change the passcode, put the SHA-256 hash of the new one in `home/dev-mode.js`. Use a long passcode, because this repo is public and a short one can be guessed from its hash.

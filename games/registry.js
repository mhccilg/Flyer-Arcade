// Every built-in game is listed here. To add one, create games/<slug>/ and
// add an entry below. The page is then served at /<slug>.
// See "How to add a new game" in README.md.

export const CATEGORIES = ['Sports', 'Progression', 'Puzzle', 'Misc.'];

export const builtInGames = [
  {
    slug: 'blackjack',
    title: 'Blackjack',
    description: 'Beat the dealer to 21. Split, double and surrender with 1,000 play chips.',
    category: 'Misc.',
    thumbnail: '/games/blackjack/thumbnail.webp',
  },
];

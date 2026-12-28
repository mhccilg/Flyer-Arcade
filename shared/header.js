// Shared page header.
//
//   <header class="site-bar" data-back></header>
//   <script type="module" src="/shared/header.js"></script>
//
// Adds the school mark on the left. With data-back it also adds the
// "Back to arcade" button. Anything already inside the header stays.
import { el } from './dom.js';

const bar = document.querySelector('.site-bar');

bar.prepend(
  el('a', { class: 'brand', href: '/' },
    el('img', { src: '/assets/block-c.png', alt: '', width: 40, height: 40 }),
    el('span', {},
      el('span', { class: 'brand-name' }, 'Chaminade Arcade'),
      el('span', { class: 'brand-school' }, 'Chaminade High School'))),
);

if ('back' in bar.dataset) {
  bar.append(el('a', { class: 'btn', href: '/' }, 'Back to arcade'));
}

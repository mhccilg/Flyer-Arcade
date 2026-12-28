// Blackjack table: draws the state from engine.js and animates its events.
// All rules live in engine.js. Nothing here decides who wins.
import { el } from '../../shared/dom.js';
import {
  RULES, act, addToStats, dealRound, handValue, isBlackjack, isBroke, isValidBet,
  legalActions, newGame, newStats, resetChips, restoreGame, restoreStats,
} from './engine.js';
import { playSound, setMuted, unlockSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'flyer_blackjack';
const KEYS = { h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender' };
const SUIT_PATHS = {
  spades: 'M50 4C40 26 8 40 8 64c0 14 11 22 22 22 6 0 12-3 16-8-1 8-4 13-9 18h26c-5-5-8-10-9-18 4 5 10 8 16 8 11 0 22-8 22-22C92 40 60 26 50 4Z',
  hearts: 'M50 94C40 78 6 58 6 32 6 17 17 7 29 7c9 0 17 5 21 14C54 12 62 7 71 7c12 0 23 10 23 25 0 26-34 46-44 62Z',
  diamonds: 'M50 3C60 22 72 38 86 50 72 62 60 78 50 97 40 78 28 62 14 50 28 38 40 22 50 3Z',
  clubs: 'M50 5a21 21 0 0 0-17 33 21 21 0 1 0 13 36c-1 9-4 16-10 22h28c-6-6-9-13-10-22a21 21 0 1 0 13-36A21 21 0 0 0 50 5Z',
};

const chips = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const signed = (n) => `${n > 0 ? '+' : '\u2212'}${chips(Math.abs(n))}`;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/* ---------- Saved progress ---------- */

function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { /* missing, broken or blocked */ }
  return {
    game: restoreGame(saved?.game) ?? newGame(),
    stats: saved ? restoreStats(saved.stats) : newStats(),
    bet: Number.isInteger(saved?.bet) ? saved.bet : 25,
    muted: saved?.muted === true,
  };
}

function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ game, stats, bet, muted })); } catch { /* blocked or full */ }
}

let { game, stats, bet, muted } = load();
let busy = false; // true while cards are moving: all input is ignored

/* ---------- Cards ---------- */

function suitIcon(suit, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', `suit ${className}`);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', SUIT_PATHS[suit]);
  svg.append(path);
  return svg;
}

// A face-down card has no face in the page, so it cannot be peeked at.
function cardFace(card) {
  const red = card.suit === 'hearts' || card.suit === 'diamonds';
  const court = 'JQK'.includes(card.rank);
  return el('div', { class: `face${red ? ' red' : ''}` },
    el('div', { class: 'corner' }, card.rank, suitIcon(card.suit)),
    court ? el('div', { class: 'court' }, card.rank) : suitIcon(card.suit, 'pip'));
}

function cardElement(card, faceDown) {
  const label = faceDown ? 'Face-down card' : `${card.rank} of ${card.suit}`;
  return el('div', { class: `card${faceDown ? ' down' : ''}`, role: 'img', 'aria-label': label },
    el('div', { class: 'card-inner' }, faceDown ? null : cardFace(card), el('div', { class: 'back' })));
}

// Side by side for two cards, overlapping after that, tighter when space runs out.
function arrange(row) {
  const cards = [...row.children];
  if (!cards.length) return;
  const width = cards[0].offsetWidth;
  const ideal = cards.length > 2 ? width * 0.52 : width + 8;
  const step = Math.min(ideal, (row.clientWidth - width) / Math.max(1, cards.length - 1));
  cards.forEach((card, i) => { card.style.marginLeft = i ? `${step - width}px` : '0'; });
}

const arrangeAll = () => document.querySelectorAll('.cards').forEach(arrange);

async function animate(node, frames, duration, easing = 'cubic-bezier(.2,.7,.3,1)') {
  if (reducedMotion.matches || !node.animate) return;
  const animation = node.animate(frames, { duration, easing });
  // The timeout keeps the game moving if the tab is hidden mid-animation.
  await Promise.race([animation.finished.catch(() => {}), wait(duration + 250)]);
  animation.cancel();
}

async function dealCard(row, card, faceDown) {
  const node = cardElement(card, faceDown);
  row.append(node);
  arrange(row);
  playSound('card');
  if (reducedMotion.matches) { await wait(90); return; }

  const from = $('shoe').getBoundingClientRect();
  const to = node.getBoundingClientRect();
  const move = animate(node, [
    { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) rotate(14deg)` },
    { transform: 'none' },
  ], 300);
  if (!faceDown) {
    animate(node.firstChild, [
      { transform: 'rotateY(180deg)' }, { transform: 'rotateY(180deg)', offset: 0.35 }, { transform: 'rotateY(0)' },
    ], 340);
  }
  await move;
}

async function revealHole(card) {
  const node = $('dealer-cards').querySelector('.down');
  if (!node) return;
  const inner = node.firstChild;
  inner.prepend(cardFace(card));
  node.setAttribute('aria-label', `${card.rank} of ${card.suit}`);
  playSound('card');
  node.classList.remove('down');
  await animate(inner, [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0)' }], 360, 'ease-in-out');
}

/* ---------- Drawing the state ---------- */

function totalText(cards) {
  if (!cards.length) return '';
  const { total, soft } = handValue(cards);
  return soft && total < 21 ? `${total - 10} or ${total}` : String(total);
}

const RESULTS = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust', surrender: 'Surrender' };

function setLabel(handNode, cards, stake, hand) {
  const natural = hand?.result === 'blackjack' || (hand && !hand.fromSplit && isBlackjack(cards));
  handNode.querySelector('.total').textContent = natural ? 'Blackjack' : totalText(cards);
  handNode.querySelector('.stake').textContent = `Bet ${chips(stake)}`;
  const result = handNode.querySelector('.hand-result');
  result.textContent = '';
  if (!hand?.result) return;
  const change = hand.payout - hand.bet;
  const name = hand.result === 'blackjack' ? 'Win' : RESULTS[hand.result];
  result.textContent = change ? `${name} ${signed(change)}` : name;
}

function handElement(cards = []) {
  return el('div', { class: 'hand' },
    el('div', { class: 'cards' }, ...cards.map((card) => cardElement(card, false))),
    el('div', { class: 'hand-label' },
      el('span', { class: 'total' }), el('span', { class: 'stake' }), el('span', { class: 'hand-result' })));
}

function markTurn(index) {
  const box = $('hands');
  box.dataset.count = box.children.length;
  box.toggleAttribute('data-turn', index >= 0);
  [...box.children].forEach((node, i) => node.classList.toggle('active', i === index));
}

function setMessage(text, tone) {
  if ($('message').textContent !== text) $('message').textContent = text;
  if (tone) $('message').dataset.tone = tone;
  else delete $('message').dataset.tone;
}

function resultMessage({ hands, dealer, summary, insurance }) {
  const parts = [];
  const [first] = hands;
  if (summary.dealerBlackjack) parts.push('Dealer has blackjack.');
  else if (hands.length === 1 && first.result === 'blackjack') parts.push('Blackjack.');
  else if (hands.length === 1 && first.result === 'bust') parts.push('Bust.');
  else if (first.result === 'surrender') parts.push('You surrendered.');
  else if (summary.dealerBust) parts.push('Dealer busts.');
  else if (hands.some((hand) => hand.result !== 'bust')) parts.push(`Dealer has ${handValue(dealer).total}.`);
  else parts.push('Every hand bust.');

  if (insurance) parts.push(summary.insuranceNet > 0 ? `Insurance pays ${chips(summary.insuranceNet)}.` : 'Insurance lost.');

  if (summary.net > 0) parts.push(`You win ${chips(summary.net)}.`);
  else if (summary.net < 0) parts.push(`You lose ${chips(-summary.net)}.`);
  else if (hands.length === 1 && first.result === 'push') parts.push('Push, your bet comes back.');
  else parts.push('You break even.');
  return parts.join(' ');
}

function currentMessage() {
  if (game.phase === 'done') {
    const tone = game.summary.net > 0 ? 'win' : game.summary.net < 0 ? 'lose' : 'push';
    return [resultMessage(game) + (isBroke(game) ? ' You are out of chips.' : ''), tone];
  }
  if (game.phase === 'insurance') return [`Dealer shows an ace. Insure for ${chips(game.bet / 2)}?`];
  if (game.phase === 'player') {
    return [game.hands.length > 1 ? `Your move on hand ${game.active + 1} of ${game.hands.length}.` : 'Your move.'];
  }
  return ['Place your bet, then deal.'];
}

function drawTable() {
  $('dealer-cards').replaceChildren(...game.dealer.map((card, i) => cardElement(card, i === 1 && game.holeHidden)));
  $('hands').replaceChildren(...game.hands.map((hand) => handElement(hand.cards)));
  markTurn(game.phase === 'player' ? game.active : -1);
  arrangeAll();
}

function drawLabels() {
  $('dealer-total').textContent = game.dealer.length && !game.holeHidden && isBlackjack(game.dealer)
    ? 'Blackjack'
    : totalText(game.holeHidden ? game.dealer.slice(0, 1) : game.dealer);
  game.hands.forEach((hand, i) => setLabel($('hands').children[i], hand.cards, hand.bet, hand));
}

function drawStats() {
  $('stat-hands').textContent = chips(stats.hands);
  $('stat-wins').textContent = chips(stats.wins);
  $('stat-losses').textContent = chips(stats.losses);
  $('stat-biggest').textContent = chips(stats.biggestWin);
}

function drawControls() {
  const betting = game.phase === 'betting' || game.phase === 'done';
  const broke = isBroke(game);
  const legal = legalActions(game);

  $('bet-controls').hidden = !betting || broke;
  $('broke-controls').hidden = !broke;
  $('play-controls').hidden = game.phase !== 'player';
  $('insurance-controls').hidden = game.phase !== 'insurance';

  for (const button of document.querySelectorAll('[data-action]')) {
    button.disabled = busy || !legal[button.dataset.action];
  }
  for (const button of document.querySelectorAll('[data-chip]')) {
    button.disabled = busy || !isValidBet(game, bet + Number(button.dataset.chip));
  }
  $('clear').disabled = busy || bet === 0;
  $('deal').disabled = busy || !isValidBet(game, bet);
  $('reset').disabled = busy;
  $('insure').textContent = `Insure for ${chips(game.bet / 2)}`;
}

function drawMoney(balance = game.balance) {
  const betting = game.phase === 'betting' || game.phase === 'done';
  const staked = game.hands.reduce((sum, hand) => sum + hand.bet, 0) + game.insurance;
  $('balance').textContent = chips(balance);
  $('bet').textContent = chips(betting ? bet : staked);
}

function drawAll() {
  drawLabels();
  drawStats();
  drawControls();
  drawMoney();
  setMessage(...currentMessage());
}

/* ---------- Playing back events ---------- */

function describe() {
  const mine = game.hands[Math.max(game.active, 0)];
  if (!mine) return '';
  const list = (cards) => cards.map((card) => card.rank).join(', ');
  const dealer = game.holeHidden ? game.dealer.slice(0, 1) : game.dealer;
  return `Your cards: ${list(mine.cards)}. Total ${totalText(mine.cards)}. Dealer: ${list(dealer)}.`;
}

// `before` is the state on screen when the events start. The cards are tracked
// one by one so the totals keep up with the animation.
async function playEvents(events, before) {
  const dealer = before.dealer.slice();
  const shown = before.hands.map((hand, i) => ({ node: $('hands').children[i], cards: hand.cards.slice() }));

  for (const event of events) {
    if (event.type === 'shuffle') {
      setMessage('Shuffling the shoe.');
      playSound('shuffle');
      await wait(600);
      setMessage('');
    } else if (event.type === 'turn') {
      markTurn(event.hand);
    } else if (event.type === 'split') {
      const from = shown[event.hand];
      const moved = from.node.querySelector('.cards').lastChild;
      const start = moved.getBoundingClientRect();
      const node = handElement();
      node.querySelector('.cards').append(moved);
      from.node.after(node);
      const fresh = { node, cards: [from.cards.pop()] };
      shown.splice(event.hand + 1, 0, fresh);
      markTurn(event.hand);
      arrangeAll();
      for (const hand of [from, fresh]) setLabel(hand.node, hand.cards, game.hands[event.hand].bet);
      const end = moved.getBoundingClientRect();
      playSound('chip');
      await animate(moved, [
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` }, { transform: 'none' },
      ], 260);
    } else if (event.type === 'reveal') {
      markTurn(-1);
      await revealHole(game.dealer[1]);
      $('dealer-total').textContent = totalText(dealer);
      await wait(200);
    } else if (event.type === 'card' && event.to === 'dealer') {
      dealer.push(event.card);
      await dealCard($('dealer-cards'), event.card, event.faceDown);
      $('dealer-total').textContent = totalText(game.holeHidden || dealer.length < 3 ? dealer.slice(0, 1) : dealer);
      if (dealer.length > 2) await wait(220);
    } else if (event.type === 'card') {
      const hand = shown[event.hand];
      hand.cards.push(event.card);
      await dealCard(hand.node.querySelector('.cards'), event.card, false);
      setLabel(hand.node, hand.cards, game.hands[event.hand].bet);
    }
  }
}

// Every move goes through here. State is saved before anything animates, so a
// refresh in the middle of a hand picks up where it was and never changes it.
async function run({ state, events }, before, balanceDuring) {
  busy = true;
  game = state;
  const finished = game.phase === 'done';
  if (finished) {
    stats = addToStats(stats, game);
    bet = Math.min(bet, Math.floor(game.balance / RULES.betStep) * RULES.betStep);
  }
  save();

  const hadFocus = $('rail').contains(document.activeElement);
  if (hadFocus) $('rail').focus({ preventScroll: true });
  for (const button of $('rail').querySelectorAll('button')) button.disabled = true;
  $('balance').textContent = chips(balanceDuring);
  setMessage('');

  try {
    await playEvents(events, before);
  } catch (error) {
    // The state is already right, so draw it plainly rather than get stuck.
    console.error(error);
    drawTable();
  }

  markTurn(game.phase === 'player' ? game.active : -1);
  if (finished) {
    playSound(game.summary.net > 0 ? 'win' : game.summary.net < 0 ? 'lose' : 'push');
    drawAll();
    await wait(300); // so a double click on the last move cannot start a new round
  }
  busy = false;
  drawAll();
  $('narrator').textContent = describe();
  if (hadFocus && finished) (isBroke(game) ? $('reset') : $('deal')).focus({ preventScroll: true });
}

/* ---------- Input ---------- */

function deal() {
  if (busy || !isValidBet(game, bet)) return;
  $('dealer-cards').replaceChildren();
  $('dealer-total').textContent = '';
  $('hands').replaceChildren(handElement());
  markTurn(-1);
  run(dealRound(game, bet), { dealer: [], hands: [{ cards: [] }] }, game.balance - bet);
}

function move(action) {
  if (busy || !legalActions(game)[action]) return;
  const handBet = game.hands[game.active]?.bet;
  const stake = { double: handBet, split: handBet, insure: game.bet / 2 }[action] ?? 0;
  if (stake) playSound('chip');
  run(act(game, action), game, game.balance - stake);
}

function changeBet(next) {
  if (busy) return;
  bet = next;
  playSound('chip');
  save();
  drawControls();
  drawMoney();
}

document.addEventListener('pointerdown', unlockSound);
document.addEventListener('keydown', unlockSound);

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => move(button.dataset.action));
}
for (const button of document.querySelectorAll('[data-chip]')) {
  button.addEventListener('click', (event) => {
    const next = bet + Number(button.dataset.chip);
    if (!isValidBet(game, next)) return;
    changeBet(next);
    // After a mouse or touch click, Enter should deal, not add another chip.
    if (event.detail > 0) $('deal').focus({ preventScroll: true });
  });
}
$('clear').addEventListener('click', () => {
  changeBet(0);
  $('rail').focus({ preventScroll: true });
});
$('deal').addEventListener('click', deal);
$('reset').addEventListener('click', () => {
  if (busy || !isBroke(game)) return;
  game = resetChips(game);
  bet = 25;
  save();
  drawTable();
  drawAll();
  $('deal').focus({ preventScroll: true });
});

document.addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || $('help-dialog').open) return;
  if (event.key === 'Enter') {
    // A focused button or link keeps its normal Enter behavior.
    if (!event.target.closest('button, a')) deal();
    return;
  }
  const action = KEYS[event.key.toLowerCase()];
  if (action) move(action);
});

function drawMute() {
  setMuted(muted);
  $('mute').textContent = muted ? 'Sound off' : 'Sound on';
}
$('mute').addEventListener('click', () => {
  muted = !muted;
  save();
  drawMute();
});

$('help').addEventListener('click', () => $('help-dialog').showModal());
$('help-close').addEventListener('click', () => $('help-dialog').close());
addEventListener('resize', arrangeAll);

/* ---------- Start ---------- */

if (bet > game.balance) bet = Math.floor(game.balance / RULES.betStep) * RULES.betStep;
if (!Number.isInteger(bet) || bet < 0 || bet > RULES.maxBet || bet % RULES.betStep) bet = 0;
drawMute();
drawTable();
drawAll();

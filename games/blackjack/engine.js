// Blackjack rules. Pure logic: no DOM, no storage, no timers.
//
// Every function takes a state and returns a new one, so the UI can never
// change the rules and the tests can set up any situation directly.
//
//   newGame()                -> state
//   dealRound(state, bet)    -> { state, events }
//   act(state, action)       -> { state, events }
//
// `events` lists what happened, in order, so the UI can animate it.

export const RULES = Object.freeze({
  decks: 6,
  penetration: 0.75,
  startingChips: 1000,
  minBet: 5,
  maxBet: 500,
  betStep: 5,
  maxHands: 4,
});

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const ACTIONS = ['hit', 'stand', 'double', 'split', 'surrender', 'insure', 'decline'];

/* ---------- Shoe ---------- */

// Uniform integer in [0, max). Rejection sampling avoids modulo bias.
export function randomInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

export function buildShoe(decks = RULES.decks) {
  const shoe = [];
  for (let d = 0; d < decks; d += 1) {
    for (const suit of SUITS) {
      for (const rank of RANKS) shoe.push({ rank, suit });
    }
  }
  return shoe;
}

// Fisher-Yates. Returns a new array.
export function shuffle(cards, rand = randomInt) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = rand(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function needsShuffle(state) {
  return state.dealt >= Math.floor(state.shoe.length * RULES.penetration);
}

/* ---------- Hand values ---------- */

export function cardValue(card) {
  if (card.rank === 'A') return 11;
  if (card.rank === 'J' || card.rank === 'Q' || card.rank === 'K') return 10;
  return Number(card.rank);
}

// `soft` is true while an ace still counts as 11.
export function handValue(cards) {
  let total = 0;
  let highAces = 0;
  for (const card of cards) {
    total += cardValue(card);
    if (card.rank === 'A') highAces += 1;
  }
  while (total > 21 && highAces > 0) {
    total -= 10;
    highAces -= 1;
  }
  return { total, soft: highAces > 0 };
}

export function isBust(cards) {
  return handValue(cards).total > 21;
}

// Two cards totalling 21. Callers rule out split hands (see isNatural).
export function isBlackjack(cards) {
  return cards.length === 2 && handValue(cards).total === 21;
}

function isNatural(hand) {
  return !hand.fromSplit && isBlackjack(hand.cards);
}

// Stands on every 17, soft 17 included.
export function dealerShouldHit(cards) {
  return handValue(cards).total < 17;
}

/* ---------- State ---------- */

export function newGame({ shoe, balance = RULES.startingChips } = {}) {
  return {
    phase: 'betting', // betting | insurance | player | done
    balance,
    bet: 0,
    shoe: shoe ?? shuffle(buildShoe()),
    dealt: 0,
    dealer: [],
    holeHidden: false,
    hands: [],
    active: 0,
    insurance: 0,
    summary: null,
  };
}

function newHand(cards, bet, extra = {}) {
  return {
    cards,
    bet,
    fromSplit: false,
    splitAces: false,
    doubled: false,
    done: false,
    surrendered: false,
    result: null, // blackjack | win | push | lose | bust | surrender
    payout: 0, // chips handed back, stake included
    ...extra,
  };
}

const between = (state) => state.phase === 'betting' || state.phase === 'done';

export function isValidBet(state, bet) {
  return Number.isInteger(bet)
    && bet >= RULES.minBet
    && bet <= RULES.maxBet
    && bet % RULES.betStep === 0
    && bet <= state.balance;
}

export function isBroke(state) {
  return between(state) && state.balance < RULES.minBet;
}

export function resetChips(state) {
  if (!isBroke(state)) throw new Error('Chips can only be reset when you are out of them.');
  return {
    ...newGame({ shoe: state.shoe }),
    dealt: state.dealt,
  };
}

// Which actions are allowed right now.
export function legalActions(state) {
  const legal = Object.fromEntries(ACTIONS.map((name) => [name, false]));

  if (state.phase === 'insurance') {
    legal.insure = state.balance >= state.bet / 2;
    legal.decline = true;
    return legal;
  }
  if (state.phase !== 'player') return legal;

  const hand = state.hands[state.active];
  const firstTwo = hand.cards.length === 2;
  const canMatchBet = state.balance >= hand.bet;

  legal.hit = true;
  legal.stand = true;
  legal.double = firstTwo && canMatchBet;
  legal.split = firstTwo
    && canMatchBet
    && state.hands.length < RULES.maxHands
    && cardValue(hand.cards[0]) === cardValue(hand.cards[1]);
  legal.surrender = firstTwo && !hand.fromSplit;
  return legal;
}

/* ---------- Playing a round ---------- */

function drawInto(state, events, to, handIndex, faceDown = false) {
  const card = state.shoe[state.dealt];
  state.dealt += 1;
  if (to === 'dealer') state.dealer.push(card);
  else state.hands[handIndex].cards.push(card);
  events.push({ type: 'card', to, hand: handIndex, card, faceDown });
}

export function dealRound(previous, bet, rand = randomInt) {
  if (!between(previous)) throw new Error('Finish this round first.');
  if (!isValidBet(previous, bet)) throw new Error(`Invalid bet: ${bet}`);

  const events = [];
  const state = structuredClone(previous);
  if (needsShuffle(state)) {
    state.shoe = shuffle(state.shoe, rand);
    state.dealt = 0;
    events.push({ type: 'shuffle' });
  }

  state.balance -= bet;
  state.bet = bet;
  state.dealer = [];
  state.holeHidden = true;
  state.hands = [newHand([], bet)];
  state.active = 0;
  state.insurance = 0;
  state.summary = null;

  drawInto(state, events, 'player', 0);
  drawInto(state, events, 'dealer', 0);
  drawInto(state, events, 'player', 0);
  drawInto(state, events, 'dealer', 0, true);

  if (state.dealer[0].rank === 'A') state.phase = 'insurance';
  else afterPeek(state, events);

  return { state, events };
}

// The dealer checks the hole card under an ace or a ten before anyone acts.
function afterPeek(state, events) {
  if (isBlackjack(state.dealer) || isNatural(state.hands[0])) {
    settle(state, events);
    return;
  }
  state.phase = 'player';
}

export function act(previous, action) {
  if (!legalActions(previous)[action]) throw new Error(`"${action}" is not allowed now.`);

  const events = [];
  const state = structuredClone(previous);
  const hand = state.hands[state.active];

  switch (action) {
    case 'insure':
      state.insurance = state.bet / 2;
      state.balance -= state.insurance;
      afterPeek(state, events);
      return { state, events };

    case 'decline':
      afterPeek(state, events);
      return { state, events };

    case 'hit':
      drawInto(state, events, 'player', state.active);
      hand.done = handValue(hand.cards).total >= 21;
      break;

    case 'stand':
      hand.done = true;
      break;

    case 'double':
      state.balance -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      drawInto(state, events, 'player', state.active);
      hand.done = true;
      break;

    case 'surrender':
      hand.surrendered = true;
      hand.done = true;
      break;

    case 'split': {
      const [first, second] = hand.cards;
      const extra = { fromSplit: true, splitAces: first.rank === 'A' };
      state.balance -= hand.bet;
      state.hands.splice(
        state.active,
        1,
        newHand([first], hand.bet, extra),
        newHand([second], hand.bet, extra),
      );
      events.push({ type: 'split', hand: state.active });
      break;
    }

    default:
      throw new Error(`Unknown action: ${action}`);
  }

  advance(state, events);
  return { state, events };
}

// Move to the next hand that needs a decision, or finish the round.
function advance(state, events) {
  while (state.active < state.hands.length) {
    const hand = state.hands[state.active];
    if (hand.cards.length === 1) {
      // A split hand gets its second card when its turn comes.
      events.push({ type: 'turn', hand: state.active });
      drawInto(state, events, 'player', state.active);
      hand.done = hand.splitAces || handValue(hand.cards).total === 21;
    }
    if (!hand.done) return;
    state.active += 1;
  }
  settle(state, events);
}

function settle(state, events) {
  state.active = -1;
  state.holeHidden = false;
  events.push({ type: 'reveal' });

  const dealerNatural = isBlackjack(state.dealer);
  const contested = state.hands.some(
    (hand) => !hand.surrendered && !isBust(hand.cards) && !isNatural(hand),
  );
  if (contested) {
    while (dealerShouldHit(state.dealer)) drawInto(state, events, 'dealer', 0);
  }

  let returned = 0;
  let wagered = state.insurance;
  for (const hand of state.hands) {
    hand.done = true;
    Object.assign(hand, settleHand(hand, state.dealer));
    returned += hand.payout;
    wagered += hand.bet;
  }

  // Insurance pays 2:1, so a winning side bet returns three times its stake.
  const insuranceReturn = state.insurance > 0 && dealerNatural ? state.insurance * 3 : 0;
  returned += insuranceReturn;

  state.balance += returned;
  state.phase = 'done';
  state.summary = {
    net: returned - wagered,
    insuranceNet: insuranceReturn - state.insurance,
    dealerBlackjack: dealerNatural,
    dealerBust: isBust(state.dealer),
  };
  events.push({ type: 'settle' });
}

// Result and payout for one finished hand. The payout includes the stake.
export function settleHand(hand, dealer) {
  if (hand.surrendered) return { result: 'surrender', payout: hand.bet / 2 };
  if (isBust(hand.cards)) return { result: 'bust', payout: 0 };

  const natural = isNatural(hand);
  const dealerNatural = isBlackjack(dealer);
  if (natural && dealerNatural) return { result: 'push', payout: hand.bet };
  if (natural) return { result: 'blackjack', payout: hand.bet * 2.5 };
  if (dealerNatural) return { result: 'lose', payout: 0 };

  const player = handValue(hand.cards).total;
  const house = handValue(dealer).total;
  if (house > 21 || player > house) return { result: 'win', payout: hand.bet * 2 };
  if (player === house) return { result: 'push', payout: hand.bet };
  return { result: 'lose', payout: 0 };
}

/* ---------- Stats ---------- */

export function newStats() {
  return { hands: 0, wins: 0, losses: 0, biggestWin: 0 };
}

// Each split hand counts as its own hand. Pushes count as played, not as a
// win or a loss. Biggest win is the best net result of a whole round.
export function addToStats(stats, state) {
  const next = { ...stats };
  for (const hand of state.hands) {
    next.hands += 1;
    if (hand.result === 'win' || hand.result === 'blackjack') next.wins += 1;
    else if (hand.result !== 'push') next.losses += 1;
  }
  next.biggestWin = Math.max(next.biggestWin, state.summary.net);
  return next;
}

/* ---------- Saving ---------- */

const PHASES = ['betting', 'insurance', 'player', 'done'];
const isChips = (n) => Number.isFinite(n) && n >= 0;
const isCard = (card) => RANKS.includes(card?.rank) && SUITS.includes(card?.suit);
const isCards = (cards) => Array.isArray(cards) && cards.every(isCard);

// Checks a state read back from storage. Returns null if it is unusable.
export function restoreGame(saved) {
  if (!saved || typeof saved !== 'object') return null;
  const ok = PHASES.includes(saved.phase)
    && isChips(saved.balance)
    && isChips(saved.bet)
    && isChips(saved.insurance)
    && isCards(saved.shoe)
    && saved.shoe.length === RULES.decks * 52
    && Number.isInteger(saved.dealt)
    && saved.dealt >= 0
    && saved.dealt <= saved.shoe.length
    && isCards(saved.dealer)
    && Array.isArray(saved.hands)
    && saved.hands.every((hand) => isCards(hand?.cards) && isChips(hand.bet));
  if (!ok) return null;
  if (saved.phase === 'player' && !saved.hands[saved.active]) return null;
  if (saved.phase === 'insurance' && saved.hands.length !== 1) return null;
  if (saved.phase === 'done' && !Number.isFinite(saved.summary?.net)) return null;
  return saved;
}

export function restoreStats(saved) {
  const stats = newStats();
  for (const key of Object.keys(stats)) {
    if (isChips(saved?.[key])) stats[key] = saved[key];
  }
  return stats;
}

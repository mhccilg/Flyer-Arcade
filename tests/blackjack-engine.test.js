import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  RULES, act, addToStats, buildShoe, cardValue, dealRound, dealerShouldHit, handValue,
  isBlackjack, isBroke, isValidBet, legalActions, needsShuffle, newGame, newStats,
  randomInt, resetChips, restoreGame, restoreStats, settleHand, shuffle,
} from '../games/blackjack/engine.js';

const cards = (text) => text.split(' ').filter(Boolean).map((rank) => ({ rank, suit: 'spades' }));

// Builds a game whose shoe starts with known cards.
// Deal order: player, dealer up card, player, dealer hole card, then draws.
function rigged(order, options = {}) {
  const top = cards(order);
  const shoe = [...top, ...buildShoe().slice(top.length)];
  return newGame({ shoe, ...options });
}

function play(order, bet, actions = [], options = {}) {
  let { state } = dealRound(rigged(order, options), bet);
  for (const action of actions) ({ state } = act(state, action));
  return state;
}

const allowed = (state) => Object.entries(legalActions(state))
  .filter(([, ok]) => ok).map(([name]) => name).sort();

describe('shoe', () => {
  test('has six full decks', () => {
    const shoe = buildShoe();
    assert.equal(shoe.length, 312);
    const counts = new Map();
    for (const c of shoe) counts.set(`${c.rank}${c.suit}`, (counts.get(`${c.rank}${c.suit}`) ?? 0) + 1);
    assert.equal(counts.size, 52);
    assert.ok([...counts.values()].every((n) => n === 6));
  });

  test('shuffle keeps every card and does not change its input', () => {
    const shoe = buildShoe();
    const before = JSON.stringify(shoe);
    const mixed = shuffle(shoe);
    assert.equal(JSON.stringify(shoe), before);
    assert.notEqual(JSON.stringify(mixed), before);
    const key = (list) => list.map((c) => c.rank + c.suit).sort().join();
    assert.equal(key(mixed), key(shoe));
  });

  test('shuffle is Fisher-Yates: it asks for n, n-1, ... 2', () => {
    const asked = [];
    shuffle([1, 2, 3, 4, 5], (max) => { asked.push(max); return 0; });
    assert.deepEqual(asked, [5, 4, 3, 2]);
  });

  test('shuffle is roughly uniform', () => {
    const counts = {};
    for (let i = 0; i < 12000; i += 1) {
      const key = shuffle(['a', 'b', 'c']).join('');
      counts[key] = (counts[key] ?? 0) + 1;
    }
    assert.equal(Object.keys(counts).length, 6);
    for (const n of Object.values(counts)) assert.ok(n > 1700 && n < 2300, `count ${n}`);
  });

  test('randomInt stays in range', () => {
    for (let i = 0; i < 2000; i += 1) {
      const n = randomInt(7);
      assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
    }
  });

  test('reshuffles before a deal once 75% of the shoe is used', () => {
    const game = newGame();
    assert.equal(needsShuffle({ ...game, dealt: 233 }), false);
    assert.equal(needsShuffle({ ...game, dealt: 234 }), true);

    const kept = dealRound({ ...game, dealt: 233 }, 5);
    assert.notEqual(kept.events[0].type, 'shuffle');
    assert.ok(kept.state.dealt >= 237);

    const reshuffled = dealRound({ ...game, dealt: 234 }, 5);
    assert.equal(reshuffled.events[0].type, 'shuffle');
    assert.ok(reshuffled.state.dealt < 20);
  });
});

describe('hand totals', () => {
  const cases = [
    ['5 9', 14, false],
    ['K Q', 20, false],
    ['A 6', 17, true],
    ['A K', 21, true],
    ['A A', 12, true],
    ['A A A', 13, true],
    ['A 6 K', 17, false],
    ['A A 9', 21, true],
    ['A A 9 K', 21, false],
    ['A 5 5', 21, true],
    ['K Q 2', 22, false],
    ['A A A A A A A A A A A', 21, true],
    ['', 0, false],
  ];
  for (const [text, total, soft] of cases) {
    test(`${text || 'empty hand'} is ${soft ? 'soft' : 'hard'} ${total}`, () => {
      assert.deepEqual(handValue(cards(text)), { total, soft });
    });
  }

  test('face cards count ten', () => {
    for (const rank of ['10', 'J', 'Q', 'K']) assert.equal(cardValue({ rank }), 10);
  });
});

describe('blackjack detection', () => {
  test('ace plus any ten-value card', () => {
    for (const ten of ['10', 'J', 'Q', 'K']) {
      assert.equal(isBlackjack(cards(`A ${ten}`)), true);
      assert.equal(isBlackjack(cards(`${ten} A`)), true);
    }
  });

  test('three-card 21 is not blackjack', () => {
    assert.equal(isBlackjack(cards('7 7 7')), false);
    assert.equal(isBlackjack(cards('K 9')), false);
  });

  test('21 on a split hand pays 1:1', () => {
    const hand = { cards: cards('A K'), bet: 10, fromSplit: true };
    assert.deepEqual(settleHand(hand, cards('K 9')), { result: 'win', payout: 20 });
    // and it only ties a dealer 21, it does not beat it
    assert.equal(settleHand(hand, cards('7 7 7')).result, 'push');
  });
});

describe('dealer', () => {
  test('stands on all 17s, hits 16 and below', () => {
    assert.equal(dealerShouldHit(cards('A 6')), false);
    assert.equal(dealerShouldHit(cards('K 7')), false);
    assert.equal(dealerShouldHit(cards('K 6')), true);
    assert.equal(dealerShouldHit(cards('A 5')), true);
  });

  test('stands on soft 17 in a real round', () => {
    const s = play('K 6 8 A', 10, ['stand']);
    assert.equal(s.dealer.length, 2);
    assert.equal(s.hands[0].result, 'win');
  });

  test('draws until 17 or more', () => {
    const s = play('K 2 8 3 4 5 6', 10, ['stand']);
    assert.equal(handValue(s.dealer).total, 20);
    assert.equal(s.hands[0].result, 'lose');
  });

  test('busting pays the player', () => {
    const s = play('K 6 3 K K', 10, ['stand']);
    assert.equal(s.summary.dealerBust, true);
    assert.equal(s.balance, 1010);
  });

  test('does not draw when the player has already bust', () => {
    const s = play('K 6 6 K K', 10, ['hit']);
    assert.equal(s.dealer.length, 2);
    assert.equal(s.holeHidden, false);
    assert.equal(s.hands[0].result, 'bust');
  });

  test('peeks under a ten: blackjack ends the round at once', () => {
    const s = play('9 K 9 A', 50);
    assert.equal(s.phase, 'done');
    assert.equal(s.balance, 950);
  });

  test('hole card stays hidden while the player acts', () => {
    assert.equal(play('9 K 9 7', 50).holeHidden, true);
  });
});

describe('payouts', () => {
  test('blackjack pays 3:2', () => {
    const s = play('A 9 K 9', 10);
    assert.equal(s.phase, 'done');
    assert.equal(s.hands[0].result, 'blackjack');
    assert.equal(s.balance, 1015);
  });

  test('blackjack on an odd bet pays the half chip', () => {
    assert.equal(play('A 9 K 9', 5).balance, 1007.5);
  });

  test('win pays 1:1, push returns the bet, loss keeps it', () => {
    assert.equal(play('K 9 K 9', 100, ['stand']).balance, 1100);
    assert.equal(play('K K 9 9', 100, ['stand']).balance, 1000);
    assert.equal(play('K K 8 9', 100, ['stand']).balance, 900);
  });

  test('blackjack against blackjack is a push', () => {
    const s = play('A K K A', 100);
    assert.equal(s.hands[0].result, 'push');
    assert.equal(s.balance, 1000);
  });

  test('dealer blackjack beats a drawn 21', () => {
    assert.equal(settleHand({ cards: cards('7 7 7'), bet: 10 }, cards('A K')).result, 'lose');
  });

  test('player blackjack beats a drawn dealer 21', () => {
    assert.equal(settleHand({ cards: cards('A K'), bet: 10 }, cards('7 7 7')).result, 'blackjack');
  });
});

describe('hit and stand', () => {
  test('hitting to 21 stands automatically', () => {
    const s = play('K 9 5 9 6', 10, ['hit']);
    assert.equal(s.phase, 'done');
    assert.equal(s.hands[0].result, 'win');
  });

  test('after a hit, only hit and stand remain', () => {
    const s = play('2 9 3 9 4', 10, ['hit']);
    assert.deepEqual(allowed(s), ['hit', 'stand']);
  });
});

describe('double', () => {
  test('doubles the bet, takes one card, then stands', () => {
    const s = play('6 9 5 9 K', 100, ['double']);
    assert.equal(s.phase, 'done');
    assert.equal(s.hands[0].cards.length, 3);
    assert.equal(s.hands[0].bet, 200);
    assert.equal(s.balance, 1200);
  });

  test('losing a double costs twice the bet', () => {
    assert.equal(play('6 9 5 9 2', 100, ['double']).balance, 800);
  });

  test('works on any two cards', () => {
    assert.equal(legalActions(play('K 9 8 9', 10)).double, true);
    assert.equal(legalActions(play('A 9 2 9', 10)).double, true);
  });

  test('needs enough chips', () => {
    const s = play('6 9 5 9', 100, [], { balance: 150 });
    assert.equal(s.balance, 50);
    assert.equal(legalActions(s).double, false);
    assert.throws(() => act(s, 'double'));
  });
});

describe('split', () => {
  test('makes two hands with equal bets', () => {
    const s = play('8 9 8 9 3', 100, ['split']);
    assert.equal(s.hands.length, 2);
    assert.equal(s.balance, 800);
    assert.deepEqual(s.hands.map((h) => h.bet), [100, 100]);
    assert.equal(s.hands[0].cards.length, 2);
    assert.equal(s.hands[1].cards.length, 1); // dealt when its turn comes
  });

  test('plays each hand in turn and settles them separately', () => {
    // hand 1: 8+K = 18 (win), hand 2: 8+9 = 17 (push) against dealer 17
    const s = play('8 K 8 7 K 9', 100, ['split', 'stand', 'stand']);
    assert.deepEqual(s.hands.map((h) => h.result), ['win', 'push']);
    assert.equal(s.balance, 1100);
  });

  test('different ten-value cards can be split', () => {
    assert.equal(legalActions(play('K 9 10 9', 10)).split, true);
    assert.equal(legalActions(play('K 9 9 9', 10)).split, false);
  });

  test('stops at four hands', () => {
    const s = play('8 9 8 9 8 8 8 8', 10, ['split', 'split', 'split']);
    assert.equal(s.hands.length, 4);
    assert.equal(legalActions(s).split, false);
    assert.equal(s.balance, 960);
  });

  test('split aces get one card each, and 21 is not blackjack', () => {
    const s = play('A 9 A 9 K 5', 100, ['split']);
    assert.equal(s.phase, 'done');
    assert.deepEqual(s.hands.map((h) => h.cards.length), [2, 2]);
    assert.deepEqual(s.hands.map((h) => h.result), ['win', 'lose']);
    assert.equal(s.hands[0].payout, 200);
    assert.equal(s.balance, 1000);
  });

  test('a split hand can double but cannot surrender', () => {
    const s = play('8 9 8 9 3 K', 100, ['split']);
    assert.equal(legalActions(s).double, true);
    assert.equal(legalActions(s).surrender, false);
    const after = act(s, 'double').state;
    assert.equal(after.hands[0].bet, 200);
    assert.equal(after.hands[1].bet, 100);
    assert.equal(after.active, 1);
    assert.equal(after.balance, 700);
  });

  test('a split hand that makes 21 moves on by itself', () => {
    const s = play('K 9 K 9 A 5', 100, ['split']);
    assert.equal(s.active, 1);
    assert.equal(s.hands[0].done, true);
  });

  test('dealer still plays when one split hand busts', () => {
    const s = play('8 6 8 K 6 K K K', 100, ['split', 'hit', 'stand']);
    assert.equal(s.hands[0].result, 'bust');
    assert.equal(s.hands[1].result, 'win');
    assert.equal(s.dealer.length, 3);
    assert.equal(s.balance, 1000);
  });

  test('needs enough chips', () => {
    assert.equal(legalActions(play('8 9 8 9', 100, [], { balance: 199 })).split, false);
  });
});

describe('late surrender', () => {
  test('returns half the bet', () => {
    const s = play('K K 6 9', 100, ['surrender']);
    assert.equal(s.hands[0].result, 'surrender');
    assert.equal(s.balance, 950);
    assert.equal(s.dealer.length, 2);
  });

  test('is only offered as the first decision', () => {
    assert.equal(legalActions(play('2 K 3 9', 10)).surrender, true);
    assert.equal(legalActions(play('2 K 3 9 4', 10, ['hit'])).surrender, false);
  });

  test('is not available against dealer blackjack', () => {
    const s = play('K A 6 K', 100, ['decline']);
    assert.equal(s.hands[0].result, 'lose');
    assert.equal(s.balance, 900);
  });
});

describe('insurance', () => {
  test('is offered only when the dealer shows an ace', () => {
    assert.equal(play('K A 9 5', 100).phase, 'insurance');
    assert.equal(play('K K 9 5', 100).phase, 'player');
    assert.deepEqual(allowed(play('K A 9 5', 100)), ['decline', 'insure']);
  });

  test('pays 2:1, so an insured loss breaks even', () => {
    const s = play('K A 9 K', 100, ['insure']);
    assert.equal(s.balance, 1000);
    assert.equal(s.summary.insuranceNet, 100);
    assert.equal(s.summary.net, 0);
  });

  test('is lost when the dealer has no blackjack', () => {
    const s = play('K A 9 7', 100, ['insure']);
    assert.equal(s.phase, 'player');
    assert.equal(s.balance, 850);
    const end = act(s, 'stand').state;
    assert.equal(end.summary.insuranceNet, -50);
    assert.equal(end.balance, 1050);
  });

  test('with player blackjack', () => {
    assert.equal(play('A A K K', 100, ['insure']).balance, 1100);
    assert.equal(play('A A K 9', 100, ['insure']).balance, 1100);
    assert.equal(play('A A K 9', 100, ['decline']).balance, 1150);
    assert.equal(play('A A K K', 100, ['decline']).balance, 1000);
  });

  test('cannot be bought without the chips for it', () => {
    const s = play('K A 9 5', 100, [], { balance: 120 });
    assert.deepEqual(allowed(s), ['decline']);
  });
});

describe('bets and chips', () => {
  test('bets are 5 to 500 in steps of 5, within the balance', () => {
    const game = newGame();
    for (const ok of [5, 25, 500]) assert.equal(isValidBet(game, ok), true);
    for (const bad of [0, 4, 7, -5, 505, 12.5, NaN, '25']) assert.equal(isValidBet(game, bad), false);
    assert.equal(isValidBet({ ...game, balance: 20 }, 25), false);
    assert.throws(() => dealRound(game, 505));
  });

  test('starts with 1000 and resets only when broke', () => {
    assert.equal(newGame().balance, 1000);
    const broke = play('K K 8 9', 5, ['stand'], { balance: 5 });
    assert.equal(isBroke(broke), true);
    assert.equal(resetChips(broke).balance, RULES.startingChips);
    assert.throws(() => resetChips(newGame()));
  });

  test('all in and still playing is not broke', () => {
    assert.equal(isBroke(play('K K 8 9', 5, [], { balance: 5 })), false);
  });

  test('illegal moves throw and leave the state alone', () => {
    const s = play('K 9 9 9', 10);
    const before = JSON.stringify(s);
    assert.throws(() => act(s, 'split'));
    assert.throws(() => act(s, 'insure'));
    assert.throws(() => dealRound(s, 10));
    act(s, 'hit');
    assert.equal(JSON.stringify(s), before);
  });
});

describe('stats', () => {
  test('count split hands separately and keep the biggest round win', () => {
    let stats = addToStats(newStats(), play('8 K 8 7 K 9', 100, ['split', 'stand', 'stand']));
    assert.deepEqual(stats, { hands: 2, wins: 1, losses: 0, biggestWin: 100 });
    stats = addToStats(stats, play('K K 6 9', 100, ['surrender']));
    assert.deepEqual(stats, { hands: 3, wins: 1, losses: 1, biggestWin: 100 });
  });
});

describe('saving', () => {
  test('a round in progress survives JSON', () => {
    const s = play('8 9 8 9 3', 100, ['split']);
    assert.deepEqual(restoreGame(JSON.parse(JSON.stringify(s))), s);
  });

  test('bad data is refused', () => {
    const good = newGame();
    const bad = [
      null, 'x', {}, { ...good, balance: 'lots' }, { ...good, balance: -5 }, { ...good, shoe: [] },
      { ...good, phase: 'player' }, { ...good, phase: 'done' }, { ...good, dealt: 9999 },
    ];
    for (const value of bad) assert.equal(restoreGame(value), null);
    assert.deepEqual(restoreStats({ hands: 'x', wins: 3 }), { hands: 0, wins: 3, losses: 0, biggestWin: 0 });
  });
});

describe('many random rounds', () => {
  test('chips always add up and no round gets stuck', () => {
    let state = newGame({ balance: 1e6 });
    for (let round = 0; round < 5000; round += 1) {
      const start = state.balance;
      ({ state } = dealRound(state, 5 * (1 + randomInt(100))));
      let steps = 0;
      while (state.phase !== 'done') {
        const options = allowed(state);
        ({ state } = act(state, options[randomInt(options.length)]));
        steps += 1;
        assert.ok(steps < 60);
      }
      assert.equal(state.balance, start + state.summary.net);
      assert.ok(state.hands.length <= 4);
      assert.ok(state.dealt <= state.shoe.length);
      const live = state.hands.some((h) => ['win', 'lose', 'push'].includes(h.result));
      if (live) assert.ok(handValue(state.dealer).total >= 17);
    }
  });
});

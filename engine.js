// Coppenhagen Daas rules engine. Pure functions over a plain JSON state.
// Cards are strings: rank + suit, e.g. "10H", "AS", "QD"; jokers are "JK1" and "JK2".
(function (root) {
  const SUITS = ['S', 'H', 'D', 'C'];
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const ROUNDS = 7;

  const isJoker = c => c.startsWith('JK');
  const suitOf = c => (isJoker(c) ? null : c.slice(-1));
  const rankOf = c => (isJoker(c) ? null : c.slice(0, -1));
  const value = c => RANKS.indexOf(rankOf(c)) + 2;

  function newDeck() {
    const d = [];
    for (const s of SUITS) for (const r of RANKS) d.push(r + s);
    d.push('JK1', 'JK2');
    return d;
  }

  function shuffle(a, rand = Math.random) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function sortHand(h, trump) {
    const order = s => (s === trump ? -1 : SUITS.indexOf(s));
    return h.slice().sort((a, b) => {
      if (isJoker(a) || isJoker(b)) return isJoker(a) === isJoker(b) ? a.localeCompare(b) : isJoker(a) ? -1 : 1;
      return order(suitOf(a)) - order(suitOf(b)) || value(b) - value(a);
    });
  }

  function newGame(players, rand) {
    const n = players.length;
    if (n < 2 || n > 7) throw new Error('Coppenhagen Daas needs 2 to 7 players');
    const scores = {};
    players.forEach(p => (scores[p.id] = 0));
    return dealRound({
      status: 'bid', players, round: 0, firstDealer: Math.floor((rand || Math.random)() * n),
      scores, history: [], seq: 0
    }, rand);
  }

  function dealRound(s, rand) {
    const n = s.players.length, cards = ROUNDS - s.round;
    const deck = shuffle(newDeck(), rand);
    const dealer = (s.firstDealer + s.round) % n;
    const hands = {}, bids = {}, won = {};
    s.players.forEach(p => { hands[p.id] = []; won[p.id] = 0; });
    let k = 0;
    for (let c = 0; c < cards; c++)
      for (let i = 1; i <= n; i++) hands[s.players[(dealer + i) % n].id].push(deck[k++]);
    const trumpCard = deck[k];
    const trump = suitOf(trumpCard);
    for (const id in hands) hands[id] = sortHand(hands[id], trump);
    return {
      ...s, status: 'bid', cards, dealer, hands, bids, won, trumpCard, trump,
      turn: (dealer + 1) % n, trick: [], lastTrick: null, seq: s.seq + 1
    };
  }

  const idx = (s, id) => s.players.findIndex(p => p.id === id);

  function placeBid(s, id, bid) {
    if (s.status !== 'bid') throw new Error('Not bidding now');
    if (idx(s, id) !== s.turn) throw new Error('Not your turn to bid');
    bid = Number(bid);
    if (!Number.isInteger(bid) || bid < 0 || bid > s.cards) throw new Error('Bid must be 0 to ' + s.cards);
    const n = s.players.length;
    const bids = { ...s.bids, [id]: bid };
    const done = Object.keys(bids).length === n;
    return {
      ...s, bids, status: done ? 'play' : 'bid',
      turn: done ? (s.dealer + 1) % n : (s.turn + 1) % n, seq: s.seq + 1
    };
  }

  // The suit to follow: the first non-joker card played in the trick.
  function ledSuit(trick) {
    const f = trick.find(t => !isJoker(t.card));
    return f ? suitOf(f.card) : null;
  }

  function legalCards(s, id) {
    const hand = s.hands[id] || [];
    const led = ledSuit(s.trick);
    if (!led) return hand.slice();
    const follow = hand.filter(c => suitOf(c) === led);
    if (!follow.length) return hand.slice();
    return follow; // a joker is only allowed when you can't follow suit
  }

  function trickWinner(trick, trump) {
    const jokers = trick.filter(t => isJoker(t.card));
    if (jokers.length) return jokers[jokers.length - 1].id; // second joker beats the first
    const trumps = trick.filter(t => trump && suitOf(t.card) === trump);
    const led = ledSuit(trick);
    const pool = trumps.length ? trumps : trick.filter(t => suitOf(t.card) === led);
    return pool.reduce((a, b) => (value(b.card) > value(a.card) ? b : a)).id;
  }

  function playCard(s, id, card) {
    if (s.status !== 'play') throw new Error('Not playing now');
    if (idx(s, id) !== s.turn) throw new Error('Not your turn');
    if (!legalCards(s, id).includes(card)) throw new Error('You must follow suit');
    const n = s.players.length;
    const hands = { ...s.hands, [id]: s.hands[id].filter(c => c !== card) };
    const trick = [...s.trick, { id, card }];
    let next = { ...s, hands, trick, turn: (s.turn + 1) % n, seq: s.seq + 1 };
    if (trick.length < n) return next;

    const winner = trickWinner(trick, s.trump);
    const won = { ...s.won, [winner]: s.won[winner] + 1 };
    next = { ...next, won, trick: [], lastTrick: { cards: trick, winner }, turn: idx(s, winner) };
    if (hands[id].length) return next;

    // Round over: every trick won scores 1, plus a 10 bonus for hitting your call exactly.
    const scores = { ...s.scores }, row = { round: s.round, cards: s.cards, trumpCard: s.trumpCard, results: {} };
    for (const p of s.players) {
      const made = s.bids[p.id] === won[p.id];
      const pts = (made ? 10 : 0) + won[p.id];
      scores[p.id] += pts;
      row.results[p.id] = { bid: s.bids[p.id], won: won[p.id], pts };
    }
    return {
      ...next, scores, history: [...s.history, row],
      status: s.round === ROUNDS - 1 ? 'over' : 'roundEnd', reviewed: false
    };
  }

  // The last trick stays on the table until its winner (or the host) opens the scores.
  function reviewScores(s, id) {
    if (s.status !== 'roundEnd' && s.status !== 'over') throw new Error('Round not finished');
    if (id !== s.lastTrick?.winner && id !== s.host) throw new Error('The last trick winner opens the scores');
    return { ...s, reviewed: true, seq: s.seq + 1 };
  }

  function nextRound(s, rand) {
    if (s.status !== 'roundEnd') throw new Error('Round not finished');
    if (s.reviewed === false) throw new Error('Review the scores first');
    return dealRound({ ...s, round: s.round + 1 }, rand);
  }

  const api = { SUITS, RANKS, ROUNDS, isJoker, suitOf, rankOf, value, newDeck, shuffle, sortHand,
    newGame, placeBid, reviewScores, legalCards, ledSuit, trickWinner, playCard, nextRound };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Daas = api;
})(this);

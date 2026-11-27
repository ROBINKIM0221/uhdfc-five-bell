import { rng, shuffle } from './rng.js';
import { KINDS, deal } from './deck.js';
import { LEVELS, flipDelay, reactTime } from './ai.js';

export const AUTO_FLIP = 4;      // 사람이 안 내면 저절로 내는 시간
export const LOCK_BELL = 1.7;    // 맞는 종 뒤 카드가 모이는 동안
export const LOCK_WRONG = 1.2;   // 잘못 친 뒤
// 카드가 넘어가는 그림이 끝나기 전에는 화면에 앞 카드가 보인다. 그동안 친 종은 넘어가기 전 판으로 판정한다
export const GRACE = 0.25;

// 자리 0 이 사람, 이후 시계 방향으로 AI. hands 와 tune 은 검사에서 패와 AI 를 정해 줄 때 쓴다
export function createMatch({ opponents, level = 2, seed = 1, hands, tune }) {
  const rand = rng(seed);
  const n = opponents.length + 1;
  const dealt = hands ?? deal(n, rand);
  return {
    seats: dealt.map((deck, i) => ({ kind: i ? 'ai' : 'human', no: i ? opponents[i - 1] : 0, deck: deck.slice(), up: [], out: false })),
    start: n, level, tune: tune ?? LEVELS[level], rand,
    turn: 0, fresh: true, auto: AUTO_FLIP, wait: 0,
    phase: 'play', final: false, lock: 0, t: 0,
    plan: null,          // AI 가 치기로 한 종 { seat, at }
    prev: null,          // 마지막으로 카드를 내기 직전의 판 { kind, at, validAt }
    validAt: -1,         // 맞는 종이 생긴 시각 (사람의 반응 시간을 재는 데 쓴다)
    outs: [], ranks: [], winner: -1,
    stats: { bells: 0, wrong: 0, react: [] },
  };
}

const active = m => m.seats.flatMap((p, i) => (p.out ? [] : [i]));

function sums(m) {
  const sum = Array(KINDS).fill(0);
  for (const p of m.seats) { const top = p.up[p.up.length - 1]; if (top) sum[top.k] += top.n; }
  return sum;
}

// 펼쳐진 맨 위 카드에서 정확히 5벌인 종류. 없으면 -1
export function bellKind(m) { return sums(m).indexOf(5); }

export function step(m, dt, input = {}) {
  const ev = [];
  if (m.phase === 'over') return ev;
  m.t += dt;
  if (m.lock > 0) { m.lock -= dt; if (m.lock > 0) return ev; m.lock = 0; }
  if (m.fresh) startTurn(m);

  if (input.ring) ring(m, 0, ev);
  else if (m.plan && m.t >= m.plan.at) ring(m, m.plan.seat, ev);
  if (m.lock > 0 || m.phase === 'over') return ev;

  const seat = m.seats[m.turn];
  let go;
  if (seat.kind === 'human') { m.auto -= dt; go = m.auto <= 0 || (input.flip && seat.deck.length > 0); }
  else { m.wait -= dt; go = m.wait <= 0; }
  if (go) act(m, ev);
  return ev;
}

function startTurn(m) {
  while (m.seats[m.turn].out) m.turn = (m.turn + 1) % m.seats.length;
  if (m.seats[m.turn].kind === 'human') m.auto = AUTO_FLIP;
  else m.wait = flipDelay(m.tune, m.rand);
  m.fresh = false;
}

// 차례인 사람이 카드를 낸다. 낼 카드가 없으면 탈락
function act(m, ev) {
  const i = m.turn, seat = m.seats[i];
  if (seat.deck.length === 0) eliminate(m, i, ev);
  else {
    m.prev = { kind: bellKind(m), at: m.t, validAt: m.validAt };
    const card = seat.deck.shift();
    seat.up.push(card);
    ev.push({ type: 'flip', seat: i, card });
    planBell(m);
  }
  if (m.phase === 'over') return;
  m.turn = (i + 1) % m.seats.length;
  m.fresh = true;
}

// 판이 바뀔 때마다 AI 가 종을 칠지 다시 정한다
function planBell(m) {
  const sum = sums(m);
  const valid = sum.includes(5);
  const ais = active(m).filter(i => m.seats[i].kind === 'ai');
  const pick = () => ({ seat: ais[Math.floor(m.rand() * ais.length)], at: m.t + reactTime(m.tune, m.rand) });
  if (valid) {
    // 4벌·6벌에 속아 잡은 예약은 버린다. 남겨 두면 판이 맞게 바뀐 직후에 사람보다 빨리 친다
    if (m.validAt < 0) { m.validAt = m.t; m.plan = null; }
    if (!m.plan && ais.length && m.rand() >= m.tune.miss) m.plan = pick();
  } else {
    m.validAt = -1;
    const near = sum.includes(4) || sum.includes(6);
    m.plan = near && ais.length && m.rand() < m.tune.fake ? pick() : null;
  }
}

function takeUps(m, to) {
  const cards = shuffle(m.seats.flatMap(p => p.up.splice(0)), m.rand);
  m.seats[to].deck.push(...cards);
  return cards.length;
}

function ring(m, i, ev) {
  const seat = m.seats[i];
  if (seat.out) return;
  let kind = bellKind(m), validAt = m.validAt;
  if (kind < 0 && m.prev && m.t - m.prev.at <= GRACE) ({ kind, validAt } = m.prev);
  m.plan = null;
  if (kind >= 0) {
    if (i === 0) { m.stats.bells++; m.stats.react.push(m.t - validAt); }
    const cards = takeUps(m, i);
    ev.push({ type: 'bell', seat: i, kind, cards });
    m.validAt = -1;
    m.turn = i; m.fresh = true; m.lock = LOCK_BELL;
    if (m.final) finish(m, ev, i);
    return;
  }
  if (i === 0) m.stats.wrong++;
  m.lock = LOCK_WRONG;
  if (m.final) {
    const other = active(m).find(j => j !== i);
    takeUps(m, other);
    ev.push({ type: 'wrong', seat: i, to: [], taker: other });
    return finish(m, ev, other);
  }
  const to = [];
  for (let d = 1; d < m.seats.length && seat.deck.length > 0; d++) {
    const j = (i + d) % m.seats.length;
    if (m.seats[j].out) continue;
    m.seats[j].deck.push(seat.deck.shift());
    to.push(j);
  }
  ev.push({ type: 'wrong', seat: i, to });
  if (to.length > 0) return;
  eliminate(m, i, ev);
  // 자기 차례에 탈락했으면 차례를 넘긴다. 그대로 두면 다음 차례 때 한 번 더 탈락한다
  if (m.phase !== 'over' && m.turn === i) { m.turn = (i + 1) % m.seats.length; m.fresh = true; }
}

function eliminate(m, i, ev) {
  m.seats[i].out = true;
  m.outs.push(i);
  ev.push({ type: 'out', seat: i });
  // 종을 치려던 사람이 빠지면, 판이 아직 맞는 동안 남은 AI 가 새로 노린다
  if (m.plan?.seat === i) { m.plan = null; if (bellKind(m) >= 0) planBell(m); }
  const left = active(m);
  if (i === 0 || left.length === 1) return finish(m, ev);
  if (left.length === 2 && m.start > 2 && !m.final) { m.final = true; ev.push({ type: 'final' }); }
}

// 남은 사람은 카드 수 순(같으면 favored 가 앞), 그 뒤로 늦게 탈락한 사람부터
function finish(m, ev, favored = -1) {
  const left = active(m).sort((a, b) => m.seats[b].deck.length - m.seats[a].deck.length || (b === favored) - (a === favored));
  m.ranks = [...left, ...m.outs.slice().reverse()];
  m.winner = m.ranks[0];
  m.phase = 'over';
  m.plan = null;
  ev.push({ type: 'over', winner: m.winner, ranks: m.ranks });
}

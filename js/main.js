// 시작점: 자료를 불러오고 첫 화면 → 경기 → 결과를 잇는다.
import { createMatch, step, bellKind, AUTO_FLIP } from './sim/match.js';
import { createScene } from './render/scene.js';
import { createView } from './render/view.js';
import { createLoop } from './loop.js';
import { createSound } from './sound.js';
import { createScreens } from './ui/screens.js';
import { createHud } from './ui/hud.js';
import { load, save, seatOrder } from './store.js';
import { playerOf } from './data/players.js';

// 주소 뒤 ?debug 는 점검용: speed 배속, auto 는 사람 자리를 자동으로 조종
const query = new URLSearchParams(location.search);
const DEBUG = query.has('debug'), SPEED = (DEBUG && Number(query.get('speed'))) || 1, AUTO = DEBUG && query.has('auto');

const canvas = document.getElementById('stage');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = load();
const sound = createSound();
sound.setOn(state.sound);
const screens = createScreens(document.getElementById('overlay'));

function image(src, tries = 2) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => (tries > 1 ? image(src, tries - 1).then(ok, fail) : fail(new Error(src)));
    img.src = src;
  });
}

// 엠블럼을 못 받으면 카드 뒷면을 엠블럼 없이 그린다
const [emblem] = await Promise.all([
  image('img/emblem.png').catch(() => null),
  // 카드와 유니폼 번호를 그리는 글꼴. 못 받아도 기기 글꼴로 그린다
  Promise.race([document.fonts.load('700 40px "Barlow Condensed"'), new Promise(r => setTimeout(r, 2500))]).catch(() => {}),
]);
const heads = new Map();
// 머리 사진을 못 받으면 등번호 동그라미를 대신 붙여 판은 계속 돌게 한다
function numberHead(no) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#004098'; ctx.beginPath(); ctx.arc(128, 96, 84, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#FFD21F'; ctx.font = '700 96px "Barlow Condensed", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(no), 128, 100);
  return c;
}
const loadHeads = nos => Promise.all(nos.filter(no => !heads.has(no)).map(no => image(`img/head/${no}.png`).catch(() => numberHead(no)).then(img => heads.set(no, img))));

const stage = createScene(canvas);
const view = createView(stage, { emblem, heads, still });
const hud = createHud(document.getElementById('hud'), { onPause: pause, onSound: toggleSound });

let m = null, mode = 'menu', input = {}, guide = false;
const nameOf = seat => (seat ? playerOf(m.seats[seat].no).name : '나');

// 사진을 받는 동안 다른 선수를 또 고르면 앞의 준비는 버린다. 버렸으면 false
let dealing = 0;
async function deal(seed, drop = 0) {
  const mine = ++dealing;
  await loadHeads(state.opps);
  if (mine !== dealing) return false;
  m = createMatch({ opponents: seatOrder(state.opps), level: state.level, seed });
  view.setup(m, drop);
  return true;
}

// 첫 화면: 고른 선수들이 탁자에 앉아 있는 모습을 그대로 보여 준다
async function menu() {
  mode = 'menu';
  hud.hide();
  if (!(await deal(1, innerWidth < innerHeight ? 0.09 : 0))) return;
  screens.menu(state, {
    onChange() { save(state); menu(); },
    onStart() { sound.unlock(); sound.play('tap'); if (state.seen) begin(); else screens.how(begin); },
  });
}

async function begin() {
  guide = !state.seen;
  if (!(await deal((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0))) return;
  screens.clear();
  hud.build(m.seats.map((s, i) => ({ name: nameOf(i), no: s.no })), state.sound);
  input = {};
  mode = 'play';
}

function pause() {
  if (mode !== 'play') return;
  mode = 'pause';
  screens.pause({ onResume: resume, onQuit: menu });
}

// 아이폰은 앱을 내렸다 오면 소리가 멈춘 채로 있다. 계속하기를 누른 손길로 다시 깨운다
function resume() { sound.unlock(); screens.clear(); mode = 'play'; }

function toggleSound() {
  state.sound = !state.sound; save(state);
  sound.setOn(state.sound); hud.setSound(state.sound);
  sound.unlock(); sound.play('tap');
}

function share(say) {
  const place = m.ranks.indexOf(0) + 1, url = location.origin + location.pathname;
  const names = m.seats.slice(1).map(s => playerOf(s.no).name).join(', ');
  const text = `UHDFC FIVE BELL에서 ${names} 선수와 붙어 ${place === 1 ? '이겼어요' : place + '등 했어요'}!`;
  if (navigator.share) navigator.share({ title: 'UHDFC FIVE BELL', text, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(`${text} ${url}`).then(() => say('주소를 복사했어요.'), () => say('복사하지 못했어요. 주소창의 주소를 복사해 주세요.'));
  else say('주소창의 주소를 복사해 주세요.');
}

// 이벤트마다 소리와 알림
function announce(events) {
  const anchors = view.anchors(), [bx, by] = stage.toScreen(0, 0.3, 0);
  const at = seat => (seat ? anchors[seat] : [bx, by]);
  for (const e of events) {
    if (e.type === 'flip') sound.play('flip');
    else if (e.type === 'bell') {
      sound.play('bell'); setTimeout(() => sound.play('take'), 500 / SPEED);
      hud.note(`+${e.cards}`, ...at(e.seat));
    } else if (e.type === 'wrong') {
      sound.play('wrong');
      hud.note(e.to.length ? `-${e.to.length}` : '앗!', ...at(e.seat), true);
    } else if (e.type === 'out') { sound.play('out'); if (e.seat) hud.banner(`${nameOf(e.seat)} 탈락`); }
    else if (e.type === 'final') { sound.play('final'); hud.banner('결승! 다음 종으로 승부'); }
    else if (e.type === 'over') finish();
  }
}

function finish() {
  mode = 'over';
  const won = m.winner === 0, seconds = m.t;   // 판이 실제로 돈 시간. 멈춘 동안은 세지 않는다
  hud.hint(null);
  if (!state.seen) { state.seen = true; save(state); }
  setTimeout(() => { sound.play(won ? 'win' : 'lose'); hud.big(won ? 'VAMOS!' : 'LOSE', !won); }, 700 / SPEED);
  setTimeout(() => {
    if (mode !== 'over') return;
    hud.hide();
    screens.result(m, seconds, { onAgain: begin, onMenu: menu, onShare: share });
  }, 3200 / SPEED);
}

// 점검용 자동 조종: 맞는 종이 0.7초 보이면 치고, 차례가 오면 0.3초 뒤에 낸다
function autopilot() {
  if (bellKind(m) >= 0 && m.t - m.validAt > 0.7) input.ring = true;
  if (m.turn === 0 && m.auto < AUTO_FLIP - 0.3) input.flip = true;
}

const loop = createLoop(dt => {
  if (!m) return;
  const step_dt = dt * SPEED;
  if (mode === 'play') {
    if (AUTO) autopilot();
    const events = step(m, step_dt, input);
    input = {};
    view.apply(events, m);
    announce(events);
    if (guide && mode === 'play') hud.hint(m.turn === 0 && m.lock <= 0 ? '내 더미를 눌러 카드를 내세요' : '같은 유니폼이 딱 5벌이면 종!');
  }
  if (mode !== 'pause') view.update(step_dt, m);
  if (mode === 'play' || mode === 'over') hud.update(m, view.anchors(), view.shown);
  stage.render();
});

canvas.addEventListener('pointerdown', e => {
  if (mode !== 'play') return;
  sound.unlock();
  const where = view.hit(e.clientX, e.clientY);
  if (where === 'bell') { input.ring = true; view.tapBell(); }
  else if (where === 'deck') input.flip = true;
});
addEventListener('keydown', e => {
  if (e.code === 'Escape') return mode === 'pause' ? resume() : pause();
  if (mode !== 'play' || e.repeat) return;
  sound.unlock();
  if (e.code === 'Space') { input.ring = true; view.tapBell(); e.preventDefault(); }
  else if (e.code === 'Enter' || e.code === 'ArrowDown') { input.flip = true; e.preventDefault(); }
});
addEventListener('resize', () => stage.fit());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());

await menu();
loop.start();
if (DEBUG) window.__game = { get m() { return m; }, get mode() { return mode; }, begin, view, stage };
window.__ready = true;

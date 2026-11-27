// 탁자 위를 덮는 화면: 첫 화면, 선수 고르기, 설명, 일시정지, 결과.
import { PLAYERS, playerOf } from '../data/players.js';
import { LEVELS } from '../sim/ai.js';
import { drawFace, FACE_W, FACE_H } from '../render/card-art.js';

const photo = no => `img/card/${no}.jpg`;

// 걸린 시간. 초를 먼저 반올림해야 '2분 60초'가 나오지 않는다
export function playTime(seconds) {
  const total = Math.round(seconds), min = Math.floor(total / 60), sec = total % 60;
  return min ? `${min}분 ${sec}초` : `${sec}초`;
}
const GROUPS = [['FW', '공격수'], ['MF', '미드필더'], ['DF', '수비수'], ['GK', '골키퍼']];

export function createScreens(overlay) {
  const show = html => { overlay.innerHTML = html; return overlay.firstElementChild; };
  const on = (root, selector, fn) => root.querySelectorAll(selector).forEach(el => el.addEventListener('click', e => { e.stopPropagation(); fn(el); }));

  // 첫 화면. state.opps(같이 할 선수)와 state.level 을 고친 뒤 onChange 를 부른다
  function menu(state, { onChange, onStart }) {
    const seats = [0, 1, 2].map(i => {
      const p = playerOf(state.opps[i]);
      if (!p) return `<button class="seat empty" data-slot="${i}"><i>+</i>선수 추가</button>`;
      const drop = state.opps.length > 1 ? `<span class="drop" role="button" aria-label="${p.name} 빼기" data-drop="${i}">×</span>` : '';
      return `<button class="seat" data-slot="${i}"><img src="${photo(p.no)}" alt="">${drop}<span><small>${p.no}</small>${p.name}</span></button>`;
    }).join('');
    const levels = LEVELS.map((l, i) => `<button data-level="${i}" aria-pressed="${i === state.level}">${l.name}</button>`).join('');
    const root = show(`<div class="menu">
      <div class="head"><p class="logo"><span>UHDFC</span>FIVE BELL</p><p class="say">같은 유니폼이 딱 5벌이면 종!</p></div>
      <div class="panel">
        <h2>같이 할 선수</h2><div class="seats">${seats}</div>
        <h2>난이도</h2><div class="levels">${levels}</div>
        <button class="go">게임 시작</button>
        <p class="keys">스페이스바로 종, 엔터로 카드 내기</p>
      </div></div>`);
    on(root, '[data-drop]', el => { state.opps.splice(Number(el.dataset.drop), 1); onChange(); });
    on(root, '[data-slot]', el => picker(state, Math.min(Number(el.dataset.slot), state.opps.length), onChange));
    on(root, '[data-level]', el => { state.level = Number(el.dataset.level); onChange(); });
    on(root, '.go', onStart);
  }

  // slot 번째 자리에 앉힐 선수를 고른다. 이미 앉은 선수는 고를 수 없다
  function picker(state, slot, onChange) {
    const taken = new Set(state.opps.filter((_, i) => i !== slot));
    const groups = GROUPS.map(([pos, title]) => `<p class="group">${title}</p><div class="grid">${PLAYERS.filter(p => p.pos === pos).map(p =>
      `<button class="pick" data-no="${p.no}" ${taken.has(p.no) ? 'disabled' : ''}><img src="${photo(p.no)}" alt="" loading="lazy"><small>${p.no}</small>${p.name}</button>`).join('')}</div>`).join('');
    const root = show(`<div class="dim"><div class="sheet">
      <header><h1>같이 할 선수 고르기</h1><button class="close" aria-label="닫기">×</button></header>
      <div class="body">${groups}</div></div></div>`);
    on(root, '.close', onChange);
    // 누른 선수는 바로 표시한다. 사진을 받는 동안 탭이 안 먹은 것처럼 보이지 않게
    on(root, '.pick', el => { root.querySelectorAll('.pick.picked').forEach(p => p.classList.remove('picked')); el.classList.add('picked'); state.opps[slot] = Number(el.dataset.no); onChange(); });
  }

  // 처음 한 번 보여 주는 규칙
  function how(onDone) {
    const root = show(`<div class="dim"><div class="sheet">
      <header><h1>이렇게 해요</h1></header>
      <div class="body how">
        <div class="sum"><canvas data-card="0,2"></canvas>+<canvas data-card="0,3"></canvas>=<strong>5</strong></div>
        <ol>
          <li>차례가 오면 내 더미를 눌러 카드를 한 장 내요.</li>
          <li>펼쳐진 카드에서 같은 유니폼이 딱 5벌이면 종을 눌러요. 먼저 친 사람이 펼쳐진 카드를 모두 가져가요.</li>
          <li>잘못 치면 다른 사람에게 카드를 한 장씩 줘요.</li>
          <li>카드가 떨어지면 탈락이에요.</li>
        </ol>
        <button class="go">시작</button>
      </div></div></div>`);
    root.querySelectorAll('canvas').forEach(c => {
      const [k, n] = c.dataset.card.split(',').map(Number);
      c.width = FACE_W; c.height = FACE_H;
      drawFace(c.getContext('2d'), k, n);
    });
    on(root, '.go', onDone);
  }

  function pause({ onResume, onQuit }) {
    const root = show(`<div class="dim"><div class="sheet">
      <header><h1>잠깐 멈춤</h1></header>
      <div class="body"><button class="go">계속하기</button><div class="row" style="grid-template-columns:1fr"><button class="plain">처음으로</button></div></div>
      </div></div>`);
    on(root, '.go', onResume);
    on(root, '.plain', onQuit);
  }

  // 결과. m 은 끝난 판, seconds 는 걸린 시간
  function result(m, seconds, { onAgain, onMenu, onShare }) {
    const place = m.ranks.indexOf(0) + 1, won = place === 1;
    const rows = m.ranks.map((seat, i) => {
      const s = m.seats[seat], p = playerOf(s.no);
      const face = seat === 0 ? '<i>나</i>' : `<img src="${photo(p.no)}" alt="">`;
      return `<li class="${seat === 0 ? 'me' : ''}"><em>${i + 1}</em>${face}${seat === 0 ? '나' : p.name}<span>${s.out ? '탈락' : s.deck.length + '장'}</span></li>`;
    }).join('');
    const react = m.stats.react.length ? (m.stats.react.reduce((a, b) => a + b, 0) / m.stats.react.length).toFixed(2) + '초' : '-';
    const root = show(`<div class="dim"><div class="sheet"><div class="body result" style="padding-top:20px">
      <p class="place ${won ? 'win ko' : ''}">${won ? '승리' : place + '등'}</p>
      <p class="sub">${LEVELS[m.level].name}, ${playTime(seconds)}</p>
      <ol class="ranks">${rows}</ol>
      <div class="stats"><div><b>${m.stats.bells}번</b>먼저 친 종</div><div><b>${react}</b>평균 반응</div><div><b>${m.stats.wrong}번</b>잘못 친 종</div></div>
      <button class="go">다시 하기</button>
      <div class="row"><button class="plain" data-act="menu">선수 바꾸기</button><button class="plain" data-act="share">공유</button></div>
      <p class="copied" aria-live="polite"></p>
    </div></div></div>`);
    on(root, '.go', onAgain);
    on(root, '[data-act="menu"]', onMenu);
    on(root, '[data-act="share"]', () => onShare(text => { root.querySelector('.copied').textContent = text; }));
  }

  return { menu, how, pause, result, clear: () => { overlay.innerHTML = ''; } };
}

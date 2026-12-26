'use strict';
// HJ 관리소 (폰) — 화면 코드만 있다. 회의 내용은 비공개 저장소에서 읽고, 열쇠는 이 폰에만 둔다.
const API = 'https://api.github.com';
const K = {token: 'hjo.token', repo: 'hjo.repo', cache: 'hjo.cache', blob: 'hjo.blob.'};
const AI = {coco: '☁️ 코코', komang: '🐥 코망', claude: '🦊 클로드', codex: '🐱 쭌피티', gemini: '🦉 제미나이'};
const AI_NAME = {coco: '코코', komang: '코망', claude: '클로드', codex: '쭌피티', gemini: '제미나이'};
const ROOM = {game: '🏰 게임개발 마을', personal: '🏡 개인생활 마을', general: '👑 전체회의실', commerce: '🏢 회사업무 마을'};
const ROOM_OPT = {game: 'game · 게임개발 마을', personal: 'personal · 개인생활 마을', general: 'general · 전체회의실', commerce: 'commerce · 회사업무 마을 (가상 데이터만)'};
const STATE = {OPEN: '회의 여는 중', DISCUSSION: '의견 모으는 중', REVIEW: '서로 검토하는 중', SUMMARY: '회의록 쓰는 중', APPROVAL: '승인 기다림', APPROVED: '승인 완료', CLOSED: '끝난 회의'};
const STAGE = {r1: '첫 의견', r2: '서로 검토', sum: '회의록', sum2: '다시 쓴 회의록', draft: '게임 초안'};

const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k) } catch { return null } };
const put = (k, v) => { try { localStorage.setItem(k, v) } catch { /* 저장 공간이 없으면 그냥 넘어간다 */ } };
let S = {meetings: [], files: {}, at: 0}, view = {tab: 'meet'}, busy = false, watchN = 0;

function el(tag, cls, text, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  n.append(...kids.filter(Boolean));
  return n;
}
function btn(text, fn, cls) { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b }
function note(t, err) { $('note').textContent = t || ''; $('note').className = err ? 'err' : '' }
const when = ts => new Date(ts * 1000).toLocaleString('ko-KR', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});

// ── GitHub ──
async function gh(path, body, token) {
  let r;
  try {
    r = await fetch(API + path, {
      method: body ? 'POST' : 'GET', cache: body ? 'no-store' : 'no-cache',
      headers: {Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: 'Bearer ' + (token || get(K.token))},
      ...(body ? {body: JSON.stringify(body)} : {})
    });
  } catch { throw new Error('인터넷에 연결되지 않았어요.') }
  if (r.ok) return r.json();
  if (r.status === 401) throw new Error('열쇠가 만료됐거나 잘못됐어요. 설정에서 새 열쇠를 넣어 주세요.');
  if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new Error('잠시 너무 많이 확인했어요. 조금 뒤에 다시 해 주세요.');
  if (r.status === 403 || r.status === 404) throw new Error('열쇠에 권한이 부족해요. Contents 읽기, Issues 읽기·쓰기가 필요해요.');
  throw new Error('GitHub 오류 ' + r.status);
}
const bytes = b64 => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0));
async function blobBytes(sha) { return bytes((await gh(`/repos/${get(K.repo)}/git/blobs/${sha}`)).content) }
async function text(path) {                        // 내용이 같으면(sha) 다시 받지 않는다
  const sha = S.files[path];
  if (!sha) return null;
  const old = get(K.blob + sha);
  if (old != null) return old;
  const t = new TextDecoder().decode(await blobBytes(sha));
  put(K.blob + sha, t);
  return t;
}
function prune() {                                 // 바뀐 파일의 옛 저장본 정리
  const live = new Set(Object.values(S.files));
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(K.blob) && !live.has(k.slice(K.blob.length))) localStorage.removeItem(k);
  } catch { /* 무시 */ }
}

async function load(quiet) {
  if (busy || !get(K.token)) return;
  busy = true;
  if (!quiet) note('불러오는 중…');
  try {
    const tree = await gh(`/repos/${get(K.repo)}/git/trees/main?recursive=1`);
    S.files = Object.fromEntries(tree.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha]));
    const dirs = Object.keys(S.files).filter(p => /^meetings\/\w+\/M-\d{8}-\d+\/meeting\.json$/.test(p));
    S.meetings = (await Promise.all(dirs.map(async p => {
      const m = JSON.parse(await text(p)), dir = p.slice(0, -12);
      const d = await text(dir + 'decision.json');
      return {...m, dir, decision: d ? JSON.parse(d) : null};
    }))).sort((a, b) => b.created - a.created);
    S.at = Date.now() / 1000;
    put(K.cache, JSON.stringify(S));
    prune();
    note('');
    if (!typing()) render();
  } catch (e) {
    note(e.message + (S.at ? ` (${when(S.at)}에 받은 내용을 보여 드려요)` : ''), true);
  } finally { busy = false }
}
const typing = () => /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName || '') || view.tab === 'new' || view.ask;

// ── 간단한 글 꾸미기 (모두 글자로만 넣는다. HTML 로 해석하지 않는다) ──
function inline(node, s) {
  for (const p of s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (p.startsWith('**') && p.length > 4) node.append(el('b', '', p.slice(2, -2)));
    else if (p.startsWith('`') && p.length > 2) node.append(el('code', '', p.slice(1, -1)));
    else node.append(p);
  }
  return node;
}
function md(src) {
  const out = el('div');
  let list = null, table = null;
  for (const raw of (src || '').split('\n')) {
    const l = raw.trim();
    if (!/^[-*] /.test(l)) list = null;
    if (!l.startsWith('|')) table = null;
    if (!l || l === '---' || l.startsWith('![')) continue;
    if (/^#{1,6} /.test(l)) out.append(inline(el('h3'), l.replace(/^#+ /, '')));
    else if (/^[-*] /.test(l)) { if (!list) out.append(list = el('ul')); list.append(inline(el('li'), l.slice(2))) }
    else if (l.startsWith('|')) {
      if (/^\|[\s:|-]+\|$/.test(l)) continue;
      const first = !table;
      if (first) out.append(table = el('table'));
      const tr = el('tr');
      for (const c of l.replace(/^\||\|$/g, '').split('|')) tr.append(inline(el(first ? 'th' : 'td'), c.trim()));
      table.append(tr);
    } else out.append(inline(el('p', l.startsWith('>') ? 's' : ''), l.replace(/^>\s?/, '')));
  }
  return out;
}
const body = t => (t || '').replace(/^---\n[\s\S]*?\n---\n/, '');

// ── 회의 상태 ──
function status(m) {
  const a = m.approval?.status;
  if (m.state === 'APPROVAL') {
    if (m.decision?.status === 'held') return [m.decision.auto ? '미승인 처리됨' : 'PC에서 보류됨', ''];
    if (m.decision?.status === 'approved') return ['승인 확정 처리 중', 'ok'];
    if (a === 'phone') return ['승인 의사 접수 · PC 확정 대기', 'ok'];
    if (a === 'held') return ['보류됨', ''];
    return ['승인 기다림', 'hot'];
  }
  if (m.state === 'CLOSED' && a === 'approved') return ['승인 완료', 'ok'];
  return [STATE[m.state] || m.state, ''];
}
const waiting = m => status(m)[1] === 'hot';
const key = m => [m.state, m.approval?.status, m.reviewAsked, m.attendees.length, m.posts.length].join('|');

function card(m) {
  const [t, c] = status(m), b = btn('', () => go({tab: 'meet', id: m.id}), 'card' + (c === 'hot' ? ' hot' : ''));
  b.append(el('span', 'tag ' + c, t), el('div', 't', m.title), el('div', 's', `${ROOM[m.room] || m.room} · ${when(m.created)}`));
  return b;
}
function pageList(v) {
  const open = S.meetings.filter(m => m.state !== 'CLOSED'), hot = open.filter(waiting), rest = open.filter(m => !waiting(m));
  const part = (title, ms) => { if (ms.length) v.append(el('h2', '', `${title} ${ms.length}`), ...ms.map(card)) };
  part('대표님 차례', hot);
  part('진행 중·보류', rest);
  if (!open.length) v.append(el('p', 's', '열려 있는 회의가 없어요. 아래 「새 회의」에서 열 수 있어요.'));
  part('끝난 회의', S.meetings.filter(m => m.state === 'CLOSED').slice(0, 20));
  if (S.at) v.append(el('p', 's', `${when(S.at)} 기준`));
}
function pageMeeting(v, m) {
  const [t, c] = status(m);
  v.append(el('span', 'tag ' + c, t), el('div', 't', m.title), el('p', 's', `${ROOM[m.room] || m.room} · 의장 ${AI[m.chair] || m.chair}`));
  const act = el('div'); v.append(act); actions(act, m);
  if (m.draft) v.append(el('p', 's', '🦊 게임 초안: ' + ({asked: '만드는 중', ready: '준비됨 (게임 본편에는 아직 안 들어갔어요)', none: '만들지 않았어요'}[m.draft.status] || m.draft.status)));
  if (m.minutes) v.append(el('h2', '', '🎯 회의록'), md(m.minutes));
  v.append(el('h2', '', '안건'), md(m.topic));
  if (m.goal) v.append(el('p', 's', '목적: ' + m.goal));
  const names = Object.keys(S.files).filter(p => p.startsWith(m.dir + 'opinions/')).map(p => p.slice(m.dir.length + 9, -3)).filter(n => !/^sum-/.test(n) || m.reviewAsked).sort();
  v.append(el('h2', '', 'AI 의견'));
  if (!names.length) v.append(el('p', 's', '아직 도착한 의견이 없어요.'));
  for (const n of names) {
    const i = n.lastIndexOf('-'), d = el('details', '', null, el('summary', '', `${AI[n.slice(i + 1)] || n.slice(i + 1)} · ${STAGE[n.slice(0, i)] || n.slice(0, i)}`));
    d.ontoggle = async () => {
      if (!d.open || d.dataset.on) return;
      d.dataset.on = 1;
      try { d.append(md(body(await text(`${m.dir}opinions/${n}.md`)))) } catch (e) { delete d.dataset.on; d.open = false; note(e.message, true) }
    };
    v.append(d);
  }
  const wait = m.state === 'DISCUSSION' ? m.attendees.filter(a => !names.includes('r1-' + a)) : m.state === 'REVIEW' ? m.reviewers.filter(a => !names.includes('r2-' + a)) : [];
  if (wait.length) v.append(el('p', 's', '기다리는 AI: ' + wait.map(a => AI[a] || a).join(', ')));
}
function actions(box, m) {
  box.replaceChildren(); view.ask = false;
  if (m.state === 'CLOSED') return;
  const row = el('div', 'row'), end = btn('회의 끝내기', () => ask(box, m, '회의종료', '승인 없이 회의를 끝내요. 다시 열 수 없어요.', false), 'bad');
  if (m.state === 'APPROVAL') {
    if (m.decision) box.append(el('p', 's', m.decision.status === 'held' ? 'PC에서 이미 보류·미승인으로 확정됐어요. 다시 정하려면 새 회의를 열어 주세요.' : ''));
    else {
      if (m.approval?.status !== 'phone') row.append(btn('승인', () => ask(box, m, '승인', '승인 의사를 남겨요. 확정은 집 PC에서 해요.' + (m.room === 'game' && !m.draft ? ' 그동안 클로드가 게임 초안을 만들어 둬요.' : ''), '한마디 (비워도 돼요)'), 'main'));
      if (m.approval?.status !== 'held') row.append(btn('보류', () => ask(box, m, '보류', '보류하면 아무것도 실행하지 않아요.', '한마디 (비워도 돼요)')));
      if (!m.reviewAsked) row.append(btn('재검토', () => ask(box, m, '재검토', '의장이 회의록을 다시 써요. 회의마다 한 번만 할 수 있어요.', '대표님 의견 (AI가 읽어요)', true)));
    }
  } else {
    if (['DISCUSSION', 'REVIEW', 'SUMMARY'].includes(m.state)) row.append(btn('기다리지 않고 다음으로', () => ask(box, m, '의견마감', '지금까지 온 의견만으로 다음 단계로 넘어가요.', false)));
    if (m.state === 'DISCUSSION') for (const a of Object.keys(AI).filter(a => !m.attendees.includes(a))) row.append(btn(AI[a] + ' 부르기', () => send(box, m, '@의견요청 @' + AI_NAME[a])));
  }
  row.append(end);
  box.append(row);
}
function ask(box, m, cmd, why, hint, must) {
  view.ask = true;
  const c = el('div', 'card hot', null, el('p', '', why));
  let ta = null;
  if (hint) { ta = el('textarea'); ta.maxLength = 900; ta.placeholder = hint; ta.setAttribute('aria-label', hint); c.append(ta) }
  const err = el('p', 's'); err.setAttribute('aria-live', 'polite');
  c.append(err, el('div', 'row', null, btn(cmd === '회의종료' ? '끝내기' : cmd === '의견마감' ? '넘어가기' : cmd + ' 보내기', () => {
    const t = ta ? ta.value.trim() : '';
    if (must && !t) { err.textContent = '무엇을 다시 볼지 적어 주세요.'; ta.focus(); return }
    send(box, m, `@${cmd}${t ? ' ' + t : ''}`);
  }, 'main'), btn('취소', () => actions(box, m))));
  box.replaceChildren(c);
  ta?.focus();
}
async function send(box, m, comment) {
  for (const b of box.querySelectorAll('button')) b.disabled = true;      // 두 번 보내지 않게
  note('보내는 중…');
  try {
    await gh(`/repos/${get(K.repo)}/issues/${m.issue}/comments`, {body: comment});
    view.ask = false;
    document.activeElement?.blur();
    box.replaceChildren(el('p', 's', '보냈어요. 회의실이 처리하는 중이에요 (1분쯤 걸려요).'));
    note('보냈어요.');
    watch(() => { const n = S.meetings.find(x => x.id === m.id); return n && key(n) !== key(m) });
  } catch (e) {
    note('보냈는지 확인하지 못했어요. ' + e.message, true);
    for (const b of box.querySelectorAll('button')) b.disabled = false;
  }
}
async function watch(done) {                       // 보낸 뒤에만 잠깐 확인하고, 평소에는 자동 통신을 하지 않는다
  const me = ++watchN;
  for (let i = 0; i < 12 && me === watchN; i++) {
    await new Promise(r => setTimeout(r, 10000));
    if (me !== watchN) return;
    if (document.hidden) continue;
    await load(true);
    if (done()) { note('처리됐어요.'); if (!typing()) render(); return }
  }
  if (me === watchN) note('아직 처리 중이에요. 조금 뒤 위의 ↻ 를 눌러 주세요.');
}

// ── 통합 채팅 (보기 전용) ──
const ENG = {codex: '🐱', gemini: '🦉', muse: '🐥', pickle: '☁️', claude: '🦊'};
const VIL = {arcana: '🏰', commerce: '🏢', life: '🏡'};
const SENT = {mailbox: '우체통에 넣음', sending: '보내는 중', sent: '전달됨', working: '작업 중', replied: '답 옴', failed: '실패', timeout: '답 없음', inbox: '업무함 보관'};
async function pageChat(v) {
  const hold = el('p', 's', '불러오는 중…'); v.append(hold);
  try {
    const t = await text('mobile/chat.json');
    hold.remove();
    if (!t) { v.append(el('p', 's', '아직 올라온 대화가 없어요. 집 PC가 켜져 있으면 몇 분 안에 올라와요.')); return }
    const all = JSON.parse(t).messages, pick = view.village || '';
    const bar = el('div', 'row chips');
    for (const [k, n] of [['', '전체'], ['arcana', '🏰 게임'], ['commerce', '🏢 회사'], ['life', '🏡 개인']]) {
      const b = btn(n, () => go({tab: 'chat', village: k}), k === pick ? 'on' : ''); b.setAttribute('aria-pressed', k === pick); bar.append(b);
    }
    v.append(bar);
    const of = m => m.who === 'system' ? null : [m.village, ...(m.targets || []).map(x => Object.keys(VIL).find(k => all.some(o => o.village === k && o.villageName === x[0])))];
    const ms = all.filter(m => !pick || of(m)?.includes(pick));
    if (!ms.length) v.append(el('p', 's', '최근 대화가 없어요.'));
    for (const m of ms) {
      if (m.who === 'system') { v.append(el('p', 's sys', m.text)); continue }
      const boss = m.who === 'boss', peer = m.who === 'peer', d = el('div', 'msg' + (boss ? ' boss' : peer ? ' peer' : ''));
      const icon = VIL[m.village] || '';
      d.append(el('div', 's', boss ? '👑 대표님' : peer ? `${icon} ${ENG[m.fromEng] || ''} ${m.from} → ${m.to}${m.kind === 'reply' ? ' (답)' : ''} · 주민끼리` : `${icon} ${ENG[m.ai] || ENG[m.engine] || ''} ${m.label || ''}`), md(m.text));
      if (m.asking) d.append(el('div', 's ask', '🔴 대표님 확인을 기다렸던 말이에요'));
      if (m.targets) d.append(el('div', 's', m.targets.map(x => `${x[1]} ${SENT[x[2]] || x[2]}`).join(' · ')));
      d.append(el('div', 's', when(m.at)));
      v.append(d);
    }
    S.sentSeen = all.filter(m => m.who === 'boss').map(m => m.text.replace(/^(@\S+\s+)+/, ''));
    await pageSend(v);
    v.append(el('p', 's', '답은 PC가 켜져 있을 때 몇 분 간격으로 올라와요. 위의 ↻ 로 확인하세요.'));
    if (view.end !== false && v.isConnected) { view.end = false; scrollTo(0, document.body.scrollHeight) }
  } catch (e) { hold.textContent = ''; note(e.message, true) }
}

const TO_V = {arcana: ['게임마을', '🏰 게임 마을'], commerce: ['회사마을', '🏢 회사 마을'], life: ['개인마을', '🏡 개인 마을']};
let draft = '', to = {v: 'arcana', a: ''}, lately = [];
const talk = f => { const t = body(f), h = (f.match(/^to: (.*)$/m) || [])[1] || ''; return [h.replace(/@/g, ''), t.trim()] };
async function pageSend(v) {
  const wait = [];
  for (const p of Object.keys(S.files).filter(p => /^orders\/phone-\d+\.md$/.test(p))) { try { wait.push(talk(await text(p))) } catch { /* 다음에 다시 */ } }
  lately = lately.filter(x => Date.now() - x.at < 180000 && !wait.some(w => w[1] === x.t) && !S.sentSeen?.includes(x.t));
  for (const [w, t] of [...wait, ...lately.map(x => [x.w, x.t])]) v.append(el('div', 'msg boss wait', null, el('div', 's', '👑 대표님 → ' + w), el('div', '', t), el('div', 's', '📮 PC가 가져가기를 기다려요')));
  const box = el('div', 'card send'), sel = (label, opts, cur, fn) => {
    const s = el('select'); s.setAttribute('aria-label', label);
    for (const [k, n] of opts) { const o = el('option', '', n); o.value = k; s.append(o) }
    s.value = cur; s.onchange = () => fn(s.value); return s;
  };
  const ta = el('textarea'); ta.maxLength = 2800; ta.placeholder = '마을에 전할 말'; ta.setAttribute('aria-label', '마을에 전할 말'); ta.value = draft; ta.oninput = () => { draft = ta.value };
  const err = el('p', 's'); err.setAttribute('aria-live', 'polite');
  const b = btn('보내기', async () => {
    const t = ta.value.trim();
    if (!t) { err.textContent = '할 말을 적어 주세요.'; ta.focus(); return }
    b.disabled = true; err.textContent = '보내는 중…';
    try {
      const is = await gh(`/repos/${get(K.repo)}/issues?state=open&labels=${encodeURIComponent('폰오더')}&per_page=1`);
      if (!is.length) throw new Error('보내기 칸(폰오더 이슈)을 찾지 못했어요.');
      const who = to.a ? AI_NAME[to.a] : '';
      await gh(`/repos/${get(K.repo)}/issues/${is[0].number}/comments`, {body: `@오더 @${TO_V[to.v][0]}${who ? ' @' + who : ''}\n${t}`});
      lately.push({w: TO_V[to.v][0] + (who ? ' ' + who : ''), t, at: Date.now()});
      draft = ''; ta.blur(); render(); scrollTo(0, document.body.scrollHeight);
      note('보냈어요. PC가 켜져 있으면 몇 분 안에 마을에 전달돼요.');
    } catch (e) { b.disabled = false; err.textContent = '보냈는지 확인하지 못했어요. ' + e.message }
  }, 'main');
  box.append(el('div', 'row', null, sel('마을', Object.entries(TO_V).map(([k, x]) => [k, x[1]]), to.v, x => { to.v = x }),
    sel('AI', [['', '창구 담당'], ...Object.entries(AI)], to.a, x => { to.a = x })), ta, err, b);
  v.append(box);
}

// ── 마을 · 새 회의 · 설정 ──
async function pageTown(v) {
  const hold = el('div', 's', '불러오는 중…'); v.append(hold);
  try {
    const path = Object.keys(S.files).find(p => p.normalize('NFC') === '마을상태.md'), t = path && await text(path);
    hold.remove();
    if (!t) { v.append(el('p', 's', '아직 상태판이 없어요.')); return }
    const pic = S.files['mobile/village.jpg'];
    if (pic) { const b = btn('마을 그림 보기 (약 0.2MB)', async () => {
      b.disabled = true;
      try { const i = el('img', 'town'); i.alt = '마을 모습'; i.src = URL.createObjectURL(new Blob([await blobBytes(pic)], {type: 'image/jpeg'})); b.replaceWith(i) } catch (e) { b.disabled = false; note(e.message, true) }
    }); v.append(b) }
    v.append(md(t.replace(/^# .*\n/, '')));
  } catch (e) { hold.textContent = ''; note(e.message, true) }
}
function pageNew(v) {
  const field = (id, label, node) => { node.id = id; const l = el('label', '', label); l.htmlFor = id; v.append(l, node); return node };
  const sel = (opts, cur) => { const s = el('select'); for (const [k, t] of opts) { const o = el('option', '', t); o.value = k; s.append(o) } s.value = cur; return s };
  const room = field('f-room', '회의실', sel(Object.entries(ROOM), 'game'));
  const title = field('f-title', '제목', el('input')); title.type = 'text'; title.maxLength = 70; title.placeholder = '예) 첫 보스 난이도';
  const topic = field('f-topic', '안건', el('textarea')); topic.maxLength = 2800; topic.placeholder = '무엇을 정하고 싶은지 적어 주세요';
  const goal = field('f-goal', '목적 (비워도 돼요)', el('input')); goal.type = 'text'; goal.maxLength = 700;
  v.append(el('label', '', '참석 AI (안 고르면 모두)'));
  const who = Object.keys(AI).map(a => { const i = el('input'); i.type = 'checkbox'; i.value = a; v.append(el('label', 'ck', null, i, AI[a])); return i });
  const due = field('f-due', '의견 기한', sel([6, 12, 24, 48].map(h => [h, h + '시간']), 24));
  const vi = el('input'); vi.type = 'checkbox';
  const vl = el('label', 'ck', null, vi, '실제 회사 자료가 아니라 가상 데이터예요'); vl.hidden = true; v.append(vl);
  room.onchange = () => { vl.hidden = room.value !== 'commerce' };
  v.append(el('p', 's', '비밀번호·개인정보·실제 회사 자료는 적지 마세요.'));
  const err = el('p', 's'); err.setAttribute('aria-live', 'polite');
  const go1 = btn('회의 열기', async () => {
    if (!topic.value.trim()) { err.textContent = '안건을 적어 주세요.'; topic.focus(); return }
    if (room.value === 'commerce' && !vi.checked) { err.textContent = '회사업무 회의는 가상 데이터일 때만 열 수 있어요.'; return }
    if (S.meetings.filter(m => m.state !== 'CLOSED').length >= 5) { err.textContent = '열린 회의가 5개예요. 하나를 끝낸 뒤 열어 주세요.'; return }
    const safe = s => s.trim().replace(/^#/gm, ' #');               // 양식 제목으로 읽히지 않게
    const picked = who.filter(i => i.checked);
    go1.disabled = true; err.textContent = ''; note('여는 중…');
    try {
      const n = (await gh(`/repos/${get(K.repo)}/issues`, {
        title: '[회의] ' + (title.value.trim() || topic.value.trim().split('\n')[0].slice(0, 60)),
        body: `### 회의실\n\n${ROOM_OPT[room.value]}\n\n### 안건\n\n${safe(topic.value)}\n\n### 목적\n\n${safe(goal.value) || '_No response_'}\n\n### 참석 AI\n\n`
          + Object.keys(AI).map(a => `- [${picked.some(i => i.value === a) ? 'X' : ' '}] ${AI_NAME[a]}`).join('\n')
          + `\n\n### 의장\n\n자동\n\n### 의견 기한\n\n${due.value}시간\n\n### 자료 확인\n\n- [${vi.checked ? 'X' : ' '}] 실제 회사 자료가 아니라 가상 데이터예요\n`
      })).number;
      document.activeElement?.blur();
      go({tab: 'meet'});
      note('회의를 열었어요. 1분쯤 뒤 목록에 나타나요.');
      watch(() => S.meetings.some(m => m.issue === n));
    } catch (e) { go1.disabled = false; note('열렸는지 확인하지 못했어요. ' + e.message, true) }
  }, 'main');
  v.append(err, go1);
}
function pageSet(v) {
  const has = get(K.token);
  if (has) {
    v.append(el('p', '', '이 폰에 열쇠가 들어 있어요.'), el('p', 's', '연결된 저장소: ' + get(K.repo)));
    v.append(btn('이 폰에서 열쇠와 저장된 내용 지우기', () => {
      if (!confirm('이 폰에서 열쇠와 회의 내용을 지울까요? GitHub의 기록은 그대로예요.')) return;
      for (const k of Object.keys(localStorage)) if (k.startsWith('hjo.')) localStorage.removeItem(k);
      watchN++; S = {meetings: [], files: {}, at: 0}; note('지웠어요.'); go({tab: 'set'});
    }, 'bad'), el('p', 's', '폰을 잃어버렸다면 GitHub → Settings → Developer settings → Fine-grained tokens 에서 이 열쇠를 삭제하세요.'), el('h2', '', '열쇠 바꾸기'));
  } else v.append(el('h2', '', '처음 한 번만 열쇠를 넣어 주세요'));
  const a = el('a', '', '① 여기를 눌러 열쇠 만들기');
  a.href = 'https://github.com/settings/personal-access-tokens/new?name=HJ-phone-office&expires_in=90&contents=read&issues=write';
  a.target = '_blank'; a.rel = 'noopener noreferrer';
  v.append(el('p', '', null, a), el('p', '', '② Repository access 에서 「Only select repositories」 → 회의실(우체통) 저장소 하나만 고르기'),
    el('p', '', '③ 맨 아래 「Generate token」 → 나온 글자를 복사해서 아래에 붙여넣기'));
  const l = el('label', '', '열쇠'), i = el('input'); i.type = 'password'; i.id = 'f-key'; i.autocomplete = 'off'; l.htmlFor = 'f-key';
  const err = el('p', 's'); err.setAttribute('aria-live', 'polite');
  const pick = el('div');
  const save = (t, repo) => { put(K.token, t); put(K.repo, repo); if (get(K.token) !== t) { err.textContent = '이 브라우저가 저장을 막고 있어요. 비공개 창이 아닌 곳에서 열어 주세요.'; return } i.value = ''; i.blur(); S = {meetings: [], files: {}, at: 0}; go({tab: 'meet'}); load() };
  const b = btn('연결하기', async () => {
    const t = i.value.trim();
    if (!t.startsWith('github_pat_')) { err.textContent = 'github_pat_ 로 시작하는 열쇠를 넣어 주세요.'; return }
    b.disabled = true; err.textContent = '확인하는 중…'; pick.replaceChildren();
    try {
      const rs = (await gh('/user/repos?per_page=100&affiliation=owner', null, t)).filter(r => r.private);
      if (rs.length !== 1) { err.textContent = rs.length ? '열쇠가 저장소를 너무 많이 열 수 있어요. 회의실 저장소 하나만 고른 열쇠로 다시 만들어 주세요.' : '이 열쇠로 볼 수 있는 비공개 저장소가 없어요. ②를 확인해 주세요.'; return }
      const tree = await gh(`/repos/${rs[0].full_name}/git/trees/main`, null, t);
      if (!tree.tree.some(x => x.path === 'meetings')) { err.textContent = '회의실 저장소가 아니에요. ②에서 우체통 저장소를 골라 주세요.'; return }
      save(t, rs[0].full_name);
    } catch (e) { err.textContent = e.message } finally { b.disabled = false }
  }, 'main');
  v.append(l, i, err, pick, b, el('p', 's', '열쇠는 이 폰에만 저장돼요. 다른 사람이나 AI에게 보내지 마세요.'));
}

function render() {
  const v = el('div'), has = !!get(K.token), y = scrollY, tab = has ? view.tab : 'set';
  view.ask = false;
  const m = tab === 'meet' && view.id ? S.meetings.find(x => x.id === view.id) : null;
  $('view').replaceChildren(v);            // 늦게 온 내용이 다른 화면에 섞이지 않게 매번 새 상자
  $('tabs').hidden = !has; $('reload').hidden = !has; $('back').hidden = !m;
  $('ttl').textContent = m ? '회의' : {meet: 'HJ 관리소', chat: '통합 채팅', town: '마을 상태', new: '새 회의', set: '설정'}[tab];
  for (const b of $('tabs').children) { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false') }
  if (m) pageMeeting(v, m); else ({meet: pageList, chat: pageChat, town: pageTown, new: pageNew, set: pageSet})[tab](v);
  scrollTo(0, y);
}
function go(next) {
  if (next.id && !view.id) history.pushState({}, '');
  view = next; render(); scrollTo(0, 0);
}
addEventListener('popstate', () => { if (view.id) { view = {tab: 'meet'}; render(); scrollTo(0, 0) } });
$('back').onclick = () => history.back();
$('reload').onclick = () => load();
for (const b of $('tabs').children) b.onclick = () => { note(''); go({tab: b.dataset.tab}) };
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() / 1000 - S.at > 60) load(true) });
try { S = JSON.parse(get(K.cache)) || S } catch { /* 저장본이 깨졌으면 새로 받는다 */ }
render();
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

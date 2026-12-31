/* バド記録 v4.8.0 ― 記録画面（試合・練習・目標・大会・食事・ガット）、送信、健康記録の下書き
   index.html の本体スクリプトと同じグローバル変数を使います。index.html と同じフォルダに置いてください。 */
(window.BR_LOADED = window.BR_LOADED || {}).records = '4.8.0';

// ====== 共通 ======
const fieldVal = (id) => document.getElementById(id).value;
const setField = (id, v) => { document.getElementById(id).value = v ?? ''; };
const isDateStr = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

function addDaysStr(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + n);
  return getLocalDateStr(d);
}

function newId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatDateKanji(dateStr) {
  if (!isDateStr(dateStr)) return '日付を選択';
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}

function weekStartOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const offset = (d.getDay() - settings.weekStart + 7) % 7;
  return addDaysStr(dateStr, -offset);
}

const ACT_DATE_FIELD = { match: 'mDate', practice: 'pDate', goal: 'gDeadline', tournament: 'tDate', food: 'fDate', gut: 'sDate' };
const MEALS = [['breakfast', '朝食'], ['lunch', '昼食'], ['dinner', '夜食'], ['snack', '間食']];
const MATCH_RESULTS = ['勝ち', '負け', '引き分け'];
const GOAL_METRICS = {
  '': '手動で入力する',
  weight: '体重 (kg)',
  bodyFat: '体脂肪率 (%)',
  sleep: '睡眠時間の直近7日平均 (h)',
  practiceMinutes: '期限までの練習時間の合計 (時間)'
};
const GOAL_TERMS = { short: '短期', long: '長期' };

let matchFormat = 'singles';
let matchSets = 3;
let matchRetired = '';
let gutMethod = 'normal';
let goalTerm = '';
let practiceSourceEventId = '';
const actBaseline = {};

// ====== データ ======
function emptyActivities() {
  const out = {};
  ACTIVITY_TYPES.forEach(t => { out[t] = []; });
  return out;
}

function normalizeActivity(type, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const str = (v, n) => String(v ?? '').slice(0, n);
  const now = new Date().toISOString();
  const item = {
    id: str(raw.id, 80).replace(/[^\w-]/g, '') || newId(type),
    date: isDateStr(raw.date) ? raw.date : '',
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now
  };
  if (type === 'match') {
    item.opponent = str(raw.opponent, 80);
    item.opponent2 = str(raw.opponent2, 80);
    item.me = str(raw.me, 40);
    item.partner = str(raw.partner, 40);
    item.format = ['singles', 'doubles'].includes(raw.format) ? raw.format : '';
    item.games = [0, 1, 2].map(i => [toNumOrNull(raw.games?.[i]?.[0]), toNumOrNull(raw.games?.[i]?.[1])]);
    item.setCount = [1, 2, 3].includes(Number(raw.setCount)) ? Number(raw.setCount) : null;
    item.result = MATCH_RESULTS.includes(raw.result) ? raw.result : '';
    item.retired = ['self', 'opponent'].includes(raw.retired) ? raw.retired : '';
    item.tournamentId = str(raw.tournamentId, 80).replace(/[^\w-]/g, '');
    item.review = str(raw.review, 2000);
    item.next = str(raw.next, 100);
    item.nextDone = raw.nextDone === true;
  } else if (type === 'practice') {
    item.start = str(raw.start, 5);
    item.end = str(raw.end, 5);
    item.minutes = toNumOrNull(raw.minutes);
    item.place = str(raw.place, 120);
    item.menus = Array.isArray(raw.menus) ? raw.menus.map(m => str(m, 20)) : [];
    item.content = str(raw.content, 2000);
    item.review = str(raw.review, 2000);
    item.sourceEventId = str(raw.sourceEventId, 120).replace(/[^\w-]/g, '');
  } else if (type === 'goal') {
    item.title = str(raw.title, 100);
    item.detail = str(raw.detail, 2000);
    item.status = ['未着手', '挑戦中', '達成'].includes(raw.status) ? raw.status : '未着手';
    item.progress = Math.min(100, Math.max(0, toNumOrNull(raw.progress) ?? 0));
    item.term = GOAL_TERMS[raw.term] ? raw.term : '';
    item.category = str(raw.category, 30);
    item.metric = raw.metric && GOAL_METRICS[raw.metric] ? raw.metric : '';
    item.target = toNumOrNull(raw.target);
    item.baseline = toNumOrNull(raw.baseline);
    item.startDate = isDateStr(raw.startDate) ? raw.startDate : getLocalDateStr(new Date(item.createdAt));
    item.completedAt = item.status === '達成' && isDateStr(raw.completedAt) ? raw.completedAt : '';
  } else if (type === 'tournament') {
    item.name = str(raw.name, 100);
    item.event = str(raw.event, 60);
    item.rank = str(raw.rank, 60);
    item.result = str(raw.result, 2000);
  } else if (type === 'food') {
    item.weight = toNumOrNull(raw.weight);
    item.bodyFat = toNumOrNull(raw.bodyFat);
    MEALS.forEach(([k]) => { item[k] = str(raw[k], 1000); });
    item.healthId = str(raw.healthId, 80).replace(/[^\w-]/g, '');
  } else if (type === 'gut') {
    item.racket = str(raw.racket, 60);
    item.method = raw.method === 'hybrid' ? 'hybrid' : 'normal';
    item.string = str(raw.string, 60);
    item.stringCross = str(raw.stringCross, 60);
    item.tensionMain = toNumOrNull(raw.tensionMain);
    item.tensionCross = toNumOrNull(raw.tensionCross);
    item.memo = str(raw.memo, 2000);
  } else {
    return null;
  }
  return item;
}

function normalizeActivities(raw) {
  const out = emptyActivities();
  ACTIVITY_TYPES.forEach(t => {
    out[t] = (Array.isArray(raw?.[t]) ? raw[t] : []).map(x => normalizeActivity(t, x)).filter(Boolean);
  });
  return out;
}

function loadActivities() {
  try { activities = normalizeActivities(JSON.parse(localStorage.getItem(ACTIVITY_KEY) || '{}')); }
  catch { activities = emptyActivities(); }
}

function saveActivities() {
  try {
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(activities));
    return true;
  } catch {
    showToast('保存容量が不足しています。JSON保存をしてください');
    return false;
  }
}

function activityCount() {
  return ACTIVITY_TYPES.reduce((n, t) => n + activities[t].length, 0);
}
function totalDataCount() { return records.length + activityCount(); }

function sortedActivities(type) {
  const list = [...activities[type]];
  if (type === 'goal') {
    return list.sort((a, b) =>
      (a.status === '達成') - (b.status === '達成')
      || (a.date || '9999').localeCompare(b.date || '9999'));
  }
  return list.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
}

function activitiesOn(dateStr) {
  return ACTIVITY_TYPES.flatMap(type => activities[type].filter(x => x.date === dateStr).map(item => ({ type, item })));
}

function activitiesInPeriod(type, days) {
  if (days <= 0) return activities[type];
  const today = getLocalDateStr();
  return activitiesInRange(type, addDaysStr(today, -(days - 1)), today);
}

function activitiesInRange(type, from, to) {
  return activities[type].filter(x => (!from || x.date >= from) && (!to || x.date <= to));
}

// ====== 表示用 ======
function scoreText(games) {
  return games.filter(g => g[0] !== null || g[1] !== null).map(g => `${g[0] ?? '-'}-${g[1] ?? '-'}`).join(' / ');
}

function gameCount(games) {
  let win = 0, lose = 0;
  games.forEach(([a, b]) => {
    if (a === null || b === null) return;
    if (a > b) win++; else if (b > a) lose++;
  });
  return { win, lose };
}

function judgeGames(games, setCount = 3, retired = '') {
  if (retired === 'self') return '負け';
  if (retired === 'opponent') return '勝ち';
  const { win, lose } = gameCount(games);
  if (win > lose) return '勝ち';
  if (lose > win) return '負け';
  // バドミントンの公式戦に引き分けはないため、2セットの練習試合で1-1のときだけ引き分けにする
  return setCount === 2 && win === 1 ? '引き分け' : '';
}

function formatMinutes(min) {
  if (!min) return '0分';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h}時間${m ? `${m}分` : ''}` : `${m}分`;
}

const opponentNames = (x) => [x.opponent, x.format !== 'singles' ? x.opponent2 : ''].filter(Boolean).join('・');
const ownNames = (x) => [x.me, x.format === 'doubles' ? x.partner : ''].filter(Boolean).join('・');
const tournamentById = (id) => activities.tournament.find(t => t.id === id);

function foodValues(x) {
  const rec = x.healthId ? records.find(r => r.id === x.healthId) : null;
  return { weight: rec?.weight ?? x.weight, bodyFat: rec?.bodyFat ?? x.bodyFat };
}

function tensionText(x) {
  const t = [x.tensionMain !== null ? `縦${x.tensionMain}` : '', x.tensionCross !== null ? `横${x.tensionCross}` : ''].filter(Boolean).join(' / ');
  return t ? `${t} lbs` : '';
}

function gutStringText(x) {
  return x.method === 'hybrid'
    ? [x.string ? `縦 ${x.string}` : '', x.stringCross ? `横 ${x.stringCross}` : ''].filter(Boolean).join(' / ')
    : x.string;
}

function activitySummaryLine(type, x) {
  if (type === 'match') {
    const c = gameCount(x.games);
    return [opponentNames(x) ? `vs ${opponentNames(x)}` : '試合', x.result, c.win + c.lose ? `${c.win}-${c.lose}` : '', scoreText(x.games)].filter(Boolean).join('　');
  }
  if (type === 'practice') return [x.menus.join('・') || x.content || '練習', x.minutes ? formatMinutes(x.minutes) : ''].filter(Boolean).join('　');
  if (type === 'goal') return `${x.title}（${x.status} ${goalProgress(x)}%）`;
  if (type === 'tournament') return [x.name, x.event, x.rank].filter(Boolean).join('　');
  if (type === 'food') {
    const v = foodValues(x);
    return [MEALS.filter(([k]) => x[k]).map(([, l]) => l).join('・') || '食事', v.weight !== null ? `${v.weight}kg` : ''].filter(Boolean).join('　');
  }
  return [x.racket || 'ガット', gutStringText(x), tensionText(x)].filter(Boolean).join('　');
}

function activitySearchText(type, x) {
  const extra = type === 'match' ? [ownNames(x), tournamentById(x.tournamentId)?.name || '', x.review, x.next]
    : type === 'practice' ? [x.place, x.content, x.review]
    : type === 'goal' ? [x.detail, x.category]
    : type === 'tournament' ? [x.result]
    : type === 'food' ? MEALS.map(([k]) => x[k])
    : [x.memo];
  return [activitySummaryLine(type, x), ...extra, x.date, formatDateJp(x.date)].join(' ').toLowerCase();
}

// ---- 目標と実データの連動 ----
function latestHealthValue(key) {
  const list = records.filter(r => r[key] !== null).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));
  return list.length ? list[0][key] : null;
}

function goalCurrent(g) {
  if (g.metric === 'weight' || g.metric === 'bodyFat') return latestHealthValue(g.metric);
  if (g.metric === 'sleep') {
    const from = addDaysStr(getLocalDateStr(), -6);
    const v = records.filter(r => r.sleep !== null && r.date >= from).map(r => r.sleep);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null;
  }
  if (g.metric === 'practiceMinutes') {
    const min = activitiesInRange('practice', g.startDate, g.date || '9999-12-31').reduce((n, x) => n + (x.minutes || 0), 0);
    return Math.round(min / 6) / 10;
  }
  return null;
}

function goalProgress(g) {
  if (g.status === '達成') return 100;
  if (!g.metric || g.target === null) return g.progress;
  const cur = goalCurrent(g);
  if (cur === null) return 0;
  let p;
  if (g.metric === 'weight' || g.metric === 'bodyFat') {
    const base = g.baseline ?? cur;
    p = base === g.target ? (cur === g.target ? 100 : 0) : (base - cur) / (base - g.target) * 100;
  } else {
    p = g.target > 0 ? cur / g.target * 100 : 0;
  }
  return Math.round(Math.min(100, Math.max(0, p)));
}

function goalLinkText(g) {
  if (!g.metric || g.target === null) return '';
  const unit = g.metric === 'bodyFat' ? '%' : g.metric === 'weight' ? 'kg' : '時間';
  const cur = goalCurrent(g);
  const name = { weight: '体重', bodyFat: '体脂肪率', sleep: '睡眠(7日平均)', practiceMinutes: '練習時間' }[g.metric];
  return `${name}：現在 ${cur ?? '記録なし'}${cur === null ? '' : unit} ／ 目標 ${g.target}${unit}`;
}

function activityCardHtml(type, x, opts = {}) {
  const meta = ACTIVITY_META[type];
  const dateText = type === 'goal' ? (x.date ? `期限 ${formatDateJp(x.date)}` : '期限なし') : formatDateJp(x.date);
  const pill = (text, cls = '') => text ? `<span class="r-pill ${cls}">${escapeHtml(text)}</span>` : '';
  const note = (label, text) => text ? `<div class="rec-note"><strong>${label}</strong> ${escapeHtml(text)}</div>` : '';
  let pills = '', body = '', extra = '';

  if (type === 'match') {
    pills = pill(x.format === 'doubles' ? 'ダブルス' : x.format === 'singles' ? 'シングルス' : '', 'timing')
      + (x.retired ? pill(x.retired === 'self' ? '途中棄権' : '相手が棄権', 'tension') : '')
      + pill(x.result, x.result === '勝ち' ? 'win' : x.result === '負け' ? 'lose' : '');
    const c = gameCount(x.games);
    const tour = tournamentById(x.tournamentId);
    body = `<div class="act-title">${escapeHtml(opponentNames(x) ? `vs ${opponentNames(x)}` : '対戦相手未入力')}</div>`
      + (ownNames(x) ? `<div class="head-sub">${escapeHtml(ownNames(x))}</div>` : '')
      + (scoreText(x.games) ? `<div class="act-score">${c.win + c.lose ? `<span class="game-pill">${c.win}-${c.lose}</span> ` : ''}${escapeHtml(scoreText(x.games))}</div>` : '')
      + (tour ? `<div class="rec-chips">${pill(`🥇 ${tour.name}`)}</div>` : '')
      + note('メモ', x.review) + note('次の課題', x.next);
  } else if (type === 'practice') {
    pills = pill(x.minutes ? formatMinutes(x.minutes) : '', 'timing');
    const when = x.start || x.end ? `${x.start}〜${x.end}` : '';
    const info = [when, x.place ? `📍 ${x.place}` : ''].filter(Boolean).join('　');
    body = (info ? `<div class="rec-metrics">${escapeHtml(info)}</div>` : '')
      + (x.menus.length ? `<div class="rec-chips">${x.menus.map(m => pill(m)).join('')}</div>` : '')
      + note('内容', x.content) + note('振り返り', x.review);
  } else if (type === 'goal') {
    const done = x.status === '達成';
    const progress = goalProgress(x);
    pills = pill(GOAL_TERMS[x.term] || '', 'timing') + pill(x.category) + pill(x.status, done ? 'win' : 'timing');
    let remain = '';
    if (x.date && !done) {
      const diff = Math.round((new Date(`${x.date}T12:00:00`) - new Date(`${getLocalDateStr()}T12:00:00`)) / 86400000);
      remain = diff > 0 ? `あと${diff}日` : diff === 0 ? '今日が期限' : `期限を${-diff}日過ぎています`;
    }
    if (done && x.completedAt) remain = `${formatDateJp(x.completedAt)} に達成`;
    const link = goalLinkText(x);
    body = `<div class="act-title">${escapeHtml(x.title)}</div>`
      + `<div class="progress-track"><div class="progress-fill ${done ? 'done' : ''}" style="width:${progress}%"></div></div>`
      + `<div class="head-sub">達成度 ${progress}%${remain ? `　${escapeHtml(remain)}` : ''}</div>`
      + (link ? `<div class="head-sub">🔗 ${escapeHtml(link)}</div>` : '')
      + (!done && x.metric && progress >= 100 ? '<div class="rec-note">目標の値に届きました。「達成！」を押してください。</div>' : '')
      + note('内容', x.detail);
    if (!done) extra = `<button type="button" class="btn btn-green btn-sm" data-act="done" data-type="goal" data-id="${x.id}">達成！</button>`;
  } else if (type === 'tournament') {
    const matches = activities.match.filter(m => m.tournamentId === x.id).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
    const wins = matches.filter(m => m.result === '勝ち').length, losses = matches.filter(m => m.result === '負け').length;
    pills = pill(x.rank, 'win');
    body = `<div class="act-title">${escapeHtml(x.name)}</div>`
      + (x.event ? `<div class="rec-chips">${pill(x.event, 'timing')}</div>` : '')
      + note('成績', x.result)
      + (matches.length ? `<details class="fold-box tour-matches"><summary>この大会の試合 ${matches.length}試合（${wins}勝${losses}敗）</summary><div class="fold-body">${matches.map(m => `<div class="tour-match"><button type="button" class="record-line" data-act="edit" data-type="match" data-id="${m.id}">${escapeHtml(formatShortDate(m.date))}　${escapeHtml(activitySummaryLine('match', m))}</button>${m.review ? `<div class="rec-note">${escapeHtml(m.review)}</div>` : ''}</div>`).join('')}</div></details>` : '');
    extra = `<button type="button" class="btn btn-soft btn-sm" data-act="tmatch" data-type="tournament" data-id="${x.id}">＋試合</button>`;
  } else if (type === 'food') {
    const v = foodValues(x);
    pills = pill(v.weight !== null ? `${v.weight}kg` : '', 'timing') + pill(v.bodyFat !== null ? `${v.bodyFat}%` : '');
    body = MEALS.map(([k, label]) => note(label, x[k])).join('');
  } else {
    pills = pill(x.method === 'hybrid' ? 'ハイブリッド' : '通常', 'timing');
    const latest = sortedActivities('gut').find(g => g.racket === x.racket);
    const days = x.date ? Math.round((new Date(`${getLocalDateStr()}T12:00:00`) - new Date(`${x.date}T12:00:00`)) / 86400000) : null;
    body = `<div class="act-title">${escapeHtml(x.racket || 'ラケット名未入力')}</div>`
      + (gutStringText(x) ? `<div class="rec-metrics">${escapeHtml(gutStringText(x))}</div>` : '')
      + (tensionText(x) ? `<div class="act-score">${escapeHtml(tensionText(x))}</div>` : '')
      + (latest?.id === x.id && days !== null && days >= 0 ? `<div class="head-sub">張ってから ${days}日</div>` : '')
      + note('メモ', x.memo);
  }

  const actions = opts.readonly ? '' : `<div class="rec-actions">${extra}<button type="button" class="btn btn-soft btn-sm" data-act="edit" data-type="${type}" data-id="${x.id}">編集</button><button type="button" class="btn btn-danger btn-sm" data-act="del" data-type="${type}" data-id="${x.id}">削除</button></div>`;
  return `<div class="rec-card act-card"><div class="rec-top"><span class="rec-date">${meta.ico} ${escapeHtml(dateText)}</span><div class="pill-row">${pills}</div></div>${body}${actions}</div>`;
}

let h2hMode = 'opponent';

function setMatchView(view) {
  document.getElementById('tab-match').dataset.view = view;
  document.querySelectorAll('#matchTabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === view)));
}

// 相手ごと・ペアごとの勝敗
function renderHeadToHead() {
  const tabs = document.getElementById('h2hTabs'), box = document.getElementById('h2hList');
  tabs.innerHTML = [['opponent', '相手ごと'], ['partner', 'ペアごと']].map(([k, l]) => `<button type="button" class="chip ${h2hMode === k ? 'active' : ''}" data-h2h="${k}" aria-pressed="${h2hMode === k}">${l}</button>`).join('');
  tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { h2hMode = b.dataset.h2h; renderHeadToHead(); }));
  const groups = new Map();
  sortedActivities('match').forEach(m => { // 新しい順
    let name = '';
    if (h2hMode === 'opponent') name = [m.opponent, m.format === 'singles' ? '' : m.opponent2].map(v => (v || '').trim()).filter(Boolean).sort().join('・');
    else if (m.format === 'doubles') name = (m.partner || '').trim();
    if (!name) return;
    if (!groups.has(name)) groups.set(name, { name, list: [], win: 0, lose: 0 });
    const g = groups.get(name);
    g.list.push(m);
    if (m.result === '勝ち') g.win++;
    if (m.result === '負け') g.lose++;
  });
  const row = g => {
    const rate = g.win + g.lose ? `勝率${Math.round(g.win / (g.win + g.lose) * 100)}%` : '勝敗なし';
    return `<details class="h2h-row"><summary><span class="h2h-name">${escapeHtml(g.name)}</span><span class="h2h-score">${g.win}勝${g.lose}敗<small>${rate}</small></span></summary>`
      + g.list.slice(0, 5).map(m => `<div class="h2h-line">${escapeHtml(formatDateJp(m.date))}　${escapeHtml(m.result || '')}　${escapeHtml(scoreText(m.games) || '')}${m.review ? `<div class="head-sub">${escapeHtml(m.review)}</div>` : ''}</div>`).join('')
      + '</details>';
  };
  const list = [...groups.values()].sort((a, b) => b.list.length - a.list.length);
  box.innerHTML = list.length ? list.map(row).join('')
    : `<div class="hint">${h2hMode === 'opponent' ? '相手の名前を入れて試合を登録すると、ここに勝敗が出ます。' : 'ダブルスでパートナー名を入れて登録すると、ここに勝敗が出ます。'}</div>`;
}

// ホームの「今日の状況」
function renderHomeSummary() {
  const box = document.getElementById('homeSummary');
  if (!box) return;
  const today = getLocalDateStr(), from = weekStartOf(today);
  const events = scheduleEventsForDate(today);
  const minutes = activities.practice.filter(p => p.date >= from && p.date <= today).reduce((a, p) => a + (Number(p.minutes) || 0), 0);
  const gut = sortedActivities('gut').find(g => g.date <= today);
  const days = gut ? Math.round((new Date(`${today}T12:00:00`) - new Date(`${gut.date}T12:00:00`)) / 86400000) : null;
  const tile = (go, label, value, sub, cls = '') => `<button type="button" class="home-tile ${cls}" data-go="${go}"><span class="lbl">${label}</span><strong>${escapeHtml(value)}</strong><span class="sub">${escapeHtml(sub || '\u00a0')}</span></button>`;
  const overdue = !!settings.gutRemindDays && days !== null && days >= settings.gutRemindDays;
  box.innerHTML = tile('calendar', '今日の予定', events.length ? events[0].title : 'なし', events.length ? `${events[0].start || '時間未定'}${events.length > 1 ? `　ほか${events.length - 1}件` : ''}` : '')
    + tile('practice', '今週の練習', minutes ? formatMinutes(minutes) : '0分', loadTimer() && !loadTimer().end ? '⏱ 計測中' : settings.goalWeekMinutes ? `目標 ${formatMinutes(settings.goalWeekMinutes)}` : '')
    + tile('gut', 'ガット', gut ? (days === 0 ? '今日張った' : `${days}日目`) : '未登録', overdue ? 'そろそろ張り替え' : gut ? (gut.racket || '張ってから') : '', overdue ? 'warn' : '');
  renderNextIssue();
  renderCountdown();
  renderBirthdays();
  renderHomeMeasure();
  box.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.go === 'calendar') {
      selectedScheduleDate = today;
      calYear = Number(today.slice(0, 4));
      calMonth = Number(today.slice(5, 7)) - 1;
    }
    switchTab(b.dataset.go);
  }));
}

// いちばん新しい試合の「次の課題」。「できた」を押すまでホームに出す
function renderNextIssue() {
  const box = document.getElementById('homeNext');
  const m = sortedActivities('match').find(x => x.next);
  box.hidden = !m || m.nextDone;
  if (box.hidden) { box.innerHTML = ''; return; }
  box.innerHTML = `<div><span class="lbl">🎯 次の課題（${escapeHtml(formatShortDate(m.date))}の試合）</span><strong>${escapeHtml(m.next)}</strong></div><button type="button" class="btn btn-soft btn-sm">できた</button>`;
  box.querySelector('button').addEventListener('click', () => {
    m.nextDone = true;
    m.updatedAt = new Date().toISOString();
    if (!saveActivities()) { m.nextDone = false; return; }
    captureAutoBackup('update');
    renderNextIssue();
    showToast('おつかれさまです！ 課題を完了にしました');
  });
}

function renderActivityList(type) {
  if (type === 'match') renderHeadToHead();
  const items = sortedActivities(type);
  document.getElementById(`${type}Count`).textContent = `${items.length}件`;
  document.getElementById(`${type}List`).innerHTML = items.length
    ? items.slice(0, 20).map(x => activityCardHtml(type, x)).join('')
      + (items.length > 20 ? `<button type="button" class="btn btn-soft btn-sm full-btn" data-act="all" data-type="${type}">すべて見る（${items.length}件）</button>` : '')
    : '<div class="chart-empty">まだ記録がありません</div>';
}

function updateDatalists() {
  const fill = (id, values) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = [...new Set(values.filter(Boolean))].slice(0, 40).map(v => `<option value="${escapeHtml(v)}"></option>`).join('');
  };
  const matches = sortedActivities('match');
  const guts = sortedActivities('gut');
  fill('opponentOptions', [...settings.friends.map(f => f.name), ...matches.flatMap(x => [x.opponent, x.opponent2])]);
  fill('playerOptions', [settings.nickname, ...settings.friends.map(f => f.name), ...matches.flatMap(x => [x.me, x.partner])]);
  fill('placeOptions', [...settings.favoritePlaces, ...sortedActivities('practice').map(x => x.place), ...scheduleEvents.map(e => e.place)]);
  fill('racketOptions', guts.map(x => x.racket));
  fill('stringOptions', guts.flatMap(x => [x.string, x.stringCross]));
  fill('categoryOptions', ['試合', '技術', '体づくり', '生活', ...activities.goal.map(g => g.category)]);
}

// ====== 入力フォーム ======
function renderSegmented(containerId, options, current, onPick) {
  const box = document.getElementById(containerId);
  box.innerHTML = options.map(([v, label]) => `<button type="button" role="radio" class="segment ${String(current) === String(v) ? 'active' : ''}" data-v="${v}" aria-checked="${String(current) === String(v)}">${label}</button>`).join('');
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => onPick(b.dataset.v)));
}

function renderChoice(containerId, options, current, onPick) {
  const box = document.getElementById(containerId);
  box.innerHTML = options.map(o => `<button type="button" class="chip ${current === o[0] ? 'active' : ''}" data-v="${o[0]}" aria-pressed="${current === o[0]}">${o[1]}</button>`).join('');
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => onPick(b.dataset.v)));
}

function renderMatchControls() {
  renderMatchFriends();
  renderSegmented('mFormat', [['singles', 'シングルス'], ['doubles', 'ダブルス']], matchFormat, (v) => {
    matchFormat = v; actDirty.match = true; renderMatchControls();
  });
  renderSegmented('mSets', [[1, '1セット'], [2, '2セット'], [3, '3セット']], matchSets, (v) => {
    matchSets = Number(v); actDirty.match = true; renderMatchControls(); autoJudgeMatch();
  });
  document.querySelectorAll('#matchForm .dbl').forEach(el => { el.style.display = matchFormat === 'doubles' ? '' : 'none'; });
  document.querySelectorAll('#mScoreRows .score-line').forEach(el => { el.style.display = Number(el.dataset.set) <= matchSets ? '' : 'none'; });
  renderMatchResult();
}

function renderMatchResult() {
  const options = [['勝ち', '勝ち'], ['負け', '負け']];
  if (matchSets === 2 || matchResult === '引き分け') options.push(['引き分け', '引き分け']);
  renderChoice('mResult', options, matchResult, (v) => {
    matchResult = matchResult === v ? '' : v;
    matchResultManual = matchResult !== '';
    actDirty.match = true;
    renderMatchResult();
  });
  renderChoice('mRetired', [['', 'なし'], ['self', '自分が棄権'], ['opponent', '相手が棄権']], matchRetired, (v) => {
    matchRetired = v;
    actDirty.match = true;
    matchResultManual = false;
    autoJudgeMatch();
  });
  updateGameCount();
}

function updateGameCount() {
  const c = gameCount(readGames());
  const el = document.getElementById('mGameCount');
  el.textContent = c.win + c.lose || matchResult
    ? `ゲームカウント ${c.win}-${c.lose}${matchResult ? `　${matchResult}` : ''}${matchRetired ? '（途中棄権）' : ''}`
    : '';
  el.className = `game-count ${matchResult === '勝ち' ? 'win' : matchResult === '負け' ? 'lose' : ''}`;
}

function autoJudgeMatch() {
  if (!matchResultManual) matchResult = judgeGames(readGames(), matchSets, matchRetired);
  renderMatchResult();
}

function readGames() {
  return [1, 2, 3].map(i => i <= matchSets
    ? [toNumOrNull(fieldVal(`mG${i}a`)), toNumOrNull(fieldVal(`mG${i}b`))]
    : [null, null]);
}

// ====== 得点カウンター ======
let counter = null; // { rule, sets, games, a, b, history, first, side }
let counterLock = null;
const counterKey = () => pkey('badminton_counter_v1');
const COUNTER_CAPS = { 21: 30, 15: 21, 11: 15 };
const COUNTER_REST = { 21: 11, 15: 8 }; // どちらかが先にこの点になったら休憩

function defaultCounterRule() {
  const saved = Number(localStorage.getItem('badminton_counter_rule'));
  return COUNTER_CAPS[saved] ? saved : (getLocalDateStr() >= '2027-01-04' ? 15 : 21);
}

// 1ゲームの勝者（'a'=自分 / 'b'=相手 / ''=まだ）
function counterGameWinner(a, b, rule) {
  const cap = COUNTER_CAPS[rule];
  if (a === cap || (a >= rule && a - b >= 2)) return 'a';
  if (b === cap || (b >= rule && b - a >= 2)) return 'b';
  return '';
}

function counterMatchOver(c) {
  if (c.sets === 2) return c.games.length >= 2;
  const need = Math.floor(c.sets / 2) + 1;
  return c.games.filter(g => g[0] > g[1]).length >= need || c.games.filter(g => g[1] > g[0]).length >= need;
}

const COUNTER_NAME_IDS = ['mMe', 'mPartner', 'mOpponent', 'mOpponent2'];

function saveCounter() {
  counter.names = COUNTER_NAME_IDS.map(id => fieldVal(id).trim());
  try { localStorage.setItem(counterKey(), JSON.stringify(counter)); } catch { /* 保存できなくても数え続ける */ }
}

async function keepScreenOn() {
  try { counterLock = await navigator.wakeLock?.request('screen'); } catch { counterLock = null; }
}

async function openCounter() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(counterKey())); } catch { saved = null; }
  const usable = saved && Array.isArray(saved.games) && Array.isArray(saved.history)
    && (saved.a || saved.b || saved.games.length);
  if (usable) {
    const score = [...saved.games.map(g => `${g[0]}-${g[1]}`), `${saved.a}-${saved.b}`].join('、');
    const fresh = await askConfirm(`前に数えた点が残っています（${score}）。`, { title: '得点カウンター', okText: '最初から', cancelText: '続きから' });
    if (fresh) {
      newCounter();
    } else {
      counter = saved;
      // 続きから：名前の欄が空なら、数えていたときの名前を戻す
      if (saved.names && COUNTER_NAME_IDS.slice(1).every(id => !fieldVal(id).trim())) {
        COUNTER_NAME_IDS.forEach((id, i) => { if (saved.names[i]) setField(id, saved.names[i]); });
        if (saved.doubles !== undefined) matchFormat = saved.doubles ? 'doubles' : 'singles';
        actDirty.match = true;
        renderMatchControls();
      }
    }
    saveCounter();
  } else {
    newCounter();
  }
  let box = document.getElementById('scoreCounter');
  if (!box) {
    box = document.createElement('div');
    box.id = 'scoreCounter';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '得点カウンター');
    box.addEventListener('click', onCounterClick);
    box.addEventListener('change', onCounterRule);
    document.body.appendChild(box);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && box.classList.contains('active')) keepScreenOn(); });
  }
  box.classList.add('active');
  document.body.style.overflow = 'hidden';
  keepScreenOn();
  renderCounter();
}

// right は、各チームで右コートにいる人（0 か 1）
function newCounter() {
  counter = { rule: defaultCounterRule(), sets: matchSets, games: [], a: 0, b: 0, history: [], first: 'a', side: 'a', doubles: matchFormat === 'doubles', right: { a: 0, b: 0 }, rest: false };
}

function closeCounter() {
  document.getElementById('scoreCounter').classList.remove('active');
  document.body.style.overflow = '';
  counterLock?.release().catch(() => {});
  counterLock = null;
}

function counterPlayers() {
  const name = (id, alt) => fieldVal(id).trim() || alt;
  return {
    a: [name('mMe', '自分'), name('mPartner', '相方')],
    b: [name('mOpponent', counter.doubles ? '相手A' : '相手'), name('mOpponent2', '相手B')]
  };
}

function counterNames() {
  const p = counterPlayers();
  const join = list => counter.doubles ? list.join('・') : list[0];
  return { a: join(p.a), b: join(p.b) };
}

function renderCounter() {
  const c = counter, box = document.getElementById('scoreCounter'), names = counterNames(), players = counterPlayers();
  const winner = counterGameWinner(c.a, c.b, c.rule);
  const over = counterMatchOver(c);
  const started = c.history.length > 0;
  const server = started ? c.side : c.first;
  const even = c[server] % 2 === 0;
  const court = even ? '右' : '左';
  const right = c.right || { a: 0, b: 0 };
  const serverName = players[server][even ? right[server] : 1 - right[server]];
  const serveText = c.doubles ? `🏸 ${serverName}（${court}から）` : `🏸 サーブ（${court}）`;
  const won = k => c.games.filter(g => (k === 'a' ? g[0] > g[1] : g[1] > g[0])).length;
  const panel = k => `<button type="button" class="sc-side sc-${k}" data-sc="${k}" ${winner || over || c.rest ? 'disabled' : ''}>
      <span class="sc-name">${escapeHtml(names[k])}</span>
      <span class="sc-point">${c[k]}</span>
      <span class="sc-won">取ったゲーム ${won(k)}</span>
      <span class="sc-serve">${server === k && !winner && !over ? escapeHtml(serveText) : '\u00a0'}</span>
    </button>`;
  let message = '';
  if (over) message = `<strong>試合終了</strong><button type="button" class="btn btn-primary" data-sc="apply">スコアを試合記録に入れる</button>`;
  else if (winner) message = `<strong>第${c.games.length + 1}ゲーム：${escapeHtml(names[winner])}の勝ち</strong><button type="button" class="btn btn-primary" data-sc="next">ゲームを確定して次へ</button>`;
  else if (c.rest) message = `<strong class="sc-rest">☕ 休憩</strong><button type="button" class="btn btn-primary" data-sc="resume">再開</button>`;
  // ダブルスは各ゲームの始めに、サーブする人と受ける人を選べる
  const other = server === 'a' ? 'b' : 'a';
  const format = !started && !c.games.length
    ? `<div class="sc-pick"><button type="button" class="sc-btn" data-sc="format">${c.doubles ? 'ダブルス' : 'シングルス'}（タップで切り替え）</button></div>`
    : '';
  const pick = c.doubles && !c.a && !c.b && !over
    ? `<div class="sc-pick"><button type="button" class="sc-btn" data-sc="pickServer">サーブ：${escapeHtml(players[server][right[server]])} ⇄</button><button type="button" class="sc-btn" data-sc="pickReceiver">レシーブ：${escapeHtml(players[other][right[other]])} ⇄</button></div>`
    : '';
  box.innerHTML = `
    <div class="sc-head">
      <button type="button" class="sc-btn" data-sc="close">閉じる</button>
      <strong>${over ? '試合終了' : `第${c.games.length + 1}ゲーム`}</strong>
      <select id="scRule" class="sc-btn" aria-label="何点先取か" ${started || c.games.length ? 'disabled' : ''}>
        ${[21, 15, 11].map(n => `<option value="${n}" ${n === c.rule ? 'selected' : ''}>${n}点</option>`).join('')}
      </select>
    </div>
    <div class="sc-games">${c.games.map(g => `<span>${g[0]}-${g[1]}</span>`).join('') || '<span>点が入った側をタップ</span>'}</div>
    <div class="sc-tools">
    <div class="sc-pick">
      <button type="button" class="sc-btn" data-sc="swap">⇄ 左右入れ替え</button>
      <button type="button" class="sc-btn" data-sc="voice" aria-pressed="${voiceOn()}">${voiceOn() ? '🔊 読み上げ中' : '🔇 読み上げ'}</button>
      <button type="button" class="sc-btn" data-sc="names">👥 名前</button>
    </div>
    ${format}${pick}
    </div>
    <div class="sc-board">${c.swapped ? panel('b') + panel('a') : panel('a') + panel('b')}</div>
    <div class="sc-message" aria-live="polite">${message}</div>
    <div class="sc-foot">
      <button type="button" class="sc-btn" data-sc="undo" ${started ? '' : 'disabled'}>↩ 1つ戻す</button>
      ${!started && !c.games.length ? '<button type="button" class="sc-btn" data-sc="serve">最初のサーブを交代</button>' : '<button type="button" class="sc-btn" data-sc="reset">最初から</button>'}
      ${!over && (started || c.games.length) ? '<button type="button" class="sc-btn" data-sc="apply">途中で終える</button>' : ''}
    </div>`;
}

function onCounterRule(e) {
  if (e.target.id !== 'scRule') return;
  counter.rule = Number(e.target.value);
  try { localStorage.setItem('badminton_counter_rule', String(counter.rule)); } catch { /* 次回は初期値になる */ }
  saveCounter();
  renderCounter();
}

async function onCounterClick(e) {
  const act = e.target.closest('[data-sc]')?.dataset.sc;
  if (!act) return;
  const c = counter;
  // 1つ戻す用に、操作前の状態を残す
  c.right = c.right || { a: 0, b: 0 };
  const snapshot = () => c.history.push([c.a, c.b, c.side, c.games.map(g => [...g]), { ...c.right }]);
  const serving = () => (c.history.length ? c.side : c.first);
  if (act === 'a' || act === 'b') {
    if (c.rest || counterGameWinner(c.a, c.b, c.rule) || counterMatchOver(c)) return;
    const server = serving();
    snapshot();
    c[act]++;
    // サーブ側が得点したら、ペアの左右が入れ替わる
    if (act === server) c.right[act] = 1 - c.right[act];
    c.side = act;
    const other = act === 'a' ? 'b' : 'a';
    c.rest = c[act] === COUNTER_REST[c.rule] && c[other] < c[act];
    navigator.vibrate?.(c.rest ? [300, 150, 300] : 30);
  } else if (act === 'swap') {
    c.swapped = !c.swapped;
  } else if (act === 'voice') {
    toggleVoice();
  } else if (act === 'names') {
    pickCounterNames();
    return;
  } else if (act === 'format') {
    c.doubles = !c.doubles;
    c.right = { a: 0, b: 0 };
    matchFormat = c.doubles ? 'doubles' : 'singles';
    renderMatchControls();
  } else if (act === 'resume') {
    c.rest = false;
  } else if (act === 'pickServer' || act === 'pickReceiver') {
    const k = act === 'pickServer' ? serving() : (serving() === 'a' ? 'b' : 'a');
    c.right[k] = 1 - c.right[k];
  } else if (act === 'next') {
    snapshot();
    c.side = counterGameWinner(c.a, c.b, c.rule);
    c.games.push([c.a, c.b]);
    if (!counterMatchOver(c)) { c.a = 0; c.b = 0; }
  } else if (act === 'undo') {
    const last = c.history.pop();
    if (!last) return;
    [c.a, c.b, c.side, c.games] = last;
    c.right = last[4] || c.right;
    c.rest = false;
  } else if (act === 'serve') {
    c.first = c.first === 'a' ? 'b' : 'a';
  } else if (act === 'reset') {
    if (!await askConfirm('数えた点をすべて消して、最初からにします。', { okText: '最初からにする', danger: true })) return;
    newCounter();
  } else if (act === 'close') {
    closeCounter();
    return;
  } else if (act === 'apply') {
    applyCounter();
    return;
  }
  saveCounter();
  renderCounter();
  if (act === 'a' || act === 'b' || act === 'undo' || act === 'next') speakScore();
}

async function applyCounter() {
  const c = counter;
  const games = c.games.map(g => [...g]);
  if (!counterMatchOver(c) && (c.a || c.b)) games.push([c.a, c.b]);
  if (scoreText(readGames()) && !await askConfirm('入力済みのスコアを、カウンターの点で置き換えます。', { okText: '置き換える' })) return;
  matchSets = Math.max(c.sets, games.length);
  if (typeof c.doubles === 'boolean') matchFormat = c.doubles ? 'doubles' : 'singles';
  [1, 2, 3].forEach(i => {
    setField(`mG${i}a`, games[i - 1]?.[0]);
    setField(`mG${i}b`, games[i - 1]?.[1]);
  });
  matchResultManual = false;
  actDirty.match = true;
  renderMatchControls();
  autoJudgeMatch();
  try { localStorage.removeItem(counterKey()); } catch { /* 次に開いたときに残るだけ */ }
  closeCounter();
  if (currentTab !== 'match') switchTab('match');
  showToast('スコアを入れました。確認して「登録」を押してください');
}

// 前回の試合の形式と名前だけを入れる（スコアとメモはコピーしない）
function copyLastMatch() {
  const last = sortedActivities('match').find(m => m.id !== actEditing.match);
  if (!last) { showToast('コピーできる試合がまだありません'); return; }
  matchFormat = last.format || (last.partner || last.opponent2 ? 'doubles' : 'singles');
  matchSets = last.setCount || matchSets;
  setField('mMe', last.me);
  setField('mPartner', last.partner);
  setField('mOpponent', last.opponent);
  setField('mOpponent2', last.opponent2);
  actDirty.match = true;
  renderMatchControls();
  showToast(`${formatShortDate(last.date)}の試合からコピーしました`);
}

// 試合画面の「大会を追加」
async function addTournamentFromMatch() {
  fillTournamentSelect('');
  const name = await askText('大会を追加', '', { message: '試合の日付で大会を登録します。順位などは「大会」画面であとから入れられます。', okText: '追加', maxLength: 60 });
  if (!name || !name.trim()) return;
  const now = new Date().toISOString();
  const item = normalizeActivity('tournament', { name: name.trim(), date: fieldVal('mDate') || getLocalDateStr(), event: '', rank: '', result: '', createdAt: now, updatedAt: now });
  activities.tournament.push(item);
  if (!saveActivities()) { activities.tournament.pop(); return; }
  fillTournamentSelect(item.id);
  actDirty.match = true;
  captureAutoBackup('save');
  showToast('大会を追加しました');
}

function fillTournamentSelect(selected) {
  const sel = document.getElementById('mTournament');
  sel.innerHTML = '<option value="">大会なし</option>' + sortedActivities('tournament')
    .map(t => `<option value="${t.id}">${escapeHtml(`${formatShortDate(t.date)} ${t.name}`)}</option>`).join('') + '<option value="__new__">＋ 大会を追加…</option>';
  sel.onchange = () => { if (sel.value === '__new__') addTournamentFromMatch(); };
  sel.value = [...sel.options].some(o => o.value === selected) ? selected : '';
}

function renderGoalControls() {
  renderChoice('gStatus', [['未着手', '未着手'], ['挑戦中', '挑戦中'], ['達成', '達成']], goalStatus, (v) => {
    goalStatus = v;
    if (v === '達成') { setField('gProgress', 100); if (!fieldVal('gCompletedAt')) setField('gCompletedAt', getLocalDateStr()); }
    else if (v === '未着手') setField('gProgress', 0);
    else if (Number(fieldVal('gProgress')) >= 100) setField('gProgress', 90);
    actDirty.goal = true;
    renderGoalControls();
  });
  renderChoice('gTerm', [['short', '短期'], ['long', '長期']], goalTerm, (v) => {
    goalTerm = goalTerm === v ? '' : v;
    actDirty.goal = true;
    renderGoalControls();
  });
  const metric = fieldVal('gMetric');
  document.getElementById('gTargetWrap').style.display = metric ? '' : 'none';
  document.getElementById('gProgressWrap').style.display = metric ? 'none' : '';
  document.getElementById('gCompletedWrap').style.display = goalStatus === '達成' ? '' : 'none';
  if (metric) {
    const cur = goalCurrent({ metric, startDate: getLocalDateStr(), date: fieldVal('gDeadline') });
    document.getElementById('gTargetHint').textContent = metric === 'practiceMinutes'
      ? '目標を作った日から期限までに記録した練習時間を合計します。'
      : `今の値：${cur ?? '記録がありません'}。健康記録を保存すると達成度が自動で変わります。`;
  }
  updateProgressText();
}

function updateProgressText() {
  document.getElementById('gProgressText').textContent = `${fieldVal('gProgress')}%`;
}

function renderPracticeMenuChips() {
  const wrap = document.getElementById('pMenuChips');
  const names = (settings.customMenus || []).filter(i => !i.hidden).map(i => i.name);
  practiceMenus.forEach(n => { if (!names.includes(n)) names.push(n); });
  const fav = new Set(settings.favoriteMenus);
  names.sort((a, b) => fav.has(b) - fav.has(a));
  wrap.innerHTML = names.length
    ? names.map(n => `<button type="button" class="chip ${practiceMenus.has(n) ? 'active' : ''}" data-v="${escapeHtml(n)}" aria-pressed="${practiceMenus.has(n)}">${fav.has(n) ? '★ ' : ''}${escapeHtml(n)}</button>`).join('')
    : '<div class="hint">「カスタマイズ」から項目を表示できます。</div>';
  wrap.querySelectorAll('.chip').forEach(btn => btn.addEventListener('click', () => {
    const v = btn.dataset.v;
    if (practiceMenus.has(v)) practiceMenus.delete(v); else practiceMenus.add(v);
    btn.classList.toggle('active', practiceMenus.has(v));
    btn.setAttribute('aria-pressed', practiceMenus.has(v));
    actDirty.practice = true;
  }));

  const places = document.getElementById('pPlaceChips');
  places.innerHTML = settings.favoritePlaces.map(p => `<button type="button" class="chip" data-v="${escapeHtml(p)}">📍 ${escapeHtml(p)}</button>`).join('');
  places.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { setField('pPlace', b.dataset.v); actDirty.practice = true; }));
}

function practiceTotals() {
  const today = getLocalDateStr();
  const weekFrom = weekStartOf(today);
  const sum = (list) => list.reduce((n, x) => n + (x.minutes || 0), 0);
  return {
    week: sum(activitiesInRange('practice', weekFrom, addDaysStr(weekFrom, 6))),
    month: sum(activities.practice.filter(x => x.date.slice(0, 7) === today.slice(0, 7)))
  };
}

function practiceGoalHtml() {
  const t = practiceTotals();
  const row = (label, done, goalMin) => {
    if (!goalMin) return `<div class="time-goal-row"><div class="time-goal-head"><span>${label}</span><strong>${formatMinutes(done)}</strong></div></div>`;
    const p = Math.min(100, Math.round(done / goalMin * 100));
    return `<div class="time-goal-row"><div class="time-goal-head"><span>${label}</span><strong>${formatMinutes(done)} / ${formatMinutes(goalMin)}（${p}%）</strong></div><div class="progress-track"><div class="progress-fill ${p >= 100 ? 'done' : ''}" style="width:${p}%"></div></div></div>`;
  };
  return row('今週の練習', t.week, settings.goalWeekMinutes) + row('今月の練習', t.month, settings.goalMonthMinutes);
}

function renderPracticeGoalBox() {
  const box = document.getElementById('practiceGoalBox');
  box.innerHTML = practiceGoalHtml()
    + ((settings.goalWeekMinutes || settings.goalMonthMinutes) ? '' : '<button type="button" class="btn btn-outline btn-xs" onclick="openSettingsSheet(\'myProfileSection\')">練習時間の目標を設定</button>');
}

function calcPracticeMinutes() {
  const s = fieldVal('pStart'), e = fieldVal('pEnd');
  if (!s || !e) return;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = toMin(e) - toMin(s);
  if (diff < 0) diff += 1440;   // 23:30〜00:30 のような日またぎ
  setField('pMinutes', diff > 0 ? diff : '');
  document.getElementById('pOvernightHint').style.display = toMin(e) < toMin(s) ? '' : 'none';
}

function renderGutControls() {
  renderSegmented('sMethod', [['normal', '通常'], ['hybrid', 'ハイブリッド']], gutMethod, (v) => {
    gutMethod = v; actDirty.gut = true; renderGutControls();
  });
  const hybrid = gutMethod === 'hybrid';
  document.getElementById('sString').placeholder = hybrid ? 'ストリング名（縦糸）' : 'ストリング名';
  document.getElementById('sStringCross').style.display = hybrid ? '' : 'none';
}

function showGutInfo() {
  showAlert('通常：縦糸と横糸に同じストリングを張ります。\n\nハイブリッド：縦糸と横糸に違うストリングを張ります。反発や打球感を調整したいときに使います。\n\nテンションはポンド（lbs）で入力します。', '貼り方について');
}

function copyLastGut() {
  const last = sortedActivities('gut').find(g => g.id !== actEditing.gut);
  if (!last) { showToast('コピーできる前回の記録がありません'); return; }
  setField('sRacket', last.racket);
  gutMethod = last.method;
  setField('sString', last.string);
  setField('sStringCross', last.stringCross);
  setField('sTensionMain', last.tensionMain);
  setField('sTensionCross', last.tensionCross);
  actDirty.gut = true;
  renderGutControls();
  showToast(`${formatShortDate(last.date)} の内容をコピーしました`);
}

// ---- 食事と健康記録の連動 ----
function foodHealthRecord(date, healthId = '') {
  const day = records.filter(r => r.date === date).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return day.find(r => r.id === healthId)
    || day.find(r => r.timing === '朝')
    || day.find(r => r.weight !== null || r.bodyFat !== null)
    || day[0] || null;
}

function prefillFoodBody() {
  const rec = foodHealthRecord(fieldVal('fDate'));
  setField('fWeight', rec?.weight);
  setField('fBodyFat', rec?.bodyFat);
  document.getElementById('fLinkHint').textContent = rec && (rec.weight !== null || rec.bodyFat !== null)
    ? 'この日の健康記録の値を表示しています。変更すると健康記録も更新されます。'
    : '登録すると健康記録（分析グラフ）にも反映されます。';
}

function syncFoodToHealth(item) {
  if (item.weight === null && item.bodyFat === null) return false;
  let rec = foodHealthRecord(item.date, item.healthId);
  if (rec) {
    item.healthId = rec.id;
    if ((item.weight === null || rec.weight === item.weight) && (item.bodyFat === null || rec.bodyFat === item.bodyFat)) return false;
    if (item.weight !== null) rec.weight = item.weight;
    if (item.bodyFat !== null) rec.bodyFat = item.bodyFat;
    if (rec.autoBmi !== false && rec.height > 50 && rec.weight) rec.bmi = Number((rec.weight / ((rec.height / 100) ** 2)).toFixed(1));
    rec.updatedAt = new Date().toISOString();
  } else {
    rec = normalizeRecord({ id: newId('rec_food'), date: item.date, weight: item.weight, bodyFat: item.bodyFat, source: 'food' });
    records.push(rec);
    item.healthId = rec.id;
  }
  saveRecords();
  return true;
}

// ---- フォームの共通処理 ----
function setEditUi(type, editing) {
  // 食事は1日1件なので「新規入力に戻る」は出さない（同じ日の内容を空で上書きしないため）
  document.getElementById(`${type}EditBanner`).style.display = editing && type !== 'food' ? 'flex' : 'none';
  const ref = REF_SCREENS.includes(type);
  document.getElementById(`${type}SaveBtn`).textContent = ref
    ? (editing ? '更新' : '登録')
    : (editing ? '変更を保存する' : `${ACTIVITY_META[type].name}を保存する`);
}

function updateRefDate(type) {
  if (type === 'gut') { setField('sDateBody', fieldVal('sDate')); setField('gutRemind', String(settings.gutRemindDays)); }
  const label = document.getElementById(`${ACT_DATE_FIELD[type]}Text`);
  if (label) label.textContent = formatDateKanji(fieldVal(ACT_DATE_FIELD[type]));
}

function markActivityClean(type) {
  actBaseline[type] = JSON.stringify(readActivityForm(type));
}

function isActivityChanged(type) {
  return actBaseline[type] !== undefined && actBaseline[type] !== JSON.stringify(readActivityForm(type));
}

function resetActivityForm(type) {
  actEditing[type] = null;
  actDirty[type] = false;
  document.getElementById(`${type}Form`).reset();
  const today = getLocalDateStr();
  if (type === 'match') {
    friendTarget = null;
    setField('mDate', today);
    setField('mMe', settings.nickname);
    const last = sortedActivities('match')[0];
    matchFormat = last?.format || 'singles';
    matchSets = last?.setCount || 3;
    matchRetired = '';
    matchResult = '';
    matchResultManual = false;
    fillTournamentSelect('');
    document.getElementById('mMoreBox').open = false;
    renderMatchControls();
  } else if (type === 'practice') {
    setField('pDate', today);
    practiceMenus = new Set();
    practiceSourceEventId = '';
    document.getElementById('pOvernightHint').style.display = 'none';
    renderPracticeMenuChips();
  } else if (type === 'goal') {
    goalStatus = '未着手';
    goalTerm = '';
    setField('gProgress', 0);
    renderGoalControls();
  } else if (type === 'tournament') {
    setField('tDate', today);
  } else if (type === 'food') {
    setField('fDate', today);
    prefillFoodBody();
  } else {
    setField('sDate', today);
    gutMethod = 'normal';
    renderGutControls();
  }
  updateRefDate(type);
  setEditUi(type, false);
  markActivityClean(type);
}

function fillActivityForm(type, x) {
  resetActivityForm(type);
  actEditing[type] = x.id;
  if (type === 'match') {
    setField('mDate', x.date);
    setField('mMe', x.me);
    setField('mPartner', x.partner);
    setField('mOpponent', x.opponent);
    setField('mOpponent2', x.opponent2);
    matchFormat = x.format || (x.partner || x.opponent2 ? 'doubles' : 'singles');
    const filled = x.games.reduce((n, g, i) => (g[0] !== null || g[1] !== null ? i + 1 : n), 0);
    matchSets = Math.max(x.setCount || filled || 3, filled);
    x.games.forEach((g, i) => { setField(`mG${i + 1}a`, g[0]); setField(`mG${i + 1}b`, g[1]); });
    matchResult = x.result;
    matchRetired = x.retired;
    matchResultManual = x.result !== judgeGames(x.games, matchSets, x.retired);
    fillTournamentSelect(x.tournamentId);
    document.getElementById('mMoreBox').open = !!(x.tournamentId || x.retired || (x.result && !scoreText(x.games)));
    setField('mReview', x.review);
    setField('mNext', x.next);
    renderMatchControls();
  } else if (type === 'practice') {
    setField('pDate', x.date);
    setField('pStart', x.start);
    setField('pEnd', x.end);
    setField('pMinutes', x.minutes);
    setField('pPlace', x.place);
    practiceMenus = new Set(x.menus);
    practiceSourceEventId = x.sourceEventId;
    renderPracticeMenuChips();
    setField('pContent', x.content);
    setField('pReview', x.review);
  } else if (type === 'goal') {
    setField('gTitle', x.title);
    setField('gDetail', x.detail);
    setField('gDeadline', x.date);
    setField('gCategory', x.category);
    setField('gMetric', x.metric);
    setField('gTarget', x.target);
    setField('gCompletedAt', x.completedAt);
    goalStatus = x.status;
    goalTerm = x.term;
    setField('gProgress', x.progress);
    renderGoalControls();
  } else if (type === 'tournament') {
    setField('tName', x.name);
    setField('tDate', x.date);
    setField('tEvent', x.event);
    setField('tRank', x.rank);
    setField('tResult', x.result);
  } else if (type === 'food') {
    setField('fDate', x.date);
    const v = foodValues(x);
    const rec = foodHealthRecord(x.date, x.healthId); // あとから健康記録を入れた日も値を表示する
    setField('fWeight', v.weight ?? rec?.weight);
    setField('fBodyFat', v.bodyFat ?? rec?.bodyFat);
    MEALS.forEach(([k]) => setField(`f_${k}`, x[k]));
    document.getElementById('fLinkHint').textContent = 'この日の登録内容を表示しています。追記して「更新」を押せます。';
  } else {
    setField('sDate', x.date);
    setField('sRacket', x.racket);
    gutMethod = x.method;
    setField('sString', x.string);
    setField('sStringCross', x.stringCross);
    setField('sTensionMain', x.tensionMain);
    setField('sTensionCross', x.tensionCross);
    setField('sMemo', x.memo);
    renderGutControls();
  }
  updateRefDate(type);
  setEditUi(type, true);
  markActivityClean(type);
}

// 食事は1日1件。日付を選ぶとその日の内容を開く
function loadFoodForDate(date) {
  const existing = sortedActivities('food').find(x => x.date === date);
  if (existing) { fillActivityForm('food', existing); return; }
  resetActivityForm('food');
  setField('fDate', date);
  prefillFoodBody();
  updateRefDate('food');
  markActivityClean('food');
}

function openActivity(type, id = null, date = '') {
  if (id) {
    const item = activities[type].find(x => x.id === id);
    if (!item) return;
    fillActivityForm(type, item);
  } else if (date) {
    if (type === 'food') {
      loadFoodForDate(date);
    } else {
      resetActivityForm(type);
      setField(ACT_DATE_FIELD[type], date);
      updateRefDate(type);
    }
  }
  actDirty[type] = true;
  switchTab(type);
}

function showActivityScreen(type) {
  // 未入力のまま開き直したときは、日付を今日に戻す
  if (!actEditing[type] && !actDirty[type] && !isActivityChanged(type)) {
    if (type === 'food') loadFoodForDate(getLocalDateStr()); else resetActivityForm(type);
  } else if (actEditing[type] && !isActivityChanged(type) && !actDirty[type]) {
    const item = activities[type].find(x => x.id === actEditing[type]);
    if (item) fillActivityForm(type, item); else resetActivityForm(type);
  }
  updateDatalists();
  if (type === 'match') { setMatchView('form'); fillTournamentSelect(fieldVal('mTournament')); }
  if (type === 'practice') { renderPracticeMenuChips(); renderPracticeGoalBox(); renderTimer(); }
  renderActivityList(type);
}

function readActivityForm(type) {
  if (type === 'match') {
    const doubles = matchFormat === 'doubles';
    return {
      date: fieldVal('mDate'), format: matchFormat, setCount: matchSets,
      me: fieldVal('mMe').trim(), partner: doubles ? fieldVal('mPartner').trim() : '',
      opponent: fieldVal('mOpponent').trim(), opponent2: doubles ? fieldVal('mOpponent2').trim() : '',
      games: readGames(), result: matchResult, retired: matchRetired,
      tournamentId: fieldVal('mTournament') === '__new__' ? '' : fieldVal('mTournament'), review: fieldVal('mReview').trim(), next: fieldVal('mNext').trim()
    };
  }
  if (type === 'practice') {
    return {
      date: fieldVal('pDate'), start: fieldVal('pStart'), end: fieldVal('pEnd'), minutes: toNumOrNull(fieldVal('pMinutes')),
      place: fieldVal('pPlace').trim(), menus: [...practiceMenus], content: fieldVal('pContent').trim(), review: fieldVal('pReview').trim(),
      sourceEventId: practiceSourceEventId
    };
  }
  if (type === 'goal') {
    const metric = fieldVal('gMetric');
    return {
      title: fieldVal('gTitle').trim(), detail: fieldVal('gDetail').trim(), date: fieldVal('gDeadline'), status: goalStatus,
      progress: Number(fieldVal('gProgress')), term: goalTerm, category: fieldVal('gCategory').trim(), metric,
      target: metric ? toNumOrNull(fieldVal('gTarget')) : null, completedAt: goalStatus === '達成' ? fieldVal('gCompletedAt') : ''
    };
  }
  if (type === 'tournament') {
    return { name: fieldVal('tName').trim(), date: fieldVal('tDate'), event: fieldVal('tEvent').trim(), rank: fieldVal('tRank').trim(), result: fieldVal('tResult').trim() };
  }
  if (type === 'food') {
    const out = { date: fieldVal('fDate'), weight: toNumOrNull(fieldVal('fWeight')), bodyFat: toNumOrNull(fieldVal('fBodyFat')) };
    MEALS.forEach(([k]) => { out[k] = fieldVal(`f_${k}`).trim(); });
    return out;
  }
  return {
    date: fieldVal('sDate'), racket: fieldVal('sRacket').trim(), method: gutMethod, string: fieldVal('sString').trim(),
    stringCross: gutMethod === 'hybrid' ? fieldVal('sStringCross').trim() : '',
    tensionMain: toNumOrNull(fieldVal('sTensionMain')), tensionCross: toNumOrNull(fieldVal('sTensionCross')), memo: fieldVal('sMemo').trim()
  };
}

function hasActivityContent(type, d) {
  if (type === 'match') return !!(d.opponent || d.opponent2 || d.result || d.review || d.next || scoreText(d.games));
  if (type === 'practice') return !!(d.menus.length || d.content || d.minutes || d.place || d.review || d.start);
  if (type === 'goal') return !!d.title;
  if (type === 'tournament') return !!d.name;
  if (type === 'food') return d.weight !== null || d.bodyFat !== null || MEALS.some(([k]) => d[k]);
  return !!(d.racket || d.string || d.stringCross || d.tensionMain !== null || d.tensionCross !== null || d.memo);
}

function checkActivity(type, d) {
  if (type === 'goal') {
    if (!d.title) return '目標を入力してください';
    return d.metric && d.target === null ? '連動する目標の数値を入力してください' : '';
  }
  if (!d.date) return type === 'tournament' ? '開催日を選んでください' : '日付を選んでください';
  if (type === 'practice' && d.start && d.start === d.end) return '開始と終了が同じ時刻です';
  if (hasActivityContent(type, d)) return '';
  return {
    match: '対戦相手かスコアを入力してください',
    practice: '練習内容か時間を入力してください',
    tournament: '大会名を入力してください',
    food: '体重か食事の内容を入力してください',
    gut: 'ラケット名・ストリング名・テンションのどれかを入力してください'
  }[type];
}

function submitActivity(type) {
  const data = readActivityForm(type);
  const error = checkActivity(type, data);
  if (error) { showToast(error); return; }
  const list = activities[type];
  let idx = list.findIndex(x => x.id === actEditing[type]);
  // 食事は同じ日の記録があれば上書きする（二重登録を防ぐ）
  if (type === 'food' && (idx < 0 || list[idx].date !== data.date)) {
    const same = list.findIndex(x => x.date === data.date);
    if (same >= 0) idx = same;
  }
  const prev = idx >= 0 ? list[idx] : null;
  if (type === 'goal') {
    data.startDate = prev?.startDate || getLocalDateStr();
    if (data.metric === 'weight' || data.metric === 'bodyFat') {
      data.baseline = prev && prev.metric === data.metric && prev.baseline !== null ? prev.baseline : latestHealthValue(data.metric);
    }
    if (data.status === '達成' && !data.completedAt) data.completedAt = getLocalDateStr();
  }
  if (type === 'match') data.nextDone = !!(prev && prev.next === data.next && prev.nextDone);
  if (type === 'food') data.healthId = prev && prev.date === data.date ? prev.healthId : '';
  const item = normalizeActivity(type, { ...data, id: prev?.id, createdAt: prev?.createdAt, updatedAt: new Date().toISOString() });
  if (type === 'food') syncFoodToHealth(item);
  if (prev) list[idx] = item; else list.push(item);
  if (!saveActivities()) {
    if (prev) list[idx] = prev; else list.pop();
    return;
  }
  captureAutoBackup(prev ? 'update' : 'save');
  if (type === 'practice' && !prev && loadTimer()?.end) { saveTimer(null); renderTimer(); }
  resetActivityForm(type);
  if (type === 'food') loadFoodForDate(item.date);
  updateDatalists();
  if (type === 'practice') renderPracticeGoalBox();
  renderAllViews();
  showToast(`${ACTIVITY_META[type].name}を${prev ? '更新' : '保存'}しました ✓`);
}

function refreshAfterActivityChange() {
  renderAllViews();
  if (ACTIVITY_TYPES.includes(currentTab)) renderActivityList(currentTab);
  if (currentTab === 'practice') renderPracticeGoalBox();
  closeSheet('detailSheet');
}

async function deleteActivity(type, id) {
  const item = activities[type].find(x => x.id === id);
  if (!item) return;
  const extra = type === 'food' ? '\n（健康記録の体重・体脂肪率は残ります）' : type === 'tournament' ? '\n（紐づけた試合の記録は残ります）' : '';
  if (!await askConfirm(`${activitySummaryLine(type, item)}${extra}`, { title: `${ACTIVITY_META[type].name}の記録を削除しますか？`, okText: '削除', danger: true })) return;
  captureAutoBackup('delete');
  activities[type] = activities[type].filter(x => x.id !== id);
  saveActivities();
  if (actEditing[type] === id) resetActivityForm(type);
  refreshAfterActivityChange();
  showToast('削除しました（自動履歴から戻せます）');
}

function markGoalDone(id) {
  const goal = activities.goal.find(x => x.id === id);
  if (!goal) return;
  goal.status = '達成';
  goal.progress = 100;
  goal.completedAt = getLocalDateStr();
  goal.updatedAt = new Date().toISOString();
  saveActivities();
  captureAutoBackup('update');
  if (actEditing.goal === id) resetActivityForm('goal');
  refreshAfterActivityChange();
  showToast('目標達成おめでとう！ 🎉');
}

// 「クリア」：入力中の内容を消して新規入力に戻す
async function clearActivityForm(type) {
  if (isActivityChanged(type) && !await askConfirm('入力中の内容を消して、新しい入力に戻しますか？', { okText: '消す', danger: true })) return;
  resetActivityForm(type);
  showToast('入力欄をクリアしました');
}

// 参考画像の画面の「キャンセル」
async function cancelRefScreen(type) {
  if (isActivityChanged(type) && !await askConfirm('入力中の内容は保存されません。破棄しますか？', { okText: '破棄する', danger: true })) return;
  resetActivityForm(type);
  goBack();
}

// ====== 送信（共有） ======
async function shareText(title, text) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('内容をコピーしました。LINEなどに貼り付けて送れます');
  } catch {
    openDialog({
      title: '下の文章をコピーしてください',
      html: `<textarea rows="9" readonly>${escapeHtml(text)}</textarea>`,
      buttons: [{ label: '閉じる', value: true, cls: 'btn-primary' }]
    });
  }
}

function activityShareText(type, d) {
  const head = `【バド記録・${ACTIVITY_META[type].name}】${formatDateJp(d.date)}`;
  const lines = [head];
  if (type === 'match') {
    const c = gameCount(d.games);
    lines.push(d.format === 'doubles' ? 'ダブルス' : 'シングルス');
    lines.push(`${ownNames(d) || '自分'} vs ${opponentNames(d) || '相手'}`);
    if (scoreText(d.games)) lines.push(`スコア：${scoreText(d.games)}（${c.win}-${c.lose}）`);
    if (d.result) lines.push(`結果：${d.result}${d.retired ? '（途中棄権）' : ''}`);
    const tour = tournamentById(d.tournamentId);
    if (tour) lines.push(`大会：${tour.name}`);
    if (d.review) lines.push(`メモ：${d.review}`);
    if (d.next) lines.push(`次の課題：${d.next}`);
  } else if (type === 'food') {
    if (d.weight !== null) lines.push(`体重：${d.weight}kg`);
    if (d.bodyFat !== null) lines.push(`体脂肪率：${d.bodyFat}%`);
    MEALS.forEach(([k, label]) => { if (d[k]) lines.push(`${label}：${d[k]}`); });
  } else if (type === 'gut') {
    if (d.racket) lines.push(`ラケット：${d.racket}`);
    lines.push(`貼り方：${d.method === 'hybrid' ? 'ハイブリッド' : '通常'}`);
    if (gutStringText(d)) lines.push(`ストリング：${gutStringText(d)}`);
    if (tensionText(d)) lines.push(`テンション：${tensionText(d)}`);
    if (d.memo) lines.push(`メモ：${d.memo}`);
  }
  return lines.join('\n');
}

function sendActivity(type) {
  const data = readActivityForm(type);
  if (!hasActivityContent(type, data)) { showToast('送る内容がまだありません'); return; }
  shareText(`バド記録・${ACTIVITY_META[type].name}`, activityShareText(type, data));
}

// ====== 予定から練習の実績を記録 ======
function recordPracticeFromEvent(eventId) {
  const ev = scheduleEvents.find(e => String(e.id) === String(eventId));
  if (!ev) return;
  const done = activities.practice.find(p => p.sourceEventId === String(ev.id));
  if (done) { openActivity('practice', done.id); return; }
  resetActivityForm('practice');
  setField('pDate', ev.date);
  setField('pStart', ev.start);
  setField('pEnd', ev.end);
  calcPracticeMinutes();
  setField('pPlace', ev.place);
  setField('pContent', [ev.title, ev.memo].filter(Boolean).join('\n'));
  practiceSourceEventId = String(ev.id).replace(/[^\w-]/g, '');
  actDirty.practice = true;
  switchTab('practice');
  showToast('予定の内容を入れました。確認して保存してください');
}

// 食事の日付を変えたとき。入力途中の食事は消さず、移った先に登録があれば追記にする
async function changeFoodDate() {
  const date = fieldVal('fDate');
  if (!date) return;
  const draft = readActivityForm('food');
  const base = JSON.parse(actBaseline.food || '{}');
  const bodyTyped = draft.weight !== base.weight || draft.bodyFat !== base.bodyFat;
  const typedMeals = MEALS.filter(([k]) => draft[k] !== (base[k] || ''));
  if (actEditing.food) {
    if ((bodyTyped || typedMeals.length) && !await askConfirm('変更した内容は保存されていません。破棄して別の日付を開きますか？', { okText: '破棄して開く', danger: true })) {
      setField('fDate', base.date);
      updateRefDate('food');
      return;
    }
    loadFoodForDate(date);
  } else if (!typedMeals.length && !bodyTyped) {
    loadFoodForDate(date);
  } else {
    const existing = sortedActivities('food').find(x => x.date === date);
    if (existing) {
      fillActivityForm('food', existing);
      typedMeals.forEach(([k]) => setField(`f_${k}`, [existing[k], draft[k]].filter(Boolean).join('\n')));
      showToast('この日の登録内容に追記しました。確認して「更新」を押してください');
    } else if (!bodyTyped) {
      prefillFoodBody();
    }
    if (bodyTyped) { setField('fWeight', draft.weight); setField('fBodyFat', draft.bodyFat); }
  }
  actDirty.food = true;
  updateRefDate('food');
  renderActivityList('food');
}

function initActivityEvents() {
  ACTIVITY_TYPES.forEach(type => {
    const form = document.getElementById(`${type}Form`);
    form.addEventListener('submit', (e) => { e.preventDefault(); submitActivity(type); });
    form.addEventListener('input', () => { actDirty[type] = true; });
    // キーボードの「Enter」で途中保存されないようにする
    form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
  });
  [1, 2, 3].forEach(i => ['a', 'b'].forEach(side => {
    document.getElementById(`mG${i}${side}`).addEventListener('input', autoJudgeMatch);
  }));
  ['pStart', 'pEnd'].forEach(id => document.getElementById(id).addEventListener('input', calcPracticeMinutes));
  document.getElementById('gProgress').addEventListener('input', () => {
    const p = Number(fieldVal('gProgress'));
    goalStatus = p >= 100 ? '達成' : p > 0 ? '挑戦中' : '未着手';
    if (goalStatus === '達成' && !fieldVal('gCompletedAt')) setField('gCompletedAt', getLocalDateStr());
    renderGoalControls();
  });
  document.getElementById('gMetric').addEventListener('change', () => { actDirty.goal = true; renderGoalControls(); });

  REF_SCREENS.forEach(type => {
    const input = document.getElementById(ACT_DATE_FIELD[type]);
    // 日付の表示をタップしたらカレンダー入力を開く
    input.addEventListener('click', () => { try { input.showPicker(); } catch {} });
    input.addEventListener('change', () => {
      if (type === 'food') changeFoodDate();
      updateRefDate(type);
    });
  });

  document.getElementById('sDateBody').addEventListener('change', (e) => {
    if (e.target.value) { setField('sDate', e.target.value); actDirty.gut = true; }
    updateRefDate('gut');
  });
  document.getElementById('gutRemind').addEventListener('change', (e) => {
    settings.gutRemindDays = Number(e.target.value);
    saveSettings();
    showToast('張り替えの目安を保存しました');
  });
  // 友達を入れる欄を覚えておく
  ['mMe', 'mPartner', 'mOpponent', 'mOpponent2'].forEach(id => document.getElementById(id).addEventListener('focus', () => { friendTarget = id; }));
  document.getElementById('matchForm').addEventListener('input', renderMatchFriends);

  document.querySelectorAll('#listKindRow .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => { listKind = btn.dataset.kind; resetListState(); renderList(); });
  });

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act, type, id } = btn.dataset;
    if (act === 'edit') { closeSheet('detailSheet'); openActivity(type, id); }
    else if (act === 'del') deleteActivity(type, id);
    else if (act === 'done') markGoalDone(id);
    else if (act === 'all') { listKind = type; resetListState(); switchTab('list'); }
    else if (act === 'tmatch') {
      const tour = tournamentById(id);
      if (!tour) return;
      closeSheet('detailSheet');
      resetActivityForm('match');
      setField('mDate', tour.date || getLocalDateStr());
      fillTournamentSelect(tour.id);
      document.getElementById('mMoreBox').open = true;
      if (/ダブルス/.test(tour.event)) matchFormat = 'doubles';
      else if (/シングルス/.test(tour.event)) matchFormat = 'singles';
      renderMatchControls();
      updateRefDate('match');
      actDirty.match = true;
      switchTab('match');
    }
  });
}

// ====== 健康記録：下書きの自動保存・項目を選んでコピー ======
let healthBaseline = '';
let draftTimer = null;

function collectHealthState() {
  const ids = ['inputDate', 'inputHeight', 'inputWeight', 'inputBmi', 'inputMuscle', 'inputBone', 'inputBodyFat', 'inputSleep', 'inputMenuNote', 'inputMemo'];
  const fields = {};
  ids.forEach(id => { fields[id] = fieldVal(id); });
  return {
    fields,
    autoBmi: document.getElementById('autoBmiToggle').checked,
    timing: selectedTiming,
    fatigue: selectedFatigue,
    tensions: [...selectedTensions],
    menus: [...selectedMenus],
    custom: draftCustomValues
  };
}

function markHealthClean() { healthBaseline = JSON.stringify(collectHealthState()); }
function isHealthDirty() { return healthBaseline !== '' && JSON.stringify(collectHealthState()) !== healthBaseline; }

function clearHealthDraft() {
  clearTimeout(draftTimer);
  localStorage.removeItem(DRAFT_KEY);
  document.getElementById('draftBanner').style.display = 'none';
}

function saveHealthDraftNow() {
  clearTimeout(draftTimer);
  if (editingRecordId) return;
  try {
    if (isHealthDirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: new Date().toISOString(), state: collectHealthState() }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {}
}

function scheduleHealthDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveHealthDraftNow, 400);
}

function restoreHealthDraft() {
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch {}
  const s = draft?.state;
  if (!s?.fields) return;
  Object.entries(s.fields).forEach(([id, v]) => { if (document.getElementById(id)) setField(id, v); });
  document.getElementById('autoBmiToggle').checked = s.autoBmi !== false;
  selectedTiming = s.timing || '';
  selectedFatigue = s.fatigue ?? null;
  selectedTensions = new Set(s.tensions || []);
  selectedMenus = new Set(s.menus || []);
  draftCustomValues = normalizeCustomValues(s.custom);
  ['heightAutoTag', 'boneAutoTag', 'sleepAutoTag'].forEach(id => { document.getElementById(id).style.display = 'none'; });
  renderTimingChips();
  renderFatigueButtons();
  renderTensionChips();
  renderMenuChips();
  renderCustomFieldCards();
  updateBmiUi();
  document.getElementById('legacyPracticeBox').open = selectedMenus.size > 0;
  renderInputFwBox(fieldVal('inputDate'));
  checkSameDayRecords();
  document.getElementById('draftText').textContent = `入力途中の内容（${formatDateTimeJp(draft.savedAt)}）を復元しました`;
  document.getElementById('draftBanner').style.display = 'flex';
}

function discardHealthDraft() {
  clearHealthDraft();
  resetForm();
  showToast('下書きを破棄しました');
}

async function cancelHealthForm() {
  if (isHealthDirty() && !await askConfirm('入力中の内容は保存されません。やめますか？', { okText: 'やめる', cancelText: '入力を続ける', danger: true })) return;
  clearHealthDraft();
  resetForm();
  switchTab('home');
}

async function openHealthForDate(date) {
  if (isHealthDirty() && !await askConfirm('健康記録に入力途中の内容があります。破棄して開きますか？', { okText: '破棄して開く', danger: true })) return;
  closeSheet('detailSheet');
  clearHealthDraft();
  resetForm(date);
  switchTab('input');
}

const COPY_FIELDS = [
  ['height', '身長'], ['weight', '体重'], ['muscle', '筋肉量'],
  ['bone', '推定骨量'], ['bodyFat', '体脂肪率'], ['sleep', '睡眠時間'], ['fatigue', '疲労度'], ['tensions', '体の張り'],
  ['memo', '体調・メモ'], ['custom', '追加項目']
];

function previousRecordForCopy() {
  const sorted = [...records].sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));
  return sorted.find(r => r.height !== null || r.weight !== null || r.muscle !== null) || sorted[0];
}

async function copyPreviousRecord() {
  const prev = previousRecordForCopy();
  if (!prev) { showToast('まだコピーできる過去の記録がありません'); return; }
  const picked = await openDialog({
    title: '前回の記録からコピー',
    message: `${formatDateJp(prev.date)}の記録から、コピーする項目を選んでください。`,
    html: `<div class="check-grid">${COPY_FIELDS.map(([k, l]) => `<label><input type="checkbox" value="${k}" ${settings.copyFields.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>`,
    buttons: [
      { label: 'キャンセル', value: null },
      { label: 'コピーする', cls: 'btn-primary', value: (body) => [...body.querySelectorAll('input:checked')].map(i => i.value) }
    ]
  });
  if (!picked) return;
  settings.copyFields = picked;
  saveSettings();
  applyCopiedFields(prev, picked.filter(k => COPY_FIELDS.some(([f]) => f === k)));
  scheduleHealthDraft();
  showToast(picked.length ? `${formatShortDate(prev.date)} の記録から ${picked.length}項目をコピーしました` : 'コピーする項目が選ばれていません');
}

function applyCopiedFields(prev, keys) {
  const has = (k) => keys.includes(k);
  const num = { height: 'inputHeight', weight: 'inputWeight', muscle: 'inputMuscle', bone: 'inputBone', bodyFat: 'inputBodyFat', sleep: 'inputSleep' };
  Object.entries(num).forEach(([k, id]) => { if (has(k) && prev[k] !== null) setField(id, prev[k]); });
  if (has('height')) document.getElementById('heightAutoTag').style.display = 'none';
  if (has('bone')) document.getElementById('boneAutoTag').style.display = 'none';
  if (has('sleep')) document.getElementById('sleepAutoTag').style.display = 'none';
  if (has('timing')) { selectedTiming = prev.timing; renderTimingChips(); }
  if (has('fatigue')) { selectedFatigue = prev.fatigue; renderFatigueButtons(); }
  if (has('tensions')) { selectedTensions = new Set(prev.tensions); renderTensionChips(); }
  if (has('menus')) {
    selectedMenus = new Set(prev.menus);
    setField('inputMenuNote', prev.menuNote);
    renderMenuChips();
    document.getElementById('legacyPracticeBox').open = selectedMenus.size > 0 || !!prev.menuNote;
  }
  if (has('memo')) setField('inputMemo', prev.memo);
  if (has('custom')) { draftCustomValues = cloneCustomValue(prev.customValues) || {}; renderCustomFieldCards(); }
  if (document.getElementById('autoBmiToggle').checked) calcBmi();
  checkSameDayRecords();
}

// ====== ホームから得点カウンター ======
function openCounterFromHome() {
  if (!isActivityChanged('match')) resetActivityForm('match');
  openCounter();
}

// ====== 大会までのカウントダウン ======
function daysBetween(from, to) {
  return Math.round((new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400000);
}

function renderCountdown() {
  const box = document.getElementById('homeTour');
  const today = getLocalDateStr();
  const next = activities.tournament.filter(t => t.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  box.hidden = !next;
  if (!next) return;
  const n = daysBetween(today, next.date);
  box.innerHTML = `<span>🥇 ${escapeHtml(next.name || '大会')}</span><strong>${n === 0 ? '今日が本番！' : `あと${n}日`}</strong>`;
}

// ====== 練習タイマー ======
const timerKey = () => pkey('badminton_timer_v1');
let timerTick = null;

function loadTimer() {
  try {
    const t = JSON.parse(localStorage.getItem(timerKey()));
    return t && Number.isFinite(t.start) ? t : null;
  } catch { return null; }
}

function saveTimer(t) {
  try {
    if (t) localStorage.setItem(timerKey(), JSON.stringify(t)); else localStorage.removeItem(timerKey());
    return true;
  } catch { showToast('タイマーを保存できませんでした'); return false; }
}

function elapsedText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = n => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

function timerMinutes(t) { return Math.max(1, Math.round((t.end - t.start) / 60000)); }

function renderTimer() {
  const box = document.getElementById('practiceTimer');
  const t = loadTimer();
  clearInterval(timerTick);
  if (!t) {
    box.innerHTML = '<button type="button" class="btn btn-primary full-btn" data-timer="start">▶ 練習を開始（時間をはかる）</button>';
  } else if (!t.end) {
    box.innerHTML = `<div class="timer-time" id="timerTime">${elapsedText(Date.now() - t.start)}</div><div class="data-btn-grid"><button type="button" class="btn btn-primary" data-timer="stop">■ 終了</button><button type="button" class="btn btn-outline" data-timer="discard">取り消す</button></div>`;
    timerTick = setInterval(() => {
      const el = document.getElementById('timerTime');
      if (el) el.textContent = elapsedText(Date.now() - t.start);
    }, 1000);
  } else {
    box.innerHTML = `<div class="hint">はかった時間（${escapeHtml(formatMinutes(timerMinutes(t)))}）はまだ登録していません。</div><div class="data-btn-grid"><button type="button" class="btn btn-soft" data-timer="fill">入力欄に入れる</button><button type="button" class="btn btn-outline" data-timer="discard">消す</button></div>`;
  }
  box.querySelectorAll('[data-timer]').forEach(b => b.addEventListener('click', () => onTimer(b.dataset.timer)));
}

function fillFromTimer(t) {
  if (actEditing.practice) resetActivityForm('practice'); // 編集中の記録は書き換えない
  const hm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const start = hm(t.start), end = hm(t.end);
  setField('pDate', getLocalDateStr(new Date(t.start)));
  setField('pStart', start === end ? '' : start);
  setField('pEnd', start === end ? '' : end);
  setField('pMinutes', timerMinutes(t));
  actDirty.practice = true;
  showToast('時間を入れました。内容を書いて「登録」を押してください');
}

async function onTimer(act) {
  const t = loadTimer();
  if (act === 'start') {
    saveTimer({ start: Date.now() });
  } else if (act === 'stop' && t) {
    const done = { start: t.start, end: Date.now() };
    saveTimer(done);
    fillFromTimer(done);
  } else if (act === 'fill' && t?.end) {
    fillFromTimer(t);
  } else if (act === 'discard') {
    if (!await askConfirm('はかった時間を消します。', { okText: '消す', danger: true })) return;
    saveTimer(null);
  }
  renderTimer();
}

// ====== 友達 ======
let editingFriend = null;
let friendTarget = null;

function friendAge(f) {
  if (!f.birthday) return f.age;
  const today = getLocalDateStr();
  const age = Number(today.slice(0, 4)) - Number(f.birthday.slice(0, 4)) - (today.slice(5) < f.birthday.slice(5) ? 1 : 0);
  return age >= 0 ? age : null;
}

function updateFriendAge() {
  const birthday = fieldVal('frBirthday');
  const el = document.getElementById('frAge');
  el.readOnly = !!birthday;
  if (birthday) setField('frAge', friendAge({ birthday }));
}

function resetFriendForm() {
  editingFriend = null;
  document.getElementById('friendForm').reset();
  document.getElementById('frAge').readOnly = false;
  document.getElementById('friendHeading').textContent = '友達を追加';
  document.getElementById('friendSaveBtn').textContent = '登録';
}

function editFriend(id) {
  const f = settings.friends.find(x => x.id === id);
  if (!f) return;
  resetFriendForm();
  editingFriend = id;
  setField('frName', f.name);
  setField('frBirthday', f.birthday);
  setField('frAge', f.age);
  setField('frMemo', f.memo);
  updateFriendAge();
  document.getElementById('friendHeading').textContent = '友達を編集';
  document.getElementById('friendSaveBtn').textContent = '更新';
  window.scrollTo({ top: 0 });
}

function storeFriends(list) {
  settings.friends = list;
  saveSettings();
  captureAutoBackup('save');
  updateDatalists();
  renderFriends();
}

async function saveFriend() {
  const name = fieldVal('frName').trim();
  if (!name) { showToast('名前を入力してください'); return; }
  if (settings.friends.some(f => f.name === name && f.id !== editingFriend)) { showToast('同じ名前の友達がいます'); return; }
  const old = settings.friends.find(f => f.id === editingFriend);
  const birthday = fieldVal('frBirthday');
  const item = { id: old?.id || newId('friend'), name, birthday, age: birthday ? null : toNumOrNull(fieldVal('frAge')), memo: fieldVal('frMemo').trim() };
  // 名前を変えたときは、過去の試合の名前もそろえられる（対戦成績が分かれないように）
  if (old && old.name !== name) {
    const fields = ['me', 'partner', 'opponent', 'opponent2'];
    const hits = activities.match.filter(m => fields.some(k => m[k] === old.name));
    if (hits.length && await askConfirm(`過去の試合 ${hits.length}件の「${old.name}」も「${name}」に直しますか？`, { okText: '直す', cancelText: 'そのまま' })) {
      captureAutoBackup('update', true);
      hits.forEach(m => fields.forEach(k => { if (m[k] === old.name) m[k] = name; }));
      saveActivities();
    }
  }
  resetFriendForm();
  storeFriends(old ? settings.friends.map(f => f.id === old.id ? item : f) : [...settings.friends, item]);
  showToast(old ? '更新しました ✓' : `${name}を登録しました ✓`);
}

async function deleteFriend(id) {
  const f = settings.friends.find(x => x.id === id);
  if (!f || !await askConfirm(`${f.name}を友達リストから削除します。\n（試合の記録は残ります）`, { okText: '削除', danger: true })) return;
  captureAutoBackup('delete', true);
  if (editingFriend === id) resetFriendForm();
  storeFriends(settings.friends.filter(x => x.id !== id));
}

function renderFriends() {
  const list = [...settings.friends].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  document.getElementById('friendCount').textContent = `${list.length}人`;
  const today = getLocalDateStr();
  const box = document.getElementById('friendList');
  box.innerHTML = list.length ? list.map(f => {
    const age = friendAge(f);
    const day = f.birthday ? `${Number(f.birthday.slice(5, 7))}月${Number(f.birthday.slice(8))}日` : '';
    const cake = f.birthday && f.birthday.slice(5) === today.slice(5) ? '🎂 ' : '';
    const info = [age !== null ? `${age}歳` : '', day ? `誕生日 ${day}` : ''].filter(Boolean).join('　');
    return `<div class="friend-row"><div class="friend-main"><strong>${cake}${escapeHtml(f.name)}</strong>${info ? `<div class="head-sub">${escapeHtml(info)}</div>` : ''}${friendRecordHtml(f.name)}${f.memo ? `<div class="friend-memo">${escapeHtml(f.memo)}</div>` : ''}</div><div class="friend-btns"><button type="button" class="btn btn-soft btn-sm" data-friend="edit" data-id="${f.id}">編集</button><button type="button" class="btn btn-danger btn-sm" data-friend="del" data-id="${f.id}">削除</button></div></div>`;
  }).join('') : '<div class="chart-empty">まだ登録がありません</div>';
  box.querySelectorAll('[data-friend]').forEach(b => b.addEventListener('click', () => (b.dataset.friend === 'edit' ? editFriend : deleteFriend)(b.dataset.id)));

  // 過去の試合に出てきた名前は、タップで入力欄に入れられる
  const known = new Set([settings.nickname, ...settings.friends.map(f => f.name)]);
  const names = [...new Set(sortedActivities('match').flatMap(m => [m.partner, m.opponent, m.opponent2]).filter(n => n && !known.has(n)))].slice(0, 12);
  const sug = document.getElementById('friendSuggest');
  sug.innerHTML = names.length ? `<div class="hint">試合に出てきた名前（タップで追加欄へ）</div><div class="friend-chips">${names.map(n => `<button type="button" class="chip" data-name="${escapeHtml(n)}">＋ ${escapeHtml(n)}</button>`).join('')}</div>` : '';
  sug.querySelectorAll('[data-name]').forEach(b => b.addEventListener('click', () => { resetFriendForm(); setField('frName', b.dataset.name); window.scrollTo({ top: 0 }); }));
}

// 試合画面の「友達から選ぶ」
function matchNameFields() {
  return matchFormat === 'doubles' ? ['mOpponent', 'mOpponent2', 'mPartner'] : ['mOpponent'];
}

function renderMatchFriends() {
  const box = document.getElementById('mFriends');
  if (!box) return;
  if (!settings.friends.length) {
    box.innerHTML = '<button type="button" class="btn btn-soft btn-sm full-btn" onclick="switchTab(\'friends\')">👥 友達を登録すると、ここから選べます</button>';
    return;
  }
  const used = ['mMe', ...matchNameFields()].map(id => fieldVal(id).trim()).filter(Boolean);
  const notes = settings.friends.filter(f => used.includes(f.name) && f.memo);
  box.innerHTML = `<div class="hint">👥 名前をタップすると空いている欄に入ります（もう一度で取り消し）</div><div class="friend-chips">${settings.friends.map(f => `<button type="button" class="chip ${used.includes(f.name) ? 'active' : ''}" data-pick="${escapeHtml(f.name)}" aria-pressed="${used.includes(f.name)}">${escapeHtml(f.name)}</button>`).join('')}</div>`
    + notes.map(f => `<div class="friend-note">📝 <strong>${escapeHtml(f.name)}</strong> ${escapeHtml(f.memo)}</div>`).join('');
  box.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => pickFriend(b.dataset.pick)));
}

function pickFriend(name) {
  const fields = matchNameFields();
  const has = ['mMe', ...fields].find(id => fieldVal(id).trim() === name);
  if (has) {
    setField(has, '');
    friendTarget = null;
  } else {
    const chosen = friendTarget === 'mMe' || fields.includes(friendTarget) ? friendTarget : null;
    const target = chosen || fields.find(id => !fieldVal(id).trim());
    if (!target) { showToast('入れかえる欄をタップしてから、名前を選んでください'); return; }
    setField(target, name);
    friendTarget = null;
  }
  actDirty.match = true;
  renderMatchFriends();
}

// ====== 得点の読み上げ ======
const VOICE_KEY = 'badminton_counter_voice';

function voiceOn() {
  try { return localStorage.getItem(VOICE_KEY) === '1'; } catch { return false; }
}

function speak(text) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  u.rate = 1.1;
  speechSynthesis.speak(u);
}

function toggleVoice() {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { showToast('このスマホでは読み上げが使えません'); return; }
  const on = !voiceOn();
  try { localStorage.setItem(VOICE_KEY, on ? '1' : '0'); } catch { showToast('設定を保存できませんでした'); return; }
  if (on) speak('読み上げを始めます'); else speechSynthesis.cancel();
}

// サーブ側の点を先に読む
function speakScore() {
  if (!voiceOn()) return;
  const c = counter;
  const server = c.history.length ? c.side : c.first;
  const first = c[server], second = c[server === 'a' ? 'b' : 'a'];
  const winner = counterGameWinner(c.a, c.b, c.rule);
  let text = first === second ? `${first}オール` : `${first}対${second}`;
  if (winner) text += `。ゲーム、${counterNames()[winner]}`;
  else if (c.rest) text += '。休憩です';
  speak(text);
}

// ====== カウンターで名前を選ぶ ======
async function pickCounterNames() {
  if (!settings.friends.length) { showToast('先に「友達」画面で登録すると、ここで選べます'); return; }
  const c = counter;
  const slots = c.doubles
    ? [['mMe', '自分'], ['mPartner', '相方'], ['mOpponent', '相手A'], ['mOpponent2', '相手B']]
    : [['mMe', '自分'], ['mOpponent', '相手']];
  const options = id => {
    const cur = fieldVal(id).trim();
    const list = [...new Set([cur, id === 'mMe' ? settings.nickname : '', ...settings.friends.map(f => f.name)].filter(Boolean))];
    return '<option value="">（指定なし）</option>' + list.map(n => `<option value="${escapeHtml(n)}" ${n === cur ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('');
  };
  const picked = await openDialog({
    title: '名前を選ぶ',
    html: slots.map(([id, label]) => `<div class="field"><label class="f-label" for="sel_${id}">${label}</label><select id="sel_${id}" data-slot="${id}">${options(id)}</select></div>`).join(''),
    buttons: [
      { label: 'キャンセル', value: null },
      { label: '決定', cls: 'btn-primary', value: (body) => [...body.querySelectorAll('select')].map(s => [s.dataset.slot, s.value]) }
    ]
  });
  if (!picked) return;
  const chosen = picked.map(p => p[1]).filter(Boolean);
  if (new Set(chosen).size !== chosen.length) { showToast('同じ人が2回選ばれています'); return; }
  picked.forEach(([id, value]) => setField(id, value));
  actDirty.match = true;
  renderMatchControls();
  saveCounter();
  renderCounter();
}

// ====== 友達の成績と誕生日 ======
function friendRecord(name) {
  const count = list => ({ win: list.filter(m => m.result === '勝ち').length, lose: list.filter(m => m.result === '負け').length });
  return {
    versus: count(activities.match.filter(m => m.opponent === name || (m.format !== 'singles' && m.opponent2 === name))),
    pair: count(activities.match.filter(m => m.format === 'doubles' && m.partner === name))
  };
}

function friendRecordHtml(name) {
  const r = friendRecord(name);
  const text = [['対戦', r.versus], ['ペア', r.pair]].filter(([, v]) => v.win + v.lose).map(([l, v]) => `${l} ${v.win}勝${v.lose}敗`).join('　');
  return text ? `<div class="friend-record">${text}</div>` : '';
}

// 7日以内に誕生日がくる友達
function upcomingBirthdays() {
  const today = getLocalDateStr();
  const year = Number(today.slice(0, 4));
  return settings.friends.filter(f => f.birthday).map(f => {
    let date = '';
    for (const y of [year, year + 1]) {
      const d = new Date(y, Number(f.birthday.slice(5, 7)) - 1, Number(f.birthday.slice(8)), 12);
      date = getLocalDateStr(d);
      if (date >= today) break;
    }
    return { name: f.name, days: daysBetween(today, date), age: Number(date.slice(0, 4)) - Number(f.birthday.slice(0, 4)) };
  }).filter(x => x.days <= 7).sort((a, b) => a.days - b.days);
}

function renderBirthdays() {
  const box = document.getElementById('homeBirthday');
  const list = upcomingBirthdays().slice(0, 3);
  box.hidden = !list.length;
  box.innerHTML = list.map(x => `<span>🎂 ${escapeHtml(x.name)}${x.age > 0 ? `（${x.age}歳）` : ''}</span><strong>${x.days === 0 ? '今日が誕生日！' : `あと${x.days}日`}</strong>`).join('');
}

// ====== 計測（インターバルタイマー・ストップウォッチ・回数カウンター） ======
const measureKey = () => pkey('badminton_measure_v1');
const PREP_SEC = 5; // 始まる前の準備時間
const INTERVAL_PRESETS = [['フットワーク 20秒×8', 0, 20, 10, 8], ['ノック 1分×5', 1, 0, 30, 5], ['ゲーム練 10分×3', 10, 0, 120, 3]];
let measure = null;
let measureTick = null;
let measureLock = null;
let audioCtx = null;
let lastCue = null; // 音を鳴らした区切り
let editingMenus = false; // 保存したメニューの「編集」中

function defaultMeasure() {
  return { tab: 'interval', sound: true, cfg: { min: 0, sec: 20, rest: 10, sets: 8 }, run: null, sw: { startAt: null, acc: 0, laps: [] }, cnt: { n: 0, set: 1, target: 0, history: [] } };
}

function loadMeasure() {
  const base = defaultMeasure();
  try {
    const s = JSON.parse(localStorage.getItem(measureKey())) || {};
    return { ...base, ...s, cfg: { ...base.cfg, ...s.cfg }, sw: { ...base.sw, ...s.sw }, cnt: { ...base.cnt, ...s.cnt } };
  } catch { return base; }
}

function saveMeasure() {
  try { localStorage.setItem(measureKey(), JSON.stringify(measure)); } catch { /* 保存できなくても計測は続ける */ }
}

function initMeasure() {
  measure = loadMeasure();
  runMeasureClock();
  document.getElementById('tab-measure').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-m]');
    if (btn) onMeasure(btn.dataset.m, btn.dataset.v);
  });
  document.getElementById('tab-measure').addEventListener('change', onMeasureInput);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { measureLock = null; runMeasureClock(); } });
}

function resetMeasure() {
  clearInterval(measureTick);
  try { localStorage.removeItem(measureKey()); localStorage.removeItem(timerKey()); } catch { /* 残っても動作に影響しない */ }
  measure = defaultMeasure();
  runMeasureClock();
}

// ---- 音 ----
function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    audioCtx.resume?.();
  } catch { audioCtx = null; }
}

function beep(freq = 880, sec = 0.15, delay = 0) {
  if (!measure.sound || !audioCtx) return;
  const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
  const at = audioCtx.currentTime + delay;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.4, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + sec);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(at);
  osc.stop(at + sec);
}

// ---- インターバル ----
function workSec(c) { return c.min * 60 + c.sec; }

function intervalPlan(c) {
  const plan = [{ type: 'prep', set: 1, sec: PREP_SEC }];
  for (let i = 1; i <= c.sets; i++) {
    plan.push({ type: 'work', set: i, sec: workSec(c) });
    if (i < c.sets && c.rest > 0) plan.push({ type: 'rest', set: i, sec: c.rest });
  }
  return plan;
}

function intervalState() {
  const run = measure.run;
  if (!run) return null;
  let left = ((run.pausedAt || Date.now()) - run.startAt) / 1000;
  const plan = intervalPlan(run.cfg);
  for (let i = 0; i < plan.length; i++) {
    if (left < plan[i].sec) return { ...plan[i], index: i, remain: Math.ceil(plan[i].sec - left), done: false };
    left -= plan[i].sec;
  }
  return { done: true, set: run.cfg.sets };
}

function clockText(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// 練習した時間（準備を除く）
function intervalTotal(c) {
  return workSec(c) * c.sets + c.rest * (c.sets - 1);
}

function intervalCue(state) {
  const cue = state.done ? 'done' : `${state.index}:${state.remain}`;
  if (cue === lastCue) return;
  const before = lastCue;
  lastCue = cue;
  if (before === null) return; // 読み込み直した直後は鳴らさない
  if (state.done) {
    [0, 0.25, 0.5].forEach(d => beep(1320, 0.2, d));
    navigator.vibrate?.([400, 150, 400]);
  } else if (before.split(':')[0] !== String(state.index)) {
    beep(state.type === 'work' ? 1320 : 660, 0.5);
    navigator.vibrate?.(state.type === 'work' ? 300 : [150, 100, 150]);
  } else if (state.remain <= 3) {
    beep(880, 0.1);
  }
}

// ---- ストップウォッチ ----
function swElapsed() {
  return measure.sw.acc + (measure.sw.startAt ? Date.now() - measure.sw.startAt : 0);
}

function swText(ms) {
  const t = Math.floor(ms / 100);
  return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`;
}

// ---- 時計（どの画面にいても動く） ----
function measureActive() {
  return !!(measure.sw.startAt || (measure.run && !measure.run.pausedAt && !intervalState().done));
}

function runMeasureClock() {
  clearInterval(measureTick);
  const active = measureActive();
  if (active) {
    measureTick = setInterval(updateMeasure, 100);
    if (!measureLock) navigator.wakeLock?.request('screen').then(l => { measureLock = l; }).catch(() => {});
  } else if (measureLock) {
    measureLock.release().catch(() => {});
    measureLock = null;
  }
  updateMeasure();
}

function updateMeasure() {
  if (measure.run) {
    const s = intervalState();
    if (!measure.run.pausedAt) intervalCue(s);
    const box = document.getElementById('ivBox');
    if (box) {
      if (s.done && box.dataset.done !== '1') { renderMeasure(); clearInterval(measureTick); runMeasureClock(); return; }
      if (!s.done) {
        box.className = `iv-box iv-${measure.run.pausedAt ? 'pause' : s.type}`;
        document.getElementById('ivPhase').textContent = measure.run.pausedAt ? '一時停止中' : { prep: '準備', work: '練習', rest: '休憩' }[s.type];
        document.getElementById('ivTime').textContent = clockText(s.remain);
        document.getElementById('ivSet').textContent = `${s.set} / ${measure.run.cfg.sets} セット`;
      }
    }
  }
  const sw = document.getElementById('swTime');
  if (sw) sw.textContent = swText(swElapsed());
}

// ---- 画面 ----
function renderMeasure() {
  const root = document.getElementById('tab-measure');
  const tabs = [['interval', 'タイマー'], ['stopwatch', 'ストップウォッチ'], ['count', '回数']];
  let html = `<div class="view-tabs">${tabs.map(([k, l]) => `<button type="button" data-m="tab" data-v="${k}" aria-selected="${measure.tab === k}">${l}</button>`).join('')}</div>`;
  const num = (id, label, value, max) => `<label class="iv-field">${label}<input type="number" id="${id}" min="0" max="${max}" step="1" inputmode="numeric" value="${value}"></label>`;
  if (measure.tab === 'interval') {
    const c = measure.run?.cfg || measure.cfg;
    const s = intervalState();
    if (!s) {
      html += `<div class="card">
        <div class="friend-chips">${INTERVAL_PRESETS.map((p, i) => `<button type="button" class="chip" data-m="preset" data-v="${i}">${p[0]}</button>`).join('')}${settings.timerMenus.map((t, i) => `<button type="button" class="chip ${editingMenus ? 'chip-del' : ''}" data-m="${editingMenus ? 'menuDel' : 'menu'}" data-v="${i}">${editingMenus ? '✕ ' : '★ '}${escapeHtml(t.name)}</button>`).join('')}</div>
        <div class="f-label">1セットの時間</div><div class="iv-row">${num('ivMin', '分', c.min, 60)}${num('ivSec', '秒', c.sec, 59)}</div>
        <div class="iv-row">${num('ivRest', '休憩（秒）', c.rest, 600)}${num('ivSets', 'セット数', c.sets, 99)}</div>
        <div class="hint" id="ivTotal">合計 ${clockText(intervalTotal(c))}</div>
        <div class="preset-tools"><button type="button" class="btn btn-soft" data-m="menuSave">＋ この設定を保存</button>${settings.timerMenus.length ? `<button type="button" class="btn btn-outline" data-m="menuEdit" aria-pressed="${editingMenus}">${editingMenus ? '編集を終わる' : '編集（消す）'}</button>` : ''}</div>
        <button type="button" class="btn btn-primary full-btn m-main" data-m="ivStart">▶ スタート</button></div>`;
    } else if (s.done) {
      html += `<div class="card"><div class="iv-box iv-done" id="ivBox" data-done="1"><div>おつかれさま！</div><div class="iv-time">終了</div><div>${c.sets}セット（${clockText(intervalTotal(c))}）</div></div>
        <div class="data-btn-grid"><button type="button" class="btn btn-primary" data-m="ivRecord">練習に記録</button><button type="button" class="btn btn-outline" data-m="ivStop">とじる</button></div></div>`;
    } else {
      html += `<div class="card"><div class="iv-box" id="ivBox"><div id="ivPhase"></div><div class="iv-time" id="ivTime"></div><div id="ivSet"></div></div>
        <div class="data-btn-grid"><button type="button" class="btn btn-primary m-main" data-m="ivPause">${measure.run.pausedAt ? '▶ 再開' : '⏸ 一時停止'}</button><button type="button" class="btn btn-outline m-main" data-m="ivStop">やめる</button></div></div>`;
    }
  } else if (measure.tab === 'stopwatch') {
    const on = !!measure.sw.startAt, used = on || swElapsed() > 0; // 開始直後は経過0でもラップを押せる
    const laps = measure.sw.laps;
    html += `<div class="card"><div class="sw-time" id="swTime">${swText(swElapsed())}</div>
      <div class="data-btn-grid"><button type="button" class="btn btn-primary m-main" data-m="swToggle">${on ? '■ ストップ' : used ? '▶ 再開' : '▶ スタート'}</button><button type="button" class="btn btn-outline m-main" data-m="${on ? 'swLap' : 'swReset'}" ${used ? '' : 'disabled'}>${on ? 'ラップ' : 'リセット'}</button></div>
      ${!on && used ? '<button type="button" class="btn btn-soft full-btn" data-m="swRecord">練習に記録</button>' : ''}
      ${laps.map((t, i) => `<div class="lap-row"><span>ラップ ${i + 1}</span><span>${swText(t - (laps[i - 1] || 0))}</span><strong>${swText(t)}</strong></div>`).reverse().join('')}</div>`;
  } else {
    const c = measure.cnt;
    const best = c.history.length ? Math.max(...c.history) : 0;
    html += `<div class="card">
      <div class="iv-row"><label class="iv-field">1セットの目標回数（0＝なし）<input type="number" id="cntTarget" min="0" max="9999" step="1" inputmode="numeric" value="${c.target}"></label></div>
      <button type="button" class="count-pad" data-m="cntUp"><span class="count-set">${c.target ? `${c.set}セット目` : 'タップで ＋1'}</span><span class="count-num">${c.n}</span><span class="count-set">${c.target ? `目標 ${c.target}回` : '\u00a0'}</span></button>
      <div class="data-btn-grid"><button type="button" class="btn btn-outline m-main" data-m="cntDown">−1</button><button type="button" class="btn btn-outline m-main" data-m="cntReset">リセット</button></div>
      <button type="button" class="btn btn-soft full-btn m-main" data-m="cntKeep">ミス！ ここまでの回数を残す</button>
      ${c.history.length ? `<div class="lap-row"><span>最高記録</span><span></span><strong>${best}回</strong></div><div class="hint">最近：${c.history.slice(-10).reverse().join('、')}</div><button type="button" class="btn btn-outline btn-sm" data-m="cntClear">残した回数を消す</button>` : ''}
      <button type="button" class="btn btn-soft full-btn" data-m="cntRecord">練習に記録</button></div>`;
  }
  html += `<button type="button" class="btn btn-outline full-btn" data-m="sound" aria-pressed="${measure.sound}">${measure.sound ? '🔔 音：オン' : '🔕 音：オフ'}</button>`;
  root.innerHTML = html;
  updateMeasure();
}

function readIntervalInputs() {
  const val = (id, max) => Math.min(max, Math.max(0, Math.floor(toNumOrNull(fieldVal(id)) ?? 0)));
  return { min: val('ivMin', 60), sec: val('ivSec', 59), rest: val('ivRest', 600), sets: val('ivSets', 99) };
}

function onMeasureInput(e) {
  if (['ivMin', 'ivSec', 'ivRest', 'ivSets'].includes(e.target.id)) {
    measure.cfg = readIntervalInputs();
    document.getElementById('ivTotal').textContent = `合計 ${clockText(intervalTotal({ ...measure.cfg, sets: Math.max(1, measure.cfg.sets) }))}`;
  } else if (e.target.id === 'cntTarget') {
    measure.cnt.target = Math.min(9999, Math.max(0, Math.floor(toNumOrNull(e.target.value) ?? 0)));
    saveMeasure();
    renderMeasure();
    return;
  }
  saveMeasure();
}

async function onMeasure(act, v) {
  const m = measure;
  unlockAudio();
  if (act === 'tab') { m.tab = v; editingMenus = false; }
  else if (act === 'menu') {
    const { min, sec, rest, sets } = settings.timerMenus[v];
    m.cfg = { min, sec, rest, sets };
  } else if (act === 'menuSave') {
    await saveTimerMenu();
  } else if (act === 'menuEdit') {
    editingMenus = !editingMenus;
  } else if (act === 'menuDel') {
    const item = settings.timerMenus[v];
    if (!item || !await askConfirm(`「${item.name}」を消します。`, { okText: '消す', danger: true })) return;
    storeTimerMenus(settings.timerMenus.filter(t => t !== item));
    if (!settings.timerMenus.length) editingMenus = false;
  }
  else if (act === 'sound') { m.sound = !m.sound; beep(); }
  else if (act === 'preset') {
    const [, min, sec, rest, sets] = INTERVAL_PRESETS[v];
    m.cfg = { min, sec, rest, sets };
  } else if (act === 'ivStart') {
    m.cfg = readIntervalInputs();
    if (!workSec(m.cfg) || !m.cfg.sets) { showToast('時間とセット数を入れてください'); return; }
    m.run = { startAt: Date.now(), pausedAt: null, cfg: { ...m.cfg } };
    lastCue = `0:${PREP_SEC}`;
    beep(880, 0.15);
  } else if (act === 'ivPause') {
    if (m.run.pausedAt) { m.run.startAt += Date.now() - m.run.pausedAt; m.run.pausedAt = null; }
    else m.run.pausedAt = Date.now();
  } else if (act === 'ivStop') {
    const s = intervalState();
    if (s && !s.done && !await askConfirm('タイマーをやめます。', { okText: 'やめる', cancelText: '続ける', danger: true })) return;
    m.run = null;
    lastCue = null;
  } else if (act === 'ivRecord') {
    const c = m.run.cfg;
    recordMeasure(Math.max(1, Math.round(intervalTotal(c) / 60)), `タイマー ${clockText(workSec(c))}×${c.sets}セット（休憩${c.rest}秒）`);
    m.run = null;
    lastCue = null;
  } else if (act === 'swToggle') {
    if (m.sw.startAt) { m.sw.acc = swElapsed(); m.sw.startAt = null; }
    else m.sw.startAt = Date.now();
  } else if (act === 'swLap') m.sw.laps.push(swElapsed());
  else if (act === 'swReset') m.sw = { startAt: null, acc: 0, laps: [] };
  else if (act === 'swRecord') recordMeasure(Math.max(1, Math.round(swElapsed() / 60000)), `ストップウォッチ ${swText(swElapsed())}`);
  else if (act === 'cntUp') {
    m.cnt.n++;
    navigator.vibrate?.(30);
    if (m.cnt.target && m.cnt.n >= m.cnt.target) {
      showToast(`${m.cnt.set}セット目 達成！`);
      beep(1320, 0.3);
      navigator.vibrate?.([200, 100, 200]);
      m.cnt.set++;
      m.cnt.n = 0;
    }
  } else if (act === 'cntDown') {
    // 目標を達成した直後の押しすぎは、前のセットに戻す
    if (m.cnt.n > 0) m.cnt.n--;
    else if (m.cnt.target && m.cnt.set > 1) { m.cnt.set--; m.cnt.n = m.cnt.target - 1; }
  } else if (act === 'cntReset') {
    if ((m.cnt.n || m.cnt.set > 1) && !await askConfirm('回数とセットを0に戻します。', { okText: '戻す', danger: true })) return;
    m.cnt.n = 0;
    m.cnt.set = 1;
  } else if (act === 'cntKeep') {
    if (!m.cnt.n) { showToast('まだ0回です'); return; }
    m.cnt.history = [...m.cnt.history, m.cnt.n].slice(-100);
    showToast(`${m.cnt.n}回を残しました`);
    m.cnt.n = 0;
  } else if (act === 'cntClear') {
    if (!await askConfirm('残した回数と最高記録を消します。', { okText: '消す', danger: true })) return;
    m.cnt.history = [];
  } else if (act === 'cntRecord') {
    const c = m.cnt;
    const total = c.target ? (c.set - 1) * c.target + c.n : c.n;
    const parts = [total ? `回数 ${total}回` : '', c.history.length ? `連続の最高 ${Math.max(...c.history)}回` : ''].filter(Boolean);
    if (!parts.length) { showToast('まだ記録する回数がありません'); return; }
    recordMeasure(null, parts.join('、'));
  }
  saveMeasure();
  runMeasureClock();
  if (currentTab === 'measure') renderMeasure();
}

// 自分のタイマーメニュー（設定に入るのでバックアップされる）
async function saveTimerMenu() {
  const cfg = readIntervalInputs();
  measure.cfg = cfg;
  if (!workSec(cfg) || !cfg.sets) { showToast('時間とセット数を入れてください'); return; }
  const name = await askText('メニューの名前', '', { message: `${clockText(workSec(cfg))}×${cfg.sets}セット（休憩${cfg.rest}秒）`, maxLength: 20 });
  if (name === null || name === undefined) return;
  if (!name) { showToast('名前を入力してください'); return; }
  const old = settings.timerMenus.find(t => t.name === name);
  if (old && !await askConfirm(`「${name}」はもうあります。上書きしますか？`, { okText: '上書き' })) return;
  if (!old && settings.timerMenus.length >= 30) { showToast('保存できるのは30個までです'); return; }
  const item = { name, ...cfg };
  storeTimerMenus(old ? settings.timerMenus.map(t => t === old ? item : t) : [...settings.timerMenus, item]);
  showToast(`「${name}」を保存しました ✓`);
}

function storeTimerMenus(list) {
  settings.timerMenus = list;
  saveSettings();
  captureAutoBackup('save');
}

// 練習の入力欄に書き足す（登録は練習画面で）
function recordMeasure(minutes, text) {
  if (actEditing.practice || !isActivityChanged('practice')) resetActivityForm('practice');
  if (minutes && !fieldVal('pMinutes')) setField('pMinutes', minutes);
  setField('pContent', [fieldVal('pContent').trim(), text].filter(Boolean).join('\n'));
  actDirty.practice = true;
  switchTab('practice');
  showToast('練習の入力欄に書きました。「保存」を押してください');
}

function renderHomeMeasure() {
  const btn = document.getElementById('homeMeasure');
  if (btn && measure) btn.textContent = measureActive() ? '⏱ 計測中' : '⏱ 計測';
}

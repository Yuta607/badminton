/* バド記録 v4.9.0 ― 分析・一覧・詳細表示・共有レポート・カレンダー・予定管理
   index.html と同じフォルダに置いてください。 */
(window.BR_LOADED = window.BR_LOADED || {}).views = '4.9.0';

// ====== 期間 ======
let analyticsPeriod = '0';
let compareMetric = '';
const COMPARE_PRESETS = [['sleep', 'fatigue', '睡眠 × 疲労'], ['practiceMin', 'weight', '練習時間 × 体重'], ['weight', 'bodyFat', '体重 × 体脂肪率']];

function periodRange(period) {
  const today = getLocalDateStr();
  if (period === 'week') { const from = weekStartOf(today); return { from, to: addDaysStr(from, 6) }; }
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-31` };
  if (period === 'lastMonth') {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
    const p = getLocalDateStr(d).slice(0, 7);
    return { from: `${p}-01`, to: `${p}-31` };
  }
  if (period === '3months') return { from: addDaysStr(today, -89), to: '' };
  if (period === 'custom') return { from: fieldVal('rangeFrom'), to: fieldVal('rangeTo') };
  const n = Number(period);
  return n > 0 ? { from: addDaysStr(today, -(n - 1)), to: '' } : { from: '', to: '' };
}

const inRange = (date, r) => (!r.from || date >= r.from) && (!r.to || date <= r.to);

function recordsInRange(range, timing = '__all__') {
  let list = records.filter(r => inRange(r.date, range));
  if (timing && timing !== '__all__') list = list.filter(r => r.timing === (timing === '__none__' ? '' : timing));
  return list.sort((a, b) => (a.date + a.updatedAt).localeCompare(b.date + b.updatedAt));
}

// ====== 分析 ======
function allMetrics() {
  const custom = (settings.customFields || []).filter(f => f.type === 'number' || f.type === 'rating').map(f => ({
    key: `cf:${f.id}`, label: `${f.name}${f.unit ? ` (${f.unit})` : f.type === 'rating' ? ' (1〜5)' : ''}`, short: f.name,
    unit: f.type === 'rating' ? '' : f.unit, decimals: 1, color: '#1d4ed8', cfId: f.id,
    ...(f.type === 'rating' ? { minY: 1, maxY: 5 } : {})
  }));
  return [
    ...METRICS,
    { key: 'practiceMin', label: '練習時間 (分)', short: '練習時間', unit: '分', decimals: 0, color: '#1d4ed8', minY: 0, daily: true },
    { key: 'winRate', label: '試合の勝率 (%)', short: '勝率', unit: '%', decimals: 0, color: '#1d4ed8', minY: 0, maxY: 100, daily: true },
    ...custom
  ];
}

function metricPoints(metric, range, timing) {
  if (metric.isFw) return fwPoints(range);
  if (metric.key === 'practiceMin') {
    const map = new Map();
    activities.practice.filter(x => inRange(x.date, range) && x.minutes).forEach(x => map.set(x.date, (map.get(x.date) || 0) + x.minutes));
    return [...map].sort().map(([date, value]) => ({ date, value }));
  }
  if (metric.key === 'winRate') {
    const map = new Map();
    activities.match.filter(x => inRange(x.date, range) && (x.result === '勝ち' || x.result === '負け')).forEach(x => {
      const v = map.get(x.date) || [0, 0];
      v[x.result === '勝ち' ? 0 : 1]++;
      map.set(x.date, v);
    });
    return [...map].sort().map(([date, [w, l]]) => ({ date, value: Math.round(w / (w + l) * 100) }));
  }
  return recordsInRange(range, timing)
    .map(r => ({ date: r.date, value: toNumOrNull(metric.cfId ? r.customValues?.[metric.cfId] : r[metric.key]), recordId: r.id, timing: r.timing }))
    .filter(p => p.value !== null);
}

function fwPoints(range) {
  return getFilteredFwPoints(0).filter(p => inRange(p.date, range));
}

function dailyAverage(points) {
  const map = new Map();
  points.forEach(p => { if (!map.has(p.date)) map.set(p.date, []); map.get(p.date).push(p.value); });
  return [...map].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, value: v.reduce((a, b) => a + b, 0) / v.length }));
}

function metricGoalValue(metric) {
  if (metric.key === 'weight') return settings.targetWeight;
  if (metric.key === 'bodyFat') return settings.targetBodyFat;
  if (metric.key === 'sleep') return settings.defaultSleep;
  return null;
}

function renderAnalytics() {
  const timing = fieldVal('analyticsTimingFilter') || '__all__';
  const range = periodRange(analyticsPeriod);
  document.getElementById('customRange').style.display = analyticsPeriod === 'custom' ? '' : 'none';
  const filtered = recordsInRange(range, timing);
  const uniqueDays = new Set(filtered.map(r => r.date)).size;
  document.getElementById('analyticsCountText').textContent = `健康 ${filtered.length}件 / ${uniqueDays}日`;

  const metrics = allMetrics();
  if (!metrics.some(m => m.key === activeMetric)) activeMetric = 'weight';
  const metric = metrics.find(m => m.key === activeMetric);
  const mWrap = document.getElementById('metricChips');
  mWrap.innerHTML = `<select id="metricSelect" class="compare-select" aria-label="グラフの項目">${metrics.map(m =>
    `<option value="${escapeHtml(m.key)}" ${activeMetric === m.key ? 'selected' : ''}>項目：${escapeHtml(m.label)}</option>`
  ).join('')}</select>`;
  mWrap.firstElementChild.addEventListener('change', e => { activeMetric = e.target.value; renderAnalytics(); });

  const sel = document.getElementById('compareSelect');
  if (compareMetric === activeMetric || !metrics.some(m => m.key === compareMetric)) compareMetric = '';
  sel.innerHTML = '<option value="">重ねて比較：なし</option>' + metrics.filter(m => m.key !== activeMetric)
    .map(m => `<option value="${escapeHtml(m.key)}">重ねる：${escapeHtml(m.label)}</option>`).join('');
  sel.value = compareMetric;

  const presets = document.getElementById('comparePresets');
  presets.innerHTML = COMPARE_PRESETS.map(([a, b, label], i) => {
    const on = activeMetric === a && compareMetric === b;
    return `<button type="button" class="chip ${on ? 'active' : ''}" data-preset="${i}" aria-pressed="${on}">${label}</button>`;
  }).join('');
  presets.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
    const [a, b] = COMPARE_PRESETS[btn.dataset.preset];
    const on = activeMetric === a && compareMetric === b; // もう一度押すと解除
    activeMetric = a;
    compareMetric = on ? '' : b;
    renderAnalytics();
  }));

  renderChart(metric, metrics.find(m => m.key === compareMetric) || null, range, timing);
  renderKpis(filtered, range);
  renderActivitySummary(range);
  renderDayBreakdown(range);
  renderTensionSummary(filtered);
  renderMenuSummary(filtered, range, timing);
  document.getElementById('analyticsTimeGoal').innerHTML = practiceGoalHtml();
}

const TIMING_SHORT = { '朝': '朝', '練習前': '練前', '練習後': '練後', '風呂前': '風前', '風呂後': '風後' };

function renderChart(metric, second, range, timing) {
  const container = document.getElementById('chartContainer');
  const hint = document.getElementById('chartScrollHint');
  const legend = document.getElementById('chartLegend');
  const readout = document.getElementById('chartReadout');
  readout.innerHTML = '';
  const daily = true; // 1日に複数の記録があるときは平均で表示
  let a = metricPoints(metric, range, timing);
  let b = second ? metricPoints(second, range, timing) : [];
  if (daily) { a = dailyAverage(a); b = dailyAverage(b); }

  if (!a.length && !b.length) {
    const filtered = analyticsPeriod !== '0' || timing !== '__all__';
    container.innerHTML = `<div class="chart-empty">${second ? '比べる2つの項目の記録がありません。<br>' : ''}${metric.isFw ? 'フットワーク達成率のデータがまだありません。「フットワーク」タブから練習して保存するとここに表示されます。' : 'この条件の記録がまだありません。'}${filtered ? '<br><button type="button" class="btn btn-soft btn-sm" onclick="resetAnalyticsFilters()">絞り込みを解除</button>' : ''}</div>`;
    hint.style.display = 'none';
    legend.innerHTML = '';
    return;
  }

  const xs = daily ? [...new Set([...a, ...b].map(p => p.date))].sort().map(date => ({ date })) : a.map(p => ({ date: p.date, timing: p.timing }));
  const colorB = '#1a1a1a';
  metric = { ...metric, color: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() };
  const spacing = fieldVal('chartSpacingSelect');
  const stepX = spacing === 'wide' ? 68 : spacing === 'compact' ? 34 : 48;
  const dup = !daily && new Set(xs.map(p => p.date)).size < xs.length;
  const padL = 42, padR = second ? 42 : 24, padT = 22, padB = dup ? 44 : 32;
  const height = dup ? 232 : 220;
  const minW = Math.max(container.clientWidth - 10, 280);
  const width = Math.max(minW, padL + padR + Math.max(1, xs.length - 1) * stepX);
  hint.style.display = width > minW + 20 ? 'block' : 'none';
  const innerH = height - padT - padB;
  const xOf = (i) => xs.length === 1 ? width / 2 : padL + i * ((width - padL - padR) / (xs.length - 1));

  const scaleFor = (m, pts) => {
    const vals = pts.map(p => p.value);
    const goal = metricGoalValue(m);
    if (goal !== null) vals.push(goal);
    let lo = m.minY !== undefined ? m.minY : Math.min(...vals);
    let hi = m.maxY !== undefined ? m.maxY : Math.max(...vals);
    if (!vals.length) { lo = 0; hi = 1; }
    if (lo === hi) { lo -= 1; hi += 1; }
    else {
      const margin = (hi - lo) * 0.16;
      if (m.minY === undefined) lo = Math.max(0, lo - margin);
      if (m.maxY === undefined) hi += margin;
    }
    return { lo, hi, y: (v) => padT + innerH - ((v - lo) / (hi - lo)) * innerH };
  };

  const sa = scaleFor(metric, a);
  const sb = second ? scaleFor(second, b) : null;
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const tv = sa.lo + (sa.hi - sa.lo) * (i / 4), y = sa.y(tv);
    grid += `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#e2e8f0"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="${second ? metric.color : '#64748b'}">${tv.toFixed(metric.decimals)}</text>`;
    if (sb) grid += `<text x="${width - padR + 6}" y="${y + 4}" font-size="10" fill="${colorB}">${(sb.lo + (sb.hi - sb.lo) * (i / 4)).toFixed(second.decimals)}</text>`;
  }

  let guides = '';
  if (a.length && document.getElementById('avgLineToggle').checked) {
    const avg = a.reduce((n, p) => n + p.value, 0) / a.length, y = sa.y(avg);
    guides += `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="5 4"/><text x="${width - padR}" y="${y - 4}" text-anchor="end" font-size="9.5" fill="#475569" font-weight="700">平均 ${avg.toFixed(metric.decimals)}${escapeHtml(metric.unit)}</text>`;
  }
  const goal = metricGoalValue(metric);
  if (goal !== null) {
    const y = sa.y(goal);
    guides += `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#666666" stroke-width="1.6" stroke-dasharray="8 4"/><text x="${padL + 4}" y="${y - 4}" font-size="9.5" fill="#b91c1c" font-weight="700">目標 ${goal}${escapeHtml(metric.unit)}</text>`;
  }

  const xIndex = daily ? new Map(xs.map((p, i) => [p.date, i])) : null;
  const coords = (pts, s) => pts.map((p, i) => ({ p, x: xOf(daily ? xIndex.get(p.date) : i), y: s.y(p.value) }));
  const path = (c) => c.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');
  const ca = coords(a, sa);
  const showValues = !second && (ca.length <= 16 || spacing === 'wide');
  let body = '';
  if (ca.length > 1) {
    if (!second) body += `<path d="${path(ca)} L${ca[ca.length - 1].x},${padT + innerH} L${ca[0].x},${padT + innerH} Z" fill="${metric.color}" opacity="0.1"/>`;
    body += `<path d="${path(ca)}" fill="none" stroke="${metric.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (sb) {
    const cb = coords(b, sb);
    if (cb.length > 1) body += `<path d="${path(cb)}" fill="none" stroke="${colorB}" stroke-width="2.2" stroke-dasharray="6 3"/>`;
    body += cb.map(q => `<rect x="${q.x - 3.5}" y="${q.y - 3.5}" width="7" height="7" fill="#fff" stroke="${colorB}" stroke-width="2"/>`).join('');
  }
  body += ca.map(q => `${showValues ? `<text x="${q.x}" y="${q.y - 9}" text-anchor="middle" font-size="10" font-weight="700" fill="${metric.color}">${q.p.value.toFixed(metric.decimals)}</text>` : ''}<circle cx="${q.x}" cy="${q.y}" r="4.8" fill="#fff" stroke="${metric.color}" stroke-width="2.5"/>`).join('');
  const labels = xs.map((p, i) => `<text x="${xOf(i)}" y="${padT + innerH + 17}" text-anchor="middle" font-size="10" fill="#64748b">${formatShortDate(p.date)}</text>${dup ? `<text x="${xOf(i)}" y="${padT + innerH + 31}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#475569">${TIMING_SHORT[p.timing] || (p.timing ? escapeHtml(p.timing.slice(0, 3)) : '–')}</text>` : ''}`).join('');
  const colW = Math.max(24, Math.min(stepX, 48));
  const hits = xs.map((p, i) => `<rect class="chart-hit" data-date="${p.date}" x="${xOf(i) - colW / 2}" y="0" width="${colW}" height="${height}" fill="transparent" style="cursor:pointer"/>`).join('');

  container.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block;" role="img" aria-label="${escapeHtml(metric.short)}の変化グラフ">${grid}${guides}${body}${labels}${hits}</svg>`;
  container.querySelectorAll('.chart-hit').forEach(el => el.addEventListener('click', () => {
    const date = el.dataset.date;
    if (!second) { openDateDetail(date); return; }
    const text = (m, pts) => { const p = pts.find(x => x.date === date); return p ? `${p.value.toFixed(m.decimals)}${m.unit}` : '記録なし'; };
    readout.innerHTML = `<div><strong>${escapeHtml(formatDateJp(date))}</strong><span style="color:${metric.color}">${escapeHtml(metric.short)} ${escapeHtml(text(metric, a))}</span><span style="color:${colorB}">${escapeHtml(second.short)} ${escapeHtml(text(second, b))}</span></div><button type="button" class="btn btn-soft btn-sm">くわしく</button>`;
    readout.querySelector('button').addEventListener('click', () => openDateDetail(date));
  }));
  container.scrollLeft = container.scrollWidth;
  legend.innerHTML = second
    ? `<span><i style="background:${metric.color}"></i>${escapeHtml(metric.short)}（左の目盛り）</span><span><i style="background:${colorB}"></i>${escapeHtml(second.short)}（右の目盛り・点線）</span>` + (a.length < 2 || b.length < 2
      ? `<span class="chart-short">比べるには両方2日分以上の記録が必要です（今は ${escapeHtml(metric.short)} ${a.length}日・${escapeHtml(second.short)} ${b.length}日）</span>`
      : '<span>グラフをタップすると2つの値が出ます</span>')
    : daily ? '<span>同じ日の記録は平均して表示しています</span>' : '';
}

function resetAnalyticsFilters() {
  analyticsPeriod = '0';
  setField('analyticsTimingFilter', '__all__');
  document.querySelectorAll('#periodRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.period === '0'));
  renderAnalytics();
}

function renderKpis(filtered, range) {
  const grid = document.getElementById('kpiGrid');
  const items = allMetrics().filter(m => !m.daily).map(m => {
    const pts = m.isFw ? fwPoints(range)
      : filtered.map(r => ({ value: toNumOrNull(m.cfId ? r.customValues?.[m.cfId] : r[m.key]) })).filter(p => p.value !== null);
    const card = (val, sub) => `<button type="button" class="kpi-card ${m.isFw ? 'fw-kpi' : ''} ${activeMetric === m.key ? 'active' : ''}" data-m="${escapeHtml(m.key)}"><div class="kpi-name">${escapeHtml(m.short)}</div><div class="kpi-val">${val}</div><div class="kpi-sub">${sub}</div></button>`;
    if (!pts.length) return card('--', '記録なし');
    const vals = pts.map(p => p.value);
    const latest = vals[vals.length - 1];
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (m.isFw) {
      const reps = pts.reduce((a, b) => a + b.sessions.reduce((x, s) => x + (Number(s.playedCount) || 0), 0), 0);
      return card(`${latest}%`, `平均 ${Math.round(avg)}% ｜ 累計 ${reps}回`);
    }
    const diff = vals.length >= 2 ? latest - vals[vals.length - 2] : null;
    const goal = metricGoalValue(m);
    const sub = `${diff === null ? '' : `前回比 ${diff > 0 ? '+' : ''}${diff.toFixed(m.decimals)} ｜ `}平均 ${avg.toFixed(m.decimals)}${goal === null ? '' : ` ｜ 目標 ${goal}`}`;
    return card(`${latest.toFixed(m.decimals)}${escapeHtml(m.unit)}`, sub);
  });
  grid.innerHTML = items.join('');
  grid.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { activeMetric = b.dataset.m; renderAnalytics(); }));
}

function renderActivitySummary(range) {
  const matches = activitiesInRange('match', range.from, range.to);
  const wins = matches.filter(x => x.result === '勝ち').length;
  const losses = matches.filter(x => x.result === '負け').length;
  const practices = activitiesInRange('practice', range.from, range.to);
  const minutes = practices.reduce((n, x) => n + (x.minutes || 0), 0);
  const goals = activities.goal;
  const done = goals.filter(x => x.status === '達成').length;
  const tours = activitiesInRange('tournament', range.from, range.to);
  const lastTour = [...tours].sort((a, b) => b.date.localeCompare(a.date))[0];
  const foods = activitiesInRange('food', range.from, range.to);
  const guts = activitiesInRange('gut', range.from, range.to);
  const lastGut = sortedActivities('gut')[0];
  const card = (kind, name, value, sub) =>
    `<button type="button" class="kpi-card" data-kind="${kind}"><div class="kpi-name">${name}</div><div class="kpi-val">${value}</div><div class="kpi-sub">${escapeHtml(sub)}</div></button>`;
  const box = document.getElementById('activitySummary');
  box.innerHTML =
    card('match', '試合', `${matches.length}試合`, wins + losses ? `${wins}勝${losses}敗（勝率${Math.round(wins / (wins + losses) * 100)}%）` : '勝敗の記録なし')
    + card('practice', '練習', `${practices.length}回`, `合計 ${formatMinutes(minutes)}`)
    + card('goal', '目標（全期間）', `${done}/${goals.length}`, '達成した目標')
    + card('tournament', '大会', `${tours.length}件`, lastTour?.rank ? `直近：${lastTour.rank}` : '順位の記録なし')
    + card('food', '食事', `${foods.length}日`, '記録した日数')
    + card('gut', 'ガット', `${guts.length}回`, lastGut ? `直近：${formatShortDate(lastGut.date)} ${tensionText(lastGut)}` : '記録なし');
  box.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { listKind = b.dataset.kind; resetListState(); switchTab('list'); }));
}

function dayClassSets() {
  const practice = new Set(), match = new Set(), rest = new Set();
  records.forEach(r => {
    (r.menus || []).forEach(m => {
      if (m === '試合') match.add(r.date);
      else if (m === '休養') rest.add(r.date);
      else practice.add(r.date);
    });
    if (r.footworkSessions?.length) practice.add(r.date);
  });
  activities.practice.forEach(p => practice.add(p.date));
  activities.match.forEach(m => match.add(m.date));
  scheduleEvents.filter(e => e.type === '休み').forEach(e => rest.add(e.date));
  return { practice, match, rest };
}

function renderDayBreakdown(range) {
  const box = document.getElementById('dayBreakdown');
  const today = getLocalDateStr();
  const dataDates = [...records.map(r => r.date), ...activities.practice.map(x => x.date), ...activities.match.map(x => x.date)].filter(Boolean).sort();
  if (!dataDates.length) { box.innerHTML = '<div class="hint">記録が増えると表示されます</div>'; return; }
  let from = range.from && range.from > dataDates[0] ? range.from : dataDates[0];
  const to = range.to && range.to < today ? range.to : today;
  const sets = dayClassSets();
  let p = 0, m = 0, r = 0, total = 0;
  for (; from <= to && total < 3700; from = addDaysStr(from, 1)) {
    total++;
    const isP = sets.practice.has(from), isM = sets.match.has(from);
    if (isP) p++;
    if (isM) m++;
    if (!isP && !isM) r++;
  }
  if (!total) { box.innerHTML = '<div class="hint">この期間の日数がありません</div>'; return; }
  const bar = (label, n, color) => `<div class="menu-bar-item"><span class="menu-bar-name">${label}</span><div class="menu-bar-track"><div class="menu-bar-fill" style="width:${n / total * 100}%;background:${color}"></div></div><span class="menu-bar-count">${n}日</span></div>`;
  box.innerHTML = bar('練習した日', p, 'var(--primary)') + bar('試合の日', m, '#1a1a1a') + bar('休養日', r, '#b3b3b3')
    + `<div class="hint">対象 ${total}日。休養日は練習・試合の記録がない日です（試合と練習の両方をした日は両方に数えます）。</div>`;
}

function renderTensionSummary(filtered) {
  const box = document.getElementById('tensionSummary');
  const counts = new Map();
  const days = new Set();
  filtered.forEach(r => r.tensions.forEach(t => { counts.set(t, (counts.get(t) || 0) + 1); days.add(r.date); }));
  if (!counts.size) { box.innerHTML = '<div class="hint">この期間に体の張り・違和感の記録はありません</div>'; return; }
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  box.innerHTML = sorted.map(([name, n]) => `<div class="menu-bar-item"><span class="menu-bar-name">${escapeHtml(name)}</span><div class="menu-bar-track"><div class="menu-bar-fill" style="width:${n / sorted[0][1] * 100}%;background:var(--primary)"></div></div><span class="menu-bar-count">${n}回</span></div>`).join('')
    + `<div class="hint">張り・違和感があった日：${days.size}日</div>`;
}

function renderMenuSummary(filtered, range = periodRange(analyticsPeriod), timing = '__all__') {
  // 同じ日・同じメニューが健康記録と練習記録の両方にある場合は二重に数えない
  const perDay = new Map();
  const bump = (date, menu, source) => {
    const key = JSON.stringify([date, menu]);
    const row = perDay.get(key) || { menu, health: 0, practice: 0 };
    row[source]++;
    perDay.set(key, row);
  };
  filtered.forEach(r => (r.menus || []).forEach(m => bump(r.date, m, 'health')));
  if (timing === '__all__') {
    activitiesInRange('practice', range.from, range.to).forEach(p => p.menus.forEach(m => bump(p.date, m, 'practice')));
  }
  const counts = new Map();
  perDay.forEach(row => counts.set(row.menu, (counts.get(row.menu) || 0) + Math.max(row.health, row.practice)));
  const box = document.getElementById('menuSummaryList');
  if (counts.size === 0) { box.innerHTML = '<div class="hint">練習メニューの記録がまだありません</div>'; return; }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  box.innerHTML = sorted.map(([name, cnt]) => `
    <button type="button" class="menu-bar-item js-menu-jump" data-menu="${escapeHtml(name)}">
      <span class="menu-bar-name">${escapeHtml(name)}</span>
      <div class="menu-bar-track"><div class="menu-bar-fill ${name === 'フットワーク' ? 'fw' : ''}" style="width:${(cnt / sorted[0][1]) * 100}%"></div></div>
      <span class="menu-bar-count">${cnt}回</span>
    </button>`).join('');
  box.querySelectorAll('.js-menu-jump').forEach(el => el.addEventListener('click', () => jumpToListByMenu(el.dataset.menu)));
}

function jumpToListByMenu(menu) {
  const sel = document.getElementById('listMenuFilter');
  if (![...sel.options].some(o => o.value === menu)) {
    const opt = document.createElement('option');
    opt.value = menu;
    opt.textContent = menu;
    sel.appendChild(opt);
  }
  sel.value = menu;
  listKind = 'health';
  resetListState();
  switchTab('list');
}

// ====== 一覧 ======
let listMonthLimit = 6;
const listOpenMonths = new Set();
let listFirstRender = true;

function resetListState() {
  listMonthLimit = 6;
  listOpenMonths.clear();
  listFirstRender = true;
  const sub = document.getElementById('listSubFilter');
  if (sub) sub.value = '';
}

function resetListFilters() {
  setField('listSearch', '');
  setField('listTimingFilter', '__all__');
  setField('listMenuFilter', '__all__');
  setField('listSortSelect', 'desc');
  setField('listPeriod', '0');
  setField('listActSort', 'desc');
  resetListState();
  renderList();
}

function subFilterOptions(kind) {
  if (kind === 'match') return [['r:勝ち', '勝ち'], ['r:負け', '負け'], ['r:引き分け', '引き分け'], ['f:singles', 'シングルス'], ['f:doubles', 'ダブルス']];
  if (kind === 'practice') return [...new Set(activities.practice.flatMap(p => p.menus))].map(m => [`m:${m}`, m]);
  if (kind === 'goal') return [['s:open', '未達成'], ['s:done', '達成'], ['t:short', '短期'], ['t:long', '長期'], ...[...new Set(activities.goal.map(g => g.category).filter(Boolean))].map(c => [`c:${c}`, c])];
  if (kind === 'tournament') return [...new Set(activities.tournament.map(t => t.event).filter(Boolean))].map(e => [`e:${e}`, e]);
  if (kind === 'gut') return [...new Set(activities.gut.map(g => g.racket).filter(Boolean))].map(r => [`k:${r}`, r]);
  return [];
}

function matchesSubFilter(x, value) {
  if (!value) return true;
  const key = value[0], v = value.slice(2);
  if (key === 'r') return x.result === v;
  if (key === 'f') return x.format === v;
  if (key === 'm') return x.menus.includes(v);
  if (key === 's') return (x.status === '達成') === (v === 'done');
  if (key === 't') return x.term === v;
  if (key === 'c') return x.category === v;
  if (key === 'e') return x.event === v;
  return x.racket === v;
}

function healthSearchText(r) {
  return [r.date, formatDateJp(r.date), r.timing, ...r.menus, ...r.tensions, r.menuNote, r.memo,
    ...(settings.customFields || []).map(f => r.customValues?.[f.id] !== undefined ? `${f.name} ${customFieldValuePreview(f, r.customValues[f.id])}` : '')].join(' ').toLowerCase();
}

function listRow(icon, date, text, card) {
  const day = isDateStr(date) ? `${formatShortDate(date)}<small>${WEEKDAYS[new Date(`${date}T12:00:00`).getDay()]}</small>` : '―';
  return `<details class="li-row"><summary><span class="li-date">${day}</span><span class="li-ico" aria-hidden="true">${icon}</span><span class="li-text">${escapeHtml(text)}</span></summary>${card}</details>`;
}

function healthRow(r) {
  const has = v => v !== null && v !== undefined && v !== '';
  const text = [has(r.weight) ? `${r.weight}kg` : '', has(r.bodyFat) ? `${r.bodyFat}%` : '', has(r.sleep) ? `睡眠${r.sleep}h` : '', has(r.fatigue) ? `疲労${r.fatigue}` : ''].filter(Boolean).join('・')
    || r.menus.join('・') || r.memo || '健康記録';
  return listRow('健', r.date, text, renderRecordCardHtml(r, false));
}

const activityRow = (type, x) => listRow(ACTIVITY_META[type].ico, x.date, activitySummaryLine(type, x), activityCardHtml(type, x));

function monthGroupsHtml(entries) {
  const groups = new Map();
  entries.forEach(e => {
    const key = e.date ? e.date.slice(0, 7) : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  });
  const keys = [...groups.keys()];
  // 最初は今月（なければ直近の過去の月）を開く。目標の期限など未来の月は閉じておく
  if (listFirstRender && keys.length) { const now = getLocalDateStr().slice(0, 7); listOpenMonths.add(keys.find(k => k && k <= now) ?? keys[0]); listFirstRender = false; }
  const searching = !!fieldVal('listSearch').trim();
  const shown = searching ? keys : keys.slice(0, listMonthLimit);
  return shown.map(key => {
    const list = groups.get(key);
    const label = key ? `${Number(key.slice(0, 4))}年${Number(key.slice(5))}月` : '日付なし';
    return `<details class="month-group" data-month="${key}" ${searching || listOpenMonths.has(key) ? 'open' : ''}><summary>${label}<span>${list.length}件</span></summary>${list.map(e => e.html()).join('')}</details>`;
  }).join('') + (keys.length > shown.length ? `<button type="button" class="btn btn-soft btn-sm full-btn" id="listMoreBtn">以前の月を表示（あと${keys.length - shown.length}か月）</button>` : '');
}

function bindListBox(box) {
  box.querySelectorAll('.month-group').forEach(d => d.addEventListener('toggle', () => {
    if (d.open) listOpenMonths.add(d.dataset.month); else listOpenMonths.delete(d.dataset.month);
  }));
  box.querySelector('#listMoreBtn')?.addEventListener('click', () => { listMonthLimit += 6; renderList(); });
}

const emptyListHtml = (filtering) => `<div class="chart-empty">${filtering ? '該当する記録がありません' : 'まだ記録がありません'}${filtering ? '<br><button type="button" class="btn btn-soft btn-sm" onclick="resetListFilters()">絞り込みを解除</button>' : ''}</div>`;

function renderList() {
  document.querySelectorAll('#listKindRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.kind === listKind));
  const actBlock = document.getElementById('listActivityBlock');
  const healthBlock = document.getElementById('listHealthBlock');
  healthBlock.style.display = listKind === 'health' ? 'block' : 'none';
  actBlock.style.display = listKind === 'health' ? 'none' : 'block';
  const q = fieldVal('listSearch').trim().toLowerCase();
  const words = q.split(/[\s　]+/).filter(Boolean);
  const hit = (text) => words.every(w => text.includes(w));
  const count = document.getElementById('listCountText');

  if (listKind !== 'health') {
    const timeline = listKind === 'all';
    const range = periodRange(fieldVal('listPeriod'));
    const sort = fieldVal('listActSort');
    const sub = document.getElementById('listSubFilter');
    const opts = timeline ? [] : subFilterOptions(listKind);
    const current = opts.some(o => o[0] === sub.value) ? sub.value : '';
    sub.innerHTML = '<option value="">すべて</option>' + opts.map(o => `<option value="${escapeHtml(o[0])}">${escapeHtml(o[1])}</option>`).join('');
    sub.value = current;
    sub.style.display = opts.length ? '' : 'none';
    document.getElementById('listAddBtn').style.display = timeline ? 'none' : '';
    if (!timeline) document.getElementById('listAddBtn').textContent = `＋ ${ACTIVITY_META[listKind].name}を追加`;

    let entries = [];
    (timeline ? ACTIVITY_TYPES : [listKind]).forEach(type => {
      activities[type].forEach(x => {
        if ((range.from || range.to) && !inRange(x.date, range)) return;
        if (!matchesSubFilter(x, current)) return;
        if (words.length && !hit(activitySearchText(type, x))) return;
        entries.push({ date: x.date, key: (x.date || '0000') + x.createdAt, html: () => activityRow(type, x) });
      });
    });
    if (timeline) {
      records.forEach(r => {
        if ((range.from || range.to) && !inRange(r.date, range)) return;
        if (words.length && !hit(healthSearchText(r))) return;
        entries.push({ date: r.date, key: r.date + r.updatedAt, html: () => healthRow(r) });
      });
    }
    entries.sort((a, b) => sort === 'asc' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key));
    count.textContent = `${entries.length}件`;
    const box = document.getElementById('listActContainer');
    box.innerHTML = entries.length ? monthGroupsHtml(entries) : emptyListHtml(!!(words.length || current || range.from || range.to));
    bindListBox(box);
    return;
  }

  const tF = fieldVal('listTimingFilter');
  const mF = fieldVal('listMenuFilter');
  const sort = fieldVal('listSortSelect');
  let list = [...records];
  if (tF && tF !== '__all__') list = list.filter(r => r.timing === (tF === '__none__' ? '' : tF));
  if (mF && mF !== '__all__') list = list.filter(r => (r.menus || []).includes(mF));
  if (words.length) list = list.filter(r => hit(healthSearchText(r)));

  const avgFw = (r) => {
    const nums = (r.footworkSessions || []).map(s => s.achievement).filter(v => v !== null && v !== undefined && !Number.isNaN(Number(v)));
    return nums.length ? nums.reduce((a, b) => a + Number(b), 0) / nums.length : -1;
  };
  list.sort((a, b) => {
    if (sort === 'asc') return (a.date + a.updatedAt).localeCompare(b.date + b.updatedAt);
    if (sort === 'weight_desc') return (b.weight ?? -1) - (a.weight ?? -1);
    if (sort === 'weight_asc') return (a.weight ?? 9999) - (b.weight ?? 9999);
    if (sort === 'fw_desc') return avgFw(b) - avgFw(a);
    return (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt);
  });

  // メニューで絞り込んだときは、練習画面の記録も一緒に表示する
  const practices = (mF && mF !== '__all__' && (!tF || tF === '__all__'))
    ? sortedActivities('practice').filter(p => p.menus.includes(mF) && (!words.length || hit(activitySearchText('practice', p)))) : [];
  count.textContent = `${list.length + practices.length}件`;
  const box = document.getElementById('listContainer');
  const filtering = !!(words.length || (tF && tF !== '__all__') || (mF && mF !== '__all__'));
  if (!list.length && !practices.length) { box.innerHTML = emptyListHtml(filtering); return; }

  if (sort === 'desc' || sort === 'asc') {
    const entries = [
      ...list.map(r => ({ date: r.date, key: r.date + r.updatedAt, html: () => healthRow(r) })),
      ...practices.map(p => ({ date: p.date, key: p.date + p.createdAt, html: () => activityRow('practice', p) }))
    ].sort((a, b) => sort === 'asc' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key));
    box.innerHTML = monthGroupsHtml(entries);
  } else {
    const limit = listMonthLimit * 8;
    box.innerHTML = list.slice(0, limit).map(healthRow).join('') + practices.map(p => activityRow('practice', p)).join('')
      + (list.length > limit ? '<button type="button" class="btn btn-soft btn-sm full-btn" id="listMoreBtn">さらに表示</button>' : '');
  }
  bindListBox(box);
}

// ====== 日付の詳細シート ======
function datesWithData() {
  return [...new Set([
    ...records.map(r => r.date),
    ...ACTIVITY_TYPES.flatMap(t => activities[t].map(x => x.date)),
    ...loadFwSyncList().filter(matchesPlayerFilter).map(e => e.date)
  ].filter(isDateStr))].sort();
}

function openDateDetail(dateStr) {
  const dayRecs = records.filter(r => r.date === dateStr).sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
  const fwList = getFwSessionsForDate(dateStr);
  const holiday = holidayName(dateStr);
  document.getElementById('detailTitle').textContent = `${formatDateJp(dateStr)}${holiday ? ` ${holiday}` : ''}`;

  const dates = datesWithData();
  const prev = dates.filter(d => d < dateStr).pop();
  const next = dates.find(d => d > dateStr);
  const navBtn = (date, label) => `<button type="button" class="btn btn-outline btn-sm" data-goto="${date || ''}" ${date ? '' : 'disabled'}>${label}</button>`;
  let html = `<div class="detail-nav">${navBtn(prev, '‹ 前の記録')}${navBtn(next, '次の記録 ›')}</div>`;
  html += dayRecs.map(r => renderRecordCardHtml(r, true)).join('');
  if (fwList.length > 0) {
    html += `<div class="fw-linked-box" style="margin-top:8px;">
      <div class="fw-linked-head"><span>この日のフットワーク (${fwList.length}件)</span></div>
      ${fwList.map(s => {
        const ach = (s.achievement !== null && s.achievement !== undefined) ? `達成率 <strong>${escapeHtml(s.achievement)}%</strong>` : '回数のみ';
        return `<div class="fw-linked-item"><span>${escapeHtml(s.time || '')} ${ach} / ${escapeHtml(s.playedCount)}回 / ${escapeHtml(s.intervalSec || '--')}秒${s.player ? ` (${escapeHtml(s.player)})` : ''}</span></div>`;
      }).join('')}
    </div>`;
  }
  html += activitiesOn(dateStr).map(a => activityCardHtml(a.type, a.item)).join('');
  const events = scheduleEventsForDate(dateStr);
  if (events.length) html += `<div class="hint">予定：${events.map(e => escapeHtml(`${e.start ? `${e.start} ` : ''}${e.title}`)).join('、')}</div>`;
  if (!dayRecs.length && !fwList.length && !activitiesOn(dateStr).length) html += '<div class="chart-empty">この日の記録はまだありません</div>';
  html += `<div class="day-actions"><button type="button" class="btn btn-primary full" data-health="${dateStr}">この日の健康記録を追加</button>${ACTIVITY_TYPES.map(t => `<button type="button" class="btn btn-soft btn-sm" data-add="${t}">${ACTIVITY_META[t].ico} ${ACTIVITY_META[t].name}を追加</button>`).join('')}</div>`;

  const body = document.getElementById('detailBody');
  body.innerHTML = html;
  body.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => { if (b.dataset.goto) openDateDetail(b.dataset.goto); }));
  body.querySelector('[data-health]').addEventListener('click', () => openHealthForDate(dateStr));
  body.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => { closeSheet('detailSheet'); openActivity(b.dataset.add, null, dateStr); }));
  openSheet('detailSheet');
  body.closest('.sheet').scrollTop = 0;
}

// ====== 共有レポート（指導者・保護者向け） ======
function buildReport(period) {
  const range = periodRange(period);
  const recs = recordsInRange(range);
  const today = getLocalDateStr();
  const acts = (t) => activitiesInRange(t, range.from, range.to).sort((a, b) => a.date.localeCompare(b.date));
  const allDates = [...recs.map(r => r.date), ...ACTIVITY_TYPES.flatMap(t => acts(t).map(x => x.date))].filter(Boolean).sort();
  const from = range.from || allDates[0] || today;
  const to = range.to && range.to < today ? range.to : today;
  const lines = [`【バド記録 活動レポート】${settings.nickname || profileName()}`, `期間：${formatDateJp(from)} 〜 ${formatDateJp(to)}`, `記録した日数：${new Set(allDates).size}日`];
  const nums = (key) => recs.map(r => r[key]).filter(v => v !== null);
  const avg = (v) => (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1);
  const change = (key, label, unit) => {
    const v = nums(key);
    if (!v.length) return;
    const d = v[v.length - 1] - v[0];
    lines.push(`・${label}：${v[v.length - 1]}${unit}${v.length > 1 ? `（期間内の変化 ${d > 0 ? '+' : ''}${d.toFixed(1)}${unit}）` : ''}`);
  };
  if (recs.length) {
    lines.push('', '健康');
    change('height', '身長', 'cm');
    change('weight', '体重', 'kg');
    change('bodyFat', '体脂肪率', '%');
    if (nums('sleep').length) lines.push(`・睡眠時間の平均：${avg(nums('sleep'))}時間`);
    if (nums('fatigue').length) lines.push(`・疲労度の平均：${avg(nums('fatigue'))} / 5`);
    const tension = new Map();
    recs.forEach(r => r.tensions.forEach(t => tension.set(t, (tension.get(t) || 0) + 1)));
    if (tension.size) lines.push(`・張り・違和感：${[...tension].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}回`).join('、')}`);
  }
  const practices = acts('practice');
  if (practices.length) {
    const menu = new Map();
    practices.forEach(p => p.menus.forEach(m => menu.set(m, (menu.get(m) || 0) + 1)));
    lines.push('', '練習', `・${practices.length}回、合計 ${formatMinutes(practices.reduce((n, p) => n + (p.minutes || 0), 0))}`);
    if (menu.size) lines.push(`・多かった内容：${[...menu].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n}(${c})`).join('、')}`);
  }
  const matches = acts('match');
  if (matches.length) {
    const w = matches.filter(m => m.result === '勝ち').length, l = matches.filter(m => m.result === '負け').length;
    lines.push('', '試合', `・${matches.length}試合 ${w}勝${l}敗`);
    matches.slice(-5).forEach(m => lines.push(`・${formatShortDate(m.date)} ${activitySummaryLine('match', m)}`));
  }
  const tours = acts('tournament');
  if (tours.length) { lines.push('', '大会'); tours.forEach(t => lines.push(`・${formatShortDate(t.date)} ${activitySummaryLine('tournament', t)}`)); }
  if (activities.goal.length) { lines.push('', '目標'); sortedActivities('goal').slice(0, 8).forEach(g => lines.push(`・${activitySummaryLine('goal', g)}`)); }
  const fw = fwPoints(range);
  if (fw.length) lines.push('', 'フットワーク', `・実施 ${fw.length}日、平均達成率 ${Math.round(fw.reduce((a, b) => a + b.value, 0) / fw.length)}%`);
  const foods = acts('food');
  if (foods.length) lines.push('', '食事', `・記録した日数：${foods.length}日`);
  if (!allDates.length) lines.push('', 'この期間の記録はありません。');
  return lines.join('\n');
}

function updateReport() { setField('reportText', buildReport(fieldVal('reportPeriod'))); }
function openReportSheet() { updateReport(); openSheet('reportSheet'); }
async function copyReport() {
  try { await navigator.clipboard.writeText(fieldVal('reportText')); showToast('レポートをコピーしました'); }
  catch { document.getElementById('reportText').select(); showToast('文章を選択しました。コピーしてください'); }
}
function shareReport() { shareText('バド記録 活動レポート', fieldVal('reportText')); }
function printReport() {
  document.getElementById('printArea').textContent = fieldVal('reportText');
  document.body.classList.add('printing-report');
  const done = () => { document.body.classList.remove('printing-report'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

// ====== 日本の祝日（2022年以降の制度） ======
const holidayCache = new Map();
function holidaysOfYear(y) {
  if (holidayCache.has(y)) return holidayCache.get(y);
  const map = new Map();
  const key = (m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const add = (m, d, name) => map.set(key(m, d), name);
  const monday = (m, n) => 1 + ((8 - new Date(y, m - 1, 1).getDay()) % 7) + (n - 1) * 7;
  const equinox = (base) => Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  add(1, 1, '元日'); add(1, monday(1, 2), '成人の日'); add(2, 11, '建国記念の日'); add(2, 23, '天皇誕生日');
  add(3, equinox(20.8431), '春分の日'); add(4, 29, '昭和の日'); add(5, 3, '憲法記念日'); add(5, 4, 'みどりの日'); add(5, 5, 'こどもの日');
  add(7, monday(7, 3), '海の日'); add(8, 11, '山の日'); add(9, monday(9, 3), '敬老の日'); add(9, equinox(23.2488), '秋分の日');
  add(10, monday(10, 2), 'スポーツの日'); add(11, 3, '文化の日'); add(11, 23, '勤労感謝の日');
  const base = [...map.keys()].sort();
  // 国民の休日：祝日にはさまれた平日
  base.forEach(d => {
    const mid = addDaysStr(d, 1);
    if (!map.has(mid) && base.includes(addDaysStr(d, 2))) map.set(mid, '国民の休日');
  });
  // 振替休日：日曜の祝日の次の平日
  base.forEach(d => {
    if (new Date(`${d}T12:00:00`).getDay() !== 0) return;
    let s = addDaysStr(d, 1);
    while (map.has(s)) s = addDaysStr(s, 1);
    map.set(s, '振替休日');
  });
  holidayCache.set(y, map);
  return map;
}
function holidayName(dateStr) {
  return isDateStr(dateStr) ? holidaysOfYear(Number(dateStr.slice(0, 4))).get(dateStr) || '' : '';
}

// ====== 予定の保存 ======
function loadScheduleEvents() {
  try { const v = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || '[]'); scheduleEvents = Array.isArray(v) ? v : []; }
  catch { scheduleEvents = []; }
}
function persistScheduleEvents() { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(scheduleEvents)); }
function scheduleColor(type) { return SCHEDULE_COLORS[type] || SCHEDULE_COLORS['その他'] || '#666666'; }
function scheduleEventsForDate(date) { return scheduleEvents.filter(e => e.date === date).sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99')); }

function fillTypeSelect(id, current) {
  const hidden = new Set(settings.scheduleTypes.filter(t => t.hidden).map(t => t.name));
  const names = SCHEDULE_TYPES.filter(t => !hidden.has(t) || t === current);
  if (current && !names.includes(current)) names.push(current);
  const sel = document.getElementById(id);
  sel.innerHTML = names.map(n => `<option>${escapeHtml(n)}</option>`).join('');
  sel.value = current || names[0];
}

function openScheduleForm(id = null, date = selectedScheduleDate, source = null) {
  editingScheduleId = id;
  const e = id ? scheduleEvents.find(x => x.id === id) : null;
  const v = e || source;
  document.getElementById('scheduleSheetTitle').textContent = e ? '予定を編集' : source ? '予定を複製' : '予定を追加';
  setField('schTitle', v?.title);
  setField('schDate', e?.date || date || getLocalDateStr());
  setField('schStart', v?.start);
  setField('schEnd', v?.end);
  setField('schPlace', v?.place);
  setField('schMemo', v?.memo);
  fillTypeSelect('schType', v?.type || '部活');
  setField('schRepeat', 'none');
  document.getElementById('schRepeatBtnWrap').style.display = e ? 'none' : '';
  document.getElementById('schRepeatEndWrap').style.display = 'none';
  setField('schRepeatEnd', '');
  document.getElementById('scheduleDeleteBtn').style.display = e ? 'block' : 'none';
  updateDatalists();
  updateOverlapWarning();
  openSheet('scheduleSheet');
}

// 入力中の内容を引き継いで「繰り返す予定」の画面へ
function switchToRepeat() {
  const date = fieldVal('schDate') || selectedScheduleDate || getLocalDateStr();
  const source = {
    title: fieldVal('schTitle'), type: fieldVal('schType'), start: fieldVal('schStart'), end: fieldVal('schEnd'),
    place: fieldVal('schPlace'), memo: fieldVal('schMemo'), weekdays: [new Date(`${date}T12:00:00`).getDay()], freq: 'weekly'
  };
  selectedScheduleDate = date;
  closeSheet('scheduleSheet');
  openRuleForm(null, source);
  document.getElementById('ruleSheetTitle').textContent = '繰り返す予定を追加';
}

function duplicateSchedule(id) {
  const e = scheduleEvents.find(x => x.id === id);
  if (e) openScheduleForm(null, addDaysStr(e.date, 7), e);
}

function applySchedulePreset(preset) {
  const map = {
    '通常練習': ['通常練習', '部活'], '練習試合': ['練習試合', '試合'], '公式戦': ['公式戦', '試合'], '大会': ['大会', '大会'],
    '部活休み': ['部活休み', '休み'], '練習時間変更': ['練習時間変更', '部活'], '集合時間': ['集合時間', '部活']
  };
  const v = map[preset]; if (!v) return;
  setField('schTitle', v[0]);
  fillTypeSelect('schType', v[1]);
  if (preset === '通常練習') { setField('schStart', '16:00'); setField('schEnd', '18:00'); }
  if (preset === '練習試合' || preset === '公式戦' || preset === '大会') setField('schMemo', '集合時間：\n持ち物：');
  if (preset === '部活休み') { setField('schStart', ''); setField('schEnd', ''); }
  if (preset === '集合時間') setField('schMemo', '集合時間：');
  updateOverlapWarning();
}

function hasScheduleOverlap(candidate, ignoreId = null) {
  if (!candidate.start || !candidate.end) return [];
  return scheduleEvents.filter(e => e.id !== ignoreId && e.date === candidate.date && e.start && e.end && candidate.start < e.end && candidate.end > e.start);
}

function updateOverlapWarning() {
  const box = document.getElementById('scheduleOverlapWarning');
  const c = { date: fieldVal('schDate'), start: fieldVal('schStart'), end: fieldVal('schEnd') };
  let text = '';
  if (c.start && c.end && c.end <= c.start) text = '終了時間は開始時間より後にしてください。';
  else {
    const list = hasScheduleOverlap(c, editingScheduleId);
    if (list.length) text = `時間が重なる予定があります：${list.map(e => `${e.title}（${e.start}〜${e.end}）`).join('、')}`;
  }
  box.textContent = text;
  box.style.display = text ? 'block' : 'none';
}

function nthOfMonth(dateStr) { return Math.ceil(Number(dateStr.slice(8)) / 7); }
function isLastWeekdayOfMonth(dateStr) { return addDaysStr(dateStr, 7).slice(0, 7) !== dateStr.slice(0, 7); }

function repeatDates(base, repeat, until) {
  const dates = [base];
  if (repeat === 'monthly') {
    const dow = new Date(`${base}T12:00:00`).getDay(), nth = nthOfMonth(base);
    for (let d = addDaysStr(base, 1); d <= until && dates.length < 366; d = addDaysStr(d, 1)) {
      if (new Date(`${d}T12:00:00`).getDay() === dow && nthOfMonth(d) === nth) dates.push(d);
    }
    return dates;
  }
  const step = repeat === 'weekly' ? 7 : repeat === 'biweekly' ? 14 : 1;
  for (let d = addDaysStr(base, step); d <= until && dates.length < 366; d = addDaysStr(d, step)) dates.push(d);
  return dates;
}

async function saveScheduleEvent(ev) {
  ev.preventDefault();
  const start = fieldVal('schStart'), end = fieldVal('schEnd');
  if (start && end && end <= start) { await showAlert('終了時間は開始時間より後にしてください。'); return; }
  const old = editingScheduleId ? scheduleEvents.find(x => x.id === editingScheduleId) : null;
  const base = {
    id: editingScheduleId || `sch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: fieldVal('schTitle').trim(), date: fieldVal('schDate'), start, end,
    place: fieldVal('schPlace').trim(), memo: fieldVal('schMemo').trim(), type: fieldVal('schType'),
    seriesId: old?.seriesId || null, createdAt: old?.createdAt || new Date().toISOString()
  };
  if (!base.title || !base.date) { showToast('予定名と日付を入力してください'); return; }
  const overlaps = hasScheduleOverlap(base, editingScheduleId);
  if (overlaps.length && !await askConfirm(`同じ時間帯に重なる予定があります：\n${overlaps.map(x => x.title).join('、')}\n\nこのまま保存しますか？`, { okText: '保存する' })) return;
  if (old) {
    scheduleEvents = scheduleEvents.map(x => x.id === old.id ? { ...x, ...base, ...(x.ruleId ? { edited: true } : {}) } : x);
  } else {
    const repeat = fieldVal('schRepeat'), until = fieldVal('schRepeatEnd');
    if (repeat !== 'none' && (!until || until < base.date)) { await showAlert('繰り返しの終了日を正しく指定してください。'); return; }
    const dates = repeat === 'none' ? [base.date] : repeatDates(base.date, repeat, until);
    const seriesId = dates.length > 1 ? base.id : null;
    dates.forEach((date, i) => scheduleEvents.push({ ...base, id: i === 0 ? base.id : `${base.id}_${i}`, date, seriesId }));
  }
  persistScheduleEvents();
  captureAutoBackup('update');
  selectedScheduleDate = base.date;
  calYear = Number(base.date.slice(0, 4));
  calMonth = Number(base.date.slice(5, 7)) - 1;
  closeSheet('scheduleSheet');
  renderCalendar();
  showToast('予定を保存しました');
}

async function deleteScheduleEvent() {
  if (editingScheduleId && await deleteScheduleById(editingScheduleId)) closeSheet('scheduleSheet');
}

async function deleteScheduleById(id) {
  const ev = scheduleEvents.find(x => x.id === id);
  if (!ev) return false;
  const rule = ev.ruleId && scheduleRules.find(r => r.id === ev.ruleId);
  let choice = 'one';
  if (rule || ev.seriesId) {
    choice = await openDialog({
      title: '予定の削除', message: `「${ev.title}」は繰り返しの予定です。どれを削除しますか？`,
      buttons: [
        { label: `この予定だけ（${formatShortDate(ev.date)}）`, value: 'one', cls: 'btn-danger' },
        { label: 'この日以降すべて', value: 'after', cls: 'btn-danger' },
        { label: rule ? '自動登録ごと削除（過去の予定は残る）' : '繰り返しの予定すべて', value: 'series', cls: 'btn-danger' },
        { label: 'キャンセル', value: null }
      ]
    });
    if (!choice) return false;
  } else if (!await askConfirm(`${formatDateJp(ev.date)} ${ev.title}`, { title: 'この予定を削除しますか？', okText: '削除', danger: true })) {
    return false;
  }
  captureAutoBackup('delete');
  if (choice === 'one') {
    skipRuleDate(ev);
    scheduleEvents = scheduleEvents.filter(x => x.id !== id);
  } else if (rule) {
    if (choice === 'after') {
      rule.endDate = addDaysStr(ev.ruleDate || ev.date, -1);
      scheduleEvents = scheduleEvents.filter(x => x.id !== id && !(x.ruleId === rule.id && x.date >= ev.date));
      if (rule.endDate < rule.startDate) scheduleRules = scheduleRules.filter(r => r.id !== rule.id);
    } else {
      removeFutureRuleEvents(rule.id, getLocalDateStr());
      scheduleEvents = scheduleEvents.filter(x => x.id !== id);
      scheduleRules = scheduleRules.filter(r => r.id !== rule.id);
    }
    saveScheduleRules();
  } else {
    scheduleEvents = scheduleEvents.filter(x => x.seriesId !== ev.seriesId || (choice === 'after' && x.date < ev.date));
  }
  persistScheduleEvents();
  renderCalendar();
  showToast('予定を削除しました');
  return true;
}

function exportScheduleJson() {
  const payload = { app: 'badminton-in-app-calendar', version: 3, exportedAt: new Date().toISOString(), events: scheduleEvents, rules: scheduleRules };
  downloadTextFile(`badminton-calendar-${getLocalDateStr()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  showToast('予定のJSONバックアップを保存しました');
}
function importScheduleJson() { const input = document.getElementById('scheduleJsonInput'); input.value = ''; input.click(); }
function handleScheduleJsonImport(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(String(reader.result || '{}'));
      if (!Array.isArray(data.events)) throw new Error();
      const incoming = data.events.filter(e => e && e.id && e.date && e.title);
      if (!await askConfirm(`${incoming.length}件の予定を読み込んで、今の予定と統合します（同じ予定は上書き）。`, { title: '予定の復元', okText: '統合する' })) return;
      mergeScheduleData(incoming, data.rules);
      renderCalendar();
      showToast(`${incoming.length}件の予定を復元しました`);
    } catch { showAlert('予定バックアップJSONを読み込めませんでした。'); }
  };
  reader.readAsText(file, 'utf-8');
}

// ---- カレンダーアプリ向け .ics 出力 ----
function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line) {
  const enc = new TextEncoder();
  let out = '', len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > 73) { out += '\r\n '; len = 1; }
    out += ch;
    len += n;
  }
  return out;
}
function buildIcs(events, alarmMinutes) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const d = (s) => s.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//bad-record//JA', 'CALSCALE:GREGORIAN'];
  events.forEach(e => {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@bad-record`, `DTSTAMP:${stamp}`);
    if (e.start) {
      lines.push(`DTSTART:${d(e.date)}T${e.start.replace(':', '')}00`);
      if (e.end && e.end > e.start) lines.push(`DTEND:${d(e.date)}T${e.end.replace(':', '')}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${d(e.date)}`, `DTEND;VALUE=DATE:${d(addDaysStr(e.date, 1))}`);
    }
    lines.push(`SUMMARY:${icsEscape(e.title)}`);
    if (e.place) lines.push(`LOCATION:${icsEscape(e.place)}`);
    if (e.memo) lines.push(`DESCRIPTION:${icsEscape(e.memo)}`);
    if (alarmMinutes) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(e.title)}`, `TRIGGER:-PT${alarmMinutes}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
async function exportIcs() {
  const events = scheduleEvents.filter(e => e.date >= getLocalDateStr()).sort((a, b) => a.date.localeCompare(b.date));
  if (!events.length) { showToast('今日以降の予定がありません'); return; }
  const alarm = await openDialog({
    title: 'カレンダーアプリ用に書き出し',
    message: `今日以降の予定 ${events.length}件を .ics ファイルにします。スマホのカレンダーに取り込むと通知を受け取れます。\n通知のタイミングを選んでください。`,
    buttons: [
      { label: '通知なし', value: 0 }, { label: '30分前', value: 30, cls: 'btn-primary' }, { label: '1時間前', value: 60 },
      { label: '1日前', value: 1440 }, { label: 'キャンセル', value: null }
    ]
  });
  if (alarm === null) return;
  downloadTextFile('badminton-schedule.ics', buildIcs(events, alarm), 'text/calendar;charset=utf-8');
  showToast('.icsファイルを書き出しました');
}

// ====== カレンダータブ ======
const CAL_MODES = [['plan', '予定・記録'], ['activity', '練習・休養'], ['fatigue', '疲労度'], ['tension', '体の張り'], ['count', '件数']];

function setCalendarView(view) { calendarView = view === 'week' ? 'week' : 'month'; renderCalendar(); }

function shiftMonth(delta) {
  if (calendarView === 'week') {
    selectedScheduleDate = addDaysStr(selectedScheduleDate || getLocalDateStr(), delta * 7);
    calYear = Number(selectedScheduleDate.slice(0, 4));
    calMonth = Number(selectedScheduleDate.slice(5, 7)) - 1;
  } else {
    calMonth += delta;
    if (calMonth < 0) { calMonth = 11; calYear--; }
    if (calMonth > 11) { calMonth = 0; calYear++; }
    // 表示中の月に合わせて選択日も移動する
    const prefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
    const today = getLocalDateStr();
    selectedScheduleDate = today.startsWith(prefix) ? today : `${prefix}-01`;
  }
  renderCalendar();
}

function goTodayMonth() {
  const now = new Date();
  calYear = now.getFullYear();
  calMonth = now.getMonth();
  selectedScheduleDate = getLocalDateStr();
  renderCalendar();
}

function selectCalendarDate(dateStr) {
  selectedScheduleDate = dateStr;
  calYear = Number(dateStr.slice(0, 4));
  calMonth = Number(dateStr.slice(5, 7)) - 1;
  renderCalendar();
}


function calCellHtml(dateStr, ctx) {
  const dayRecs = records.filter(r => r.date === dateStr);
  const fwList = getFwSessionsForDate(dateStr);
  const events = scheduleEventsForDate(dateStr);
  const acts = activitiesOn(dateStr);
  const holiday = holidayName(dateStr);
  const dow = new Date(`${dateStr}T12:00:00`).getDay();
  const classes = ['cal-cell'];
  if (dateStr === ctx.today) classes.push('today');
  if (dateStr === selectedScheduleDate) classes.push('selected-day');
  if (calendarView === 'month' && Number(dateStr.slice(5, 7)) - 1 !== calMonth) classes.push('other-month');
  if (dow === 0 || holiday) classes.push('sun');
  else if (dow === 6) classes.push('sat');

  let body = '';
  const mode = settings.calMode;
  if (mode === 'plan') {
    if (dayRecs.length || acts.length) classes.push('has-rec'); else if (fwList.length) classes.push('has-fw');
    if (events.length) classes.push('has-events');
    const hasBody = dayRecs.some(r => r.weight !== null || r.bodyFat !== null || r.height !== null || r.source !== 'footwork');
    const dots = [hasBody ? '<span class="dot body"></span>' : '', fwList.length ? '<span class="dot fw"></span>' : '',
      ...events.slice(0, 3).map(e => `<span class="event-dot" style="background:${scheduleColor(e.type)}"></span>`)].join('');
    const icons = [...new Set(acts.map(a => ACTIVITY_META[a.type].ico))];
    const weight = [...dayRecs].filter(r => r.weight !== null).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]?.weight;
    body = `<div class="cal-dots">${dots}</div><div class="cal-mini">${icons.slice(0, 2).join('')}${icons.length > 2 ? '+' : ''}</div><div class="cal-mini cal-weight">${weight !== undefined ? `${Math.round(weight * 100) / 100}<small>kg</small>` : ''}</div>`;
  } else {
    const has = dayRecs.length || acts.length || fwList.length;
    let cls = '', label = '';
    if (mode === 'activity') {
      const s = ctx.sets;
      if (s.match.has(dateStr)) { cls = 'c-match'; label = '試合'; }
      else if (s.practice.has(dateStr)) { cls = 'c-practice'; label = '練習'; }
      else if (s.rest.has(dateStr) && dateStr <= ctx.today) { cls = 'c-rest'; label = '休養'; }
      else if (has) { cls = 'c-data'; label = '記録'; }
    } else if (mode === 'fatigue') {
      const v = dayRecs.map(r => r.fatigue).filter(x => x !== null);
      if (v.length) { const f = Math.min(5, Math.max(1, Math.round(Math.max(...v)))); cls = `c-f${f}`; label = `疲${f}`; }
      else if (has) cls = 'c-data';
    } else if (mode === 'tension') {
      if (dayRecs.some(r => r.tensions.length)) { cls = 'c-tension'; label = '張り'; }
      else if (dayRecs.length) { cls = 'c-rest'; label = 'なし'; }
      else if (has) cls = 'c-data';
    } else {
      const n = dayRecs.length + acts.length;
      if (n) { cls = `c-n${Math.min(3, n)}`; label = `${n}件`; }
    }
    if (cls) classes.push(cls);
    body = `<div class="cal-mini cal-label">${label}</div>`;
  }
  const aria = `${formatDateJp(dateStr)}${holiday ? ` ${holiday}` : ''} 予定${events.length}件 記録${dayRecs.length + acts.length}件`;
  return `<button type="button" class="${classes.join(' ')}" data-date="${dateStr}" aria-label="${escapeHtml(aria)}"><div class="cal-day-num">${Number(dateStr.slice(8))}</div>${body}</button>`;
}

function renderCalendarSummary(sets, today) {
  const prefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  const last = new Date(calYear, calMonth + 1, 0).getDate();
  let logged = 0, practice = 0, match = 0, rest = 0;
  const fatigue = [];
  for (let d = 1; d <= last; d++) {
    const date = `${prefix}-${String(d).padStart(2, '0')}`;
    if (records.some(r => r.date === date) || activitiesOn(date).length) logged++;
    const p = sets.practice.has(date), m = sets.match.has(date);
    if (p && date <= today) practice++;
    if (m && date <= today) match++;
    if (date <= today && sets.rest.has(date) && !p && !m) rest++; // 色分けと同じく「休養」と記録した日を数える
    records.forEach(r => { if (r.date === date && r.fatigue !== null) fatigue.push(r.fatigue); });
  }
  const box = (val, label) => `<div class="cal-stat"><strong>${val}</strong><span>${label}</span></div>`;
  document.getElementById('calSummary').innerHTML = box(`${logged}日`, '記録した日') + box(`${practice}日`, '練習') + box(`${match}日`, '試合')
    + box(`${rest}日`, '休養') + box(fatigue.length ? (fatigue.reduce((a, b) => a + b, 0) / fatigue.length).toFixed(1) : '–', '平均疲労');
}

function renderCalendarLegend() {
  const items = {
    plan: [['var(--primary)', '健康記録'], ['#666666', 'フットワーク'], ...SCHEDULE_TYPES.filter(t => !settings.scheduleTypes.find(x => x.name === t)?.hidden).map(t => [scheduleColor(t), t])],
    activity: [['var(--primary)', '練習'], ['#1a1a1a', '試合'], ['#e5e5e5', '休養'], ['#f2f2f2', '記録のみ']],
    fatigue: [['#f2f2f2', '1 元気'], ['#dedede', '2'], ['#b3b3b3', '3'], ['#666666', '4'], ['#1a1a1a', '5 疲れ']],
    tension: [['var(--primary)', '張り・違和感あり'], ['#e5e5e5', 'なし'], ['#f2f2f2', '健康記録なし']],
    count: [['var(--primary-soft)', '1件'], ['var(--primary-border)', '2件'], ['var(--primary)', '3件以上']]
  }[settings.calMode] || [];
  document.getElementById('scheduleLegend').innerHTML = items.map(([c, l]) => `<span><i class="event-dot" style="background:${c}"></i>${escapeHtml(l)}</span>`).join('');
}

function renderCalendar() {
  if (!CAL_MODES.some(m => m[0] === settings.calMode)) settings.calMode = 'plan';
  const today = getLocalDateStr();
  const prefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
  let start, total;
  if (calendarView === 'week') {
    start = weekStartOf(selectedScheduleDate || today);
    total = 7;
    const end = addDaysStr(start, 6);
    document.getElementById('calTitle').textContent = `${start.slice(0, 4)}年 ${formatShortDate(start)}〜${formatShortDate(end)}`;
    generateWeeklyEvents(end);
  } else {
    const first = `${prefix}-01`;
    start = weekStartOf(first);
    const offset = (new Date(`${first}T12:00:00`).getDay() - settings.weekStart + 7) % 7;
    total = Math.ceil((offset + new Date(calYear, calMonth + 1, 0).getDate()) / 7) * 7;
    document.getElementById('calTitle').textContent = `${calYear}年 ${calMonth + 1}月`;
    generateWeeklyEvents(addDaysStr(start, total - 1));
  }
  document.getElementById('calMonthViewBtn').classList.toggle('btn-primary', calendarView === 'month');
  document.getElementById('calWeekViewBtn').classList.toggle('btn-primary', calendarView === 'week');

  const mode = document.getElementById('calModeRow');
  mode.innerHTML = CAL_MODES.map(([k, l]) => `<button type="button" class="chip ${settings.calMode === k ? 'active' : ''}" data-mode="${k}" aria-pressed="${settings.calMode === k}">${l}</button>`).join('');
  mode.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { settings.calMode = b.dataset.mode; saveSettings(); renderCalendar(); }));

  document.getElementById('calDowRow').innerHTML = [0, 1, 2, 3, 4, 5, 6].map(i => {
    const d = (i + settings.weekStart) % 7;
    return `<div class="cal-dow ${d === 0 ? 'sun' : d === 6 ? 'sat' : ''}">${WEEKDAYS[d]}</div>`;
  }).join('');

  const ctx = { today, sets: dayClassSets() };
  const grid = document.getElementById('calGrid');
  grid.innerHTML = Array.from({ length: total }, (_, i) => calCellHtml(addDaysStr(start, i), ctx)).join('');
  grid.querySelectorAll('[data-date]').forEach(b => b.addEventListener('click', () => selectCalendarDate(b.dataset.date)));
  renderCalendarSummary(ctx.sets, today);
  renderCalendarLegend();
  renderRuleList();
  renderScheduleDayList();
  renderScheduleSearch();
}

function scheduleItemHtml(e, withDate = false) {
  const done = activities.practice.some(p => p.sourceEventId === String(e.id));
  const canRecord = ['部活', '練習', '個人練習'].includes(e.type);
  const tag = e.ruleId ? '自動' : e.seriesId ? '繰り返し' : e.type;
  return `<div class="schedule-item" style="--event-color:${scheduleColor(e.type)}"><div class="schedule-item-head"><div><div class="schedule-item-title">${withDate ? `${escapeHtml(formatDateJp(e.date))}　` : ''}${escapeHtml(e.title)}</div><div class="schedule-meta">${escapeHtml(e.type)}　${e.start ? `${escapeHtml(e.start)}${e.end ? `〜${escapeHtml(e.end)}` : ''}` : '時間未設定'}${e.place ? `\n${escapeHtml(e.place)}` : ''}${e.memo ? `\n${escapeHtml(e.memo)}` : ''}</div></div><span class="mini-tag">${escapeHtml(tag)}</span></div>`
    + (canRecord ? `<button type="button" class="btn ${done ? 'btn-outline' : 'btn-green'} btn-sm full-btn" data-sch="record" data-id="${e.id}">${done ? '✓ 練習記録を開く' : '✓ この予定の実績を記録'}</button>` : '')
    + `<div class="schedule-actions"><button type="button" class="btn btn-outline btn-sm" data-sch="edit" data-id="${e.id}">編集</button><button type="button" class="btn btn-outline btn-sm" data-sch="copy" data-id="${e.id}">複製</button><button type="button" class="btn btn-outline btn-sm" data-sch="del" data-id="${e.id}">削除</button></div></div>`;
}

function renderScheduleDayList() {
  const date = selectedScheduleDate || getLocalDateStr(), list = scheduleEventsForDate(date);
  const holiday = holidayName(date);
  document.getElementById('scheduleDayTitle').textContent = `${formatDateJp(date)} の予定`;
  document.getElementById('scheduleDayCount').textContent = `${holiday ? `${holiday}・` : ''}${list.length}件`;
  renderDayRecords(date);
  document.getElementById('scheduleDayList').innerHTML = list.length
    ? list.map(e => scheduleItemHtml(e)).join('')
    : '<div class="hint">この日の予定はありません。上の「＋ 予定を追加」から登録できます。</div>';
}

function renderScheduleSearch() {
  const q = fieldVal('scheduleSearch').trim().toLowerCase();
  const box = document.getElementById('scheduleSearchResults');
  if (!q) { box.innerHTML = ''; return; }
  const today = getLocalDateStr();
  const hits = scheduleEvents.filter(e => [e.title, e.type, e.place, e.memo, e.date, formatDateJp(e.date)].join(' ').toLowerCase().includes(q));
  const upcoming = hits.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = hits.filter(e => e.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const list = [...upcoming, ...past];
  box.innerHTML = `<div class="head-sub">${list.length}件（これからの予定が先）</div>`
    + list.slice(0, 30).map(e => `<button type="button" class="record-line" data-sch="goto" data-id="${e.id}">${escapeHtml(formatDateJp(e.date))}　${escapeHtml(e.start || '')} ${escapeHtml(e.title)}${e.date < today ? '（過去）' : ''}</button>`).join('');
}

function renderDayRecords(date) {
  const lines = [
    ...records.filter(r => r.date === date).map(r => `健康${r.weight !== null ? `　${r.weight}kg` : ''}`),
    ...getFwSessionsForDate(date).map(s => `フットワーク　${s.achievement ?? '-'}%`),
    ...activitiesOn(date).map(a => `${ACTIVITY_META[a.type].ico} ${activitySummaryLine(a.type, a.item)}`)
  ];
  const box = document.getElementById('scheduleDayRecords');
  box.innerHTML = `<div class="sub-section-title" style="margin-top:14px;"><span>この日の記録</span><span class="head-sub">${lines.length}件</span></div>`
    + lines.map(t => `<button type="button" class="record-line" data-open-day>${escapeHtml(t)}</button>`).join('')
    + '<button type="button" class="btn btn-soft btn-sm full-btn" data-open-day>記録を見る・追加する</button>';
  box.querySelectorAll('[data-open-day]').forEach(b => b.addEventListener('click', () => openDateDetail(date)));
}

// ====== 自動の繰り返し登録（毎週・隔週・毎月） ======
const RULE_FREQS = ['weekly', 'biweekly', 'monthly'];

function normalizeRule(raw) {
  if (!raw || typeof raw !== 'object' || !raw.title || !isDateStr(raw.startDate)) return null;
  const weekdays = [...new Set((Array.isArray(raw.weekdays) ? raw.weekdays : []).map(Number))].filter(n => n >= 0 && n <= 6).sort();
  if (!weekdays.length) return null;
  const str = (v, n) => String(v ?? '').slice(0, n);
  const nth = Number(raw.nth);
  return {
    id: str(raw.id, 80).replace(/[^\w-]/g, '') || newId('rule'),
    title: str(raw.title, 80),
    type: str(raw.type, 20) || 'その他',
    weekdays,
    freq: RULE_FREQS.includes(raw.freq) ? raw.freq : 'weekly',
    nth: [1, 2, 3, 4, 5, -1].includes(nth) ? nth : 1,
    excludeHolidays: !!raw.excludeHolidays,
    paused: !!raw.paused,
    resumeFrom: isDateStr(raw.resumeFrom) ? raw.resumeFrom : '',
    anchorDate: isDateStr(raw.anchorDate) ? raw.anchorDate : raw.startDate,
    start: str(raw.start, 5),
    end: str(raw.end, 5),
    place: str(raw.place, 120),
    memo: str(raw.memo, 1000),
    startDate: raw.startDate,
    endDate: isDateStr(raw.endDate) ? raw.endDate : '',
    skipDates: Array.isArray(raw.skipDates) ? raw.skipDates.filter(isDateStr) : [],
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

function loadScheduleRules() {
  try {
    const v = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    scheduleRules = Array.isArray(v) ? v.map(normalizeRule).filter(Boolean) : [];
  } catch { scheduleRules = []; }
}

function saveScheduleRules() {
  try { localStorage.setItem(RULES_KEY, JSON.stringify(scheduleRules)); return true; }
  catch { showToast('保存容量が不足しています'); return false; }
}

const sundayIndex = (dateStr) => Math.round(Date.parse(`${dateStr}T00:00:00Z`) / 86400000) - new Date(`${dateStr}T12:00:00`).getDay();

function ruleMatches(rule, date) {
  if (!rule.weekdays.includes(new Date(`${date}T12:00:00`).getDay())) return false;
  if (rule.freq === 'biweekly' && Math.abs((sundayIndex(date) - sundayIndex(rule.anchorDate)) / 7) % 2 !== 0) return false;
  if (rule.freq === 'monthly' && !(rule.nth === -1 ? isLastWeekdayOfMonth(date) : nthOfMonth(date) === rule.nth)) return false;
  return !(rule.excludeHolidays && holidayName(date));
}

// ルールから予定を作る。何度実行しても重複せず、削除した日は復活しない
function generateWeeklyEvents(untilStr = '') {
  if (!scheduleRules.length) return;
  const today = getLocalDateStr();
  let until = addDaysStr(today, RULE_WEEKS_AHEAD * 7);
  if (untilStr > until) until = untilStr;
  const cap = addDaysStr(today, 730);
  if (until > cap) until = cap;
  const have = new Set(scheduleEvents.filter(e => e.ruleId).map(e => `${e.ruleId}|${e.ruleDate}`));
  const oldest = addDaysStr(today, -366);
  let added = 0;
  scheduleRules.forEach(rule => {
    if (rule.paused) return;
    const last = rule.endDate && rule.endDate < until ? rule.endDate : until;
    const skip = new Set(rule.skipDates);
    let date = [rule.startDate, rule.resumeFrom, oldest].sort().pop();
    for (; date <= last; date = addDaysStr(date, 1)) {
      if (!ruleMatches(rule, date)) continue;
      if (skip.has(date) || have.has(`${rule.id}|${date}`)) continue;
      scheduleEvents.push({
        id: `sch_w_${rule.id}_${date}`, ruleId: rule.id, ruleDate: date, date,
        title: rule.title, type: rule.type, start: rule.start, end: rule.end, place: rule.place, memo: rule.memo,
        seriesId: null, createdAt: new Date().toISOString()
      });
      added++;
    }
  });
  if (added) {
    try { persistScheduleEvents(); } catch { showToast('保存容量が不足しています'); }
  }
}

function skipRuleDate(ev) {
  const rule = ev?.ruleId && scheduleRules.find(r => r.id === ev.ruleId);
  if (!rule) return;
  rule.skipDates = [...new Set([...rule.skipDates, ev.ruleDate])];
  rule.updatedAt = new Date().toISOString();
  saveScheduleRules();
}

// バックアップの予定を統合（今ある予定は消さない）
function mergeScheduleData(events, rules) {
  const ruleMap = new Map(scheduleRules.map(r => [r.id, r]));
  (Array.isArray(rules) ? rules : []).map(normalizeRule).filter(Boolean).forEach(r => {
    const cur = ruleMap.get(r.id);
    ruleMap.set(r.id, cur ? { ...r, skipDates: [...new Set([...cur.skipDates, ...r.skipDates])] } : r);
  });
  scheduleRules = [...ruleMap.values()];
  const map = new Map(scheduleEvents.map(e => [String(e.id), e]));
  (Array.isArray(events) ? events : []).map(cleanScheduleEvent).filter(Boolean).forEach(e => map.set(e.id, e));
  scheduleEvents = [...map.values()];
  saveScheduleRules();
  persistScheduleEvents();
  generateWeeklyEvents();
}

function cleanScheduleEvent(e) {
  if (!e || !e.id || !isDateStr(e.date) || !e.title) return null;
  const id = String(e.id).replace(/[^\w-]/g, '');
  return id ? { ...e, id, title: String(e.title).slice(0, 80), type: String(e.type || 'その他').slice(0, 20) } : null;
}

function renderRuleWeekdays() {
  const box = document.getElementById('ruleWeekdays');
  const order = [0, 1, 2, 3, 4, 5, 6].map(i => (i + settings.weekStart) % 7);
  box.innerHTML = order.map(i => `<button type="button" class="chip ${ruleWeekdaySet.has(i) ? 'active' : ''}" data-d="${i}" aria-pressed="${ruleWeekdaySet.has(i)}">${WEEKDAYS[i]}</button>`).join('');
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const d = Number(b.dataset.d);
    if (ruleWeekdaySet.has(d)) ruleWeekdaySet.delete(d); else ruleWeekdaySet.add(d);
    renderRuleWeekdays();
  }));
}

function openRuleForm(id = null, source = null) {
  const rule = id ? scheduleRules.find(r => r.id === id) : null;
  const v = rule || source;
  editingRuleId = rule?.id || null;
  document.getElementById('ruleForm').reset();
  document.getElementById('ruleSheetTitle').textContent = rule ? '繰り返す予定を編集' : source ? '繰り返す予定を複製' : '繰り返す予定を追加';
  document.getElementById('ruleFromLabel').textContent = rule ? '変更する日（この日以降）*' : '開始日 *';
  ruleWeekdaySet = new Set(v ? v.weekdays : [new Date(`${selectedScheduleDate}T12:00:00`).getDay()]);
  renderRuleWeekdays();
  setField('ruleTitle', v?.title);
  fillTypeSelect('ruleType', v?.type || '部活');
  setField('ruleStart', v?.start);
  setField('ruleEnd', v?.end);
  setField('rulePlace', v?.place);
  setField('ruleMemo', v?.memo);
  setField('ruleFreq', v?.freq || 'weekly');
  setField('ruleNth', String(v?.nth || Math.min(4, nthOfMonth(selectedScheduleDate))));
  document.getElementById('ruleHoliday').checked = !!v?.excludeHolidays;
  document.getElementById('ruleNthWrap').style.display = fieldVal('ruleFreq') === 'monthly' ? '' : 'none';
  const today = getLocalDateStr();
  setField('ruleFrom', rule ? (rule.startDate > today ? rule.startDate : today) : (selectedScheduleDate || today));
  setField('ruleUntil', v?.endDate);
  const del = document.getElementById('ruleDeleteBtn');
  del.style.display = rule ? 'inline-flex' : 'none';
  del.onclick = () => deleteRule(editingRuleId);
  updateDatalists();
  openSheet('ruleSheet');
}

// 今日（指定日）以降の、手直ししていない自動予定を取り除く
function removeFutureRuleEvents(ruleId, fromDate) {
  scheduleEvents = scheduleEvents.filter(e => !(e.ruleId === ruleId && !e.edited && e.date >= fromDate));
}

function saveRule(ev) {
  ev.preventDefault();
  const title = fieldVal('ruleTitle').trim();
  const start = fieldVal('ruleStart'), end = fieldVal('ruleEnd');
  let from = fieldVal('ruleFrom');
  const until = fieldVal('ruleUntil');
  const freq = fieldVal('ruleFreq');
  if (!ruleWeekdaySet.size) { showToast('曜日を1つ以上選んでください'); return; }
  if (!title) { showToast('予定名を入力してください'); return; }
  if (!from) { showToast('開始日を選んでください'); return; }
  const today = getLocalDateStr();
  const old = editingRuleId && scheduleRules.find(r => r.id === editingRuleId);
  if (old && from < today) from = today;
  if (until && until < from) { showToast('終了日は開始日以降にしてください'); return; }
  if (start && end && end <= start) { showToast('終了時間は開始より後にしてください'); return; }
  const rule = normalizeRule({
    id: old?.id, title, type: fieldVal('ruleType'), weekdays: [...ruleWeekdaySet], start, end,
    place: fieldVal('rulePlace').trim(), memo: fieldVal('ruleMemo').trim(), freq, nth: fieldVal('ruleNth'),
    excludeHolidays: document.getElementById('ruleHoliday').checked,
    paused: old?.paused, resumeFrom: old?.resumeFrom,
    startDate: from, endDate: until, skipDates: old?.skipDates || []
  });
  // 隔週の「どちらの週か」は、最初の予定日を基準にする
  if (old && old.freq === 'biweekly' && freq === 'biweekly') rule.anchorDate = old.anchorDate;
  else {
    let d = from;
    for (let i = 0; i < 7 && !rule.weekdays.includes(new Date(`${d}T12:00:00`).getDay()); i++) d = addDaysStr(d, 1);
    rule.anchorDate = d;
  }
  if (old) {
    removeFutureRuleEvents(rule.id, from);
    scheduleRules = scheduleRules.map(r => r.id === rule.id ? rule : r);
  } else {
    scheduleRules.push(rule);
  }
  if (!saveScheduleRules()) return;
  persistScheduleEvents();
  generateWeeklyEvents();
  captureAutoBackup('update');
  closeSheet('ruleSheet');
  renderCalendar();
  showToast(rule.paused ? '保存しました（一時休止中）' : '予定を自動登録しました');
}

function toggleRulePause(id) {
  const rule = scheduleRules.find(r => r.id === id);
  if (!rule) return;
  rule.paused = !rule.paused;
  rule.updatedAt = new Date().toISOString();
  if (rule.paused) removeFutureRuleEvents(id, getLocalDateStr());
  else rule.resumeFrom = getLocalDateStr();
  saveScheduleRules();
  persistScheduleEvents();
  generateWeeklyEvents();
  renderCalendar();
  showToast(rule.paused ? '一時休止しました（今日以降の自動予定を外しました）' : '再開しました');
}

async function deleteRule(id) {
  const rule = scheduleRules.find(r => r.id === id);
  if (!rule || !await askConfirm('今日以降の自動予定も削除されます（過去の予定と、個別に編集した予定は残ります）。', { title: `「${rule.title}」の自動登録を削除しますか？`, okText: '削除', danger: true })) return;
  captureAutoBackup('delete');
  removeFutureRuleEvents(id, getLocalDateStr());
  scheduleRules = scheduleRules.filter(r => r.id !== id);
  saveScheduleRules();
  persistScheduleEvents();
  closeSheet('ruleSheet');
  renderCalendar();
  showToast('自動登録を削除しました');
}

function ruleFreqText(r) {
  const days = r.weekdays.map(d => WEEKDAYS[d]).join('・');
  if (r.freq === 'biweekly') return `隔週 ${days}`;
  if (r.freq === 'monthly') return `毎月 ${r.nth === -1 ? '最終' : `第${r.nth}`} ${days}`;
  return `毎週 ${days}`;
}

function renderRuleList() {
  const box = document.getElementById('ruleList');
  if (!scheduleRules.length) {
    box.innerHTML = '<div class="hint">「毎週 月・水は部活」のように設定すると、予定が自動で入ります。隔週・毎月第2土曜なども設定できます。</div>';
    return;
  }
  box.innerHTML = scheduleRules.map(r => `<div class="schedule-item ${r.paused ? 'paused' : ''}" style="--event-color:${scheduleColor(r.type)}"><div class="schedule-item-head"><div><div class="schedule-item-title">${escapeHtml(r.title)}</div><div class="schedule-meta">${ruleFreqText(r)}　${escapeHtml(r.start)}${r.end ? `〜${escapeHtml(r.end)}` : ''}${r.place ? `　${escapeHtml(r.place)}` : ''}\n${escapeHtml(formatDateJp(r.startDate))} から${r.endDate ? ` ${escapeHtml(formatDateJp(r.endDate))} まで` : '（終了日なし）'}${r.excludeHolidays ? '\n祝日は除く' : ''}</div></div>${r.paused ? '<span class="mini-tag">休止中</span>' : ''}</div><div class="schedule-actions"><button type="button" class="btn btn-outline btn-sm" data-rule="edit" data-id="${r.id}">編集</button><button type="button" class="btn btn-outline btn-sm" data-rule="pause" data-id="${r.id}">${r.paused ? '再開' : '一時休止'}</button><button type="button" class="btn btn-outline btn-sm" data-rule="copy" data-id="${r.id}">複製</button></div></div>`).join('');
}

function initViewEvents() {
  document.querySelectorAll('#periodRow .seg-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('#periodRow .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    analyticsPeriod = btn.dataset.period;
    if (analyticsPeriod === 'custom' && !fieldVal('rangeFrom')) {
      setField('rangeFrom', addDaysStr(getLocalDateStr(), -13));
      setField('rangeTo', getLocalDateStr());
    }
    renderAnalytics();
  }));
  ['analyticsTimingFilter', 'avgLineToggle', 'chartSpacingSelect', 'dailyAvgToggle', 'rangeFrom', 'rangeTo'].forEach(id => document.getElementById(id).addEventListener('change', renderAnalytics));
  document.getElementById('compareSelect').addEventListener('change', (e) => { compareMetric = e.target.value; renderAnalytics(); });

  ['listTimingFilter', 'listMenuFilter', 'listSortSelect', 'listPeriod', 'listActSort', 'listSubFilter'].forEach(id =>
    document.getElementById(id).addEventListener('change', () => { listMonthLimit = 6; listOpenMonths.clear(); listFirstRender = true; renderList(); }));
  document.getElementById('listSearch').addEventListener('input', renderList);
  document.getElementById('listAddBtn').addEventListener('click', () => openActivity(listKind, null, getLocalDateStr()));

  document.getElementById('scheduleSearch').addEventListener('input', renderScheduleSearch);
  document.getElementById('tab-calendar').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sch]');
    if (s) {
      const { sch, id } = s.dataset;
      if (sch === 'edit') openScheduleForm(id);
      else if (sch === 'copy') duplicateSchedule(id);
      else if (sch === 'del') deleteScheduleById(id);
      else if (sch === 'record') recordPracticeFromEvent(id);
      else if (sch === 'goto') {
        const ev = scheduleEvents.find(x => String(x.id) === id);
        if (ev) { selectCalendarDate(ev.date); document.getElementById('scheduleDayTitle').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      }
      return;
    }
    const r = e.target.closest('[data-rule]');
    if (r) {
      const { rule, id } = r.dataset;
      if (rule === 'edit') openRuleForm(id);
      else if (rule === 'pause') toggleRulePause(id);
      else if (rule === 'copy') openRuleForm(null, scheduleRules.find(x => x.id === id));
    }
  });
  ['schDate', 'schStart', 'schEnd'].forEach(id => document.getElementById(id).addEventListener('input', updateOverlapWarning));
  document.getElementById('schRepeat').addEventListener('change', (e) => {
    document.getElementById('schRepeatEndWrap').style.display = e.target.value === 'none' ? 'none' : '';
  });
  document.getElementById('ruleFreq').addEventListener('change', (e) => {
    document.getElementById('ruleNthWrap').style.display = e.target.value === 'monthly' ? '' : 'none';
  });
  document.getElementById('reportPeriod').addEventListener('change', updateReport);
}

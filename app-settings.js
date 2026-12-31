/* バド記録 v4.8.0 ― ダイアログ、設定画面、バックアップ・復元、プロフィール
   index.html の本体スクリプトと同じグローバル変数を使います。index.html と同じフォルダに置いてください。 */
(window.BR_LOADED = window.BR_LOADED || {}).settings = '4.8.0';

// ====== 独自ダイアログ（alert / confirm の代わり） ======
let dialogQueue = Promise.resolve();
let dialogResolve = null;
let dialogDismissValue = null;

// buttons: [{ label, value, cls }]。value が関数なら、押した時点の本文要素を渡して結果を作る
function openDialog(options) {
  const run = () => new Promise((resolve) => {
    const { title = '', message = '', html = '', buttons = [{ label: 'OK', value: true, cls: 'btn-primary' }], dismissValue = null, onOpen } = options;
    const root = document.getElementById('dialogBackdrop');
    const titleEl = document.getElementById('dialogTitle');
    const msgEl = document.getElementById('dialogMessage');
    const body = document.getElementById('dialogBody');
    const actions = document.getElementById('dialogActions');
    const returnFocus = document.activeElement;

    titleEl.textContent = title;
    titleEl.style.display = title ? '' : 'none';
    msgEl.textContent = message;
    msgEl.style.display = message ? '' : 'none';
    body.innerHTML = html;
    actions.className = `dialog-actions ${buttons.length > 2 ? 'stack' : ''}`;
    actions.innerHTML = buttons.map((b, i) => `<button type="button" class="btn ${b.cls || 'btn-outline'}" data-i="${i}">${escapeHtml(b.label)}</button>`).join('');

    const finish = (value) => {
      dialogResolve = null;
      root.classList.remove('active');
      body.innerHTML = '';
      syncBodyScrollLock();
      if (returnFocus && returnFocus.isConnected) { try { returnFocus.focus({ preventScroll: true }); } catch {} }
      resolve(value);
    };
    dialogResolve = finish;
    dialogDismissValue = dismissValue;
    actions.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      const chosen = buttons[Number(btn.dataset.i)].value;
      finish(typeof chosen === 'function' ? chosen(body) : chosen);
    }));
    root.classList.add('active');
    syncBodyScrollLock();
    // 削除などの危険な操作は、うっかり Enter で実行されないよう左（キャンセル側）を選んでおく
    const first = body.querySelector('input, textarea, select') || actions.querySelector('button');
    if (first) { try { first.focus({ preventScroll: true }); } catch {} }
    if (onOpen) onOpen(body, finish);
  });
  const result = dialogQueue.then(run);
  dialogQueue = result.catch(() => {});
  return result;
}

function dismissDialog() {
  if (dialogResolve) dialogResolve(dialogDismissValue);
}

async function askConfirm(message, { title = '確認', okText = 'OK', cancelText = 'キャンセル', danger = false } = {}) {
  return await openDialog({
    title, message, dismissValue: false,
    buttons: [{ label: cancelText, value: false }, { label: okText, value: true, cls: danger ? 'btn-danger-solid' : 'btn-primary' }]
  }) === true;
}

function showAlert(message, title = 'お知らせ') {
  return openDialog({ title, message, buttons: [{ label: '閉じる', value: true, cls: 'btn-primary' }] });
}

// 1行の文字入力。キャンセルなら null
function askText(title, value = '', { message = '', okText = '保存', maxLength = 20 } = {}) {
  return openDialog({
    title, message,
    html: `<input type="text" id="dialogTextInput" maxlength="${maxLength}" value="${escapeHtml(value)}" autocomplete="off" aria-label="${escapeHtml(title)}">`,
    buttons: [
      { label: 'キャンセル', value: null },
      { label: okText, cls: 'btn-primary', value: (body) => body.querySelector('input').value.trim() }
    ],
    onOpen: (body, finish) => {
      const input = body.querySelector('input');
      input.select();
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(input.value.trim()); }
      });
    }
  });
}

// ====== プロフィール（複数人で使い分ける） ======
function loadProfiles() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILES_KEY) || 'null');
    if (p && Array.isArray(p.list)) {
      const list = p.list.filter(x => x && /^[\w-]+$/.test(x.id)).map(x => ({ id: x.id, name: String(x.name || '名前なし').slice(0, 20) }));
      if (!list.some(x => x.id === 'default')) list.unshift({ id: 'default', name: '自分' });
      return { current: list.some(x => x.id === p.current) ? p.current : 'default', list };
    }
  } catch {}
  return { current: 'default', list: [{ id: 'default', name: '自分' }] };
}

function saveProfiles(data) {
  try { localStorage.setItem(PROFILES_KEY, JSON.stringify(data)); return true; }
  catch { showToast('保存容量が不足しています'); return false; }
}

function profileName() {
  return loadProfiles().list.find(x => x.id === PROFILE_ID)?.name || '自分';
}

function renderProfiles() {
  const box = document.getElementById('profileList');
  if (!box) return;
  const { list } = loadProfiles();
  box.innerHTML = list.map(p => {
    const current = p.id === PROFILE_ID;
    return `<div class="custom-tag-row ${current ? 'is-current' : ''}">
      <div class="custom-tag-name-wrap"><span class="custom-tag-name">👤 ${escapeHtml(p.name)}</span>${current ? '<span class="mini-tag green">使用中</span>' : ''}</div>
      <div class="custom-tag-btns">
        ${current ? '' : `<button type="button" class="btn btn-primary btn-xs" data-pf="use" data-id="${p.id}">切替</button>`}
        <button type="button" class="btn btn-outline btn-xs" data-pf="rename" data-id="${p.id}">名前変更</button>
        ${current || p.id === 'default' ? '' : `<button type="button" class="btn btn-danger btn-xs" data-pf="del" data-id="${p.id}">削除</button>`}
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('[data-pf]').forEach(btn => btn.addEventListener('click', () => {
    const { pf, id } = btn.dataset;
    if (pf === 'use') switchProfile(id);
    else if (pf === 'rename') renameProfile(id);
    else deleteProfile(id);
  }));
}

function switchProfile(id) {
  const data = loadProfiles();
  if (!data.list.some(x => x.id === id)) return;
  saveHealthDraftNow();
  data.current = id;
  if (!saveProfiles(data)) return;
  history.replaceState(null, '', '#home');
  location.reload();
}

async function addProfile() {
  const name = await askText('新しいプロフィール', '', { message: '記録・予定・設定はプロフィールごとに分けて保存します。', okText: '追加' });
  if (!name) return;
  const data = loadProfiles();
  if (data.list.some(x => x.name === name)) { showToast('同じ名前のプロフィールがあります'); return; }
  const id = `u${Date.now().toString(36)}`;
  data.list.push({ id, name });
  try { localStorage.setItem(`${SETTINGS_BASE_KEY}__p_${id}`, JSON.stringify({ nickname: name })); } catch {}
  if (!saveProfiles(data)) return;
  renderProfiles();
  if (await askConfirm(`「${name}」のプロフィールに切り替えますか？`, { okText: '切り替える', cancelText: 'あとで' })) switchProfile(id);
}

async function renameProfile(id) {
  const data = loadProfiles();
  const target = data.list.find(x => x.id === id);
  if (!target) return;
  const name = await askText('プロフィール名を変更', target.name);
  if (!name) return;
  target.name = name;
  saveProfiles(data);
  renderProfiles();
  applyNicknameToHeader();
  showToast('名前を変更しました');
}

async function deleteProfile(id) {
  if (id === 'default' || id === PROFILE_ID) return;
  const data = loadProfiles();
  const target = data.list.find(x => x.id === id);
  if (!target) return;
  const ok = await askConfirm(`「${target.name}」の記録・予定・設定・自動バックアップをすべて削除します。元に戻せません。\n\n残したい場合は、先にこのプロフィールに切り替えて JSON 保存してください。`,
    { title: 'プロフィールを削除しますか？', okText: '削除', danger: true });
  if (!ok) return;
  const suffix = `__p_${id}`;
  Object.keys(localStorage).filter(k => k.endsWith(suffix)).forEach(k => localStorage.removeItem(k));
  data.list = data.list.filter(x => x.id !== id);
  saveProfiles(data);
  renderProfiles();
  renderStorageGauge();
  showToast('プロフィールを削除しました');
}

// ほかのプロフィールが「自分のもの」に指定しているフットワークのプレイヤー名
function claimedFwPlayers() {
  const set = new Set();
  loadProfiles().list.filter(p => p.id !== PROFILE_ID).forEach(p => {
    const key = p.id === 'default' ? SETTINGS_BASE_KEY : `${SETTINGS_BASE_KEY}__p_${p.id}`;
    try {
      const name = JSON.parse(localStorage.getItem(key) || '{}').syncPlayerFilter;
      if (name) set.add(name);
    } catch {}
  });
  return set;
}

// ====== マイ設定（入力するとそのまま保存） ======
function applyProfileToUi() {
  setField('cfgNickname', settings.nickname || '');
  setField('cfgDefaultHeight', settings.defaultHeight);
  setField('cfgDefaultBone', settings.defaultBone);
  setField('cfgDefaultSleep', settings.defaultSleep);
  setField('cfgDefaultTiming', settings.defaultTiming || '');
  setField('cfgTargetWeight', settings.targetWeight);
  setField('cfgTargetBodyFat', settings.targetBodyFat);
  setField('cfgGoalWeekHours', settings.goalWeekMinutes ? Math.round(settings.goalWeekMinutes / 6) / 10 : '');
  setField('cfgGoalMonthHours', settings.goalMonthMinutes ? Math.round(settings.goalMonthMinutes / 6) / 10 : '');
  document.getElementById('cfgAutoApplyDefaults').checked = settings.autoApplyDefaults !== false;
  renderFavoritePlaces();
  renderFavoriteMenus();
  applyNicknameToHeader();
  updateSleepGoalHint();
}

function saveProfileSettings() {
  settings.nickname = fieldVal('cfgNickname').trim().slice(0, 20);
  settings.defaultHeight = toNumOrNull(fieldVal('cfgDefaultHeight'));
  settings.defaultBone = toNumOrNull(fieldVal('cfgDefaultBone'));
  settings.defaultSleep = toNumOrNull(fieldVal('cfgDefaultSleep'));
  settings.defaultTiming = normalizeTiming(fieldVal('cfgDefaultTiming'));
  settings.targetWeight = toNumOrNull(fieldVal('cfgTargetWeight'));
  settings.targetBodyFat = toNumOrNull(fieldVal('cfgTargetBodyFat'));
  const toMinutes = (id) => {
    const h = toNumOrNull(fieldVal(id));
    return h && h > 0 ? Math.round(h * 60) : null;
  };
  settings.goalWeekMinutes = toMinutes('cfgGoalWeekHours');
  settings.goalMonthMinutes = toMinutes('cfgGoalMonthHours');
  settings.autoApplyDefaults = document.getElementById('cfgAutoApplyDefaults').checked;
  if (!saveSettings()) return;
  applyNicknameToHeader();
  updateSleepGoalHint();
  document.getElementById('profileSaveStatus').textContent = '保存しました ✓';
}

// 入力が終わったら、まだ空の健康記録フォームに初期値を反映する
function commitProfileSettings() {
  saveProfileSettings();
  if (!editingRecordId) {
    const clean = !isHealthDirty();
    applyDefaultsToFormIfEmpty();
    if (clean) markHealthClean();
  }
}

async function clearProfileDefaults() {
  if (!await askConfirm('身長・目標睡眠時間・推定骨量・よく使うタイミングの初期値を消します。ニックネームや目標は残ります。', { title: '初期値をクリアしますか？', okText: 'クリア', danger: true })) return;
  settings.defaultHeight = null;
  settings.defaultBone = null;
  settings.defaultSleep = null;
  settings.defaultTiming = '';
  saveSettings();
  applyProfileToUi();
  showToast('初期値をクリアしました');
}

function renderChipList(boxId, items, onRemove, emptyText) {
  const box = document.getElementById(boxId);
  box.innerHTML = items.length
    ? items.map((v, i) => `<span class="removable-chip">${escapeHtml(v)}<button type="button" data-i="${i}" aria-label="${escapeHtml(v)} を削除">×</button></span>`).join('')
    : `<div class="hint">${emptyText}</div>`;
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => onRemove(Number(b.dataset.i))));
}

function renderFavoritePlaces() {
  renderChipList('favPlaceList', settings.favoritePlaces, (i) => {
    settings.favoritePlaces.splice(i, 1);
    saveSettings();
    renderFavoritePlaces();
    afterSettingsChange();
  }, '登録すると、練習の場所をワンタップで入れられます。');
}

function addFavoritePlace() {
  const input = document.getElementById('favPlaceInput');
  const name = input.value.trim().slice(0, 40);
  if (!name) { showToast('場所の名前を入力してください'); return; }
  if (!settings.favoritePlaces.includes(name)) settings.favoritePlaces.push(name);
  input.value = '';
  saveSettings();
  renderFavoritePlaces();
  afterSettingsChange();
}

function renderFavoriteMenus() {
  const box = document.getElementById('favMenuChips');
  const names = settings.customMenus.filter(m => !m.hidden).map(m => m.name);
  const fav = new Set(settings.favoriteMenus);
  box.innerHTML = names.map(n => `<button type="button" class="chip ${fav.has(n) ? 'active' : ''}" data-v="${escapeHtml(n)}" aria-pressed="${fav.has(n)}">${fav.has(n) ? '★ ' : ''}${escapeHtml(n)}</button>`).join('');
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.v;
    settings.favoriteMenus = fav.has(v) ? settings.favoriteMenus.filter(x => x !== v) : [...settings.favoriteMenus, v];
    saveSettings();
    renderFavoriteMenus();
    afterSettingsChange();
  }));
}

// ====== 表示（週の開始・文字サイズ・テーマカラー） ======
const FONT_SCALES = [['small', '小', '92%'], ['normal', '標準', '100%'], ['large', '大', '112%'], ['xlarge', '特大', '125%']];
const THEMES = [
  ['blue', '青', '#1d4ed8', '#2563eb', '#e8f0fe', '#bfdbfe'],
  ['navy', '紺', '#1e3a8a', '#1e40af', '#e7ecfb', '#b9c6ef'],
  ['green', '緑', '#047857', '#059669', '#e3f6ee', '#a7e3c8'],
  ['purple', '紫', '#6d28d9', '#7c3aed', '#f0eafd', '#d3c3f7'],
  ['orange', 'オレンジ', '#c2410c', '#d9530f', '#feefe4', '#fbc9a4'],
  ['pink', 'ピンク', '#be185d', '#db2777', '#fce9f2', '#f7bcd8']
];

function applyAppearance() {
  const scale = FONT_SCALES.find(f => f[0] === settings.fontScale) || FONT_SCALES[1];
  document.documentElement.style.fontSize = scale[2];
  const theme = THEMES.find(t => t[0] === settings.theme) || THEMES[0];
  const root = document.documentElement.style;
  ['--primary', '--primary-2', '--primary-soft', '--primary-border'].forEach((name, i) => root.setProperty(name, theme[i + 2]));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme[3]);
}

function renderDisplaySettings() {
  setField('cfgWeekStart', String(settings.weekStart));
  renderSegmented('fontScaleRow', FONT_SCALES.map(f => [f[0], f[1]]), settings.fontScale, (v) => {
    settings.fontScale = v;
    saveSettings();
    applyAppearance();
    renderDisplaySettings();
  });
  const row = document.getElementById('themeRow');
  row.innerHTML = THEMES.map(([k, label, , color]) => `<button type="button" class="theme-swatch ${settings.theme === k ? 'active' : ''}" data-v="${k}" style="--swatch:${color}" aria-pressed="${settings.theme === k}"><span></span>${label}</button>`).join('');
  row.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    settings.theme = b.dataset.v;
    saveSettings();
    applyAppearance();
    renderDisplaySettings();
  }));
}

// 設定の変更を、ほかの画面の選択肢に反映する
function afterSettingsChange() {
  applyTagSettings();
  populateFilterSelects();
  renderTimingChips();
  renderTensionChips();
  renderMenuChips();
  renderPracticeMenuChips();
  updateDatalists();
  renderAllViews();
}

// ====== タグ・部位・タイミング・予定の種類 ======
const TAG_KINDS = {
  menus: { key: 'customMenus', tab: 'tagTabMenus', label: '練習メニュー', placeholder: '例：サービス練習', locked: ['フットワーク', '試合'] },
  tensions: { key: 'customTensions', tab: 'tagTabTensions', label: '体の張り・部位', placeholder: '例：前腕・首', locked: [] },
  timings: { key: 'customTimings', tab: 'tagTabTimings', label: '測定タイミング', placeholder: '例：就寝前', locked: [] },
  types: { key: 'scheduleTypes', tab: 'tagTabTypes', label: '予定の種類', placeholder: '例：遠征', locked: null }
};
function tagDefaults(kind) {
  return { menus: DEFAULT_MENUS, tensions: DEFAULT_TENSIONS, timings: DEFAULT_TIMINGS, types: DEFAULT_SCHEDULE_TYPES }[kind];
}
// 予定の種類は、もともとある種類の名前変更と削除ができない（定型予定や色分けで使うため）
function isLockedTag(kind, name) {
  const locked = TAG_KINDS[kind].locked;
  return locked ? locked.includes(name) : DEFAULT_SCHEDULE_TYPES.includes(name);
}
function activeTagItems() { return settings[TAG_KINDS[activeTagCustomTab].key]; }

function switchTagCustomTab(kind) {
  activeTagCustomTab = TAG_KINDS[kind] ? kind : 'menus';
  Object.entries(TAG_KINDS).forEach(([k, def]) => {
    const tab = document.getElementById(def.tab);
    tab.classList.toggle('active', k === activeTagCustomTab);
    tab.setAttribute('aria-selected', k === activeTagCustomTab);
  });
  document.getElementById('tagAddInput').placeholder = TAG_KINDS[activeTagCustomTab].placeholder;
  renderTagCustomList();
}

// ≡ をつまんで並べ替える
function makeSortable(container, onDone) {
  container.querySelectorAll('.drag-handle').forEach(handle => {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const row = handle.closest('[data-i]');
      const scroller = container.closest('.sheet-scroll, .sheet-body, #settingsSheetScroll, .sheet');
      let moved = false;
      row.classList.add('dragging');
      const move = (ev) => {
        const others = [...container.querySelectorAll('[data-i]')].filter(r => r !== row);
        const next = others.find(r => ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
        if (next !== row.nextElementSibling) { container.insertBefore(row, next || null); moved = true; }
        if (scroller) {
          const rect = scroller.getBoundingClientRect();
          if (ev.clientY < rect.top + 60) scroller.scrollTop -= 14;
          else if (ev.clientY > rect.bottom - 60) scroller.scrollTop += 14;
        }
      };
      const end = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        row.classList.remove('dragging');
        if (moved) onDone([...container.querySelectorAll('[data-i]')].map(r => Number(r.dataset.i)));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
  });
}

function renderTagCustomList() {
  const kind = activeTagCustomTab;
  const def = TAG_KINDS[kind];
  const items = settings[def.key] || [];
  const defaults = tagDefaults(kind);
  document.getElementById('tagCustomHint').textContent = `${def.label}：表示中 ${items.filter(i => !i.hidden).length}件 / 全 ${items.length}件（≡ をつまむと並べ替え）`;

  const container = document.getElementById('tagCustomList');
  container.innerHTML = items.map((item, i) => {
    const custom = !defaults.includes(item.name);
    const locked = isLockedTag(kind, item.name);
    const name = escapeHtml(item.name);
    return `<div class="custom-tag-row ${item.hidden ? 'is-hidden' : ''}" data-i="${i}">
      <span class="drag-handle" aria-hidden="true">≡</span>
      <div class="custom-tag-name-wrap">
        ${kind === 'types' ? `<span class="type-dot" style="background:${scheduleColor(item.name)}"></span>` : ''}
        <span class="custom-tag-name">${name}</span>
        ${item.hidden ? '<span class="mini-tag muted">非表示</span>' : ''}
        ${kind === 'menus' && item.name === 'フットワーク' ? '<span class="mini-tag green">連携</span>' : ''}
        ${custom ? '<span class="mini-tag preset">追加</span>' : ''}
      </div>
      <div class="custom-tag-btns">
        <button type="button" class="order-btn" data-tg="up" data-idx="${i}" ${i === 0 ? 'disabled' : ''} aria-label="${name} を上へ">↑</button>
        <button type="button" class="order-btn" data-tg="down" data-idx="${i}" ${i === items.length - 1 ? 'disabled' : ''} aria-label="${name} を下へ">↓</button>
        ${locked ? '' : `<button type="button" class="btn btn-outline btn-xs" data-tg="rename" data-idx="${i}">名前</button>`}
        <button type="button" class="btn ${item.hidden ? 'btn-soft' : 'btn-outline'} btn-xs" data-tg="toggle" data-idx="${i}">${item.hidden ? '表示' : '非表示'}</button>
        ${custom && !locked ? `<button type="button" class="btn btn-danger btn-xs" data-tg="del" data-idx="${i}">削除</button>` : ''}
      </div>
    </div>`;
  }).join('');

  container.querySelectorAll('[data-tg]').forEach(btn => btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.idx);
    ({
      up: () => moveCustomTag(idx, -1),
      down: () => moveCustomTag(idx, 1),
      rename: () => renameCustomTag(idx),
      toggle: () => toggleCustomTagHidden(idx),
      del: () => deleteCustomTag(idx)
    })[btn.dataset.tg]();
  }));
  makeSortable(container, (order) => {
    settings[def.key] = order.map(i => items[i]);
    saveSettings();
    afterCustomTagsChanged();
  });
}

function addCustomTag() {
  const input = document.getElementById('tagAddInput');
  const name = input.value.trim().slice(0, 20);
  if (!name) { showToast('名前を入力してください'); return; }
  const items = activeTagItems();
  const existing = items.find(i => i.name === name);
  if (existing) {
    if (!existing.hidden) { showToast(`「${name}」はすでに登録されています`); return; }
    existing.hidden = false;
    showToast(`「${name}」は既にあったため再表示しました`);
  } else {
    items.push(activeTagCustomTab === 'types' ? { name, hidden: false, color: nextTypeColor() } : { name, hidden: false });
    showToast(`「${name}」を追加しました ✓`);
  }
  input.value = '';
  saveSettings();
  afterCustomTagsChanged();
}

function nextTypeColor() {
  const colors = ['#db2777', '#0d9488', '#7c3aed', '#ca8a04', '#be123c', '#4f46e5'];
  return colors[settings.scheduleTypes.filter(t => !DEFAULT_SCHEDULE_TYPES.includes(t.name)).length % colors.length];
}

// 過去の記録・予定に入っている名前も書き換える
function renameInData(kind, from, to) {
  const swap = (list) => [...new Set(list.map(x => x === from ? to : x))];
  if (kind === 'menus') {
    records.forEach(r => { r.menus = swap(r.menus); });
    activities.practice.forEach(p => { p.menus = swap(p.menus); });
    settings.favoriteMenus = swap(settings.favoriteMenus);
    selectedMenus = new Set(swap([...selectedMenus]));
    saveRecords();
    saveActivities();
  } else if (kind === 'tensions') {
    records.forEach(r => { r.tensions = swap(r.tensions); });
    selectedTensions = new Set(swap([...selectedTensions]));
    saveRecords();
  } else if (kind === 'timings') {
    records.forEach(r => { if (r.timing === from) r.timing = to; });
    if (settings.defaultTiming === from) settings.defaultTiming = to;
    if (settings.fwDefaultTiming === from) settings.fwDefaultTiming = to;
    if (selectedTiming === from) selectedTiming = to;
    saveRecords();
  } else {
    scheduleEvents.forEach(e => { if (e.type === from) e.type = to; });
    scheduleRules.forEach(r => { if (r.type === from) r.type = to; });
    persistScheduleEvents();
    saveScheduleRules();
  }
}

function countTagUse(kind, name) {
  if (kind === 'menus') return records.filter(r => r.menus.includes(name)).length + activities.practice.filter(p => p.menus.includes(name)).length;
  if (kind === 'tensions') return records.filter(r => r.tensions.includes(name)).length;
  if (kind === 'timings') return records.filter(r => r.timing === name).length;
  return scheduleEvents.filter(e => e.type === name).length;
}

async function renameCustomTag(idx) {
  const kind = activeTagCustomTab;
  const item = activeTagItems()[idx];
  if (!item || isLockedTag(kind, item.name)) return;
  const from = item.name;
  const used = countTagUse(kind, from);
  const to = await askText('名前を変更', from, { message: used ? `この名前を使っている${kind === 'types' ? '予定' : '記録'} ${used}件も新しい名前になります。` : '' });
  if (!to || to === from) return;
  if (to === '未指定') { showToast('「未指定」は使えない名前です'); return; }
  if (activeTagItems().some(i => i.name === to)) { showToast(`「${to}」はすでにあります`); return; }
  captureAutoBackup('update', true);
  item.name = to;
  renameInData(kind, from, to);
  saveSettings();
  afterCustomTagsChanged();
  showToast(`「${from}」を「${to}」に変更しました`);
}

function moveCustomTag(idx, delta) {
  const items = activeTagItems();
  const target = idx + delta;
  if (target < 0 || target >= items.length) return;
  [items[idx], items[target]] = [items[target], items[idx]];
  saveSettings();
  afterCustomTagsChanged();
}

function toggleCustomTagHidden(idx) {
  const item = activeTagItems()[idx];
  if (!item) return;
  if (activeTagCustomTab === 'types' && !item.hidden && activeTagItems().filter(i => !i.hidden).length <= 1) {
    showToast('予定の種類は1つ以上表示してください');
    return;
  }
  item.hidden = !item.hidden;
  saveSettings();
  afterCustomTagsChanged();
  showToast(`「${item.name}」を${item.hidden ? '非表示にしました' : '表示に戻しました'}`);
}

function setAllTagsHidden(hidden) {
  const items = activeTagItems();
  items.forEach((item, i) => { item.hidden = hidden && !(activeTagCustomTab === 'types' && i === 0); });
  saveSettings();
  afterCustomTagsChanged();
  showToast(hidden ? 'すべて非表示にしました' : 'すべて表示しました');
}

async function deleteCustomTag(idx) {
  const item = activeTagItems()[idx];
  if (!item) return;
  if (!await askConfirm('過去の記録に入っている名前は残ります。', { title: `「${item.name}」を削除しますか？`, okText: '削除', danger: true })) return;
  settings[TAG_KINDS[activeTagCustomTab].key] = activeTagItems().filter(i => i !== item);
  saveSettings();
  afterCustomTagsChanged();
  showToast(`「${item.name}」を削除しました`);
}

async function resetCustomTagsToDefault() {
  const kind = activeTagCustomTab;
  const def = TAG_KINDS[kind];
  if (!await askConfirm('追加した項目も削除されます。過去の記録は消えません。', { title: `「${def.label}」を初期状態に戻しますか？`, okText: '戻す', danger: true })) return;
  settings[def.key] = kind === 'types'
    ? normalizeScheduleTypes([])
    : tagDefaults(kind).map(name => ({ name, hidden: false }));
  saveSettings();
  afterCustomTagsChanged();
  showToast(`${def.label}を初期状態に戻しました`);
}

function afterCustomTagsChanged() {
  afterSettingsChange();
  renderTagCustomList();
  renderFavoriteMenus();
  applyProfileTimingSelect();
}

function applyProfileTimingSelect() {
  setField('cfgDefaultTiming', settings.defaultTiming || '');
  setField('cfgFwTiming', settings.fwDefaultTiming ?? '練習後');
}

// ====== 追加項目（カスタム項目）の管理 ======
let cfDraft = null;

function newCustomFieldId() { return `cf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; }

function renderCustomFieldTemplates() {
  const row = document.getElementById('cfTemplateRow');
  if (!row) return;
  const names = new Set((settings.customFields || []).map(f => f.name));
  row.innerHTML = CUSTOM_FIELD_TEMPLATES.map((t, i) => `<button type="button" class="chip ${names.has(t.name) ? 'used' : ''}" data-tpl="${i}">${names.has(t.name) ? '✓' : '＋'} ${escapeHtml(t.icon)} ${escapeHtml(t.name)}</button>`).join('');
  row.querySelectorAll('[data-tpl]').forEach(b => b.addEventListener('click', () => addTemplateField(Number(b.dataset.tpl))));
}

function addTemplateField(index) {
  const tpl = CUSTOM_FIELD_TEMPLATES[index];
  if (!tpl) return;
  if ((settings.customFields || []).some(f => f.name === tpl.name)) { showToast(`「${tpl.name}」は追加済みです`); return; }
  const [field] = normalizeCustomFields([{ ...tpl, id: newCustomFieldId(), multi: tpl.type === 'check' || !!tpl.multi, options: [...(tpl.options || [])] }]);
  settings.customFields.push(field);
  saveSettings();
  refreshCustomFieldViews();
  showToast(`「${tpl.name}」を追加しました ✓`);
}

function refreshCustomFieldViews() {
  renderCustomFieldsConfigList();
  renderCustomFieldTemplates();
  renderCustomFieldCards();
  if (currentTab === 'analytics') renderAnalytics();
}

function renderCustomFieldsConfigList() {
  const wrap = document.getElementById('customFieldsConfigList');
  if (!wrap) return;
  renderCustomFieldTemplates();
  const defs = settings.customFields || [];
  if (!defs.length) { wrap.innerHTML = '<div class="cf-empty-box">追加項目はまだありません。上のテンプレートか「＋ 項目作成」から作れます。</div>'; return; }
  wrap.innerHTML = defs.map((d, i) => {
    const name = escapeHtml(d.name);
    return `<div class="custom-tag-row ${d.hidden ? 'is-hidden' : ''}" data-i="${i}">
      <span class="drag-handle" aria-hidden="true">≡</span>
      <div class="custom-tag-name-wrap"><span class="custom-tag-name">${escapeHtml(d.icon)} ${name}</span><span class="mini-tag">${escapeHtml(CUSTOM_FIELD_TYPES.find(t => t.key === d.type)?.label || d.type)}</span>${d.hidden ? '<span class="mini-tag muted">非表示</span>' : ''}</div>
      <div class="custom-tag-btns">
        <button type="button" class="order-btn" data-cf="up" data-i2="${i}" ${i === 0 ? 'disabled' : ''} aria-label="${name} を上へ">↑</button>
        <button type="button" class="order-btn" data-cf="down" data-i2="${i}" ${i === defs.length - 1 ? 'disabled' : ''} aria-label="${name} を下へ">↓</button>
        <button type="button" class="btn btn-outline btn-xs" data-cf="edit" data-i2="${i}">編集</button>
        <button type="button" class="btn btn-soft btn-xs" data-cf="hide" data-i2="${i}">${d.hidden ? '表示' : '非表示'}</button>
        <button type="button" class="btn btn-danger btn-xs" data-cf="del" data-i2="${i}">削除</button>
      </div>
    </div>`;
  }).join('');
  wrap.querySelectorAll('[data-cf]').forEach(btn => btn.addEventListener('click', () => {
    const i = Number(btn.dataset.i2);
    const field = defs[i];
    if (btn.dataset.cf === 'up') moveCustomField(i, -1);
    else if (btn.dataset.cf === 'down') moveCustomField(i, 1);
    else if (btn.dataset.cf === 'edit') openCustomFieldManageSheet(field.id);
    else if (btn.dataset.cf === 'hide') toggleCustomFieldHidden(field.id);
    else deleteCustomField(field.id);
  }));
  makeSortable(wrap, (order) => {
    settings.customFields = order.map(i => defs[i]);
    saveSettings();
    refreshCustomFieldViews();
  });
}

function moveCustomField(i, delta) {
  const list = settings.customFields || [];
  const n = i + delta;
  if (n < 0 || n >= list.length) return;
  [list[i], list[n]] = [list[n], list[i]];
  saveSettings();
  refreshCustomFieldViews();
}

function toggleCustomFieldHidden(id) {
  const f = (settings.customFields || []).find(x => x.id === id);
  if (!f) return;
  f.hidden = !f.hidden;
  saveSettings();
  refreshCustomFieldViews();
}

async function deleteCustomField(id) {
  const f = (settings.customFields || []).find(x => x.id === id);
  if (!f) return;
  if (!await askConfirm('過去の記録に入力した値はデータに残りますが、画面には表示されなくなります。', { title: `「${f.name}」を削除しますか？`, okText: '削除', danger: true })) return;
  settings.customFields = settings.customFields.filter(x => x.id !== id);
  saveSettings();
  refreshCustomFieldViews();
  showToast('追加項目を削除しました');
}

function openCustomFieldManageSheet(id = null) {
  const f = id ? (settings.customFields || []).find(x => x.id === id) : null;
  cfEditingFieldId = f?.id || null;
  // 入力中の値はここにまとめて持つ。アイコンやタイプを切り替えても消えない
  cfDraft = {
    icon: f?.icon || '📝', type: f?.type || 'text',
    unit: f?.unit || '', step: f?.step || 1, placeholder: f?.placeholder || '', multi: !!f?.multi,
    options: [...(f?.options || [])],
    minLabel: f?.minLabel || '低い', maxLabel: f?.maxLabel || '高い',
    keyPlaceholder: f?.keyPlaceholder || '項目名', valPlaceholder: f?.valPlaceholder || '内容'
  };
  document.getElementById('cfManageTitle').textContent = f ? '項目を編集' : '新しい項目を作る';
  setField('cfManageName', f?.name || '');
  renderCfManageControls();
  openSheet('customFieldManageSheet');
}

function renderCfManageControls() {
  const icons = document.getElementById('cfManageIcons');
  icons.innerHTML = CUSTOM_FIELD_ICONS.map(i => `<button type="button" class="cf-icon-btn ${i === cfDraft.icon ? 'active' : ''}" data-ico="${escapeHtml(i)}" aria-pressed="${i === cfDraft.icon}">${i}</button>`).join('');
  icons.querySelectorAll('[data-ico]').forEach(b => b.addEventListener('click', () => { cfDraft.icon = b.dataset.ico; renderCfManageControls(); }));
  const types = document.getElementById('cfManageTypes');
  types.innerHTML = CUSTOM_FIELD_TYPES.map(t => `<button type="button" class="cf-type-btn ${t.key === cfDraft.type ? 'active' : ''}" data-type="${t.key}" aria-pressed="${t.key === cfDraft.type}"><span>${t.icon}</span>${t.label}</button>`).join('');
  types.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => { cfDraft.type = b.dataset.type; renderCfManageControls(); }));
  renderCfExtraArea();
}

function renderCfExtraArea() {
  const area = document.getElementById('cfManageExtraArea');
  const d = cfDraft;
  const input = (label, key, attrs = '') => `<div class="field"><label class="f-label" for="cfd_${key}">${label}</label><input id="cfd_${key}" data-draft="${key}" value="${escapeHtml(d[key])}" ${attrs}></div>`;
  if (d.type === 'number') {
    area.innerHTML = input('単位', 'unit', 'placeholder="例：回、L、点" maxlength="12"') + input('刻み幅', 'step', 'type="number" min="0.01" step="any"') + input('入力例', 'placeholder');
  } else if (d.type === 'choice' || d.type === 'check') {
    area.innerHTML = `<div class="field"><span class="f-label">選択肢</span>
      <div id="cfOptionList" class="option-list">${d.options.map((o, i) => `<div class="option-row"><input data-opt="${i}" value="${escapeHtml(o)}" aria-label="選択肢 ${i + 1}" maxlength="60"><button type="button" class="btn btn-danger btn-xs" data-opt-del="${i}" aria-label="選択肢 ${i + 1} を削除">削除</button></div>`).join('') || '<div class="hint">下の欄から追加してください。</div>'}</div>
      <div class="option-row"><input id="cfOptionNew" placeholder="新しい選択肢" aria-label="新しい選択肢" maxlength="60"><button type="button" class="btn btn-soft btn-xs" id="cfOptionAdd">追加</button></div>
      ${d.type === 'choice' ? `<label class="cf-check-row"><input type="checkbox" id="cfd_multi" ${d.multi ? 'checked' : ''}>複数選択</label>` : ''}</div>`;
    area.querySelectorAll('[data-opt]').forEach(el => el.addEventListener('input', () => { d.options[Number(el.dataset.opt)] = el.value; }));
    area.querySelectorAll('[data-opt-del]').forEach(el => el.addEventListener('click', () => { d.options.splice(Number(el.dataset.optDel), 1); renderCfExtraArea(); }));
    const add = () => {
      const v = fieldVal('cfOptionNew').trim();
      if (!v) return;
      if (d.options.includes(v)) { showToast('同じ選択肢があります'); return; }
      d.options.push(v);
      renderCfExtraArea();
      document.getElementById('cfOptionNew').focus();
    };
    document.getElementById('cfOptionAdd').addEventListener('click', add);
    document.getElementById('cfOptionNew').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
    document.getElementById('cfd_multi')?.addEventListener('change', (e) => { d.multi = e.target.checked; });
  } else if (d.type === 'rating') {
    area.innerHTML = `<div class="grid-2">${input('1の表示', 'minLabel')}${input('5の表示', 'maxLabel')}</div>`;
  } else if (d.type === 'note_list') {
    area.innerHTML = `<div class="grid-2">${input('項目名の例', 'keyPlaceholder')}${input('内容の例', 'valPlaceholder')}</div>`;
  } else {
    area.innerHTML = input('入力例', 'placeholder');
  }
  area.querySelectorAll('[data-draft]').forEach(el => el.addEventListener('input', () => { d[el.dataset.draft] = el.value; }));
}

function saveCustomFieldDef() {
  const name = fieldVal('cfManageName').trim();
  if (!name) { showToast('項目名を入力してください'); return; }
  const d = cfDraft;
  const old = cfEditingFieldId ? (settings.customFields || []).find(x => x.id === cfEditingFieldId) : null;
  const options = [...d.options];
  const pending = document.getElementById('cfOptionNew')?.value.trim();
  if (pending) options.push(pending);
  const isChoice = d.type === 'choice' || d.type === 'check';
  const cleanOptions = [...new Set(options.map(x => x.trim()).filter(Boolean))];
  if (isChoice && !cleanOptions.length) { showToast('選択肢を1つ以上追加してください'); return; }
  const [field] = normalizeCustomFields([{
    ...d, id: old?.id || newCustomFieldId(), name, hidden: old?.hidden || false,
    step: Number(d.step) || 1, multi: d.type === 'check' || (d.type === 'choice' && d.multi),
    options: isChoice ? cleanOptions : []
  }]);
  if (old) Object.assign(old, field); else settings.customFields.push(field);
  saveSettings();
  refreshCustomFieldViews();
  closeSheet('customFieldManageSheet');
  showToast('追加項目を保存しました ✓');
}

// ====== 自動バックアップ履歴（アプリ内） ======
const AUTO_BACKUP_BUDGET = 1500000;   // 履歴全体の目安（文字数）。超えたら古いものから消す

function loadAutoBackups() {
  try {
    const arr = JSON.parse(localStorage.getItem(AUTO_BACKUPS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

function saveAutoBackups(list) {
  const trimmed = list.slice(0, normalizeAutoBackupLimit(settings.autoBackupLimit));
  let sizes = trimmed.map(x => JSON.stringify(x).length);
  let total = sizes.reduce((a, b) => a + b, 0);
  while (trimmed.length > 1 && total > AUTO_BACKUP_BUDGET) { trimmed.pop(); total -= sizes.pop(); }
  for (;;) {
    try {
      localStorage.setItem(AUTO_BACKUPS_KEY, JSON.stringify(trimmed));
      return true;
    } catch {
      if (!trimmed.length) return false;
      trimmed.pop();
    }
  }
}

// 自動登録の未来の予定はルールから作り直せるので、履歴には入れない
function eventsForSnapshot() {
  const today = getLocalDateStr();
  return scheduleEvents.filter(e => !e.ruleId || e.edited || e.date < today);
}

function snapshotBody(s) {
  return JSON.stringify([s.records, s.activities, s.footworkSync, s.settings && { ...s.settings, lastBackupAt: null, lastCsvAt: null, calMode: null, copyFields: null, backupReminderDismissedDate: null }, s.scheduleEvents, s.scheduleRules]);
}

function captureAutoBackup(reason = 'save', force = false) {
  if (!force && !settings.autoBackupEnabled) return false;
  const fwSync = loadFwSyncList();
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const snapshot = {
    id: newId('abk'),
    createdAt: new Date().toISOString(),
    reason,
    recordCount: records.length,
    activityCount: activityCount(),
    fwSyncCount: fwSync.length,
    eventCount: scheduleEvents.length,
    activities: clone(activities),
    records: clone(records),
    footworkSync: clone(fwSync),
    settings: clone(settings),
    scheduleEvents: clone(eventsForSnapshot()),
    scheduleRules: clone(scheduleRules)
  };
  const list = loadAutoBackups();
  // 中身が直前の履歴と同じなら増やさない（手動作成は別）
  if (reason !== 'manual' && list[0] && snapshotBody(list[0]) === snapshotBody(snapshot)) return true;
  list.unshift(snapshot);
  const ok = saveAutoBackups(list);
  renderAutoBackupSection();
  renderAboutSection();
  return ok;
}

function createManualSnapshot() {
  if (captureAutoBackup('manual', true)) showToast(`履歴を残しました（現在 ${loadAutoBackups().length} / ${settings.autoBackupLimit}件） ✓`);
  else showToast('容量不足のため履歴を保存できませんでした');
}

async function restoreAutoBackup(snapshotId) {
  const snap = loadAutoBackups().find(i => i.id === snapshotId);
  if (!snap) return;
  const when = formatDateTimeJp(snap.createdAt);
  const full = !!(snap.settings || snap.scheduleEvents);
  const counts = `健康記録 ${snap.recordCount}件${snap.activities ? `・試合など ${snap.activityCount}件` : ''}`;
  const note = snap.activities ? '' : '\nこの古い履歴には試合・練習などが入っていないため、それらは今のまま残ります。';
  const buttons = [{ label: '記録だけを戻す', value: 'data', cls: 'btn-primary' }];
  if (full) buttons.push({ label: '記録＋設定・予定を戻す', value: 'all', cls: 'btn-outline' });
  buttons.push({ label: 'キャンセル', value: null, cls: 'btn-soft' });
  const mode = await openDialog({
    title: `${when} の履歴を復元`,
    message: `${counts}${full ? `・予定や設定も保存されています` : ''}。\n今の記録はこの履歴の内容に置き換わります。復元直前の状態も履歴に残します。${note}`,
    buttons
  });
  if (!mode) return;

  captureAutoBackup('import', true);
  records = Array.isArray(snap.records) ? snap.records.map(normalizeRecord) : [];
  saveRecords();
  if (snap.activities) {
    const incoming = normalizeActivities(snap.activities);
    ACTIVITY_TYPES.forEach(t => { if (Array.isArray(snap.activities[t])) activities[t] = incoming[t]; });
    saveActivities();
  }
  if (Array.isArray(snap.footworkSync) && PROFILE_ID === 'default') saveFwSyncList(snap.footworkSync);
  if (mode === 'all') {
    if (snap.settings) {
      settings = normalizeSettings({ friends: settings.friends, timerMenus: settings.timerMenus, ...snap.settings, lastBackupAt: settings.lastBackupAt, lastCsvAt: settings.lastCsvAt });
      saveSettings();
    }
    if (Array.isArray(snap.scheduleEvents)) {
      scheduleEvents = snap.scheduleEvents.map(cleanScheduleEvent).filter(Boolean);
      scheduleRules = (snap.scheduleRules || []).map(normalizeRule).filter(Boolean);
      saveScheduleRules();
      persistScheduleEvents();
      generateWeeklyEvents();
    }
  }
  afterRestore();
  showToast(`${when} の履歴を復元しました ✓`);
}

async function deleteAutoBackup(snapshotId) {
  const list = loadAutoBackups();
  const snap = list.find(i => i.id === snapshotId);
  if (!snap) return;
  if (!await askConfirm(`${formatDateTimeJp(snap.createdAt)} の履歴（健康 ${snap.recordCount}件）を削除します。`, { title: '履歴を削除しますか？', okText: '削除', danger: true })) return;
  saveAutoBackups(list.filter(i => i.id !== snapshotId));
  renderAutoBackupSection();
  renderAboutSection();
  renderStorageGauge();
  showToast('履歴を削除しました');
}

function renderAutoBackupSection() {
  const list = loadAutoBackups();
  const limit = normalizeAutoBackupLimit(settings.autoBackupLimit);
  let approx = 0;
  try { approx = (localStorage.getItem(AUTO_BACKUPS_KEY) || '').length; } catch {}

  const statsEl = document.getElementById('autoBackupStatsText');
  if (statsEl) statsEl.textContent = `${list.length} / ${limit}件（約 ${formatBytes(approx)}）`;
  const enabledEl = document.getElementById('cfgAutoBackupEnabled');
  if (enabledEl) enabledEl.checked = settings.autoBackupEnabled !== false;
  const limitEl = document.getElementById('cfgAutoBackupLimit');
  if (limitEl) limitEl.value = String(limit);

  const container = document.getElementById('autoBackupList');
  if (!container) return;
  if (!list.length) {
    container.innerHTML = '<div class="hint" style="text-align:center; padding:10px 0;">まだアプリ内履歴はありません。記録を保存するか「今すぐ履歴を残す」を押すとここに表示されます。</div>';
    return;
  }
  container.innerHTML = list.map(snap => {
    const meta = SNAPSHOT_REASON_LABELS[snap.reason] || { text: snap.reason || '保存', cls: 'muted' };
    return `<div class="auto-backup-item">
      <div class="auto-backup-meta">
        <div class="auto-backup-top"><span>${escapeHtml(formatDateTimeJp(snap.createdAt))}</span><span class="mini-tag ${meta.cls}">${escapeHtml(meta.text)}</span></div>
        <div class="auto-backup-sub">健康 ${snap.recordCount}件 ｜ 試合など ${snap.activityCount ?? 0}件 ｜ ${snap.settings ? `予定 ${snap.eventCount ?? 0}件・設定あり ｜ ` : ''}約 ${escapeHtml(formatBytes(JSON.stringify(snap).length))}</div>
      </div>
      <div class="auto-backup-actions">
        <button type="button" class="btn btn-soft btn-xs js-abk-restore" data-id="${escapeHtml(snap.id)}">復元</button>
        <button type="button" class="btn btn-danger btn-xs js-abk-delete" data-id="${escapeHtml(snap.id)}">削除</button>
      </div>
    </div>`;
  }).join('');
  container.querySelectorAll('.js-abk-restore').forEach(btn => btn.addEventListener('click', () => restoreAutoBackup(btn.dataset.id)));
  container.querySelectorAll('.js-abk-delete').forEach(btn => btn.addEventListener('click', () => deleteAutoBackup(btn.dataset.id)));
}

async function changeAutoBackupLimit(e) {
  const next = normalizeAutoBackupLimit(e.target.value);
  const list = loadAutoBackups();
  if (list.length > next && !await askConfirm(`今の履歴は ${list.length}件です。上限を ${next}件にすると古い ${list.length - next}件が削除されます。`, { title: '上限を下げますか？', okText: '変更する', danger: true })) {
    e.target.value = String(settings.autoBackupLimit);
    return;
  }
  settings.autoBackupLimit = next;
  saveSettings();
  saveAutoBackups(list);
  renderAutoBackupSection();
  renderAboutSection();
  showToast(`自動バックアップの上限を ${next}件にしました`);
}

// ====== 最終保存の状況・通知 ======
function getBackupInfo() {
  const total = totalDataCount();
  const interval = settings.backupIntervalDays;
  if (!settings.lastBackupAt) {
    return {
      days: Infinity,
      level: total > 0 && interval ? 'warn' : 'ok',
      title: '最終JSON保存：未実施',
      sub: total > 0 ? `${total}件の記録をまだJSON保存していません` : '記録を始めるとここでお知らせします',
      badge: total > 0 ? '未保存' : '記録なし',
      overdue: total > 0 && interval > 0
    };
  }
  const dt = new Date(settings.lastBackupAt);
  const days = Math.floor((Date.now() - dt.getTime()) / 86400000);
  const when = days <= 0 ? '今日' : `${days}日前`;
  const title = `最終JSON保存：${when}（${formatDateTimeJp(settings.lastBackupAt)}）`;
  if (interval && days >= interval * 2) return { days, level: 'danger', title, sub: `${interval * 2}日以上あいています。念のため保存がおすすめです。`, badge: '要注意', overdue: total > 0 };
  if (interval && days >= interval) return { days, level: 'warn', title, sub: `${interval}日以上あいています。時間があるときに保存を。`, badge: `${days}日前`, overdue: total > 0 };
  return { days, level: 'ok', title, sub: interval ? '最新の状態です。' : '通知はオフです。', badge: 'OK', overdue: false };
}

function renderBackupStatus() {
  const info = getBackupInfo();
  document.getElementById('backupStatusBox').className = `backup-status ${info.level}`;
  document.getElementById('backupStatusTitle').textContent = info.title;
  document.getElementById('backupStatusSub').textContent = info.sub;
  document.getElementById('backupBadge').textContent = info.badge;
  document.getElementById('lastCsvText').textContent = `最終CSV出力：${settings.lastCsvAt ? formatDateTimeJp(settings.lastCsvAt) : '未実施'}`;
  setField('cfgBackupInterval', String(settings.backupIntervalDays));

  const dot = document.getElementById('headerBackupDot');
  dot.classList.toggle('show', info.overdue);
  dot.classList.toggle('danger', info.overdue && info.level === 'danger');

  const cls = `banner ${info.level === 'danger' ? 'backup-danger' : 'backup-warn'}`;
  const text = info.days === Infinity
    ? `<strong>JSONバックアップ未実施</strong>（現在 ${totalDataCount()}件）。機種変更・誤削除対策に保存しましょう。`
    : `<strong>最終JSON保存から ${info.days}日</strong>経過しています。`;
  const banners = [
    ['backupReminderBanner', 'backupReminderText', info.overdue && settings.backupReminderDismissedDate !== getLocalDateStr()],
    ['settingsBackupAlert', 'settingsBackupAlertText', info.overdue]
  ];
  banners.forEach(([boxId, textId, show]) => {
    const box = document.getElementById(boxId);
    if (!box) return;
    if (show) {
      box.className = cls;
      document.getElementById(textId).innerHTML = text;
      box.style.display = 'flex';
    } else {
      box.style.display = 'none';
    }
  });
}

function dismissBackupReminder() {
  settings.backupReminderDismissedDate = getLocalDateStr();
  saveSettings();
  renderBackupStatus();
}

function renderStorageGauge() {
  const box = document.getElementById('storageGauge');
  if (!box) return;
  const groups = { '健康記録': 0, '試合・練習など': 0, '予定': 0, '自動バックアップ': 0, 'その他': 0 };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      const size = k.length + (localStorage.getItem(k) || '').length;
      if (k.startsWith('badminton_records')) groups['健康記録'] += size;
      else if (k.startsWith('badminton_activities')) groups['試合・練習など'] += size;
      else if (k.startsWith('badminton_schedule')) groups['予定'] += size;
      else if (k.startsWith('badminton_auto_backups')) groups['自動バックアップ'] += size;
      else groups['その他'] += size;
    }
  } catch {}
  const total = Object.values(groups).reduce((a, b) => a + b, 0);
  const max = 5000000;   // 多くのスマホブラウザでの上限の目安
  const percent = Math.min(100, total / max * 100);
  box.innerHTML = `<div class="time-goal-head"><span>保存容量の使用状況</span><strong>約 ${percent < 1 && total ? '1%未満' : `${Math.round(percent)}%`}</strong></div>
    <div class="progress-track"><div class="progress-fill ${percent >= 80 ? 'warn' : ''}" style="width:${total ? Math.max(1, percent) : 0}%"></div></div>
    <div class="hint">${Object.entries(groups).filter(([, v]) => v).map(([k, v]) => `${k} ${formatBytes(v)}`).join(' ｜ ') || 'まだデータはありません'}（上限は約5MBが目安）</div>`;
}

// ====== CSV / JSON バックアップ・復元 ======
function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function fileSuffix() {
  return PROFILE_ID === 'default' ? getLocalDateStr() : `${profileName().replace(/[\\/:*?"<>|\s]+/g, '_')}-${getLocalDateStr()}`;
}

function exportCsv() {
  const headers = ['日付', 'タイミング', '身長(cm)', '体重(kg)', 'BMI', '筋肉量(kg)', '推定骨量(kg)', '体脂肪率(%)', '睡眠時間(h)', '疲労度', '体の張り', '練習メニュー', 'フットワーク平均達成率(%)', 'フットワーク回数', 'メニュー補足', 'メモ', ...(settings.customFields || []).map(f => f.name)];
  const rows = [...records].sort((a, b) => a.date.localeCompare(b.date)).map(r => {
    const fw = r.footworkSessions || [];
    const nums = fw.map(s => s.achievement).filter(v => v !== null && v !== undefined && !Number.isNaN(Number(v)));
    const avg = nums.length ? Math.round(nums.reduce((a, b) => a + Number(b), 0) / nums.length) : '';
    const reps = fw.length ? fw.reduce((a, b) => a + (Number(b.playedCount) || 0), 0) : '';
    return [
      r.date, r.timing || '', r.height ?? '', r.weight ?? '', r.bmi ?? '',
      r.muscle ?? '', r.bone ?? '', r.bodyFat ?? '', r.sleep ?? '', r.fatigue ?? '',
      (r.tensions || []).join('・'), (r.menus || []).join('・'), avg, reps, r.menuNote || '', r.memo || '', ...formatCustomValuesForCsv(r.customValues)
    ].map(csvEscape).join(',');
  });
  downloadTextFile(`badminton-records-${fileSuffix()}.csv`, '\uFEFF' + headers.map(csvEscape).join(',') + '\n' + rows.join('\n'), 'text/csv;charset=utf-8');
  settings.lastCsvAt = new Date().toISOString();
  saveSettings();
  renderBackupStatus();
  showToast('CSVを書き出しました ✓');
}

function collectFwPlayerData() {
  const fwPlayers = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('fw_data_')) {
      try { fwPlayers[k] = JSON.parse(localStorage.getItem(k) || '[]'); } catch {}
    }
  }
  return fwPlayers;
}

function exportBackupJson() {
  const exportedAt = new Date().toISOString();
  const payload = {
    app: 'badminton-record',
    version: 5,
    appVersion: APP_VERSION,
    exportedAt,
    profile: profileName(),
    records,
    activities,
    scheduleEvents,
    scheduleRules,
    settings: { ...settings, lastBackupAt: exportedAt },
    footworkSync: loadFwSyncList(),
    footworkPlayers: collectFwPlayerData()
  };
  downloadTextFile(`badminton-backup-${fileSuffix()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  settings.lastBackupAt = exportedAt;
  settings.backupReminderDismissedDate = null;
  saveSettings();
  renderBackupStatus();
  showToast('バックアップ（JSON）を保存しました ✓');
}

function triggerJsonRestore() {
  const input = document.getElementById('jsonFileInput');
  input.value = '';
  input.click();
}

// 「統合」のときの設定：一覧は足し合わせ、それ以外はバックアップに値があれば採用する
function mergeSettings(current, raw) {
  const incoming = normalizeSettings(raw);
  const out = { ...current };
  const byName = ['customMenus', 'customTensions', 'customTimings', 'scheduleTypes'];
  const unions = ['favoritePlaces', 'favoriteMenus', 'manualPlayers'];
  Object.keys(raw).forEach(k => {
    if (!(k in incoming)) return;
    if (byName.includes(k)) {
      const names = new Set(current[k].map(x => x.name));
      out[k] = [...current[k], ...incoming[k].filter(x => !names.has(x.name))];
    } else if (k === 'customFields') {
      const map = new Map(current.customFields.map(f => [f.id, f]));
      incoming.customFields.forEach(f => map.set(f.id, f));
      out.customFields = [...map.values()];
    } else if (k === 'friends') {
      const map = new Map(current.friends.map(f => [f.name, f]));
      incoming.friends.forEach(f => map.set(f.name, f));
      out.friends = [...map.values()];
    } else if (k === 'timerMenus') {
      const map = new Map(current.timerMenus.map(t => [t.name, t]));
      incoming.timerMenus.forEach(t => map.set(t.name, t));
      out.timerMenus = [...map.values()];
    } else if (unions.includes(k)) {
      out[k] = [...new Set([...current[k], ...incoming[k]])];
    } else if (k === 'lastBackupAt' || k === 'lastCsvAt') {
      out[k] = [current[k], incoming[k]].filter(Boolean).sort().pop() || null;
    } else if (incoming[k] !== null && incoming[k] !== '') {
      out[k] = incoming[k];
    }
  });
  return normalizeSettings(out);
}

function parseBackup(text) {
  const data = JSON.parse(text || '{}');
  let list;
  if (Array.isArray(data)) list = data;
  else if (Array.isArray(data.records)) list = data.records;
  else if (Array.isArray(data.entries)) list = data.entries;
  else throw new Error('対応する記録が見つかりません');
  const obj = Array.isArray(data) ? {} : data;
  return { data: obj, records: list.filter(x => x && typeof x === 'object').map(normalizeRecord) };
}

async function restoreFromJsonText(text) {
  let parsed;
  try { parsed = parseBackup(text); }
  catch (err) { await showAlert(`このファイルは読み込めませんでした。\n${err.message}`, 'バックアップの読み込みに失敗しました'); return; }
  const { data, records: incomingRecords } = parsed;
  const incomingActs = data.activities ? normalizeActivities(data.activities) : null;
  const actTotal = incomingActs ? ACTIVITY_TYPES.reduce((n, t) => n + incomingActs[t].length, 0) : 0;
  const eventTotal = Array.isArray(data.scheduleEvents) ? data.scheduleEvents.length : 0;
  const summary = [`健康記録 ${incomingRecords.length}件`, incomingActs ? `試合・練習など ${actTotal}件` : '', eventTotal ? `予定 ${eventTotal}件` : '', data.settings ? '設定あり' : ''].filter(Boolean).join(' / ');

  const mode = await openDialog({
    title: 'バックアップを復元',
    message: `${data.profile ? `プロフィール「${data.profile}」` : ''}${data.exportedAt ? `（${formatDateTimeJp(data.exportedAt)} 保存）\n` : ''}${summary}\n\n統合：今のデータに足します（同じ記録はバックアップ側で上書き）\n全置き換え：今のデータを消して、バックアップの内容にします`,
    buttons: [
      { label: '統合', value: 'merge', cls: 'btn-primary' },
      { label: '全置き換え', value: 'replace', cls: 'btn-danger' },
      { label: 'キャンセル', value: null, cls: 'btn-soft' }
    ]
  });
  if (!mode) return;
  if (mode === 'replace' && !await askConfirm('今の記録はバックアップの内容に置き換わります。バックアップに入っていない種類のデータは残ります。復元直前の状態は自動バックアップ履歴に残します。', { title: '本当に置き換えますか？', okText: '置き換える', danger: true })) return;

  captureAutoBackup('import', true);
  const replace = mode === 'replace';
  const mergeById = (current, incoming) => {
    const map = new Map(current.map(x => [x.id, x]));
    incoming.forEach(x => map.set(x.id, x));
    return [...map.values()];
  };
  records = replace ? incomingRecords : mergeById(records, incomingRecords);
  if (!saveRecords()) return;
  if (incomingActs) {
    ACTIVITY_TYPES.forEach(t => {
      if (!Array.isArray(data.activities[t])) return;
      activities[t] = replace ? incomingActs[t] : mergeById(activities[t], incomingActs[t]);
    });
    saveActivities();
  }
  if (data.settings && typeof data.settings === 'object') {
    settings = replace ? normalizeSettings({ friends: settings.friends, timerMenus: settings.timerMenus, ...data.settings }) : mergeSettings(settings, data.settings);
    saveSettings();
    applyTagSettings();
  }
  if (Array.isArray(data.scheduleEvents) || Array.isArray(data.scheduleRules)) {
    if (replace) { scheduleEvents = []; scheduleRules = []; }
    mergeScheduleData(data.scheduleEvents, data.scheduleRules);
  }
  if (Array.isArray(data.footworkSync)) {
    saveFwSyncList(mergeById(loadFwSyncList(), data.footworkSync.filter(x => x && x.id)));
  }
  if (data.footworkPlayers && typeof data.footworkPlayers === 'object') {
    Object.entries(data.footworkPlayers).forEach(([k, arr]) => {
      if (k.startsWith('fw_data_') && Array.isArray(arr)) {
        try { localStorage.setItem(k, JSON.stringify(arr)); } catch {}
      }
    });
  }
  afterRestore();
  showToast(`${incomingRecords.length + actTotal}件を復元しました ✓`);
}

function afterRestore() {
  applyTagSettings();
  applyAppearance();
  populateFilterSelects();
  applySettingsToUi();
  ACTIVITY_TYPES.forEach(t => resetActivityForm(t));
  clearHealthDraft();
  resetForm();
  renderTagCustomList();
  renderCustomFieldsConfigList();
  renderDisplaySettings();
  renderManualPlayers();
  renderStorageGauge();
  renderAllViews();
}

async function scanLegacyLocalStorage() {
  const current = [SETTINGS_BASE_KEY, 'badminton_records_v2', 'badminton_auto_backups_v1', 'badminton_schedule_events_v1', 'badminton_schedule_rules_v1', 'badminton_activities_v1', 'badminton_drafts_v1', FW_SYNC_KEY, PROFILES_KEY];
  const candidates = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k.startsWith('fw_') || k.includes('__p_') || current.includes(k)) continue;
    try {
      const parsed = JSON.parse(localStorage.getItem(k) || 'null');
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.records) ? parsed.records : null);
      if (arr && arr.length && typeof arr[0] === 'object' && arr[0].date) candidates.push({ key: k, arr });
    } catch {}
  }
  if (!candidates.length) { showToast('旧形式の記録は見つかりませんでした（JSON復元をご利用ください）'); return; }
  const summary = candidates.map(c => `・${c.key}（${c.arr.length}件）`).join('\n');
  if (!await askConfirm(`${summary}\n\n今の記録に統合しますか？`, { title: '旧データが見つかりました', okText: '統合する' })) return;
  captureAutoBackup('import', true);
  let added = 0;
  const exist = new Set(records.map(r => `${r.date}|${r.timing}|${r.weight ?? ''}`));
  candidates.forEach(c => c.arr.forEach(raw => {
    const record = normalizeRecord(raw);
    const sig = `${record.date}|${record.timing}|${record.weight ?? ''}`;
    if (exist.has(sig)) return;
    records.push(record);
    exist.add(sig);
    added++;
  }));
  saveRecords();
  renderAllViews();
  showToast(`旧データから ${added}件を取り込みました ✓`);
}

// ====== リセット（2段階確認） ======
const RESET_MODES = {
  all: ['記録と設定を初期化（予定は残す）', '記録・自動履歴・連携履歴・マイ設定・カスタムタグ・友達リスト・タイマーのメニューを消します。カレンダーの予定は残ります。'],
  records: ['記録・履歴だけ消す', 'ニックネーム・初期値・カスタムタグ・友達リスト・タイマーのメニュー・予定は残して、記録を消します。'],
  everything: ['予定も含めてすべて消す', 'このプロフィールの記録・設定・予定・毎週の自動登録をすべて消します。'],
  schedule: ['予定だけ消す', 'カレンダーの予定と毎週の自動登録を消します。記録と設定は残ります。']
};

function openResetModalStep1() {
  pendingResetMode = RESET_MODES[pendingResetMode] ? pendingResetMode : 'all';
  document.getElementById('resetSheetTitle').textContent = 'データの削除・リセット（1 / 2）';
  document.getElementById('resetSheetBody').innerHTML = `
    <div class="reset-warn-box">
      <strong>現在のデータ（${escapeHtml(profileName())}）</strong><br>
      健康記録：${records.length}件 ／ 試合・練習など：${activityCount()}件 ／ 予定：${scheduleEvents.length}件 ／ 自動バックアップ履歴：${loadAutoBackups().length}件 ／ フットワーク連携履歴：${loadFwSyncList().length}件<br>
      ※先にJSONバックアップを保存しておくと後から戻せます。
    </div>
    <button type="button" class="btn btn-soft btn-sm full-btn" style="margin-bottom:12px;" onclick="exportBackupJson()">先にバックアップ保存 (JSON)</button>
    <div style="font-size:0.84rem; font-weight:700; margin-bottom:6px;">消す範囲を選んでください</div>
    <div class="reset-radio-group">
      ${Object.entries(RESET_MODES).map(([k, [title, desc]]) => `<label class="reset-radio-label"><input type="radio" name="resetMode" value="${k}" ${k === pendingResetMode ? 'checked' : ''}><span><strong>${title}</strong><br><span style="color:var(--muted); font-size:0.78rem;">${desc}</span></span></label>`).join('')}
    </div>
    <div class="hint" style="margin:-4px 0 12px;">※外部フットワークアプリ本体の内部記録は別管理のため残ります。</div>
    <div class="data-btn-grid" style="margin-bottom:0;">
      <button type="button" class="btn btn-outline btn-sm" onclick="closeSheet('resetSheet')">キャンセル</button>
      <button type="button" class="btn btn-danger btn-sm" onclick="openResetModalStep2()">次へ（最終確認）</button>
    </div>`;
  openSheet('resetSheet');
}

function openResetModalStep2() {
  pendingResetMode = document.querySelector('input[name="resetMode"]:checked')?.value || 'all';
  const [title, desc] = RESET_MODES[pendingResetMode];
  document.getElementById('resetSheetTitle').textContent = '最終確認（2 / 2）';
  document.getElementById('resetSheetBody').innerHTML = `
    <div class="reset-warn-box"><strong>${title}</strong><br>${desc}</div>
    <label class="reset-check-label"><input type="checkbox" id="resetConfirmCheck"><span>消去したデータは元に戻せないことを確認しました</span></label>
    <div class="data-btn-grid" style="margin-bottom:0;">
      <button type="button" class="btn btn-outline btn-sm" onclick="openResetModalStep1()">戻る</button>
      <button type="button" class="btn btn-danger-solid btn-sm" id="executeResetFinalBtn" disabled onclick="executeFinalReset()">実行する</button>
    </div>`;
  const chk = document.getElementById('resetConfirmCheck');
  chk.addEventListener('change', () => { document.getElementById('executeResetFinalBtn').disabled = !chk.checked; });
}

function executeFinalReset() {
  if (!document.getElementById('resetConfirmCheck')?.checked) return;
  const mode = pendingResetMode;

  if (mode === 'schedule') captureAutoBackup('delete', true);
  if (mode === 'schedule' || mode === 'everything') {
    localStorage.removeItem(SCHEDULE_KEY);
    localStorage.removeItem(RULES_KEY);
    scheduleEvents = [];
    scheduleRules = [];
  }
  if (mode !== 'schedule') {
    records = [];
    localStorage.removeItem(RECORDS_KEY);
    localStorage.removeItem(AUTO_BACKUPS_KEY);
    localStorage.removeItem(ACTIVITY_KEY);
    resetMeasure();
    if (PROFILE_ID === 'default') localStorage.removeItem(FW_SYNC_KEY);   // 連携履歴は全プロフィール共通
    activities = emptyActivities();
    if (mode === 'records') {
      settings.lastBackupAt = null;
      settings.lastCsvAt = null;
      settings.lastHeight = null;
      settings.backupReminderDismissedDate = null;
      saveSettings();
    } else {
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem('hide_install_banner');
      settings = cloneDefaultSettings();
    }
  }
  afterRestore();
  closeSheet('resetSheet');
  closeSheet('settingsSheet');
  showToast({ all: '初期化しました', records: '記録と履歴を消しました', everything: '予定も含めてすべて消しました', schedule: '予定を消しました' }[mode]);
}

// ====== フットワーク連携の補助 ======
async function checkFootworkConnection() {
  const out = document.getElementById('fwCheckResult');
  const show = (text, cls) => { out.textContent = text; out.className = `check-result ${cls}`; };
  if (!navigator.onLine) { show('端末がオフラインです。通信できる状態でもう一度確認してください。', 'ng'); return; }
  show('確認中…', '');
  const sameOrigin = new URL(FOOTWORK_URL).origin === location.origin;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(FOOTWORK_URL, { cache: 'no-store', signal: controller.signal, mode: sameOrigin ? 'same-origin' : 'no-cors' });
    if (sameOrigin) show(res.ok ? '接続できました ✓ フットワークアプリを開けます。' : `ページが開けませんでした（エラー ${res.status}）。`, res.ok ? 'ok' : 'ng');
    else show('応答がありました。別の場所にあるため中身までは確認できません。', 'ok');
  } catch {
    show('接続できませんでした。URLと通信状態を確認してください。', 'ng');
  } finally {
    clearTimeout(timer);
  }
}

function renderManualPlayers() {
  renderChipList('manualPlayerList', settings.manualPlayers, (i) => {
    settings.manualPlayers.splice(i, 1);
    saveSettings();
    renderManualPlayers();
    updateFwToolbarStatus();
  }, '連携前でも、名前を登録すると対象プレイヤーに選べます。');
}

function addManualPlayer() {
  const input = document.getElementById('manualPlayerInput');
  const name = input.value.trim().slice(0, 30);
  if (!name) { showToast('プレイヤー名を入力してください'); return; }
  if (!settings.manualPlayers.includes(name)) settings.manualPlayers.push(name);
  input.value = '';
  saveSettings();
  renderManualPlayers();
  updateFwToolbarStatus();
  showToast(`「${name}」を登録しました`);
}

// ====== 更新履歴・使い方 ======
const CHANGELOG = [
  ['v4.8.0（2026-12-31）', ['記録画面の切り替えボタンを大きくして2段に', 'タイマーの設定を名前を付けて保存できるように', 'ストップウォッチの「ラップ」が押せないことがある不具合を修正']],
  ['v4.7.0（2026-12-31）', ['計測画面を追加（インターバルタイマー・ストップウォッチ・回数カウンター）']],
  ['v4.6.0（2026-12-31）', [
    '得点カウンター：左右の入れ替え、点数の読み上げ、友達から名前を選択',
    '友達リストに対戦成績を表示',
    'もうすぐ誕生日の友達をホームに表示'
  ]],
  ['v4.5.0（2026-12-29）', [
    '友達リスト（名前・年齢・誕生日・メモ）を追加。試合画面でタップして選べます',
    'ホームから得点カウンターを開けるように',
    '練習タイマー',
    'ガットの張り替え目安と、張った日の入力欄',
    '大会までのカウントダウン',
    'アプリ名を「バド記録」に'
  ]],
  ['v4.4.0（2026-12-29）', [
    '得点カウンター：続きから／最初からの選択、休憩の合図、ダブルスのサーバー表示',
    'スマホの「戻る」でひとつ前の画面に戻る',
    '画面上部を白いヘッダーに統一、キャンセルボタンの色を変更',
    '試合画面を3つのタブに分割',
    '練習の入力を練習画面に一本化',
    '試合に「次の課題」を追加してホームに表示',
    '重ねて比較にワンタップのボタンを追加'
  ]],
  ['v4.3.0（2026-12-28）', ['試合画面に得点カウンターを追加']],
  ['v4.2.0（2026-12-28）', [
    '前回の試合から名前をコピー',
    '試合画面から大会を追加',
    '繰り返し予定の登録方法を1つにまとめました',
    '健康の細かい項目を折りたたみ',
    '記録一覧を1行表示にして、タップで詳細'
  ]],
  ['v4.1.0（2026-12-28）', [
    '測定タイミングを画面からなくし、健康記録は1日1件にしました（過去の記録は残ります）',
    'ホームに今日の予定・今週の練習・ガットの日数を表示',
    '試合画面に相手ごと・ペアごとの対戦成績を追加',
    'グラフの項目を選択式にしてコンパクトにしました'
  ]],
  ['v4.0.0（2026-12-27）', [
    'ホームに「食事」「ガット」を追加',
    '試合記録を参考画面の構成に変更（シングルス／ダブルス、1〜3セット、大会の紐づけ、ゲームカウント、途中棄権）',
    '全画面の青いヘッダーとクイックナビ',
    'カレンダー：色分けの切替、月間まとめ、隔週・毎月の予定、祝日除外、一時休止、検索、.ics出力',
    '分析：期間の指定、目標ライン、指標の比較、日平均、追加項目のグラフ',
    '一覧：キーワード検索、すべての記録のタイムライン、活動レポート',
    '設定：自動保存、プロフィール切替、テーマ・文字サイズ、タグの名前変更と並べ替え、復元方法の選択'
  ]],
  ['v3.0.0（2026-12-26）', ['ホームの5枚のカード、試合・練習・目標・大会の記録、毎週の自動登録']],
  ['v2.3.0 まで', ['健康記録、分析グラフ、カレンダー、追加項目、フットワーク連携、バックアップ']]
];
const GUIDE = [
  ['記録する', 'ホームのカードから画面を開きます。画面上のクイックナビで、ほかの記録画面へそのまま移れます。'],
  ['試合・食事・ガット', '上の日付をタップすると日付を変えられます。「登録」で保存、「送信」で内容をLINEなどに送るかコピーできます。'],
  ['健康記録', '入力途中の内容は自動で下書き保存されます。「前回コピー」はコピーする項目を選べます。'],
  ['予定', '「予定を追加」で登録します。部活など決まった曜日の予定は、中の「繰り返す予定にする」を使います。'],
  ['分析・一覧', '分析では期間と項目を選んでグラフを確認できます。一覧ではキーワードで全記録を探せます。'],
  ['バックアップ', 'データはこの端末のブラウザ内に保存されます。機種変更や誤削除に備えて、設定から定期的に JSON 保存してください。']
];

function openInfoSheet(kind) {
  const guide = kind === 'guide';
  document.getElementById('infoSheetTitle').textContent = guide ? '使い方ガイド' : '更新履歴';
  document.getElementById('infoSheetBody').innerHTML = guide
    ? GUIDE.map(([h, t]) => `<div class="info-block"><h3>${h}</h3><p>${t}</p></div>`).join('')
    : CHANGELOG.map(([v, items]) => `<div class="info-block"><h3>${v}</h3><ul>${items.map(i => `<li>${i}</li>`).join('')}</ul></div>`).join('');
  openSheet('infoSheet');
}

// ====== 設定シート ======
function setActiveSettingsPill(sectionId) {
  document.querySelectorAll('#settingsNavPills .settings-nav-pill').forEach(btn => {
    const on = btn.dataset.sec === sectionId;
    if (on && !btn.classList.contains('active')) {
      const row = btn.parentElement;
      row.scrollTo({ left: btn.offsetLeft - row.offsetLeft - 16, behavior: 'smooth' });
    }
    btn.classList.toggle('active', on);
  });
}

function scrollToSettingsSection(sectionId, instant = false) {
  const scroller = document.getElementById('settingsSheetScroll');
  const target = document.getElementById(sectionId);
  if (!scroller || !target) return;
  setActiveSettingsPill(sectionId);
  const top = Math.max(0, scroller.scrollTop + (target.getBoundingClientRect().top - scroller.getBoundingClientRect().top) - 10);
  scroller.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
}

function openSettingsSheet(sectionId = null, tagTab = null) {
  applyProfileToUi();
  renderProfiles();
  renderDisplaySettings();
  switchTagCustomTab(tagTab || activeTagCustomTab);
  renderCustomFieldsConfigList();
  renderCustomFieldCards();
  renderManualPlayers();
  renderBackupStatus();
  renderAutoBackupSection();
  renderStorageGauge();
  renderAboutSection();
  updateFwToolbarStatus();
  document.getElementById('profileSaveStatus').textContent = '入力すると自動で保存されます';
  openSheet('settingsSheet');

  const scroller = document.getElementById('settingsSheetScroll');
  if (sectionId) requestAnimationFrame(() => scrollToSettingsSection(sectionId, false));
  else if (scroller) {
    scroller.scrollTo({ top: 0, behavior: 'auto' });
    setActiveSettingsPill('myProfileSection');
  }
}

function initSettingsEvents() {
  ['cfgNickname', 'cfgDefaultHeight', 'cfgDefaultSleep', 'cfgDefaultBone', 'cfgDefaultTiming', 'cfgAutoApplyDefaults', 'cfgTargetWeight', 'cfgTargetBodyFat', 'cfgGoalWeekHours', 'cfgGoalMonthHours'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('input', saveProfileSettings);
    el.addEventListener('change', commitProfileSettings);
  });
  const onEnter = (id, fn) => document.getElementById(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); fn(); }
  });
  onEnter('favPlaceInput', addFavoritePlace);
  onEnter('manualPlayerInput', addManualPlayer);
  onEnter('tagAddInput', addCustomTag);

  document.getElementById('cfgWeekStart').addEventListener('change', (e) => {
    settings.weekStart = Number(e.target.value) === 1 ? 1 : 0;
    saveSettings();
    renderPracticeGoalBox();
    renderAllViews();
  });
  document.getElementById('cfgBackupInterval').addEventListener('change', (e) => {
    settings.backupIntervalDays = Number(e.target.value);
    settings.backupReminderDismissedDate = null;
    saveSettings();
    renderBackupStatus();
  });
  document.getElementById('cfgAutoBackupEnabled').addEventListener('change', (e) => {
    settings.autoBackupEnabled = e.target.checked;
    saveSettings();
    showToast(settings.autoBackupEnabled ? '自動バックアップをONにしました' : '自動バックアップをOFFにしました');
  });
  document.getElementById('cfgAutoBackupLimit').addEventListener('change', changeAutoBackupLimit);
  document.getElementById('jsonFileInput').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => restoreFromJsonText(String(reader.result || ''));
    reader.readAsText(file, 'utf-8');
  });

  const scroller = document.getElementById('settingsSheetScroll');
  scroller.addEventListener('scroll', () => {
    const ids = [...document.querySelectorAll('#settingsNavPills .settings-nav-pill')].map(b => b.dataset.sec);
    const top = scroller.getBoundingClientRect().top;
    let active = ids[0];
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top - top <= 80) active = id;
    });
    setActiveSettingsPill(active);
  }, { passive: true });
}

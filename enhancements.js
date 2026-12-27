/* =====================================================================
   enhancements.js — バドミントン記録PWA v4 機能拡張・UI改善
   食事 / ガット / 試合レイアウト(3963.jpg準拠) / カスタムモーダル /
   下書き自動保存 / 日跨ぎ計算 / カレンダー色分け・月間サマリー /
   体の張り集計 / キーワード検索 / 容量ゲージ / テンプレート呼出
   ===================================================================== */

(function () {
  'use strict';

  const MEALS_KEY = 'badminton_meals_v1';
  const GUTS_KEY = 'badminton_guts_v1';
  const DRAFT_KEY = 'badminton_health_draft_v1';

  let mealRecords = [];
  let gutRecords = [];
  let editingMealId = null;
  let editingGutId = null;
  let currentGutStyle = 'normal'; // 'normal' | 'hybrid'
  let matchDiscipline = 'singles'; // 'singles' | 'doubles'
  let matchSetCount = 3; // 1 | 2 | 3
  let calColorMode = localStorage.getItem('badminton_cal_color_mode') || 'default'; // 'default' | 'activity' | 'fatigue' | 'soreness' | 'count'

  // ---------- 共通ヘルパー ----------
  function formatDateYmdKanji(dateStr) {
    if (!dateStr) return '日付未選択';
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return dateStr;
    return `${parts[0]}年${parts[1]}月${parts[2]}日`;
  }

  function safeJsonParse(raw, fallback) {
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // ---------- カスタムモーダル（alert / confirm 置換用） ----------
  function ensureModalEl() {
    let bg = document.getElementById('appCustomModalBackdrop');
    if (bg) return bg;
    bg = document.createElement('div');
    bg.id = 'appCustomModalBackdrop';
    bg.className = 'app-modal-backdrop';
    bg.setAttribute('role', 'dialog');
    bg.setAttribute('aria-modal', 'true');
    bg.innerHTML = `
      <div class="app-modal">
        <h3 id="appCustomModalTitle">確認</h3>
        <div class="app-modal-msg" id="appCustomModalMsg"></div>
        <div class="app-modal-actions" id="appCustomModalActions"></div>
      </div>`;
    document.body.appendChild(bg);
    return bg;
  }

  window.showChoiceModal = function ({ title = '確認', message = '', buttons = [], row = false }) {
    return new Promise((resolve) => {
      const bg = ensureModalEl();
      document.getElementById('appCustomModalTitle').textContent = title;
      document.getElementById('appCustomModalMsg').textContent = message;
      const act = document.getElementById('appCustomModalActions');
      act.className = 'app-modal-actions' + (row ? ' row' : '');
      act.innerHTML = '';
      buttons.forEach((b) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn ${b.cls || 'btn-outline'} btn-sm`;
        btn.textContent = b.label;
        btn.addEventListener('click', () => {
          bg.classList.remove('active');
          resolve(b.value);
        });
        act.appendChild(btn);
      });
      bg.classList.add('active');
    });
  };

  window.showConfirmModal = function (message, title = '確認', okLabel = 'OK', danger = false) {
    return window.showChoiceModal({
      title,
      message,
      row: true,
      buttons: [
        { label: 'キャンセル', value: false, cls: 'btn-outline' },
        { label: okLabel, value: true, cls: danger ? 'btn-danger-solid' : 'btn-primary' }
      ]
    });
  };

  // ---------- 食事（Meal）データ管理 ----------
  function loadMeals() {
    const arr = safeJsonParse(localStorage.getItem(MEALS_KEY) || '[]', []);
    mealRecords = Array.isArray(arr) ? arr : [];
  }
  function saveMeals() {
    try {
      localStorage.setItem(MEALS_KEY, JSON.stringify(mealRecords));
      return true;
    } catch {
      if (typeof showToast === 'function') showToast('保存容量が不足しています');
      return false;
    }
  }

  window.updateMealDateLabel = function () {
    const d = document.getElementById('mealDate')?.value || todayStr();
    const lbl = document.getElementById('mealDateLabel');
    if (lbl) lbl.textContent = formatDateYmdKanji(d);
  };

  window.resetMealForm = function (overrideDate) {
    editingMealId = null;
    const d = overrideDate || todayStr();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('mealDate', d);
    set('mealWeight', '');
    set('mealBodyFat', '');
    set('mealBreakfast', '');
    set('mealLunch', '');
    set('mealDinner', '');
    set('mealSnack', '');
    const btn = document.getElementById('mealSaveBtn');
    if (btn) btn.textContent = '食事を保存する';
    const banner = document.getElementById('mealEditBanner');
    if (banner) banner.style.display = 'none';
    window.updateMealDateLabel();
  };

  window.saveMealRecord = function () {
    const date = document.getElementById('mealDate')?.value || todayStr();
    const weight = document.getElementById('mealWeight')?.value.trim();
    const bodyFat = document.getElementById('mealBodyFat')?.value.trim();
    const breakfast = document.getElementById('mealBreakfast')?.value.trim();
    const lunch = document.getElementById('mealLunch')?.value.trim();
    const dinner = document.getElementById('mealDinner')?.value.trim();
    const snack = document.getElementById('mealSnack')?.value.trim();

    if (!weight && !bodyFat && !breakfast && !lunch && !dinner && !snack) {
      if (typeof showToast === 'function') showToast('体重・体脂肪率・食事内容のいずれかを入力してください');
      return;
    }

    const item = {
      id: editingMealId || `meal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      weight: weight === '' ? null : Number(weight),
      bodyFat: bodyFat === '' ? null : Number(bodyFat),
      breakfast,
      lunch,
      dinner,
      snack,
      updatedAt: new Date().toISOString()
    };

    const idx = mealRecords.findIndex(x => x.id === item.id);
    if (idx >= 0) mealRecords[idx] = item;
    else mealRecords.push(item);

    if (!saveMeals()) return;
    renderMealList();
    window.resetMealForm(date);
    if (typeof showToast === 'function') showToast(idx >= 0 ? '食事記録を更新しました ✓' : '食事記録を保存しました ✓');
  };

  window.editMealRecord = function (id) {
    const item = mealRecords.find(x => x.id === id);
    if (!item) return;
    editingMealId = item.id;
    const set = (elId, v) => { const el = document.getElementById(elId); if (el) el.value = v ?? ''; };
    set('mealDate', item.date);
    set('mealWeight', item.weight);
    set('mealBodyFat', item.bodyFat);
    set('mealBreakfast', item.breakfast);
    set('mealLunch', item.lunch);
    set('mealDinner', item.dinner);
    set('mealSnack', item.snack);
    const btn = document.getElementById('mealSaveBtn');
    if (btn) btn.textContent = '変更を保存する';
    const banner = document.getElementById('mealEditBanner');
    if (banner) banner.style.display = 'flex';
    window.updateMealDateLabel();
    if (typeof switchTab === 'function') switchTab('meal');
  };

  window.deleteMealRecord = async function (id) {
    const ok = await window.showConfirmModal('この食事記録を削除しますか？', '削除確認', '削除する', true);
    if (!ok) return;
    mealRecords = mealRecords.filter(x => x.id !== id);
    saveMeals();
    if (editingMealId === id) window.resetMealForm();
    renderMealList();
    if (typeof showToast === 'function') showToast('食事記録を削除しました');
  };

  function renderMealList() {
    const box = document.getElementById('mealList');
    const countEl = document.getElementById('mealCount');
    if (!box) return;
    const sorted = [...mealRecords].sort((a, b) => (b.date + (b.updatedAt || '')).localeCompare(a.date + (a.updatedAt || '')));
    if (countEl) countEl.textContent = `${sorted.length}件`;
    if (!sorted.length) {
      box.innerHTML = '<div class="chart-empty">まだ食事記録がありません</div>';
      return;
    }
    box.innerHTML = sorted.map(m => {
      const stats = [];
      if (m.weight !== null && m.weight !== undefined) stats.push(`体重 <strong>${esc(m.weight)}kg</strong>`);
      if (m.bodyFat !== null && m.bodyFat !== undefined) stats.push(`体脂肪 <strong>${esc(m.bodyFat)}%</strong>`);
      const rows = [
        ['🌅 朝食', m.breakfast],
        ['☀️ 昼食', m.lunch],
        ['🌙 夜食', m.dinner],
        ['🍪 間食', m.snack]
      ].filter(([, v]) => v);
      return `
        <div class="rec-card">
          <div class="rec-top">
            <span class="rec-date">🍙 ${esc(formatDateYmdKanji(m.date))}</span>
          </div>
          ${stats.length ? `<div class="rec-metrics">${stats.map(s => `<span>${s}</span>`).join('')}</div>` : ''}
          ${rows.map(([lbl, val]) => `<div class="rec-note"><strong>${lbl}：</strong>${esc(val)}</div>`).join('')}
          <div class="rec-actions">
            <button type="button" class="btn btn-soft btn-xs" onclick="editMealRecord('${esc(m.id)}')">編集</button>
            <button type="button" class="btn btn-danger btn-xs" onclick="deleteMealRecord('${esc(m.id)}')">削除</button>
          </div>
        </div>`;
    }).join('');
  }

  // ---------- ガット（Gut / String）データ管理 ----------
  function loadGuts() {
    const arr = safeJsonParse(localStorage.getItem(GUTS_KEY) || '[]', []);
    gutRecords = Array.isArray(arr) ? arr : [];
  }
  function saveGuts() {
    try {
      localStorage.setItem(GUTS_KEY, JSON.stringify(gutRecords));
      return true;
    } catch {
      if (typeof showToast === 'function') showToast('保存容量が不足しています');
      return false;
    }
  }

  window.updateGutDateLabel = function () {
    const d = document.getElementById('gutDate')?.value || todayStr();
    const lbl = document.getElementById('gutDateLabel');
    if (lbl) lbl.textContent = formatDateYmdKanji(d);
  };

  window.setGutStyle = function (style) {
    currentGutStyle = style === 'hybrid' ? 'hybrid' : 'normal';
    document.querySelectorAll('#gutStyleSeg button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.style === currentGutStyle);
    });
    const crossWrap = document.getElementById('gutStringCrossWrap');
    const mainLbl = document.getElementById('gutStringLabel');
    if (crossWrap) crossWrap.style.display = currentGutStyle === 'hybrid' ? 'block' : 'none';
    if (mainLbl) mainLbl.textContent = currentGutStyle === 'hybrid' ? 'ストリング名（縦糸）' : 'ストリング名';
  };

  window.resetGutForm = function (overrideDate) {
    editingGutId = null;
    const d = overrideDate || todayStr();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('gutDate', d);
    set('gutRacket', '');
    set('gutString', '');
    set('gutStringCross', '');
    set('gutTensionMain', '');
    set('gutTensionCross', '');
    set('gutMemo', '');
    window.setGutStyle('normal');
    const btn = document.getElementById('gutSaveBtn');
    if (btn) btn.textContent = '登録';
    const banner = document.getElementById('gutEditBanner');
    if (banner) banner.style.display = 'none';
    window.updateGutDateLabel();
  };

  window.saveGutRecord = function () {
    const date = document.getElementById('gutDate')?.value || todayStr();
    const racket = document.getElementById('gutRacket')?.value.trim();
    const stringName = document.getElementById('gutString')?.value.trim();
    const stringCross = document.getElementById('gutStringCross')?.value.trim();
    const tensionMain = document.getElementById('gutTensionMain')?.value.trim();
    const tensionCross = document.getElementById('gutTensionCross')?.value.trim();
    const memo = document.getElementById('gutMemo')?.value.trim();

    if (!racket && !stringName && !tensionMain && !tensionCross && !memo) {
      if (typeof showToast === 'function') showToast('ラケット名やストリング名などを入力してください');
      return;
    }

    const item = {
      id: editingGutId || `gut_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      racket,
      style: currentGutStyle,
      stringName,
      stringCross: currentGutStyle === 'hybrid' ? stringCross : '',
      tensionMain: tensionMain === '' ? null : Number(tensionMain),
      tensionCross: tensionCross === '' ? null : Number(tensionCross),
      memo,
      updatedAt: new Date().toISOString()
    };

    const idx = gutRecords.findIndex(x => x.id === item.id);
    if (idx >= 0) gutRecords[idx] = item;
    else gutRecords.push(item);

    if (!saveGuts()) return;
    renderGutList();
    window.resetGutForm(date);
    if (typeof showToast === 'function') showToast(idx >= 0 ? 'ガット記録を更新しました ✓' : 'ガット記録を登録しました ✓');
  };

  window.editGutRecord = function (id) {
    const item = gutRecords.find(x => x.id === id);
    if (!item) return;
    editingGutId = item.id;
    const set = (elId, v) => { const el = document.getElementById(elId); if (el) el.value = v ?? ''; };
    set('gutDate', item.date);
    set('gutRacket', item.racket);
    set('gutString', item.stringName);
    set('gutStringCross', item.stringCross);
    set('gutTensionMain', item.tensionMain);
    set('gutTensionCross', item.tensionCross);
    set('gutMemo', item.memo);
    window.setGutStyle(item.style || 'normal');
    const btn = document.getElementById('gutSaveBtn');
    if (btn) btn.textContent = '更新';
    const banner = document.getElementById('gutEditBanner');
    if (banner) banner.style.display = 'flex';
    window.updateGutDateLabel();
    if (typeof switchTab === 'function') switchTab('gut');
  };

  window.deleteGutRecord = async function (id) {
    const ok = await window.showConfirmModal('このガット記録を削除しますか？', '削除確認', '削除する', true);
    if (!ok) return;
    gutRecords = gutRecords.filter(x => x.id !== id);
    saveGuts();
    if (editingGutId === id) window.resetGutForm();
    renderGutList();
    if (typeof showToast === 'function') showToast('ガット記録を削除しました');
  };

  function renderGutList() {
    const box = document.getElementById('gutList');
    const countEl = document.getElementById('gutCount');
    if (!box) return;
    const sorted = [...gutRecords].sort((a, b) => (b.date + (b.updatedAt || '')).localeCompare(a.date + (a.updatedAt || '')));
    if (countEl) countEl.textContent = `${sorted.length}件`;
    if (!sorted.length) {
      box.innerHTML = '<div class="chart-empty">まだガット記録がありません</div>';
      return;
    }
    box.innerHTML = sorted.map(g => {
      const styleLabel = g.style === 'hybrid' ? 'ハイブリッド' : '通常';
      const strText = g.style === 'hybrid' && g.stringCross
        ? `縦 ${esc(g.stringName || '-')} / 横 ${esc(g.stringCross)}`
        : esc(g.stringName || '-');
      const tens = (g.tensionMain !== null || g.tensionCross !== null)
        ? `縦 ${esc(g.tensionMain ?? '-')} × 横 ${esc(g.tensionCross ?? '-')} lbs`
        : '';
      return `
        <div class="rec-card">
          <div class="rec-top">
            <span class="rec-date">🕸️ ${esc(formatDateYmdKanji(g.date))}</span>
            <span class="gut-badge">${styleLabel}</span>
          </div>
          <div class="act-title">${esc(g.racket || 'ラケット未入力')}</div>
          <div class="rec-metrics">
            <span><strong>ストリング：</strong>${strText}</span>
            ${tens ? `<span><strong>テンション：</strong>${tens}</span>` : ''}
          </div>
          ${g.memo ? `<div class="rec-note">${esc(g.memo)}</div>` : ''}
          <div class="rec-actions">
            <button type="button" class="btn btn-soft btn-xs" onclick="editGutRecord('${esc(g.id)}')">編集</button>
            <button type="button" class="btn btn-danger btn-xs" onclick="deleteGutRecord('${esc(g.id)}')">削除</button>
          </div>
        </div>`;
    }).join('');
  }

  // ---------- 試合画面（3963.jpg レイアウト制御） ----------
  window.setMatchDiscipline = function (mode) {
    matchDiscipline = mode === 'doubles' ? 'doubles' : 'singles';
    document.querySelectorAll('#mDisciplineSeg button').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === matchDiscipline);
    });
    const p2Self = document.getElementById('mPartner');
    const p2Opp = document.getElementById('mOpponent2');
    if (p2Self) p2Self.style.display = matchDiscipline === 'doubles' ? 'block' : 'none';
    if (p2Opp) p2Opp.style.display = matchDiscipline === 'doubles' ? 'block' : 'none';
  };

  window.setMatchSetCount = function (count) {
    matchSetCount = [1, 2, 3].includes(Number(count)) ? Number(count) : 3;
    document.querySelectorAll('#mSetCountSeg button').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.sets) === matchSetCount);
    });
    [1, 2, 3].forEach(i => {
      const row = document.getElementById(`mScoreRow${i}`);
      if (row) row.style.display = i <= matchSetCount ? 'grid' : 'none';
    });
  };

  window.updateMatchDateLabel = function () {
    const d = document.getElementById('mDate')?.value || todayStr();
    const lbl = document.getElementById('mDateLabel');
    if (lbl) lbl.textContent = formatDateYmdKanji(d);
  };

  // ---------- 健康タブ 下書き自動保存 ----------
  function saveHealthDraft() {
    if (typeof editingRecordId !== 'undefined' && editingRecordId) return;
    const fields = ['inputDate', 'inputHeight', 'inputWeight', 'inputBmi', 'inputMuscle', 'inputBone', 'inputBodyFat', 'inputSleep', 'inputMenuNote', 'inputMemo'];
    const data = {};
    let hasAny = false;
    fields.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        data[id] = el.value;
        if (id !== 'inputDate' && el.value) hasAny = true;
      }
    });
    if (hasAny) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(data));
    }
  }

  function restoreHealthDraftIfEmpty() {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    const data = safeJsonParse(raw, null);
    if (!data) return;
    const wEl = document.getElementById('inputWeight');
    if (wEl && !wEl.value && data.inputWeight) {
      Object.entries(data).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el && !el.value && val) el.value = val;
      });
    }
  }

  window.clearHealthDraft = function () {
    localStorage.removeItem(DRAFT_KEY);
  };

  // ---------- 練習の日跨ぎ時間計算 ----------
  window.calcPracticeMinutesOvernight = function () {
    const s = document.getElementById('pStart')?.value;
    const e = document.getElementById('pEnd')?.value;
    if (!s || !e) return;
    const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    let diff = toMin(e) - toMin(s);
    if (diff < 0) diff += 1440; // 日跨ぎ（例：23:30〜00:30 -> 60分）
    const el = document.getElementById('pMinutes');
    if (el) el.value = diff > 0 ? diff : '';
  };

  // ---------- カレンダー色分けモード切替 ----------
  window.setCalColorMode = function (mode) {
    calColorMode = mode;
    localStorage.setItem('badminton_cal_color_mode', mode);
    document.querySelectorAll('#calColorModeRow .cal-mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    if (typeof renderCalendar === 'function') renderCalendar();
  };

  // ---------- 設定画面：容量ゲージ & 最終CSV日時 ----------
  window.updateStorageGauge = function () {
    const bar = document.getElementById('storageBarFill');
    const txt = document.getElementById('storageUsageText');
    const csvEl = document.getElementById('lastCsvAtText');
    if (!bar && !txt && !csvEl) return;

    let totalChars = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) totalChars += k.length + (localStorage.getItem(k) || '').length;
      }
    } catch {}
    const approxBytes = totalChars * 2; // UTF-16
    const maxBytes = 5 * 1024 * 1024; // 5MB目安
    const pct = Math.min(100, Math.round((approxBytes / maxBytes) * 100));
    if (bar) {
      bar.style.width = `${Math.max(2, pct)}%`;
      bar.className = 'storage-bar-fill' + (pct >= 85 ? ' danger' : pct >= 60 ? ' warn' : '');
    }
    if (txt) {
      txt.textContent = `使用量：約 ${(approxBytes / 1024).toFixed(1)} KB / 5,120 KB (${pct}%)`;
    }
    if (csvEl && typeof settings !== 'undefined') {
      csvEl.textContent = settings.lastCsvAt
        ? `最終CSV出力：${typeof formatDateTimeJp === 'function' ? formatDateTimeJp(settings.lastCsvAt) : settings.lastCsvAt}`
        : '最終CSV出力：未実施';
    }
  };

  // ---------- 追加項目 テンプレートワンタップ作成 ----------
  window.applyCustomFieldTemplate = function (idx) {
    if (typeof CUSTOM_FIELD_TEMPLATES === 'undefined' || typeof settings === 'undefined') return;
    const tpl = CUSTOM_FIELD_TEMPLATES[idx];
    if (!tpl) return;
    const exists = (settings.customFields || []).some(f => f.name === tpl.name);
    if (exists) {
      if (typeof showToast === 'function') showToast(`「${tpl.name}」はすでに追加されています`);
      return;
    }
    const newField = {
      id: `cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: tpl.name,
      icon: tpl.icon || '📝',
      type: tpl.type || 'text',
      hidden: false,
      unit: tpl.unit || '',
      step: tpl.step || 1,
      placeholder: tpl.placeholder || '',
      multi: !!tpl.multi,
      options: Array.isArray(tpl.options) ? [...tpl.options] : [],
      minLabel: tpl.minLabel || '低い',
      maxLabel: tpl.maxLabel || '高い',
      keyPlaceholder: tpl.keyPlaceholder || '項目名',
      valPlaceholder: tpl.valPlaceholder || '内容'
    };
    settings.customFields = [...(settings.customFields || []), newField];
    if (typeof saveSettings === 'function') saveSettings();
    if (typeof renderCustomFieldsConfigList === 'function') renderCustomFieldsConfigList();
    if (typeof renderCustomFieldCards === 'function') renderCustomFieldCards();
    if (typeof showToast === 'function') showToast(`テンプレート「${tpl.name}」を追加しました ✓`);
  };

  // ---------- Escape キー対応拡張（追加項目シート含む） ----------
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const id of ['customFieldManageSheet', 'customFieldInputSheet']) {
      const el = document.getElementById(id);
      if (el && el.classList.contains('active') && typeof closeSheet === 'function') {
        closeSheet(id);
        e.stopPropagation();
        break;
      }
    }
  });

  // ---------- 初期化 ----------
  function initEnhancements() {
    loadMeals();
    loadGuts();
    window.resetMealForm();
    window.resetGutForm();
    renderMealList();
    renderGutList();
    window.setMatchDiscipline('singles');
    window.setMatchSetCount(3);
    window.updateMatchDateLabel();
    restoreHealthDraftIfEmpty();

    // 健康タブ入力時に下書き保存
    const healthPane = document.getElementById('tab-input');
    if (healthPane) {
      healthPane.addEventListener('input', saveHealthDraft);
    }

    // 練習時間の日跨ぎ対応
    ['pStart', 'pEnd'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', window.calcPracticeMinutesOvernight);
    });

    // 日付ラベル同期
    document.getElementById('mDate')?.addEventListener('change', window.updateMatchDateLabel);
    document.getElementById('mealDate')?.addEventListener('change', window.updateMealDateLabel);
    document.getElementById('gutDate')?.addEventListener('change', window.updateGutDateLabel);

    // 食事・ガットの外部アクセス用公開
    window.getMealRecords = () => mealRecords;
    window.getGutRecords = () => gutRecords;
    window.renderMealList = renderMealList;
    window.renderGutList = renderGutList;

    // テンプレートボタン描画
    const tplWrap = document.getElementById('cfTemplateButtons');
    if (tplWrap && typeof CUSTOM_FIELD_TEMPLATES !== 'undefined') {
      tplWrap.innerHTML = CUSTOM_FIELD_TEMPLATES.map((t, i) =>
        `<button type="button" class="cf-tpl-chip" onclick="applyCustomFieldTemplate(${i})">${esc(t.icon)} ${esc(t.name)}</button>`
      ).join('');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initEnhancements);
  } else {
    initEnhancements();
  }
})();

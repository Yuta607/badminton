/* =========================================================
   バドミントン部 体組成・練習記録 — 機能2（グラフ・まとめ・カレンダー）
   ・期間の切り替え（7日 / 30日 / 全期間）
   ・7日移動平均線の重ね表示
   ・2つのデータの比較（上下表示 / 2軸重ね表示）
   ・記録＆練習の色分けカレンダー
   ・グラフ＆カレンダー上の大会・練習日メモ
   ========================================================= */
(function () {
  "use strict";

  const STORAGE_KEY = "badminton_body_tracker_v1";
  const EVENTS_KEY = "badminton_body_tracker_events_v1";
  const PREFS_KEY = "badminton_body_tracker_analytics_prefs_v1";

  const AN_METRICS = [
    { key: "weight", label: "体重", unit: "kg", color: "#2563eb", fill: "rgba(37, 99, 235, 0.12)" },
    { key: "fat", label: "体脂肪率", unit: "%", color: "#0ea5e9", fill: "rgba(14, 165, 233, 0.12)" },
    { key: "muscle", label: "筋肉量", unit: "kg", color: "#16a34a", fill: "rgba(22, 163, 74, 0.12)" },
    { key: "bmi", label: "BMI", unit: "", color: "#6366f1", fill: "rgba(99, 102, 241, 0.12)" },
    { key: "bone", label: "推定骨量", unit: "kg", color: "#64748b", fill: "rgba(100, 116, 139, 0.12)" },
    { key: "height", label: "身長", unit: "cm", color: "#0d9488", fill: "rgba(13, 148, 136, 0.12)" },
    { key: "sleep", label: "睡眠時間", unit: "h", color: "#7c3aed", fill: "rgba(124, 58, 237, 0.12)" },
    { key: "fatigue", label: "疲労度", unit: "", color: "#ea580c", fill: "rgba(234, 88, 12, 0.12)" }
  ];

  const EVENT_META = {
    match: { label: "試合・大会", short: "試", icon: "🏆", color: "#d97706", bg: "#fef3c7" },
    hard:  { label: "ハード練習", short: "強", icon: "🔥", color: "#dc2626", bg: "#fee2e2" },
    rest:  { label: "休養・調整", short: "休", icon: "🌿", color: "#16a34a", bg: "#dcfce7" },
    memo:  { label: "その他メモ", short: "★", icon: "★",  color: "#7c3aed", bg: "#ede9fe" }
  };

  const FATIGUE_COLORS = {
    1: "#16a34a",
    2: "#65a30d",
    3: "#ca8a04",
    4: "#ea580c",
    5: "#dc2626"
  };

  const COMPARE_PRESETS = [
    { label: "睡眠 × 疲労", a: "sleep", b: "fatigue" },
    { label: "体重 × 体脂肪率", a: "weight", b: "fat" },
    { label: "体重 × 筋肉量", a: "weight", b: "muscle" },
    { label: "睡眠 × 体重", a: "sleep", b: "weight" }
  ];

  const WEEKDAYS_JP = ["日", "月", "火", "水", "木", "金", "土"];
  const NONE_SORENESS = "特になし";

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, (s) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[s]));
  }

  function notify(msg) {
    if (typeof window.showToast === "function") {
      window.showToast(msg);
      return;
    }
    console.log(msg);
  }

  function parseYMD(str) {
    const parts = String(str || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatYMD(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function todayYMD() {
    return formatYMD(new Date());
  }

  function addDaysYMD(baseYmd, delta) {
    const dt = parseYMD(baseYmd);
    if (!dt) return baseYmd;
    dt.setDate(dt.getDate() + delta);
    return formatYMD(dt);
  }

  function diffDays(aYmd, bYmd) {
    const a = parseYMD(aYmd);
    const b = parseYMD(bYmd);
    if (!a || !b) return NaN;
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  function shortDateLabel(ymd) {
    const parts = String(ymd || "").split("-");
    if (parts.length !== 3) return String(ymd || "");
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }

  function metricInfo(key) {
    return AN_METRICS.find((m) => m.key === key) || AN_METRICS[0];
  }

  function toValidNum(val) {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return isNaN(n) ? null : n;
  }

  // 状態
  const defaultPrefs = {
    period: "30d",       // "7d" | "30d" | "all"
    mainMetric: "weight",
    showMovingAvg: true,
    showEvents: true,
    cmpA: "sleep",
    cmpB: "fatigue",
    cmpMode: "stack"     // "stack" | "overlay"
  };
  let prefs = Object.assign({}, defaultPrefs, loadJson(PREFS_KEY, {}));
  let eventsMap = loadJson(EVENTS_KEY, {});
  if (!eventsMap || typeof eventsMap !== "object" || Array.isArray(eventsMap)) {
    eventsMap = {};
  }

  const now = new Date();
  let calYear = now.getFullYear();
  let calMonth = now.getMonth(); // 0-indexed
  let selectedCalDate = todayYMD();

  let mainChart = null;
  let cmpChartA = null;
  let cmpChartB = null;
  let cmpOverlayChart = null;

  function savePrefs() {
    saveJson(PREFS_KEY, prefs);
  }

  function saveEvents() {
    saveJson(EVENTS_KEY, eventsMap);
  }

  function getAllRecords() {
    const raw = loadJson(STORAGE_KEY, []);
    if (!Array.isArray(raw)) return [];
    return [...raw].sort((a, b) => {
      const cmp = String(a.date || "").localeCompare(String(b.date || ""));
      if (cmp !== 0) return cmp;
      return Number(a.id || 0) - Number(b.id || 0);
    });
  }

  function getPeriodWindow() {
    const today = todayYMD();
    if (prefs.period === "7d") {
      return { start: addDaysYMD(today, -6), end: today, label: "直近7日" };
    }
    if (prefs.period === "30d") {
      return { start: addDaysYMD(today, -29), end: today, label: "直近30日" };
    }
    return { start: null, end: null, label: "全期間" };
  }

  function filterByPeriod(allRecords) {
    const win = getPeriodWindow();
    if (!win.start) return allRecords;
    return allRecords.filter((r) => r.date && r.date >= win.start && r.date <= win.end);
  }

  // 日ごとの平均値マップ（同じ日に朝・夜の2回記録しても平均で公平に計算）
  function buildDailyAverageMap(records, key) {
    const buckets = new Map();
    records.forEach((r) => {
      const v = toValidNum(r[key]);
      if (v === null || !r.date) return;
      if (!buckets.has(r.date)) buckets.set(r.date, []);
      buckets.get(r.date).push(v);
    });
    const avgMap = new Map();
    buckets.forEach((arr, date) => {
      const sum = arr.reduce((a, b) => a + b, 0);
      avgMap.set(date, sum / arr.length);
    });
    return avgMap;
  }

  // 7日移動平均（対象日を含む直近7暦日の日平均の平均）
  function calc7DayMovingAvg(dailyAvgMap, targetDate) {
    const values = [];
    dailyAvgMap.forEach((val, day) => {
      const d = diffDays(targetDate, day);
      if (d >= 0 && d <= 6) {
        values.push(val);
      }
    });
    if (values.length === 0) return null;
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    return Math.round(avg * 100) / 100;
  }

  // 指定日のイベント情報（手動登録＋メニュー「試合」の自動検出）
  function getDayEventInfo(dateStr, recordsOnDate) {
    const manual = eventsMap[dateStr];
    if (manual && EVENT_META[manual.type]) {
      return {
        source: "manual",
        type: manual.type,
        title: manual.title || EVENT_META[manual.type].label,
        meta: EVENT_META[manual.type]
      };
    }
    const hasMatchTag = (recordsOnDate || []).some(
      (r) => Array.isArray(r.menuTags) && r.menuTags.includes("試合")
    );
    if (hasMatchTag) {
      return {
        source: "auto",
        type: "match",
        title: "試合（メニュータグ）",
        meta: EVENT_META.match
      };
    }
    return null;
  }

  function groupRecordsByDate(records) {
    const map = new Map();
    records.forEach((r) => {
      if (!r.date) return;
      if (!map.has(r.date)) map.set(r.date, []);
      map.get(r.date).push(r);
    });
    return map;
  }

  // グラフ上に縦線＆小バッジを描画する Chart.js プラグイン
  function createEventMarkerPlugin(pointDates, recordsByDate) {
    return {
      id: "anEventMarkerPlugin",
      afterDatasetsDraw(chart) {
        if (!prefs.showEvents || !chart.chartArea) return;
        const { ctx, chartArea, scales } = chart;
        const xScale = scales.x;
        if (!xScale) return;

        const drawnDates = new Set();
        ctx.save();

        pointDates.forEach((dateStr, idx) => {
          if (!dateStr || drawnDates.has(dateStr)) return;
          const ev = getDayEventInfo(dateStr, recordsByDate.get(dateStr) || []);
          if (!ev) return;
          drawnDates.add(dateStr);

          const x = xScale.getPixelForValue(idx);
          if (x < chartArea.left - 1 || x > chartArea.right + 1) return;

          // 縦破線
          ctx.beginPath();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = ev.meta.color;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = 1.5;
          ctx.moveTo(x, chartArea.top + 14);
          ctx.lineTo(x, chartArea.bottom);
          ctx.stroke();

          // 上部の丸バッジ
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          const badgeY = chartArea.top + 7;
          ctx.beginPath();
          ctx.arc(x, badgeY, 8.5, 0, Math.PI * 2);
          ctx.fillStyle = ev.meta.color;
          ctx.fill();

          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 9px -apple-system, BlinkMacSystemFont, 'Hiragino Sans', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(ev.meta.short, x, badgeY + 0.5);
        });

        ctx.restore();
      }
    };
  }

  // マウント準備（既存index.htmlの簡易まとめ＆グラフカードを隠して新UIを差し込む）
  const container = document.querySelector("main.container") || document.querySelector("main");
  if (!container) return;

  const oldSummaryCard = document.getElementById("summaryGrid")?.closest(".card");
  const oldChartCard = document.getElementById("trendChart")?.closest(".card");
  if (oldSummaryCard) oldSummaryCard.classList.add("an-hidden");
  if (oldChartCard) oldChartCard.classList.add("an-hidden");

  const root = document.createElement("div");
  root.id = "analyticsRoot";
  root.className = "an-root";
  root.innerHTML = `
    <!-- 期間切り替え＆まとめ -->
    <section class="an-card" id="anSummaryCard">
      <div class="an-card-header">
        <h2 class="an-card-title">まとめ（期間別）</h2>
        <span class="an-card-sub" id="anRecordCount">記録 0日</span>
      </div>
      <div class="an-period-bar" role="group" aria-label="表示期間">
        <button type="button" class="an-period-btn" data-period="7d">7日</button>
        <button type="button" class="an-period-btn" data-period="30d">30日</button>
        <button type="button" class="an-period-btn" data-period="all">全期間</button>
      </div>
      <div class="an-range-info">
        <span id="anRangeText"></span>
      </div>
      <div id="anSummaryEmpty"></div>
      <div class="an-summary-grid" id="anSummaryGrid" style="margin-top:10px;"></div>
    </section>

    <!-- メイン変化グラフ -->
    <section class="an-card" id="anMainChartCard">
      <div class="an-card-header">
        <h2 class="an-card-title">変化グラフ</h2>
        <span class="an-card-sub" id="anMainPeriodTag"></span>
      </div>
      <div class="an-controls-row">
        <select id="anMainMetric" class="an-select" aria-label="グラフ項目"></select>
        <label class="an-toggle-chip" id="anMaLabel">
          <input type="checkbox" id="anShowMa" />
          <span class="an-dot-inline" style="background:#f59e0b;"></span>
          <span>7日平均線</span>
        </label>
        <label class="an-toggle-chip" id="anEvLabel">
          <input type="checkbox" id="anShowEv" />
          <span class="an-dot-inline" style="background:#d97706;"></span>
          <span>大会・メモ</span>
        </label>
      </div>
      <div class="an-chart-wrap">
        <canvas id="anMainCanvas"></canvas>
      </div>
      <div class="an-chart-note">
        ※7日平均線（オレンジ点線）はその日を含む直近7日間に記録がある日の平均です。水分量などで毎日上下しやすい体重などのゆるやかな流れを見やすくなります。<br>
        ※点をタップするとメニューやメモを確認できます。「試合」タグを付けた日は自動で <strong>試</strong> マークが表示されます。
      </div>

      <!-- 大会・練習日メモ管理 -->
      <details class="an-details" id="anEventDetails">
        <summary>＋ グラフ・カレンダーに大会や練習日メモを追加</summary>
        <div class="an-details-body">
          <div class="an-event-form-grid">
            <input type="date" id="anEvDate" class="an-input" />
            <select id="anEvType" class="an-input">
              <option value="match">🏆 試合・大会</option>
              <option value="hard">🔥 ハード練習</option>
              <option value="rest">🌿 休養・調整</option>
              <option value="memo">★ その他メモ</option>
            </select>
          </div>
          <input type="text" id="anEvTitle" class="an-input" placeholder="例：地区大会、強化練習、測定日など" maxlength="40" />
          <button type="button" class="an-btn" id="anEvSaveBtn">メモを保存</button>
          <div class="an-event-list" id="anEventList"></div>
        </div>
      </details>
    </section>

    <!-- 2つのデータを比較 -->
    <section class="an-card" id="anCompareCard">
      <div class="an-card-header">
        <h2 class="an-card-title">2つのデータを比較</h2>
        <span class="an-card-sub" id="anComparePeriodTag"></span>
      </div>
      <div class="an-preset-row" id="anPresetRow"></div>
      <div class="an-compare-selects">
        <div class="an-compare-field">
          <label for="anCmpA">データA</label>
          <select id="anCmpA" class="an-select"></select>
        </div>
        <div class="an-compare-field">
          <label for="anCmpB">データB</label>
          <select id="anCmpB" class="an-select"></select>
        </div>
      </div>
      <div class="an-mode-switch" role="group" aria-label="比較の表示方法">
        <button type="button" class="an-mode-btn" data-mode="stack">上下に並べて比較</button>
        <button type="button" class="an-mode-btn" data-mode="overlay">重ねて表示（2軸）</button>
      </div>
      <div id="anCompareArea"></div>
      <div class="an-chart-note">
        ※同じ日に複数回記録がある場合は、1日の平均値で日付をそろえて比較しています。
      </div>
    </section>

    <!-- カレンダー表示 -->
    <section class="an-card" id="anCalendarCard">
      <div class="an-card-header">
        <h2 class="an-card-title">記録・練習カレンダー</h2>
      </div>
      <div class="an-cal-nav">
        <div class="an-cal-month-label" id="anCalMonthLabel"></div>
        <div class="an-cal-nav-btns">
          <button type="button" class="an-btn an-btn-light" id="anCalPrev" aria-label="前の月">＜</button>
          <button type="button" class="an-btn an-btn-light" id="anCalToday">今月</button>
          <button type="button" class="an-btn an-btn-light" id="anCalNext" aria-label="次の月">＞</button>
        </div>
      </div>
      <div class="an-cal-stats" id="anCalStats"></div>
      <div class="an-cal-weekdays">
        <div class="sun">日</div><div>月</div><div>火</div><div>水</div><div>木</div><div>金</div><div class="sat">土</div>
      </div>
      <div class="an-cal-grid" id="anCalGrid"></div>
      <div class="an-legend">
        <span class="an-legend-item"><span class="an-legend-swatch" style="background:#fef3c7;border-color:#f59e0b;"></span>試合</span>
        <span class="an-legend-item"><span class="an-legend-swatch" style="background:#dbeafe;border-color:#93c5fd;"></span>練習</span>
        <span class="an-legend-item"><span class="an-legend-swatch" style="background:#dcfce7;border-color:#86efac;"></span>休養</span>
        <span class="an-legend-item"><span class="an-legend-swatch" style="background:#f1f5f9;border-color:#cbd5e1;"></span>記録のみ</span>
        <span class="an-legend-item"><span>🏆/🔥/🌿/★</span>メモ</span>
      </div>
      <div class="an-day-detail" id="anDayDetail"></div>
    </section>
  `;

  const anchor = document.getElementById("formCard") || document.getElementById("recordForm")?.closest(".card");
  if (anchor && anchor.parentNode === container) {
    anchor.insertAdjacentElement("afterend", root);
  } else {
    container.prepend(root);
  }

  // セレクトボックス初期化
  const metricOptionsHtml = AN_METRICS
    .map((m) => `<option value="${m.key}">${m.label}${m.unit ? ` (${m.unit})` : ""}</option>`)
    .join("");
  document.getElementById("anMainMetric").innerHTML = metricOptionsHtml;
  document.getElementById("anCmpA").innerHTML = metricOptionsHtml;
  document.getElementById("anCmpB").innerHTML = metricOptionsHtml;

  document.getElementById("anMainMetric").value = prefs.mainMetric;
  document.getElementById("anShowMa").checked = Boolean(prefs.showMovingAvg);
  document.getElementById("anShowEv").checked = Boolean(prefs.showEvents);
  document.getElementById("anCmpA").value = prefs.cmpA;
  document.getElementById("anCmpB").value = prefs.cmpB;
  document.getElementById("anEvDate").value = todayYMD();

  function syncControlVisuals() {
    document.querySelectorAll(".an-period-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.period === prefs.period);
    });
    document.getElementById("anMaLabel").classList.toggle("active-ma", Boolean(prefs.showMovingAvg));
    document.getElementById("anEvLabel").classList.toggle("active-ev", Boolean(prefs.showEvents));
    document.querySelectorAll(".an-mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === prefs.cmpMode);
    });
    const presetRow = document.getElementById("anPresetRow");
    presetRow.innerHTML = COMPARE_PRESETS.map((p) => {
      const isActive = prefs.cmpA === p.a && prefs.cmpB === p.b;
      return `<button type="button" class="an-preset-btn${isActive ? " active" : ""}" data-a="${p.a}" data-b="${p.b}">${p.label}</button>`;
    }).join("");
    presetRow.querySelectorAll(".an-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        prefs.cmpA = btn.dataset.a;
        prefs.cmpB = btn.dataset.b;
        document.getElementById("anCmpA").value = prefs.cmpA;
        document.getElementById("anCmpB").value = prefs.cmpB;
        savePrefs();
        syncControlVisuals();
        renderCompareCharts();
      });
    });
  }

  // イベントリスナー登録
  document.querySelectorAll(".an-period-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      prefs.period = btn.dataset.period;
      savePrefs();
      refreshAnalytics();
    });
  });

  document.getElementById("anMainMetric").addEventListener("change", (e) => {
    prefs.mainMetric = e.target.value;
    savePrefs();
    renderMainChart();
  });

  document.getElementById("anShowMa").addEventListener("change", (e) => {
    prefs.showMovingAvg = e.target.checked;
    savePrefs();
    syncControlVisuals();
    renderMainChart();
  });

  document.getElementById("anShowEv").addEventListener("change", (e) => {
    prefs.showEvents = e.target.checked;
    savePrefs();
    syncControlVisuals();
    renderMainChart();
    renderCompareCharts();
  });

  document.getElementById("anCmpA").addEventListener("change", (e) => {
    prefs.cmpA = e.target.value;
    savePrefs();
    syncControlVisuals();
    renderCompareCharts();
  });

  document.getElementById("anCmpB").addEventListener("change", (e) => {
    prefs.cmpB = e.target.value;
    savePrefs();
    syncControlVisuals();
    renderCompareCharts();
  });

  document.querySelectorAll(".an-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      prefs.cmpMode = btn.dataset.mode;
      savePrefs();
      syncControlVisuals();
      renderCompareCharts();
    });
  });

  document.getElementById("anEvSaveBtn").addEventListener("click", () => {
    const dateVal = document.getElementById("anEvDate").value;
    const typeVal = document.getElementById("anEvType").value;
    const titleVal = document.getElementById("anEvTitle").value.trim();
    if (!dateVal) {
      notify("日付を選んでください");
      return;
    }
    eventsMap[dateVal] = {
      type: typeVal,
      title: titleVal || EVENT_META[typeVal].label
    };
    saveEvents();
    document.getElementById("anEvTitle").value = "";
    selectedCalDate = dateVal;
    const parsed = parseYMD(dateVal);
    if (parsed) {
      calYear = parsed.getFullYear();
      calMonth = parsed.getMonth();
    }
    refreshAnalytics();
    notify("メモを保存しました");
  });

  document.getElementById("anCalPrev").addEventListener("click", () => {
    calMonth -= 1;
    if (calMonth < 0) {
      calMonth = 11;
      calYear -= 1;
    }
    renderCalendar();
  });

  document.getElementById("anCalNext").addEventListener("click", () => {
    calMonth += 1;
    if (calMonth > 11) {
      calMonth = 0;
      calYear += 1;
    }
    renderCalendar();
  });

  document.getElementById("anCalToday").addEventListener("click", () => {
    const t = new Date();
    calYear = t.getFullYear();
    calMonth = t.getMonth();
    selectedCalDate = todayYMD();
    renderCalendar();
  });

  // レンダリング関数群
  function renderSummary() {
    const all = getAllRecords();
    const filtered = filterByPeriod(all);
    const win = getPeriodWindow();
    const uniqueDays = new Set(filtered.map((r) => r.date)).size;

    document.getElementById("anRecordCount").textContent =
      filtered.length === uniqueDays
        ? `記録 ${uniqueDays}日`
        : `記録 ${uniqueDays}日（${filtered.length}件）`;

    const rangeEl = document.getElementById("anRangeText");
    if (win.start) {
      rangeEl.textContent = `${win.label}（${win.start.replace(/-/g, "/")} 〜 ${win.end.replace(/-/g, "/")}）`;
    } else if (all.length > 0) {
      rangeEl.textContent = `${win.label}（${all[0].date.replace(/-/g, "/")} 〜 ${all[all.length - 1].date.replace(/-/g, "/")}）`;
    } else {
      rangeEl.textContent = "全期間（まだ記録がありません）";
    }

    document.getElementById("anMainPeriodTag").textContent = win.label;
    document.getElementById("anComparePeriodTag").textContent = win.label;

    const emptyWrap = document.getElementById("anSummaryEmpty");
    if (filtered.length === 0 && all.length > 0) {
      emptyWrap.innerHTML = `
        <div class="an-empty-inline">
          この期間（${win.label}）の記録はありません。<br>
          <button type="button" class="an-link-btn" id="anSwitchAllBtn">全期間に切り替えて見る</button>
        </div>
      `;
      document.getElementById("anSwitchAllBtn").addEventListener("click", () => {
        prefs.period = "all";
        savePrefs();
        refreshAnalytics();
      });
    } else {
      emptyWrap.innerHTML = "";
    }

    const grid = document.getElementById("anSummaryGrid");
    grid.innerHTML = "";

    AN_METRICS.forEach((m) => {
      const vals = filtered.map((r) => toValidNum(r[m.key])).filter((v) => v !== null);
      const box = document.createElement("div");
      box.className = "an-stat-box";

      if (vals.length === 0) {
        box.innerHTML = `
          <div class="an-stat-title">${m.label}</div>
          <div class="an-stat-main">-</div>
          <div class="an-stat-sub">データなし</div>
        `;
      } else {
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        const max = Math.max(...vals);
        const min = Math.min(...vals);
        const maxTxt = m.key === "fatigue" ? String(max) : max.toFixed(1);
        const minTxt = m.key === "fatigue" ? String(min) : min.toFixed(1);

        // 期間内の変化（最初の日と最後の日それぞれの日平均の差）
        const dailyMap = buildDailyAverageMap(filtered, m.key);
        const dates = Array.from(dailyMap.keys()).sort();
        let diffHtml = "";
        if (dates.length >= 2) {
          const dVal = dailyMap.get(dates[dates.length - 1]) - dailyMap.get(dates[0]);
          const rounded = Math.round(dVal * 10) / 10;
          const sign = rounded > 0 ? "+" : "";
          diffHtml = `<div class="an-stat-diff">期間変化 ${sign}${rounded.toFixed(1)}${m.unit}</div>`;
        }

        box.innerHTML = `
          <div class="an-stat-title">${m.label}</div>
          <div class="an-stat-main">平均 ${avg.toFixed(1)}${m.unit}</div>
          <div class="an-stat-sub">最大 ${maxTxt} / 最小 ${minTxt}</div>
          ${diffHtml}
        `;
      }
      grid.appendChild(box);
    });
  }

  function renderMainChart() {
    if (typeof window.Chart === "undefined") return;
    const all = getAllRecords();
    const filtered = filterByPeriod(all);
    const recordsByDate = groupRecordsByDate(all);
    const m = metricInfo(prefs.mainMetric);

    // 7日移動平均は期間外のデータも使って正確に計算
    const allDailyAvgMap = buildDailyAverageMap(all, m.key);

    const points = filtered.filter((r) => toValidNum(r[m.key]) !== null);
    const pointDates = points.map((r) => r.date);
    const labels = points.map((r) =>
      r.timing ? `${shortDateLabel(r.date)}(${r.timing})` : shortDateLabel(r.date)
    );
    const dailyValues = points.map((r) => toValidNum(r[m.key]));
    const maValues = points.map((r) => calc7DayMovingAvg(allDailyAvgMap, r.date));

    const pointColors = points.map((r) => {
      if (prefs.showEvents) {
        const ev = getDayEventInfo(r.date, recordsByDate.get(r.date) || []);
        if (ev) return ev.meta.color;
      }
      return m.color;
    });
    const pointRadii = points.map((r) => {
      if (prefs.showEvents) {
        const ev = getDayEventInfo(r.date, recordsByDate.get(r.date) || []);
        if (ev) return 6.5;
      }
      return 4;
    });
    const pointStyles = points.map((r) => {
      if (prefs.showEvents) {
        const ev = getDayEventInfo(r.date, recordsByDate.get(r.date) || []);
        if (ev) return "rectRot";
      }
      return "circle";
    });

    const datasets = [
      {
        label: `${m.label}${m.unit ? ` (${m.unit})` : ""}`,
        data: dailyValues,
        borderColor: m.color,
        backgroundColor: m.fill,
        tension: 0.22,
        fill: true,
        borderWidth: 2,
        pointRadius: pointRadii,
        pointHoverRadius: 7,
        pointBackgroundColor: pointColors,
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
        pointStyle: pointStyles
      }
    ];

    if (prefs.showMovingAvg) {
      datasets.push({
        label: "7日平均",
        data: maValues,
        borderColor: "#f59e0b",
        backgroundColor: "transparent",
        borderWidth: 2.5,
        borderDash: [6, 4],
        tension: 0.35,
        fill: false,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointBackgroundColor: "#f59e0b"
      });
    }

    const ctx = document.getElementById("anMainCanvas").getContext("2d");
    if (mainChart) mainChart.destroy();

    const yScale = m.key === "fatigue"
      ? { min: 0.7, max: 5.5, ticks: { stepSize: 1, callback: (v) => (v >= 1 && v <= 5 && Number.isInteger(v) ? v : "") } }
      : { beginAtZero: false, grace: "14%" };

    mainChart = new window.Chart(ctx, {
      type: "line",
      data: { labels, datasets },
      plugins: [createEventMarkerPlugin(pointDates, recordsByDate)],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        layout: { padding: { top: 10 } },
        plugins: {
          legend: {
            display: true,
            position: "bottom",
            labels: { boxWidth: 14, font: { size: 11 } }
          },
          tooltip: {
            callbacks: {
              title(items) {
                if (!items.length) return "";
                const i = items[0].dataIndex;
                const r = points[i];
                if (!r) return items[0].label;
                return `${r.date.replace(/-/g, "/")}${r.timing ? `（${r.timing}）` : ""}`;
              },
              afterBody(items) {
                if (!items.length) return [];
                const i = items[0].dataIndex;
                const r = points[i];
                if (!r) return [];
                const lines = [];
                const ev = getDayEventInfo(r.date, recordsByDate.get(r.date) || []);
                if (ev) lines.push(`${ev.meta.icon} ${ev.title}`);
                if (Array.isArray(r.menuTags) && r.menuTags.length) {
                  lines.push(`メニュー: ${r.menuTags.join("・")}`);
                }
                if (r.menu) {
                  const s = r.menu.length > 26 ? r.menu.slice(0, 26) + "…" : r.menu;
                  lines.push(`補足: ${s}`);
                }
                if (r.note) {
                  const s = r.note.length > 26 ? r.note.slice(0, 26) + "…" : r.note;
                  lines.push(`メモ: ${s}`);
                }
                return lines;
              }
            }
          }
        },
        scales: {
          x: {
            ticks: { maxRotation: 45, minRotation: 0, autoSkip: true, maxTicksLimit: 8, font: { size: 10 } }
          },
          y: yScale
        }
      }
    });

    renderEventList();
  }

  function renderEventList() {
    const listEl = document.getElementById("anEventList");
    const keys = Object.keys(eventsMap).sort().reverse();
    if (keys.length === 0) {
      listEl.innerHTML = `<div style="font-size:0.74rem;color:#64748b;">手動で追加した大会・メモはまだありません。</div>`;
      return;
    }
    listEl.innerHTML = keys.slice(0, 12).map((d) => {
      const ev = eventsMap[d];
      const meta = EVENT_META[ev.type] || EVENT_META.memo;
      return `
        <div class="an-event-item">
          <div class="an-event-item-text">
            <span class="an-badge" style="background:${meta.color};">${meta.icon} ${meta.label}</span>
            <strong>${esc(d)}</strong>
            <span>${esc(ev.title)}</span>
          </div>
          <button type="button" class="an-btn an-btn-light js-del-ev" data-date="${esc(d)}" style="padding:4px 8px;font-size:0.72rem;">削除</button>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".js-del-ev").forEach((btn) => {
      btn.addEventListener("click", () => {
        delete eventsMap[btn.dataset.date];
        saveEvents();
        refreshAnalytics();
        notify("メモを削除しました");
      });
    });
  }

  function destroyCompareCharts() {
    if (cmpChartA) { cmpChartA.destroy(); cmpChartA = null; }
    if (cmpChartB) { cmpChartB.destroy(); cmpChartB = null; }
    if (cmpOverlayChart) { cmpOverlayChart.destroy(); cmpOverlayChart = null; }
  }

  function renderCompareCharts() {
    if (typeof window.Chart === "undefined") return;
    destroyCompareCharts();

    const area = document.getElementById("anCompareArea");
    const all = getAllRecords();
    const filtered = filterByPeriod(all);
    const recordsByDate = groupRecordsByDate(all);

    const mA = metricInfo(prefs.cmpA);
    const mB = metricInfo(prefs.cmpB);
    const mapA = buildDailyAverageMap(filtered, mA.key);
    const mapB = buildDailyAverageMap(filtered, mB.key);

    const dateSet = new Set([...mapA.keys(), ...mapB.keys()]);
    const dates = Array.from(dateSet).sort();

    if (dates.length === 0) {
      area.innerHTML = `<div class="an-empty-inline">比較できるデータがこの期間にありません。</div>`;
      return;
    }

    const labels = dates.map((d) => shortDateLabel(d));
    const valsA = dates.map((d) => (mapA.has(d) ? Math.round(mapA.get(d) * 100) / 100 : null));
    const valsB = dates.map((d) => (mapB.has(d) ? Math.round(mapB.get(d) * 100) / 100 : null));
    const markerPlugin = createEventMarkerPlugin(dates, recordsByDate);

    function yCfg(m, pos) {
      if (m.key === "fatigue") {
        return {
          position: pos || "left",
          min: 0.7,
          max: 5.5,
          ticks: { stepSize: 1, callback: (v) => (v >= 1 && v <= 5 && Number.isInteger(v) ? v : ""), font: { size: 10 } },
          grid: pos === "right" ? { drawOnChartArea: false } : {}
        };
      }
      return {
        position: pos || "left",
        beginAtZero: false,
        grace: "14%",
        ticks: { font: { size: 10 } },
        grid: pos === "right" ? { drawOnChartArea: false } : {}
      };
    }

    if (prefs.cmpMode === "stack") {
      area.innerHTML = `
        <div class="an-compare-stack">
          <div class="an-chart-wrap-sm"><canvas id="anCmpCanvasA"></canvas></div>
          <div class="an-chart-wrap-sm"><canvas id="anCmpCanvasB"></canvas></div>
        </div>
      `;

      const commonOpts = (m) => ({
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        layout: { padding: { top: 8 } },
        plugins: {
          legend: { display: true, position: "top", align: "start", labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              title: (items) => (items.length ? dates[items[0].dataIndex].replace(/-/g, "/") : "")
            }
          }
        },
        scales: {
          x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, font: { size: 10 } } },
          y: yCfg(m, "left")
        }
      });

      cmpChartA = new window.Chart(document.getElementById("anCmpCanvasA").getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [{
            label: `${mA.label}${mA.unit ? ` (${mA.unit})` : ""}`,
            data: valsA,
            borderColor: mA.color,
            backgroundColor: mA.fill,
            tension: 0.25,
            fill: true,
            spanGaps: true,
            pointRadius: 3.5,
            borderWidth: 2
          }]
        },
        plugins: [markerPlugin],
        options: commonOpts(mA)
      });

      cmpChartB = new window.Chart(document.getElementById("anCmpCanvasB").getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [{
            label: `${mB.label}${mB.unit ? ` (${mB.unit})` : ""}`,
            data: valsB,
            borderColor: mB.color,
            backgroundColor: mB.fill,
            tension: 0.25,
            fill: true,
            spanGaps: true,
            pointRadius: 3.5,
            borderWidth: 2
          }]
        },
        plugins: [markerPlugin],
        options: commonOpts(mB)
      });
    } else {
      area.innerHTML = `<div class="an-chart-wrap"><canvas id="anCmpOverlayCanvas"></canvas></div>`;
      const colorB = mA.key === mB.key ? "#ea580c" : mB.color;
      cmpOverlayChart = new window.Chart(document.getElementById("anCmpOverlayCanvas").getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: `${mA.label}${mA.unit ? ` (${mA.unit})` : ""}`,
              data: valsA,
              borderColor: mA.color,
              backgroundColor: "transparent",
              yAxisID: "y",
              tension: 0.25,
              spanGaps: true,
              pointRadius: 3.5,
              borderWidth: 2.2
            },
            {
              label: `${mB.label}${mB.unit ? ` (${mB.unit})` : ""}`,
              data: valsB,
              borderColor: colorB,
              backgroundColor: "transparent",
              borderDash: [5, 3],
              yAxisID: "y1",
              tension: 0.25,
              spanGaps: true,
              pointRadius: 3.5,
              borderWidth: 2.2
            }
          ]
        },
        plugins: [markerPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          layout: { padding: { top: 10 } },
          plugins: {
            legend: { display: true, position: "bottom", labels: { boxWidth: 14, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                title: (items) => (items.length ? dates[items[0].dataIndex].replace(/-/g, "/") : "")
              }
            }
          },
          scales: {
            x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7, font: { size: 10 } } },
            y: yCfg(mA, "left"),
            y1: yCfg(mB, "right")
          }
        }
      });
    }
  }

  function classifyDayStatus(recordsOnDate, ev) {
    if (ev && ev.type === "match") return "match";
    const allTags = [];
    recordsOnDate.forEach((r) => {
      if (Array.isArray(r.menuTags)) allTags.push(...r.menuTags);
    });
    if (allTags.includes("試合")) return "match";
    const hasNonRestPractice = allTags.some((t) => t !== "休養");
    if (hasNonRestPractice) return "practice";
    if (allTags.includes("休養") || (ev && ev.type === "rest")) return "rest";
    if (recordsOnDate.length > 0) return "logonly";
    return "none";
  }

  function renderCalendar() {
    const all = getAllRecords();
    const recordsByDate = groupRecordsByDate(all);
    const today = todayYMD();

    document.getElementById("anCalMonthLabel").textContent = `${calYear}年${calMonth + 1}月`;

    const firstDay = new Date(calYear, calMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

    let countRecord = 0;
    let countPractice = 0;
    let countMatch = 0;
    let countRest = 0;

    const cellsHtml = [];

    // 前月の埋め草
    for (let i = 0; i < startWeekday; i++) {
      cellsHtml.push(`<div class="an-cal-cell other-month"></div>`);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(calYear, calMonth, day);
      const ymd = formatYMD(dateObj);
      const weekday = dateObj.getDay();
      const dayRecs = recordsByDate.get(ymd) || [];
      const ev = getDayEventInfo(ymd, dayRecs);
      const status = classifyDayStatus(dayRecs, ev);

      if (dayRecs.length > 0) countRecord += 1;
      if (status === "practice" || status === "match") countPractice += 1;
      if (status === "match") countMatch += 1;
      if (status === "rest") countRest += 1;

      const classes = ["an-cal-cell"];
      if (weekday === 0) classes.push("sun");
      if (weekday === 6) classes.push("sat");
      if (status !== "none") classes.push(`status-${status}`);
      if (ymd === today) classes.push("is-today");
      if (ymd === selectedCalDate) classes.push("is-selected");

      const dots = [];
      if (dayRecs.length > 0) {
        const dotColor =
          status === "match" ? "#d97706" :
          status === "practice" ? "#2563eb" :
          status === "rest" ? "#16a34a" : "#64748b";
        dots.push(`<span class="an-cal-dot" style="background:${dotColor};"></span>`);
      }
      const maxFatigue = dayRecs.reduce((acc, r) => {
        const f = toValidNum(r.fatigue);
        return f !== null && f > acc ? f : acc;
      }, 0);
      if (maxFatigue >= 4) {
        dots.push(`<span class="an-cal-dot" style="background:${FATIGUE_COLORS[maxFatigue] || "#ea580c"};"></span>`);
      }

      const evMark = ev ? `<span class="an-cal-ev-mark" aria-hidden="true">${ev.meta.icon}</span>` : "";

      cellsHtml.push(`
        <button type="button" class="${classes.join(" ")}" data-date="${ymd}" aria-label="${ymd}">
          ${evMark}
          <span class="an-cal-daynum">${day}</span>
          <span class="an-cal-dots">${dots.join("")}</span>
        </button>
      `);
    }

    document.getElementById("anCalStats").innerHTML = `
      <div class="an-cal-stat"><div class="an-cal-stat-num">${countRecord}</div><div class="an-cal-stat-lbl">記録日数</div></div>
      <div class="an-cal-stat"><div class="an-cal-stat-num" style="color:#1d4ed8;">${countPractice}</div><div class="an-cal-stat-lbl">練習(試合含)</div></div>
      <div class="an-cal-stat"><div class="an-cal-stat-num" style="color:#b45309;">${countMatch}</div><div class="an-cal-stat-lbl">試合</div></div>
      <div class="an-cal-stat"><div class="an-cal-stat-num" style="color:#15803d;">${countRest}</div><div class="an-cal-stat-lbl">休養</div></div>
    `;

    const grid = document.getElementById("anCalGrid");
    grid.innerHTML = cellsHtml.join("");
    grid.querySelectorAll("button.an-cal-cell").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCalDate = btn.dataset.date;
        renderCalendar();
      });
    });

    renderDayDetail(selectedCalDate, recordsByDate.get(selectedCalDate) || []);
  }

  function jumpToAddDate(ymd) {
    const cancelBtn = document.getElementById("cancelEditBtn");
    const editBanner = document.getElementById("editBanner");
    if (cancelBtn && editBanner && editBanner.classList.contains("show")) {
      cancelBtn.click();
    }
    const dateInput = document.getElementById("date");
    if (dateInput) {
      dateInput.value = ymd;
      dateInput.dispatchEvent(new Event("change"));
    }
    const card = document.getElementById("formCard") || document.getElementById("recordForm")?.closest(".card");
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    notify(`${ymd} の入力欄に切り替えました`);
  }

  function renderDayDetail(ymd, dayRecs) {
    const detail = document.getElementById("anDayDetail");
    const dt = parseYMD(ymd);
    const titleText = dt
      ? `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日（${WEEKDAYS_JP[dt.getDay()]}）`
      : ymd;
    const manualEv = eventsMap[ymd] || null;
    const ev = getDayEventInfo(ymd, dayRecs);

    const recsHtml = dayRecs.length === 0
      ? `<div class="an-day-entry" style="text-align:center;color:#64748b;">
           この日の体組成・練習記録はまだありません。<br>
           <button type="button" class="an-link-btn" id="anAddOnDayBtn">この日に記録を追加</button>
         </div>`
      : dayRecs.map((r) => {
          const metricsLine = AN_METRICS
            .filter((m) => m.key !== "fatigue" && toValidNum(r[m.key]) !== null)
            .map((m) => `<span><strong>${m.label}:</strong> ${r[m.key]}${m.unit}</span>`)
            .join(" / ");
          const timingBadge = r.timing ? `<span class="an-tag an-tag-timing">${esc(r.timing)}</span>` : "";
          const fatigueBadge = r.fatigue
            ? `<span class="an-badge" style="background:${FATIGUE_COLORS[r.fatigue] || "#64748b"};">疲労 ${r.fatigue}/5</span>`
            : "";
          const menuTags = Array.isArray(r.menuTags)
            ? r.menuTags.map((t) => `<span class="an-tag an-tag-menu">${esc(t)}</span>`).join("")
            : "";
          const soreTags = Array.isArray(r.soreness)
            ? r.soreness.map((t) => `<span class="an-tag ${t === NONE_SORENESS ? "an-tag-ok" : "an-tag-sore"}">${esc(t)}</span>`).join("")
            : "";
          const editBtn = typeof window.startEdit === "function"
            ? `<button type="button" class="an-btn an-btn-light js-cal-edit" data-id="${esc(r.id)}" style="padding:4px 8px;font-size:0.72rem;">編集</button>`
            : "";

          return `
            <div class="an-day-entry">
              <div class="an-day-entry-head">
                <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
                  ${timingBadge}${fatigueBadge}
                  ${!timingBadge && !fatigueBadge ? `<span class="an-tag">記録</span>` : ""}
                </div>
                ${editBtn}
              </div>
              <div>${metricsLine || "数値なし"}</div>
              ${soreTags ? `<div class="an-day-tags">${soreTags}</div>` : ""}
              ${menuTags ? `<div class="an-day-tags">${menuTags}</div>` : ""}
              ${r.menu ? `<div style="margin-top:4px;color:#334155;"><strong>補足:</strong> ${esc(r.menu)}</div>` : ""}
              ${r.note ? `<div style="margin-top:2px;color:#334155;"><strong>メモ:</strong> ${esc(r.note)}</div>` : ""}
            </div>
          `;
        }).join("");

    const evTypeVal = manualEv ? manualEv.type : (ev ? ev.type : "match");
    const evTitleVal = manualEv ? manualEv.title : "";

    detail.innerHTML = `
      <div class="an-day-detail-head">
        <span class="an-day-detail-title">${esc(titleText)}</span>
        ${dayRecs.length > 0 ? `<button type="button" class="an-btn an-btn-light" id="anAddAnotherBtn" style="padding:4px 9px;font-size:0.72rem;">＋ この日に追加</button>` : ""}
      </div>
      ${recsHtml}
      <div class="an-day-event-box">
        <div class="an-day-event-box-title">
          📌 大会・練習日メモ（グラフにもマークが表示されます）
        </div>
        <div class="an-event-form-grid">
          <select id="anDayEvType" class="an-input">
            <option value="match"${evTypeVal === "match" ? " selected" : ""}>🏆 試合・大会</option>
            <option value="hard"${evTypeVal === "hard" ? " selected" : ""}>🔥 ハード練習</option>
            <option value="rest"${evTypeVal === "rest" ? " selected" : ""}>🌿 休養・調整</option>
            <option value="memo"${evTypeVal === "memo" ? " selected" : ""}>★ その他メモ</option>
          </select>
          <input type="text" id="anDayEvTitle" class="an-input" placeholder="例：地区大会、強化練習" value="${esc(evTitleVal)}" maxlength="40" />
        </div>
        <div class="an-day-event-actions">
          <button type="button" class="an-btn" id="anDayEvSaveBtn" style="font-size:0.76rem;padding:6px 12px;">この日のメモを保存</button>
          ${manualEv ? `<button type="button" class="an-btn an-btn-danger" id="anDayEvDelBtn" style="font-size:0.76rem;padding:6px 10px;">削除</button>` : ""}
        </div>
      </div>
    `;

    const addBtn = document.getElementById("anAddOnDayBtn") || document.getElementById("anAddAnotherBtn");
    if (addBtn) {
      addBtn.addEventListener("click", () => jumpToAddDate(ymd));
    }

    detail.querySelectorAll(".js-cal-edit").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (typeof window.startEdit === "function") {
          window.startEdit(btn.dataset.id);
        }
      });
    });

    document.getElementById("anDayEvSaveBtn").addEventListener("click", () => {
      const t = document.getElementById("anDayEvType").value;
      const ttl = document.getElementById("anDayEvTitle").value.trim();
      eventsMap[ymd] = {
        type: t,
        title: ttl || EVENT_META[t].label
      };
      saveEvents();
      refreshAnalytics();
      notify("メモを保存しました");
    });

    const delBtn = document.getElementById("anDayEvDelBtn");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        delete eventsMap[ymd];
        saveEvents();
        refreshAnalytics();
        notify("メモを削除しました");
      });
    }
  }

  function refreshAnalytics() {
    syncControlVisuals();
    renderSummary();
    renderMainChart();
    renderCompareCharts();
    renderCalendar();
  }

  // index.html 側の renderAll() に自動で連動
  if (typeof window.renderAll === "function") {
    const origRenderAll = window.renderAll;
    window.renderAll = function () {
      const res = origRenderAll.apply(this, arguments);
      refreshAnalytics();
      return res;
    };
  }

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) refreshAnalytics();
    if (e.key === EVENTS_KEY) {
      eventsMap = loadJson(EVENTS_KEY, {});
      refreshAnalytics();
    }
  });

  // 外部からも呼び出せるように公開
  window.AnalyticsModule = { refresh: refreshAnalytics };

  // 初回描画
  refreshAnalytics();
})();

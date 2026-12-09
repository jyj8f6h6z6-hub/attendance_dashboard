(() => {
  'use strict';

  const STATUS = {
    WEEKLY: '週週聚會',
    REGULAR: '常聚會',
    OCCASIONAL: '偶聚會',
    SPORADIC: '零星聚會',
    INACTIVE: '近期未聚會'
  };

  const STATUS_ORDER = [
    STATUS.WEEKLY,
    STATUS.REGULAR,
    STATUS.OCCASIONAL,
    STATUS.SPORADIC,
    STATUS.INACTIVE
  ];

  const STATUS_CLASS = {
    [STATUS.WEEKLY]: 'weekly',
    [STATUS.REGULAR]: 'regular',
    [STATUS.OCCASIONAL]: 'occasional',
    [STATUS.SPORADIC]: 'sporadic',
    [STATUS.INACTIVE]: 'inactive'
  };

  const MS_WEEK =
    7 * 24 * 60 * 60 * 1000;


  /* 本機保存：資料只留在目前瀏覽器，不會上傳。 */
  const LOCAL_DB_NAME = 'attendance-dashboard-local-v1';
  const LOCAL_DB_STORE = 'files';
  const LOCAL_SETTINGS_KEY = 'attendance-dashboard-settings-v1';
  const LOCAL_VIEW_MODE_KEY = 'attendance-dashboard-view-mode-v1';
  let restoringLocalData = false;

  // 目前載入資料的原始列資料；管理者用來產生網站加密資料檔（data-vault.js）。
  const sourceRows = { attendance: null, fromExcel: false };
  let settingsSaveTimer = null;

  // v1.2.0：只有分析範圍（資料、統計名單、分析篩選大區／小區）改變時，才重算牧養分析圖與羣組季度比較。
  let analysisDataVersion = 0;
  let lastAnalysisBaseKey = '';

  function openLocalDb() { return new Promise((resolve,reject)=>{ const r=indexedDB.open(LOCAL_DB_NAME,1); r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains(LOCAL_DB_STORE))db.createObjectStore(LOCAL_DB_STORE);}; r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error); }); }
  async function putLocalFile(key,value){const db=await openLocalDb();await new Promise((resolve,reject)=>{const tx=db.transaction(LOCAL_DB_STORE,'readwrite');tx.objectStore(LOCAL_DB_STORE).put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();}
  async function getLocalFile(key){const db=await openLocalDb();const value=await new Promise((resolve,reject)=>{const tx=db.transaction(LOCAL_DB_STORE,'readonly');const r=tx.objectStore(LOCAL_DB_STORE).get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);});db.close();return value;}
  // v1.9.0 起不再使用受浸報表：刪除以前存在瀏覽器裡的那份
  async function deleteLocalFile(key){const db=await openLocalDb();await new Promise((resolve,reject)=>{const tx=db.transaction(LOCAL_DB_STORE,'readwrite');tx.objectStore(LOCAL_DB_STORE).delete(key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();}
  async function clearLocalFiles(){const db=await openLocalDb();await new Promise((resolve,reject)=>{const tx=db.transaction(LOCAL_DB_STORE,'readwrite');tx.objectStore(LOCAL_DB_STORE).clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();}

  const state = {
    fileName: '',
    rows: [],
    dateColumns: [],
    people: [],
    windowWeeks: 12,
    indexes: {},
    recentCols: [],

    selectedGroups: new Set(),
    selectedStatuses: new Set(),

    /* 分析篩選：小區可複選；空集合代表全部小區 */
    selectedAnalysisSmallDistricts: new Set(),

    /* 季度比較：空白時由實際資料自動帶入「前一季 → 最新季」 */
    quarterFromKey: '',
    quarterToKey: '',

    /*
     * 人員明細區域複選篩選
     * 只影響人員明細，不影響牧養分析圖。
     */
    selectedPeopleDistricts: new Set(),
    selectedPeopleSmallDistricts: new Set(),
    // 「排」篩選：選了小區後才出現；key＝小區 key＋'::'＋排名稱（空白＝未分排）。
    selectedPeopleRanks: new Set(),

    /*
     * 圖表點擊連動
     */
    chartType: '',
    chartGroup: '',
    chartDistrict: ''
  };


  const $ =
    id =>
      document.getElementById(id);


  const els = {
    fileInput: $('fileInput'),
    fileName: $('fileName'),
    error: $('errorMessage'),
    dashboard: $('dashboard'),
    clearBtn: $('clearBtn'),

    summaryCards: $('summaryCards'),

    trendDistrictFilter:
      $('trendDistrictFilter'),

    trendSmallDistrictFilter:
      $('trendSmallDistrictFilter'),

    trendDistrictButtons:
      $('trendDistrictButtons'),

    trendSmallDistrictButtons:
      $('trendSmallDistrictButtons'),

    trendSmallDistrictGroup:
      $('trendSmallDistrictGroup'),

    trendScopeLabel:
      $('trendScopeLabel'),

    trendLatestCount:
      $('trendLatestCount'),

    trendAverageCount:
      $('trendAverageCount'),

    trendChangeText:
      $('trendChangeText'),

    quarterFromSelect:
      $('quarterFromSelect'),

    quarterToSelect:
      $('quarterToSelect'),

    trendFromQuarterLabel:
      $('trendFromQuarterLabel'),

    trendToQuarterLabel:
      $('trendToQuarterLabel'),

    currentAgeQuarterLabel:
      $('currentAgeQuarterLabel'),

    trendChart:
      $('trendChart'),



    currentAgePyramid:
      $('currentAgePyramid'),

    currentAgeStructureMeta:
      $('currentAgeStructureMeta'),

    overallBar: $('overallBar'),
    overallLegend: $('overallLegend'),

    districtBody:
      document.querySelector(
        '#districtTable tbody'
      ),

    searchInput: $('searchInput'),
    analysisDistrictButtons: $('analysisDistrictButtons'),
    analysisSmallDistrictButtons: $('analysisSmallDistrictButtons'),
    analysisSmallDistrictRow: $('analysisSmallDistrictRow'),
    districtFilter: $('districtFilter'),
    smallDistrictFilter:
      $('smallDistrictFilter'),

    totalAttendanceFilter:
      $('totalAttendanceFilter'),

    absenceWeeksFilter:
      $('absenceWeeksFilter'),

    populationOriginalCount:
      $('populationOriginalCount'),

    populationActiveCount:
      $('populationActiveCount'),

    populationExcludedCount:
      $('populationExcludedCount'),


    groupMultiSelect:
      $('groupMultiSelect'),

    groupFilterSummary:
      $('groupFilterSummary'),

    groupFilterOptions:
      $('groupFilterOptions'),

    clearGroupFilter:
      $('clearGroupFilter'),

    closeGroupFilter:
      $('closeGroupFilter'),

    statusMultiSelect:
      $('statusMultiSelect'),

    statusFilterSummary:
      $('statusFilterSummary'),

    statusFilterOptions:
      $('statusFilterOptions'),

    clearStatusFilter:
      $('clearStatusFilter'),

    closeStatusFilter:
      $('closeStatusFilter'),

    resultCount:
      $('resultCount'),

    peopleBody:
      document.querySelector(
        '#peopleTable tbody'
      ),

    peopleDistrictSummary:
      $('peopleDistrictSummary'),

    peopleDistrictOptions:
      $('peopleDistrictOptions'),

    peopleSmallDistrictMultiSelect:
      $('peopleSmallDistrictMultiSelect'),

    peopleSmallDistrictSummary:
      $('peopleSmallDistrictSummary'),

    peopleSmallDistrictOptions:
      $('peopleSmallDistrictOptions'),

    peopleRankMultiSelect:
      $('peopleRankMultiSelect'),

    peopleRankOptions:
      $('peopleRankOptions'),

    chartFilterIndicator:
      $('chartFilterIndicator'),

    chartFilterText:
      $('chartFilterText'),

    clearChartFilter:
      $('clearChartFilter'),

    peoplePanel:
      $('peoplePanel')
  };


  function excelDateToDate(value) {

    if (
      value instanceof Date &&
      !Number.isNaN(
        value.getTime()
      )
    ) {
      return startOfDay(value);
    }


    if (
      typeof value === 'number'
    ) {

      const parts =
        XLSX.SSF.parse_date_code(
          value
        );

      if (!parts) {
        return null;
      }

      return new Date(
        parts.y,
        parts.m - 1,
        parts.d
      );
    }


    if (
      typeof value === 'string'
    ) {

      const s =
        value.trim();

      if (!s) {
        return null;
      }


      let m =
        s.match(
          /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/
        );

      if (m) {
        return new Date(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3])
        );
      }


      m =
        s.match(
          /^(\d{4})[-\/.](\d{1,2})$/
        );

      if (m) {
        return new Date(
          Number(m[1]),
          Number(m[2]) - 1,
          1
        );
      }
    }


    return null;
  }


  function startOfDay(d) {

    return new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate()
    );
  }


  /*
   * 新版點名系統的每週日期欄位以「週一」代表該週，
   * 但本系統分析的是主日聚會，因此遇到週一時自動 +6 天，
   * 換算成同一週的主日。
   *
   * 舊版報表本來就是週日日期，因此保持不變。
   */
  function normalizeAttendanceDateToSunday(d) {

    if (!d) {
      return null;
    }

    const normalized =
      startOfDay(d);

    // JavaScript：0 = 週日，1 = 週一
    if (normalized.getDay() === 1) {
      normalized.setDate(
        normalized.getDate() + 6
      );
    }

    return normalized;
  }


  function isAttendance(value) {

    if (
      typeof value === 'number'
    ) {
      return value > 0;
    }


    if (
      typeof value === 'boolean'
    ) {
      return value;
    }


    if (
      typeof value === 'string'
    ) {

      const s =
        value
          .trim()
          .toLowerCase();

      return [
        '1',
        'v',
        '✓',
        '✔',
        'true',
        '有',
        '出席'
      ].includes(s);
    }


    return false;
  }


  function fmtDate(d) {

    return d
      ? `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
      : '—';
  }


  /*
   * 讀取點名報表：Excel → 列資料（rows）。
   * 分析本身在 analyzeAttendanceRows，網站加密資料檔也走同一段分析，確保結果一致。
   */
  function analyzeWorkbook(
    arrayBuffer,
    fileName
  ) {
    const rows = readAttendanceRows(arrayBuffer);
    analyzeAttendanceRows(rows, fileName);
    sourceRows.attendance = { name: fileName, rows };
    sourceRows.fromExcel = true;
  }


  function readAttendanceRows(
    arrayBuffer
  ) {

    const workbook =
      XLSX.read(
        arrayBuffer,
        {
          type: 'array',
          cellDates: false,
          raw: true
        }
      );


    if (
      !workbook.SheetNames.length
    ) {
      throw new Error(
        '找不到工作表。'
      );
    }


    /*
     * 新版點名系統固定讀取「出席」工作表；
     * 舊版 export.xlsx 沒有此工作表時，維持讀第一張工作表。
     */
    const attendanceSheetName =
      workbook.SheetNames.includes('出席')
        ? '出席'
        : workbook.SheetNames[0];


    const sheet =
      workbook.Sheets[
        attendanceSheetName
      ];


    const rows =
      XLSX.utils.sheet_to_json(
        sheet,
        {
          header: 1,
          raw: true,
          defval: ''
        }
      );


    return rows;
  }


  function analyzeAttendanceRows(
    rows,
    fileName
  ) {

    if (
      !Array.isArray(rows) ||
      rows.length < 2
    ) {
      throw new Error(
        '出席工作表沒有足夠資料。'
      );
    }


    const header =
      rows[0].map(
        v =>
          String(
            v ?? ''
          ).trim()
      );


    const findHeaderIndex =
      names =>
        names
          .map(
            name =>
              header.indexOf(name)
          )
          .find(
            i => i >= 0
          ) ?? -1;


    const indexes = {
      district:
        findHeaderIndex(['大區']),
      smallDistrict:
        findHeaderIndex(['小區']),
      name:
        findHeaderIndex(['姓名']),
      group:
        findHeaderIndex(['羣組', '群組']),
      rank:
        findHeaderIndex(['排', '排組'])
    };


    const missing = [];

    if (indexes.district < 0) {
      missing.push('大區');
    }

    if (indexes.smallDistrict < 0) {
      missing.push('小區');
    }

    if (indexes.name < 0) {
      missing.push('姓名');
    }

    if (indexes.group < 0) {
      missing.push('羣組／群組');
    }


    if (
      missing.length
    ) {
      throw new Error(
        `缺少必要欄位：${missing.join('、')}`
      );
    }


    const today =
      new Date();


    today.setHours(
      23,
      59,
      59,
      999
    );


    const dateColumns = [];


    rows[0].forEach(
      (value, col) => {

        const rawDate =
          excelDateToDate(
            value
          );

        const d =
          normalizeAttendanceDateToSunday(
            rawDate
          );

        if (
          d &&
          d <= today
        ) {
          dateColumns.push({
            col,
            date: d
          });
        }
      }
    );


    dateColumns.sort(
      (a, b) =>
        a.date - b.date
    );


    if (
      !dateColumns.length
    ) {
      throw new Error(
        '找不到可辨識的聚會日期欄位。'
      );
    }


    state.fileName =
      fileName;

    state.rows =
      rows;

    state.dateColumns =
      dateColumns;


    state.indexes = {
      ...indexes
    };


    /*
     * 匯入新點名報表時，
     * 清除上一份圖表點擊與人員明細區域篩選狀態。
     */
    state.selectedPeopleDistricts =
      new Set();

    state.selectedPeopleSmallDistricts =
      new Set();

    state.selectedAnalysisSmallDistricts =
      new Set();

    state.chartType = '';
    state.chartGroup = '';
    state.chartDistrict = '';

    state.quarterFromKey = '';
    state.quarterToKey = '';

    updateChartFilterUI();


    recalculate();
  }


  function classify({
    attended,
    totalWeeks,
    weekly12Attendance,
    weekly12Weeks,
    weeksSinceLastAttendance
  }) {

    if (
      !totalWeeks ||
      weeksSinceLastAttendance === null ||
      weeksSinceLastAttendance > 8
    ) {
      return STATUS.INACTIVE;
    }


    if (
      weekly12Weeks >= 12 &&
      weekly12Attendance ===
        weekly12Weeks
    ) {
      return STATUS.WEEKLY;
    }


    const regularNeeded =
      Math.ceil(
        totalWeeks / 3
      );


    if (
      attended >=
        regularNeeded &&
      weeksSinceLastAttendance <= 3
    ) {
      return STATUS.REGULAR;
    }


    const occasionalNeeded =
      Math.ceil(
        totalWeeks / 4
      );


    if (
      attended >=
        occasionalNeeded &&
      weeksSinceLastAttendance <= 4
    ) {
      return STATUS.OCCASIONAL;
    }


    return STATUS.SPORADIC;
  }


  function recalculate() {

    analysisDataVersion++;

    if (
      !state.rows.length
    ) {
      return;
    }


    // 聚會情況固定以最近 12 週判定，不再提供切換。
    state.windowWeeks = 12;


    const recentCols =
      state.dateColumns.slice(
        -state.windowWeeks
      );


    state.recentCols =
      recentCols;


    const referenceDate =
      recentCols.length
        ? recentCols[
            recentCols.length - 1
          ].date
        : null;


    const { indexes } =
      state;


    const weekly12Cols =
      state.dateColumns.slice(-12);

    /*
     * v1.11.0：去年、前年第三季（9–12 月）平均。
     * 年份依資料最新一週的年份 Y：去年＝Y-1、前年＝Y-2。
     * 每人＝該期間出席週數 ÷ 該期間已匯入的週數（0～1）；沒有週次時為 null（顯示「—」）。
     */
    const latestYear =
      state.dateColumns.length
        ? state.dateColumns[state.dateColumns.length - 1].date.getFullYear()
        : null;
    const q3Columns = year =>
      year === null
        ? []
        : state.dateColumns.filter(
            item => item.date.getFullYear() === year && getCustomQuarter(item.date).quarter === 3
          );
    const q3LastCols = q3Columns(latestYear === null ? null : latestYear - 1);
    const q3PrevCols = q3Columns(latestYear === null ? null : latestYear - 2);
    state.q3Info = {
      last: { year: latestYear === null ? null : latestYear - 1, weeks: q3LastCols.length },
      prev: { year: latestYear === null ? null : latestYear - 2, weeks: q3PrevCols.length }
    };
    const q3Average = (row, cols) =>
      cols.length
        ? cols.reduce((sum, x) => sum + (isAttendance(row[x.col]) ? 1 : 0), 0) / cols.length
        : null;


    state.people =
      state.rows
        .slice(1)
        .map(
          (row, i) => {

            const name =
              String(
                row[
                  indexes.name
                ] ?? ''
              ).trim();


            if (!name) {
              return null;
            }


            const recentAttendance =
              recentCols.reduce(
                (sum, x) =>
                  sum +
                  (
                    isAttendance(
                      row[x.col]
                    )
                      ? 1
                      : 0
                  ),
                0
              );


            const weekly12Attendance =
              weekly12Cols.reduce(
                (sum, x) =>
                  sum +
                  (
                    isAttendance(
                      row[x.col]
                    )
                      ? 1
                      : 0
                  ),
                0
              );


            const attendedDates =
              state.dateColumns
                .filter(
                  x =>
                    isAttendance(
                      row[x.col]
                    )
                )
                .map(
                  x => x.date
                );


            const lastAttendanceDate =
              attendedDates.length
                ? attendedDates[
                    attendedDates.length - 1
                  ]
                : null;


            const weeksSinceLastAttendance =
              lastAttendanceDate &&
              referenceDate
                ? Math.floor(
                    (
                      referenceDate -
                      lastAttendanceDate
                    ) /
                    MS_WEEK
                  )
                : null;


            const totalAttendance =
              attendedDates.length;


            return {

              rowNumber:
                i + 2,

              district:
                String(
                  row[
                    indexes.district
                  ] ?? ''
                ).trim(),

              smallDistrict:
                String(
                  row[
                    indexes.smallDistrict
                  ] ?? ''
                ).trim(),

              name,

              rank: indexes.rank >= 0
                ? String(row[indexes.rank] ?? '').trim()
                : '',

              group:
                String(
                  row[
                    indexes.group
                  ] ?? ''
                ).trim(),

              recentAttendance,

              recentWeeks:
                recentCols.length,

              recentRate:
                recentCols.length
                  ? recentAttendance /
                    recentCols.length
                  : 0,

              totalAttendance,

              q3Last:
                q3Average(row, q3LastCols),

              q3Prev:
                q3Average(row, q3PrevCols),

              lastAttendanceDate,

              weeksSinceLastAttendance,

              weekly12Attendance,

              weekly12Weeks:
                weekly12Cols.length,

              status:
                classify({
                  attended:
                    recentAttendance,

                  totalWeeks:
                    recentCols.length,

                  weekly12Attendance,

                  weekly12Weeks:
                    weekly12Cols.length,

                  weeksSinceLastAttendance
                })
            };
          }
        )
        .filter(Boolean);


    renderAll();
  }


  function countStatuses(
    people
  ) {

    const counts =
      Object.fromEntries(
        STATUS_ORDER.map(
          s => [s, 0]
        )
      );


    people.forEach(
      p => {
        counts[p.status]++;
      }
    );


    return counts;
  }

  function renderAll() {



    renderPopulationScope();

    renderSummary();

    buildQuarterCompareControls();

    buildTrendFilters();

    renderTrend();

    renderOverall();

    renderDistricts();

    buildFilters();

    renderPeople();

    updateChartFilterUI();


    els.dashboard.classList.remove(
      'hidden'
    );


    els.clearBtn.disabled =
      false;
  }


  function renderSummary() {

    const people =
      getPopulationBase().people;

    const counts =
      countStatuses(
        people
      );


    const total =
      people.length || 1;


    const cards = [

      [
        '總人數',
        people.length,
        '統計名單'
      ],

      ...STATUS_ORDER.map(
        s => [
          s,
          counts[s],
          `${(
            counts[s] /
            total *
            100
          ).toFixed(1)}%`
        ]
      )
    ];


    els.summaryCards.innerHTML =
      cards
        .map(
          ([
            label,
            value,
            note
          ]) => `
            <div class="card">

              <span class="label">
                ${escapeHtml(label)}
              </span>

              <strong class="value">
                ${value}
              </strong>

              <span class="note">
                ${escapeHtml(note)}
              </span>

            </div>
          `
        )
        .join('');
  }


  /*
   * ========================================
   * 每週聚會人數趨勢
   * ========================================
   *
   * 趨勢圖使用「統計名單」為基準，不受下方一般分析篩選影響。
   * 大區空白 = 全會所；選大區但小區空白 = 該大區；
   * 大區 + 小區都有選 = 該小區。
   */

  function renderAreaButtons({
    container,
    items,
    selectedValue,
    allLabel,
    dataAttr,
    growthClassForValue = null
  }) {

    if (!container) {
      return;
    }

    const allSelected = !selectedValue;
    const allGrowthClass = growthClassForValue
      ? growthClassForValue('')
      : '';

    container.innerHTML = [
      `
        <button
          type="button"
          class="ios-filter-btn${allSelected ? ' is-selected' : ''}${allGrowthClass ? ` ${allGrowthClass}` : ''}"
          ${dataAttr}=""
        >
          <span class="ios-filter-dot" aria-hidden="true"></span>
          ${escapeHtml(allLabel)}
        </button>
      `,
      ...items.map(value => {
        const growthClass = growthClassForValue
          ? growthClassForValue(value)
          : '';

        return `
          <button
            type="button"
            class="ios-filter-btn${selectedValue === value ? ' is-selected' : ''}${growthClass ? ` ${growthClass}` : ''}"
            ${dataAttr}="${escapeAttr(value)}"
          >
            <span class="ios-filter-dot" aria-hidden="true"></span>
            ${escapeHtml(value)}
          </button>
        `;
      })
    ].join('');
  }


  /*
   * 自訂季別：1–4 月＝第一季、5–8 月＝第二季、9–12 月＝第三季。
   * 季平均採該季所有已匯入週次的實際聚會人數平均；
   * 最新季尚未結束時，使用目前已有的週次計算。
   */
  function getCustomQuarter(date) {
    const month = date.getMonth() + 1;

    return {
      year: date.getFullYear(),
      quarter: month <= 4 ? 1 : month <= 8 ? 2 : 3
    };
  }


  function getPreviousCustomQuarter(period) {
    return period.quarter > 1
      ? { year: period.year, quarter: period.quarter - 1 }
      : { year: period.year - 1, quarter: 3 };
  }


  function quarterKey(period) {
    return period
      ? `${period.year}Q${period.quarter}`
      : '';
  }


  function quarterLabel(period) {
    return quarterKey(period) || '—';
  }


  function parseQuarterKey(key) {
    const match = String(key || '').match(/^(\d{4})Q([123])$/);

    return match
      ? { year: Number(match[1]), quarter: Number(match[2]) }
      : null;
  }


  function quarterOrderValue(period) {
    return period ? period.year * 3 + period.quarter : -Infinity;
  }


  function getAvailableQuarterPeriods() {
    const seen = new Map();

    state.dateColumns.forEach(item => {
      const period = getCustomQuarter(item.date);
      seen.set(quarterKey(period), period);
    });

    return [...seen.values()].sort(
      (a, b) => quarterOrderValue(a) - quarterOrderValue(b)
    );
  }


  function getSelectedQuarterPeriods() {
    const available = getAvailableQuarterPeriods();

    if (!available.length) {
      return { from: null, to: null };
    }

    const availableKeys = new Set(available.map(quarterKey));
    let to = parseQuarterKey(state.quarterToKey);
    let from = parseQuarterKey(state.quarterFromKey);

    if (!to || !availableKeys.has(quarterKey(to))) {
      to = available[available.length - 1];
    }

    if (!from || !availableKeys.has(quarterKey(from)) || quarterOrderValue(from) >= quarterOrderValue(to)) {
      const actualPrevious = getPreviousCustomQuarter(to);
      from = available.find(period => quarterKey(period) === quarterKey(actualPrevious)) ||
        [...available].reverse().find(period => quarterOrderValue(period) < quarterOrderValue(to)) ||
        null;
    }

    return { from, to };
  }


  function buildQuarterCompareControls() {
    const available = getAvailableQuarterPeriods();

    if (!available.length) {
      return;
    }

    const selected = getSelectedQuarterPeriods();
    state.quarterFromKey = quarterKey(selected.from);
    state.quarterToKey = quarterKey(selected.to);

    if (els.quarterFromSelect) {
      const validFrom = available.filter(period =>
        selected.to && quarterOrderValue(period) < quarterOrderValue(selected.to)
      );

      els.quarterFromSelect.innerHTML = validFrom.map(period =>
        `<option value="${escapeAttr(quarterKey(period))}">${escapeHtml(quarterLabel(period))}</option>`
      ).join('');
      els.quarterFromSelect.value = state.quarterFromKey;
      els.quarterFromSelect.disabled = validFrom.length === 0;
    }

    if (els.quarterToSelect) {
      const from = parseQuarterKey(state.quarterFromKey);
      const validTo = available.filter(period =>
        !from || quarterOrderValue(period) > quarterOrderValue(from)
      );

      els.quarterToSelect.innerHTML = validTo.map(period =>
        `<option value="${escapeAttr(quarterKey(period))}">${escapeHtml(quarterLabel(period))}</option>`
      ).join('');

      if (!validTo.some(period => quarterKey(period) === state.quarterToKey)) {
        state.quarterToKey = validTo.length
          ? quarterKey(validTo[validTo.length - 1])
          : '';
      }

      els.quarterToSelect.value = state.quarterToKey;
      els.quarterToSelect.disabled = validTo.length === 0;
    }

    updateQuarterCompareLabels();
  }


  function updateQuarterCompareLabels() {
    const { from, to } = getSelectedQuarterPeriods();
    const fromLabel = quarterLabel(from);
    const toLabel = quarterLabel(to);

    if (els.trendFromQuarterLabel) els.trendFromQuarterLabel.textContent = fromLabel;
    if (els.trendToQuarterLabel) els.trendToQuarterLabel.textContent = toLabel;
    if (els.currentAgeQuarterLabel) els.currentAgeQuarterLabel.textContent = toLabel;
  }


  function sameCustomQuarter(date, period) {
    const current = getCustomQuarter(date);

    return current.year === period.year &&
      current.quarter === period.quarter;
  }


  function getWeeklyAttendancePoints(people) {
    return state.dateColumns.map(dateColumn => {
      const count = people.reduce(
        (sum, person) => {
          const row = state.rows[person.rowNumber - 1];

          return sum + (
            row && isAttendance(row[dateColumn.col])
              ? 1
              : 0
          );
        },
        0
      );

      return {
        date: dateColumn.date,
        count
      };
    });
  }


  function getQuarterComparison(people) {
    if (!state.dateColumns.length) {
      return {
        latest: null,
        previous: null,
        diff: null
      };
    }

    const { from: previousPeriod, to: latestPeriod } =
      getSelectedQuarterPeriods();

    if (!previousPeriod || !latestPeriod) {
      return {
        latest: null,
        previous: null,
        diff: null,
        latestPeriod,
        previousPeriod
      };
    }

    const weeklyPoints = getWeeklyAttendancePoints(people);

    const averageFor = period => {
      const points = weeklyPoints.filter(
        point => sameCustomQuarter(point.date, period)
      );

      if (!points.length) {
        return null;
      }

      return points.reduce(
        (sum, point) => sum + point.count,
        0
      ) / points.length;
    };

    const latest = averageFor(latestPeriod);
    const previous = averageFor(previousPeriod);

    return {
      latest,
      previous,
      diff:
        latest === null || previous === null
          ? null
          : latest - previous,
      latestPeriod,
      previousPeriod
    };
  }


  function quarterGrowthClass(people) {
    const { diff } = getQuarterComparison(people);

    if (diff === null) {
      return 'trend-growth-neutral';
    }

    if (diff > 0.049) {
      return 'trend-growth-up';
    }

    if (diff < -0.049) {
      return 'trend-growth-down';
    }

    return 'trend-growth-flat';
  }


  function buildTrendFilters() {

    if (
      !els.trendDistrictFilter ||
      !els.trendSmallDistrictFilter ||
      !els.trendDistrictButtons
    ) {
      return;
    }

    const basePeople =
      getPopulationBase().people;

    const districts =
      unique(
        basePeople
          .map(p => p.district)
          .filter(Boolean)
      ).sort(
        (a, b) =>
          a.localeCompare(
            b,
            'zh-Hant',
            { numeric: true }
          )
      );

    const previousDistrict =
      els.trendDistrictFilter.value;

    if (
      previousDistrict &&
      !districts.includes(previousDistrict)
    ) {
      els.trendDistrictFilter.value = '';
      els.trendSmallDistrictFilter.value = '';
    }

    renderAreaButtons({
      container: els.trendDistrictButtons,
      items: districts,
      selectedValue: els.trendDistrictFilter.value,
      allLabel: '全會所',
      dataAttr: 'data-trend-district',
      growthClassForValue: value =>
        quarterGrowthClass(
          value
            ? basePeople.filter(person => person.district === value)
            : basePeople
        )
    });

    updateTrendSmallDistrictOptions();
  }


  function updateTrendSmallDistrictOptions() {

    if (
      !els.trendDistrictFilter ||
      !els.trendSmallDistrictFilter ||
      !els.trendSmallDistrictButtons
    ) {
      return;
    }

    const district =
      els.trendDistrictFilter.value;

    if (!district) {
      els.trendSmallDistrictFilter.value = '';

      if (els.trendSmallDistrictGroup) {
        els.trendSmallDistrictGroup.classList.add('hidden');
      }

      els.trendSmallDistrictButtons.innerHTML = '';
      return;
    }

    const smallDistricts =
      unique(
        getPopulationBase().people
          .filter(
            p =>
              p.district === district
          )
          .map(
            p => p.smallDistrict
          )
          .filter(Boolean)
      ).sort(
        (a, b) =>
          a.localeCompare(
            b,
            'zh-Hant',
            { numeric: true }
          )
      );

    if (
      els.trendSmallDistrictFilter.value &&
      !smallDistricts.includes(
        els.trendSmallDistrictFilter.value
      )
    ) {
      els.trendSmallDistrictFilter.value = '';
    }

    if (els.trendSmallDistrictGroup) {
      els.trendSmallDistrictGroup.classList.remove('hidden');
    }

    const districtPeople =
      getPopulationBase().people.filter(
        person => person.district === district
      );

    renderAreaButtons({
      container: els.trendSmallDistrictButtons,
      items: smallDistricts,
      selectedValue: els.trendSmallDistrictFilter.value,
      allLabel: '全部小區',
      dataAttr: 'data-trend-small-district',
      growthClassForValue: value =>
        quarterGrowthClass(
          value
            ? districtPeople.filter(person => person.smallDistrict === value)
            : districtPeople
        )
    });
  }


  function getTrendPeople() {

    const district =
      els.trendDistrictFilter?.value || '';

    const smallDistrict =
      els.trendSmallDistrictFilter?.value || '';

    return getPopulationBase().people.filter(
      person =>
        (
          !district ||
          person.district === district
        ) &&
        (
          !smallDistrict ||
          person.smallDistrict === smallDistrict
        )
    );
  }


  function getTrendScopeLabel() {

    const district =
      els.trendDistrictFilter?.value || '';

    const smallDistrict =
      els.trendSmallDistrictFilter?.value || '';

    if (!district) {
      return '全會所';
    }

    if (!smallDistrict) {
      return district;
    }

    return `${district}｜${smallDistrict}`;
  }


  function aggregateMonthlyPoints(points) {
    const months = new Map();

    points.forEach(point => {
      const date = point.date;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

      if (!months.has(key)) {
        months.set(key, {
          year: date.getFullYear(),
          month: date.getMonth(),
          sum: 0,
          weeks: 0
        });
      }

      const item = months.get(key);
      item.sum += Number(point.count || 0);
      item.weeks++;
    });

    return [...months.values()].map(item => ({
      date: new Date(item.year, item.month, 1),
      count: item.weeks ? item.sum / item.weeks : 0,
      weeks: item.weeks
    }));
  }


  function smoothSvgPath(points) {
    if (!points.length) {
      return '';
    }

    if (points.length === 1) {
      return `M ${points[0].x} ${points[0].y}`;
    }

    let path = `M ${points[0].x} ${points[0].y}`;

    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1];
      const current = points[i];
      const middleX = (previous.x + current.x) / 2;

      path += ` C ${middleX} ${previous.y}, ${middleX} ${current.y}, ${current.x} ${current.y}`;
    }

    return path;
  }


  /*
   * v1.1.21：決定 X 軸要顯示哪些月份標籤。
   * 依固定間隔顯示，且一定顯示最後一個月；
   * 若最後一個月與前一個標籤距離不足一個間隔，
   * 就略過前一個標籤，避免文字重疊（例如「2026/72026/10」）。
   */
  function getXLabelIndexes(count, every) {
    const indexes = new Set();

    if (count <= 0) {
      return indexes;
    }

    for (let i = 0; i < count; i += every) {
      indexes.add(i);
    }

    const last = count - 1;

    if (!indexes.has(last)) {
      const previous = [...indexes].pop();

      if (previous !== undefined && last - previous < every) {
        indexes.delete(previous);
      }

      indexes.add(last);
    }

    return indexes;
  }


  const AGE_STRUCTURE_GROUPS = [
    '年長',
    '中壯',
    '青壯',
    '青職',
    '大學',
    '青少年'
  ];

  /*
   * 羣組固定配色：以「07 自然療癒色系」為主，
   * 補入相容的土色與柔和紫灰，確保六條趨勢線都有足夠辨識度。
   * 顏色固定綁定羣組，不因排序改變。
   */
  const AGE_STRUCTURE_COLORS = {
    '年長': '#405B4A',
    '中壯': '#6F8F76',
    '青壯': '#9A7E62',
    '青職': '#7FA184',
    '大學': '#756B8A',
    '青少年': '#A07F45'
  };


  function normalizeAgeStructureGroup(value) {
    const group = cleanGroupText(value);

    if (['國中', '高中', '中學'].includes(group)) {
      return '青少年';
    }

    if (group === '大專') {
      return '大學';
    }

    return AGE_STRUCTURE_GROUPS.includes(group)
      ? group
      : '';
  }


  function getQuarterGroupAverages(people, period) {
    const columns = state.dateColumns.filter(
      item => sameCustomQuarter(item.date, period)
    );

    const result = Object.fromEntries(
      AGE_STRUCTURE_GROUPS.map(group => [group, 0])
    );

    if (!columns.length) {
      return {
        averages: result,
        total: 0,
        weeks: 0
      };
    }

    AGE_STRUCTURE_GROUPS.forEach(group => {
      const groupPeople = people.filter(
        person => normalizeAgeStructureGroup(person.group) === group
      );

      const sum = columns.reduce((quarterSum, dateColumn) => {
        const weeklyCount = groupPeople.reduce((count, person) => {
          const row = state.rows[person.rowNumber - 1];
          return count + (
            row && isAttendance(row[dateColumn.col])
              ? 1
              : 0
          );
        }, 0);

        return quarterSum + weeklyCount;
      }, 0);

      result[group] = sum / columns.length;
    });

    return {
      averages: result,
      total: AGE_STRUCTURE_GROUPS.reduce(
        (sum, group) => sum + result[group],
        0
      ),
      weeks: columns.length
    };
  }


  function groupShare(stats, group) {
    return stats.total
      ? stats.averages[group] / stats.total * 100
      : 0;
  }


  function ageStructureColor(group) {
    return AGE_STRUCTURE_COLORS[group] || '#6F8793';
  }


  function groupsSortedByLatestShare(stats) {
    return [...AGE_STRUCTURE_GROUPS].sort((a, b) => {
      const diff = groupShare(stats, b) - groupShare(stats, a);

      if (Math.abs(diff) > 0.0001) {
        return diff;
      }

      return AGE_STRUCTURE_GROUPS.indexOf(a) -
        AGE_STRUCTURE_GROUPS.indexOf(b);
    });
  }


  function renderCurrentAgePyramid() {
    if (!els.currentAgePyramid) {
      return;
    }

    const people = getTrendPeople();

    if (!state.dateColumns.length) {
      els.currentAgePyramid.innerHTML = '<div class="trend-empty compact">沒有可分析資料</div>';
      return;
    }

    const { to: latestPeriod } = getSelectedQuarterPeriods();

    if (!latestPeriod) {
      els.currentAgePyramid.innerHTML = '<div class="trend-empty compact">沒有可分析季度</div>';
      return;
    }

    const latest = getQuarterGroupAverages(people, latestPeriod);
    const sortedGroups = groupsSortedByLatestShare(latest);
    const maxShare = Math.max(
      ...sortedGroups.map(group => groupShare(latest, group)),
      1
    );

    els.currentAgePyramid.innerHTML = sortedGroups.map(group => {
      const average = latest.averages[group];
      const share = groupShare(latest, group);
      const width = share / maxShare * 100;
      const color = ageStructureColor(group);

      return `
        <div class="pyramid-row" style="--age-group-color:${escapeAttr(color)}">
          <span class="pyramid-label">
            <i class="pyramid-label-dot" aria-hidden="true"></i>
            ${escapeHtml(group)}
          </span>
          <div class="pyramid-track">
            <div class="pyramid-bar" style="width:${width.toFixed(1)}%"></div>
          </div>
          <span class="pyramid-value"><strong>${average.toFixed(1)}</strong><small>${share.toFixed(1)}%</small></span>
        </div>
      `;
    }).join('');

    if (els.currentAgeStructureMeta) {
      els.currentAgeStructureMeta.textContent =
        `${quarterLabel(latestPeriod)} 平均聚會結構｜${latest.weeks} 週｜六羣組合計 ${latest.total.toFixed(1)} 人／週`;
    }
  }


  function renderTrend() {

    if (!els.trendChart) {
      return;
    }

    const people = getTrendPeople();

    const weeklyPoints = getWeeklyAttendancePoints(people);
    // v1.1.24：折線圖只顯示「基準季」到「比較季」之間的月份
    const allPoints = aggregateMonthlyPoints(weeklyPoints);
    const { from: rangeFrom, to: rangeTo } = getSelectedQuarterPeriods();
    const points = rangeFrom && rangeTo
      ? allPoints.filter(point => {
          const value = quarterOrderValue(getCustomQuarter(point.date));
          return value >= quarterOrderValue(rangeFrom) &&
            value <= quarterOrderValue(rangeTo);
        })
      : allPoints;
    const scopeLabel = getTrendScopeLabel();
    const quarter = getQuarterComparison(people);

    updateQuarterCompareLabels();
    renderCurrentAgePyramid();

    if (els.trendScopeLabel) {
      els.trendScopeLabel.textContent = `${scopeLabel}｜統計名單${people.length} 人`;
    }

    if (els.trendLatestCount) {
      els.trendLatestCount.textContent =
        quarter.latest === null
          ? '—'
          : quarter.latest.toFixed(1);
    }

    if (els.trendAverageCount) {
      els.trendAverageCount.textContent =
        quarter.previous === null
          ? '—'
          : quarter.previous.toFixed(1);
    }

    if (els.trendChangeText) {
      els.trendChangeText.classList.remove('is-up', 'is-down');

      if (quarter.diff === null) {
        els.trendChangeText.textContent = `較 ${quarterLabel(quarter.previousPeriod)} —`;
      } else {
        const sign = quarter.diff > 0 ? '+' : '';

        els.trendChangeText.textContent = `較 ${quarterLabel(quarter.previousPeriod)} ${sign}${quarter.diff.toFixed(1)} 人`;
        els.trendChangeText.classList.toggle('is-up', quarter.diff > 0);
        els.trendChangeText.classList.toggle('is-down', quarter.diff < 0);
      }
    }

    if (!points.length) {
      els.trendChart.innerHTML = '<div class="trend-empty">沒有可繪製的月份資料</div>';
      return;
    }

    // 圖表寬度直接跟著目前容器，不再用 min-width 撐出橫向捲動。
    const chartWidth = Math.max(320, Math.round(els.trendChart.clientWidth || 760));
    const chartHeight = chartWidth <= 680 ? 280 : 350;
    const left = chartWidth <= 420 ? 42 : 58;
    const right = chartWidth <= 420 ? 12 : 24;
    const top = 24;
    const bottom = 56;
    const plotWidth = chartWidth - left - right;
    const plotHeight = chartHeight - top - bottom;

    const rawMax = Math.max(...points.map(p => p.count), 1);

    const step = rawMax <= 20
      ? 5
      : rawMax <= 60
        ? 10
        : rawMax <= 150
          ? 25
          : rawMax <= 300
            ? 50
            : 100;

    const yMax = Math.ceil(rawMax / step) * step;

    const xAt = index =>
      points.length === 1
        ? left + plotWidth / 2
        : left + index / (points.length - 1) * plotWidth;

    const yAt = value =>
      top + plotHeight - value / yMax * plotHeight;

    const chartPoints = points.map((point, index) => ({
      x: Number(xAt(index).toFixed(1)),
      y: Number(yAt(point.count).toFixed(1)),
      point,
      index
    }));

    const path = smoothSvgPath(chartPoints);
    const yTicks = 4;

    const grid = Array.from(
      { length: yTicks + 1 },
      (_, i) => {
        const value = Math.round(yMax * (yTicks - i) / yTicks);
        const y = top + i / yTicks * plotHeight;

        return `
          <line
            class="trend-grid-line"
            x1="${left}"
            y1="${y}"
            x2="${chartWidth - right}"
            y2="${y}"
          />
          <text
            class="trend-y-label"
            x="${left - 12}"
            y="${y + 4}"
            text-anchor="end"
          >${value}</text>
        `;
      }
    ).join('');

    // 小螢幕只降低 X 軸文字密度；所有月份資料點仍完整保留。
    const maxXLabels = Math.max(3, Math.floor((chartWidth - left - right) / 62));
    const xLabelEvery = Math.max(1, Math.ceil(points.length / maxXLabels));
    const xLabelIndexes = getXLabelIndexes(points.length, xLabelEvery);
    const xLabels = points.map((point, index) => {
      if (!xLabelIndexes.has(index)) return '';
      const date = point.date;
      const label = `${date.getFullYear()}/${date.getMonth() + 1}`;

      return `
        <text
          class="trend-x-label"
          x="${xAt(index)}"
          y="${chartHeight - 20}"
          text-anchor="middle"
        >${label}</text>
      `;
    }).join('');

    const circles = chartPoints.map(({ x, y, point }) => {
      const monthText = `${point.date.getFullYear()}/${point.date.getMonth() + 1}`;

      return `
        <g class="trend-point-group">
          <circle
            class="trend-point-hit"
            cx="${x}"
            cy="${y}"
            r="11"
            tabindex="0"
          >
            <title>${escapeHtml(monthText)}｜月平均 ${point.count.toFixed(1)} 人｜${point.weeks} 週</title>
          </circle>
          <circle
            class="trend-point"
            cx="${x}"
            cy="${y}"
            r="4"
            aria-hidden="true"
          />
        </g>
      `;
    }).join('');

    els.trendChart.innerHTML = `
      <svg
        class="trend-svg"
        width="100%"
        height="${chartHeight}"
        viewBox="0 0 ${chartWidth} ${chartHeight}"
        aria-hidden="true"
      >
        ${grid}
        <path class="trend-line" d="${path}" />
        ${circles}
        ${xLabels}
      </svg>
    `;
  }

  /* 羣組名稱去除空白；人員明細羣組按鈕、目前羣組結構共用。 */
  function cleanGroupText(value) {
    return String(value ?? '')
      .trim()
      .replace(/\s+/g, '');
  }

    function renderOverall() {

    const people =
      getPopulationBase().people;

    const counts =
      countStatuses(
        people
      );


    const total =
      people.length || 1;


    els.overallBar.innerHTML =
      STATUS_ORDER
        .map(
          s => {

            const pct =
              counts[s] /
              total *
              100;


            return `
              <div
                class="seg-${STATUS_CLASS[s]}"
                style="width:${pct}%"
                title="${escapeAttr(
                  `${s} ${counts[s]} 人 (${pct.toFixed(1)}%)`
                )}"
              ></div>
            `;
          }
        )
        .join('');


    els.overallLegend.innerHTML =
      STATUS_ORDER
        .map(
          s => {

            const pct =
              counts[s] /
              total *
              100;


            return `
              <div class="legend-item">

                <span>
                  <i class="dot ${STATUS_CLASS[s]}"></i>
                  ${escapeHtml(s)}
                </span>

                <strong>
                  ${counts[s]}
                  <small>
                    ${pct.toFixed(1)}%
                  </small>
                </strong>

              </div>
            `;
          }
        )
        .join('');
  }


  function renderDistricts() {

    const groups =
      groupBy(
        getPopulationBase().people,
        p =>
          p.district ||
          '未分類'
      );


    els.districtBody.innerHTML =
      [...groups.entries()]
        .sort(
          (a, b) =>
            a[0].localeCompare(
              b[0],
              'zh-Hant'
            )
        )
        .map(
          ([
            district,
            people
          ]) => {

            const c =
              countStatuses(
                people
              );


            const stableRate =
              people.length
                ? (
                    c[STATUS.WEEKLY] +
                    c[STATUS.REGULAR]
                  ) /
                  people.length *
                  100
                : 0;


            return `
              <tr>

                <td>
                  <strong>
                    ${escapeHtml(district)}
                  </strong>
                </td>

                <td>${people.length}</td>
                <td>${c[STATUS.WEEKLY]}</td>
                <td>${c[STATUS.REGULAR]}</td>
                <td>${c[STATUS.OCCASIONAL]}</td>
                <td>${c[STATUS.SPORADIC]}</td>
                <td>${c[STATUS.INACTIVE]}</td>
                <td>${stableRate.toFixed(1)}%</td>

              </tr>
            `;
          }
        )
        .join('');
  }


  function analysisFilterGroups() {
    const found = unique(
      getPopulationBase().people
        .map(p => {
          const g = cleanGroupText(p.group);
          return ['國中', '高中', '中學'].includes(g) ? '青少年' : g;
        })
        .filter(Boolean)
    );
    const preferred = ['年長','中壯','青壯','青職','大學','大專','青少年','國小','學齡前'];
    return [...preferred.filter(g => found.includes(g)), ...found.filter(g => !preferred.includes(g)).sort((a,b)=>a.localeCompare(b,'zh-Hant'))];
  }

  function makeAnalysisButton(value, label, selected, attr, detail='') {
    return `<button type="button" class="ios-filter-btn ${selected ? 'is-selected' : ''}" ${attr}="${escapeAttr(value)}" aria-pressed="${selected}">
      <span class="analysis-group-main"><i class="ios-filter-dot"></i><span>${escapeHtml(label)}</span></span>
      ${detail ? `<span class="analysis-group-detail">${escapeHtml(detail)}</span>` : ''}
    </button>`;
  }

  function renderAnalysisFilterButtons() {
    if (!els.analysisDistrictButtons) return;

    const basePeople = getPopulationBase().people;
    const districts = unique(
      basePeople.map(p => p.district).filter(Boolean)
    ).sort((a,b)=>a.localeCompare(b,'zh-Hant'));

    const d = els.districtFilter.value;
    els.analysisDistrictButtons.innerHTML =
      makeAnalysisButton('', '全部', !d, 'data-analysis-district') +
      districts.map(x =>
        makeAnalysisButton(x, x, d === x, 'data-analysis-district')
      ).join('');

    /*
     * 小區只有在選定大區後才出現，而且可以複選。
     * 空集合代表「全部小區」。
     */
    const smalls = d
      ? unique(
          basePeople
            .filter(p => p.district === d)
            .map(p => p.smallDistrict)
            .filter(Boolean)
        ).sort((a,b)=>a.localeCompare(b,'zh-Hant',{numeric:true}))
      : [];

    state.selectedAnalysisSmallDistricts = new Set(
      [...state.selectedAnalysisSmallDistricts].filter(x => smalls.includes(x))
    );

    els.analysisSmallDistrictRow.classList.toggle('hidden', !d);
    if (d) {
      els.analysisSmallDistrictButtons.innerHTML =
        makeAnalysisButton('', '全部', !state.selectedAnalysisSmallDistricts.size, 'data-analysis-small') +
        smalls.map(x =>
          makeAnalysisButton(
            x,
            x,
            state.selectedAnalysisSmallDistricts.has(x),
            'data-analysis-small'
          )
        ).join('');
    } else {
      els.analysisSmallDistrictButtons.innerHTML = '';
    }

  }

  function buildFilters() {

    preserveOptions(
      els.districtFilter,
      unique(
        getPopulationBase().people.map(
          p => p.district
        )
      )
    );


    updateSmallDistrictOptions();

    buildGroupOptions();

    buildStatusOptions();
    renderAnalysisFilterButtons();
  }


  function availableGroups() {

    return unique(
      getPopulationBase().people
        .map(p => {
          const g = cleanGroupText(p.group);
          return ['國中', '高中', '中學'].includes(g) ? '青少年' : g;
        })
        .filter(Boolean)
    )
      .sort(
        (a, b) =>
          a.localeCompare(
            b,
            'zh-Hant'
          )
      );
  }


  function buildGroupOptions() {

    const groups =
      availableGroups();


    state.selectedGroups =
      new Set(
        [
          ...state.selectedGroups
        ].filter(
          g =>
            groups.includes(g)
        )
      );


    els.groupFilterOptions.innerHTML =
      groups
        .map(
          g => `
            <label class="group-option">

              <input
                type="checkbox"
                value="${escapeAttr(g)}"
                ${
                  state.selectedGroups.has(g)
                    ? 'checked'
                    : ''
                }
              >

              <span>
                ${escapeHtml(g)}
              </span>

            </label>
          `
        )
        .join('');


    updateGroupSummary();
  }


  function updateGroupSummary() {

    const selected =
      [
        ...state.selectedGroups
      ];


    if (
      !selected.length
    ) {

      els.groupFilterSummary.textContent =
        '全部';

    } else if (
      selected.length <= 2
    ) {

      els.groupFilterSummary.textContent =
        selected.join('＋');

    } else {

      els.groupFilterSummary.textContent =
        `已選 ${selected.length} 組`;
    }
  }


  function buildStatusOptions() {

    state.selectedStatuses =
      new Set(
        [
          ...state.selectedStatuses
        ].filter(
          s =>
            STATUS_ORDER.includes(s)
        )
      );


    els.statusFilterOptions.innerHTML =
      STATUS_ORDER
        .map(
          status => `
            <label class="group-option">

              <input
                type="checkbox"
                value="${escapeAttr(status)}"
                ${
                  state.selectedStatuses.has(status)
                    ? 'checked'
                    : ''
                }
              >

              <span>
                <i class="dot ${STATUS_CLASS[status]}"></i>
                ${escapeHtml(status)}
              </span>

            </label>
          `
        )
        .join('');


    updateStatusSummary();
  }


  function updateStatusSummary() {

    const selected =
      STATUS_ORDER.filter(
        s =>
          state.selectedStatuses.has(s)
      );


    if (
      !selected.length
    ) {

      els.statusFilterSummary.textContent =
        '全部';

    } else if (
      selected.length === 1
    ) {

      els.statusFilterSummary.textContent =
        selected[0];

    } else {

      els.statusFilterSummary.textContent =
        `已選 ${selected.length} 項`;
    }
  }


  function setSelectedStatuses(
    statuses
  ) {

    state.selectedStatuses =
      new Set(statuses);


    buildStatusOptions();
    renderAnalysisFilterButtons();

    renderPeople();
  }


  function updateSmallDistrictOptions() {

    const selectedDistrict =
      els.districtFilter.value;


    const peopleInDistrict =
      selectedDistrict
        ? getPopulationBase().people.filter(
            p =>
              p.district ===
              selectedDistrict
          )
        : getPopulationBase().people;


    preserveOptions(
      els.smallDistrictFilter,
      unique(
        peopleInDistrict.map(
          p =>
            p.smallDistrict
        )
      )
    );
  }


  function preserveOptions(
    select,
    values
  ) {

    const previous =
      select.value;


    select.innerHTML =
      '<option value="">全部</option>' +

      values
        .filter(Boolean)
        .sort(
          (a, b) =>
            a.localeCompare(
              b,
              'zh-Hant'
            )
        )
        .map(
          v => `
            <option value="${escapeAttr(v)}">
              ${escapeHtml(v)}
            </option>
          `
        )
        .join('');


    if (
      [
        ...select.options
      ].some(
        o =>
          o.value ===
          previous
      )
    ) {

      select.value =
        previous;
    }
  }


  /* ========================================
     排除功能
  ======================================== */

  function getAvailableHistoryWeeks() {

    if (
      !state.dateColumns.length
    ) {
      return 0;
    }


    if (
      state.dateColumns.length === 1
    ) {
      return 1;
    }


    const firstDate =
      state.dateColumns[0].date;


    const lastDate =
      state.dateColumns[
        state.dateColumns.length - 1
      ].date;


    return (
      Math.floor(
        (
          lastDate -
          firstDate
        ) /
        MS_WEEK
      ) + 1
    );
  }


  function shouldExcludePerson(
    person,
    maxTotalAttendance,
    absenceWeeks,
    availableHistoryWeeks
  ) {

    const hasTotalCondition =
      maxTotalAttendance !== null;


    const hasAbsenceCondition =
      absenceWeeks !== null;


    if (
      !hasTotalCondition &&
      !hasAbsenceCondition
    ) {
      return false;
    }


    const matchesLowAttendance =
      hasTotalCondition
        ? person.totalAttendance <=
          maxTotalAttendance
        : false;


    let matchesLongAbsence =
      false;


    if (
      hasAbsenceCondition
    ) {

      if (
        person.weeksSinceLastAttendance !==
        null
      ) {

        matchesLongAbsence =
          person.weeksSinceLastAttendance >=
          absenceWeeks;

      } else {

        matchesLongAbsence =
          availableHistoryWeeks >=
          absenceWeeks;
      }
    }


    if (
      hasTotalCondition &&
      hasAbsenceCondition
    ) {

      return (
        matchesLowAttendance &&
        matchesLongAbsence
      );
    }


    if (
      hasTotalCondition
    ) {

      return matchesLowAttendance;
    }


    return matchesLongAbsence;
  }


  /*
   * ========================================
   * 統計名單
   * ========================================
   *
   * 這兩個排除條件不是一般「分析篩選」，
   * 而是先決定整份報表要分析哪些人。
   * 上方摘要、比例、大區比較與牧養分析圖，
   * 都以這裡排除後的統計名單為準。
   */

  function getPopulationBase() {

    const maxTotalAttendance =
      els.totalAttendanceFilter.value === ''
        ? null
        : Number(els.totalAttendanceFilter.value);

    const absenceWeeks =
      els.absenceWeeksFilter.value === ''
        ? null
        : Number(els.absenceWeeksFilter.value);

    const availableHistoryWeeks =
      getAvailableHistoryWeeks();

    const people =
      state.people.filter(
        p =>
          !shouldExcludePerson(
            p,
            maxTotalAttendance,
            absenceWeeks,
            availableHistoryWeeks
          )
      );

    return {
      people,
      originalCount: state.people.length,
      excludedCount: state.people.length - people.length,
      exclusionActive:
        maxTotalAttendance !== null ||
        absenceWeeks !== null
    };
  }


  function renderPopulationScope() {

    const base =
      getPopulationBase();

    if (els.populationOriginalCount) {
      els.populationOriginalCount.textContent =
        base.originalCount;
    }

    if (els.populationActiveCount) {
      els.populationActiveCount.textContent =
        base.people.length;
    }

    if (els.populationExcludedCount) {
      els.populationExcludedCount.textContent =
        base.excludedCount;
    }

    syncAbsenceSlider();
  }


  /*
   * 統計名單設定：拖曳 Bar 決定「剔除 N 年沒聚會」。
   * Bar 以半年為一格；實際條件仍存成週數（1 年＝52 週），0＝不剔除。
   */
  const absenceSlider = $('absenceYearsSlider');
  const absenceValue = $('absenceYearsValue');
  const weeksToYears = weeks => {
    const w = Number(weeks);
    if (!weeks || !Number.isFinite(w) || w <= 0) return 0;
    const max = Number(absenceSlider?.max || 6);
    return Math.min(max, Math.max(0.5, Math.round(w / 26) / 2));
  };
  const yearsToWeeks = years => (Number(years) > 0 ? String(Math.round(Number(years) * 52)) : '');
  const formatYears = years => String(Number(years));
  function syncAbsenceSlider() {
    if (!absenceSlider) return;
    const years = weeksToYears(els.absenceWeeksFilter.value);
    absenceSlider.value = String(years);
    if (absenceValue) absenceValue.textContent = formatYears(years);
    absenceSlider.style.setProperty('--fill', `${(years / Number(absenceSlider.max)) * 100}%`);
  }
  if (absenceSlider) {
    // 拖曳時只更新數字；放開後才重新計算，避免拖曳卡頓。
    absenceSlider.addEventListener('input', () => {
      if (absenceValue) absenceValue.textContent = formatYears(absenceSlider.value);
      absenceSlider.style.setProperty('--fill', `${(Number(absenceSlider.value) / Number(absenceSlider.max)) * 100}%`);
    });
    absenceSlider.addEventListener('change', () => {
      els.absenceWeeksFilter.value = yearsToWeeks(absenceSlider.value);
      els.absenceWeeksFilter.dispatchEvent(new Event('change'));
    });
  }


  /*
   * ========================================
   * 圖表群組判斷
   * ========================================
   */

  function matchesChartGroup(
    person,
    chartGroup
  ) {

    if (!chartGroup) {
      return true;
    }

    if (chartGroup === '青少年') {
      return [
        '國中',
        '高中',
        '中學'
      ].includes(person.group);
    }

    return person.group === chartGroup;
  }


  function getGeneralFilteredPeople() {

    const q =
      els.searchInput.value
        .trim()
        .toLowerCase();

    const district =
      els.districtFilter.value;

    const selectedSmalls =
      state.selectedAnalysisSmallDistricts;

    const selectedGroups =
      state.selectedGroups;

    const selectedStatuses =
      state.selectedStatuses;

    const population =
      getPopulationBase();

    const visible =
      population.people.filter(
        p => {

          const matchesSearch =
            !q ||
            p.name.toLowerCase().includes(q);

          const matchesDistrict =
            !district ||
            p.district === district;

          const matchesSmallDistrict =
            !selectedSmalls.size ||
            selectedSmalls.has(p.smallDistrict);

          const normalizedFilterGroup =
            ['國中', '高中', '中學'].includes(cleanGroupText(p.group))
              ? '青少年'
              : cleanGroupText(p.group);

          const matchesGroup =
            !selectedGroups.size ||
            selectedGroups.has(normalizedFilterGroup);

          const matchesStatus =
            !selectedStatuses.size ||
            selectedStatuses.has(p.status);

          return (
            matchesSearch &&
            matchesDistrict &&
            matchesSmallDistrict &&
            matchesGroup &&
            matchesStatus
          );
        }
      );

    return {
      people: visible,
      populationCount: population.people.length,
      originalCount: population.originalCount,
      excludedCount: population.excludedCount,
      exclusionActive: population.exclusionActive
    };
  }


  function matchesChartTypeStatus(
    person,
    chartType
  ) {

    if (!chartType) {
      return true;
    }

    if (chartType === 'stable') {
      return (
        person.status === STATUS.WEEKLY ||
        person.status === STATUS.REGULAR
      );
    }

    if (chartType === 'care') {
      return (
        person.status === STATUS.OCCASIONAL ||
        person.status === STATUS.SPORADIC
      );
    }

    if (chartType === 'inactive') {
      return person.status === STATUS.INACTIVE;
    }

    return true;
  }


  function peopleSmallDistrictKey(
    person
  ) {

    return `${person.district}::${person.smallDistrict}`;
  }


  function sortZh(values) {

    return [...values].sort(
      (a, b) =>
        a.localeCompare(
          b,
          'zh-Hant',
          {
            numeric: true
          }
        )
    );
  }


  function updatePeopleAreaFilterUI(
    candidates
  ) {

    if (
      !els.peopleDistrictOptions ||
      !els.peopleDistrictSummary ||
      !els.peopleSmallDistrictOptions ||
      !els.peopleSmallDistrictSummary
    ) {
      return;
    }


    const availableDistricts =
      new Set(
        candidates
          .map(p => p.district)
          .filter(Boolean)
      );


    state.selectedPeopleDistricts =
      new Set(
        [...state.selectedPeopleDistricts]
          .filter(
            district =>
              availableDistricts.has(district)
          )
      );


    const districtList =
      sortZh(availableDistricts);


    els.peopleDistrictOptions.innerHTML =
      districtList.length
        ? [
            `
              <button
                type="button"
                class="ios-filter-btn people-area-btn${!state.selectedPeopleDistricts.size ? ' is-selected' : ''}"
                data-people-district=""
              >
                <span class="ios-filter-dot" aria-hidden="true"></span>
                全部
              </button>
            `,
            ...districtList.map(
              district => {

                const count =
                  candidates.filter(
                    p => p.district === district
                  ).length;

                return `
                  <button
                    type="button"
                    class="ios-filter-btn people-area-btn${state.selectedPeopleDistricts.has(district) ? ' is-selected' : ''}"
                    data-people-district="${escapeAttr(district)}"
                  >
                    <span class="ios-filter-dot" aria-hidden="true"></span>
                    <span>${escapeHtml(district)}</span>
                    <small>${count}</small>
                  </button>
                `;
              }
            )
          ].join('')
        : '<div class="people-filter-empty">目前沒有可選大區</div>';


    const selectedDistricts =
      sortZh(state.selectedPeopleDistricts);


    els.peopleDistrictSummary.textContent =
      !selectedDistricts.length
        ? '大區：全部'
        : selectedDistricts.length === 1
          ? `大區：${selectedDistricts[0]}`
          : `大區：已選 ${selectedDistricts.length} 項`;


    const smallCandidates =
      selectedDistricts.length
        ? candidates.filter(
            p =>
              state.selectedPeopleDistricts.has(
                p.district
              )
          )
        : [];


    const availableSmallMap =
      new Map();


    smallCandidates.forEach(
      p => {

        if (!p.smallDistrict) {
          return;
        }

        const key =
          peopleSmallDistrictKey(p);

        if (!availableSmallMap.has(key)) {
          availableSmallMap.set(
            key,
            {
              key,
              district: p.district,
              smallDistrict: p.smallDistrict,
              count: 0
            }
          );
        }

        availableSmallMap.get(key).count++;
      }
    );


    state.selectedPeopleSmallDistricts =
      new Set(
        [...state.selectedPeopleSmallDistricts]
          .filter(
            key =>
              availableSmallMap.has(key)
          )
      );


    const smallList =
      [...availableSmallMap.values()]
        .sort(
          (a, b) => {

            const districtCompare =
              a.district.localeCompare(
                b.district,
                'zh-Hant',
                { numeric: true }
              );

            if (districtCompare) {
              return districtCompare;
            }

            return a.smallDistrict.localeCompare(
              b.smallDistrict,
              'zh-Hant',
              { numeric: true }
            );
          }
        );


    if (
      els.peopleSmallDistrictMultiSelect
    ) {

      els.peopleSmallDistrictMultiSelect
        .classList
        .toggle(
          'hidden',
          !selectedDistricts.length
        );
    }


    els.peopleSmallDistrictOptions.innerHTML =
      smallList.length
        ? [
            `
              <button
                type="button"
                class="ios-filter-btn people-area-btn${!state.selectedPeopleSmallDistricts.size ? ' is-selected' : ''}"
                data-people-small-district=""
              >
                <span class="ios-filter-dot" aria-hidden="true"></span>
                全部小區
              </button>
            `,
            ...smallList.map(
              item => `
                <button
                  type="button"
                  class="ios-filter-btn people-area-btn${state.selectedPeopleSmallDistricts.has(item.key) ? ' is-selected' : ''}"
                  data-people-small-district="${escapeAttr(item.key)}"
                  title="${escapeAttr(`${item.district}｜${item.smallDistrict} ${item.count} 人`)}"
                >
                  <span class="ios-filter-dot" aria-hidden="true"></span>
                  <span>${escapeHtml(item.smallDistrict)}</span>
                  <small>${item.count}</small>
                </button>
              `
            )
          ].join('')
        : '<div class="people-filter-empty">所選大區目前沒有小區資料</div>';


    const selectedSmallCount =
      state.selectedPeopleSmallDistricts.size;


    els.peopleSmallDistrictSummary.textContent =
      !selectedSmallCount
        ? '小區：全部'
        : selectedSmallCount === 1
          ? `小區：${(
              availableSmallMap.get(
                [...state.selectedPeopleSmallDistricts][0]
              )?.smallDistrict || ''
            )}`
          : `小區：已選 ${selectedSmallCount} 項`;

    updatePeopleRankFilterUI(candidates);
  }


  /*
   * 人員明細「排」篩選：點了某個小區後，才在小區下方列出該小區的各排。
   * 改回全部小區或取消小區時，排的選擇一併清除。
   */
  function peopleRankKey(person) {
    return `${peopleSmallDistrictKey(person)}::${String(person.rank || '').trim()}`;
  }

  function updatePeopleRankFilterUI(candidates) {
    const row = els.peopleRankMultiSelect;
    const options = els.peopleRankOptions;
    if (!row || !options) return;
    const smalls = state.selectedPeopleSmallDistricts;
    const hide = () => {
      state.selectedPeopleRanks = new Set();
      row.classList.add('hidden');
      options.innerHTML = '';
    };
    if (!smalls.size) return hide();

    const rankMap = new Map();
    candidates.forEach(person => {
      if (!smalls.has(peopleSmallDistrictKey(person))) return;
      if (state.selectedPeopleDistricts.size && !state.selectedPeopleDistricts.has(person.district)) return;
      const key = peopleRankKey(person);
      if (!rankMap.has(key)) {
        rankMap.set(key, { key, rank: String(person.rank || '').trim(), smallDistrict: person.smallDistrict || '', count: 0 });
      }
      rankMap.get(key).count++;
    });
    // 整份資料都沒有排（只有未分排）時，不顯示這一列。
    const list = [...rankMap.values()];
    if (!list.some(item => item.rank)) return hide();

    state.selectedPeopleRanks = new Set([...state.selectedPeopleRanks].filter(key => rankMap.has(key)));
    const showSmall = smalls.size > 1;
    list.sort((a, b) =>
      a.smallDistrict.localeCompare(b.smallDistrict, 'zh-Hant', { numeric: true }) ||
      (!a.rank - !b.rank) ||
      a.rank.localeCompare(b.rank, 'zh-Hant', { numeric: true })
    );
    row.classList.remove('hidden');
    options.innerHTML = [
      `<button type="button" class="ios-filter-btn people-area-btn${!state.selectedPeopleRanks.size ? ' is-selected' : ''}" data-people-rank=""><span class="ios-filter-dot" aria-hidden="true"></span>全部排</button>`,
      ...list.map(item => {
        const label = (showSmall ? `${item.smallDistrict} ` : '') + (item.rank || '未分排');
        return `<button type="button" class="ios-filter-btn people-area-btn${state.selectedPeopleRanks.has(item.key) ? ' is-selected' : ''}" data-people-rank="${escapeAttr(item.key)}" title="${escapeAttr(`${item.smallDistrict}｜${item.rank || '未分排'} ${item.count} 人`)}"><span class="ios-filter-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span><small>${item.count}</small></button>`;
      })
    ].join('');
  }


  function getPeopleAreaFilteredPeople(
    candidates
  ) {

    return candidates.filter(
      person => {

        const matchesDistrict =
          !state.selectedPeopleDistricts.size ||
          state.selectedPeopleDistricts.has(
            person.district
          );

        const matchesSmallDistrict =
          !state.selectedPeopleSmallDistricts.size ||
          state.selectedPeopleSmallDistricts.has(
            peopleSmallDistrictKey(person)
          );

        const matchesRank =
          !state.selectedPeopleRanks.size ||
          state.selectedPeopleRanks.has(
            peopleRankKey(person)
          );

        return (
          matchesDistrict &&
          matchesSmallDistrict &&
          matchesRank
        );
      }
    );
  }


  /* v1.1.3：名單／完整模式共用人員明細欄位設定。 */
  const PEOPLE_COLUMNS_KEY = 'attendance-dashboard-people-columns-v1';
  const PEOPLE_COLUMNS = [
    ['district','大區',p=>escapeHtml(p.district)],
    ['smallDistrict','小區',p=>escapeHtml(p.smallDistrict)],
    ['rank','排',p=>escapeHtml(p.rank || '—')],
    ['name','姓名',p=>`<strong>${escapeHtml(p.name)}</strong>`],
    ['group','羣組',p=>escapeHtml(p.group)],
    ['status','聚會情況',p=>`<span class="status ${STATUS_CLASS[p.status]}">${escapeHtml(p.status)}</span>`],
    ['lastAttendanceDate','最近一次聚會日期',p=>p.lastAttendanceDate ? fmtDate(p.lastAttendanceDate) : '—'],
    ['recentAttendance','近期出席',p=>`${p.recentAttendance} / ${p.recentWeeks}`],
    ['recentRate','近期出席率',p=>`${(p.recentRate * 100).toFixed(1)}%`],
    ['totalAttendance','全部出席',p=>p.totalAttendance],
    ['q3Last','去年Q3平均',p=>p.q3Last===null||p.q3Last===undefined?'—':p.q3Last.toFixed(2)],
    ['q3Prev','前年Q3平均',p=>p.q3Prev===null||p.q3Prev===undefined?'—':p.q3Prev.toFixed(2)]
  ];
  const defaultPeopleColumnIds = PEOPLE_COLUMNS.map(c=>c[0]);
  // 預設不顯示的欄位（可在「欄位設定」打開）；已自訂過欄位的人維持自己的設定。
  const DEFAULT_HIDDEN_COLUMNS = new Set(['recentRate']);
  const defaultVisibleColumnIds = defaultPeopleColumnIds.filter(id=>!DEFAULT_HIDDEN_COLUMNS.has(id));
  // 「排」只在人員明細選了特定小區後才顯示（欄位設定仍可整個關閉）。
  function isRankColumnActive(){
    return state.selectedPeopleSmallDistricts.size>0 || state.selectedAnalysisSmallDistricts.size>0;
  }
  function readPeopleColumns(){
    try {
      const saved=JSON.parse(localStorage.getItem(PEOPLE_COLUMNS_KEY)||'null');
      if(!saved || !Array.isArray(saved.order) || !Array.isArray(saved.visible)) throw Error('invalid');
      const order=[...new Set(saved.order.filter(id=>defaultPeopleColumnIds.includes(id)))];
      defaultPeopleColumnIds.forEach(id=>{if(!order.includes(id)){
        if(id==='rank' && order.includes('smallDistrict')) order.splice(order.indexOf('smallDistrict')+1,0,id);
        else order.push(id);
      }});
      const visible=saved.visible.filter(id=>defaultPeopleColumnIds.includes(id));
      // 新增欄位在舊版已儲存的欄位偏好中也預設顯示，其他偏好不變。
      if (!saved.order.includes('rank') && !visible.includes('rank')) visible.splice(Math.min(2,visible.length),0,'rank');
      ['q3Last','q3Prev'].forEach(id=>{ if(!saved.order.includes(id) && !visible.includes(id)) visible.push(id); });
      return {order,visible:visible.length ? visible : [...defaultVisibleColumnIds]};
    } catch(_){return {order:[...defaultPeopleColumnIds],visible:[...defaultVisibleColumnIds]};}
  }
  let peopleColumns=readPeopleColumns();
  function savePeopleColumns(){try{localStorage.setItem(PEOPLE_COLUMNS_KEY,JSON.stringify(peopleColumns));}catch(_){}}
  function renderPeopleColumnOptions(){
    const target=$('peopleColumnsOptions'); if(!target)return;
    target.innerHTML=peopleColumns.order.map(id=>{
      const col=PEOPLE_COLUMNS.find(c=>c[0]===id);
      return `<div class="people-column-item" data-column="${id}"><button type="button" class="people-column-handle" data-column-handle="${id}" aria-label="拖曳調整${col[1]}順序" title="按住拖曳以調整順序">☰</button><span class="people-column-name">${col[1]}${id==='rank'?'<small class="people-column-note">選擇小區後顯示</small>':''}</span><label class="people-column-visibility"><input type="checkbox" data-column-visible="${id}" ${peopleColumns.visible.includes(id)?'checked':''}> 顯示</label></div>`;
    }).join('');
  }
  // v1.1.7：排序僅影響人員明細，並依欄位 ID 而非畫面位置判斷。
  const PEOPLE_SORT_FIELDS = new Set(['district','smallDistrict','rank','lastAttendanceDate','recentAttendance','recentRate','totalAttendance','q3Last','q3Prev']);
  // 文字欄位：第一次點由小到大（大區依一、二、三…；小區依自然數字 1-1…1-9、1-10）
  const PEOPLE_TEXT_SORT = new Set(['district','smallDistrict','rank']);
  const CN_NUM = {一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
  function districtNumber(name){
    const m=String(name||'').match(/^([一二三四五六七八九十]+)/);
    if(!m) return null;
    const s=m[1];
    if(s.length===1) return CN_NUM[s];
    if(s[0]==='十') return 10+(CN_NUM[s[1]]||0);
    return (CN_NUM[s[0]]||0)*10+(s[2]?CN_NUM[s[2]]:(s[1]==='十'?0:CN_NUM[s[1]]||0));
  }
  function compareText(a,b){return String(a||'').localeCompare(String(b||''),'zh-Hant-TW',{numeric:true,sensitivity:'base'});}
  function compareDistrict(a,b){
    const na=districtNumber(a),nb=districtNumber(b);
    if(na!==null&&nb!==null&&na!==nb) return na-nb;
    if(na!==null&&nb===null) return -1;
    if(na===null&&nb!==null) return 1;
    return compareText(a,b);
  }
  let peopleSort = {id:null, direction:'desc'};

  /*
   * v1.10.0：多層次排序（像 Excel 的「排序」）。只開放三個欄位，每欄最多一層。
   * 點表格標題＝單一排序，會清除這裡的設定。設定記在這台裝置。
   */
  const PEOPLE_MULTI_SORT_KEY='attendance-dashboard-people-multisort-v1';
  const MULTI_SORT_FIELDS=[
    ['lastAttendanceDate','最近一次聚會日期','由新到舊','由舊到新'],
    ['recentAttendance','近期出席','由多到少','由少到多'],
    ['totalAttendance','全部出席','由多到少','由少到多']
  ];
  const MULTI_SORT_IDS=MULTI_SORT_FIELDS.map(f=>f[0]);
  let peopleMultiSortConfigured=false; // 是否曾經設定過（沒設定過時，第一次打開會預設一層）
  function readPeopleMultiSort(){
    try{
      const raw=localStorage.getItem(PEOPLE_MULTI_SORT_KEY);
      if(raw===null)return [];
      peopleMultiSortConfigured=true;
      const list=JSON.parse(raw);
      const seen=new Set();
      return (Array.isArray(list)?list:[]).filter(l=>l&&MULTI_SORT_IDS.includes(l.id)&&!seen.has(l.id)&&seen.add(l.id))
        .map(l=>({id:l.id,direction:l.direction==='asc'?'asc':'desc'})).slice(0,3);
    }catch(_){return [];}
  }
  let peopleMultiSort=readPeopleMultiSort();
  function setPeopleMultiSort(list){
    peopleMultiSort=list;
    peopleMultiSortConfigured=true;
    try{localStorage.setItem(PEOPLE_MULTI_SORT_KEY,JSON.stringify(list));}catch(_){}
  }
  function peopleSortValue(person, id) {
    if(id === 'lastAttendanceDate') {
      const date=person.lastAttendanceDate;
      return date instanceof Date && Number.isFinite(date.getTime()) ? date.getTime() : null;
    }
    if(PEOPLE_TEXT_SORT.has(id)) return String(person[id] || '').trim() || null;
    if(person[id]===null || person[id]===undefined) return null; // 沒有資料（—）排最後
    const value=Number(person[id]);
    return Number.isFinite(value) ? value : null;
  }
  // v1.1.21：每個儲存格加上欄位類別（例如 col-name），
  // 讓「手機固定姓名欄」「數字靠右」依欄位判斷，而非依第幾欄。
  // 因此新增欄位或拖曳調整順序後，仍會套用在正確的欄位上。
  function renderPeopleTable(visible){
    const rankActive=isRankColumnActive();
    // 「排」欄隱藏時，一併取消依「排」排序，避免名單順序看起來沒有道理。
    if(!rankActive && peopleSort.id==='rank') peopleSort={id:null,direction:'desc'};
    const columns=peopleColumns.order.filter(id=>peopleColumns.visible.includes(id) && (id!=='rank' || rankActive)).map(id=>PEOPLE_COLUMNS.find(c=>c[0]===id));
    const head=document.querySelector('#peopleTable thead tr');
    if(head)head.innerHTML=columns.map(c=>{
      const [id,label]=c;
      if(!PEOPLE_SORT_FIELDS.has(id))return `<th class="col-${id}">${label}</th>`;
      // 多層次排序：顯示第幾層（①②③）與方向；單一排序：顯示方向
      const level=peopleMultiSort.findIndex(l=>l.id===id);
      const multi=level>=0 ? peopleMultiSort[level] : null;
      const active=multi ? true : peopleSort.id===id;
      const direction=multi ? multi.direction : peopleSort.direction;
      const arrow=active ? `${multi?'①②③'[level]:''}${direction==='desc'?'▼':'▲'}` : '↕';
      // 去年／前年Q3平均：滑鼠提示實際期間
      const q3=id==='q3Last'?state.q3Info?.last:id==='q3Prev'?state.q3Info?.prev:null;
      const period=q3&&q3.year!==null?`${q3.year} 年 9–12 月（${q3.weeks} 週）`:'';
      const tip=period?`${period}｜點擊排序`:`點擊排序${label}（會清除多層次排序）`;
      return `<th class="col-${id}" aria-sort="${active?(direction==='desc'?'descending':'ascending'):'none'}"${period?` title="${period}"`:''}><button type="button" class="people-sort-button${active?' is-active':''}" data-people-sort="${id}" title="${tip}">${label} <span aria-hidden="true">${arrow}</span></button></th>`;
    }).join('');
    const rows=[...visible];
    if(peopleMultiSort.length){
      rows.sort((a,b)=>{
        for(const {id,direction} of peopleMultiSort){
          const av=peopleSortValue(a,id),bv=peopleSortValue(b,id);
          if(av===null&&bv===null)continue;
          if(av===null)return 1;   // 沒有資料的一律排在最後
          if(bv===null)return -1;
          if(av!==bv)return direction==='desc'?bv-av:av-bv;
        }
        return compareText(a.name,b.name) || compareText(a.smallDistrict,b.smallDistrict);
      });
    } else if(peopleSort.id){
      const {id,direction}=peopleSort;
      rows.sort((a,b)=>{
        const av=peopleSortValue(a,id),bv=peopleSortValue(b,id);
        if(av===null)return bv===null?0:1;
        if(bv===null)return -1;
        if(id === 'district'){
          const compare=compareDistrict(av,bv);
          return (direction==='desc'?-compare:compare) || compareText(a.smallDistrict,b.smallDistrict) || compareText(a.rank,b.rank) || compareText(a.name,b.name);
        }
        if(id === 'smallDistrict'){
          const compare=compareDistrict(a.district,b.district)||compareText(av,bv);
          return (direction==='desc'?-compare:compare) || compareText(a.rank,b.rank) || compareText(a.name,b.name);
        }
        if(id === 'rank'){
          const compare=compareText(av,bv);
          return (direction==='desc'?-compare:compare) || compareText(a.smallDistrict,b.smallDistrict) || compareText(a.name,b.name);
        }
        return direction==='desc'?bv-av:av-bv;
      });
    }
    // 一次畫出 3,000 多列會讓手機排版卡住數秒；先畫前 200 列，捲到底或按按鈕再補。
    // 篩選、排序、人數與看望報表仍以全部名單計算。
    peopleRowsView={rows,columns,shown:0};
    els.peopleBody.innerHTML='';
    const wrap=els.peopleBody.closest('.people-table-wrap');
    if(wrap)wrap.scrollTop=0;
    appendPeopleRows(PEOPLE_PAGE_SIZE);
  }
  const PEOPLE_PAGE_SIZE=200;
  let peopleRowsView={rows:[],columns:[],shown:0};
  let peopleMoreObserver=null;
  function appendPeopleRows(count){
    const view=peopleRowsView;
    const next=view.rows.slice(view.shown,view.shown+count);
    view.shown+=next.length;
    els.peopleBody.querySelector('.people-more-row')?.remove();
    const remaining=view.rows.length-view.shown;
    const more=remaining>0
      ? `<tr class="people-more-row"><td colspan="${view.columns.length}"><div class="people-more-inner"><span>已顯示 ${view.shown} / ${view.rows.length} 人</span><button type="button" class="people-more-button" data-people-more>再顯示 ${Math.min(PEOPLE_PAGE_SIZE,remaining)} 人</button><button type="button" class="people-more-button" data-people-more-all>全部顯示</button></div></td></tr>`
      : '';
    els.peopleBody.insertAdjacentHTML('beforeend',next.map(p=>`<tr>${view.columns.map(c=>`<td class="col-${c[0]}">${c[2](p)}</td>`).join('')}</tr>`).join('')+more);
    observePeopleMore();
    schedulePeopleScrollIndicator();
  }
  // 名單框右下角：目前看到第幾人／篩選後共幾人（依目前排序，第一列為 1）
  let peopleIndicatorFrame=0;
  function schedulePeopleScrollIndicator(){
    if(peopleIndicatorFrame)return;
    peopleIndicatorFrame=requestAnimationFrame(()=>{peopleIndicatorFrame=0;updatePeopleScrollIndicator();});
  }
  function updatePeopleScrollIndicator(){
    const indicator=$('peopleScrollIndicator');
    const wrap=els.peopleBody.closest('.people-table-wrap');
    if(!indicator || !wrap)return;
    const total=peopleRowsView.rows.length;
    if(!total){indicator.classList.add('hidden');return;}
    const allShown=peopleRowsView.shown>=total;
    if(allShown && wrap.scrollHeight<=wrap.clientHeight+1){
      indicator.textContent=`共 ${total} 人`;
      indicator.classList.remove('hidden');
      return;
    }
    // 找出名單框內最下面那一列（完整看到的）；列數多，用二分搜尋
    const rows=els.peopleBody.children;
    const count=Math.min(peopleRowsView.shown,rows.length);
    const bottom=wrap.getBoundingClientRect().bottom-(wrap.offsetHeight-wrap.clientHeight)+1;
    let low=0,high=count-1,last=0;
    while(low<=high){
      const mid=(low+high)>>1;
      if(rows[mid].getBoundingClientRect().bottom<=bottom){last=mid+1;low=mid+1;}
      else high=mid-1;
    }
    indicator.textContent=`第 ${Math.max(1,last)} 人／共 ${total} 人`;
    indicator.classList.remove('hidden');
  }
  {
    const wrap=els.peopleBody.closest('.people-table-wrap');
    if(wrap){
      wrap.addEventListener('scroll',schedulePeopleScrollIndicator,{passive:true});
      window.addEventListener('resize',schedulePeopleScrollIndicator);
      if(typeof globalThis.ResizeObserver==='function')new ResizeObserver(schedulePeopleScrollIndicator).observe(wrap);
    }
  }
  function observePeopleMore(){
    if(typeof globalThis.IntersectionObserver!=='function')return;
    const row=els.peopleBody.querySelector('.people-more-row');
    if(peopleMoreObserver)peopleMoreObserver.disconnect();
    if(!row)return;
    const wrap=els.peopleBody.closest('.people-table-wrap');
    const scrolls=wrap&&getComputedStyle(wrap).maxHeight!=='none';
    peopleMoreObserver=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){peopleMoreObserver.disconnect();requestAnimationFrame(()=>appendPeopleRows(PEOPLE_PAGE_SIZE));}
    },{root:scrolls?wrap:null,rootMargin:'400px 0px'});
    peopleMoreObserver.observe(row);
  }
  els.peopleBody.addEventListener('click',event=>{
    if(event.target.closest('[data-people-more-all]'))appendPeopleRows(Infinity);
    else if(event.target.closest('[data-people-more]'))appendPeopleRows(PEOPLE_PAGE_SIZE);
  });
  document.querySelector('#peopleTable thead')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-people-sort]');
    if(!button)return;
    const id=button.dataset.peopleSort;
    if(!PEOPLE_SORT_FIELDS.has(id))return;
    // 點標題＝單一排序；多層次排序條件自動清除
    if(peopleMultiSort.length){setPeopleMultiSort([]);peopleSort={id:null,direction:'desc'};}
    peopleSort=peopleSort.id===id ? {id,direction:peopleSort.direction==='desc'?'asc':'desc'} : {id,direction:PEOPLE_TEXT_SORT.has(id)?'asc':'desc'};
    renderPeopleSortOptions();
    renderPeople();
  });
  function initPeopleColumnSettings(){
    const toggle=$('peopleColumnsToggle'), panel=$('peopleColumnsPanel'), options=$('peopleColumnsOptions');
    if(!toggle || !panel || !options)return;
    const setOpen=open=>{panel.classList.toggle('hidden',!open);toggle.setAttribute('aria-expanded',String(open));if(open)renderPeopleColumnOptions();};
    toggle.addEventListener('click',()=>setOpen(panel.classList.contains('hidden')));
    $('peopleColumnsClose').addEventListener('click',()=>setOpen(false));
    $('peopleColumnsReset').addEventListener('click',()=>{peopleColumns={order:[...defaultPeopleColumnIds],visible:[...defaultVisibleColumnIds]};savePeopleColumns();renderPeopleColumnOptions();renderPeople();});
    options.addEventListener('change',e=>{
      const id=e.target.dataset.columnVisible;if(!id)return;
      if(!e.target.checked && peopleColumns.visible.length===1){e.target.checked=true;return;}
      peopleColumns.visible=e.target.checked ? [...peopleColumns.visible,id] : peopleColumns.visible.filter(x=>x!==id);
      savePeopleColumns();renderPeople();
    });
    // Pointer Events support both touch and mouse without an external drag library.
    // Only commit the new order (and rebuild the people table) on release.
    let dragging=null;
    function finishDrag(commit){
      if(!dragging)return;
      const d=dragging;dragging=null;
      options.classList.remove('is-dragging');
      options.querySelectorAll('.people-column-item').forEach(el=>el.classList.remove('is-drag-source','is-drag-target'));
      if(!commit || !d.target || d.target===d.id)return;
      const order=[...peopleColumns.order];
      const from=order.indexOf(d.id),to=order.indexOf(d.target);
      if(from<0||to<0)return;
      order.splice(from,1);order.splice(to,0,d.id);
      peopleColumns.order=order;
      savePeopleColumns();renderPeopleColumnOptions();renderPeople();
    }
    options.addEventListener('pointerdown',event=>{
      const handle=event.target.closest('[data-column-handle]');
      if(!handle || event.button!==0)return;
      dragging={id:handle.dataset.columnHandle,target:handle.dataset.columnHandle};
      handle.setPointerCapture(event.pointerId);
      options.classList.add('is-dragging');
      handle.closest('.people-column-item').classList.add('is-drag-source');
      event.preventDefault();
    });
    options.addEventListener('pointermove',event=>{
      if(!dragging)return;
      const element=document.elementFromPoint(event.clientX,event.clientY)?.closest('.people-column-item');
      if(!element || !options.contains(element))return;
      dragging.target=element.dataset.column;
      options.querySelectorAll('.people-column-item').forEach(el=>el.classList.toggle('is-drag-target',el===element));
      // Auto-scroll near the panel edges when dragging on a small mobile screen.
      const bounds=panel.getBoundingClientRect();
      if(event.clientY>bounds.bottom-35)panel.scrollTop+=12;
      else if(event.clientY<bounds.top+35)panel.scrollTop-=12;
    });
    options.addEventListener('pointerup',()=>finishDrag(true));
    options.addEventListener('pointercancel',()=>finishDrag(false));
    // Keyboard accessible reorder controls: focus the handle and use Alt + arrows.
    options.addEventListener('keydown',event=>{
      const handle=event.target.closest('[data-column-handle]');
      if(!handle || !event.altKey || !['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const id=handle.dataset.columnHandle;
      const i=peopleColumns.order.indexOf(id),j=i+(event.key==='ArrowUp'?-1:1);
      if(j<0||j>=peopleColumns.order.length)return;
      [peopleColumns.order[i],peopleColumns.order[j]]=[peopleColumns.order[j],peopleColumns.order[i]];
      savePeopleColumns();renderPeopleColumnOptions();renderPeople();
      options.querySelector(`[data-column-handle="${id}"]`)?.focus();
    });
    renderPeopleColumnOptions();
  }
  initPeopleColumnSettings();

  /* v1.10.0：排序設定面板（多層次排序） */
  function renderPeopleSortOptions(){
    const target=$('peopleSortOptions'); if(!target)return;
    if(!peopleMultiSort.length){
      target.innerHTML='<p class="people-sort-empty">尚未設定。按「新增一層」開始；點表格標題則只依該欄排序。</p>';
    } else {
      target.innerHTML=peopleMultiSort.map((level,i)=>{
        const used=new Set(peopleMultiSort.map(l=>l.id));
        const fieldOptions=MULTI_SORT_FIELDS.filter(f=>f[0]===level.id||!used.has(f[0]))
          .map(f=>`<option value="${f[0]}"${f[0]===level.id?' selected':''}>${f[1]}</option>`).join('');
        const f=MULTI_SORT_FIELDS.find(x=>x[0]===level.id);
        return `<div class="people-column-item people-sort-item" data-sort-level="${i}">
          <button type="button" class="people-column-handle" data-sort-handle="${i}" aria-label="拖曳調整第 ${i+1} 層順序" title="按住拖曳以調整層次">☰</button>
          <span class="people-sort-level">第 ${i+1} 層</span>
          <select class="people-sort-select" data-sort-field="${i}" aria-label="第 ${i+1} 層欄位">${fieldOptions}</select>
          <select class="people-sort-select" data-sort-direction="${i}" aria-label="第 ${i+1} 層順序"><option value="desc"${level.direction==='desc'?' selected':''}>${f[2]}</option><option value="asc"${level.direction==='asc'?' selected':''}>${f[3]}</option></select>
          <button type="button" class="people-sort-remove" data-sort-remove="${i}" aria-label="刪除第 ${i+1} 層">✕</button>
        </div>`;
      }).join('');
    }
    const add=$('peopleSortAdd');
    if(add)add.disabled=peopleMultiSort.length>=MULTI_SORT_FIELDS.length;
    const clear=$('peopleSortClear');
    if(clear)clear.disabled=!peopleMultiSort.length;
  }
  function applyPeopleMultiSort(list){
    setPeopleMultiSort(list);
    if(list.length)peopleSort={id:null,direction:'desc'}; // 多層次排序取代單一排序
    renderPeopleSortOptions();
    renderPeople();
  }
  function initPeopleSortSettings(){
    const toggle=$('peopleSortToggle'), panel=$('peopleSortPanel'), options=$('peopleSortOptions');
    if(!toggle||!panel||!options)return;
    const setOpen=open=>{
      panel.classList.toggle('hidden',!open);
      toggle.setAttribute('aria-expanded',String(open));
      if(open){
        // 欄位設定面板同時只開一個
        $('peopleColumnsPanel')?.classList.add('hidden');
        $('peopleColumnsToggle')?.setAttribute('aria-expanded','false');
        // 第一次打開：預設一層「最近一次聚會日期：由新到舊」
        if(!peopleMultiSortConfigured&&!peopleMultiSort.length)applyPeopleMultiSort([{id:'lastAttendanceDate',direction:'desc'}]);
        else renderPeopleSortOptions();
      }
    };
    toggle.addEventListener('click',()=>setOpen(panel.classList.contains('hidden')));
    $('peopleColumnsToggle')?.addEventListener('click',()=>{panel.classList.add('hidden');toggle.setAttribute('aria-expanded','false');});
    $('peopleSortClose').addEventListener('click',()=>setOpen(false));
    $('peopleSortClear').addEventListener('click',()=>applyPeopleMultiSort([]));
    $('peopleSortAdd').addEventListener('click',()=>{
      const used=new Set(peopleMultiSort.map(l=>l.id));
      const next=MULTI_SORT_IDS.find(id=>!used.has(id));
      if(next)applyPeopleMultiSort([...peopleMultiSort,{id:next,direction:'desc'}]);
    });
    options.addEventListener('change',e=>{
      const fi=e.target.dataset.sortField, di=e.target.dataset.sortDirection;
      if(fi!==undefined){const list=peopleMultiSort.map(l=>({...l}));list[Number(fi)].id=e.target.value;applyPeopleMultiSort(list);}
      else if(di!==undefined){const list=peopleMultiSort.map(l=>({...l}));list[Number(di)].direction=e.target.value==='asc'?'asc':'desc';applyPeopleMultiSort(list);}
    });
    options.addEventListener('click',e=>{
      const rm=e.target.closest('[data-sort-remove]');
      if(rm)applyPeopleMultiSort(peopleMultiSort.filter((_,i)=>i!==Number(rm.dataset.sortRemove)));
    });
    // 拖曳 ☰ 調整層次（滑鼠、手指都可以），放開時才套用
    let dragging=null;
    const finish=commit=>{
      if(!dragging)return;
      const d=dragging;dragging=null;
      options.classList.remove('is-dragging');
      options.querySelectorAll('.people-sort-item').forEach(el=>el.classList.remove('is-drag-source','is-drag-target'));
      if(!commit||d.target===d.from)return;
      const list=[...peopleMultiSort];const [moved]=list.splice(d.from,1);list.splice(d.target,0,moved);
      applyPeopleMultiSort(list);
    };
    options.addEventListener('pointerdown',event=>{
      const handle=event.target.closest('[data-sort-handle]');
      if(!handle||event.button!==0)return;
      const i=Number(handle.dataset.sortHandle);
      dragging={from:i,target:i};
      handle.setPointerCapture(event.pointerId);
      options.classList.add('is-dragging');
      handle.closest('.people-sort-item').classList.add('is-drag-source');
      event.preventDefault();
    });
    options.addEventListener('pointermove',event=>{
      if(!dragging)return;
      const el=document.elementFromPoint(event.clientX,event.clientY)?.closest('.people-sort-item');
      if(!el||!options.contains(el))return;
      dragging.target=Number(el.dataset.sortLevel);
      options.querySelectorAll('.people-sort-item').forEach(x=>x.classList.toggle('is-drag-target',x===el));
    });
    options.addEventListener('pointerup',()=>finish(true));
    options.addEventListener('pointercancel',()=>finish(false));
    options.addEventListener('keydown',event=>{
      const handle=event.target.closest('[data-sort-handle]');
      if(!handle||!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const i=Number(handle.dataset.sortHandle),j=i+(event.key==='ArrowUp'?-1:1);
      if(j<0||j>=peopleMultiSort.length)return;
      const list=[...peopleMultiSort];[list[i],list[j]]=[list[j],list[i]];
      applyPeopleMultiSort(list);
      options.querySelector(`[data-sort-handle="${j}"]`)?.focus();
    });
    renderPeopleSortOptions();
  }
  initPeopleSortSettings();

  /* v1.1.6：羣組複選僅在人員明細顯示，不再影響牧養圖表。 */
  function renderPeopleGroupButtons() {
    const target = document.getElementById('peopleGroupOptions');
    if (!target) return;
    const groups = analysisFilterGroups();
    target.innerHTML = makeAnalysisButton('', '全部', !state.selectedGroups.size, 'data-people-group') +
      groups.map(g => makeAnalysisButton(g, g, state.selectedGroups.has(g), 'data-people-group')).join('');
  }
  document.getElementById('peopleGroupOptions')?.addEventListener('click', event => {
    const button = event.target.closest('[data-people-group]');
    if (!button) return;
    const group = button.dataset.peopleGroup;
    if (!group) state.selectedGroups.clear();
    else if (state.selectedGroups.has(group)) state.selectedGroups.delete(group);
    else state.selectedGroups.add(group);
    buildGroupOptions();
    renderAnalysisFilterButtons();
    renderPeople();
  });

  /* v1.1.6：聚會情況複選僅在人員明細顯示，不再影響牧養圖表。 */
  function renderPeopleStatusButtons() {
    const target = document.getElementById('peopleStatusOptions');
    if (!target) return;
    target.innerHTML = makeAnalysisButton('', '全部', !state.selectedStatuses.size, 'data-people-status') +
      STATUS_ORDER.map(status => makeAnalysisButton(status, status, state.selectedStatuses.has(status), 'data-people-status')).join('');
  }
  document.getElementById('peopleStatusOptions')?.addEventListener('click', event => {
    const button = event.target.closest('[data-people-status]');
    if (!button) return;
    const status = button.dataset.peopleStatus;
    if (!status) state.selectedStatuses.clear();
    else if (state.selectedStatuses.has(status)) state.selectedStatuses.delete(status);
    else state.selectedStatuses.add(status);
    buildStatusOptions();
    renderAnalysisFilterButtons();
    renderPeople();
  });

  // 匯出共用「人員明細」真正顯示的名單；不重做、不擴大任何篩選。
  document.getElementById('visitationExportButton')?.addEventListener('click', () => {
    const visible = window.visitationVisiblePeople || [];
    if (!visible.length) { alert('目前人員明細沒有可匯出的名單。'); return; }
    if (typeof window.createVisitationWorkbook !== 'function') { alert('報表模組尚未載入，請重新整理。'); return; }
    try {
      const districts = [...new Set(visible.map(p => p.district).filter(Boolean))];
      const smalls = [...new Set(visible.map(p => p.smallDistrict).filter(Boolean))];
      const areaText = districts.length === 1 ? districts[0] : '多大區';
      const smallText = smalls.length === 1 ? smalls[0] : smalls.length ? '多小區' : '未指定小區';
      const filterLabel = `${areaText}／${smallText}；依人員明細當下篩選，共 ${visible.length} 人`;
      const result = window.createVisitationWorkbook({
        people: visible, rows: state.rows, indexes: state.indexes,
        dateColumns: state.dateColumns, attendance: isAttendance, filterLabel
      });
      const link = document.createElement('a');
      const url = URL.createObjectURL(result.blob);
      link.href = url;
      link.download = `${smalls.length === 1 ? smalls[0].replace(/[\/:*?"<>|]/g,'_') : '人員明細'}_看望名單_${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(link);
      link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      console.error('匯出看望報表失敗', error);
      alert('匯出失敗，請重新整理後再試。');
    }
  });

  function notifyAnalysisBaseChanged() {
    const key = [
      analysisDataVersion,
      els.districtFilter.value,
      [...state.selectedAnalysisSmallDistricts].sort().join(','),
      els.totalAttendanceFilter.value,
      els.absenceWeeksFilter.value
    ].join('|');

    if (key === lastAnalysisBaseKey) return;
    lastAnalysisBaseKey = key;
    document.dispatchEvent(new CustomEvent('analysisBaseChanged'));
  }

  function renderPeople() {
    renderPeopleGroupButtons();
    renderPeopleStatusButtons();

    const base =
      getGeneralFilteredPeople();

    const chartType =
      state.chartType;

    const chartGroup =
      state.chartGroup;

    const chartDistrict =
      state.chartDistrict;

    const chartVisible =
      base.people.filter(
        p =>
          matchesChartGroup(p, chartGroup) &&
          (
            !chartDistrict ||
            p.district === chartDistrict
          ) &&
          matchesChartTypeStatus(p, chartType)
      );


    /*
     * 名單區的大區 / 小區複選，
     * 只以目前已列出的 chartVisible 為選項來源。
     */
    updatePeopleAreaFilterUI(
      chartVisible
    );


    const visible =
      getPeopleAreaFilteredPeople(
        chartVisible
      );


    const peopleAreaActive =
      Boolean(
        state.selectedPeopleDistricts.size ||
        state.selectedPeopleSmallDistricts.size
      );

    const chartActive =
      Boolean(
        chartType ||
        chartGroup ||
        chartDistrict
      );

    if (chartActive || peopleAreaActive) {

      const sourceCount =
        chartVisible.length;

      const labels = [];

      if (chartActive) {
        labels.push('圖表篩選');
      }

      if (peopleAreaActive) {
        labels.push(state.selectedPeopleRanks.size ? '大區／小區／排篩選' : '大區／小區篩選');
      }

      els.resultCount.textContent =
        `目前${labels.join('＋')}：${visible.length} / ${sourceCount} 人`;

    } else {
      els.resultCount.textContent =
        `顯示 ${visible.length} / ${base.populationCount} 人`;
    }

    window.visitationVisiblePeople = visible;
    const exportButton = document.getElementById('visitationExportButton');
    if (exportButton) exportButton.disabled = !visible.length;
    renderPeopleTable(visible);
    updateChartFilterUI();

    notifyAnalysisBaseChanged();
  }


  globalThis.AttendanceDashboardAPI = {
    getAnalysisBasePeople() {
      // v1.1.6: 牧養圖表只受大區／小區與統計名單設定影響。
      // 人員明細專用的羣組、聚會情況、姓名條件不影響六張圖表。
      const district = els.districtFilter.value;
      const smalls = state.selectedAnalysisSmallDistricts;
      return getPopulationBase().people
        .filter(p => (!district || p.district === district) &&
          (!smalls.size || smalls.has(p.smallDistrict)))
        .map(p => ({district: p.district, group: p.group, status: p.status}));
    }
  };


  /*
   * ========================================
   * 圖表篩選 UI
   * ========================================
   */

    // v1.1.22：提供「羣組季度比較」所需資料（統計名單＋逐週出席）。
  globalThis.AttendanceDashboardAPI.getGroupQuarterData = function () {
    if (!state.rows.length || !state.dateColumns.length) return null;
    return {
      rows: state.rows,
      dateColumns: state.dateColumns,
      isAttendance,
      people: getPopulationBase().people.map(p => ({
        rowNumber: p.rowNumber,
        name: p.name,
        smallDistrict: p.smallDistrict,
        district: p.district,
        group: p.group
      }))
    };
  };
  // v1.1.12：人員明細只有一個清除按鈕，圖表與名單篩選共用。
  function hasPeopleFilters() {
    return Boolean(
      state.chartType || state.chartGroup || state.chartDistrict ||
      state.selectedPeopleDistricts.size || state.selectedPeopleSmallDistricts.size || state.selectedPeopleRanks.size ||
      state.selectedGroups.size || state.selectedStatuses.size ||
      els.searchInput?.value.trim()
    );
  }

  function updateChartFilterUI() {
    if (!els.chartFilterIndicator || !els.chartFilterText) return;
    const chartActive = Boolean(state.chartType && state.chartGroup);
    els.chartFilterIndicator.classList.remove('hidden');
    els.clearChartFilter.disabled = !hasPeopleFilters();
    els.chartFilterText.classList.toggle('hidden', !chartActive);

    if (!chartActive) {
      els.chartFilterText.textContent = '';
    } else {
      const typeLabel = state.chartType === 'care' ? '需加強牧養' :
        state.chartType === 'inactive' ? '待關心聖徒' : '穩定聚會';
      const description = state.chartDistrict ?
        `${state.chartGroup} × ${state.chartDistrict}` : state.chartGroup;
      els.chartFilterText.textContent = `圖表篩選：${typeLabel}｜${description}`;
    }

    document.querySelectorAll('.age-filter-trigger').forEach(element => {
      const selected = chartActive &&
        (element.dataset.chartType || 'stable') === state.chartType &&
        (element.dataset.ageGroup || '') === state.chartGroup &&
        (element.dataset.ageDistrict || '') === state.chartDistrict;
      element.classList.toggle('is-selected', selected);
    });
  }

  // v1.1.10：使用者手動操作「人員明細」篩選時，退出圖表鑽取模式。
  // 使用捕獲階段，確保在各個篩選按鈕原有的 click 處理器之前解除圖表條件。
  // 不重設已連動的名單選項，讓使用者可接續自行調整。
  els.peoplePanel?.addEventListener('click', event => {
    if (!state.chartType) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('[data-people-district], [data-people-small-district], [data-people-rank], [data-people-group], [data-people-status]')) return;
    state.chartType = '';
    state.chartGroup = '';
    state.chartDistrict = '';
    updateChartFilterUI();
  }, true);

  function clearChartFilter() {
    // 一次清除所有「人員明細」篩選，不影響匯入資料、統計設定、欄位或排序。
    state.chartType = '';
    state.chartGroup = '';
    state.chartDistrict = '';
    state.selectedPeopleDistricts = new Set();
    state.selectedPeopleSmallDistricts = new Set();
    state.selectedPeopleRanks = new Set();
    state.selectedGroups = new Set();
    state.selectedStatuses = new Set();
    if (els.searchInput) els.searchInput.value = '';
    renderPeople();
    updateChartFilterUI();
  }

  function applyChartFilter(
    type,
    group,
    district
  ) {

    /*
     * 點同一個項目第二次：
     * 取消。
     */
    if (
      state.chartType === type &&
      state.chartGroup === group &&
      state.chartDistrict === district
    ) {

      clearChartFilter();

      return;
    }


    state.chartType =
      type;


    state.chartGroup =
      group;


    state.chartDistrict =
      district;

    // v1.1.9：點選圖表時，人員明細同步切換到圖表所代表的群組與聚會情況。
    // 不沿用前一次名單的篩選，避免條件交集為空而看不到圖表對應人員。
    // v1.1.11：學生分布的「高中／國中」屬於原始羣組；
    // 人員明細按鈕只提供合併後的「青少年」，故先轉換成可見的羣組選項。
    // state.chartGroup 仍保留原始「高中／國中」，下方 matchesChartGroup
    // 會再精確篩選，確保點選 7 人時只顯示該 7 人，而非整個青少年羣組。
    const peopleGroup = ['國中', '高中', '中學'].includes(cleanGroupText(group))
      ? '青少年' : group;
    state.selectedGroups = new Set([peopleGroup]);
    const chartStatuses = {
      stable: [STATUS.WEEKLY, STATUS.REGULAR],
      care: [STATUS.OCCASIONAL, STATUS.SPORADIC],
      inactive: [STATUS.INACTIVE]
    };
    state.selectedStatuses = new Set(chartStatuses[type] || []);
    state.selectedPeopleDistricts = district ? new Set([district]) : new Set();
    state.selectedPeopleSmallDistricts = new Set();
    // 姓名搜尋屬於人員明細的額外限制，也須清除。
    els.searchInput.value = '';

    renderPeople();

    updateChartFilterUI();


    /*
     * 自動捲到人員明細。
     */
    if (
      els.peoplePanel
    ) {

      els.peoplePanel.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    }
  }


  // 隱藏的舊版羣組／聚會情況下拉選單（保留作為程式狀態）。
  function closeMultiSelects(
    except = null
  ) {

    [
      els.groupMultiSelect,
      els.statusMultiSelect
    ].forEach(
      details => {

        if (
          details &&
          details !== except
        ) {

          details.open =
            false;
        }
      }
    );
  }


  function groupBy(
    items,
    fn
  ) {

    const m =
      new Map();


    items.forEach(
      x => {

        const k =
          fn(x);


        if (
          !m.has(k)
        ) {

          m.set(
            k,
            []
          );
        }


        m.get(k).push(x);
      }
    );


    return m;
  }


  function unique(arr) {

    return [
      ...new Set(arr)
    ];
  }


  function escapeHtml(v) {

    return String(
      v ?? ''
    ).replace(
      /[&<>'"]/g,
      c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      }[c])
    );
  }


  function escapeAttr(v) {

    return escapeHtml(v);
  }

  function collectAnalysisSettings(){return{totalAttendance:els.totalAttendanceFilter?.value||'',absenceWeeks:els.absenceWeeksFilter?.value||'',district:els.districtFilter?.value||'',smallDistricts:[...state.selectedAnalysisSmallDistricts],groups:[...state.selectedGroups],statuses:[...state.selectedStatuses],search:els.searchInput?.value||'',trendDistrict:els.trendDistrictFilter?.value||'',trendSmallDistrict:els.trendSmallDistrictFilter?.value||'',quarterFromKey:state.quarterFromKey,quarterToKey:state.quarterToKey,peopleDistricts:[...state.selectedPeopleDistricts],peopleSmallDistricts:[...state.selectedPeopleSmallDistricts],peopleRanks:[...state.selectedPeopleRanks]};}
  function saveAnalysisSettings(){if(restoringLocalData||!state.rows.length)return;try{localStorage.setItem(LOCAL_SETTINGS_KEY,JSON.stringify(collectAnalysisSettings()));}catch(err){console.warn('無法保存分析選項',err);}}
  function scheduleSaveAnalysisSettings(){clearTimeout(settingsSaveTimer);settingsSaveTimer=setTimeout(saveAnalysisSettings,80);}
  function readAnalysisSettings(){try{return JSON.parse(localStorage.getItem(LOCAL_SETTINGS_KEY)||'null');}catch(_){return null;}}
  function applyAnalysisSettings(saved){if(!saved||!state.rows.length)return;if(els.totalAttendanceFilter)els.totalAttendanceFilter.value='';if(els.absenceWeeksFilter)els.absenceWeeksFilter.value=yearsToWeeks(weeksToYears(saved.absenceWeeks));if(els.districtFilter)els.districtFilter.value=document.body.classList.contains('list-mode')?'':(saved.district||'');updateSmallDistrictOptions();state.selectedAnalysisSmallDistricts=new Set(document.body.classList.contains('list-mode')?[]:(saved.smallDistricts||[]));state.selectedGroups=new Set(saved.groups||[]);state.selectedStatuses=new Set(saved.statuses||[]);if(els.searchInput)els.searchInput.value=saved.search||'';if(els.trendDistrictFilter)els.trendDistrictFilter.value=saved.trendDistrict||'';if(els.trendSmallDistrictFilter)els.trendSmallDistrictFilter.value=saved.trendSmallDistrict||'';state.quarterFromKey=saved.quarterFromKey||'';state.quarterToKey=saved.quarterToKey||'';state.selectedPeopleDistricts=new Set(saved.peopleDistricts||[]);state.selectedPeopleSmallDistricts=new Set(saved.peopleSmallDistricts||[]);state.selectedPeopleRanks=new Set(saved.peopleRanks||[]);renderAll();}
  async function restoreLocalData(){
    deleteLocalFile('baptism').catch(()=>{});
    if(!globalThis.indexedDB||!globalThis.XLSX)return;
    const vault=globalThis.AttendanceVault;
    let attendance=null;
    try{attendance=await getLocalFile('attendance');}catch(err){console.warn('本機資料讀取失敗',err);}
    // 網站資料（data.enc）與本機匯入的 Excel 都有時，使用較新的那一份。
    let published=null;
    if(vault){try{published=await vault.loadRemembered();}catch(err){console.warn('網站資料載入失敗',err);}}
    if(published&&(!attendance?.buffer||published.createdAt>=(attendance.savedAt||0))){
      try{loadPublishedPayload(published);return;}catch(err){console.warn('網站資料載入失敗',err);}
    }
    if(!attendance?.buffer){vault?.showUnlock();return;}
    restoringLocalData=true;
    try{analyzeWorkbook(attendance.buffer,attendance.name||'本機點名資料');els.fileName.textContent=`${attendance.name||'本機點名資料'}｜已從本機載入`;applyAnalysisSettings(readAnalysisSettings());}catch(err){console.warn('本機資料載入失敗',err);els.error.textContent='本機保存資料無法載入，請重新匯入報表。';}finally{restoringLocalData=false;}
    vault?.refreshAdmin();
    vault?.showUnlock();
  }

  // 載入網站加密資料檔解開後的內容（不寫入本機 Excel 保存區）。
  function loadPublishedPayload(payload){
    restoringLocalData=true;
    try{
      analyzeAttendanceRows(payload.attendance.rows,payload.attendance.name||'網站資料');
      sourceRows.attendance=payload.attendance;sourceRows.fromExcel=false;
      const lastDate=state.dateColumns[state.dateColumns.length-1]?.date;
      const until=lastDate?`更新至 ${fmtDate(lastDate)}`:'';
      els.fileName.textContent=`網站資料${until?'｜'+until:''}`;
      els.error.textContent='';
      applyAnalysisSettings(readAnalysisSettings());
    }finally{restoringLocalData=false;}
    globalThis.AttendanceVault?.markLoaded(payload);
  }

  globalThis.AttendanceApp={
    loadPublishedPayload,
    getSourceRows:()=>sourceRows,
    getDataUntil:()=>{const d=state.dateColumns[state.dateColumns.length-1]?.date;return d?fmtDate(d):'';}
  };

  async function onAttendanceFile(file) {

    els.error.textContent =
      '';


    els.fileName.textContent =
      file.name;


    try {

      if (
        !globalThis.XLSX
      ) {

        throw new Error(
          'Excel 解析元件尚未載入。請確認網路連線，或依 README 將 SheetJS 改為本機 vendor。'
        );
      }


      const buffer =
        await file.arrayBuffer();


      analyzeWorkbook(
        buffer,
        file.name
      );

      await putLocalFile('attendance',{name:file.name,buffer,savedAt:Date.now()});
      applyAnalysisSettings(readAnalysisSettings());
      saveAnalysisSettings();
      globalThis.AttendanceVault?.refreshAdmin();


    } catch (err) {

      console.error(err);


      els.error.textContent =
        err?.message ||
        '無法讀取這份 Excel。';


      els.dashboard.classList.add(
        'hidden'
      );
    }
  }


  function clearData() {

    clearLocalFiles().catch(err=>console.warn('清除本機資料失敗',err));
    sourceRows.attendance=null;sourceRows.fromExcel=false;
    globalThis.AttendanceVault?.forget();
    try{localStorage.removeItem(LOCAL_SETTINGS_KEY);localStorage.removeItem(LOCAL_VIEW_MODE_KEY);localStorage.removeItem(PEOPLE_COLUMNS_KEY);}catch(_){}

    state.fileName = '';

    state.rows = [];

    state.dateColumns = [];

    state.people = [];

    state.recentCols = [];

    state.windowWeeks = 12;


    state.selectedGroups =
      new Set();


    state.selectedStatuses =
      new Set();


    state.selectedAnalysisSmallDistricts =
      new Set();


    state.selectedPeopleDistricts =
      new Set();

    state.selectedPeopleSmallDistricts =
      new Set();


    state.chartType = '';

    state.chartGroup = '';

    state.chartDistrict = '';

    state.quarterFromKey = '';
    state.quarterToKey = '';


    updateChartFilterUI();


    els.fileInput.value =
      '';


    els.fileName.textContent =
      '尚未選擇點名報表';


    els.error.textContent =
      '';


    els.dashboard.classList.add(
      'hidden'
    );


    els.clearBtn.disabled =
      true;


    els.searchInput.value =
      '';


    els.districtFilter.value =
      '';


    els.smallDistrictFilter.value =
      '';


    if (els.trendDistrictFilter) {
      els.trendDistrictFilter.value = '';
    }

    if (els.trendSmallDistrictFilter) {
      els.trendSmallDistrictFilter.value = '';
      els.trendSmallDistrictFilter.disabled = true;
    }


    els.totalAttendanceFilter.value =
      '';


    els.absenceWeeksFilter.value =
      '';


    closeMultiSelects();
  }


  /*
   * ========================================
   * Excel
   * ========================================
   */

  els.fileInput.addEventListener(
    'change',
    e => {

      const file =
        e.target.files?.[0];


      if (file) {

        onAttendanceFile(file);
      }
    }
  );



  /*
   * ========================================
   * 季度比較選擇
   * ========================================
   */

  if (els.quarterFromSelect) {
    els.quarterFromSelect.addEventListener('change', () => {
      state.quarterFromKey = els.quarterFromSelect.value || '';

      const from = parseQuarterKey(state.quarterFromKey);
      const to = parseQuarterKey(state.quarterToKey);

      if (from && to && quarterOrderValue(from) >= quarterOrderValue(to)) {
        state.quarterToKey = '';
      }

      buildQuarterCompareControls();
      buildTrendFilters();
      renderTrend();
    });
  }

  if (els.quarterToSelect) {
    els.quarterToSelect.addEventListener('change', () => {
      state.quarterToKey = els.quarterToSelect.value || '';

      const from = parseQuarterKey(state.quarterFromKey);
      const to = parseQuarterKey(state.quarterToKey);

      if (from && to && quarterOrderValue(from) >= quarterOrderValue(to)) {
        state.quarterFromKey = '';
      }

      buildQuarterCompareControls();
      buildTrendFilters();
      renderTrend();
    });
  }


  /*
   * ========================================
   * 每週趨勢篩選
   * ========================================
   */

  if (els.trendDistrictButtons) {

    els.trendDistrictButtons.addEventListener(
      'click',
      e => {
        const button = e.target.closest('[data-trend-district]');
        if (!button) {
          return;
        }

        const nextDistrict =
          button.dataset.trendDistrict || '';

        if (els.trendDistrictFilter.value !== nextDistrict) {
          els.trendDistrictFilter.value = nextDistrict;
          els.trendSmallDistrictFilter.value = '';
        }

        buildTrendFilters();
        renderTrend();
      }
    );
  }


  if (els.trendSmallDistrictButtons) {

    els.trendSmallDistrictButtons.addEventListener(
      'click',
      e => {
        const button = e.target.closest('[data-trend-small-district]');
        if (!button) {
          return;
        }

        els.trendSmallDistrictFilter.value =
          button.dataset.trendSmallDistrict || '';

        updateTrendSmallDistrictOptions();
        renderTrend();
      }
    );
  }

  /*
   * ========================================
   * 分析篩選：iPhone App 式直接點選按鈕
   * ========================================
   */

  document.addEventListener('click', e => {
    const districtBtn = e.target.closest('[data-analysis-district]');
    if (districtBtn) {
      els.districtFilter.value = districtBtn.dataset.analysisDistrict || '';
      state.selectedAnalysisSmallDistricts = new Set();
      els.smallDistrictFilter.value = '';
      updateSmallDistrictOptions();
      renderAnalysisFilterButtons();
      renderPeople();
      return;
    }
    const smallBtn = e.target.closest('[data-analysis-small]');
    if (smallBtn) {
      const small = smallBtn.dataset.analysisSmall || '';
      if (!small) {
        state.selectedAnalysisSmallDistricts = new Set();
      } else if (state.selectedAnalysisSmallDistricts.has(small)) {
        state.selectedAnalysisSmallDistricts.delete(small);
      } else {
        state.selectedAnalysisSmallDistricts.add(small);
      }
      els.smallDistrictFilter.value = '';
      renderAnalysisFilterButtons();
      renderPeople();
      return;
    }

  });

  document.addEventListener('click', e => {


  });

  /*
   * ========================================
   * 大區
   * ========================================
   */

  els.districtFilter.addEventListener(
    'change',
    () => {

      closeMultiSelects();

      updateSmallDistrictOptions();
      renderAnalysisFilterButtons();

      renderPeople();
    }
  );


  /*
   * ========================================
   * 統計名單設定
   * ========================================
   */

  [
    els.totalAttendanceFilter,
    els.absenceWeeksFilter
  ].forEach(
    el => {

      const refreshPopulation =
        () => {

          closeMultiSelects();

          state.chartType = '';
          state.chartGroup = '';
          state.chartDistrict = '';

          state.selectedPeopleDistricts =
            new Set();

          state.selectedPeopleSmallDistricts =
            new Set();

          renderAll();
        };

      el.addEventListener(
        'change',
        refreshPopulation
      );
    }
  );


  /*
   * ========================================
   * 一般篩選
   * ========================================
   */

  [
    els.searchInput,
    els.smallDistrictFilter
  ].forEach(
    el => {

      el.addEventListener(
        'input',
        () => {

          closeMultiSelects();

          renderAnalysisFilterButtons();
          renderPeople();
        }
      );


      el.addEventListener(
        'change',
        () => {

          closeMultiSelects();

          renderAnalysisFilterButtons();
          renderPeople();
        }
      );


      el.addEventListener(
        'focus',
        () =>
          closeMultiSelects()
      );
    }
  );


  /*
   * ========================================
   * 羣組（隱藏的舊版下拉選單，保留作為程式狀態）
   * ========================================
   */

  els.groupFilterOptions.addEventListener(
    'change',
    e => {

      if (
        !e.target.matches(
          'input[type="checkbox"]'
        )
      ) {
        return;
      }


      if (
        e.target.checked
      ) {

        state.selectedGroups.add(
          e.target.value
        );

      } else {

        state.selectedGroups.delete(
          e.target.value
        );
      }


      updateGroupSummary();
      renderAnalysisFilterButtons();

      renderPeople();
    }
  );


  els.clearGroupFilter.addEventListener(
    'click',
    () => {

      state.selectedGroups =
        new Set();

      buildGroupOptions();
      renderAnalysisFilterButtons();

      renderPeople();
    }
  );


  els.closeGroupFilter.addEventListener(
    'click',
    () => {

      els.groupMultiSelect.open =
        false;
    }
  );


  /*
   * ========================================
   * 聚會情況（隱藏的舊版下拉選單，保留作為程式狀態）
   * ========================================
   */

  els.statusFilterOptions.addEventListener(
    'change',
    e => {

      if (
        !e.target.matches(
          'input[type="checkbox"]'
        )
      ) {
        return;
      }


      if (
        e.target.checked
      ) {

        state.selectedStatuses.add(
          e.target.value
        );

      } else {

        state.selectedStatuses.delete(
          e.target.value
        );
      }


      updateStatusSummary();
      renderAnalysisFilterButtons();

      renderPeople();
    }
  );


  els.clearStatusFilter.addEventListener(
    'click',
    () =>
      setSelectedStatuses([])
  );


  els.closeStatusFilter.addEventListener(
    'click',
    () => {

      els.statusMultiSelect.open =
        false;
    }
  );


  /*
   * ========================================
   * Multi select
   * ========================================
   */

  els.groupMultiSelect.addEventListener(
    'toggle',
    () => {

      if (
        els.groupMultiSelect.open
      ) {

        closeMultiSelects(
          els.groupMultiSelect
        );
      }
    }
  );


  els.statusMultiSelect.addEventListener(
    'toggle',
    () => {

      if (
        els.statusMultiSelect.open
      ) {

        closeMultiSelects(
          els.statusMultiSelect
        );
      }
    }
  );


  document
    .querySelectorAll(
      'select'
    )
    .forEach(
      select => {

        select.addEventListener(
          'pointerdown',
          () =>
            closeMultiSelects()
        );


        select.addEventListener(
          'focus',
          () =>
            closeMultiSelects()
        );
      }
    );


  document.addEventListener(
    'pointerdown',
    e => {

      const insideGroup =
        els.groupMultiSelect.contains(
          e.target
        );


      const insideStatus =
        els.statusMultiSelect.contains(
          e.target
        );


      if (
        !insideGroup &&
        !insideStatus
      ) {

        closeMultiSelects();
      }
    }
  );


  /*
   * ========================================
   * 人員明細：大區 / 小區複選
   * ========================================
   */

  if (els.peopleDistrictOptions) {

    els.peopleDistrictOptions.addEventListener(
      'click',
      e => {

        const button =
          e.target.closest(
            '[data-people-district]'
          );

        if (!button) {
          return;
        }

        const district =
          button.dataset.peopleDistrict || '';

        if (!district) {
          state.selectedPeopleDistricts = new Set();
          state.selectedPeopleSmallDistricts = new Set();
          renderPeople();
          return;
        }

        if (state.selectedPeopleDistricts.has(district)) {
          state.selectedPeopleDistricts.delete(district);
        } else {
          state.selectedPeopleDistricts.add(district);
        }

        renderPeople();
      }
    );
  }


  if (els.peopleSmallDistrictOptions) {

    els.peopleSmallDistrictOptions.addEventListener(
      'click',
      e => {

        const button =
          e.target.closest(
            '[data-people-small-district]'
          );

        if (!button) {
          return;
        }

        const key =
          button.dataset.peopleSmallDistrict || '';

        if (!key) {
          state.selectedPeopleSmallDistricts = new Set();
          renderPeople();
          return;
        }

        if (state.selectedPeopleSmallDistricts.has(key)) {
          state.selectedPeopleSmallDistricts.delete(key);
        } else {
          state.selectedPeopleSmallDistricts.add(key);
        }

        renderPeople();
      }
    );
  }


  if (els.peopleRankOptions) {
    els.peopleRankOptions.addEventListener('click', e => {
      const button = e.target.closest('[data-people-rank]');
      if (!button) return;
      const key = button.dataset.peopleRank || '';
      if (!key) state.selectedPeopleRanks = new Set();
      else if (state.selectedPeopleRanks.has(key)) state.selectedPeopleRanks.delete(key);
      else state.selectedPeopleRanks.add(key);
      renderPeople();
    });
  }


  /*
   * ========================================
   * 圖表 → 人員明細
   * ========================================
   *
   * age-analysis.js 產生的按鈕
   * 都會帶有 .age-filter-trigger。
   */

  document.addEventListener(
    'click',
    e => {

      const trigger =
        e.target.closest(
          '.age-filter-trigger'
        );


      if (
        !trigger
      ) {
        return;
      }


      const group =
        trigger.dataset.ageGroup ||
        '';


      const district =
        trigger.dataset.ageDistrict ||
        '';


      const type =
        trigger.dataset.chartType ||
        'stable';


      if (
        !group
      ) {
        return;
      }


      applyChartFilter(
        type,
        group,
        district
      );
    }
  );


  /*
   * 牧養分析圖重新產生 DOM 後，
   * 恢復目前圖表篩選的選取外觀。
   */

  document.addEventListener(
    'ageAnalysisRendered',
    updateChartFilterUI
  );


  /*
   * 人員明細右上角：
   * 清除篩選
   */

  if (
    els.clearChartFilter
  ) {

    els.clearChartFilter.addEventListener(
      'click',
      clearChartFilter
    );
  }


  /* v1.1.0：名單模式 / 完整模式
     v1.2.0：名單模式隱藏分析篩選與六張牧養分析圖。
     分析篩選看不到，所以大區、小區一律改回「全部」，
     避免名單被看不到的條件篩掉；切回完整模式後維持「全部」。 */
  function resetAnalysisAreaToAll() {
    if (!els.districtFilter.value && !state.selectedAnalysisSmallDistricts.size) return false;
    els.districtFilter.value = '';
    els.smallDistrictFilter.value = '';
    state.selectedAnalysisSmallDistricts = new Set();
    return true;
  }

  function setViewMode(mode, persist = true) {
    const next = mode === 'list' ? 'list' : 'full';
    document.body.classList.toggle('list-mode', next === 'list');
    document.querySelectorAll('[data-view-mode]').forEach(button => {
      const selected = button.dataset.viewMode === next;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
    if (persist) {
      try { localStorage.setItem(LOCAL_VIEW_MODE_KEY, next); } catch (_) {}
    }
    if (next === 'list' && resetAnalysisAreaToAll() && state.rows.length) {
      updateSmallDistrictOptions();
      renderAnalysisFilterButtons();
      renderPeople();
      saveAnalysisSettings();
    }
  }

  document.querySelectorAll('[data-view-mode]').forEach(button => {
    button.addEventListener('click', () => setViewMode(button.dataset.viewMode));
  });

  // 預設為名單模式；使用者自己切換過的模式會被記住。
  try { setViewMode(localStorage.getItem(LOCAL_VIEW_MODE_KEY) || 'list', false); }
  catch (_) { setViewMode('list', false); }

  /* 六張既有牧養分析卡：預設收合，只顯示分析標題。 */
  document.querySelectorAll('.age-analysis-grid .age-panel').forEach((panel, index) => {
    const heading = panel.querySelector('.section-head h2');
    if (!heading) return;
    panel.classList.add('collapsible-analysis', 'analysis-collapsed');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'analysis-collapse-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = `<span class="analysis-collapse-title">${heading.textContent.trim()}</span><span class="analysis-collapse-icon" aria-hidden="true">⌄</span>`;
    toggle.addEventListener('click', () => {
      const shouldCollapse = !panel.classList.contains('analysis-collapsed');
      // v1.1.2：桌機雙欄時，同一列左右兩張分析卡成對展開／收合；手機維持獨立。
      const panels = Array.from(document.querySelectorAll('.age-analysis-grid .age-panel'));
      const panelIndex = panels.indexOf(panel);
      const targets = window.matchMedia('(min-width: 681px)').matches
        ? panels.slice(Math.floor(panelIndex / 2) * 2, Math.floor(panelIndex / 2) * 2 + 2)
        : [panel];
      targets.forEach(target => {
        target.classList.toggle('analysis-collapsed', shouldCollapse);
        const targetToggle = target.querySelector('.analysis-collapse-toggle');
        if (targetToggle) targetToggle.setAttribute('aria-expanded', shouldCollapse ? 'false' : 'true');
      });
    });
    panel.insertBefore(toggle, panel.firstChild);
  });

  /*
   * ========================================
   * 清除全部資料
   * ========================================
   */

  els.clearBtn.addEventListener(
    'click',
    clearData
  );

  // 分析選項有變動時，自動保存上次狀態。
  document.addEventListener('change',scheduleSaveAnalysisSettings);
  document.addEventListener('input',e=>{if(e.target===els.searchInput)scheduleSaveAnalysisSettings();});
  document.addEventListener('click',e=>{if(e.target.closest('button'))setTimeout(scheduleSaveAnalysisSettings,0);});

  // 開啟網頁時自動恢復同一瀏覽器上次保存的資料與分析選項。
  restoreLocalData();

  // 桌機視窗縮放或手機旋轉時，依新的可用寬度重畫趨勢圖。
  let trendResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(trendResizeTimer);
    trendResizeTimer = setTimeout(() => {
      if (!state.rows.length) return;
      renderTrend();
    }, 120);
  });

})();
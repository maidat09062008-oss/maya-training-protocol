/* ============================================================
   MAYA // TRAINING PROTOCOL
   Router, views, lookup, progress, SFX.
   ============================================================ */

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const sfxBtn = document.getElementById('sfx-toggle');

const APP_ID = 'maya-training-protocol';
const PROGRESS_KEY = 'maya2023.progress.v1';
const QUIZ_KEY = 'maya2023.quiz.v1';
const SFX_KEY = 'maya2023.sfx.v1';
const PAGE_SIZE = 150;
const QUIZ_PASS_RATIO = 0.6;

const state = {
  route: { name: 'home', param: '' },
  lessons: null,
  glossary: null,
  commands: null,
  hotkeys: null,
  menus: null,
  lookup: {
    tab: 'commands',
    query: '',
    type: '',
    context: '',
    set: '',
    mods: new Set(),
    visible: PAGE_SIZE,
    selected: null,
  },
};

const cache = new Map();

/* ---------- Utilities ---------- */

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);

const norm = (value) => String(value ?? '').toLowerCase();

const num = (value) => Number(value || 0).toLocaleString('vi-VN');

const pad2 = (value) => String(value).padStart(2, '0');

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function safeGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage bị chặn — bỏ qua, site vẫn chạy */
  }
}

async function loadData(name) {
  if (cache.has(name)) return cache.get(name);
  const response = await fetch(`data/${name}.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status} — data/${name}.json`);
  const data = await response.json();
  cache.set(name, data);
  return data;
}

/* ---------- Toast + copy ---------- */

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 1900);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* thử fallback */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ---------- Progress ---------- */

const storedProgress = safeGet(PROGRESS_KEY, []);
let doneSet = new Set(Array.isArray(storedProgress) ? storedProgress : []);

const storedQuiz = safeGet(QUIZ_KEY, {});
let quizStore = storedQuiz && typeof storedQuiz === 'object' && !Array.isArray(storedQuiz) ? storedQuiz : {};

function isDone(slug) {
  return doneSet.has(slug);
}

function toggleDone(slug) {
  if (doneSet.has(slug)) doneSet.delete(slug);
  else doneSet.add(slug);
  safeSet(PROGRESS_KEY, [...doneSet]);
}

function quizBest(slug) {
  const entry = quizStore[slug];
  return entry && Number.isInteger(entry.best) && Number.isInteger(entry.total) ? entry : null;
}

function saveQuizResult(slug, best, total) {
  const prev = quizBest(slug);
  if (prev && prev.best >= best) return false;
  quizStore[slug] = { best, total, at: new Date().toISOString() };
  safeSet(QUIZ_KEY, quizStore);
  return true;
}

function buildProgressPayload() {
  const quiz = {};
  for (const [slug, entry] of Object.entries(quizStore)) {
    if (!entry || !Number.isInteger(entry.best) || !Number.isInteger(entry.total)) continue;
    quiz[slug] = { best: entry.best, total: entry.total, at: entry.at || null };
  }
  return {
    app: APP_ID,
    version: 1,
    exportedAt: new Date().toISOString(),
    completed: [...doneSet].sort(),
    quiz,
  };
}

function downloadJson(filename, text) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportProgress() {
  const payload = buildProgressPayload();
  const date = new Date().toISOString().slice(0, 10);
  downloadJson(`maya-progress-${date}.json`, JSON.stringify(payload, null, 2));
  toast(`ĐÃ XUẤT // ${payload.completed.length} bài, ${Object.keys(payload.quiz).length} quiz`);
}

async function importProgressFile(file, lessonsData) {
  if (!file) throw new Error('Không có file');
  if (file.size > 2_000_000) throw new Error('File quá lớn (tối đa 2 MB)');

  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('JSON không hợp lệ');
  }
  if (!data || data.app !== APP_ID || data.version !== 1) {
    throw new Error('Không phải file tiến độ của website');
  }

  const known = new Set(flattenAvailable(lessonsData).map((lesson) => lesson.slug));
  const completed = Array.isArray(data.completed)
    ? [...new Set(data.completed.filter((slug) => typeof slug === 'string' && known.has(slug)))]
    : [];

  let quizCount = 0;
  const quiz = data.quiz && typeof data.quiz === 'object' && !Array.isArray(data.quiz) ? data.quiz : {};
  for (const [slug, entry] of Object.entries(quiz)) {
    if (!known.has(slug) || !entry || typeof entry !== 'object') continue;
    const best = Number(entry.best);
    const total = Number(entry.total);
    if (!Number.isInteger(best) || !Number.isInteger(total) || total < 1 || total > 100 || best < 0 || best > total) continue;
    const prev = quizBest(slug);
    if (!prev || best > prev.best) {
      quizStore[slug] = { best, total, at: typeof entry.at === 'string' ? entry.at : new Date().toISOString() };
    }
    quizCount += 1;
  }

  if (!completed.length && !quizCount) throw new Error('Không có dữ liệu hợp lệ');

  completed.forEach((slug) => doneSet.add(slug));
  safeSet(PROGRESS_KEY, [...doneSet]);
  safeSet(QUIZ_KEY, quizStore);
  return { lessons: completed.length, quiz: quizCount };
}

function flattenAvailable(lessonsData) {
  const list = [];
  for (const level of lessonsData.levels) {
    for (const entry of level.lessons) {
      if (entry.status !== 'available') continue;
      const lesson = lessonsData.lessons[entry.slug];
      if (lesson) list.push({ ...lesson, levelName: level.name, levelEn: level.en });
    }
  }
  return list;
}

/* ---------- SFX ---------- */

let sfxOn = safeGet(SFX_KEY, true) !== false;
let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    } catch {
      audioCtx = null;
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}

function tone(freq, duration = 0.05, gain = 0.02, type = 'square') {
  if (!sfxOn) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const now = ctx.currentTime;
    vol.gain.setValueAtTime(0.0001, now);
    vol.gain.linearRampToValueAtTime(gain, now + 0.006);
    vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(vol).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    /* audio lỗi — bỏ qua */
  }
}

function blip() {
  tone(1046, 0.045, 0.018);
}

function chirp() {
  tone(880, 0.06, 0.02);
  setTimeout(() => tone(1318, 0.09, 0.018), 70);
}

function paintSfxBtn() {
  if (!sfxBtn) return;
  sfxBtn.textContent = sfxOn ? 'SFX: ON' : 'SFX: OFF';
  sfxBtn.setAttribute('aria-pressed', String(sfxOn));
}

if (sfxBtn) {
  sfxBtn.addEventListener('click', () => {
    sfxOn = !sfxOn;
    safeSet(SFX_KEY, sfxOn);
    paintSfxBtn();
    if (sfxOn) blip();
  });
}
paintSfxBtn();

/* ---------- Router ---------- */

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  if (!parts.length) return { name: 'home', param: '' };
  if (parts[0] === 'lo-trinh') return { name: 'roadmap', param: '' };
  if (parts[0] === 'bai-hoc') return { name: 'lesson', param: decodeURIComponent(parts[1] || '') };
  if (parts[0] === 'tra-cuu') return { name: 'lookup', param: parts[1] || '' };
  if (parts[0] === 'thuat-ngu') return { name: 'glossary', param: '' };
  return { name: 'notfound', param: parts.join('/') };
}

function setActiveNav(route) {
  const key = route.name === 'lesson' ? 'roadmap' : route.name;
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.nav === key);
  });
}

function bootScreen() {
  return `
    <div class="boot-screen">
      <div class="boot-mark">M</div>
      <p class="micro">INITIALIZING // MAYA_2023_DB</p>
    </div>
  `;
}

function viewHead(kicker, title, sub) {
  return `
    <header class="view-head">
      <div class="view-kicker micro">${esc(kicker)}</div>
      <h1 class="view-title">${title}</h1>
      <p class="view-sub">${sub}</p>
    </header>
  `;
}

function errorView(error) {
  return `
    <section class="panel error-state cut">
      <div class="error-code">ERR</div>
      <h1>MẤT KẾT NỐI DỮ LIỆU</h1>
      <p>${esc(error.message)}</p>
      <p class="micro">Chạy <code>node serve.mjs</code> trong thư mục 04-website rồi tải lại.</p>
      <a class="btn" href="#/">VỀ TỔNG QUAN</a>
    </section>
  `;
}

function notFoundView(message) {
  return `
    <section class="panel error-state cut">
      <div class="error-code">404</div>
      <h1>SIGNAL LOST</h1>
      <p>${esc(message || 'Đường dẫn không tồn tại trong hệ thống.')}</p>
      <a class="btn" href="#/">VỀ TỔNG QUAN</a>
    </section>
  `;
}

async function renderRoute() {
  const route = parseRoute();
  state.route = route;
  setActiveNav(route);
  window.scrollTo(0, 0);

  try {
    if (route.name === 'home') await renderHome();
    else if (route.name === 'roadmap') await renderRoadmap();
    else if (route.name === 'lesson') await renderLesson(route.param);
    else if (route.name === 'lookup') await renderLookup(route.param, true);
    else if (route.name === 'glossary') await renderGlossary();
    else app.innerHTML = notFoundView(`Không tìm thấy "${route.param}".`);
  } catch (error) {
    console.error(error);
    app.innerHTML = errorView(error);
  }
}

/* ---------- Home ---------- */

async function renderHome() {
  app.innerHTML = bootScreen();
  const [meta, lessonsData, glossary] = await Promise.all([
    loadData('meta'),
    loadData('lessons'),
    loadData('glossary'),
  ]);

  const available = flattenAvailable(lessonsData);
  const doneCount = available.filter((lesson) => isDone(lesson.slug)).length;
  const overall = available.length ? Math.round((doneCount / available.length) * 100) : 0;
  const next = available.find((lesson) => !isDone(lesson.slug)) || available[0];

  const levelsHtml = lessonsData.levels
    .map((level, index) => {
      const levelAvailable = level.lessons.filter((entry) => entry.status === 'available');
      const levelDone = levelAvailable.filter((entry) => isDone(entry.slug)).length;
      const pct = levelAvailable.length ? Math.round((levelDone / levelAvailable.length) * 100) : 0;
      return `
        <div class="level-progress-row">
          <span class="level-progress-label">${pad2(index + 1)} ${esc(level.name)}</span>
          <div class="bar"><span style="width:${pct}%"></span></div>
          <span class="level-progress-meta">${levelDone}/${levelAvailable.length}</span>
        </div>
      `;
    })
    .join('');

  const stats = [
    { value: meta.commands, label: 'Lệnh Maya', note: 'CMDS_HELP' },
    { value: meta.hotkeys, label: 'Phím tắt', note: 'MAYA_DEFAULT' },
    { value: meta.menus, label: 'Menu item', note: 'REAL_LABELS' },
    { value: available.length, label: 'Bài học', note: 'AVAILABLE' },
    { value: glossary.terms.length, label: 'Thuật ngữ', note: 'ANH_VI' },
  ];

  const nextHref = next ? `#/bai-hoc/${encodeURIComponent(next.slug)}` : '#/lo-trinh';
  const nextLabel = next ? next.title : 'Xem lộ trình';

  app.innerHTML = `
    <div class="view home-view">
      <section class="hero">
        <div class="hero-kicker micro">// TRAINING_SYSTEM :: BOOT_SEQUENCE_COMPLETE</div>
        <h1 class="hero-title">LÀM CHỦ <span>MAYA</span><br>TỪ CON SỐ 0</h1>
        <div class="hero-actions">
          <a class="btn" href="${nextHref}">BẮT ĐẦU HỌC</a>
          <a class="btn btn-ghost" href="#/tra-cuu">TRA CỨU DỮ LIỆU</a>
        </div>
        <div class="hero-meta">
          <span class="micro">MAYA_2023.3</span>
          <span class="micro">DB_SYNC: PHASE_1</span>
          <span class="micro">UPLINK: LOCAL_ONLY</span>
          <span class="micro amber">NEXT: ${esc(nextLabel).toUpperCase()}</span>
        </div>
      </section>

      <div class="stat-grid">
        ${stats
          .map(
            (stat) => `
              <div class="stat panel">
                <span class="stat-value">${num(stat.value)}</span>
                <span class="stat-label">${esc(stat.label)}</span>
                <span class="stat-note">// ${esc(stat.note)}</span>
              </div>
            `
          )
          .join('')}
      </div>

      <div class="home-grid">
        <section class="panel panel-pad">
          <div class="panel-head">
            <h2 class="panel-title">TIẾN ĐỘ <span>// PROGRESS</span></h2>
            <span class="micro">${doneCount}/${available.length} COMPLETE</span>
          </div>
          <div class="overall-text" style="margin-bottom:10px">
            TỔNG TIẾN ĐỘ: <strong>${overall}%</strong> — ${doneCount}/${available.length} bài
          </div>
          <div class="bar" style="margin-bottom:14px"><span style="width:${overall}%"></span></div>
          ${levelsHtml}
          <div class="progress-transfer">
            <button class="btn btn-sm btn-ghost" type="button" id="export-progress">XUẤT TIẾN ĐỘ</button>
            <button class="btn btn-sm btn-ghost" type="button" id="import-progress">NHẬP TIẾN ĐỘ</button>
            <button class="btn btn-sm btn-danger" type="button" id="reset-progress">XÓA TIẾN ĐỘ</button>
            <input class="is-hidden" id="import-file" type="file" accept="application/json,.json">
            <span class="micro">BACKUP_JSON // LOCAL_ONLY</span>
          </div>
        </section>

        <section class="panel panel-pad">
          <div class="panel-head">
            <h2 class="panel-title">NGUỒN DỮ LIỆU <span>// PHASE_1</span></h2>
            <span class="micro">SYNCED</span>
          </div>
          <div class="data-row">
            <span>Lệnh &amp; flags</span>
            <a href="#/tra-cuu/commands">${num(meta.commands)} →</a>
          </div>
          <div class="data-row">
            <span>Phím tắt Maya_Default</span>
            <a href="#/tra-cuu/hotkeys">${num(meta.hotkeys)} →</a>
          </div>
          <div class="data-row">
            <span>Menu item</span>
            <a href="#/tra-cuu/menus">${num(meta.menus)} →</a>
          </div>
          <div class="data-row">
            <span>Thuật ngữ Anh–Việt</span>
            <a href="#/thuat-ngu">${num(glossary.terms.length)} →</a>
          </div>
          <div class="data-row">
            <span>Lộ trình bài học</span>
            <a href="#/lo-trinh">${num(available.length)} bài →</a>
          </div>
          <p class="detail-note" style="margin-top:14px">
            Dữ liệu dump từ Maya 2023.3 ngày 2026-12-02. Không backend, không tracking.
          </p>
        </section>
      </div>

      <section class="panel panel-pad quickstart">
        <div class="panel-head">
          <h2 class="panel-title">QUY TRÌNH HỌC <span>// 3 BƯỚC</span></h2>
          <span class="micro">SYS.READY // MAYA_2023_DB</span>
        </div>
        <div class="quick-grid">
          <div class="quick-card">
            <span class="quick-no">01</span>
            <h3>HỌC NỀN TẢNG</h3>
            <p>Đi theo lộ trình từ giao diện, transform, modeling đến UV, ánh sáng và render.</p>
          </div>
          <div class="quick-card">
            <span class="quick-no">02</span>
            <h3>LÀM BÀI TẬP</h3>
            <p>Mỗi bài có bài tập và rubric chấm điểm để bạn tự kiểm tra kết quả.</p>
          </div>
          <div class="quick-card">
            <span class="quick-no">03</span>
            <h3>TRA CỨU KHI KẸT</h3>
            <p>Tìm nhanh lệnh, phím tắt và menu item thật của Maya 2023.3.</p>
          </div>
        </div>
      </section>
    </div>
  `;

  document.getElementById('export-progress')?.addEventListener('click', exportProgress);
  document.getElementById('reset-progress')?.addEventListener('click', () => {
    if (!window.confirm('Xóa toàn bộ tiến độ học và điểm quiz trên máy này?')) return;
    doneSet = new Set();
    quizStore = {};
    safeSet(PROGRESS_KEY, []);
    safeSet(QUIZ_KEY, {});
    renderHome();
    toast('ĐÃ XÓA TIẾN ĐỘ // LOCAL_ONLY');
  });
  const importBtn = document.getElementById('import-progress');
  const fileInput = document.getElementById('import-file');
  importBtn?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const result = await importProgressFile(file, lessonsData);
      await renderHome();
      toast(`ĐÃ NHẬP // ${result.lessons} bài, ${result.quiz} quiz`);
    } catch (error) {
      toast(`NHẬP LỖI // ${error.message}`);
      fileInput.value = '';
    }
  });
}

/* ---------- Roadmap ---------- */

async function renderRoadmap() {
  app.innerHTML = bootScreen();
  const lessonsData = await loadData('lessons');
  const available = flattenAvailable(lessonsData);
  const doneCount = available.filter((lesson) => isDone(lesson.slug)).length;
  const overall = available.length ? Math.round((doneCount / available.length) * 100) : 0;

  const levelsHtml = lessonsData.levels
    .map((level, levelIndex) => {
      const levelAvailable = level.lessons.filter((entry) => entry.status === 'available');
      const levelDone = levelAvailable.filter((entry) => isDone(entry.slug)).length;
      const pct = levelAvailable.length ? Math.round((levelDone / levelAvailable.length) * 100) : 0;

      const rows = level.lessons
        .map((entry, index) => {
          const planned = entry.status !== 'available';
          const done = !planned && isDone(entry.slug);
          const stateClass = planned ? 'is-planned' : done ? 'is-done' : 'is-open';
          const stateText = planned ? 'SẮP RA MẮT' : done ? '✓ ĐÃ HỌC' : 'HỌC NGAY';
          const inner = `
            <span class="lesson-no">${pad2(index + 1)}</span>
            <span class="lesson-main">
              <span class="lesson-title">${esc(entry.title)}</span>
              <span class="lesson-sub">${entry.duration} phút · ${planned ? 'PLANNED' : done ? 'COMPLETED' : 'AVAILABLE'}</span>
            </span>
            <span class="lesson-state ${stateClass}">${stateText}</span>
          `;
          if (planned) {
            return `<div class="lesson-row is-planned" aria-disabled="true" title="Sắp ra mắt">${inner}</div>`;
          }
          return `<a class="lesson-row ${done ? 'is-done' : ''}" href="#/bai-hoc/${encodeURIComponent(entry.slug)}">${inner}</a>`;
        })
        .join('');

      return `
        <section class="panel level">
          <div class="level-head">
            <span class="level-index">${pad2(levelIndex + 1)}</span>
            <div>
              <h2 class="level-title">${esc(level.en).toUpperCase()} <span>// ${esc(level.name)}</span></h2>
              <p class="level-desc">${esc(level.description)}</p>
            </div>
            <div class="level-progress">
              <div class="bar"><span style="width:${pct}%"></span></div>
              <div class="level-progress-meta">${levelDone}/${levelAvailable.length} BÀI HOÀN THÀNH · ${pct}%</div>
            </div>
          </div>
          <div class="lesson-list">${rows}</div>
        </section>
      `;
    })
    .join('');

  app.innerHTML = `
    <div class="view roadmap-view">
      ${viewHead(
        '// CURRICULUM_MAP',
        'LỘ TRÌNH <span>ĐÀO TẠO</span>',
        'Bốn cấp độ từ nền tảng đến chuyên nghiệp. Toàn bộ 15 bài đã mở, học theo thứ tự hoặc nhảy tới bài cần.'
      )}
      <div class="panel overall">
        <span class="overall-text">TỔNG TIẾN ĐỘ <strong>${overall}%</strong> · ${doneCount}/${available.length} BÀI</span>
        <div class="bar"><span style="width:${overall}%"></span></div>
        <span class="micro">DATA_STREAM: ACTIVE</span>
      </div>
      <div class="level-list">${levelsHtml}</div>
    </div>
  `;
}

/* ---------- Quiz + sources ---------- */

function buildQuizHtml(slug, quiz) {
  const questions = quiz?.questions || [];
  if (!questions.length) return '';
  const best = quizBest(slug);
  const passMark = Math.ceil(questions.length * QUIZ_PASS_RATIO);
  return `
    <section class="panel quiz" id="lesson-quiz">
      <div class="panel-head">
        <h2 class="panel-title">KIỂM TRA NHANH <span>// QUIZ</span></h2>
        <span class="micro" id="quiz-best">${best ? `BEST: ${best.best}/${best.total}` : 'BEST: —'}</span>
      </div>
      <p class="quiz-note">Chọn một đáp án mỗi câu. Đạt khi đúng ít nhất ${passMark}/${questions.length} câu. Kết quả cao nhất được lưu trên máy.</p>
      <form id="quiz-form">
        <ol class="quiz-list">
          ${questions
            .map(
              (question, qIndex) => `
                <li class="quiz-question" data-q="${qIndex}">
                  <p class="quiz-prompt"><span class="quiz-no">${pad2(qIndex + 1)}</span>${esc(question.q)}</p>
                  <div class="quiz-options">
                    ${(question.options || [])
                      .map(
                        (option, oIndex) => `
                          <label class="quiz-option" data-option="${oIndex}">
                            <input type="radio" name="quiz-${esc(slug)}-q${qIndex}" value="${oIndex}">
                            <span class="quiz-option-text">${String.fromCharCode(65 + oIndex)}. ${esc(option)}</span>
                          </label>
                        `
                      )
                      .join('')}
                  </div>
                  <p class="quiz-explain" hidden>${esc(question.explain || '')}</p>
                </li>
              `
            )
            .join('')}
        </ol>
        <div class="quiz-actions">
          <button class="btn" type="submit">CHẤM ĐIỂM</button>
          <button class="btn btn-ghost" type="button" id="quiz-reset">LÀM LẠI</button>
          <span class="quiz-result" id="quiz-result" aria-live="polite"></span>
        </div>
      </form>
    </section>
  `;
}

function initQuiz(slug, quiz) {
  const form = document.getElementById('quiz-form');
  if (!form) return;
  const questions = quiz.questions || [];
  const passMark = Math.ceil(questions.length * QUIZ_PASS_RATIO);
  const resultEl = document.getElementById('quiz-result');
  const bestEl = document.getElementById('quiz-best');

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = questions.map((_, index) => form.querySelector(`input[name="quiz-${slug}-q${index}"]:checked`));
    if (picked.some((input) => !input)) {
      toast('TRẢ LỜI ĐỦ CÁC CÂU TRƯỚC KHI CHẤM');
      return;
    }

    let score = 0;
    questions.forEach((question, index) => {
      const chosen = Number(picked[index].value);
      const item = form.querySelector(`[data-q="${index}"]`);
      item.classList.add('is-graded');
      item.querySelectorAll('.quiz-option').forEach((label, optionIndex) => {
        label.classList.toggle('is-correct', optionIndex === question.answer);
        label.classList.toggle('is-wrong', optionIndex === chosen && chosen !== question.answer);
        const input = label.querySelector('input');
        if (input) input.disabled = true;
      });
      const explain = item.querySelector('.quiz-explain');
      if (explain) explain.hidden = false;
      if (chosen === question.answer) score += 1;
    });

    const passed = score >= passMark;
    resultEl.textContent = `${score}/${questions.length} — ${passed ? 'ĐẠT' : 'CHƯA ĐẠT'}`;
    resultEl.classList.toggle('is-pass', passed);
    resultEl.classList.toggle('is-fail', !passed);

    if (saveQuizResult(slug, score, questions.length)) {
      const best = quizBest(slug);
      if (bestEl) bestEl.textContent = `BEST: ${best.best}/${best.total}`;
      const sideQuiz = document.getElementById('side-quiz');
      if (sideQuiz) sideQuiz.textContent = `${best.best}/${best.total}`;
    }
    if (passed) chirp();
    else blip();
    toast(`${passed ? 'QUIZ ĐẠT' : 'QUIZ CHƯA ĐẠT'} // ${score}/${questions.length}`);
  });

  document.getElementById('quiz-reset')?.addEventListener('click', () => {
    form.reset();
    form.querySelectorAll('.quiz-question').forEach((item) => {
      item.classList.remove('is-graded');
      item.querySelectorAll('.quiz-option').forEach((label) => label.classList.remove('is-correct', 'is-wrong'));
      item.querySelectorAll('input').forEach((input) => {
        input.disabled = false;
      });
      const explain = item.querySelector('.quiz-explain');
      if (explain) explain.hidden = true;
    });
    resultEl.textContent = '';
    resultEl.classList.remove('is-pass', 'is-fail');
    form.querySelector('input')?.focus();
  });
}

function buildSourcesHtml(slug, sources) {
  const list = (sources || [])
    .filter((source) => Array.isArray(source.lessons) && source.lessons.includes(slug))
    .sort(
      (a, b) =>
        ({ A: 0, B: 1, C: 2 }[a.reliability] ?? 3) - ({ A: 0, B: 1, C: 2 }[b.reliability] ?? 3) ||
        String(a.title).localeCompare(String(b.title), 'vi')
    );
  if (!list.length) return '';
  const checked = list
    .map((source) => source.checked_date)
    .filter(Boolean)
    .sort()
    .pop();

  return `
    <section class="panel sources" id="lesson-sources">
      <div class="panel-head">
        <h2 class="panel-title">NGUỒN THAM KHẢO <span>// SOURCES</span></h2>
        <span class="micro">${list.length} VERIFIED${checked ? ` // ${esc(checked)}` : ''}</span>
      </div>
      <ol class="source-list">
        ${list
          .map(
            (source) => `
              <li class="source-item">
                <div class="source-head">
                  <a class="source-title" href="${/^https:\/\//i.test(source.url || '') ? esc(source.url) : '#'}" target="_blank" rel="noopener noreferrer">${esc(source.title)} <span aria-hidden="true">↗</span></a>
                  <span class="tag tag-cyan source-badge is-${esc(String(source.reliability).toLowerCase())}">${esc(source.reliability)}</span>
                </div>
                <div class="source-meta">
                  <span>${esc(source.publisher)}</span>
                  <span>·</span>
                  <span>${esc(source.type)}</span>
                  <span>·</span>
                  <span>${esc(String(source.lang).toUpperCase())}</span>
                  <span>·</span>
                  <span>${esc(source.version_fit)}</span>
                </div>
                <p class="source-note">${esc(source.note)}</p>
              </li>
            `
          )
          .join('')}
      </ol>
    </section>
  `;
}

/* ---------- Lesson ---------- */

async function renderLesson(slug) {
  app.innerHTML = bootScreen();
  if (!slug) {
    app.innerHTML = notFoundView('Thiếu mã bài học.');
    return;
  }

  const [lessonsData, quizzesData, sourcesData] = await Promise.all([
    loadData('lessons'),
    loadData('quizzes').catch(() => ({ quizzes: {} })),
    loadData('sources').catch(() => ({ sources: [] })),
  ]);
  const lesson = lessonsData.lessons[slug];
  if (!lesson) {
    app.innerHTML = notFoundView(`Không tìm thấy bài học "${slug}".`);
    return;
  }

  const level = lessonsData.levels.find((item) => item.id === lesson.level);
  const levelIndex = lessonsData.levels.findIndex((item) => item.id === lesson.level);
  const available = flattenAvailable(lessonsData);
  const position = available.findIndex((item) => item.slug === slug);
  const prev = position > 0 ? available[position - 1] : null;
  const next = position >= 0 && position < available.length - 1 ? available[position + 1] : null;

  const sectionsHtml = (lesson.sections || [])
    .map(
      (section) => `
        <section class="panel content-section">
          <h2>${esc(section.heading)}</h2>
          ${section.body || ''}
        </section>
      `
    )
    .join('');

  const exercise = lesson.exercise || {};
  const exerciseHtml = `
    <section class="panel exercise">
      <div class="panel-head">
        <h2 class="panel-title">BÀI TẬP <span>// EXERCISE</span></h2>
        <span class="micro amber">${esc(exercise.title || 'THỰC HÀNH')}</span>
      </div>
      <p class="exercise-brief">${esc(exercise.brief || '')}</p>
      <ol class="exercise-steps">
        ${(exercise.steps || []).map((step) => `<li>${esc(step)}</li>`).join('')}
      </ol>
      <div class="exercise-deliverable">
        <strong>SẢN PHẨM CẦN NỘP:</strong> ${esc(exercise.deliverable || '')}
      </div>
    </section>
  `;

  const rubric = lesson.rubric || [];
  const rubricTotal = rubric.reduce((sum, item) => sum + Number(item.weight || 0), 0);
  const rubricHtml = `
    <section class="panel rubric-wrap">
      <div class="panel-head">
        <h2 class="panel-title">TIÊU CHÍ CHẤM <span>// RUBRIC</span></h2>
        <span class="micro">TỰ CHẤM / 100</span>
      </div>
      <table class="rubric-table">
        <thead>
          <tr><th>Tiêu chí</th><th>Mô tả</th><th>Trọng số</th></tr>
        </thead>
        <tbody>
          ${rubric
            .map(
              (item) => `
                <tr>
                  <td>${esc(item.criterion)}</td>
                  <td>${esc(item.description)}</td>
                  <td class="rubric-weight">${Number(item.weight || 0)}%</td>
                </tr>
              `
            )
            .join('')}
          <tr class="is-total"><td colspan="2">TỔNG</td><td>${rubricTotal}%</td></tr>
        </tbody>
      </table>
    </section>
  `;

  const quiz = quizzesData?.quizzes?.[slug] || null;
  const quizHtml = quiz ? buildQuizHtml(slug, quiz) : '';
  const sourcesHtml = buildSourcesHtml(slug, sourcesData?.sources || []);
  const sourceCount = (sourcesData?.sources || []).filter((source) => Array.isArray(source.lessons) && source.lessons.includes(slug)).length;
  const bestQuiz = quizBest(slug);

  const objectives = (lesson.objectives || [])
    .map((objective) => `<li>${esc(objective)}</li>`)
    .join('');

  const terms = (lesson.terms || [])
    .map(
      (term) => `
        <span class="term-item"><strong>${esc(term.en)}</strong> <span>${esc(term.vi)}</span></span>
      `
    )
    .join('');

  const done = isDone(slug);
  const order = lesson.order || position + 1;

  const prevHtml = prev
    ? `<a class="lesson-nav-link" href="#/bai-hoc/${encodeURIComponent(prev.slug)}">
         <span class="lesson-nav-label">← BÀI TRƯỚC</span>
         <span class="lesson-nav-title">${esc(prev.title)}</span>
       </a>`
    : '<span></span>';

  const nextHtml = next
    ? `<a class="lesson-nav-link is-next" href="#/bai-hoc/${encodeURIComponent(next.slug)}">
         <span class="lesson-nav-label">BÀI TIẾP →</span>
         <span class="lesson-nav-title">${esc(next.title)}</span>
       </a>`
    : `<a class="lesson-nav-link is-next" href="#/lo-trinh">
         <span class="lesson-nav-label">HOÀN TẤT →</span>
         <span class="lesson-nav-title">Xem lại lộ trình</span>
       </a>`;

  app.innerHTML = `
    <div class="view lesson-view">
      <nav class="breadcrumb micro" aria-label="Breadcrumb">
        <a href="#/lo-trinh">LỘ TRÌNH</a>
        <span>/</span>
        <span>${esc((level?.en || lesson.level).toUpperCase())}</span>
        <span>/</span>
        <span>BÀI ${pad2(order)}</span>
      </nav>

      <header class="panel lesson-head">
        <div class="lesson-kicker micro">LESSON_${pad2(order)} // ${esc((level?.en || lesson.level).toUpperCase())}_${pad2(levelIndex + 1)}</div>
        <h1 class="lesson-title">${esc(lesson.title)}</h1>
        <p class="lesson-summary">${esc(lesson.summary)}</p>
        <div class="lesson-meta">
          <span class="tag tag-cyan">${lesson.duration} PHÚT</span>
          <span class="tag">${esc(level?.name || lesson.level)}</span>
          <span class="tag" id="lesson-status">${done ? 'COMPLETED' : 'IN_PROGRESS'}</span>
        </div>
        <button id="mark-complete" class="btn ${done ? 'is-complete' : ''}" type="button">
          ${done ? '✓ ĐÃ HOÀN THÀNH — BẤM ĐỂ BỎ' : 'ĐÁNH DẤU HOÀN THÀNH'}
        </button>
      </header>

      <div class="lesson-layout">
        <div class="lesson-body">
          ${sectionsHtml}
          ${exerciseHtml}
          ${quizHtml}
          ${rubricHtml}
          ${sourcesHtml}
        </div>

        <aside class="lesson-side">
          <div class="panel side-panel">
            <h3 class="side-title">MỤC TIÊU // OBJECTIVES</h3>
            <ul class="objective-list">${objectives}</ul>
          </div>
          <div class="panel side-panel">
            <h3 class="side-title">THUẬT NGỮ // TERMS</h3>
            <div class="term-list">${terms || '<span class="micro">ĐANG CẬP NHẬT</span>'}</div>
          </div>
          <div class="panel side-panel">
            <h3 class="side-title">TRẠNG THÁI // STATUS</h3>
            <div class="side-status">
              <div class="side-status-row"><span>BÀI HỌC</span><strong>${pad2(order)} / ${pad2(available.length)}</strong></div>
              <div class="side-status-row"><span>THỜI LƯỢNG</span><strong>${lesson.duration} PHÚT</strong></div>
              <div class="side-status-row"><span>CẤP ĐỘ</span><strong>${esc(level?.name || lesson.level)}</strong></div>
              ${quiz ? `<div class="side-status-row"><span>QUIZ</span><strong id="side-quiz">${bestQuiz ? `${bestQuiz.best}/${bestQuiz.total}` : '—'}</strong></div>` : ''}
              ${sourceCount ? `<div class="side-status-row"><span>NGUỒN</span><strong>${sourceCount}</strong></div>` : ''}
            </div>
          </div>
        </aside>
      </div>

      <nav class="lesson-nav" aria-label="Điều hướng bài học">
        ${prevHtml}
        ${nextHtml}
      </nav>
    </div>
  `;

  const markBtn = document.getElementById('mark-complete');
  const statusEl = document.getElementById('lesson-status');

  function paintComplete() {
    const completed = isDone(slug);
    markBtn.classList.toggle('is-complete', completed);
    markBtn.textContent = completed ? '✓ ĐÃ HOÀN THÀNH — BẤM ĐỂ BỎ' : 'ĐÁNH DẤU HOÀN THÀNH';
    if (statusEl) statusEl.textContent = completed ? 'COMPLETED' : 'IN_PROGRESS';
  }

  markBtn.addEventListener('click', () => {
    const nowDone = !isDone(slug);
    toggleDone(slug);
    paintComplete();
    toast(nowDone ? 'ĐÃ GHI NHẬN HOÀN THÀNH // ' + lesson.title : 'ĐÃ BỎ ĐÁNH DẤU // ' + lesson.title);
    if (nowDone) chirp();
    else blip();
  });

  if (quiz) initQuiz(slug, quiz);
}

/* ---------- Lookup ---------- */

const LOOKUP_TABS = [
  { id: 'commands', label: 'Lệnh', data: 'commands' },
  { id: 'hotkeys', label: 'Phím tắt', data: 'hotkeys' },
  { id: 'menus', label: 'Menu', data: 'menus' },
];

function prepareLookupData() {
  if (!state.commands) {
    state.commands = state.rawCommands.map((item, index) => ({
      ...item,
      _id: `c${index}`,
      _search: norm([item.name, item.synopsis, item.type, item.flags.map((flag) => flag.join(' ')).join(' ')].join(' ')),
    }));
  }
  if (!state.hotkeys) {
    state.hotkeys = state.rawHotkeys.map((item, index) => ({
      ...item,
      _id: `h${index}`,
      _search: norm([item.shortcut, item.name, item.context, item.kind, item.modifiers.join(' ')].join(' ')),
    }));
  }
  if (!state.menus) {
    state.menus = state.rawMenus.map((item, index) => ({
      ...item,
      _id: `m${index}`,
      _search: norm([item.label, item.command, item.annotation, item.menu, item.set].join(' ')),
    }));
  }
}

function lookupTotal() {
  if (state.lookup.tab === 'commands') return state.commands.length;
  if (state.lookup.tab === 'hotkeys') return state.hotkeys.length;
  return state.menus.length;
}

function lookupFiltered() {
  const tokens = state.lookup.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const match = (item) => tokens.every((token) => item._search.includes(token));

  if (state.lookup.tab === 'commands') {
    return state.commands.filter((item) => {
      if (state.lookup.type && item.type !== state.lookup.type) return false;
      return match(item);
    });
  }
  if (state.lookup.tab === 'hotkeys') {
    return state.hotkeys.filter((item) => {
      if (state.lookup.context === '__global__') {
        if (item.context) return false;
      } else if (state.lookup.context && item.context !== state.lookup.context) {
        return false;
      }
      if (state.lookup.mods.size && ![...state.lookup.mods].every((mod) => item.modifiers.includes(mod))) {
        return false;
      }
      return match(item);
    });
  }
  return state.menus.filter((item) => {
    if (state.lookup.set && !item.set.split(' / ').includes(state.lookup.set)) return false;
    return match(item);
  });
}

function filterOptions() {
  if (state.lookup.tab === 'commands') {
    const types = [...new Set(state.commands.map((item) => item.type).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return `
      <label class="filter-field">Loại lệnh
        <select id="filter-type" class="filter-select">
          <option value="">Tất cả</option>
          ${types.map((type) => `<option value="${esc(type)}" ${state.lookup.type === type ? 'selected' : ''}>${esc(type)}</option>`).join('')}
        </select>
      </label>
    `;
  }
  if (state.lookup.tab === 'hotkeys') {
    const contexts = [...new Set(state.hotkeys.map((item) => item.context).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return `
      <label class="filter-field">Context
        <select id="filter-context" class="filter-select">
          <option value="">Tất cả</option>
          <option value="__global__" ${state.lookup.context === '__global__' ? 'selected' : ''}>Global</option>
          ${contexts.map((context) => `<option value="${esc(context)}" ${state.lookup.context === context ? 'selected' : ''}>${esc(context)}</option>`).join('')}
        </select>
      </label>
      <div class="chips" role="group" aria-label="Lọc theo modifier">
        ${['ctrl', 'alt', 'shift']
          .map(
            (mod) => `<label class="chip"><input type="checkbox" data-mod="${mod}" ${state.lookup.mods.has(mod) ? 'checked' : ''}> ${mod[0].toUpperCase() + mod.slice(1)}</label>`
          )
          .join('')}
      </div>
    `;
  }
  const sets = [...new Set(state.menus.flatMap((item) => item.set.split(' / ')))].sort((a, b) => a.localeCompare(b));
  return `
    <label class="filter-field">Menu set
      <select id="filter-set" class="filter-select">
        <option value="">Tất cả</option>
        ${sets.map((set) => `<option value="${esc(set)}" ${state.lookup.set === set ? 'selected' : ''}>${esc(set)}</option>`).join('')}
      </select>
    </label>
  `;
}

function searchPlaceholder() {
  if (state.lookup.tab === 'commands') return 'Tìm lệnh, synopsis, flag…';
  if (state.lookup.tab === 'hotkeys') return 'Tìm phím tắt, tên lệnh, context…';
  return 'Tìm menu, lệnh MEL, mô tả…';
}

function lookupRow(item) {
  const selected = item._id === state.lookup.selected;
  const attrs = `class="hud-row ${state.lookup.tab === 'commands' || state.lookup.tab === 'menus' ? 'hud-row-command' : ''} ${selected ? 'is-selected' : ''}" role="option" tabindex="-1" aria-selected="${selected}" data-id="${item._id}"`;

  if (state.lookup.tab === 'commands') {
    return `<div ${attrs}>
      <span class="row-main">
        <span class="row-title mono">${esc(item.name)}</span>
        <span class="row-sub">${esc(item.synopsis || 'Không có mô tả')}</span>
      </span>
      <span class="row-badge">${item.flags.length ? `${item.flags.length} FLAGS` : 'NO_FLAGS'}</span>
    </div>`;
  }
  if (state.lookup.tab === 'hotkeys') {
    return `<div ${attrs}>
      <span class="row-key"><span class="keycap">${esc(item.shortcut)}</span></span>
      <span class="row-main">
        <span class="row-title">${esc(item.name)}</span>
        <span class="row-sub">${esc(item.context || 'Global')} · ${item.kind === 'release' ? 'RELEASE' : 'PRESS'}</span>
      </span>
      <span class="row-badge">${item.modifiers.length ? esc(item.modifiers.join('+').toUpperCase()) : '—'}</span>
    </div>`;
  }
  return `<div ${attrs}>
    <span class="row-main">
      <span class="row-title">${esc(item.label)}</span>
      <span class="row-sub">${esc(item.set)} / ${esc(item.menu)} · ${esc(item.command)}</span>
    </span>
    <span class="row-badge">${item.optionBox ? 'OPT' : 'MEL'}</span>
  </div>`;
}

function lookupEmptyDetail() {
  return `
    <div class="detail-empty">
      <div class="detail-empty-icon" aria-hidden="true">⌘</div>
      <p>Chọn một mục để xem chi tiết</p>
      <p class="micro">↑ ↓ DI CHUYỂN · ENTER CHỌN</p>
    </div>
  `;
}

function renderLookupDetail(item) {
  const detail = document.getElementById('lookup-detail');
  if (!detail) return;

  if (!item) {
    detail.innerHTML = lookupEmptyDetail();
    return;
  }

  let body = '';
  if (state.lookup.tab === 'commands') {
    const flags = item.flags || [];
    body = `
      <div class="detail-kicker micro">LỆNH // CMD_HELP</div>
      <h2 class="detail-title mono">${esc(item.name)}</h2>
      <p class="detail-synopsis">${esc(item.synopsis || 'Không có synopsis.')}</p>
      <div class="detail-meta">
        <span class="meta-pill">Loại: <strong>${esc(item.type || '—')}</strong></span>
        <span class="meta-pill">Flags: <strong>${flags.length}</strong></span>
      </div>
      <div class="detail-actions">
        <button class="btn btn-sm" type="button" data-copy="${esc(item.name)}">COPY TÊN LỆNH</button>
      </div>
      <div class="flags-title">FLAGS</div>
      ${
        flags.length
          ? `<div class="flags-wrap"><table class="flags-table">
               <thead><tr><th>Short</th><th>Long</th><th>Tham số</th></tr></thead>
               <tbody>${flags
                 .map(([short, long, arg]) => `<tr><td>${esc(short || '—')}</td><td>${esc(long || '—')}</td><td>${esc(arg || '—')}</td></tr>`)
                 .join('')}</tbody>
             </table></div>`
          : '<p class="detail-note">Lệnh này không có flag.</p>'
      }
      <p class="detail-note">Nguồn: <code>cmds.help()</code> · Maya 2023.3.</p>
    `;
  } else if (state.lookup.tab === 'hotkeys') {
    const modifiers = item.modifiers.length
      ? item.modifiers.map((mod) => mod[0].toUpperCase() + mod.slice(1)).join(' + ')
      : 'Không';
    body = `
      <div class="detail-kicker micro">PHÍM TẮT // HOTKEY</div>
      <div class="shortcut-big"><span class="keycap keycap-lg">${esc(item.shortcut)}</span></div>
      <h2 class="detail-title">${esc(item.name)}</h2>
      <div class="detail-meta">
        <span class="meta-pill">Context: <strong>${esc(item.context || 'Global')}</strong></span>
        <span class="meta-pill">Kiểu: <strong>${item.kind === 'release' ? 'Release' : 'Press'}</strong></span>
        <span class="meta-pill">Modifier: <strong>${esc(modifiers)}</strong></span>
      </div>
      <div class="detail-actions">
        <button class="btn btn-sm" type="button" data-copy="${esc(item.shortcut)}">COPY TỔ HỢP PHÍM</button>
        <button class="btn btn-sm btn-ghost" type="button" data-copy="${esc(item.name)}">COPY TÊN LỆNH</button>
      </div>
      <p class="detail-note">
        Tên lệnh là <code>nameCommand</code> trong Maya, lấy từ hotkey set
        <code>Maya_Default</code>.
      </p>
    `;
  } else {
    body = `
      <div class="detail-kicker micro">MENU // ${esc(item.set)}</div>
      <h2 class="detail-title">${esc(item.label)}</h2>
      <p class="detail-synopsis">${esc(item.command)}</p>
      <div class="detail-meta">
        <span class="meta-pill">Menu: <strong>${esc(item.menu)}</strong></span>
        <span class="meta-pill">Set: <strong>${esc(item.set)}</strong></span>
        ${item.optionBox ? '<span class="meta-pill">Option box</span>' : ''}
      </div>
      <div class="detail-actions">
        <button class="btn btn-sm" type="button" data-copy="${esc(item.command)}">COPY LỆNH MEL</button>
      </div>
      ${item.annotation ? `<p class="detail-note">${esc(item.annotation)}</p>` : ''}
      <p class="detail-note">Menu item thật của Maya 2023.3. Command là MEL, dùng được trong Script Editor.</p>
    `;
  }

  detail.innerHTML = `
    <button class="detail-close" type="button" data-close aria-label="Đóng chi tiết">×</button>
    <span class="micro tr">DATA_STREAM: ACTIVE</span>${body}
  `;
}

function pulseDetail() {
  const detail = document.getElementById('lookup-detail');
  if (!detail) return;
  detail.classList.remove('is-pulsing');
  void detail.offsetWidth;
  detail.classList.add('is-pulsing');
}

function renderLookupResults() {
  const list = document.getElementById('lookup-list');
  if (!list) return;

  const items = lookupFiltered();
  const total = lookupTotal();
  const visible = Math.min(state.lookup.visible, items.length);
  const status = document.getElementById('lookup-status');
  const rail = document.getElementById('list-rail-count');

  if (rail) rail.textContent = `${num(items.length)} RECORDS`;

  if (status) {
    status.innerHTML =
      items.length === total
        ? `<span><strong>${num(total)}</strong> ${state.lookup.tab === 'hotkeys' ? 'phím tắt' : state.lookup.tab === 'menus' ? 'menu item' : 'lệnh'}</span>`
        : `<span>Tìm thấy <strong>${num(items.length)}</strong> / ${num(total)} · đang hiện ${num(visible)}</span>`;
  }

  if (!items.length) {
    list.innerHTML = `<div class="empty-state"><strong>KHÔNG TÌM THẤY</strong>Thử từ khóa khác hoặc xóa lọc.</div>`;
  } else {
    list.innerHTML = items.slice(0, visible).map(lookupRow).join('');
  }

  const more = document.getElementById('lookup-more');
  if (more) {
    const hasMore = items.length > visible;
    more.classList.toggle('is-hidden', !hasMore);
    if (hasMore) more.textContent = `HIỂN THỊ THÊM // CÒN ${num(items.length - visible)}`;
  }
}

function selectLookup(id, focusRow = false) {
  const items = lookupFiltered();
  const item = items.find((candidate) => candidate._id === id);
  if (!item) return;

  state.lookup.selected = id;
  const list = document.getElementById('lookup-list');
  if (list) {
    for (const row of list.querySelectorAll('.hud-row')) {
      const selected = row.dataset.id === id;
      row.classList.toggle('is-selected', selected);
      row.setAttribute('aria-selected', String(selected));
    }
  }
  renderLookupDetail(item);
  pulseDetail();
  blip();

  if (window.matchMedia('(max-width: 900px)').matches) {
    document.getElementById('lookup-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (focusRow && list) {
    const row = list.querySelector(`.hud-row[data-id="${id}"]`);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    }
  }
}

function lookupKeyNav(event) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) return;
  event.preventDefault();

  const items = lookupFiltered();
  if (!items.length) return;

  let index = items.findIndex((item) => item._id === state.lookup.selected);
  if (event.key === 'Home') index = 0;
  else if (event.key === 'End') index = items.length - 1;
  else if (event.key === 'ArrowDown') index = Math.min(items.length - 1, index + 1);
  else if (event.key === 'ArrowUp') index = Math.max(0, index - 1);
  else if (event.key === 'Enter') {
    if (index >= 0) selectLookup(items[index]._id, true);
    return;
  }

  if (index < 0) index = 0;
  if (index >= state.lookup.visible) {
    state.lookup.visible = index + 1;
    renderLookupResults();
  }
  selectLookup(items[index]._id, true);
}

async function renderLookup(tabParam, reset) {
  app.innerHTML = bootScreen();

  const [rawCommands, rawHotkeys, rawMenus] = await Promise.all([
    loadData('commands'),
    loadData('hotkeys'),
    loadData('menus'),
  ]);
  state.rawCommands = rawCommands;
  state.rawHotkeys = rawHotkeys;
  state.rawMenus = rawMenus;
  prepareLookupData();

  if (LOOKUP_TABS.some((tab) => tab.id === tabParam)) state.lookup.tab = tabParam;
  if (reset) {
    state.lookup.query = '';
    state.lookup.type = '';
    state.lookup.context = '';
    state.lookup.set = '';
    state.lookup.mods = new Set();
    state.lookup.visible = PAGE_SIZE;
    state.lookup.selected = null;
  }

  const counts = {
    commands: state.commands.length,
    hotkeys: state.hotkeys.length,
    menus: state.menus.length,
  };

  app.innerHTML = `
    <div class="view lookup-view">
      ${viewHead(
        '// DATABASE_QUERY',
        'TRA CỨU <span>DỮ LIỆU</span>',
        'Tìm nhanh lệnh, phím tắt và menu item thật của Maya 2023.3. Dùng ↑ ↓ để di chuyển, Enter để chọn.'
      )}

      <div class="lookup-tabs" role="tablist" aria-label="Loại dữ liệu">
        ${LOOKUP_TABS.map(
          (tab) => `
            <button class="lookup-tab ${state.lookup.tab === tab.id ? 'is-active' : ''}" type="button" role="tab" aria-selected="${state.lookup.tab === tab.id}" data-lookup-tab="${tab.id}">
              ${esc(tab.label)} <span class="tab-count">${num(counts[tab.id])}</span>
            </button>
          `
        ).join('')}
      </div>

      <section class="lookup-toolbar panel">
        <div class="search-frame">
          <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10.5 3a7.5 7.5 0 1 0 4.55 13.46l4.24 4.25 1.42-1.42-4.25-4.24A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z"/>
          </svg>
          <input id="lookup-search" class="search-input" type="search" placeholder="${esc(searchPlaceholder())}" autocomplete="off" spellcheck="false" aria-label="Tìm kiếm">
          <span class="search-hint">/</span>
        </div>
        <div class="filters" id="lookup-filters">${filterOptions()}</div>
      </section>

      <div class="lookup-status" id="lookup-status"></div>

      <div class="lookup-grid">
        <div class="panel list-panel">
          <div class="list-rail">
            <span class="micro">QUERY_STREAM // ACTIVE</span>
            <span class="micro" id="list-rail-count"></span>
          </div>
          <div id="lookup-list" class="hud-list" role="listbox" aria-label="Kết quả tra cứu" tabindex="0"></div>
          <button id="lookup-more" class="load-more is-hidden" type="button">HIỂN THỊ THÊM</button>
        </div>

        <aside class="detail-wrap">
          <span class="reticle tl" aria-hidden="true"></span>
          <span class="reticle tr" aria-hidden="true"></span>
          <span class="reticle bl" aria-hidden="true"></span>
          <span class="reticle br" aria-hidden="true"></span>
          <div id="lookup-detail" class="detail" aria-live="polite">${lookupEmptyDetail()}</div>
        </aside>
      </div>
    </div>
  `;

  renderLookupResults();

  /* Tab switching */
  document.querySelectorAll('[data-lookup-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const tab = button.dataset.lookupTab;
      if (tab === state.lookup.tab) return;
      history.replaceState(null, '', `#/tra-cuu/${tab}`);
      renderLookup(tab, true);
    });
  });

  /* Search */
  const search = document.getElementById('lookup-search');
  const runSearch = debounce(() => {
    state.lookup.query = search.value;
    state.lookup.visible = PAGE_SIZE;
    state.lookup.selected = null;
    renderLookupDetail(null);
    renderLookupResults();
  }, 100);
  search.addEventListener('input', runSearch);
  search.addEventListener('keydown', (event) => {
    if ((event.key === 'ArrowDown' || event.key === 'Enter') && lookupFiltered().length) {
      event.preventDefault();
      document.getElementById('lookup-list')?.focus();
      selectLookup(lookupFiltered()[0]._id, true);
      return;
    }
    if (event.key !== 'Escape') return;
    if (search.value) {
      search.value = '';
      state.lookup.query = '';
      state.lookup.visible = PAGE_SIZE;
      state.lookup.selected = null;
      renderLookupDetail(null);
      renderLookupResults();
    } else {
      search.blur();
    }
  });

  /* Filters */
  const filterType = document.getElementById('filter-type');
  if (filterType) {
    filterType.addEventListener('change', () => {
      state.lookup.type = filterType.value;
      state.lookup.visible = PAGE_SIZE;
      state.lookup.selected = null;
      renderLookupDetail(null);
      renderLookupResults();
    });
  }

  const filterContext = document.getElementById('filter-context');
  if (filterContext) {
    filterContext.addEventListener('change', () => {
      state.lookup.context = filterContext.value;
      state.lookup.visible = PAGE_SIZE;
      state.lookup.selected = null;
      renderLookupDetail(null);
      renderLookupResults();
    });
  }

  const filterSet = document.getElementById('filter-set');
  if (filterSet) {
    filterSet.addEventListener('change', () => {
      state.lookup.set = filterSet.value;
      state.lookup.visible = PAGE_SIZE;
      state.lookup.selected = null;
      renderLookupDetail(null);
      renderLookupResults();
    });
  }

  document.querySelectorAll('[data-mod]').forEach((chip) => {
    chip.addEventListener('change', () => {
      if (chip.checked) state.lookup.mods.add(chip.dataset.mod);
      else state.lookup.mods.delete(chip.dataset.mod);
      state.lookup.visible = PAGE_SIZE;
      state.lookup.selected = null;
      renderLookupDetail(null);
      renderLookupResults();
    });
  });

  /* List */
  const list = document.getElementById('lookup-list');
  list.addEventListener('click', (event) => {
    const row = event.target.closest('.hud-row');
    if (row) selectLookup(row.dataset.id);
  });
  list.addEventListener('keydown', lookupKeyNav);

  /* Detail copy */
  const detail = document.getElementById('lookup-detail');
  detail.addEventListener('click', async (event) => {
    if (event.target.closest('[data-close]')) {
      state.lookup.selected = null;
      renderLookupDetail(null);
      if (window.matchMedia('(max-width: 900px)').matches) {
        document.querySelector('.list-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    const button = event.target.closest('[data-copy]');
    if (!button) return;
    const ok = await copyText(button.dataset.copy);
    toast(ok ? `ĐÃ COPY // ${button.dataset.copy}` : 'KHÔNG COPY ĐƯỢC');
  });

  /* Load more */
  const more = document.getElementById('lookup-more');
  more.addEventListener('click', () => {
    state.lookup.visible += PAGE_SIZE;
    renderLookupResults();
  });
}

/* ---------- Glossary ---------- */

async function renderGlossary() {
  app.innerHTML = bootScreen();
  const data = await loadData('glossary');

  const categories = data.categories || [];
  const categoryMap = new Map(categories.map((category) => [category.id, category.name]));

  app.innerHTML = `
    <div class="view glossary-view">
      ${viewHead(
        '// TERMINOLOGY_DB',
        'THUẬT NGỮ <span>ANH–VIỆT</span>',
        'Cách gọi chuẩn các thuật ngữ Maya bằng tiếng Việt, kèm giải thích ngắn và ngữ cảnh sử dụng.'
      )}

      <section class="panel glossary-toolbar">
        <div class="search-frame">
          <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M10.5 3a7.5 7.5 0 1 0 4.55 13.46l4.24 4.25 1.42-1.42-4.25-4.24A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z"/>
          </svg>
          <input id="glossary-search" class="search-input" type="search" placeholder="Tìm thuật ngữ, nghĩa tiếng Việt, giải thích…" autocomplete="off" spellcheck="false" aria-label="Tìm thuật ngữ">
        </div>
        <label class="filter-field">Nhóm
          <select id="glossary-category" class="filter-select">
            <option value="">Tất cả</option>
            ${categories.map((category) => `<option value="${esc(category.id)}">${esc(category.name)}</option>`).join('')}
          </select>
        </label>
        <span class="glossary-count" id="glossary-count"></span>
      </section>

      <div class="glossary-grid" id="glossary-grid"></div>
    </div>
  `;

  const search = document.getElementById('glossary-search');
  const categorySelect = document.getElementById('glossary-category');
  const grid = document.getElementById('glossary-grid');
  const countEl = document.getElementById('glossary-count');

  function paint() {
    const query = norm(search.value.trim());
    const category = categorySelect.value;
    const filtered = data.terms.filter((term) => {
      if (category && term.category !== category) return false;
      if (!query) return true;
      return norm([term.en, term.vi, term.definition].join(' ')).includes(query);
    });

    countEl.innerHTML = `<strong>${num(filtered.length)}</strong> / ${num(data.terms.length)} thuật ngữ`;

    grid.innerHTML = filtered.length
      ? filtered
          .map(
            (term) => `
              <article class="panel term-card">
                <span class="term-en">${esc(term.en)}</span>
                <span class="term-vi">${esc(term.vi)}</span>
                <p class="term-def">${esc(term.definition)}</p>
                <span class="term-cat">${esc(categoryMap.get(term.category) || term.category)}</span>
              </article>
            `
          )
          .join('')
      : `<div class="panel empty-state" style="grid-column:1/-1"><strong>KHÔNG TÌM THẤY</strong>Thử từ khóa khác hoặc chọn nhóm khác.</div>`;
  }

  search.addEventListener('input', debounce(paint, 80));
  categorySelect.addEventListener('change', paint);
  paint();
}

/* ---------- Global keys ---------- */

document.addEventListener('keydown', (event) => {
  if (event.key !== '/') return;
  const tag = event.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target.isContentEditable) return;
  const input = document.getElementById('lookup-search');
  if (input) {
    event.preventDefault();
    input.focus();
    input.select();
  }
});

/* ---------- Boot ---------- */

if (!location.hash) history.replaceState(null, '', '#/');
window.addEventListener('hashchange', renderRoute);
renderRoute();

import { SpeechTranscriptionManager, detectSpeechSupport } from './speech.js';

const DRAFT_STORAGE_KEY = 'aliek_check_draft_v1';

const state = {
  authenticated: false,
  currentView: 'boot', // 'boot' | 'login' | 'record' | 'result'
  speech: null,
  draftSaveTimer: null,
};

const COUNT_CARD_THEMES = {
  approval_count: {
    card: 'bg-pink-50 border border-pink-200',
    label: 'text-pink-800',
    num: 'text-pink-600',
    unit: 'text-pink-500',
  },
  student_explanation_count: {
    card: 'bg-emerald-50 border border-emerald-200',
    label: 'text-emerald-800',
    num: 'text-emerald-600',
    unit: 'text-emerald-500',
  },
  teacher_question_count: {
    card: 'bg-sky-50 border border-sky-200',
    label: 'text-sky-800',
    num: 'text-sky-600',
    unit: 'text-sky-500',
  },
};

const ALIEK_LETTER_BADGE_THEMES = {
  A: 'bg-sky-500 text-white',
  L: 'bg-emerald-500 text-white',
  I: 'bg-amber-500 text-white',
  E: 'bg-pink-500 text-white',
  K: 'bg-violet-500 text-white',
};

const STAR_SCORE_THEMES = {
  5: {
    star: 'text-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  4: {
    star: 'text-sky-500',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  3: {
    star: 'text-amber-500',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  2: {
    star: 'text-orange-500',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  1: {
    star: 'text-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------

function getNowLocalDateAndTime() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

function formatSeconds(totalSeconds) {
  const sec = Math.max(0, Number(totalSeconds) || 0);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  const bg =
    type === 'error'
      ? 'bg-rose-600 text-white'
      : type === 'info'
        ? 'bg-slate-700 text-white'
        : 'bg-indigo-600 text-white';
  toast.className = `${bg} px-4 py-3 rounded-2xl shadow-lg text-sm font-medium pointer-events-auto transition-opacity duration-300`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('opacity-0');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `通信エラーが発生しました (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// -----------------------------------------------------------------------------
// Screen Flow: boot -> login -> record -> result
// -----------------------------------------------------------------------------

function showView(viewName) {
  state.currentView = viewName;
  document.getElementById('boot-view').classList.toggle('hidden', viewName !== 'boot');
  document.getElementById('login-view').classList.toggle('hidden', viewName !== 'login');
  document.getElementById('record-view').classList.toggle('hidden', viewName !== 'record');
  document.getElementById('result-view').classList.toggle('hidden', viewName !== 'result');
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function checkAuthSession() {
  try {
    const data = await requestJson('/api/auth/session', { method: 'GET' });
    state.authenticated = Boolean(data.authenticated);
    if (state.authenticated) {
      initSessionFormDefaults();
      showView('record');
    } else {
      showView('login');
      document.getElementById('login-password')?.focus();
    }
  } catch {
    showView('login');
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  const pwInput = document.getElementById('login-password');
  const errEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit-btn');

  errEl.classList.add('hidden');
  errEl.textContent = '';
  submitBtn.disabled = true;

  try {
    await requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password: pwInput.value }),
    });
    pwInput.value = '';
    state.authenticated = true;
    initSessionFormDefaults();
    showView('record');
  } catch (err) {
    errEl.textContent = err.message || 'ログインに失敗しました';
    errEl.classList.remove('hidden');
    pwInput.select();
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleLogout() {
  if (state.speech) {
    state.speech.stop();
  }
  try {
    await requestJson('/api/auth/logout', { method: 'POST', body: '{}' });
  } catch {
    // Ignore logout network issues
  }
  state.authenticated = false;
  showView('login');
  showToast('ログアウトしました', 'info');
}

// -----------------------------------------------------------------------------
// Draft Auto-Save & Recording State UI
// -----------------------------------------------------------------------------

function refreshRecordActionButtons() {
  const hasTranscript = document.getElementById('transcript-input').value.trim().length > 0;
  const analyzeBtn = document.getElementById('analyze-btn');
  const startLabel = document.getElementById('rec-start-label');
  const startBtn = document.getElementById('rec-start-btn');
  const startDot = document.getElementById('rec-start-dot');
  const helper = document.getElementById('rec-helper-text');

  if (state.speech?.status === 'idle') {
    analyzeBtn.classList.toggle('hidden', !hasTranscript);
    if (hasTranscript) {
      startLabel.textContent = '追加で録音する';
      startBtn.classList.remove('bg-rose-500', 'hover:bg-rose-600', 'text-white');
      startBtn.classList.add('bg-sky-50', 'hover:bg-sky-100', 'text-sky-800', 'border', 'border-sky-200');
      startDot?.classList.remove('bg-white');
      startDot?.classList.add('bg-rose-500');
      helper.textContent = '準備ができたら「チェック結果を見る」を押してください';
    } else {
      startLabel.textContent = '録音スタート';
      startBtn.classList.remove('bg-sky-50', 'hover:bg-sky-100', 'text-sky-800', 'border', 'border-sky-200');
      startBtn.classList.add('bg-rose-500', 'hover:bg-rose-600', 'text-white');
      startDot?.classList.remove('bg-rose-500');
      startDot?.classList.add('bg-white');
      helper.textContent = state.speech?.supported
        ? '授業が始まったら「録音スタート」を押してください'
        : '下の「文字起こしを確認・修正する」にテキストを貼り付けてください';
    }
  }
}

function updateTranscriptStatus() {
  const hasText = (document.getElementById('transcript-input').value || '').trim().length > 0;
  const pill = document.getElementById('transcript-status-pill');
  if (pill) {
    pill.textContent = hasText ? '入力あり' : '未入力';
    pill.classList.toggle('text-emerald-600', hasText);
    pill.classList.toggle('text-slate-400', !hasText);
  }
  refreshRecordActionButtons();
}

function saveDraftNow() {
  try {
    const draft = {
      conducted_date: document.getElementById('conducted-date-input').value,
      conducted_time: document.getElementById('conducted-time-input').value,
      classroom: document.getElementById('classroom-input').value,
      notes: document.getElementById('notes-input').value,
      transcript: document.getElementById('transcript-input').value,
      saved_at: Date.now(),
    };
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    document.getElementById('draft-status-text').textContent = draft.transcript.trim()
      ? '自動で一時保存しています'
      : '';
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function scheduleDraftSave() {
  clearTimeout(state.draftSaveTimer);
  state.draftSaveTimer = setTimeout(saveDraftNow, 400);
}

function loadDraftIfAny() {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return false;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') return false;

    if (draft.conducted_date) {
      document.getElementById('conducted-date-input').value = draft.conducted_date;
    }
    if (draft.conducted_time) {
      document.getElementById('conducted-time-input').value = draft.conducted_time;
    }
    if (typeof draft.classroom === 'string') {
      document.getElementById('classroom-input').value = draft.classroom;
    }
    if (typeof draft.notes === 'string') {
      document.getElementById('notes-input').value = draft.notes;
    }
    if (typeof draft.transcript === 'string' && draft.transcript.trim()) {
      document.getElementById('transcript-input').value = draft.transcript;
      document.getElementById('draft-status-text').textContent = '前回の続きを復元しました';
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function clearDraftStorage() {
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
  document.getElementById('draft-status-text').textContent = '';
}

function initSessionFormDefaults() {
  const { date, time } = getNowLocalDateAndTime();
  const dateInput = document.getElementById('conducted-date-input');
  const timeInput = document.getElementById('conducted-time-input');

  const restored = loadDraftIfAny();
  if (!dateInput.value) dateInput.value = date;
  if (!timeInput.value) timeInput.value = time;
  updateTranscriptStatus();

  if (restored) {
    showToast('前回の文字起こしを復元しました', 'info');
  }
}

function startNextSession() {
  if (state.speech) {
    state.speech.stop();
    state.speech.resetTimer();
  }

  const { date, time } = getNowLocalDateAndTime();
  document.getElementById('conducted-date-input').value = date;
  document.getElementById('conducted-time-input').value = time;
  document.getElementById('notes-input').value = '';
  document.getElementById('transcript-input').value = '';
  document.getElementById('live-caption-text').textContent = '';
  document.getElementById('live-caption-box').classList.add('hidden');
  document.getElementById('transcript-details').open = !state.speech?.supported;
  clearDraftStorage();
  updateTranscriptStatus();
  showView('record');
}

// -----------------------------------------------------------------------------
// Speech Transcription Controls
// -----------------------------------------------------------------------------

function appendTranscriptSegment(segment) {
  const cleaned = String(segment || '').trim();
  if (!cleaned) return;
  const textarea = document.getElementById('transcript-input');
  const current = textarea.value;
  if (!current.trim()) {
    textarea.value = cleaned;
  } else {
    const separator = current.endsWith('\n') ? '' : '\n';
    textarea.value = `${current}${separator}${cleaned}`;
  }
  textarea.scrollTop = textarea.scrollHeight;
  updateTranscriptStatus();
  saveDraftNow();
}

function updateSpeechUI(status) {
  const badge = document.getElementById('rec-status-badge');
  const dot = document.getElementById('rec-status-dot');
  const text = document.getElementById('rec-status-text');
  const helper = document.getElementById('rec-helper-text');
  const controlsIdle = document.getElementById('controls-idle');
  const controlsActive = document.getElementById('controls-active');
  const startBtn = document.getElementById('rec-start-btn');
  const pauseBtn = document.getElementById('rec-pause-btn');
  const liveBox = document.getElementById('live-caption-box');

  badge.classList.remove(
    'bg-sky-50',
    'text-sky-700',
    'bg-rose-100',
    'text-rose-700',
    'bg-amber-100',
    'text-amber-800'
  );
  dot.classList.remove('bg-sky-400', 'bg-rose-500', 'bg-amber-500', 'rec-dot-pulse');

  if (status === 'recording') {
    badge.classList.add('bg-rose-100', 'text-rose-700');
    dot.classList.add('bg-rose-500', 'rec-dot-pulse');
    text.textContent = '録音中';
    helper.textContent = '画面をオンのまま授業を行ってください';

    controlsIdle.classList.add('hidden');
    controlsActive.classList.remove('hidden');
    pauseBtn.textContent = '一時停止';
  } else if (status === 'paused') {
    badge.classList.add('bg-amber-100', 'text-amber-800');
    dot.classList.add('bg-amber-500');
    text.textContent = '一時停止中';
    helper.textContent = '「再開する」で続きを録音できます';

    controlsIdle.classList.add('hidden');
    controlsActive.classList.remove('hidden');
    pauseBtn.textContent = '再開する';
    liveBox.classList.add('hidden');
  } else {
    badge.classList.add('bg-sky-50', 'text-sky-700');
    dot.classList.add('bg-sky-400');
    text.textContent = '録音待機中';

    controlsIdle.classList.remove('hidden');
    controlsActive.classList.add('hidden');
    startBtn.disabled = !state.speech?.supported;
    liveBox.classList.add('hidden');
    document.getElementById('live-caption-text').textContent = '';
    refreshRecordActionButtons();
  }
}

function initSpeechRecognition() {
  const support = detectSpeechSupport();
  const unsupportedBanner = document.getElementById('speech-unsupported-banner');
  const unsupportedDetail = document.getElementById('speech-unsupported-detail');

  state.speech = new SpeechTranscriptionManager({
    lang: 'ja-JP',
    onStateChange: (status) => {
      updateSpeechUI(status);
    },
    onFinalSegment: (segment) => {
      appendTranscriptSegment(segment);
      if (state.speech?.status === 'recording') {
        const liveBox = document.getElementById('live-caption-box');
        liveBox.classList.remove('hidden');
        document.getElementById('live-caption-text').textContent = segment;
      }
    },
    onInterimChange: (interim) => {
      const box = document.getElementById('live-caption-box');
      const el = document.getElementById('live-caption-text');
      if (interim) {
        box.classList.remove('hidden');
        el.textContent = interim;
      }
    },
    onTimerTick: (seconds) => {
      document.getElementById('rec-timer').textContent = formatSeconds(seconds);
    },
    onNotice: (msg, type) => showToast(msg, type),
  });

  if (!support.supported) {
    unsupportedBanner.classList.remove('hidden');
    document.getElementById('transcript-details').open = true;
    if (support.isIOSChrome) {
      unsupportedDetail.textContent =
        '現在 iPad / iPhone 版 Chrome で開かれています。音声の自動文字起こしを使うには Safari で開いてください（下の欄にテキストを貼り付けてチェックすることはこのまま可能です）。';
    }
  }
  updateSpeechUI('idle');
}

// -----------------------------------------------------------------------------
// AI Review Execution & Result Screen Rendering (strictly XSS-safe)
// -----------------------------------------------------------------------------

function createStarRatingCell(score, maxScore = 5) {
  const clamped = Math.max(1, Math.min(maxScore, Math.round(Number(score) || 1)));
  const theme = STAR_SCORE_THEMES[clamped] || STAR_SCORE_THEMES[3];

  const wrap = document.createElement('div');
  wrap.className = 'flex flex-col items-start gap-1';
  wrap.setAttribute('aria-label', `${clamped} / ${maxScore}`);

  const starsLine = document.createElement('div');
  starsLine.className = 'text-base leading-none tracking-wider whitespace-nowrap';

  for (let i = 1; i <= maxScore; i += 1) {
    const starSpan = document.createElement('span');
    if (i <= clamped) {
      starSpan.className = theme.star;
      starSpan.textContent = '★';
    } else {
      starSpan.className = 'text-slate-300';
      starSpan.textContent = '☆';
    }
    starsLine.appendChild(starSpan);
  }

  const badge = document.createElement('span');
  badge.className = `inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border font-mono ${theme.badge}`;
  badge.textContent = `${clamped} / ${maxScore}`;

  wrap.appendChild(starsLine);
  wrap.appendChild(badge);
  return wrap;
}

function createCompactListItem(text, dotColorClass) {
  const li = document.createElement('li');
  li.className = 'py-2 first:pt-0 last:pb-0 flex items-start gap-2';

  const dot = document.createElement('span');
  dot.className = `w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${dotColorClass}`;

  const span = document.createElement('span');
  span.className = 'leading-relaxed whitespace-pre-line break-words';
  span.textContent = text;

  li.appendChild(dot);
  li.appendChild(span);
  return li;
}

function renderReport(data) {
  const session = data.session || {};
  document.getElementById('report-date').textContent = session.conducted_date || '-';
  document.getElementById('report-time').textContent = session.conducted_time || '-';
  document.getElementById('report-classroom').textContent = session.classroom || '未入力';

  const notesWrapper = document.getElementById('report-notes-wrapper');
  const notesEl = document.getElementById('report-notes');
  if (session.notes && session.notes.trim()) {
    notesWrapper.classList.remove('hidden');
    notesEl.textContent = session.notes;
  } else {
    notesWrapper.classList.add('hidden');
    notesEl.textContent = '';
  }

  // 1. Action counts (3 bright pastel cards)
  const countsGrid = document.getElementById('report-counts-grid');
  countsGrid.innerHTML = '';
  const metrics = data.action_metrics || [];
  const counts = data.action_counts || {};
  metrics.forEach((metric) => {
    const theme = COUNT_CARD_THEMES[metric.key] || COUNT_CARD_THEMES.teacher_question_count;
    const card = document.createElement('div');
    card.className = `${theme.card} p-3 sm:p-3.5 rounded-2xl text-center`;

    const label = document.createElement('p');
    label.className = `text-[11px] font-semibold mb-1 leading-snug ${theme.label}`;
    label.textContent = metric.label;

    const valRow = document.createElement('div');
    valRow.className = 'flex items-baseline justify-center gap-0.5';

    const num = document.createElement('span');
    num.className = `text-2xl sm:text-3xl font-bold ${theme.num}`;
    num.textContent = String(counts[metric.key] ?? 0);

    const unit = document.createElement('span');
    unit.className = `text-xs font-medium ${theme.unit}`;
    unit.textContent = metric.unit || '回';

    valRow.appendChild(num);
    valRow.appendChild(unit);
    card.appendChild(label);
    card.appendChild(valRow);
    countsGrid.appendChild(card);
  });

  // 2. ALIEK実践 (single compact table with colored ★ ratings)
  const aliekTbody = document.getElementById('report-aliek-tbody');
  aliekTbody.innerHTML = '';
  const axes = data.aliek_axes || [];
  const scores = data.aliek_scores || {};
  let totalScore = 0;
  let totalMax = 0;

  axes.forEach((axis) => {
    const entry = scores[axis.key] || { score: 1, reason: '' };
    const score = Number(entry.score ?? 1);
    const maxScore = Number(axis.maxScore ?? 5);
    totalScore += score;
    totalMax += maxScore;

    const tr = document.createElement('tr');
    tr.className = 'align-top';

    // Column 1: Axis name + slogan
    const tdItem = document.createElement('td');
    tdItem.className = 'py-2.5 px-3';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'flex items-start gap-2';

    const badge = document.createElement('span');
    const badgeColor = ALIEK_LETTER_BADGE_THEMES[axis.letter] || 'bg-indigo-500 text-white';
    badge.className = `w-6 h-6 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 ${badgeColor}`;
    badge.textContent = axis.letter;

    const textWrap = document.createElement('div');
    textWrap.className = 'min-w-0';

    const nameLine = document.createElement('p');
    nameLine.className = 'text-xs font-bold text-slate-800 leading-snug';
    nameLine.textContent = `${axis.name}（${axis.jaLabel}）`;

    const sloganLine = document.createElement('p');
    sloganLine.className = 'text-[11px] text-slate-500 leading-snug mt-0.5';
    sloganLine.textContent = `「${axis.slogan}」`;

    textWrap.appendChild(nameLine);
    textWrap.appendChild(sloganLine);
    titleWrap.appendChild(badge);
    titleWrap.appendChild(textWrap);
    tdItem.appendChild(titleWrap);

    // Column 2: Colored stars + score pill
    const tdRating = document.createElement('td');
    tdRating.className = 'py-2.5 px-3 whitespace-nowrap';
    tdRating.appendChild(createStarRatingCell(score, maxScore));

    // Column 3: Reason comment
    const tdReason = document.createElement('td');
    tdReason.className = 'py-2.5 px-3 text-xs text-slate-700 leading-relaxed';
    tdReason.textContent = entry.reason || '—';

    tr.appendChild(tdItem);
    tr.appendChild(tdRating);
    tr.appendChild(tdReason);
    aliekTbody.appendChild(tr);
  });

  document.getElementById('report-aliek-total').textContent = `合計 ${totalScore} / ${totalMax}`;

  // 3. Good points
  const goodList = document.getElementById('report-good-list');
  goodList.innerHTML = '';
  (data.good_points || []).forEach((pt) => {
    goodList.appendChild(createCompactListItem(pt, 'bg-emerald-500'));
  });

  // 4. Improvement points
  const impList = document.getElementById('report-improvement-list');
  impList.innerHTML = '';
  (data.improvement_points || []).forEach((pt) => {
    impList.appendChild(createCompactListItem(pt, 'bg-amber-500'));
  });

  // 5. Overall comment
  const overallBox = document.getElementById('report-overall-box');
  const overallEl = document.getElementById('report-overall-comment');
  if (data.overall_comment && data.overall_comment.trim()) {
    overallBox.classList.remove('hidden');
    overallEl.textContent = data.overall_comment;
  } else {
    overallBox.classList.add('hidden');
    overallEl.textContent = '';
  }

  showView('result');
}

async function handleAnalyzeClick() {
  if (state.speech && state.speech.status !== 'idle') {
    state.speech.stop();
  }

  const transcript = document.getElementById('transcript-input').value;
  if (!transcript.trim()) {
    showToast('先に録音するか、文字起こしを入力してください', 'error');
    return;
  }

  const { date, time } = getNowLocalDateAndTime();
  const payload = {
    conducted_date: document.getElementById('conducted-date-input').value || date,
    conducted_time: document.getElementById('conducted-time-input').value || time,
    classroom: document.getElementById('classroom-input').value.trim(),
    notes: document.getElementById('notes-input').value.trim(),
    transcript,
  };

  const btn = document.getElementById('analyze-btn');
  const overlay = document.getElementById('analyzing-overlay');
  btn.disabled = true;
  overlay.classList.remove('hidden');

  try {
    const result = await requestJson('/api/review', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    renderReport(result);
  } catch (err) {
    if (err.status === 401) {
      saveDraftNow();
      state.authenticated = false;
      showView('login');
      showToast('ログインの有効期限が切れました。再度ログインしてください', 'error');
      return;
    }
    showToast(err.message || 'チェック結果の作成に失敗しました', 'error');
  } finally {
    btn.disabled = false;
    overlay.classList.add('hidden');
  }
}

// -----------------------------------------------------------------------------
// Event Binding & Bootstrap
// -----------------------------------------------------------------------------

function bindEvents() {
  document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);
  document.getElementById('logout-btn').addEventListener('click', handleLogout);

  // Recording controls
  document.getElementById('rec-start-btn').addEventListener('click', () => {
    state.speech?.start();
  });
  document.getElementById('rec-pause-btn').addEventListener('click', () => {
    if (!state.speech) return;
    if (state.speech.status === 'recording') {
      state.speech.pause();
    } else if (state.speech.status === 'paused') {
      state.speech.resume();
    }
  });
  document.getElementById('rec-stop-btn').addEventListener('click', () => {
    state.speech?.stop();
    refreshRecordActionButtons();
    showToast('録音を終了しました。「チェック結果を見る」を押してください', 'info');
  });

  // Draft auto-save listeners
  ['conducted-date-input', 'conducted-time-input', 'classroom-input', 'notes-input'].forEach(
    (id) => {
      document.getElementById(id).addEventListener('input', scheduleDraftSave);
    }
  );
  document.getElementById('transcript-input').addEventListener('input', () => {
    updateTranscriptStatus();
    scheduleDraftSave();
  });
  document.getElementById('clear-transcript-btn').addEventListener('click', () => {
    const ta = document.getElementById('transcript-input');
    if (!ta.value.trim()) return;
    if (!window.confirm('文字起こしをすべて消しますか？')) return;
    ta.value = '';
    if (state.speech) state.speech.resetTimer();
    updateTranscriptStatus();
    saveDraftNow();
  });

  // Analyze & Result navigation
  document.getElementById('analyze-btn').addEventListener('click', handleAnalyzeClick);
  document.getElementById('back-to-record-btn').addEventListener('click', () => {
    showView('record');
  });
  document.getElementById('next-session-btn').addEventListener('click', () => {
    if (window.confirm('次の授業の録音画面へ進みますか？（現在の結果は画面から閉じられます）')) {
      startNextSession();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initSpeechRecognition();
  bindEvents();
  checkAuthSession();
});

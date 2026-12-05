import { SpeechTranscriptionManager, detectSpeechSupport } from './speech.js';

const DRAFT_STORAGE_KEY = 'aliek_check_draft_v1';

const state = {
  authenticated: false,
  speech: null,
  draftSaveTimer: null,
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
      ? 'bg-rose-700 text-white'
      : type === 'info'
        ? 'bg-gray-800 text-white'
        : 'bg-[#242624] text-white';
  toast.className = `${bg} px-4 py-3 rounded-2xl shadow-lg text-sm font-medium pointer-events-auto transition-opacity duration-300`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('opacity-0');
    setTimeout(() => toast.remove(), 300);
  }, 3400);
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
// View Switching & Auth
// -----------------------------------------------------------------------------

function showView(viewName) {
  document.getElementById('boot-view').classList.toggle('hidden', viewName !== 'boot');
  document.getElementById('login-view').classList.toggle('hidden', viewName !== 'login');
  document.getElementById('app-view').classList.toggle('hidden', viewName !== 'app');
}

async function checkAuthSession() {
  try {
    const data = await requestJson('/api/auth/session', { method: 'GET' });
    state.authenticated = Boolean(data.authenticated);
    if (state.authenticated) {
      showView('app');
      initSessionFormDefaults();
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
    showView('app');
    initSessionFormDefaults();
    showToast('ログインしました');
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
// Draft Auto-Save (protects against accidental iPad reloads)
// -----------------------------------------------------------------------------

function updateTranscriptCounter() {
  const text = document.getElementById('transcript-input').value || '';
  document.getElementById('transcript-char-count').textContent =
    `${text.length.toLocaleString()}文字`;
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
    const statusEl = document.getElementById('draft-status-text');
    if (draft.transcript.trim()) {
      statusEl.textContent = '入力内容を自動一時保存しました';
    } else {
      statusEl.textContent = '';
    }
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
      document.getElementById('draft-status-text').textContent =
        '前回の一時保存内容を復元しました';
      updateTranscriptCounter();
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
  updateTranscriptCounter();

  if (restored) {
    showToast('前回の文字起こし下書きを復元しました', 'info');
  }
}

function handleNewSession() {
  const hasContent =
    document.getElementById('transcript-input').value.trim().length > 0 ||
    !document.getElementById('report-area').classList.contains('hidden');

  if (
    hasContent &&
    !window.confirm('現在の文字起こしとレポートをリセットして、新しい授業を始めますか？')
  ) {
    return;
  }

  if (state.speech) {
    state.speech.stop();
    state.speech.resetTimer();
  }

  const { date, time } = getNowLocalDateAndTime();
  document.getElementById('conducted-date-input').value = date;
  document.getElementById('conducted-time-input').value = time;
  document.getElementById('notes-input').value = '';
  document.getElementById('transcript-input').value = '';
  document.getElementById('interim-text').textContent = '';
  document.getElementById('interim-box').classList.add('hidden');
  clearDraftStorage();
  updateTranscriptCounter();

  document.getElementById('report-area').classList.add('hidden');
  document.getElementById('report-empty-state').classList.remove('hidden');
  showToast('新しい授業の準備ができました', 'info');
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
  updateTranscriptCounter();
  saveDraftNow();
}

function updateSpeechUI(status) {
  const badge = document.getElementById('rec-status-badge');
  const dot = document.getElementById('rec-status-dot');
  const text = document.getElementById('rec-status-text');
  const startBtn = document.getElementById('rec-start-btn');
  const pauseBtn = document.getElementById('rec-pause-btn');
  const stopBtn = document.getElementById('rec-stop-btn');

  badge.classList.remove(
    'bg-gray-100',
    'text-gray-600',
    'bg-rose-100',
    'text-rose-700',
    'bg-amber-100',
    'text-amber-800'
  );
  dot.classList.remove('bg-gray-400', 'bg-rose-600', 'bg-amber-500', 'rec-dot-pulse');

  if (status === 'recording') {
    badge.classList.add('bg-rose-100', 'text-rose-700');
    dot.classList.add('bg-rose-600', 'rec-dot-pulse');
    text.textContent = '録音中';

    startBtn.disabled = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = '一時停止';
    stopBtn.disabled = false;
  } else if (status === 'paused') {
    badge.classList.add('bg-amber-100', 'text-amber-800');
    dot.classList.add('bg-amber-500');
    text.textContent = '一時停止中';

    startBtn.disabled = true;
    pauseBtn.disabled = false;
    pauseBtn.textContent = '再開';
    stopBtn.disabled = false;
  } else {
    badge.classList.add('bg-gray-100', 'text-gray-600');
    dot.classList.add('bg-gray-400');
    text.textContent = '待機中';

    startBtn.disabled = !state.speech?.supported;
    pauseBtn.disabled = true;
    pauseBtn.textContent = '一時停止';
    stopBtn.disabled = true;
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
      if (status !== 'recording') {
        document.getElementById('interim-box').classList.add('hidden');
        document.getElementById('interim-text').textContent = '';
      }
    },
    onFinalSegment: (segment) => {
      appendTranscriptSegment(segment);
    },
    onInterimChange: (interim) => {
      const box = document.getElementById('interim-box');
      const el = document.getElementById('interim-text');
      if (interim) {
        box.classList.remove('hidden');
        el.textContent = interim;
      } else {
        box.classList.add('hidden');
        el.textContent = '';
      }
    },
    onTimerTick: (seconds) => {
      document.getElementById('rec-timer').textContent = formatSeconds(seconds);
    },
    onNotice: (msg, type) => showToast(msg, type),
  });

  if (!support.supported) {
    unsupportedBanner.classList.remove('hidden');
    if (support.isIOSChrome) {
      unsupportedDetail.textContent =
        '現在 iPad / iPhone 版 Chrome で開かれています。音声のリアルタイム文字起こしを使うには Safari でこのページを開いてください（下の欄への文字貼り付けによる分析はこのまま利用できます）。';
    }
  }
  updateSpeechUI('idle');
}

// -----------------------------------------------------------------------------
// AI Review Execution & Report Rendering (strictly XSS-safe)
// -----------------------------------------------------------------------------

function createScoreDots(score, maxScore = 5) {
  const wrap = document.createElement('div');
  wrap.className = 'flex items-center gap-1';
  wrap.setAttribute('aria-label', `${score} / ${maxScore}`);

  for (let i = 1; i <= maxScore; i += 1) {
    const dot = document.createElement('span');
    dot.className =
      i <= score
        ? 'w-2.5 h-2.5 rounded-full bg-[#242624]'
        : 'w-2.5 h-2.5 rounded-full bg-gray-200';
    wrap.appendChild(dot);
  }
  return wrap;
}

function createBulletCard(text, accentClass) {
  const li = document.createElement('li');
  li.className =
    'flex items-start gap-3 text-sm text-gray-800 bg-white border border-gray-100 p-3.5 rounded-2xl shadow-sm';

  const dot = document.createElement('span');
  dot.className = `w-2 h-2 rounded-full mt-2 shrink-0 ${accentClass}`;

  const span = document.createElement('span');
  span.className = 'leading-relaxed whitespace-pre-line break-words';
  span.textContent = text;

  li.appendChild(dot);
  li.appendChild(span);
  return li;
}

function renderReport(data) {
  document.getElementById('report-empty-state').classList.add('hidden');
  const reportArea = document.getElementById('report-area');
  reportArea.classList.remove('hidden');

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

  // 1. Action counts (3 metrics)
  const countsGrid = document.getElementById('report-counts-grid');
  countsGrid.innerHTML = '';
  const metrics = data.action_metrics || [];
  const counts = data.action_counts || {};
  metrics.forEach((metric) => {
    const card = document.createElement('div');
    card.className = 'bg-[#242624] text-white p-4 rounded-[20px] text-center';

    const label = document.createElement('p');
    label.className = 'text-xs text-gray-300 font-medium mb-1.5 leading-snug';
    label.textContent = metric.label;

    const valRow = document.createElement('div');
    valRow.className = 'flex items-baseline justify-center gap-1';

    const num = document.createElement('span');
    num.className = 'text-3xl font-bold';
    num.textContent = String(counts[metric.key] ?? 0);

    const unit = document.createElement('span');
    unit.className = 'text-xs text-gray-400';
    unit.textContent = metric.unit || '回';

    valRow.appendChild(num);
    valRow.appendChild(unit);
    card.appendChild(label);
    card.appendChild(valRow);
    countsGrid.appendChild(card);
  });

  // 2. ALIEK 5 axes (5-point scale)
  const aliekList = document.getElementById('report-aliek-list');
  aliekList.innerHTML = '';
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

    const card = document.createElement('div');
    card.className = 'bg-[#faf9f6] border border-gray-200/80 rounded-2xl p-4';

    const topRow = document.createElement('div');
    topRow.className = 'flex flex-wrap items-center justify-between gap-2';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'flex items-center gap-2.5 min-w-0';

    const badge = document.createElement('span');
    badge.className =
      'w-8 h-8 rounded-xl bg-[#242624] text-white font-bold text-sm flex items-center justify-center shrink-0';
    badge.textContent = axis.letter;

    const textWrap = document.createElement('div');
    textWrap.className = 'min-w-0';

    const nameLine = document.createElement('p');
    nameLine.className = 'text-sm font-bold text-[#242624] leading-snug';
    nameLine.textContent = `${axis.name}（${axis.jaLabel}）`;

    const sloganLine = document.createElement('p');
    sloganLine.className = 'text-xs text-gray-500';
    sloganLine.textContent = `「${axis.slogan}」`;

    textWrap.appendChild(nameLine);
    textWrap.appendChild(sloganLine);
    titleWrap.appendChild(badge);
    titleWrap.appendChild(textWrap);

    const scoreWrap = document.createElement('div');
    scoreWrap.className = 'flex items-center gap-2.5 shrink-0';

    scoreWrap.appendChild(createScoreDots(score, maxScore));

    const scoreNum = document.createElement('span');
    scoreNum.className = 'text-base font-bold text-[#242624] font-mono';
    scoreNum.textContent = `${score}/${maxScore}`;
    scoreWrap.appendChild(scoreNum);

    topRow.appendChild(titleWrap);
    topRow.appendChild(scoreWrap);
    card.appendChild(topRow);

    if (entry.reason) {
      const reasonEl = document.createElement('p');
      reasonEl.className =
        'text-xs text-gray-700 leading-relaxed mt-2.5 pt-2.5 border-t border-gray-200/70';
      reasonEl.textContent = entry.reason;
      card.appendChild(reasonEl);
    }

    aliekList.appendChild(card);
  });

  document.getElementById('report-aliek-total').textContent = `${totalScore} / ${totalMax}`;

  // 3. Good points
  const goodList = document.getElementById('report-good-list');
  goodList.innerHTML = '';
  (data.good_points || []).forEach((pt) => {
    goodList.appendChild(createBulletCard(pt, 'bg-emerald-500'));
  });

  // 4. Improvement points
  const impList = document.getElementById('report-improvement-list');
  impList.innerHTML = '';
  (data.improvement_points || []).forEach((pt) => {
    impList.appendChild(createBulletCard(pt, 'bg-amber-500'));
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

  if (window.innerWidth < 1024) {
    reportArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function handleAnalyzeClick() {
  if (state.speech && state.speech.status !== 'idle') {
    state.speech.stop();
  }

  const transcript = document.getElementById('transcript-input').value;
  if (!transcript.trim()) {
    showToast('文字起こしテキストを入力または録音してください', 'error');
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
  const spinner = document.getElementById('loading-spinner');
  btn.disabled = true;
  spinner.classList.remove('hidden');

  try {
    const result = await requestJson('/api/review', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    renderReport(result);
    showToast('ALIEKチェックが完了しました');
  } catch (err) {
    if (err.status === 401) {
      saveDraftNow();
      state.authenticated = false;
      showView('login');
      showToast('ログインの有効期限が切れました。再度ログインしてください（下書きは保持されています）', 'error');
      return;
    }
    showToast(err.message || '分析に失敗しました', 'error');
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
  }
}

// -----------------------------------------------------------------------------
// Event Binding & Bootstrap
// -----------------------------------------------------------------------------

function bindEvents() {
  document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);
  document.getElementById('logout-btn').addEventListener('click', handleLogout);
  document.getElementById('new-session-btn').addEventListener('click', handleNewSession);

  // Speech buttons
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
    showToast('録音を停止しました。内容を確認してチェックを実行してください。', 'info');
  });

  // Draft auto-save listeners
  ['conducted-date-input', 'conducted-time-input', 'classroom-input', 'notes-input'].forEach(
    (id) => {
      document.getElementById(id).addEventListener('input', scheduleDraftSave);
    }
  );
  document.getElementById('transcript-input').addEventListener('input', () => {
    updateTranscriptCounter();
    scheduleDraftSave();
  });
  document.getElementById('clear-transcript-btn').addEventListener('click', () => {
    const ta = document.getElementById('transcript-input');
    if (!ta.value.trim()) return;
    if (!window.confirm('文字起こしテキストをすべてクリアしますか？')) return;
    ta.value = '';
    updateTranscriptCounter();
    saveDraftNow();
  });

  document.getElementById('analyze-btn').addEventListener('click', handleAnalyzeClick);
}

document.addEventListener('DOMContentLoaded', () => {
  initSpeechRecognition();
  bindEvents();
  checkAuthSession();
});

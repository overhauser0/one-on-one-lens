/**
 * Web Speech API controller tuned for iPadOS Safari & desktop Chrome/Safari.
 * - Automatically reconnects when iPad Safari ends recognition after silence.
 * - Prevents duplicate text insertion across repeated result events.
 * - Acquires Screen Wake Lock while recording to reduce screen sleep drops.
 */
export function detectSpeechSupport() {
  const SpeechRecognitionCtor =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const ua = navigator.userAgent || '';
  const isIOSChrome = /CriOS/i.test(ua);
  const isIPadOrIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  return {
    supported: Boolean(SpeechRecognitionCtor) && !isIOSChrome,
    SpeechRecognitionCtor,
    isIOSChrome,
    isIPadOrIOS,
  };
}

export class SpeechTranscriptionManager {
  constructor({
    lang = 'ja-JP',
    onStateChange = () => {},
    onFinalSegment = () => {},
    onInterimChange = () => {},
    onTimerTick = () => {},
    onNotice = () => {},
  } = {}) {
    const info = detectSpeechSupport();
    this.SpeechRecognitionCtor = info.SpeechRecognitionCtor;
    this.supported = info.supported;
    this.isIOSChrome = info.isIOSChrome;
    this.isIPadOrIOS = info.isIPadOrIOS;

    this.lang = lang;
    this.onStateChange = onStateChange;
    this.onFinalSegment = onFinalSegment;
    this.onInterimChange = onInterimChange;
    this.onTimerTick = onTimerTick;
    this.onNotice = onNotice;

    /** @type {'idle' | 'recording' | 'paused'} */
    this.status = 'idle';
    this.recognition = null;
    this.restartTimer = null;
    this.networkErrorCount = 0;

    // Track per-session text to prevent iPad Safari duplicate insertions
    this.sessionCommittedLength = 0;
    this.lastInterimText = '';

    // Elapsed timer tracking
    this.elapsedMs = 0;
    this.startedAtMs = null;
    this.timerInterval = null;

    // Screen Wake Lock
    this.wakeLock = null;
    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    document.addEventListener('visibilitychange', this._handleVisibilityChange);
  }

  _setStatus(nextStatus) {
    this.status = nextStatus;
    this.onStateChange(nextStatus);
  }

  _startTimer() {
    this.startedAtMs = Date.now();
    this._emitTimer();
    clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => this._emitTimer(), 500);
  }

  _pauseTimer() {
    if (this.startedAtMs !== null) {
      this.elapsedMs += Date.now() - this.startedAtMs;
      this.startedAtMs = null;
    }
    clearInterval(this.timerInterval);
    this.timerInterval = null;
    this._emitTimer();
  }

  _resetTimer() {
    clearInterval(this.timerInterval);
    this.timerInterval = null;
    this.startedAtMs = null;
    this.elapsedMs = 0;
    this._emitTimer();
  }

  _emitTimer() {
    const totalMs =
      this.elapsedMs + (this.startedAtMs !== null ? Date.now() - this.startedAtMs : 0);
    this.onTimerTick(Math.floor(totalMs / 1000));
  }

  async _acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock?.request) {
        this.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Non-fatal on browsers without Wake Lock permission
    }
  }

  async _releaseWakeLock() {
    try {
      if (this.wakeLock) {
        await this.wakeLock.release();
        this.wakeLock = null;
      }
    } catch {
      this.wakeLock = null;
    }
  }

  _handleVisibilityChange() {
    if (document.visibilityState === 'visible' && this.status === 'recording') {
      this._acquireWakeLock();
    }
  }

  _createRecognitionInstance() {
    const rec = new this.SpeechRecognitionCtor();
    rec.lang = this.lang;
    rec.continuous = !this.isIPadOrIOS; // iPad Safari is more reliable restarting per utterance
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    this.sessionCommittedLength = 0;
    this.lastInterimText = '';

    rec.onresult = (event) => {
      this.networkErrorCount = 0;

      let finalAggregate = '';
      let interimAggregate = '';

      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalAggregate += transcript;
        } else {
          interimAggregate += transcript;
        }
      }

      const normalizedFinal = finalAggregate.trim();
      if (normalizedFinal.length > this.sessionCommittedLength) {
        const delta = normalizedFinal.slice(this.sessionCommittedLength).trim();
        this.sessionCommittedLength = normalizedFinal.length;
        if (delta) {
          this.onFinalSegment(delta);
        }
      }

      this.lastInterimText = interimAggregate.trim();
      this.onInterimChange(this.lastInterimText);
    };

    rec.onerror = (event) => {
      const code = event?.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') {
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        this.stop();
        this.onNotice(
          'マイクの利用が許可されていません。Safari の設定からマイクを許可してください。',
          'error'
        );
        return;
      }
      if (code === 'audio-capture') {
        this.stop();
        this.onNotice('マイクを検出できませんでした。接続を確認してください。', 'error');
        return;
      }
      if (code === 'network') {
        this.networkErrorCount += 1;
        if (this.networkErrorCount >= 3) {
          this.pause();
          this.onNotice(
            '通信が不安定なため録音を一時停止しました。接続を確認してから再開してください。',
            'error'
          );
        }
      }
    };

    rec.onend = () => {
      // Flush any uncommitted interim text before restarting or stopping
      if (this.lastInterimText) {
        const pending = this.lastInterimText;
        this.lastInterimText = '';
        this.onInterimChange('');
        this.onFinalSegment(pending);
      }

      if (this.recognition === rec) {
        this.recognition = null;
      }

      if (this.status === 'recording') {
        clearTimeout(this.restartTimer);
        this.restartTimer = setTimeout(() => {
          if (this.status === 'recording') {
            this._launchSession();
          }
        }, 250);
      }
    };

    return rec;
  }

  _launchSession() {
    if (!this.supported || !this.SpeechRecognitionCtor) return;
    try {
      const rec = this._createRecognitionInstance();
      this.recognition = rec;
      rec.start();
    } catch {
      // Retry once if previous session was still winding down
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => {
        if (this.status === 'recording' && !this.recognition) {
          try {
            const retryRec = this._createRecognitionInstance();
            this.recognition = retryRec;
            retryRec.start();
          } catch {
            this.pause();
            this.onNotice('音声認識の再開に失敗しました。「再開」ボタンをもう一度押してください。', 'error');
          }
        }
      }, 450);
    }
  }

  start() {
    if (!this.supported) {
      this.onNotice(
        'このブラウザでは音声のリアルタイム文字起こしに対応していません。iPad では Safari をご利用ください。',
        'error'
      );
      return false;
    }
    if (this.status === 'recording') return true;

    this.networkErrorCount = 0;
    this._setStatus('recording');
    this._startTimer();
    this._acquireWakeLock();
    this._launchSession();
    return true;
  }

  pause() {
    if (this.status !== 'recording') return;
    clearTimeout(this.restartTimer);
    this._setStatus('paused');
    this._pauseTimer();
    this._releaseWakeLock();

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore already-stopped errors
      }
    }
  }

  resume() {
    if (this.status !== 'paused') return;
    this.start();
  }

  stop() {
    clearTimeout(this.restartTimer);
    const wasActive = this.status !== 'idle';
    this._setStatus('idle');
    this._pauseTimer();
    this._releaseWakeLock();

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore already-stopped errors
      }
      this.recognition = null;
    }
    if (this.lastInterimText) {
      const pending = this.lastInterimText;
      this.lastInterimText = '';
      this.onInterimChange('');
      this.onFinalSegment(pending);
    }
    return wasActive;
  }

  resetTimer() {
    if (this.status === 'idle') {
      this._resetTimer();
    }
  }
}

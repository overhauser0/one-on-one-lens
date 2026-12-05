import { isRequestAuthenticated, jsonResponse } from './_shared/auth.mjs';
import {
  AIAnalysisError,
  DEFAULT_GEMINI_MODEL,
  analyzeOneOnOneTranscript,
} from './_shared/gemini.mjs';
import { ACTION_METRICS, ALIEK_AXES } from './_shared/rubric.mjs';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const DEFAULT_MAX_TRANSCRIPT_LENGTH = 100000;

function getCurrentJstDateTime(now = new Date()) {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const d = new Date(jstMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hours = String(d.getUTCHours()).padStart(2, '0');
  const minutes = String(d.getUTCMinutes()).padStart(2, '0');
  return {
    date: `${year}-${month}-${day}`,
    time: `${hours}:${minutes}`,
  };
}

function validateSessionMeta(body) {
  const defaults = getCurrentJstDateTime();

  const rawDate = typeof body.conducted_date === 'string' ? body.conducted_date.trim() : '';
  const conducted_date = rawDate || defaults.date;
  if (!DATE_RE.test(conducted_date)) {
    throw new Error('実施日の形式が正しくありません');
  }

  const rawTime = typeof body.conducted_time === 'string' ? body.conducted_time.trim() : '';
  const conducted_time = rawTime || defaults.time;
  if (!TIME_RE.test(conducted_time)) {
    throw new Error('時間の形式が正しくありません');
  }

  const classroom =
    typeof body.classroom === 'string' ? body.classroom.trim() : '';
  if (classroom.length > 100) {
    throw new Error('教室名は100文字以内で入力してください');
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (notes.length > 5000) {
    throw new Error('メモは5000文字以内で入力してください');
  }

  return { conducted_date, conducted_time, classroom, notes };
}

export function createReviewHandler({
  analyzer = analyzeOneOnOneTranscript,
  env = process.env,
} = {}) {
  return async function handler(request) {
    if (request.method !== 'POST') {
      return jsonResponse({ error: '許可されていない操作です' }, 405);
    }

    if (!isRequestAuthenticated(request, env)) {
      return jsonResponse({ error: 'ログインが必要です' }, 401);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: '入力内容の形式が正しくありません' }, 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: '入力内容の形式が正しくありません' }, 400);
    }

    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    if (!transcript) {
      return jsonResponse({ error: '文字起こしテキストが入力されていません' }, 400);
    }

    const maxLen = Number(env.MAX_TRANSCRIPT_LENGTH) || DEFAULT_MAX_TRANSCRIPT_LENGTH;
    if (transcript.length > maxLen) {
      return jsonResponse(
        { error: `文字起こしテキストが長すぎます（上限: ${maxLen.toLocaleString()}文字）` },
        400
      );
    }

    let sessionMeta;
    try {
      sessionMeta = validateSessionMeta(body);
    } catch (err) {
      return jsonResponse({ error: err.message }, 400);
    }

    const modelName = (env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();

    try {
      const analysis = await analyzer({
        apiKey: env.GEMINI_API_KEY || '',
        modelName,
        transcript,
        sessionMeta,
      });

      // Designed to be ready for future Phase 2 persistence (transcript is never returned/stored)
      return jsonResponse(
        {
          session: sessionMeta,
          action_metrics: ACTION_METRICS,
          aliek_axes: ALIEK_AXES,
          action_counts: analysis.action_counts,
          aliek_scores: analysis.aliek_scores,
          good_points: analysis.good_points,
          improvement_points: analysis.improvement_points,
          overall_comment: analysis.overall_comment,
          analyzed_at: new Date().toISOString(),
        },
        200
      );
    } catch (err) {
      if (err instanceof AIAnalysisError) {
        return jsonResponse({ error: err.message }, 502);
      }
      return jsonResponse(
        { error: 'AI分析中にエラーが発生しました。時間をおいて再度お試しください' },
        500
      );
    }
  };
}

export default createReviewHandler();

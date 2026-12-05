import { GoogleGenAI } from '@google/genai';
import {
  ACTION_METRICS,
  ALIEK_AXES,
  ONE_ON_ONE_SYSTEM_PROMPT,
  buildOutputFormatInstruction,
} from './rubric.mjs';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export class AIAnalysisError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AIAnalysisError';
  }
}

function stripMarkdownFences(rawText) {
  const trimmed = String(rawText || '').trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function normalizeNonNegativeInt(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num);
}

function normalizeFiveScaleScore(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 1;
  return Math.max(1, Math.min(5, Math.round(num)));
}

function stripCharCountAnnotations(text) {
  return String(text ?? '')
    .replace(/\s*[（(]\s*(?:約\s*)?[0-9０-９]+\s*文字(?:程度)?\s*[）)]/g, '')
    .trim();
}

function normalizeStringArray(val) {
  if (Array.isArray(val)) {
    return val
      .map((item) => stripCharCountAnnotations(item))
      .filter(Boolean)
      .slice(0, 5);
  }
  if (typeof val === 'string' && val.trim()) {
    const cleaned = stripCharCountAnnotations(val);
    return cleaned ? [cleaned] : [];
  }
  return [];
}

export function parseAndValidateAliekJson(rawText) {
  if (!rawText || !String(rawText).trim()) {
    throw new AIAnalysisError('AIからの応答が空でした。時間をおいて再度お試しください');
  }

  const cleaned = stripMarkdownFences(rawText);
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AIAnalysisError('AIからの応答を正しく読み取れませんでした');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AIAnalysisError('AIからの応答形式が正しくありませんでした');
  }

  const rawCounts =
    parsed.action_counts && typeof parsed.action_counts === 'object'
      ? parsed.action_counts
      : {};
  const action_counts = {};
  for (const metric of ACTION_METRICS) {
    action_counts[metric.key] = normalizeNonNegativeInt(rawCounts[metric.key]);
  }

  const rawScores =
    parsed.aliek_scores && typeof parsed.aliek_scores === 'object'
      ? parsed.aliek_scores
      : null;
  if (!rawScores) {
    throw new AIAnalysisError('AIからの応答にALIEK評価が含まれていませんでした');
  }

  const aliek_scores = {};
  for (const axis of ALIEK_AXES) {
    const entry = rawScores[axis.key];
    if (entry && typeof entry === 'object') {
      aliek_scores[axis.key] = {
        score: normalizeFiveScaleScore(entry.score),
        reason: stripCharCountAnnotations(entry.reason),
      };
    } else {
      aliek_scores[axis.key] = {
        score: normalizeFiveScaleScore(entry),
        reason: '',
      };
    }
  }

  const good_points = normalizeStringArray(parsed.good_points);
  const improvement_points = normalizeStringArray(parsed.improvement_points);
  const overall_comment = stripCharCountAnnotations(parsed.overall_comment);

  return {
    action_counts,
    aliek_scores,
    good_points,
    improvement_points,
    overall_comment,
  };
}

export async function analyzeOneOnOneTranscript({
  apiKey,
  modelName = DEFAULT_GEMINI_MODEL,
  transcript,
  sessionMeta = {},
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new AIAnalysisError('AI接続キーが設定されていません。管理者にお問い合わせください');
  }
  const resolvedModel = (modelName || DEFAULT_GEMINI_MODEL).trim();

  const metaLines = [];
  if (sessionMeta.conducted_date) metaLines.push(`実施日: ${sessionMeta.conducted_date}`);
  if (sessionMeta.conducted_time) metaLines.push(`時間: ${sessionMeta.conducted_time}`);
  if (sessionMeta.classroom) metaLines.push(`教室名: ${sessionMeta.classroom}`);
  if (sessionMeta.notes) metaLines.push(`メモ: ${sessionMeta.notes}`);

  const metaSection = metaLines.length
    ? `\n\n【授業情報】\n${metaLines.join('\n')}`
    : '';

  const fullPrompt =
    `${ONE_ON_ONE_SYSTEM_PROMPT}\n\n` +
    `${buildOutputFormatInstruction()}` +
    `${metaSection}\n\n` +
    `【１対１指導 文字起こしテキスト】\n${transcript}`;

  let response;
  try {
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    response = await ai.models.generateContent({
      model: resolvedModel,
      contents: fullPrompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    });
  } catch {
    throw new AIAnalysisError('AI分析の実行に失敗しました。時間をおいて再度お試しください');
  }

  const rawText = response?.text ?? '';
  return parseAndValidateAliekJson(rawText);
}

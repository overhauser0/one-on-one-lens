import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION_METRICS, ALIEK_AXES, ONE_ON_ONE_SYSTEM_PROMPT } from '../netlify/functions/_shared/rubric.mjs';
import { AIAnalysisError, parseAndValidateAliekJson } from '../netlify/functions/_shared/gemini.mjs';

test('rubric defines 3 action metrics and ALIEK 5 axes with exact company slogans', () => {
  assert.deepEqual(
    ACTION_METRICS.map((m) => m.key),
    ['approval_count', 'student_explanation_count', 'teacher_question_count']
  );

  assert.deepEqual(
    ALIEK_AXES.map((a) => `${a.letter}:${a.slogan}`),
    [
      'A:生徒の答えを否定しない',
      'L:３６５DAYSノートで日割りの宿題',
      'I:説明メインの対話指導',
      'E:ほめて伸ばして笑顔で帰す',
      'K:１日１つ感動知識、テクニック！！',
    ]
  );

  assert.ok(ONE_ON_ONE_SYSTEM_PROMPT.includes('３６５DAYSノート'));
  assert.ok(ONE_ON_ONE_SYSTEM_PROMPT.includes('生徒の答えを否定しない'));
});

test('parseAndValidateAliekJson parses fenced JSON, clamps values, and strips character counts', () => {
  const raw = [
    '```json',
    JSON.stringify({
      action_counts: {
        approval_count: 9.6,
        student_explanation_count: -3,
        teacher_question_count: '14',
      },
      aliek_scores: {
        active: { score: 8, reason: '否定せず丁寧に受け止めていた。（62文字）' },
        leading: { score: 0, reason: '日割り宿題の記載確認がなかった。(48文字)' },
        interesting: { score: 4, reason: '生徒に説明させる場面が多かった。（約55文字）' },
        encouraging: { score: 5, reason: '終始笑顔を引き出していた。' },
        knowledgeable: { score: 3, reason: '公式の覚え方のコツを紹介した。' },
      },
      good_points: ['生徒の考えを最後まで待てていた（30文字）', '具体的なほめ言葉が多かった'],
      improvement_points: [
        '計算ミスの場面で先に「どこでずれたかな？」と問いかけるとさらに良かった（45文字）',
        '３６５DAYSノートへの日割り記入を授業終盤に確認しましょう',
      ],
      overall_comment: '明るく前向きな１対１指導でした。（72文字）',
    }),
    '```',
  ].join('\n');

  const parsed = parseAndValidateAliekJson(raw);

  assert.deepEqual(parsed.action_counts, {
    approval_count: 10,
    student_explanation_count: 0,
    teacher_question_count: 14,
  });

  assert.equal(parsed.aliek_scores.active.score, 5);
  assert.equal(parsed.aliek_scores.active.reason, '否定せず丁寧に受け止めていた。');
  assert.equal(parsed.aliek_scores.leading.score, 1);
  assert.equal(parsed.aliek_scores.leading.reason, '日割り宿題の記載確認がなかった。');
  assert.equal(parsed.aliek_scores.interesting.score, 4);
  assert.equal(parsed.aliek_scores.interesting.reason, '生徒に説明させる場面が多かった。');
  assert.equal(parsed.aliek_scores.encouraging.score, 5);
  assert.equal(parsed.aliek_scores.knowledgeable.score, 3);
  assert.equal(parsed.good_points[0], '生徒の考えを最後まで待てていた');
  assert.equal(
    parsed.improvement_points[0],
    '計算ミスの場面で先に「どこでずれたかな？」と問いかけるとさらに良かった'
  );
  assert.equal(parsed.overall_comment, '明るく前向きな１対１指導でした。');
});

test('parseAndValidateAliekJson rejects invalid or incomplete responses', () => {
  assert.throws(() => parseAndValidateAliekJson(''), AIAnalysisError);
  assert.throws(() => parseAndValidateAliekJson('not json'), AIAnalysisError);
  assert.throws(
    () => parseAndValidateAliekJson(JSON.stringify({ action_counts: {} })),
    AIAnalysisError
  );
});

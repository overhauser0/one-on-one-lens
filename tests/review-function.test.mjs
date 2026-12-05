import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SESSION_COOKIE_NAME,
  createSessionToken,
} from '../netlify/functions/_shared/auth.mjs';
import { createReviewHandler } from '../netlify/functions/review.mjs';

const TEST_ENV = {
  APP_PASSWORD: 'secret',
  SESSION_SECRET: 'review-test-secret-0123456789abcdef',
  GEMINI_API_KEY: 'fake-key',
  GEMINI_MODEL: 'gemini-2.5-flash',
};

function makeAuthCookie() {
  const token = createSessionToken(TEST_ENV.SESSION_SECRET);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

test('review function rejects unauthenticated requests with 401', async () => {
  const handler = createReviewHandler({ env: TEST_ENV });
  const res = await handler(
    new Request('https://example.netlify.app/api/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: 'テスト' }),
    })
  );
  assert.equal(res.status, 401);
});

test('review function validates inputs and runs ALIEK analyzer without returning transcript', async () => {
  const calls = [];
  const fakeAnalyzer = async (args) => {
    calls.push(args);
    return {
      action_counts: {
        approval_count: 6,
        student_explanation_count: 4,
        teacher_question_count: 9,
      },
      aliek_scores: {
        active: { score: 5, reason: '受け止めが丁寧でした' },
        leading: { score: 4, reason: '日割り宿題を明確に指示しました' },
        interesting: { score: 4, reason: '対話中心で進めました' },
        encouraging: { score: 5, reason: '笑顔で終えられました' },
        knowledgeable: { score: 4, reason: '図解のコツを伝えられました' },
      },
      good_points: ['生徒の解答プロセスをよく承認できていた', '発問のテンポが良かった'],
      improvement_points: ['応用問題に入る前に生徒自身の言葉で要点をまとめてもらうとさらに良い'],
      overall_comment: '非常に良い１対１指導でした。',
    };
  };

  const handler = createReviewHandler({ analyzer: fakeAnalyzer, env: TEST_ENV });

  // Empty transcript -> 400
  const emptyRes = await handler(
    new Request('https://example.netlify.app/api/review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: makeAuthCookie(),
      },
      body: JSON.stringify({ transcript: '   ' }),
    })
  );
  assert.equal(emptyRes.status, 400);

  // Invalid date -> 400
  const badDateRes = await handler(
    new Request('https://example.netlify.app/api/review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: makeAuthCookie(),
      },
      body: JSON.stringify({ conducted_date: '2026/12/04', transcript: 'テスト' }),
    })
  );
  assert.equal(badDateRes.status, 400);

  // Valid request -> 200
  const okRes = await handler(
    new Request('https://example.netlify.app/api/review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: makeAuthCookie(),
      },
      body: JSON.stringify({
        conducted_date: '2026-12-04',
        conducted_time: '17:30',
        classroom: '新宿教室',
        notes: '中2数学',
        transcript: 'いい考え方だね！どうしてそう思ったか教えてくれる？',
      }),
    })
  );
  assert.equal(okRes.status, 200);
  const data = await okRes.json();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].modelName, 'gemini-2.5-flash');
  assert.deepEqual(data.session, {
    conducted_date: '2026-12-04',
    conducted_time: '17:30',
    classroom: '新宿教室',
    notes: '中2数学',
  });
  assert.equal(data.action_counts.approval_count, 6);
  assert.equal(data.aliek_scores.active.score, 5);
  assert.equal('transcript' in data, false);
});

test('public/index.html uses non-technical Japanese and matches app title', () => {
  const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  assert.ok(html.includes('１対１指導　ALIEKチェック'));
  assert.equal(html.includes('PostgreSQL'), false);
  assert.equal(html.includes('student_cd'), false);
  assert.equal(html.includes('JSON'), false);
  assert.equal(html.includes('Netlify'), false);
});

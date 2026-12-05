import {
  buildSessionCookieHeader,
  createSessionToken,
  getAppPassword,
  getSessionSecret,
  jsonResponse,
  verifyPassword,
} from './_shared/auth.mjs';
import { ACTION_METRICS, ALIEK_AXES } from './_shared/rubric.mjs';

export function createLoginHandler(env = process.env) {
  return async function handler(request) {
    if (request.method !== 'POST') {
      return jsonResponse({ error: '許可されていない操作です' }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: '入力内容を確認してください' }, 400);
    }

    const expectedPassword = getAppPassword(env);
    if (!expectedPassword) {
      return jsonResponse(
        { error: 'ログイン用パスワードが未設定です。管理者にお問い合わせください' },
        500
      );
    }

    const password = typeof body?.password === 'string' ? body.password : '';
    if (!verifyPassword(password, expectedPassword)) {
      return jsonResponse({ error: 'パスワードが違います' }, 401);
    }

    const token = createSessionToken(getSessionSecret(env));
    return jsonResponse(
      {
        authenticated: true,
        rubric: {
          action_metrics: ACTION_METRICS,
          aliek_axes: ALIEK_AXES,
        },
      },
      200,
      {
        'Set-Cookie': buildSessionCookieHeader(token, request),
      }
    );
  };
}

export default createLoginHandler();

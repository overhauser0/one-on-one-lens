import { isRequestAuthenticated, jsonResponse } from './_shared/auth.mjs';
import { ACTION_METRICS, ALIEK_AXES } from './_shared/rubric.mjs';

export function createSessionHandler(env = process.env) {
  return async function handler(request) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: '許可されていない操作です' }, 405);
    }
    const authenticated = isRequestAuthenticated(request, env);
    if (!authenticated) {
      return jsonResponse({ authenticated: false }, 200);
    }
    return jsonResponse(
      {
        authenticated: true,
        rubric: {
          action_metrics: ACTION_METRICS,
          aliek_axes: ALIEK_AXES,
        },
      },
      200
    );
  };
}

export default createSessionHandler();

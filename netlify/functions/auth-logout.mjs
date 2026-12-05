import { buildClearSessionCookieHeader, jsonResponse } from './_shared/auth.mjs';

export default async function handler(request) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: '許可されていない操作です' }, 405);
  }
  return jsonResponse(
    { authenticated: false },
    200,
    {
      'Set-Cookie': buildClearSessionCookieHeader(request),
    }
  );
}

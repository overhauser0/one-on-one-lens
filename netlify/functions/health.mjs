import { jsonResponse } from './_shared/auth.mjs';

export default async function handler() {
  return jsonResponse({ status: 'ok' }, 200);
}

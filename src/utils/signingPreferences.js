const KEY = 'quantumsafe_skip_sign_explanation_v1';
export function skipSigningExplanation() {
  try { return localStorage.getItem(KEY) === 'true'; } catch { return false; }
}
export function rememberSigningExplanation(skip) {
  try { localStorage.setItem(KEY, String(!!skip)); } catch { /* optional preference */ }
}

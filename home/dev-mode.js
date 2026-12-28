// Dev Mode only shows or hides the Edit and Delete buttons.
//
// This is not real security. The check runs in the visitor's browser, and the
// database accepts edits from anyone who has the public key. Real protection
// needs Supabase Auth plus row level security rules.
const PASSCODE_SHA256 = '0be2080cea927427e9d55ddfe63e8bb69c76e10f7734d325e1c0277773f58188';
const SESSION_KEY = 'flyer_dev_mode';

export function isDevMode() {
  try { return sessionStorage.getItem(SESSION_KEY) === 'true'; } catch { return false; }
}

export async function unlockDevMode(passcode) {
  const bytes = new TextEncoder().encode(passcode.trim());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== PASSCODE_SHA256) return false;
  sessionStorage.setItem(SESSION_KEY, 'true');
  return true;
}

export function exitDevMode() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* storage is blocked */ }
}

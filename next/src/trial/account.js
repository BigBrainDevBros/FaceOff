// Takes the place of account/account.js in a trial build. There is one local player, the record stays in this browser, and nothing is requested from any server.
import { t } from '../i18n.js';
import { createProgress as create } from '../account/progress.js';

const PREFIX = 'faceoff.trial.', UID = 'trial';

function trialStore() {
  try { const s = globalThis.localStorage; s.getItem(PREFIX); return { getItem: (k) => s.getItem(PREFIX + k), setItem: (k, v) => s.setItem(PREFIX + k, v), removeItem: (k) => s.removeItem(PREFIX + k) }; } catch { /* blocked, or Node */ }
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

export function createAccount() {
  let row = { data: {}, updated_at: '0' }; // stands for the server's copy
  return {
    storage: trialStore(), signedIn: () => true, uid: () => UID, name: () => t('玩家', 'Player'), get state() { return { signedIn: true, uid: UID, name: t('玩家', 'Player') }; }, reachable: false,
    readRow: async () => ({ ok: true, row }), writeData: async (uid, data) => { row = { data, updated_at: String(+row.updated_at + 1) }; return { ok: true, updated_at: row.updated_at }; },
    rpc: async () => ({ ok: false, missing: true }), on: () => () => {}, beforeSignOut() {},
  };
}
export const createProgress = (account) => create(account);

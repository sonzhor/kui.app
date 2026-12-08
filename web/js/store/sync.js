// Синхронизация прогресса между устройствами через сервер Küi.
// Ключ — 43 символа base64url (256 бит), хранится только у пользователя;
// сервер хранит данные под sha256 ключа. Это не аккаунт: кто знает ключ, тот видит прогресс.

export function newSyncKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const isSyncKey = (k) => /^[A-Za-z0-9_-]{32,128}$/.test(String(k || '').trim());

export async function pushProgress(api, key, progress, profile) {
  return api.syncPush(key, { v: 2, profile: { name: profile.name, settings: profile.settings }, progress: progress.export() });
}

export async function pullProgress(api, key, progress) {
  const res = await api.syncPull(key);
  const data = res && res.data;
  if (!data || !data.progress) throw new Error('Бұл кілт бойынша жетістік деректері жоқ');
  progress.import(data.progress);
  return { savedAt: res.saved_at, profile: data.profile };
}

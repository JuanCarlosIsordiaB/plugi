import { useSyncExternalStore } from 'react';
import { authenticated, useSignedIn } from './api';

let favIds: Set<string> = new Set();
const listeners = new Set<() => void>();
function notify() { listeners.forEach(fn => fn()); }
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function useFavoriteIds() {
  return useSyncExternalStore(subscribe, () => favIds, () => new Set<string>());
}
export function isFavorite(id: string) { return favIds.has(id); }

export function clearFavorites() { favIds = new Set(); notify(); }

export async function loadFavorites() {
  try {
    const list = await authenticated<{ id: string }[]>('/stations/favorites');
    favIds = new Set(list.map(s => s.id));
    notify();
  } catch { favIds = new Set(); notify(); }
}

export async function toggleFavorite(id: string): Promise<void> {
  const was = favIds.has(id);
  if (was) favIds.delete(id); else favIds.add(id);
  notify();
  try {
    await authenticated(`/stations/${encodeURIComponent(id)}/favorite`, {
      method: was ? 'DELETE' : 'POST',
    });
  } catch {
    if (was) favIds.add(id); else favIds.delete(id);
    notify();
    throw new Error('Could not update favorite. Try again.');
  }
}

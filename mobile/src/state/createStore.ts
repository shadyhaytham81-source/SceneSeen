import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** A value shared by all screens and kept on this device. */
export function createStore<T>(key: string, initial: T, restore: (saved: T) => T = (v) => v) {
  let value = initial;
  let ready = false;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  AsyncStorage.getItem(key)
    .then((raw) => {
      if (raw && value === initial) value = restore(JSON.parse(raw) as T);
    })
    .catch(() => {}) // private browsing or corrupt data: start empty
    .finally(() => {
      ready = true;
      notify();
    });

  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };

  return {
    get: () => value,
    set(update: (current: T) => T) {
      value = update(value);
      notify();
      AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {}); // storage full: keep it in memory
    },
    use: () => useSyncExternalStore(subscribe, () => value, () => value),
    useReady: () => useSyncExternalStore(subscribe, () => ready, () => ready),
  };
}

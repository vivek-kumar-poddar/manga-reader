import { listen } from '@tauri-apps/api/event';

// A component may unmount before Tauri finishes registering its listener.
export function listenToPayload<T>(name: string, receive: (payload: T) => void) {
  let active = true;
  const registration = listen<T>(name, ({ payload }) => {
    if (active) receive(payload);
  }).catch(() => undefined);
  return () => {
    if (!active) return;
    active = false;
    void registration.then((unlisten) => unlisten?.()).catch(() => {});
  };
}

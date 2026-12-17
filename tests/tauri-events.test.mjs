import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { mockIPC, clearMocks } from '@tauri-apps/api/mocks';
import { listenToPayload } from '../src/tauri-bridge/events.ts';

test('native events stop immediately even if registration is still pending', async (t) => {
  globalThis.window = { crypto: globalThis.crypto };
  t.after(() => {
    clearMocks();
    delete globalThis.window;
  });

  const registration = Promise.withResolvers();
  const removed = [];
  let handler;
  mockIPC((command, args) => {
    if (command === 'plugin:event|listen') {
      handler = args.handler;
      return registration.promise;
    }
    if (command === 'plugin:event|unlisten') removed.push(args.eventId);
  });

  const received = [];
  const stop = listenToPayload('manga-import-saved', (id) => received.push(id));
  const send = (payload) => window.__TAURI_INTERNALS__.runCallback(handler, { payload });
  send('first');
  stop();
  send('late');
  registration.resolve(42);
  await setImmediate();
  stop();
  await setImmediate();
  assert.deepEqual(received, ['first']);
  assert.deepEqual(removed, [42]);
});

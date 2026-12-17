import assert from 'node:assert/strict';
import test from 'node:test';
import { ImageQueue } from '../src/imageQueue.ts';
import { limits } from '../src/limits.ts';

test('a shared image keeps loading until its last subscriber leaves', async () => {
  const queue = new ImageQueue();
  const completed = [];
  let runs = 0;
  const run = async () => {
    runs++;
  };
  const cancel = queue.enqueue({ key: 'page', run, onComplete: () => completed.push('first') });
  queue.enqueue({ key: 'page', run, onComplete: () => completed.push('second') });
  cancel();
  await Promise.resolve();
  assert.equal(runs, 1);
  assert.deepEqual(completed, ['second']);
  assert.equal(queue.runningCount, 0);
});

test('canceling the last waiting subscriber removes only that image', async () => {
  const queue = new ImageQueue();
  const gate = Promise.withResolvers();
  for (let i = 0; i < limits.desktopPageConcurrency; i++) {
    queue.enqueue({ key: String(i), run: () => gate.promise });
  }
  const pending = queue.pendingCount;
  const task = { key: 'waiting', run: async () => {} };
  const first = queue.enqueue(task);
  const second = queue.enqueue(task);
  first();
  assert.equal(queue.pendingCount, pending + 1);
  second();
  assert.equal(queue.pendingCount, pending);
  queue.clear();
  gate.resolve();
  await gate.promise;
  assert.equal(queue.runningCount, 0);
});

test('a canceled running image can be retried under the same key', async () => {
  const queue = new ImageQueue();
  let signal;
  const completed = [];
  const cancel = queue.enqueue({
    key: 'page',
    run: async (s) => {
      signal = s;
    },
    onComplete: () => completed.push('old'),
  });
  cancel();
  assert.equal(signal.aborted, true);
  queue.enqueue({ key: 'page', run: async () => {}, onComplete: () => completed.push('retry') });
  cancel();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(completed, ['retry']);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { computeChapterIndexOrder } from '../src/web/indexing/chapterOrder.ts';

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/chapter-order.json', import.meta.url), 'utf8'),
);

for (const { name, count, priority, order } of fixtures) {
  test(name, () => assert.deepEqual(computeChapterIndexOrder(count, priority), order));
}

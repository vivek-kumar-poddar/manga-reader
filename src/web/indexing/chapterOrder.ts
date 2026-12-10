export function computeChapterIndexOrder(chapterCount: number, priority?: number): number[] {
  if (chapterCount <= 0) return [];
  const order: number[] = [];
  const visited = new Uint8Array(chapterCount);
  if (priority !== undefined && priority >= 0 && priority < chapterCount) {
    order.push(priority);
    visited[priority] = 1;
    for (let step = 1; step <= 10; step++) {
      if (priority + step < chapterCount && !visited[priority + step]) {
        order.push(priority + step);
        visited[priority + step] = 1;
      }
      if (priority >= step && !visited[priority - step]) {
        order.push(priority - step);
        visited[priority - step] = 1;
      }
    }
  }
  for (let i = 0; i < chapterCount; i++) {
    if (!visited[i]) {
      order.push(i);
      visited[i] = 1;
    }
  }
  return order;
}

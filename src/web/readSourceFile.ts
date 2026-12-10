import type { SourceFile } from '../importTypes';
import { limits, withinTime } from '../limits';

export function readSourceFile(source: SourceFile): Promise<File> {
  return withinTime(
    source instanceof File ? Promise.resolve(source) : source.getFile(),
    limits.ioTimeoutMs,
    'Reading file',
  );
}

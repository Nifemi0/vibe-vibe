/** Deep copy of plain JSON data (all engine state is plain JSON). */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

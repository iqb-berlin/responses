// The empty first alternative exposes the capture slots without running the
// pattern on an answer. Escaped parentheses and non-capturing groups do not count.
export function fragmentCount(pattern?: string): number | undefined {
  if (!pattern) return 0;
  try {
    return (new RegExp(`|${pattern}`).exec('')?.length ?? 1) - 1;
  } catch {
    // Defer invalid regex syntax to the pattern compiler. Its arity is unknown.
    return undefined;
  }
}

export function validFragment(index: number | undefined, count: number | undefined): boolean {
  return index === undefined || (Number.isInteger(index) && index >= -1 &&
    (count === undefined || (count > 0 && index < count)));
}

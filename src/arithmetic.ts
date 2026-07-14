export function saturatedAdd(left: number, right: number): number {
  return left > Number.MAX_VALUE - right ? Number.MAX_VALUE : left + right
}

export function safeCacheRatio(input: number, cached: number): number | undefined {
  const total = input + cached
  if (Number.isFinite(total)) return total === 0 ? undefined : cached / total
  const largest = Math.max(input, cached)
  if (largest === 0) return undefined
  return cached / largest / (input / largest + cached / largest)
}

/** Shared gear/rune auto-enhance stop ladder. The caller owns its RNG stream and attempt event. */
export const ENHANCE_TARGETS = [3, 6, 9, 12, 15] as const;
export function runAutoEnhance(options: { target: number; maxLevel: number; level: () => number; nextCost: () => number; gold: () => number; attempt: () => { success: boolean; cost: number } | null; maxAttempts?: number }) {
  let attempts = 0, successes = 0, failures = 0, goldSpent = 0;
  const safetyCap = Math.min(10000, options.maxAttempts ?? 10000);
  while (options.level() < options.target && options.level() < options.maxLevel && attempts < safetyCap && options.gold() >= options.nextCost()) {
    const result = options.attempt(); if (!result) break;
    attempts++; goldSpent += result.cost;
    if (result.success) successes++; else failures++;
  }
  const stop = options.level() >= options.target ? 'target' : options.level() >= options.maxLevel ? 'max' : attempts >= safetyCap ? 'safety' : 'gold';
  return { attempts, successes, failures, goldSpent, stop } as const;
}

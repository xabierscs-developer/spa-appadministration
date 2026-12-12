type SchedulerLike = { yield?: () => Promise<void> };

/** Cede el hilo principal (scheduler.yield cuando existe) para mantener la interacción fluida. */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: SchedulerLike }).scheduler;
  if (scheduler?.yield) return scheduler.yield();
  return new Promise(resolve => setTimeout(resolve, 0));
}

/** Filtra una lista larga por lotes, cediendo el hilo entre lotes. Cancelable con `signal`. */
export async function filterInChunks<T>(items: readonly T[], predicate: (item: T) => boolean, signal?: { cancelled: boolean }, budgetMs = 8): Promise<T[]> {
  const result: T[] = [];
  let started = performance.now();
  for (let index = 0; index < items.length; index += 1) {
    if (predicate(items[index]!)) result.push(items[index]!);
    if (performance.now() - started > budgetMs) {
      await yieldToMain();
      if (signal?.cancelled) return result;
      started = performance.now();
    }
  }
  return result;
}

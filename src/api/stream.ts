export type StreamStatus = "connecting" | "live" | "polling" | "offline";

type SourceLike = {
  readyState: number;
  close(): void;
  addEventListener(type: string, listener: (event: MessageEvent) => void): void;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
};
export type SourceFactory = (url: string) => SourceLike;

export type StreamOptions = {
  url: string;
  events: string[];
  onEvent: (type: string, data: string, id: string) => void;
  onStatus?: (status: StreamStatus) => void;
  /** Se llama cada `pollMs` mientras el flujo no está disponible y al reanudarlo (resincronización). */
  onPoll?: () => void;
  maxFailuresBeforePolling?: number;
  pollMs?: number;
  staleMs?: number;
  factory?: SourceFactory;
};

const CLOSED = 2;

/** Conexión SSE con reconexión exponencial, vigilancia de latidos y degradación a polling. */
export function createEventStream(options: StreamOptions): { close(): void } {
  const { url, events, onEvent, onStatus, onPoll } = options;
  const maxFailures = options.maxFailuresBeforePolling ?? 3;
  const pollMs = options.pollMs ?? 15_000;
  const staleMs = options.staleMs ?? 45_000;
  const factory: SourceFactory = options.factory ?? (u => new EventSource(u) as unknown as SourceLike);

  let source: SourceLike | undefined;
  let failures = 0;
  let closed = false;
  let status: StreamStatus = "connecting";
  let reopenTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const setStatus = (next: StreamStatus) => {
    if (status !== next) { status = next; onStatus?.(next); }
  };
  const stopPolling = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = undefined; } };
  const startPolling = () => {
    if (pollTimer || !onPoll) return;
    onPoll();
    pollTimer = setInterval(onPoll, pollMs);
  };
  const armWatchdog = () => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = setTimeout(() => handleFailure(true), staleMs);
  };

  function handleFailure(forceReopen: boolean) {
    if (closed) return;
    failures += 1;
    if (watchdog) clearTimeout(watchdog);
    if (typeof navigator !== "undefined" && navigator.onLine === false) setStatus("offline");
    else setStatus(failures >= maxFailures ? "polling" : "connecting");
    if (failures >= maxFailures) startPolling();
    if (forceReopen || source?.readyState === CLOSED) {
      source?.close();
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)) + Math.random() * 500;
      reopenTimer = setTimeout(open, delay);
    }
  }

  function open() {
    if (closed) return;
    setStatus(failures >= maxFailures ? "polling" : "connecting");
    const current = factory(url);
    source = current;
    current.onopen = () => {
      const recovered = failures > 0;
      failures = 0;
      stopPolling();
      setStatus("live");
      armWatchdog();
      if (recovered) onPoll?.();
    };
    current.onerror = () => handleFailure(false);
    current.addEventListener("heartbeat", () => armWatchdog());
    for (const type of events) {
      current.addEventListener(type, (event: MessageEvent) => {
        armWatchdog();
        onEvent(type, String(event.data), event.lastEventId ?? "");
      });
    }
  }

  open();

  return {
    close() {
      closed = true;
      source?.close();
      stopPolling();
      if (reopenTimer) clearTimeout(reopenTimer);
      if (watchdog) clearTimeout(watchdog);
    },
  };
}

export function parsePanelEvent<T = unknown>(data: string): T | undefined {
  try { return JSON.parse(data) as T; } catch { return undefined; }
}

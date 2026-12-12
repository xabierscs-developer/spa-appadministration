import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEventStream, parsePanelEvent, type StreamStatus } from "../../src/api/stream";

class FakeSource {
  static instances: FakeSource[] = [];
  readyState = 0;
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  closed = false;
  constructor(public url: string) { FakeSource.instances.push(this); }
  addEventListener(type: string, fn: (e: MessageEvent) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  close() { this.closed = true; this.readyState = 2; }
  open() { this.readyState = 1; this.onopen?.(new Event("open")); }
  fail(fatal = true) { this.readyState = fatal ? 2 : 0; this.onerror?.(new Event("error")); }
  emit(type: string, data: string) { this.listeners.get(type)?.forEach(fn => fn({ data, lastEventId: "7" } as MessageEvent)); }
}

beforeEach(() => { vi.useFakeTimers(); FakeSource.instances = []; vi.spyOn(Math, "random").mockReturnValue(0); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const make = (extra: Partial<Parameters<typeof createEventStream>[0]> = {}) => {
  const statuses: StreamStatus[] = [];
  const events: [string, string][] = [];
  const onPoll = vi.fn();
  const handle = createEventStream({
    url: "/events", events: ["operation.updated"], onEvent: (type, data) => events.push([type, data]), onStatus: s => statuses.push(s), onPoll,
    factory: url => new FakeSource(url), ...extra,
  });
  return { handle, statuses, events, onPoll, source: () => FakeSource.instances.at(-1)! };
};

describe("createEventStream", () => {
  it("pasa a live al abrir y entrega los eventos", () => {
    const { statuses, events, source } = make();
    source().open();
    source().emit("operation.updated", '{"a":1}');
    expect(statuses).toEqual(["live"]);
    expect(events).toEqual([["operation.updated", '{"a":1}']]);
  });

  it("reconecta con backoff exponencial cuando el flujo se cierra", () => {
    const { source } = make();
    source().fail();
    expect(FakeSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(2000);
    expect(FakeSource.instances).toHaveLength(2);
    source().fail();
    vi.advanceTimersByTime(3999);
    expect(FakeSource.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSource.instances).toHaveLength(3);
  });

  it("degrada a polling tras varios fallos y resincroniza al recuperar", () => {
    const { statuses, onPoll, source } = make({ pollMs: 5000 });
    source().fail(); vi.advanceTimersByTime(2000);
    source().fail(); vi.advanceTimersByTime(4000);
    source().fail();
    expect(statuses.at(-1)).toBe("polling");
    expect(onPoll).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(onPoll.mock.calls.length).toBeGreaterThanOrEqual(3);
    vi.advanceTimersByTime(8000);
    source().open();
    expect(statuses.at(-1)).toBe("live");
    const callsAtRecovery = onPoll.mock.calls.length;
    vi.advanceTimersByTime(20_000);
    expect(onPoll.mock.calls.length).toBe(callsAtRecovery);
  });

  it("no reabre manualmente si el navegador sigue reintentando (CONNECTING)", () => {
    const { statuses, source } = make();
    source().fail(false);
    vi.advanceTimersByTime(10_000);
    expect(FakeSource.instances).toHaveLength(1);
    expect(statuses).not.toContain("polling");
  });

  it("el vigilante reabre el flujo si dejan de llegar latidos", () => {
    const { source } = make({ staleMs: 3000 });
    source().open();
    vi.advanceTimersByTime(3000);
    vi.advanceTimersByTime(3000);
    expect(FakeSource.instances.length).toBeGreaterThan(1);
  });

  it("close() cancela temporizadores y deja de reabrir", () => {
    const { handle, source } = make();
    source().fail();
    handle.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeSource.instances).toHaveLength(1);
  });
});

describe("parsePanelEvent", () => {
  it("devuelve undefined con JSON inválido", () => {
    expect(parsePanelEvent("{")).toBeUndefined();
    expect(parsePanelEvent<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });
});

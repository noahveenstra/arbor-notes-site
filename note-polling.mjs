import { traceCycle, traceTimer } from "./request-counter.mjs";

const idleInterval = 120_000;
const stretchedInterval = 300_000;
const eventGap = 1_000;
const stretchAfterEmpty = 2;

// Scheduled background reads only. Saves stay on their own debounced path and
// never wait for this scheduler or for tab leadership.
export function notePolling({ poll, available, busy, cooldown, retryDelay, withLock = work => work(),
  now = Date.now, arm = setTimeout, disarm = clearTimeout, jitter = () => 0 }) {
  let timer, running = false, stopped = false, followUp = false;
  let due = Infinity, lastStart = -Infinity, blockedUntil = 0, failures = 0, emptyStreak = 0;
  const signals = new Map();
  const prompt = new Set(["start", "return", "notification", "manual", "reconnect"]);

  function interval() {
    const base = emptyStreak >= stretchAfterEmpty ? stretchedInterval : idleInterval;
    const spread = Math.max(0, Number(jitter()) || 0);
    return base + spread;
  }

  function schedule() {
    disarm(timer);
    if (stopped || running || !available() || !Number.isFinite(due)) return;
    const time = now();
    const next = Math.max(due, blockedUntil, lastStart + eventGap, time + cooldown(),
      busy() ? time + eventGap : time);
    timer = arm(() => {
      traceTimer("delta");
      void run();
    }, Math.min(2 ** 31 - 1, Math.max(0, next - time)));
  }

  async function run() {
    if (stopped || running || !available()) return;
    if (busy() || now() < blockedUntil || cooldown() > 0) { schedule(); return; }
    running = true;
    due = Infinity;
    const canContinue = () => !stopped && available() && !busy() &&
      now() >= blockedUntil && cooldown() === 0;
    try {
      let started = false;
      await withLock(async () => {
        if (!canContinue()) return;
        started = true;
        followUp = false;
        lastStart = now();
        traceCycle("delta");
        const changed = await poll(canContinue);
        failures = 0;
        emptyStreak = changed ? 0 : emptyStreak + 1;
      });
      if (!started) due = Math.min(due, now() + eventGap);
    } catch (error) {
      const fallback = Math.min(stretchedInterval, 2_000 * 2 ** failures);
      failures = Math.min(failures + 1, 8);
      blockedUntil = Math.max(blockedUntil, now() + (retryDelay(error, fallback) ?? fallback));
    } finally {
      const time = now();
      const next = blockedUntil > time ? blockedUntil : time + interval();
      due = Math.min(due, next);
      running = false;
      schedule();
    }
  }

  return {
    request(reason) {
      if (stopped || reason === "saved") return;
      const time = now();
      if (prompt.has(reason)) {
        // Wake clears the timer, so a repeat still reschedules. If the check
        // for this burst already finished, one later pass catches a save that
        // landed while it was running. Further repeats do not add passes.
        if (time - (signals.get(reason) ?? -Infinity) < eventGap) {
          if (!followUp && lastStart !== -Infinity && due > lastStart + eventGap) {
            followUp = true;
            due = Math.min(due, lastStart + eventGap);
          }
          schedule();
          return;
        }
        signals.set(reason, time);
      }
      // A prompt check still waits out an active backoff deadline.
      due = Math.min(due, Math.max(time, lastStart + eventGap));
      schedule();
    },
    wake: schedule,
    stop() {
      stopped = true;
      disarm(timer);
    }
  };
}

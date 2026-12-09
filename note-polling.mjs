const fastInterval = 5_000;
const idleInterval = 30_000;
const burstDuration = 30_000;
const eventGap = 1_000;

// Only background reads use this scheduler. Callers keep saving and reading
// on demand through their existing paths.
export function notePolling({ poll, available, busy, cooldown, retryDelay, withLock = work => work(),
  now = Date.now, arm = setTimeout, disarm = clearTimeout }) {
  let timer, running = false, stopped = false;
  let due = Infinity, lastStart = -Infinity, burstUntil = 0, blockedUntil = 0, failures = 0;
  const signals = new Map();

  function schedule() {
    disarm(timer);
    if (stopped || running || !available() || !Number.isFinite(due)) return;
    const time = now();
    const next = Math.max(due, blockedUntil, lastStart + eventGap, time + cooldown(),
      busy() ? time + eventGap : time);
    timer = arm(run, Math.min(2 ** 31 - 1, Math.max(0, next - time)));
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
        lastStart = now();
        const changed = await poll(canContinue);
        failures = 0;
        if (changed) burstUntil = now() + burstDuration;
      });
      if (!started) due = Math.min(due, now() + fastInterval);
    } catch (error) {
      const fallback = Math.min(60_000, fastInterval * 2 ** failures);
      failures = Math.min(failures + 1, 4);
      blockedUntil = Math.max(blockedUntil, now() + (retryDelay(error, fallback) ?? fallback));
    } finally {
      const time = now();
      // Stop the burst on time even if a poll or duplicate event straddled it.
      const interval = time + fastInterval < burstUntil ? fastInterval : idleInterval;
      const next = blockedUntil > time ? blockedUntil : time + interval;
      due = Math.min(due, next);
      running = false;
      schedule();
    }
  }

  return {
    request(reason) {
      if (stopped) return;
      const time = now();
      if (reason === "return" || reason === "notification") {
        if (time - (signals.get(reason) ?? -Infinity) < eventGap) return;
        signals.set(reason, time);
      }
      if (reason === "saved" || ((reason === "start" || reason === "return") && time >= burstUntil)) {
        burstUntil = time + burstDuration;
      }
      due = Math.min(due, reason === "saved" ? time + fastInterval : Math.max(time, lastStart + eventGap));
      schedule();
    },
    wake: schedule,
    stop() {
      stopped = true;
      disarm(timer);
    }
  };
}

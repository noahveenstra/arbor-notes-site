// A digital floor keeps rounding noise out of both the meter and the detector.
// Levels above it are displayed on a log scale, including quiet headset input.
export function meterLevel(rms) {
  return Math.max(0, Math.min(1, (20 * Math.log10(rms) + 84) / 60));
}

// 16 kHz mono. Estimate background over overlapping two-second windows.
// Ignore digital silence from device startup when estimating the noise floor.
// Demand a sustained rise within a second, so isolated clicks don't accumulate.
export function hasSignal(samples) {
  const energies = [];
  for (let i = 0; i + 320 <= samples.length; i += 320) {
    let sum = 0, squares = 0;
    for (let j = i; j < i + 320; j++) {
      const value = samples[j];
      sum += value;
      squares += value * value;
    }
    energies.push(Math.sqrt(Math.max(0, squares / 320 - (sum / 320) ** 2)));
  }
  for (let i = 0; i < energies.length; i += 50) {
    const window = energies.slice(i, i + 100);
    const sorted = window.filter(x => x > 0.00001).sort((a, b) => a - b);
    if (sorted.length >= 6) {
      const background = sorted[Math.floor(sorted.length * .15)];
      // A clip may start and end in the middle of a word. Cap the required
      // contrast for strong input while admitting softer speech above noise.
      const threshold = Math.max(.00012, Math.min(.01, background * 2.5));
      let active = 0;
      for (let j = 0; j < window.length; j++) {
        if (window[j] >= threshold) active++;
        if (j >= 50 && window[j - 50] >= threshold) active--;
        if (active >= 6) return true;
      }
    }
    if (window.length < 100) break;
  }
  return false;
}

/**
 * TempoMap Class — v17.30
 * Handles tick-to-second translation with O(log T) lookup.
 */
class TempoMap {
  constructor(rawTempoMap, ticksPerBeat) {
    this.ticksPerBeat = ticksPerBeat;
    this.map = [{ tick: 0, uspb: 500000, seconds: 0 }];

    // De-duplicate and precompute absolute seconds
    for (let i = 0; i < rawTempoMap.length; i++) {
      let entry = rawTempoMap[i];
      let last = this.map[this.map.length - 1];
      if (entry.tick === last.tick) {
        last.uspb = entry.uspb;
      } else {
        let elapsed = (entry.tick - last.tick) / ticksPerBeat * (last.uspb / 1000000);
        this.map.push({
          tick: entry.tick,
          uspb: entry.uspb,
          seconds: last.seconds + elapsed
        });
      }
    }
  }

  tickToSeconds(targetTick) {
    if (targetTick <= 0) return 0;
    let lo = 0, hi = this.map.length, mid;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (this.map[mid].tick <= targetTick) lo = mid + 1; else hi = mid;
    }
    let idx = lo - 1;
    let last = this.map[idx];
    let elapsedTicks = targetTick - last.tick;
    return last.seconds + (elapsedTicks / this.ticksPerBeat * (last.uspb / 1000000));
  }
}

// Global exposure for non-module loading if needed (compatibility)
window.MV = window.MV || {};
window.MV.TempoMap = TempoMap;

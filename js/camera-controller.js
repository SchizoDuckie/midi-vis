/**
 * CameraController Class — v17.30 (ES6)
 * Precomputes focus timeline and manages smooth camera lerping.
 */
class CameraController {
  constructor(ptracks, cx, cz, scoreW, scoreH) {
    this._cx = cx;
    this._cz = cz;
    this._scoreW = scoreW;
    this._scoreH = scoreH;
    this._trackCount = ptracks.length;
    this._ptracks = ptracks;

    // ── Precompute focus timeline ──
    const events = [];
    for (let ti = 0; ti < ptracks.length; ti++) {
      const pt = ptracks[ti];
      if (pt.isDrum || pt.momentCount === 0) continue;
      
      let lastTime = -100;
      let inSegment = false;
      for (let mi = 0; mi < pt.momentCount; mi++) {
        const t = pt.times[mi];
        if (t - lastTime > 2.0) {
          if (inSegment) events.push({ time: lastTime + 1.0, trackIdx: ti, type: 0 }); 
          events.push({ time: t, trackIdx: ti, type: 1 });
          inSegment = true;
        }
        lastTime = t;
      }
      if (inSegment) events.push({ time: lastTime + 1.0, trackIdx: ti, type: 0 });
    }
    events.sort((a, b) => a.time - b.time || b.type - a.type);

    const active = {}; 
    const focusTimeline = [];
    let currentFocus = -1;
    let lastSwitchTime = -100;

    for (const ev of events) {
      if (ev.type === 1) active[ev.trackIdx] = ev.time;
      else delete active[ev.trackIdx];

      let bestTrack = -1, latestStart = -1;
      for (const id in active) {
        if (active[id] > latestStart) {
          latestStart = active[id];
          bestTrack = parseInt(id);
        }
      }

      if (bestTrack !== -1) {
        const isNovel = (ev.trackIdx === bestTrack);
        if (currentFocus === -1 || (isNovel && (ev.time - lastSwitchTime >= 1.5))) {
          currentFocus = bestTrack;
          focusTimeline.push({ time: ev.time, focusTrack: currentFocus });
          lastSwitchTime = ev.time;
        }
      } else if (currentFocus !== -1) {
        currentFocus = -1;
      }
    }

    this._focusCount = focusTimeline.length;
    this._focusTimes = new Float32Array(this._focusCount);
    this._focusTracks = new Uint8Array(this._focusCount);
    for (let i = 0; i < this._focusCount; i++) {
      this._focusTimes[i] = focusTimeline[i].time;
      this._focusTracks[i] = focusTimeline[i].focusTrack;
    }

    this._camera = null;
    this._controls = null;
    this._userOverride = false;
    this._userOverrideEndTime = 0;
    this._trackingResumeTime = 0;
    this._lastFocusTrack = currentFocus >= 0 ? currentFocus : 0;
    this._trackSwitchTime = 0;
    this._controlsListenerAdded = false;

    console.log(`[CameraController] ES6 Initialized: ${this._focusCount} focus events.`);
  }

  setCamera(camera, controls) {
    this._camera = camera;
    this._controls = controls;
  }

  update(currentTime, totalDuration, isPlaying) {
    if (!isPlaying || totalDuration <= 0 || !this._controls) return;

    const camera = this._camera;
    const controls = this._controls;

    let lo = 0, hi = this._focusCount, mid;
    while (lo < hi) { mid = (lo + hi) >> 1; if (this._focusTimes[mid] <= currentTime) lo = mid + 1; else hi = mid; }
    const focusIdx = lo > 0 ? lo - 1 : 0;
    const focusTrack = this._focusCount > 0 ? this._focusTracks[focusIdx] : 0;

    if (focusTrack !== this._lastFocusTrack) {
      this._trackSwitchTime = performance.now();
      this._lastFocusTrack = focusTrack;
    }

    if (!this._controlsListenerAdded && controls) {
      controls.addEventListener('start', () => this._userOverride = true);
      controls.addEventListener('end', () => this._userOverrideEndTime = performance.now());
      this._controlsListenerAdded = true;
    }

    if (this._userOverride && this._userOverrideEndTime > 0) {
      if ((performance.now() - this._userOverrideEndTime) / 1000 > 2.0) {
        this._userOverride = false;
        this._trackingResumeTime = performance.now();
      }
    }

    if (this._userOverride) return;

    let trackStrength = 1.0;
    if (this._trackingResumeTime > 0) {
      const rampElapsed = (performance.now() - this._trackingResumeTime) / 1000;
      trackStrength = Math.min(1.0, rampElapsed / 1.5);
      if (trackStrength >= 1.0) this._trackingResumeTime = 0;
    }

    let zoomOutY = 0, zoomOutZ = 0;
    if (this._trackSwitchTime > 0) {
      const switchElapsed = (performance.now() - this._trackSwitchTime) / 1000;
      if (switchElapsed < 3.0) {
        const pullBack = 4.0 * switchElapsed * Math.exp(-switchElapsed * 2.0);
        zoomOutY = pullBack * 3.0;
        zoomOutZ = pullBack * 2.0;
      } else {
        this._trackSwitchTime = 0;
      }
    }

    const progress = currentTime / totalDuration;
    const noteStartX = window.MV.scoreNoteStartX || 100;
    const noteAreaW = window.MV.scoreNoteAreaW || (this._scoreW - 200);
    const targetX = this._cx(noteStartX + progress * noteAreaW);
    const trackH = this._scoreH / Math.max(1, this._trackCount);
    const focusZ = this._cz(focusTrack * trackH + trackH / 2);

    const dx = targetX - controls.target.x;
    const lerpX = dx * 0.2 * trackStrength;
    camera.position.x += lerpX;
    controls.target.x += lerpX;

    const baseY = 1.5;
    const baseZOffset = 3;
    controls.target.z += (focusZ - controls.target.z) * 0.15 * trackStrength;
    camera.position.z += (controls.target.z + baseZOffset + zoomOutZ - camera.position.z) * 0.15 * trackStrength;
    camera.position.y += (baseY + zoomOutY - camera.position.y) * 0.1 * trackStrength;
  }

  reset(cx, ptracks) {
    this._userOverride = false;
    this._userOverrideEndTime = 0;
    this._trackingResumeTime = 0;
    this._trackSwitchTime = 0;
    this._lastFocusTrack = 0;
    for (let i = 0; i < ptracks.length; i++) {
      if (!ptracks[i].isDrum && ptracks[i].momentCount > 0) {
        this._lastFocusTrack = i;
        break;
      }
    }
  }
}

// Global exposure
window.MV = window.MV || {};
window.MV.CameraController = CameraController;
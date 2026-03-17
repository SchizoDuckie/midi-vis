/**
 * BallSystem Class — v17.34 (ES6)
 * Precomputes arc data and manages ball rendering via InstancedMesh.
 */
class BallSystem {
  static BALLS_PER_TRACK = 6;
  constructor(tracks, cx, cz, COLORS) {
    this._tracks = [];
    this._mesh = null;
    this._totalSlots = 0;
    const bpt = BallSystem.BALLS_PER_TRACK;

    tracks.forEach((t, i) => {
      const hex = COLORS[i % COLORS.length];
      const color = {
        r: ((hex >> 16) & 0xff) / 255,
        g: ((hex >> 8) & 0xff) / 255,
        b: (hex & 0xff) / 255
      };
      const pt = new MV.PrecomputedTrack(t.notes, color, i, t.channel === 9);
      pt.instanceOffset = i * bpt;
      this._tracks.push(pt);
      this._totalSlots += bpt;
    });
    console.log(`[BallSystem] ES6 Initialized: ${this._tracks.length} tracks. Total slots: ${this._totalSlots}`);
  }

  setMesh(mesh) {
    this._mesh = mesh;
    const tCol = new THREE.Color();
    const bpt = BallSystem.BALLS_PER_TRACK;
    this._tracks.forEach(pt => {
      tCol.setRGB(pt.colorR * 3, pt.colorG * 3, pt.colorB * 3);
      for (let s = 0; s < bpt; s++) {
        mesh.setColorAt(pt.instanceOffset + s, tCol);
      }
    });
    mesh.count = this._totalSlots;
    mesh.instanceColor.needsUpdate = true;
  }

  activateAll() {}
  reset() {}

  update(currentTime) {
    if (!this._mesh) return;
    const matArr = this._mesh.instanceMatrix.array;
    const bpt = BallSystem.BALLS_PER_TRACK;
    const MAX_CHORD = 6;

    for (const pt of this._tracks) {
      const M = pt.momentCount;
      if (M === 0) continue;

      const instOff = pt.instanceOffset;
      const times = pt.times;
      let used = 0;

      let lo = 0, hi = M, mid;
      while (lo < hi) { mid = (lo + hi) >> 1; if (times[mid] <= currentTime) lo = mid + 1; else hi = mid; }
      const mi = lo;
      const prev = mi > 0 ? mi - 1 : -1;
      const next = mi < M ? mi : -1;

      if (prev >= 0 && next >= 0) {
        const tP = times[prev], tN = times[next];
        const f = (currentTime - tP) / (tN - tP);
        const parabY = pt.arcH[prev] * 4.0 * f * (1.0 - f);
        const ncP = pt.chordCount[prev], ncN = pt.chordCount[next];
        const numB = Math.min(bpt, Math.max(ncP, ncN));
        const pBase = prev * MAX_CHORD;
        const nBase = next * MAX_CHORD;

        for (let cn = 0; cn < numB; cn++) {
          const sx = (cn < ncP) ? pt.chordX[pBase + cn] : pt.posX[prev];
          const sz = (cn < ncP) ? pt.chordZ[pBase + cn] : pt.posZ[prev];
          const tx = (cn < ncN) ? pt.chordX[nBase + cn] : pt.chordX[nBase + (ncN - 1)];
          const tz = (cn < ncN) ? pt.chordZ[nBase + cn] : pt.chordZ[nBase + (ncN - 1)];
          this._writeMatrix(matArr, instOff + used++, sx + (tx - sx) * f, parabY + 0.1, sz + (tz - sz) * f);
        }
      } else if (next >= 0) {
        const leadInWindow = 1.0; 
        const tN = times[next];
        if (currentTime > tN - leadInWindow) {
          const f = (currentTime - (tN - leadInWindow)) / leadInWindow;
          const parabY = 3.0 * 4.0 * f * (1.0 - f);
          const nc = pt.chordCount[next];
          const nBase = next * MAX_CHORD;
          for (let cn = 0; cn < nc && used < bpt; cn++) {
            this._writeMatrix(matArr, instOff + used++, pt.chordX[nBase + cn], parabY + 0.1, pt.chordZ[nBase + cn]);
          }
        } else {
          const nc = pt.chordCount[next];
          const base = next * MAX_CHORD;
          for (let cn = 0; cn < nc && used < bpt; cn++) {
            this._writeMatrix(matArr, instOff + used++, pt.chordX[base + cn], 0.1, pt.chordZ[base + cn]);
          }
        }
      } else if (prev >= 0) {
        const elapsed = currentTime - times[prev];
        if (elapsed < 4.0) {
          const ly = 0.1 * Math.exp(-elapsed * 1.5);
          const nc = pt.chordCount[prev];
          const base = prev * MAX_CHORD;
          for (let cn = 0; cn < nc && used < bpt; cn++) {
            this._writeMatrix(matArr, instOff + used++, pt.chordX[base + cn], ly, pt.chordZ[base + cn]);
          }
        }
      }

      for (let i = used; i < bpt; i++) this._hideSlot(matArr, instOff + i);
    }
    this._mesh.instanceMatrix.needsUpdate = true;
  }

  _writeMatrix(arr, slot, x, y, z) {
    const off = slot * 16;
    arr[off] = 1; arr[off+1] = 0; arr[off+2] = 0; arr[off+3] = 0;
    arr[off+4] = 0; arr[off+5] = 1; arr[off+6] = 0; arr[off+7] = 0;
    arr[off+8] = 0; arr[off+9] = 0; arr[off+10] = 1; arr[off+11] = 0;
    arr[off+12] = x; arr[off+13] = y; arr[off+14] = z; arr[off+15] = 1;
  }

  _hideSlot(arr, slot) {
    const off = slot * 16;
    for (let i = 0; i < 16; i++) arr[off+i] = 0;
  }
  getTracks() { return this._tracks; }
}
window.MV = window.MV || {};
window.MV.BallSystem = BallSystem;
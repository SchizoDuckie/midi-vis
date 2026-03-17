/* ═══════════════════════════════════════════════════════════
   note-pool.js — NotePool v17.30 (ES6 Class)
   Precomputes jewel data into typed arrays.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV = window.MV || {};
  const POOL_SIZE = 4096;

  class NotePool {
    constructor(tracks, COLORS) {
      const entries = [];
      this.trackColors = [];
      
      tracks.forEach((t, i) => {
        const hex = COLORS[i % COLORS.length];
        this.trackColors[i] = new THREE.Color(hex);
        
        for (const n of t.notes) {
          entries.push({ time: n.time, wx: n.worldX, wz: n.worldZ, trackIdx: i });
        }
      });
      entries.sort((a, b) => a.time - b.time);

      const N = entries.length;
      this.count = N;
      this.times = new Float32Array(N);
      this.matrices = new Float32Array(N * 16);
      this.colors = new Float32Array(N * 3);

      for (let i = 0; i < N; i++) {
        const e = entries[i];
        this.times[i] = e.time;

        const mOff = i * 16;
        this.matrices[mOff] = 1;      
        this.matrices[mOff + 5] = 1;  
        this.matrices[mOff + 10] = 1; 
        this.matrices[mOff + 15] = 1;
        this.matrices[mOff + 12] = e.wx; 
        this.matrices[mOff + 13] = 0.02; 
        this.matrices[mOff + 14] = e.wz;

        const col = this.trackColors[e.trackIdx];
        this.colors[i * 3] = col.r;
        this.colors[i * 3 + 1] = col.g;
        this.colors[i * 3 + 2] = col.b;
      }

      this._lastTime = -999;
      this._mesh = null;
      console.log(`[NotePool] ES6 Initialized: ${N} notes.`);
    }

    setMesh(mesh) { this._mesh = mesh; }

    update(currentTime) {
      if (!this._mesh) return;

      this._lastTime = currentTime;

      const tMin = currentTime - 8.0;
      const tMax = currentTime + 5.0;
      const total = this.count;

      let lo = 0, hi = total, m;
      while (lo < hi) { m = (lo + hi) >> 1; if (this.times[m] < tMin) lo = m + 1; else hi = m; }
      const startIdx = lo;

      lo = startIdx; hi = total;
      while (lo < hi) { m = (lo + hi) >> 1; if (this.times[m] <= tMax) lo = m + 1; else hi = m; }
      const endIdx = lo;

      let count = endIdx - startIdx;
      if (count > POOL_SIZE) count = POOL_SIZE;
      
      this._mesh.count = count;
      if (count <= 0) return;

      this._mesh.instanceMatrix.array.set(this.matrices.subarray(startIdx * 16, (startIdx + count) * 16));
      this._mesh.instanceColor.array.set(this.colors.subarray(startIdx * 3, (startIdx + count) * 3));
      this._mesh.geometry.getAttribute('startTime').array.set(this.times.subarray(startIdx, startIdx + count));

      this._mesh.instanceMatrix.needsUpdate = true;
      this._mesh.instanceColor.needsUpdate = true;
      this._mesh.geometry.getAttribute('startTime').needsUpdate = true;
    }

    setShaderTime(t) {
      if (MV._noteUniforms) {
        MV._noteUniforms.forEach(u => u.uTime.value = t);
      }
    }

    reset() { this._lastTime = -999; }
  }

  NotePool.POOL_SIZE = POOL_SIZE;
  MV.NotePool = NotePool;
})();
/* ═══════════════════════════════════════════════════════════
   note-pool.js — NotePool class
   Precomputes ALL note instance data (matrices, colors, times)
   into typed arrays at init. Runtime = binary search + memcpy.
   ═══════════════════════════════════════════════════════════ */
(function () {
  var MV = window.MV || {};
  window.MV = MV;

  var POOL_SIZE = 4096;

  /**
   * @param {Array} tracks — parsed tracks with notes (worldX/worldZ/time set)
   * @param {Array} COLORS — hex color array per track
   */
  function NotePool(tracks, COLORS) {
    // ── Flatten all notes with track color ──
    var entries = [];
    for (var t = 0; t < tracks.length; t++) {
      var hex = COLORS[t % COLORS.length];
      var cr = ((hex >> 16) & 0xff) / 255;
      var cg = ((hex >> 8) & 0xff) / 255;
      var cb = (hex & 0xff) / 255;
      var notes = tracks[t].notes;
      for (var ni = 0; ni < notes.length; ni++) {
        entries.push({ time: notes[ni].time, wx: notes[ni].worldX, wz: notes[ni].worldZ, r: cr, g: cg, b: cb });
      }
    }
    entries.sort(function (a, b) { return a.time - b.time; });

    // ── Build sorted typed arrays ──
    var N = entries.length;
    this.count = N;
    this.times = new Float32Array(N);
    this.matrices = new Float32Array(N * 16);
    this.colors = new Float32Array(N * 3);

    for (var i = 0; i < N; i++) {
      var e = entries[i];
      this.times[i] = e.time;

      // Column-major 4x4 identity + translation
      var off = i * 16;
      // Zeros from Float32Array init cover off+1..4,6..9,11
      this.matrices[off] = 1;       // m[0][0]
      this.matrices[off + 5] = 1;   // m[1][1]
      this.matrices[off + 10] = 1;  // m[2][2]
      this.matrices[off + 12] = e.wx;  // tx
      this.matrices[off + 13] = 0.02;  // ty
      this.matrices[off + 14] = e.wz;  // tz
      this.matrices[off + 15] = 1;     // m[3][3]

      this.colors[i * 3] = e.r;
      this.colors[i * 3 + 1] = e.g;
      this.colors[i * 3 + 2] = e.b;
    }

    this._lastTime = -999;
    this._mesh = null;
    console.log('[NotePool] Precomputed ' + N + ' notes');
  }

  NotePool.prototype.setMesh = function (mesh) { this._mesh = mesh; };

  /**
   * Binary search + memcpy. Called every frame, throttled to 0.2s.
   */
  NotePool.prototype.update = function (currentTime) {
    var mesh = this._mesh;
    if (!mesh) return;

    // Throttle rebuild to every 0.2s
    if (Math.abs(currentTime - this._lastTime) < 0.2) return;
    this._lastTime = currentTime;

    var tMin = currentTime - 4.0;
    var tMax = currentTime + 5.0;
    var times = this.times;
    var total = this.count;

    // Binary search: first index where time >= tMin
    var lo = 0, hi = total, m;
    while (lo < hi) { m = (lo + hi) >> 1; if (times[m] < tMin) lo = m + 1; else hi = m; }
    var startIdx = lo;

    // Binary search: first index where time > tMax
    lo = startIdx; hi = total;
    while (lo < hi) { m = (lo + hi) >> 1; if (times[m] <= tMax) lo = m + 1; else hi = m; }
    var endIdx = lo;

    var count = endIdx - startIdx;
    if (count > POOL_SIZE) count = POOL_SIZE;
    if (count <= 0) { mesh.count = 0; return; }

    // Bulk copy into GPU buffers
    mesh.instanceMatrix.array.set(this.matrices.subarray(startIdx * 16, (startIdx + count) * 16));
    mesh.instanceColor.array.set(this.colors.subarray(startIdx * 3, (startIdx + count) * 3));
    mesh.geometry.getAttribute('startTime').array.set(this.times.subarray(startIdx, startIdx + count));

    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.geometry.getAttribute('startTime').needsUpdate = true;
  };

  NotePool.prototype.setShaderTime = function (t) {
    if (MV._noteUniforms) {
      for (var i = 0; i < MV._noteUniforms.length; i++) {
        MV._noteUniforms[i].uTime.value = t;
      }
    }
  };

  NotePool.prototype.reset = function () { this._lastTime = -999; };

  NotePool.POOL_SIZE = POOL_SIZE;
  MV.NotePool = NotePool;
})();
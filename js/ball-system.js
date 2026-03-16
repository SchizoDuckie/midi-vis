/* ═══════════════════════════════════════════════════════════
   ball-system.js — BallSystem class
   Precomputes ALL ball arc data into typed arrays per track.
   Runtime: binary search + float lerp + direct buffer write.
   NO Object3D, NO dummy.updateMatrix, NO setMatrixAt/setColorAt.
   ═══════════════════════════════════════════════════════════ */
(function () {
  var MV = window.MV || {};
  window.MV = MV;

  var BALLS_PER_TRACK = 6;
  var MAX_CHORD = 6; // max simultaneous notes we'll split balls for

  // ── PrecomputedTrack: one per MIDI track ──
  // Stores moments as struct-of-arrays for cache-friendly access.

  function PrecomputedTrack(trackNotes, color, trackIdx, isDrum) {
    this.trackIdx = trackIdx;
    this.isDrum = isDrum;
    this.colorR = color.r;
    this.colorG = color.g;
    this.colorB = color.b;

    // Group notes into "moments" (notes within 2ms = same hit)
    var moments = [];
    for (var ni = 0; ni < trackNotes.length; ni++) {
      var n = trackNotes[ni];
      if (moments.length > 0 && Math.abs(n.time - moments[moments.length - 1].time) < 0.002) {
        moments[moments.length - 1].notes.push(n);
      } else {
        moments.push({ time: n.time, notes: [n] });
      }
    }

    var M = moments.length;
    this.momentCount = M;

    // ── SoA typed arrays ──
    this.times = new Float32Array(M);           // moment time
    this.posX = new Float32Array(M);            // primary note worldX
    this.posZ = new Float32Array(M);            // primary note worldZ
    this.arcH = new Float32Array(M);            // arc height to NEXT moment
    this.chordCount = new Uint8Array(M);        // notes in this moment (1-6)
    // Chord positions: flat array, MAX_CHORD entries per moment
    this.chordX = new Float32Array(M * MAX_CHORD);
    this.chordZ = new Float32Array(M * MAX_CHORD);

    for (var mi = 0; mi < M; mi++) {
      var mom = moments[mi];
      this.times[mi] = mom.time;
      this.posX[mi] = mom.notes[0].worldX;
      this.posZ[mi] = mom.notes[0].worldZ;

      var nc = Math.min(mom.notes.length, MAX_CHORD);
      this.chordCount[mi] = nc;
      for (var cn = 0; cn < nc; cn++) {
        this.chordX[mi * MAX_CHORD + cn] = mom.notes[cn].worldX;
        this.chordZ[mi * MAX_CHORD + cn] = mom.notes[cn].worldZ;
      }

      // Arc height: based on gap to next moment
      if (mi < M - 1) {
        var gap = moments[mi + 1].time - mom.time;
        this.arcH[mi] = Math.min(1.2, Math.max(0.3, gap * 0.8));
      } else {
        this.arcH[mi] = 0.5; // last moment, unused
      }
    }
  }

  // ── BallSystem: manages all tracks ──

  function BallSystem(tracks, cx, cz, COLORS) {
    this._tracks = [];
    this._mesh = null;
    this._totalSlots = 0;

    for (var t = 0; t < tracks.length; t++) {
      var hexCol = COLORS[t % COLORS.length];
      var color = {
        r: ((hexCol >> 16) & 0xff) / 255,
        g: ((hexCol >> 8) & 0xff) / 255,
        b: (hexCol & 0xff) / 255
      };
      var pt = new PrecomputedTrack(tracks[t].notes, color, t, tracks[t].channel === 9);
      pt.instanceOffset = t * BALLS_PER_TRACK;
      this._tracks.push(pt);
    }

    this._totalSlots = tracks.length * BALLS_PER_TRACK;

    // Precomputed identity matrix template (column-major 4x4)
    this._identityRow = new Float32Array(16);
    this._identityRow[0] = 1;
    this._identityRow[5] = 1;
    this._identityRow[10] = 1;
    this._identityRow[15] = 1;

    console.log('[BallSystem] Precomputed ' + this._tracks.length + ' tracks, ' +
      this._tracks.reduce(function(s,t){return s+t.momentCount;}, 0) + ' total moments');
  }

  BallSystem.BALLS_PER_TRACK = BALLS_PER_TRACK;

  BallSystem.prototype.setMesh = function (mesh) {
    this._mesh = mesh;

    // ── Set colors ONCE at init — they never change ──
    var colArr = mesh.instanceColor.array;
    for (var ti = 0; ti < this._tracks.length; ti++) {
      var pt = this._tracks[ti];
      var r = pt.colorR, g = pt.colorG, b = pt.colorB;
      for (var si = 0; si < BALLS_PER_TRACK; si++) {
        var idx = (pt.instanceOffset + si) * 3;
        colArr[idx] = r;
        colArr[idx + 1] = g;
        colArr[idx + 2] = b;
      }
    }
    mesh.instanceColor.needsUpdate = true;

    // Hide all initially
    var matArr = mesh.instanceMatrix.array;
    for (var i = 0; i < this._totalSlots * 16; i++) matArr[i] = 0;
    mesh.instanceMatrix.needsUpdate = true;
  };

  /**
   * Update all ball positions. Per track:
   *   1. Binary search for current moment (~5 comparisons)
   *   2. Float lerp for x/z, parabola for y
   *   3. Direct write to instanceMatrix.array (16 floats)
   * NO Object3D. NO updateMatrix. NO setMatrixAt. NO setColorAt.
   */
  BallSystem.prototype.update = function (currentTime) {
    var mesh = this._mesh;
    if (!mesh) return;

    var matArr = mesh.instanceMatrix.array;

    for (var ti = 0; ti < this._tracks.length; ti++) {
      var pt = this._tracks[ti];
      var M = pt.momentCount;
      if (M === 0) continue;

      var instOff = pt.instanceOffset;
      var times = pt.times;
      var used = 0; // how many ball slots used this track

      // ── Binary search: find mi such that times[mi-1] <= currentTime < times[mi] ──
      var lo = 0, hi = M, mid;
      while (lo < hi) { mid = (lo + hi) >> 1; if (times[mid] < currentTime) lo = mid + 1; else hi = mid; }
      var mi = lo; // mi = index of next moment (first moment > currentTime)

      var prev = mi > 0 ? mi - 1 : -1;
      var next = mi < M ? mi : -1;

      if (prev >= 0 && next >= 0) {
        // ── Between two moments: arc interpolation ──
        var tPrev = times[prev];
        var tNext = times[next];
        var dt = tNext - tPrev;
        var f = dt > 0 ? (currentTime - tPrev) / dt : 0;

        var startX = pt.posX[prev];
        var startZ = pt.posZ[prev];
        var arcHeight = pt.arcH[prev];
        var parabY = arcHeight * 4.0 * f * (1.0 - f);

        // Split into chord notes of the NEXT moment
        var nc = pt.chordCount[next];
        var chordBase = next * MAX_CHORD;
        for (var cn = 0; cn < nc && used < BALLS_PER_TRACK; cn++) {
          var targetX = pt.chordX[chordBase + cn];
          var targetZ = pt.chordZ[chordBase + cn];
          var bx = startX + (targetX - startX) * f;
          var bz = startZ + (targetZ - startZ) * f;
          var by = parabY + 0.04;

          this._writeMatrix(matArr, instOff + used, bx, by, bz);
          used++;
        }
      } else if (prev < 0 && next >= 0) {
        // ── Before first moment: breathe at first note position ──
        var breathe = 0.03 * Math.sin(currentTime * 3.0);
        var fx = pt.posX[next];
        var fz = pt.posZ[next];
        this._writeMatrix(matArr, instOff, fx, 0.06 + breathe, fz);
        used = 1;
      } else if (prev >= 0 && next < 0) {
        // ── After last moment: settle + fade ──
        var elapsed = currentTime - times[prev];
        if (elapsed < 4.0) {
          var lx = pt.posX[prev];
          var lz = pt.posZ[prev];
          var ly = Math.max(0, 0.04 * Math.exp(-elapsed * 1.5));
          this._writeMatrix(matArr, instOff, lx, ly, lz);
          used = 1;
        }
      }

      // Hide unused slots (write scale=0 matrix)
      for (var pi = used; pi < BALLS_PER_TRACK; pi++) {
        this._hideSlot(matArr, instOff + pi);
      }
    }

    mesh.instanceMatrix.needsUpdate = true;
    // NOTE: instanceColor.needsUpdate NOT set — colors don't change
  };

  /**
   * Write a translation-only matrix directly into the buffer.
   * Column-major: [1,0,0,0, 0,1,0,0, 0,0,1,0, tx,ty,tz,1]
   */
  BallSystem.prototype._writeMatrix = function (arr, slotIdx, x, y, z) {
    var off = slotIdx * 16;
    arr[off] = 1;     arr[off + 1] = 0;  arr[off + 2] = 0;  arr[off + 3] = 0;
    arr[off + 4] = 0; arr[off + 5] = 1;  arr[off + 6] = 0;  arr[off + 7] = 0;
    arr[off + 8] = 0; arr[off + 9] = 0;  arr[off + 10] = 1; arr[off + 11] = 0;
    arr[off + 12] = x; arr[off + 13] = y; arr[off + 14] = z; arr[off + 15] = 1;
  };

  /** Zero matrix = invisible (scale 0,0,0) */
  BallSystem.prototype._hideSlot = function (arr, slotIdx) {
    var off = slotIdx * 16;
    arr[off] = 0; arr[off+1] = 0; arr[off+2] = 0; arr[off+3] = 0;
    arr[off+4] = 0; arr[off+5] = 0; arr[off+6] = 0; arr[off+7] = 0;
    arr[off+8] = 0; arr[off+9] = 0; arr[off+10] = 0; arr[off+11] = 0;
    arr[off+12] = 0; arr[off+13] = 0; arr[off+14] = 0; arr[off+15] = 0;
  };

  /** Get tracks data for camera system */
  BallSystem.prototype.getTracks = function () { return this._tracks; };
  BallSystem.prototype.getTrackCount = function () { return this._tracks.length; };

  BallSystem.prototype.reset = function () {
    // Nothing stateful to reset — binary search is stateless
  };

  MV.BallSystem = BallSystem;
})();
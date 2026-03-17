/**
 * PrecomputedTrack Class — v17.30
 * Stores moments as struct-of-arrays for cache-friendly access.
 */
class PrecomputedTrack {
  constructor(trackNotes, color, trackIdx, isDrum) {
    const MAX_CHORD = 6;
    this.trackIdx = trackIdx;
    this.isDrum = isDrum;
    this.colorR = color.r;
    this.colorG = color.g;
    this.colorB = color.b;

    // Group notes into "moments" (50ms threshold)
    const moments = [];
    for (const n of trackNotes) {
      if (moments.length > 0 && Math.abs(n.time - moments[moments.length - 1].time) < 0.050) {
        moments[moments.length - 1].notes.push(n);
      } else {
        moments.push({ time: n.time, notes: [n] });
      }
    }

    // Sort notes in each moment by pitch (Low to High) for lane stability
    moments.forEach(m => m.notes.sort((a, b) => a.pitch - b.pitch));

    const M = moments.length;
    this.momentCount = M;
    this.firstNoteTime = M > 0 ? moments[0].time : 0;

    // ── SoA typed arrays ──
    this.times = new Float32Array(M);
    this.posX = new Float32Array(M);
    this.posZ = new Float32Array(M);
    this.arcH = new Float32Array(M);
    this.chordCount = new Uint8Array(M);
    this.chordX = new Float32Array(M * MAX_CHORD);
    this.chordZ = new Float32Array(M * MAX_CHORD);

    for (let i = 0; i < M; i++) {
      const mom = moments[i];
      this.times[i] = mom.time;
      
      let avgX = 0, avgZ = 0;
      for (const n of mom.notes) {
        avgX += n.worldX;
        avgZ += n.worldZ;
      }
      this.posX[i] = avgX / mom.notes.length;
      this.posZ[i] = avgZ / mom.notes.length;

      const nc = Math.min(mom.notes.length, MAX_CHORD);
      this.chordCount[i] = nc;
      for (let j = 0; j < nc; j++) {
        this.chordX[i * MAX_CHORD + j] = mom.notes[j].worldX;
        this.chordZ[i * MAX_CHORD + j] = mom.notes[j].worldZ;
      }

      // Arc height
      if (i < M - 1) {
        const dx = moments[i + 1].notes[0].worldX - mom.notes[0].worldX;
        const dz = moments[i + 1].notes[0].worldZ - mom.notes[0].worldZ;
        const dist = Math.sqrt(dx * dx + dz * dz);
        this.arcH[i] = Math.min(10.0, Math.max(0.4, Math.sqrt(dist) * 1.2));
      } else {
        this.arcH[i] = 0.5;
      }
    }
  }
}

// Global exposure
window.MV = window.MV || {};
window.MV.PrecomputedTrack = PrecomputedTrack;

/* ═══════════════════════════════════════════════════════════
   note-object.js — Epic Jewel Logic
   Facetted 3D Jewels for high-fidelity cinematic look.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV || {};
  window.MV = MV;

  class NoteObject {
    constructor(rawNote, trackIndex) {
      this.time = Number(rawNote.time) || 0;
      this.pitch = Number(rawNote.pitch) || 0;
      this.duration = Number(rawNote.duration) || 0.15;
      this.velocity = Number(rawNote.velocity) || 0.7;
      this.trackIndex = Number(trackIndex) || 0;

      this.canvasX = 0;
      this.canvasY = 0;
      this.worldX = 0;
      this.worldZ = 0;
      this.worldY = 0.06; // Raised for better shadow depth

      this.isPlayed = false;
      this.instanceIndex = -1;
    }

    setCanvasCoords(x, y) {
      this.canvasX = Number(x) || 0;
      this.canvasY = Number(y) || 0;
    }

    calculateWorldCoords(cx, cz) {
      this.worldX = cx(this.canvasX);
      this.worldZ = cz(this.canvasY);
    }
  }

  MV.NoteObject = NoteObject;
})();

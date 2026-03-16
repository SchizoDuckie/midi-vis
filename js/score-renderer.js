/* ═══════════════════════════════════════════════════════════
   score-renderer.js — Full-Song VexFlow Rendering
   Renders ALL notes across the full canvas width.
   3D orb positions match score positions exactly.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV || {};
  window.MV = MV;

  const COLORS = [
    '#00aaff', '#ff3322', '#00ffbb', '#ffcc00', '#dd44ff',
    '#44ff22', '#ff8800', '#00eeff', '#9988ff', '#ff6666'
  ];

  function pitchToVexKey(midiPitch) {
    const pc = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
    const note = pc[midiPitch % 12];
    const oct = Math.floor(midiPitch / 12) - 1;
    return `${note}/${oct}`;
  }

  MV.renderScore = function (tracks, duration, bpm, width, height) {
    console.log(`[score-renderer] Full-Song VexFlow — ${width}x${height}`);
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = width;
    finalCanvas.height = height;
    const finalCtx = finalCanvas.getContext('2d');

    // ── DARK METALLIC BACKGROUND ──
    const grad = finalCtx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#1a1a2e');
    grad.addColorStop(0.5, '#16213e');
    grad.addColorStop(1, '#1a1a2e');
    finalCtx.fillStyle = grad;
    finalCtx.fillRect(0, 0, width, height);

    const N = tracks.length;
    const trackH = height / N;
    const margin = 100;
    const contentW = width - margin - 40;

    const dummyStave = new Vex.Flow.Stave(margin, 0, 400);
    dummyStave.addClef('treble');
    const playableX = dummyStave.getNoteStartX();
    MV.scorePlayableX = playableX;

    for (let t = 0; t < N; t++) {
      const track = tracks[t];
      if (!track.notes.length) continue;

      const trackCanvas = document.createElement('canvas');
      trackCanvas.width = width;
      trackCanvas.height = Math.ceil(trackH);

      const renderer = new Vex.Flow.Renderer(trackCanvas, Vex.Flow.Renderer.Backends.CANVAS);
      const ctx = renderer.getContext();

      ctx.setFillStyle("#eeeeee");
      ctx.setStrokeStyle("#eeeeee");

      const avgPitch = track.notes.reduce((s, n) => s + n.pitch, 0) / track.notes.length;
      const clef = avgPitch < 55 ? 'bass' : 'treble';

      const staveY = Math.floor((trackH - 100) / 2);
      const stave = new Vex.Flow.Stave(margin, staveY, contentW);
      stave.addClef(clef);
      stave.setContext(ctx).draw();

      const realNoteStartX = stave.getNoteStartX();
      const noteAreaW = contentW - (realNoteStartX - margin);

      // Store mapping params so camera uses exact same formula
      if (t === 0) {
        MV.scoreNoteStartX = realNoteStartX + 50;
        MV.scoreNoteAreaW = noteAreaW;
      }

      // Render each note with VexFlow — crisp 1px outline
      const rawCtx = trackCanvas.getContext('2d');
      rawCtx.lineWidth = 1.5;

      for (let i = 0; i < track.notes.length; i++) {
        const note = track.notes[i];
        const noteFrac = note.time / duration;
        const targetX = realNoteStartX + noteFrac * noteAreaW;

        const key = pitchToVexKey(note.pitch);
        try {
          const vfNote = new Vex.Flow.StaveNote({
            clef, keys: [key], duration: "q", auto_stem: true
          });
          if (key.includes('#')) vfNote.addModifier(new Vex.Flow.Accidental("#"), 0);
          vfNote.setStave(stave);

          const tc = new Vex.Flow.TickContext();
          tc.setX(targetX - stave.getX());
          tc.addTickable(vfNote);
          tc.preFormat();

          vfNote.setContext(ctx).draw();

          let physicalX;
          if (typeof vfNote.getAbsoluteX === 'function') {
            physicalX = vfNote.getAbsoluteX() + 5;
          } else {
            physicalX = targetX + 5;
          }
          const physicalY = t * trackH + vfNote.getYs()[0];
          note.setCanvasCoords(physicalX, physicalY);
        } catch (e) {
          const fallbackY = t * trackH + staveY + 50;
          note.setCanvasCoords(targetX + 5, fallbackY);
        }
      }

      finalCtx.drawImage(trackCanvas, 0, Math.floor(t * trackH));

      // ── INSTRUMENT LABEL ──
      finalCtx.save();
      finalCtx.font = '600 14px Outfit, system-ui, sans-serif';
      finalCtx.fillStyle = COLORS[t % COLORS.length];
      finalCtx.globalAlpha = 0.85;
      finalCtx.textBaseline = 'middle';
      const labelText = track.name || track.instrument || ('Track ' + (t + 1));
      finalCtx.fillText(labelText, 8, Math.floor(t * trackH) + staveY + 50);
      finalCtx.restore();
    }

    return finalCanvas;
  };
})();

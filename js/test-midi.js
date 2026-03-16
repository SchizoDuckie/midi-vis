/* ═══════════════════════════════════════════════════════════
   test-midi.js — Synthetic MIDI data generator for verification
   Exposes: window.MV.loadTestSuite()
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV = window.MV || {};

  /**
   * MockPlayer — Compatibility layer for Test Suite.
   * Now triggers real MIDI calls safely to restore audio to the Test Suite.
   */
  class MockPlayer {
    constructor(tracks) {
      this.currentTime = 0;
      this.playing = false;
      this.resumeWallTime = 0;
      this.resumeOffset = 0; // ms offset when resume was called
      this.anim = null;
      this.tracks = tracks;
      this.playedNotes = new Set();
    }
    loadFile(data, cb) { if (cb) cb(); }
    
    // Live time: computed from wall clock, no rAF dependency
    getLiveTime() {
      if (!this.playing) return this.currentTime;
      return this.resumeOffset + (performance.now() - this.resumeWallTime);
    }
    
    resume() {
      this.playing = true;
      this.resumeWallTime = performance.now();
      this.resumeOffset = this.currentTime;
      
      // rAF loop only for triggering MIDI noteOn sounds
      const loop = () => {
        if (!this.playing) return;
        this.currentTime = this.getLiveTime();

        const curSec = this.currentTime / 1000;
        if (window.MIDI && typeof MIDI.noteOn === 'function') {
          for (const track of this.tracks) {
            for (const note of track.notes) {
              const nodeId = `${note.time}-${note.pitch}`;
              if (note.time <= curSec && !this.playedNotes.has(nodeId)) {
                  MIDI.noteOn(0, note.pitch, Math.floor(note.velocity * 127), 0);
                  if (typeof MIDI.noteOff === 'function') {
                    MIDI.noteOff(0, note.pitch, note.duration);
                  }
                  this.playedNotes.add(nodeId);
              }
            }
          }
        }

        this.anim = requestAnimationFrame(loop);
      };
      this.anim = requestAnimationFrame(loop);
    }
    pause() { 
      this.currentTime = this.getLiveTime();
      this.playing = false; 
      cancelAnimationFrame(this.anim); 
    }
    stop() { 
        this.playing = false; 
        this.currentTime = 0;
        this.resumeOffset = 0;
        this.playedNotes.clear();
        cancelAnimationFrame(this.anim); 
    }
  }

  MV.loadTestSuite = function () {
    console.log('[Test] Generating 8-track Cinematic Photorealistic Test Suite...');

    // Restore Global Audio Ready state
    if (MV.initAudio) {
      MV.initAudio().then(() => {
          window.MV.audioReady = true;
          startTest();
      }).catch(err => {
          console.error('[Test] Audio Init Failed', err);
          startTest(); // Fallback anyway
      });
    } else {
      startTest();
    }

    function startTest() {
        const tracks = [];
        const NUM_TRACKS = 8;
        const NOTES_PER_TRACK = 32;
        const STEP_DURATION = 0.35; 

        for (let t = 0; t < NUM_TRACKS; t++) {
          const notes = [];
          const basePitch = 48 + (t * 4);

          for (let n = 0; n < NOTES_PER_TRACK; n++) {
            const pitchOffset = n < 16 ? (n * 1.5) : ((32 - n) * 1.5);
            notes.push({
              time: n * STEP_DURATION,
              duration: STEP_DURATION * 0.8,
              pitch: Math.round(basePitch + pitchOffset),
              velocity: 0.8
            });
          }

          tracks.push({
            name: `Test Track ${t + 1}`,
            notes: notes
          });
        }

        const mock = new MockPlayer(tracks);
        MV._mockPlayer = mock;  // store so initAudio can kill it later
        MV.getPlayerTime = () => mock.getLiveTime() / 1000;
        MV.startAudio = (t) => { 
          if (t === 0) mock.playedNotes.clear();
          mock.currentTime = t * 1000; 
          mock.resume(); 
        };
        MV.pauseAudio = () => mock.pause();
        MV.stopAudio = () => mock.stop();

        if (window.MV.onTestDataReady) {
          window.MV.onTestDataReady(tracks, NOTES_PER_TRACK * STEP_DURATION);
        }
    }
  };
})();

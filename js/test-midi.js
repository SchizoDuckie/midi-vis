/**
 * test-midi.js — v17.36 (Pachelbel's Canon 9-Track)
 */
(function () {
  const MV = window.MV = window.MV || {};

  class MockPlayer {
    constructor(tracks) {
      this.currentTime = 0;
      this.playing = false;
      this.resumeWallTime = 0;
      this.resumeOffset = 0;
      this.anim = null;
      this.tracks = tracks;
      this.playedNotes = new Set();
    }
    loadFile(data, cb) { if (cb) cb(); }
    getLiveTime() {
      if (!this.playing) return this.currentTime;
      return this.resumeOffset + (performance.now() - this.resumeWallTime);
    }
    resume() {
      this.playing = true;
      this.resumeWallTime = performance.now();
      this.resumeOffset = this.currentTime;
      
      // Initialize channels
      if (window.MIDI) {
        for (let i = 0; i < 9; i++) MIDI.programChange(i, 0); // Piano
        MIDI.programChange(9, 118); // Synth Drum (prog 118)
      }

      const loop = () => {
        if (!this.playing) return;
        this.currentTime = this.getLiveTime();
        const curSec = this.currentTime / 1000;
        if (window.MIDI && typeof MIDI.noteOn === 'function') {
          for (const track of this.tracks) {
            for (const note of track.notes) {
              const nodeId = `${note.time}-${note.pitch}-${track.name}`;
              if (note.time <= curSec && !this.playedNotes.has(nodeId)) {
                  const ch = track.isDrum ? 9 : 0;
                  MIDI.noteOn(ch, note.pitch, Math.floor(note.velocity * 127), 0);
                  if (typeof MIDI.noteOff === 'function') MIDI.noteOff(ch, note.pitch, note.duration);
                  this.playedNotes.add(nodeId);
              }
            }
          }
        }
        this.anim = requestAnimationFrame(loop);
      };
      this.anim = requestAnimationFrame(loop);
    }
    pause() { this.currentTime = this.getLiveTime(); this.playing = false; cancelAnimationFrame(this.anim); }
    stop() { this.playing = false; this.currentTime = 0; this.resumeOffset = 0; this.playedNotes.clear(); cancelAnimationFrame(this.anim); }
  }

  MV.loadTestSuite = function () {
    console.log('[Test] Generating Pachelbel\'s Canon (9-Track Edition)...');
    // Only load what we use!
    if (MV.initAudio) {
      MV.initAudio(['acoustic_grand_piano', 'synth_drum']).then(startTest).catch(startTest);
    } else startTest();

    function startTest() {
      const tracks = [];
      const bpm = 80;
      const secPerBeat = 60 / bpm;
      const barLen = secPerBeat * 4; 
      const totalBars = 16; // 16 bars is plenty for a test
      const totalDur = barLen * totalBars;

      const progression = [26, 21, 23, 18, 19, 14, 19, 21]; // D A Bm F#m G D G A

      // 1-5. PIANO CANON & BASS
      const bass = { name: 'Piano Bass', notes: [] };
      const v1 = { name: 'Piano 1', notes: [] };
      const v2 = { name: 'Piano 2', notes: [] };
      const v3 = { name: 'Piano 3', notes: [] };
      const chords = { name: 'Chords', notes: [] };

      const motif = [74, 73, 71, 69, 67, 66, 67, 69];

      for (let b = 0; b < totalBars; b++) {
        const p = progression[b % 8];
        bass.notes.push({ time: b * barLen, duration: barLen * 0.9, pitch: p + 24, velocity: 0.8 });
        
        [p+36, p+40, p+43].forEach(note => {
           chords.notes.push({ time: b * barLen, duration: barLen * 0.5, pitch: note, velocity: 0.5 });
        });

        if (b >= 2) v1.notes.push({ time: b * barLen, duration: secPerBeat, pitch: motif[b%8], velocity: 0.9 });
        if (b >= 4) v2.notes.push({ time: b * barLen, duration: secPerBeat, pitch: motif[(b-2)%8], velocity: 0.8 });
        if (b >= 6) v3.notes.push({ time: b * barLen, duration: secPerBeat, pitch: motif[(b-4)%8], velocity: 0.7 });
      }
      tracks.push(bass, v1, v2, v3, chords);

      // 6. SYNTH DRUM PULSE
      const tick = { name: 'Electronic Kick', isDrum: true, notes: [] };
      for (let t = 0; t < totalDur; t += 1.0) {
        tick.notes.push({ time: t, duration: 0.1, pitch: 36, velocity: 0.7 });
      }
      tracks.push(tick);

      // 7-8. HIGH ARPS
      const arp1 = { name: 'Piano Arp High', notes: [] };
      const arp2 = { name: 'Piano Arp Low', notes: [] };
      for (let b = 4; b < totalBars; b++) {
        const p = progression[b % 8];
        for(let i=0; i<4; i++) {
          arp1.notes.push({ time: b*barLen + i*secPerBeat, duration: 0.2, pitch: p+48 + (i%2)*7, velocity: 0.4 });
          arp2.notes.push({ time: b*barLen + i*secPerBeat, duration: 0.2, pitch: p+36 + ((3-i)%2)*7, velocity: 0.3 });
        }
      }
      tracks.push(arp1, arp2);

      // 9. SUB PEDAL (Piano octave shift)
      const sub = { name: 'Pedal', notes: [] };
      for (let b = 0; b < totalBars; b += 2) {
        sub.notes.push({ time: b * barLen, duration: barLen * 1.9, pitch: 38, velocity: 0.5 });
      }
      tracks.push(sub);

      const mock = new MockPlayer(tracks);
      MV._mockPlayer = mock;
      MV.getPlayerTime = () => mock.getLiveTime() / 1000;
      MV.startAudio = (t) => { if(t===0) mock.playedNotes.clear(); mock.currentTime=t*1000; mock.resume(); };
      MV.pauseAudio = () => mock.pause();
      MV.stopAudio = () => mock.stop();

      if (window.MV.onTestDataReady) window.MV.onTestDataReady(tracks, totalDur);
    }
  };
})();

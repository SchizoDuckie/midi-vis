/* ═══════════════════════════════════════════════════════════
   app.js — Main Controller v4.0
   Orchestrates Audio, Visuals, and Deep Resource Cleanup.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV = window.MV || {};

  let tracks = [];
  let totalDuration = 0;
  let bpm = 120;
  let isPlaying = false;
  let currentPlayTime = 0;
  let animFrame = null;
  let lastFrameTime = performance.now();

  const $info = document.getElementById('info');
  const $playBtn = document.getElementById('playBtn');
  const $stopBtn = document.getElementById('stopBtn');
  const $backBtn = document.getElementById('backBtn');
  const $forwardBtn = document.getElementById('forwardBtn');
  const $splash = document.getElementById('splash');
  const $err = document.getElementById('errmsg');
  const $drop = document.getElementById('drop-overlay');


  function showError(msg) {
    if (!$err) return;
    $err.textContent = msg;
    $err.classList.add('show');
    setTimeout(() => $err.classList.remove('show'), 6000);
  }



  // SYNC: Every 200ms, snap currentPlayTime to Player.currentTime * syncRatio.
  // Between syncs: += dt for smooth motion. Dead simple.
  let syncRatio = 1.0;
  let audioCtx = null;
  let globalNotes = [];
  let lastTrackLog = 0;
  let testMode = false;
  let syncInterval = null;

  function getAudioContext() {
    if (audioCtx) return audioCtx;
    try { audioCtx = MIDI.getContext(); } catch(e) {}
    if (!audioCtx) try { audioCtx = MIDI.WebAudio.getContext(); } catch(e) {}
    return audioCtx;
  }

  function buildGlobalNoteList() {
    globalNotes = [];
    for (var ti = 0; ti < tracks.length; ti++) {
      for (var ni = 0; ni < tracks[ti].notes.length; ni++) {
        globalNotes.push(tracks[ti].notes[ni]);
      }
    }
    globalNotes.sort(function(a, b) { return a.time - b.time; });
    console.log('[sync] Global note list: ' + globalNotes.length + ' notes');
    if (globalNotes.length > 0) {
      console.log('[sync] First 10 globalNote times: ' + globalNotes.slice(0,10).map(function(n){return n.time.toFixed(3)}).join(', '));
      console.log('[sync] Last 5 globalNote times: ' + globalNotes.slice(-5).map(function(n){return n.time.toFixed(3)}).join(', '));
    }
  }

  // Sync: wall clock before Player catches up, Player-pushed time after

  // Called every 200ms — correct drift once Player is pushing real values
  function syncTick() {
    if (!isPlaying) return;
    var pNow = MV._playerNow || 0;
    if (MV._playerCaughtUp && pNow > 0) {
      var playT = (pNow * syncRatio) + (MV._catchUpOffset || 0);
      console.log('[tick] playT=' + currentPlayTime.toFixed(2) + ' target=' + playT.toFixed(2) + ' pNow=' + pNow.toFixed(2) + ' offset=' + (MV._catchUpOffset||0).toFixed(3));
    } else {
      console.log('[tick] playT=' + currentPlayTime.toFixed(2) + ' pNow=' + pNow.toFixed(2) + ' caught=false');
    }
  }

  function animate() {
    animFrame = requestAnimationFrame(animate);

    if (isPlaying && MV._playerStartWall) {
      if (MV._playerCaughtUp) {
        var pNow = MV._playerNow || 0;
        currentPlayTime = pNow * syncRatio + (MV._catchUpOffset || 0) + (window.MV_LOOKAHEAD || 0);
      } else {
        var wallElapsed = (performance.now() - MV._playerStartWall) / 1000;
        currentPlayTime = (MV._playerStartParserTime || 0) + wallElapsed + (window.MV_LOOKAHEAD || 0);
      }
      if (currentPlayTime < 0) currentPlayTime = 0;

      if (totalDuration > 0 && currentPlayTime > totalDuration + 2) {
        stopPlayback();
        return;
      }
    }
    MV.updateScene(currentPlayTime, totalDuration, isPlaying);
  }

  async function handleFile(file) {
    if (!file) return;
    
    // ♻️ Deep cleanup before new load
    if (MV.disposeScene) MV.disposeScene();
    stopPlayback();
    testMode = false;
    
    $info.textContent = 'Parsing Cinematic Score\u2026';

    try {
      const reader = new FileReader();
      const base64Data = await new Promise((resolve, reject) => {
          reader.onload = e => resolve(e.target.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
      });
      
      const result = await MV.parseMIDI(base64Data);
      
      // 🎹 Instrument Detection with full diagnostics
      const instrumentIds = new Set(['acoustic_grand_piano']);
      
      console.log('[app] Parser tracks:');
      if (result.tracks) {
        result.tracks.forEach((t, i) => {
          console.log('[app]   Track ' + i + ': prog=' + t.instrumentNumber + ' name=' + MV.getInstrumentName(t.instrumentNumber) + ' (' + t.name + ')');
          if (t.instrumentNumber !== undefined) {
             instrumentIds.add(MV.getInstrumentName(t.instrumentNumber));
          }
        });
      }
      
      console.log('[app] allPrograms from parser:', JSON.stringify(result.allPrograms));
      if (result.allPrograms) {
        result.allPrograms.forEach(prog => {
          var name = MV.getInstrumentName(prog);
          console.log('[app]   prog ' + prog + ' → ' + name);
          instrumentIds.add(name);
        });
      }
      
      const toLoad = Array.from(instrumentIds);
      console.log('[app] Final instrument list for initAudio:', toLoad.join(', '));
      $info.textContent = 'Buffering: ' + toLoad.join(', ');
      await MV.initAudio(toLoad);

      // Two-phase: loadFile + discover missing instruments from Player data
      await MV.loadAudioFile(base64Data);

      tracks = result.tracks.map((t, tIdx) => {
        t.notes = t.notes.map(n => new MV.NoteObject(n, tIdx));
        return t;
      });
      totalDuration = result.duration;
      bpm = result.bpm;
      
      // Log first note of each track
      tracks.forEach(function(t, i) {
        var first = t.notes[0];
        console.log('[tracks] Track ' + i + ' "' + t.name + '" ch=' + t.channel + ' notes=' + t.notes.length + ' firstNote=' + (first ? first.time.toFixed(3) : 'none'));
      });

      if (MV._playerEndTime > 0 && totalDuration > 0) {
        syncRatio = totalDuration / MV._playerEndTime;
        console.log('[sync] ratio=' + syncRatio.toFixed(6) + ' (parser=' + totalDuration.toFixed(2) + ' player=' + MV._playerEndTime.toFixed(2) + ')');
      } else {
        syncRatio = 1.0;
      }
      MV._syncRatio = syncRatio;  // expose for audio.js listener
      buildGlobalNoteList();

      // Dynamic canvas sizing — 16384px max (supported by most modern GPUs)
      // Use 800px per second for readable note spacing
      const dynamicScoreW = Math.max(8192, Math.min(16384, totalDuration * 800 + 400));
      const dynamicScoreH = Math.max(800, Math.min(8192, tracks.length * 180 + 200));
      console.log('[app] Score canvas: ' + dynamicScoreW + 'x' + dynamicScoreH);
      const scoreCanvas = MV.renderScore(tracks, totalDuration, bpm, dynamicScoreW, dynamicScoreH);
      
      MV.initScene(scoreCanvas, tracks);

      if (animFrame) cancelAnimationFrame(animFrame);
      currentPlayTime = 0;
      animate();

      $splash.classList.add('hidden');
      $playBtn.disabled = $stopBtn.disabled = $backBtn.disabled = $forwardBtn.disabled = false;

      const name = result.name ? (result.name + ' \u00B7 ') : '';
      const totalNotes = tracks.reduce((s, t) => s + t.notes.length, 0);
      $info.textContent = name + tracks.length + ' tracks \u00B7 '
        + totalNotes + ' notes';

    } catch (err) {
      showError('Engine Error: ' + (err.message || String(err)));
      $info.textContent = 'Error loading file';
      console.error(err);
    }
  }

  function startPlayback() {
    isPlaying = true;
    MV._captureScheduled = true;
    $playBtn.classList.add('active');
    $playBtn.innerHTML = '\u23F8 Pause';
    if (currentPlayTime === 0) {
      MV.resetCamera();
    }

    MV.startAudio(syncRatio !== 0 ? currentPlayTime / syncRatio : currentPlayTime);
    
    // The Player processes initial setup events instantly on resume.
    // Audio starts at the first actual note, not at time 0.
    // Set BOTH the visual start AND the wall-clock anchor to match.
    if (currentPlayTime === 0 && globalNotes.length > 0) {
      var firstNoteTime = globalNotes[0].time;
      currentPlayTime = firstNoteTime;
      MV._playerStartParserTime = firstNoteTime;
      console.log('[start] Jumping visual to first note at ' + firstNoteTime.toFixed(3) + 's');
    }
    console.log('[start] isPlaying=' + isPlaying + ' _playerStartWall=' + MV._playerStartWall + ' _playerStartParserTime=' + MV._playerStartParserTime + ' currentPlayTime=' + currentPlayTime);

    // Sync to Player-pushed clock every 200ms
    if (syncInterval) clearInterval(syncInterval);
    syncInterval = setInterval(syncTick, 1000);

    lastFrameTime = performance.now();
  }

  function pausePlayback() {
    isPlaying = false;
    MV._captureScheduled = false;
    MV._pausedPlayTime = currentPlayTime;
    if (syncInterval) { clearInterval(syncInterval); syncInterval = null; }
    $playBtn.classList.remove('active');
    $playBtn.innerHTML = '\u25B6 Play';
    MV.pauseAudio();
  }

  function stopPlayback() {
    isPlaying = false;
    MV._captureScheduled = false;
    MV._playerCaughtUp = false;
    MV._playerStartWall = 0;
    currentPlayTime = 0;
    MV._pausedPlayTime = 0;
    if (syncInterval) { clearInterval(syncInterval); syncInterval = null; }
    $playBtn.innerHTML = '\u25B6 Play';
    MV.stopAudio();
    if (MV.resetNotes) MV.resetNotes();
  }

  function togglePlayback() {
    if (isPlaying) pausePlayback();
    else startPlayback();
  }

  window.togglePlayback = togglePlayback;
  window.stopPlayback = stopPlayback;

  function seek(delta) {
    const wasPlaying = isPlaying;
    if (isPlaying) pausePlayback();
    currentPlayTime = Math.max(0, Math.min(totalDuration, currentPlayTime + delta));
    if (wasPlaying) startPlayback();
  }

  MV.seekBack = () => seek(-10);
  MV.seekForward = () => seek(10);

  MV.onTestDataReady = async function(syntheticTracks, duration) {
    if (MV.disposeScene) MV.disposeScene();
    stopPlayback();
    
    // DON'T call initAudio — the test suite's MockPlayer already set up
    // getPlayerTime, startAudio, pauseAudio, stopAudio.
    // Calling initAudio would overwrite them with real implementations.
    testMode = true;
    
    tracks = syntheticTracks.map((t, tIdx) => {
      t.notes = t.notes.map(n => new MV.NoteObject(n, tIdx));
      return t;
    });
    totalDuration = duration;
    
    $info.textContent = 'Epic Cinematic Test Mode';
    const testW = Math.max(4096, totalDuration * 320);
    const testH = tracks.length * 180 + 200;
    const canvas = MV.renderScore(tracks, totalDuration, 120, testW, testH);
    
    MV.initScene(canvas, tracks);
    
    if (animFrame) cancelAnimationFrame(animFrame);
    currentPlayTime = 0;
    animate();

    $splash.classList.add('hidden');
    $playBtn.disabled = $stopBtn.disabled = $backBtn.disabled = $forwardBtn.disabled = false;
  };

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('fileInput').addEventListener('change', e => {
      if (e.target.files[0]) handleFile(e.target.files[0]);
    });
    document.addEventListener('dragover', e => { e.preventDefault(); $drop.classList.add('show'); });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) $drop.classList.remove('show'); });
    document.addEventListener('drop', e => {
      e.preventDefault(); $drop.classList.remove('show');
      const f = e.dataTransfer.files[0];
      if (f && /\.midi?$/i.test(f.name)) handleFile(f);
    });
    document.addEventListener('keydown', e => {
      if (e.code === 'Space') { e.preventDefault(); togglePlayback(); }
    });
    window.addEventListener('resize', () => MV.resizeScene());
  });
})();

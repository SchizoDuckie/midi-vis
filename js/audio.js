/* ═══════════════════════════════════════════════════════════
   audio.js — Audio Engine v14.0
   ROOT CAUSE FOUND: Channel 9 has notes but no programChange.
   MIDI.js initializes channels[i].program = i, so channel 9
   defaults to program 9 = glockenspiel. We never discover it
   because we only scanned programChange events.
   FIX: Also scan noteOn events. Any channel with notes but
   no programChange uses default program = channelId.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV = window.MV || {};

  // Legacy stubs
  MV._scheduledNotes = [];
  MV._captureScheduled = false;

  let pluginReady = false;
  let playerInstance = null;

  const VERIFIED_ON_DISK = new Set([
    "accordion", "acoustic_bass", "acoustic_grand_piano", "acoustic_guitar_nylon",
    "acoustic_guitar_steel", "alto_sax", "applause", "bagpipe", "banjo",
    "baritone_sax", "bassoon", "blown_bottle", "brass_section", "bright_acoustic_piano",
    "celesta", "cello", "choir_aahs", "church_organ", "clarinet", "clavinet",
    "contrabass", "distortion_guitar", "drawbar_organ", "dulcimer",
    "electric_bass_finger", "electric_guitar_clean", "electric_guitar_jazz",
    "electric_guitar_muted", "electric_piano_1", "english_horn", "fiddle",
    "flute", "french_horn", "fx_1_rain", "fx_2_soundtrack", "fx_4_atmosphere",
    "fx_5_brightness", "fx_6_goblins", "glockenspiel", "harmonica", "harpsichord",
    "koto", "marimba", "melodic_tom", "music_box", "muted_trumpet", "oboe",
    "orchestra_hit", "orchestral_harp", "overdriven_guitar", "percussive_organ",
    "piccolo", "pizzicato_strings", "recorder", "reed_organ", "shakuhachi",
    "shamisen", "slap_bass_1", "soprano_sax", "steel_drums", "string_ensemble_1",
    "taiko_drum", "tenor_sax", "timpani", "tremolo_strings", "trombone",
    "trumpet", "tuba", "tubular_bells", "vibraphone", "viola", "violin",
    "voice_oohs", "woodblock", "xylophone"
  ]);

  const GM_NAMES = [
    'acoustic_grand_piano', 'bright_acoustic_piano', 'electric_grand_piano', 'honkytonk_piano',
    'electric_piano_1', 'electric_piano_2', 'harpsichord', 'clavinet',
    'celesta', 'glockenspiel', 'music_box', 'vibraphone', 'marimba', 'xylophone', 'tubular_bells', 'dulcimer',
    'drawbar_organ', 'percussive_organ', 'rock_organ', 'church_organ', 'reed_organ', 'accordion', 'harmonica', 'tango_accordion',
    'acoustic_guitar_nylon', 'acoustic_guitar_steel', 'electric_guitar_jazz', 'electric_guitar_clean', 'electric_guitar_muted', 'overdriven_guitar', 'distortion_guitar', 'guitar_harmonics',
    'acoustic_bass', 'electric_bass_finger', 'electric_bass_pick', 'fretless_bass', 'slap_bass_1', 'slap_bass_2', 'synth_bass_1', 'synth_bass_2',
    'violin', 'viola', 'cello', 'contrabass', 'tremolo_strings', 'pizzicato_strings', 'orchestral_harp', 'timpani',
    'string_ensemble_1', 'string_ensemble_2', 'synth_strings_1', 'synth_strings_2', 'choir_aahs', 'voice_oohs', 'synth_choir', 'orchestra_hit',
    'trumpet', 'trombone', 'tuba', 'muted_trumpet', 'french_horn', 'brass_section', 'synth_brass_1', 'synth_brass_2',
    'soprano_sax', 'alto_sax', 'tenor_sax', 'baritone_sax', 'oboe', 'english_horn', 'bassoon', 'clarinet',
    'piccolo', 'flute', 'recorder', 'pan_flute', 'blown_bottle', 'shakuhachi', 'whistle', 'ocarina',
    'lead_1_square', 'lead_2_sawtooth', 'lead_3_calliope', 'lead_4_chiff', 'lead_5_charang', 'lead_6_voice', 'lead_7_fifths', 'lead_8_bass__lead',
    'pad_1_new_age', 'pad_2_warm', 'pad_3_polysynth', 'pad_4_choir', 'pad_5_bowed', 'pad_6_metallic', 'pad_7_halo', 'pad_8_sweep',
    'fx_1_rain', 'fx_2_soundtrack', 'fx_3_crystal', 'fx_4_atmosphere', 'fx_5_brightness', 'fx_6_goblins', 'fx_7_echoes', 'fx_8_scifi',
    'sitar', 'banjo', 'shamisen', 'koto', 'kalimba', 'bagpipe', 'fiddle', 'shanai',
    'tinkle_bell', 'agogo', 'steel_drums', 'woodblock', 'taiko_drum', 'melodic_tom', 'synth_drum', 'reverse_cymbal',
    'guitar_fret_noise', 'breath_noise', 'seashore', 'bird_tweet', 'telephone_ring', 'helicopter', 'applause', 'gunshot'
  ];

  MV.getInstrumentName = function (prog) {
    return GM_NAMES[prog] || 'acoustic_grand_piano';
  };

  function loadInstruments(instrumentList) {
    return new Promise(function (resolve) {
      console.log('[audio] loadInstruments:', instrumentList.join(', '));
      MIDI.loadPlugin({
        soundfontUrl: 'music21j-port/src/ext/soundfonts/FluidR3_GM/',
        instruments: instrumentList,
        targetFormat: 'mp3',
        onsuccess: function () {
          console.log('[audio] Loaded OK');
          resolve();
        },
        onerror: function (err) {
          console.warn('[audio] loadPlugin error:', err);
          resolve();
        }
      });
    });
  }

  /**
   * Scan Player's parsed MIDI data for ALL programs needed.
   * - programChange events tell us explicit assignments
   * - noteOn events on channels WITHOUT a programChange use
   *   default program = channelId (how MIDI.js initializes channels)
   */
  function discoverPlayerPrograms() {
    if (!playerInstance || !playerInstance.data) return [];

    var channelHasProgChange = {};  // channelId → program
    var channelHasNotes = {};       // channelId → true

    for (var i = 0; i < playerInstance.data.length; i++) {
      var item = playerInstance.data[i];
      var evt = item[0];
      if (evt && evt.event) evt = evt.event;
      if (!evt) continue;

      if (evt.subtype === 'programChange') {
        channelHasProgChange[evt.channel] = evt.programNumber;
      } else if (evt.subtype === 'noteOn' && evt.velocity > 0) {
        channelHasNotes[evt.channel] = true;
      }
    }

    // Collect all needed programs
    var programs = {};

    // Explicit programChanges
    for (var ch in channelHasProgChange) {
      var prog = channelHasProgChange[ch];
      programs[prog] = 'programChange ch' + ch;
    }

    // Channels with notes but NO programChange → default program = channelId
    for (var ch2 in channelHasNotes) {
      if (channelHasProgChange[ch2] === undefined) {
        var chNum = parseInt(ch2);
        if (chNum === 9) {
          // Channel 9 = GM percussion. No drum kit soundfont available.
          // Use melodic_tom (prog 117) — set channel program after loading.
          programs[117] = 'percussion substitute (ch9 → melodic_tom)';
          console.log('[audio] Channel 9 is GM drums — will use melodic_tom');
        } else if (chNum >= 0 && chNum < 128) {
          programs[chNum] = 'default for ch' + ch2 + ' (no programChange)';
        }
      }
    }

    console.log('[audio] All programs needed by Player:', JSON.stringify(programs));
    return Object.keys(programs).map(Number);
  }

  MV.initAudio = async function (requestedInstruments) {
    if (!requestedInstruments) requestedInstruments = ['acoustic_grand_piano'];
    console.log('[audio] v14 init.');

    // Load what we can from the parser's list
    var toLoad = new Set();
    toLoad.add('acoustic_grand_piano');
    for (var i = 0; i < requestedInstruments.length; i++) {
      var name = requestedInstruments[i];
      if (VERIFIED_ON_DISK.has(name)) {
        toLoad.add(name);
      }
    }

    await loadInstruments(Array.from(toLoad));
    pluginReady = true;

    if (MV._mockPlayer) { MV._mockPlayer.stop(); MV._mockPlayer = null; }
    playerInstance = new MIDI.Player();
    rebindRealAudioFunctions();
    console.log('[audio] v14 phase 1 ready.');
  };

  MV.loadAudioFileAndInstruments = async function (base64Data) {
    if (!playerInstance) return;

    // Phase 1: load file so Player parses it
    await new Promise(function (resolve) {
      playerInstance.loadFile(base64Data, function () { resolve(); }, null, function (err) {
        console.error('[audio] loadFile error', err);
        resolve();
      });
    });

    // Phase 2: discover ALL programs from Player's own parsed data
    var neededProgs = discoverPlayerPrograms();

    // Find loadable instruments we haven't loaded yet
    var alreadyLoaded = new Set();
    // Rebuild from what loadPlugin processed
    if (MIDI.Soundfont) {
      for (var name in MIDI.Soundfont) {
        if (MIDI.Soundfont.hasOwnProperty(name) && MIDI.Soundfont[name]) {
          alreadyLoaded.add(name);
        }
      }
    }
    console.log('[audio] Already loaded in Soundfont:', Array.from(alreadyLoaded).join(', '));

    var missing = [];
    for (var j = 0; j < neededProgs.length; j++) {
      var instName = GM_NAMES[neededProgs[j]];
      if (!instName || alreadyLoaded.has(instName)) continue;
      if (VERIFIED_ON_DISK.has(instName)) {
        missing.push(instName);
      }
    }

    if (missing.length > 0) {
      console.log('[audio] Loading ' + missing.length + ' missing instruments:', missing.join(', '));
      await loadInstruments(missing);

      // Reload file so Player picks up new instruments
      await new Promise(function (resolve) {
        playerInstance.loadFile(base64Data, function () { resolve(); }, null, function () { resolve(); });
      });
      console.log('[audio] File reloaded with all instruments.');
    } else {
      console.log('[audio] No missing on-disk instruments.');
    }

    // Phase 3: For instruments NOT on disk, clone a loaded instrument's
    // Soundfont data into the missing instrument's slot, then re-trigger
    // setContext so plugin.webaudio.js decodes audio under the correct
    // program number's audioBuffers slots.
    //
    // e.g. synth_bass_1 (prog 38) not on disk → clone acoustic_bass's
    // Soundfont data → setContext decodes under audioBuffers["38x..."]
    await aliasUnavailableInstruments(neededProgs);

    // Reload one more time so Player sees the newly available buffers
    await new Promise(function (resolve) {
      playerInstance.loadFile(base64Data, function () { resolve(); }, null, function () { resolve(); });
    });

    // Force glockenspiel (prog 9) to use melodic_tom's samples.
    // Channel 9 has no programChange → defaults to prog 9 (glockenspiel).
    // Glockenspiel doesn't have samples in the drum note range (35-81),
    // so every drum hit gives "no buffer glockenspiel 9 9".
    // Fix: clone melodic_tom data into glockenspiel slot, re-run setContext
    // so audioBuffers["9x35"], ["9x38"] etc get filled with melodic_tom.
    if (MIDI.Soundfont && MIDI.Soundfont.melodic_tom) {
      var drumClone = {};
      var src = MIDI.Soundfont.melodic_tom;
      for (var dk in src) {
        if (src.hasOwnProperty(dk)) drumClone[dk] = src[dk];
      }
      drumClone.isLoaded = false;
      MIDI.Soundfont.glockenspiel = drumClone;
      // Re-run setContext to decode under prog 9
      if (typeof MIDI.setContext === 'function') {
        MIDI.setContext(MIDI.getContext());
        console.log('[audio] Cloned melodic_tom → glockenspiel (prog 9) for drum channel');
      }
    }

    // Store Player's endTime for sync
    var playerEndSec = (playerInstance.endTime || 0) / 1000;
    MV._playerEndTime = playerEndSec;
    console.log('[audio] Player endTime: ' + playerEndSec.toFixed(3) + 's');

    // Intercept Player.currentTime for live reading
    // On first tick after resume: signal the visual to snap to position
    var _realCurrentTime = playerInstance.currentTime || 0;
    Object.defineProperty(playerInstance, 'currentTime', {
      get: function() { return _realCurrentTime; },
      set: function(v) { _realCurrentTime = v; },
      configurable: true
    });

    // Override channel 9 (GM drums) to use melodic_tom (prog 117)
    // Setting channels[9].program isn't enough — loadFile resets it.
    // We must inject a programChange event at the START of Player.data
    // so the Player sets it to 117 before any noteOn fires.
    if (MIDI.channels && MIDI.channels[9]) {
      MIDI.channels[9].program = 117;
    }
    if (playerInstance.data && playerInstance.data.length > 0) {
      // Inject at position 0 with 0 delay
      var drumProgEvent = {
        event: {
          type: 'channel',
          channel: 9,
          subtype: 'programChange',
          programNumber: 117
        }
      };
      playerInstance.data.unshift([drumProgEvent, 0]);
      console.log('[audio] Injected programChange(ch9, 117) into Player data');
    }
    console.log('[audio] Channel 9 set to melodic_tom (prog 117)');

    console.log('[audio] Final reload complete. Ready to play.');
  };

  // Explicit fallback map: instrument → best substitute when not on disk
  var FALLBACK = {
    'synth_bass_1': 'acoustic_bass',
    'synth_bass_2': 'acoustic_bass',
    'electric_bass_pick': 'electric_bass_finger',
    'fretless_bass': 'electric_bass_finger',
    'slap_bass_2': 'slap_bass_1',
    'lead_1_square': 'electric_piano_1',
    'lead_2_sawtooth': 'electric_piano_1',
    'lead_3_calliope': 'flute',
    'lead_4_chiff': 'electric_piano_1',
    'lead_5_charang': 'distortion_guitar',
    'lead_6_voice': 'voice_oohs',
    'lead_7_fifths': 'electric_piano_1',
    'lead_8_bass__lead': 'acoustic_bass',
    'tango_accordion': 'accordion',
    'rock_organ': 'drawbar_organ',
    'electric_grand_piano': 'acoustic_grand_piano',
    'honkytonk_piano': 'bright_acoustic_piano',
    'electric_piano_2': 'electric_piano_1',
    'guitar_harmonics': 'acoustic_guitar_nylon',
    'string_ensemble_2': 'string_ensemble_1',
    'synth_strings_1': 'string_ensemble_1',
    'synth_strings_2': 'string_ensemble_1',
    'synth_choir': 'choir_aahs',
    'synth_brass_1': 'brass_section',
    'synth_brass_2': 'brass_section',
    'pan_flute': 'flute',
    'whistle': 'piccolo',
    'ocarina': 'flute',
    'pad_1_new_age': 'string_ensemble_1',
    'pad_2_warm': 'string_ensemble_1',
    'pad_3_polysynth': 'string_ensemble_1',
    'pad_4_choir': 'choir_aahs',
    'pad_5_bowed': 'tremolo_strings',
    'pad_6_metallic': 'vibraphone',
    'pad_7_halo': 'string_ensemble_1',
    'pad_8_sweep': 'string_ensemble_1',
    'fx_3_crystal': 'celesta',
    'fx_7_echoes': 'fx_2_soundtrack',
    'fx_8_scifi': 'fx_4_atmosphere',
    'kalimba': 'music_box',
    'shanai': 'oboe',
    'tinkle_bell': 'melodic_tom',
    'agogo': 'woodblock',
    'synth_drum': 'melodic_tom',
    'reverse_cymbal': 'melodic_tom'
  };

  function findBestDonor(name) {
    if (!MIDI.Soundfont) return 'acoustic_grand_piano';

    // Walk the explicit fallback chain
    var visited = {};
    var cur = name;
    while (cur) {
      if (visited[cur]) break;
      visited[cur] = true;
      if (MIDI.Soundfont[cur] && MIDI.Soundfont[cur].isLoaded) return cur;
      cur = FALLBACK[cur];
    }

    // Fallback: search same GM family
    var prog = GM_NAMES.indexOf(name);
    if (prog >= 0) {
      var base = Math.floor(prog / 8) * 8;
      for (var i = 0; i < 8; i++) {
        var candidate = GM_NAMES[base + i];
        if (candidate && MIDI.Soundfont[candidate] && MIDI.Soundfont[candidate].isLoaded) {
          return candidate;
        }
      }
    }

    return 'acoustic_grand_piano';
  }

  /**
   * Walk FALLBACK chain to find the first name that exists on disk.
   * This is for PRE-LOADING — we don't care if it's loaded yet.
   */
  function resolveToOnDisk(name) {
    var visited = {};
    var cur = name;
    while (cur) {
      if (visited[cur]) break;
      visited[cur] = true;
      if (VERIFIED_ON_DISK.has(cur)) return cur;
      cur = FALLBACK[cur];
    }
    return 'acoustic_grand_piano';
  }

  async function aliasUnavailableInstruments(neededProgs) {
    if (!MIDI.Soundfont) return;

    // First pass: figure out which fallback instruments we need loaded
    var fallbacksToLoad = new Set();
    for (var i = 0; i < neededProgs.length; i++) {
      var prog = neededProgs[i];
      var name = GM_NAMES[prog];
      if (!name) continue;
      if (MIDI.Soundfont[name] && MIDI.Soundfont[name].isLoaded) continue;
      // Walk fallback chain to find what's on disk
      var onDiskName = resolveToOnDisk(name);
      if (!(MIDI.Soundfont[onDiskName] && MIDI.Soundfont[onDiskName].isLoaded)) {
        fallbacksToLoad.add(onDiskName);
      }
    }

    // Load any fallback instruments that aren't loaded yet
    if (fallbacksToLoad.size > 0) {
      console.log('[audio] Pre-loading fallback instruments:', Array.from(fallbacksToLoad).join(', '));
      await loadInstruments(Array.from(fallbacksToLoad));
    }

    // Now clone loaded donor data into missing instrument slots
    var aliased = false;
    for (var j = 0; j < neededProgs.length; j++) {
      var prog2 = neededProgs[j];
      var name2 = GM_NAMES[prog2];
      if (!name2) continue;
      if (MIDI.Soundfont[name2] && MIDI.Soundfont[name2].isLoaded) continue;

      // findBestDonor now has the fallback loaded, so it should find it
      var donor2 = findBestDonor(name2);
      var donorData = MIDI.Soundfont[donor2];
      if (!donorData) continue;

      var clone = {};
      for (var key in donorData) {
        if (donorData.hasOwnProperty(key)) {
          clone[key] = donorData[key];
        }
      }
      clone.isLoaded = false;
      MIDI.Soundfont[name2] = clone;
      aliased = true;
      console.log('[audio] Alias: "' + name2 + '" (prog ' + prog2 + ') ← "' + donor2 + '"');
    }

    if (aliased) {
      // Re-trigger setContext to decode the cloned entries under their
      // correct program numbers in audioBuffers
      console.log('[audio] Re-running setContext to decode aliases...');
      await new Promise(function (resolve) {
        var ctx = MIDI.getContext ? MIDI.getContext() : null;
        if (!ctx && MIDI.WebAudio && MIDI.WebAudio.getContext) ctx = MIDI.WebAudio.getContext();
        if (ctx) {
          var setCtx = MIDI.setContext || (MIDI.WebAudio && MIDI.WebAudio.setContext);
          if (setCtx) {
            setCtx(ctx, function () {
              console.log('[audio] setContext complete — aliases decoded.');
              resolve();
            });
            return;
          }
        }
        console.warn('[audio] Could not find setContext, trying loadPlugin...');
        // Fallback: call loadPlugin with the aliased names
        var aliasNames = [];
        for (var j = 0; j < neededProgs.length; j++) {
          var n = GM_NAMES[neededProgs[j]];
          if (n && MIDI.Soundfont[n] && !MIDI.Soundfont[n].isLoaded) {
            aliasNames.push(n);
          }
        }
        if (aliasNames.length > 0) {
          MIDI.loadPlugin({
            soundfontUrl: 'music21j-port/src/ext/soundfonts/FluidR3_GM/',
            instruments: aliasNames,
            targetFormat: 'mp3',
            onsuccess: function () { resolve(); },
            onerror: function () { resolve(); }
          });
        } else {
          resolve();
        }
      });
    }
  }

  function rebindRealAudioFunctions() {
    MV.loadAudioFile = MV.loadAudioFileAndInstruments;
    MV.startAudio = function (startTime) {
      if (playerInstance) {
        // Ensure ch9 drums use melodic_tom before playback starts
        if (MIDI.channels && MIDI.channels[9]) MIDI.channels[9].program = 117;
        playerInstance.currentTime = startTime * 1000;

        // Player PUSHES its time to us on every internal tick via setAnimation.
        // This version of MIDI.js expects a function directly.
        playerInstance.setAnimation(function(data) {
          if (MV._syncFromPlayer) {
            MV._playerNow = data.now;
            if (!MV._playerCaughtUp && data.now > 0) {
              MV._playerCaughtUp = true;
              var wallElapsed = (performance.now() - (MV._playerStartWall || performance.now())) / 1000;
              var wallPos = (MV._playerStartParserTime || 0) + wallElapsed;
              var playerPos = data.now * (MV._syncRatio || 1.0);
              MV._catchUpOffset = wallPos - playerPos;
              console.log('[sync] Player caught up: data.now=' + data.now.toFixed(3) + ' offset=' + MV._catchUpOffset.toFixed(3));
            }
          }
        });
        MV._syncFromPlayer = true;
        MV._playerNow = 0;
        MV._playerNowStamp = performance.now();
        MV._playerStartWall = performance.now();
        MV._playerStartParserTime = startTime;
        MV._playerCaughtUp = false;
        MV._catchUpOffset = 0;

        playerInstance.resume();
      }
    };
    MV.pauseAudio = function () {
      if (playerInstance) {
        MV._syncFromPlayer = false;
        playerInstance.pause();
        try { MIDI.stopAllNotes(); } catch (e) {}
      }
    };
    MV.stopAudio = function () {
      if (playerInstance) {
        MV._syncFromPlayer = false;
        playerInstance.stop();
        try { MIDI.stopAllNotes(); } catch (e) {}
      }
    };
    MV.getPlayerTime = function () {
      return playerInstance ? playerInstance.currentTime / 1000 : 0;
    };
  }

  rebindRealAudioFunctions();
})();

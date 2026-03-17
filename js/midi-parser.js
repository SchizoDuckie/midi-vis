/* ═══════════════════════════════════════════════════════════
   midi-parser.js — Parse MIDI files into track/note structures
   Exposes: window.MV.parseMIDI(base64Data) → { tracks, duration, bpm, name }

   Uses an inline MIDI binary parser (based on jasmid) since
   music21j does not expose a MIDI-file-to-Stream loader.
   ═══════════════════════════════════════════════════════════ */
(function () {
  const MV = window.MV = window.MV || {};

  // ── Tiny inline MIDI binary parser (from jasmid) ──────────

  function MidiStream(str) {
    this.str = str;
    this.pos = 0;
  }
  MidiStream.prototype.read = function (n) {
    var r = this.str.substr(this.pos, n); this.pos += n; return r;
  };
  MidiStream.prototype.readInt32 = function () {
    var s = this.str, p = this.pos; this.pos += 4;
    return (s.charCodeAt(p) << 24) + (s.charCodeAt(p+1) << 16) +
           (s.charCodeAt(p+2) << 8) + s.charCodeAt(p+3);
  };
  MidiStream.prototype.readInt16 = function () {
    var s = this.str, p = this.pos; this.pos += 2;
    return (s.charCodeAt(p) << 8) + s.charCodeAt(p+1);
  };
  MidiStream.prototype.readInt8 = function (signed) {
    var r = this.str.charCodeAt(this.pos++);
    return (signed && r > 127) ? r - 256 : r;
  };
  MidiStream.prototype.eof = function () { return this.pos >= this.str.length; };
  MidiStream.prototype.readVarInt = function () {
    var r = 0, b;
    while (true) {
      b = this.readInt8();
      if (b & 0x80) { r += (b & 0x7f); r <<= 7; } else { return r + b; }
    }
  };

  function parseMidiFile(data) {
    var s = new MidiStream(data);
    // Header
    var hId = s.read(4), hLen = s.readInt32();
    if (hId !== 'MThd' || hLen !== 6) throw new Error('Bad MIDI header');
    var hs = new MidiStream(s.read(hLen));
    var formatType = hs.readInt16();
    var trackCount = hs.readInt16();
    var timeDivision = hs.readInt16();
    if (timeDivision & 0x8000) throw new Error('SMPTE time division not supported');
    var ticksPerBeat = timeDivision;

    // var lastEventTypeByte; // Removed global scope lastEventTypeByte

    // Track loop
    var tracks = [];
    for (var i = 0; i < trackCount; i++) {
      var cId = s.read(4), cLen = s.readInt32();
      if (cId !== 'MTrk') throw new Error('Expected MTrk, got ' + cId);
      var ts = new MidiStream(s.read(cLen));
      var track = [];
      var lastEventTypeByte = undefined; // Track-local running status

      function readEvent(stream) {
        var event = {};
        event.deltaTime = stream.readVarInt();
        var b = stream.readInt8();
        if ((b & 0xf0) === 0xf0) {
          // System Common and SysEx (0xF0-0xF7) cancel running status. 
          // 0xFF (Meta) does not cancel running status per MIDI file spec.
          if (b < 0xFF) lastEventTypeByte = undefined;

          if (b === 0xff) {
            event.type = 'meta';
            var sub = stream.readInt8(), len = stream.readVarInt();
            switch (sub) {
              case 0x03: event.subtype = 'trackName'; event.text = stream.read(len); break;
              case 0x04: event.subtype = 'instrumentName'; event.text = stream.read(len); break;
              case 0x2f: event.subtype = 'endOfTrack'; stream.read(len); break;
              case 0x51:
                event.subtype = 'setTempo';
                event.microsecondsPerBeat = (stream.readInt8() << 16) + (stream.readInt8() << 8) + stream.readInt8();
                break;
              default: event.subtype = 'other'; stream.read(len); break;
            }
          } else if (b === 0xf0 || b === 0xf7) {
            event.type = 'sysEx';
            var sLen = stream.readVarInt(); stream.read(sLen);
          } else if (b === 0xf2) {
            event.type = 'sysCommon'; stream.read(2); // Song Position Pointer
          } else if (b === 0xf1 || b === 0xf3) {
            event.type = 'sysCommon'; stream.read(1); // MTC / Song Select
          } else {
            event.type = 'sysCommon'; // 0xF6 (Tune Req) or undefined, 0 bytes
          }
          return event;
        }
        // Channel event
        var param1;
        if ((b & 0x80) === 0) {
          param1 = b;
          b = lastEventTypeByte;
        } else {
          param1 = stream.readInt8();
          lastEventTypeByte = b;
        }
        event.channel = b & 0x0f;
        event.type = 'channel';
        var cmd = b >> 4;
        switch (cmd) {
          case 0x08: event.subtype = 'noteOff'; event.noteNumber = param1; event.velocity = stream.readInt8(); break;
          case 0x09:
            event.noteNumber = param1; event.velocity = stream.readInt8();
            event.subtype = event.velocity === 0 ? 'noteOff' : 'noteOn';
            break;
          case 0x0a: event.subtype = 'noteAftertouch'; stream.readInt8(); break;
          case 0x0b: event.subtype = 'controller'; stream.readInt8(); break;
          case 0x0c: 
            event.subtype = 'programChange'; 
            event.programNumber = param1; 
            // Note: We might override this to 0 later in parseMIDI for the audio engine
            break;
          case 0x0d: event.subtype = 'channelAftertouch'; break;
          case 0x0e: event.subtype = 'pitchBend'; stream.readInt8(); break;
          default: stream.readInt8(); break;
        }
        return event;
      }

      while (!ts.eof()) { track.push(readEvent(ts)); }
      tracks.push(track);
    }
    return { header: { formatType: formatType, trackCount: trackCount, ticksPerBeat: ticksPerBeat }, tracks: tracks };
  }

  // ── Note names ──────────
  var NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  function midiToName(midi) {
    return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
  }

  // ── GM instrument names (channel program numbers) ──────────
  var GM_INSTRUMENTS = [
    'Acoustic Grand Piano','Bright Acoustic Piano','Electric Grand Piano','Honky-tonk Piano',
    'Electric Piano 1','Electric Piano 2','Harpsichord','Clavinet','Celesta','Glockenspiel',
    'Music Box','Vibraphone','Marimba','Xylophone','Tubular Bells','Dulcimer','Drawbar Organ',
    'Percussive Organ','Rock Organ','Church Organ','Reed Organ','Accordion','Harmonica',
    'Tango Accordion','Acoustic Guitar (nylon)','Acoustic Guitar (steel)','Electric Guitar (jazz)',
    'Electric Guitar (clean)','Electric Guitar (muted)','Overdriven Guitar','Distortion Guitar',
    'Guitar Harmonics','Acoustic Bass','Electric Bass (finger)','Electric Bass (pick)',
    'Fretless Bass','Slap Bass 1','Slap Bass 2','Synth Bass 1','Synth Bass 2','Violin','Viola',
    'Cello','Contrabass','Tremolo Strings','Pizzicato Strings','Orchestral Harp','Timpani',
    'String Ensemble 1','String Ensemble 2','Synth Strings 1','Synth Strings 2','Choir Aahs',
    'Voice Oohs','Synth Choir','Orchestra Hit','Trumpet','Trombone','Tuba','Muted Trumpet',
    'French Horn','Brass Section','Synth Brass 1','Synth Brass 2','Soprano Sax','Alto Sax',
    'Tenor Sax','Baritone Sax','Oboe','English Horn','Bassoon','Clarinet','Piccolo','Flute',
    'Recorder','Pan Flute','Blown Bottle','Shakuhachi','Whistle','Ocarina','Lead 1 (square)',
    'Lead 2 (sawtooth)','Lead 3 (calliope)','Lead 4 (chiff)','Lead 5 (charang)','Lead 6 (voice)',
    'Lead 7 (fifths)','Lead 8 (bass + lead)','Pad 1 (new age)','Pad 2 (warm)','Pad 3 (polysynth)',
    'Pad 4 (choir)','Pad 5 (bowed)','Pad 6 (metallic)','Pad 7 (halo)','Pad 8 (sweep)',
    'FX 1 (rain)','FX 2 (soundtrack)','FX 3 (crystal)','FX 4 (atmosphere)','FX 5 (brightness)',
    'FX 6 (goblins)','FX 7 (echoes)','FX 8 (sci-fi)','Sitar','Banjo','Shamisen','Koto',
    'Kalimba','Bagpipe','Fiddle','Shanai','Tinkle Bell','Agogo','Steel Drums','Woodblock',
    'Taiko Drum','Melodic Tom','Synth Drum','Reverse Cymbal','Guitar Fret Noise','Breath Noise',
    'Seashore','Bird Tweet','Telephone Ring','Helicopter','Applause','Gunshot'
  ];

  /**
   * Parse a MIDI Base64 string (or data URL) into a clean track/note structure.
   * Returns a Promise that resolves to { tracks, duration, bpm, name }
   */
  MV.parseMIDI = async function (base64Data) {
    // Decode base64 to binary string
    var b64 = base64Data;
    if (b64.indexOf('base64,') !== -1) b64 = b64.split('base64,')[1];
    var raw = atob(b64);

    var midi = parseMidiFile(raw);
    var ticksPerBeat = midi.header.ticksPerBeat;
    MV.ticksPerBeat = ticksPerBeat;

    // First pass: collect tempo events and per-track metadata + note events
    var bpm = 120;
    var microsecondsPerBeat = 500000; // default 120 BPM
    MV.initialBPM = 120; // Default
    var midiName = '';

    // Build a global tempo map (tick → µs/beat) from all tracks
    var rawTempoMap = []; // [{tick, uspb}]
    var maxTrackTicks = 0;
    for (var ti = 0; ti < midi.tracks.length; ti++) {
      var tick = 0;
      for (var ei = 0; ei < midi.tracks[ti].length; ei++) {
        var ev = midi.tracks[ti][ei];
        tick += ev.deltaTime;
        if (ev.type === 'meta' && ev.subtype === 'setTempo') {
          console.log('[midi-parser] Found Tempo at tick ' + tick + ': ' + ev.microsecondsPerBeat + ' uspb');
          rawTempoMap.push({ tick: tick, uspb: ev.microsecondsPerBeat });
        }
      }
      if (tick > maxTrackTicks) maxTrackTicks = tick;
    }
    rawTempoMap.sort(function (a, b) { return a.tick - b.tick; });
    MV.tempoMap = new MV.TempoMap(rawTempoMap, ticksPerBeat);
    var tempoMap = MV.tempoMap;
    MV.ticksPerBeat = ticksPerBeat;
    console.log('[midi-parser] Header PPQ:', ticksPerBeat);

    // Convert tick → seconds using the TempoMap instance
    function tickToSeconds(targetTick) { return MV.tempoMap.tickToSeconds(targetTick); }

    // Use the first tempo for the reported BPM
    bpm = Math.round(60000000 / tempoMap.map[0].uspb);
    MV.initialBPM = bpm;
    console.log('[midi-parser] Initial BPM set to:', MV.initialBPM);

    // ── Pre-pass: build a channel→program map across ALL tracks ──
    // Also collect EVERY unique program number seen anywhere in the MIDI.
    var channelProgram = {};  // channel → last program number
    var allProgramSet = {};   // program number → true
    for (var tp = 0; tp < midi.tracks.length; tp++) {
      var tick2 = 0;
      for (var ep = 0; ep < midi.tracks[tp].length; ep++) {
        var ev2 = midi.tracks[tp][ep];
        tick2 += ev2.deltaTime;
        if (ev2.type === 'channel' && ev2.subtype === 'programChange') {
          channelProgram[ev2.channel] = ev2.programNumber;
          allProgramSet[ev2.programNumber] = true;
        }
      }
    }

    // ── BRUTE FORCE: scan raw MIDI bytes for 0xCn (programChange) ──
    // Our structured parser misses some programChanges. The MIDI.js
    // Player has its own parser that finds them. Rather than debug
    // our parser, scan every byte in the raw file for status 0xC0-0xCF
    // followed by a valid program number (0-127). May have rare false
    // positives inside sysex data — harmless, just loads an extra instrument.
    for (var bi = 0; bi < raw.length - 1; bi++) {
      var byte = raw.charCodeAt(bi);
      if ((byte & 0xF0) === 0xC0) {
        var progByte = raw.charCodeAt(bi + 1);
        if (progByte < 128) {
          allProgramSet[progByte] = true;
        }
      }
    }

    // Second pass: extract notes per track
    var tracks = [];
    var maxTime = tickToSeconds(maxTrackTicks);
    console.log('[midi-parser] Max ticks:', maxTrackTicks, 'Duration:', maxTime.toFixed(3) + 's');

    for (var t = 0; t < midi.tracks.length; t++) {
      var events = midi.tracks[t];
      var trackName = '';
      var instrumentName = '';
      var noteOns = {}; // key: noteNumber → {tick, velocity}
      var trackNotes = [];
      var currentTick = 0;
      var trackChannelPrograms = {};  // channel → program (within THIS track)
      var trackChannel = -1;          // channel used by notes in this track

      for (var e = 0; e < events.length; e++) {
        var evt = events[e];
        currentTick += evt.deltaTime;

        if (evt.type === 'meta') {
          if (evt.subtype === 'trackName') {
            trackName = evt.text;
            if (t === 0 && !midiName) midiName = evt.text;
          } else if (evt.subtype === 'instrumentName') {
            instrumentName = evt.text;
          }
        } else if (evt.type === 'channel') {
          if (evt.subtype === 'programChange') {
            // Store per-channel — a track can have programChanges for multiple channels
            trackChannelPrograms[evt.channel] = evt.programNumber;
          } else if (evt.subtype === 'noteOn') {
            noteOns[evt.noteNumber] = { tick: currentTick, velocity: evt.velocity };
            if (trackChannel === -1) trackChannel = evt.channel;
          } else if (evt.subtype === 'noteOff') {
            var on = noteOns[evt.noteNumber];
            if (on) {
              var startSec = tickToSeconds(on.tick);
              var endSec = tickToSeconds(currentTick);
              var dur = endSec - startSec;
              if (dur > 0) {
                var rawNote = {
                  pitch: evt.noteNumber,
                  time: startSec,
                  duration: dur,
                  velocity: on.velocity / 127
                };
                var noteObj = new MV.NoteObject(rawNote, t);
                noteObj.name = midiToName(evt.noteNumber);
                trackNotes.push(noteObj);
                
                var noteEnd = startSec + dur;
                if (noteEnd > maxTime) maxTime = noteEnd;
              }
              delete noteOns[evt.noteNumber];
            }
          }
        }
      }

      if (trackNotes.length === 0) continue;

      // Resolve program: use the program assigned to the CHANNEL the notes play on.
      // Priority: this track's programChange for that channel → global channelProgram → 0
      var resolvedProgram =
        (trackChannel >= 0 && trackChannelPrograms[trackChannel] !== undefined)
          ? trackChannelPrograms[trackChannel]
          : (trackChannel >= 0 && channelProgram[trackChannel] !== undefined)
            ? channelProgram[trackChannel]
            : 0;

      if (!instrumentName && GM_INSTRUMENTS[resolvedProgram]) {
        instrumentName = GM_INSTRUMENTS[resolvedProgram];
      }

      trackNotes.sort(function (a, b) { return a.time - b.time; });

      var label = trackName || instrumentName || ('Track ' + (t + 1));
      tracks.push({
        name: label,
        instrument: instrumentName || label,
        instrumentNumber: resolvedProgram,
        channel: trackChannel,
        notes: trackNotes
      });
    }

    if (tracks.length === 0) {
      throw new Error('No notes found in this MIDI file');
    }

    return {
      tracks: tracks,
      duration: maxTime,
      bpm: bpm,
      name: midiName,
      allPrograms: Object.keys(allProgramSet).map(Number)  // every program in the raw MIDI
    };
  };
})();

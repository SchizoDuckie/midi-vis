/**
 * SyncEngine Class — v17.33 (ES6)
 * Manages audio clock vs visual wall-clock with acoustic snapping.
 */

// ── Master Acoustic Interception (Destination Proxy) ──
(function() {
  const _origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function() {
    const target = arguments[0];
    const ctx = (this.context || (target && target.context));
    if (!ctx) return _origConnect.apply(this, arguments);

    if (!window.MV.masterAnalyser) {
        console.warn('[SyncEngine] Initializing Persistent Analyser Proxy for Destination');
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.2;
        window.MV.masterAnalyser = analyser;
        window.MV.audioCtx = ctx;
        // Analyser -> Speaker (Permanent)
        _origConnect.call(analyser, ctx.destination, 0, 0);
    }

    if (target === ctx.destination && this !== window.MV.masterAnalyser) {
        // Divert everything intended for the speakers through our analyser
        _origConnect.call(this, window.MV.masterAnalyser, arguments[1] || 0, 0);
        return target; 
    }
    return _origConnect.apply(this, arguments);
  };
})();

class SyncEngine {
  constructor() {
    this.syncRatio = 1.0;
    this.isPlaying = false;
    this.startParserTime = 0;
    this.lookahead = 0.180; 
    this.anchorWallTime = 0;
    this.anchorCtxTime = 0;
    this.lastReportedTime = 0;
    this.acousticLocked = false;
    this.isDiscovering = false;
    this.timeOffset = 0; 
    this._freqData = new Uint8Array(128);
  }

  reset() {
    this.isPlaying = false;
    this.anchorCtxTime = 0;
    this.startParserTime = 0;
    this.lastReportedTime = 0;
    this.acousticLocked = false;
    this.isDiscovering = false;
    this.timeOffset = 0;
  }

  start(parserTime, isResume) {
    if (!this.isPlaying) {
      this.startParserTime = parserTime;
      this.isPlaying = true;
      this.isDiscovering = !isResume; 
      this.discoveryStartTime = performance.now();
      this.acousticLocked = isResume; 
      
      if (!isResume) {
        this.lastReportedTime = parserTime - 1.0;
        this.anchorWallTime = performance.now() - ((parserTime - 1.0) * 1000);
        console.log('[SyncEngine] Fresh Start. Lead-in: T=' + (parserTime - 1.0).toFixed(2));
      } else {
        console.log('[SyncEngine] Resume at T=' + parserTime.toFixed(2));
        this.anchorWallTime = performance.now() - (parserTime * 1000);
      }
    }
  }

  stop() { this.reset(); }

  updateFromPlayer(playerTimeMs) {
    if (!this.isPlaying || this.acousticLocked) return;
    // Player is reporting real buffer time. If we aren't locked yet, 
    // we can use this to prime the wall-clock anchor more accurately.
    const now = performance.now();
    this.anchorWallTime = now - playerTimeMs;
  }

  reportNote(note, channel, velocity) {
    // No-op (Sync is now purely acoustic-driven for v17.33)
  }

  getCurrentTime() {
    if (!this.isPlaying) return this.lastReportedTime || this.startParserTime || 0;

    const now = performance.now();
    const ctx = (window.MV && window.MV.audioCtx) || (window.MV.getAudioContext && window.MV.getAudioContext());
    if (window.MV && !window.MV.audioCtx && ctx) window.MV.audioCtx = ctx;

    const ratio = (this.syncRatio || 1.0);
    const look = this.lookahead + (window.MV_LOOKAHEAD || 0);
    
    let target;
    if (this.acousticLocked && ctx) {
      target = ((ctx.currentTime - this.anchorCtxTime) * ratio) + look;
    } else {
      // Wall-clock projection
      const elapsed = (now - this.anchorWallTime) / 1000;
      target = elapsed * ratio + look;

      // Listen for the physical sound hit
      if (this.isDiscovering && window.MV.masterAnalyser && ctx) {
        window.MV.masterAnalyser.getByteFrequencyData(this._freqData);
        let sum = 0;
        for (let i = 0; i < this._freqData.length; i++) sum += this._freqData[i];
        
        if (sum > 25) { 
          console.warn('[SyncEngine] ACOUSTIC LOCK. Signal Sum: ' + sum);
          const hitTime = (window.MV && window.MV._firstNoteTime) || this.startParserTime;
          const newAnchor = ctx.currentTime - (hitTime / ratio);
          
          const acousticTarget = ((ctx.currentTime - newAnchor) * ratio) + look;
          console.log('[SyncEngine] New Acoustic Target: ' + acousticTarget.toFixed(3));
          if (acousticTarget >= this.lastReportedTime - 0.2) {
            this.anchorCtxTime = newAnchor;
            this.acousticLocked = true;
            this.isDiscovering = false;
            console.log('[SyncEngine] LOCKED. ctxTime=' + ctx.currentTime.toFixed(3) + ' anchor=' + newAnchor.toFixed(3));
            if (window.MV && window.MV.ballSystem) window.MV.ballSystem.activateAll();
          }
        }
      }
    }

    // MONOTONICITY (never go backwards)
    if (target < this.lastReportedTime) {
      target = this.lastReportedTime;
    }
    
    this.lastReportedTime = target;
    return target;
  }
}

// Global exposure
window.MV = window.MV || {};
window.MV.SyncEngine = SyncEngine;
window.MV.syncEngine = new SyncEngine();

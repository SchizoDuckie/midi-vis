/* ═══════════════════════════════════════════════════════════
   camera-controller.js — CameraController class
   Precomputes a focus timeline at init (which track to follow
   at what time). Runtime = binary search + smooth lerp.
   ═══════════════════════════════════════════════════════════ */
(function () {
    var MV = window.MV || {};
    window.MV = MV;

    /**
     * @param {Array} ptracks — PrecomputedTrack array from BallSystem
     * @param {Function} cx — canvasX → worldX
     * @param {Function} cz — canvasY → worldZ
     * @param {number} scoreW — score canvas width
     * @param {number} scoreH — score canvas height
     */
    function CameraController(ptracks, cx, cz, scoreW, scoreH) {
        this._cx = cx;
        this._cz = cz;
        this._scoreW = scoreW;
        this._scoreH = scoreH;
        this._trackCount = ptracks.length;
        this._ptracks = ptracks;

        // ── Precompute focus timeline ──
        // Events: [{time, trackIdx}] sorted by time.
        // Each event = "this track becomes active here".
        // We pick the most interesting non-drum track at each event.
        var events = [];
        for (var ti = 0; ti < ptracks.length; ti++) {
            var pt = ptracks[ti];
            if (pt.isDrum || pt.momentCount === 0) continue;
            events.push({ time: pt.times[0], trackIdx: ti, type: 1 });               // start
            events.push({ time: pt.times[pt.momentCount - 1] + 1.0, trackIdx: ti, type: 0 }); // end
        }
        events.sort(function (a, b) { return a.time - b.time || b.type - a.type; });

        // Walk through events, build focus segments
        // Active set tracking
        var active = {};
        var focusTimeline = []; // [{time, focusTrack}]
        var currentFocus = -1;

        // Find initial non-drum track
        for (var fi = 0; fi < ptracks.length; fi++) {
            if (!ptracks[fi].isDrum && ptracks[fi].momentCount > 0) {
                currentFocus = fi;
                break;
            }
        }
        if (currentFocus >= 0) {
            focusTimeline.push({ time: 0, focusTrack: currentFocus });
        }

        for (var ei = 0; ei < events.length; ei++) {
            var ev = events[ei];
            if (ev.type === 1) {
                active[ev.trackIdx] = true;
            } else {
                delete active[ev.trackIdx];
            }

            // On start events: if a NEW track just started, switch focus
            if (ev.type === 1 && ev.trackIdx !== currentFocus) {
                // Check cooldown: don't switch more than once per 1.5s
                var lastFocusTime = focusTimeline.length > 0 ? focusTimeline[focusTimeline.length - 1].time : -10;
                if (ev.time - lastFocusTime >= 1.5) {
                    currentFocus = ev.trackIdx;
                    focusTimeline.push({ time: ev.time, focusTrack: currentFocus });
                }
            }
            // On end events: if current focus ended, find replacement
            if (ev.type === 0 && ev.trackIdx === currentFocus) {
                var keys = Object.keys(active);
                if (keys.length > 0) {
                    currentFocus = parseInt(keys[0]);
                    focusTimeline.push({ time: ev.time, focusTrack: currentFocus });
                }
            }
        }

        // Convert to typed arrays for binary search
        this._focusCount = focusTimeline.length;
        this._focusTimes = new Float32Array(this._focusCount);
        this._focusTracks = new Uint8Array(this._focusCount);
        for (var i = 0; i < this._focusCount; i++) {
            this._focusTimes[i] = focusTimeline[i].time;
            this._focusTracks[i] = focusTimeline[i].focusTrack;
        }

        // Runtime state
        this._camera = null;
        this._controls = null;
        this._userOverride = false;
        this._userOverrideEndTime = 0;
        this._trackingResumeTime = 0;
        this._lastFocusTrack = currentFocus >= 0 ? currentFocus : 0;
        this._trackSwitchTime = 0;
        this._controlsListenerAdded = false;

        console.log('[CameraController] Precomputed ' + this._focusCount + ' focus events');
    }

    CameraController.prototype.setCamera = function (camera, controls) {
        this._camera = camera;
        this._controls = controls;
    };

    /**
     * Binary search the focus timeline for the current focus track.
     * Then smooth-lerp camera toward that track's Z position.
     */
    CameraController.prototype.update = function (currentTime, totalDuration, isPlaying) {
        if (!isPlaying || totalDuration <= 0 || !this._controls) return;

        var camera = this._camera;
        var controls = this._controls;

        // ── Binary search: which focus track at currentTime? ──
        var focusTimes = this._focusTimes;
        var fc = this._focusCount;
        var lo = 0, hi = fc, mid;
        while (lo < hi) { mid = (lo + hi) >> 1; if (focusTimes[mid] <= currentTime) lo = mid + 1; else hi = mid; }
        var focusIdx = lo > 0 ? lo - 1 : 0;
        var focusTrack = fc > 0 ? this._focusTracks[focusIdx] : 0;

        // Detect focus change
        if (focusTrack !== this._lastFocusTrack) {
            this._trackSwitchTime = performance.now();
            this._lastFocusTrack = focusTrack;
        }

        // ── User override handling ──
        if (!this._controlsListenerAdded && controls) {
            var self = this;
            controls.addEventListener('start', function () {
                self._userOverride = true;
            });
            controls.addEventListener('end', function () {
                self._userOverrideEndTime = performance.now();
            });
            this._controlsListenerAdded = true;
        }

        if (this._userOverride && this._userOverrideEndTime > 0) {
            var elapsed = (performance.now() - this._userOverrideEndTime) / 1000;
            if (elapsed > 2.0) {
                this._userOverride = false;
                this._trackingResumeTime = performance.now();
            }
        }

        if (this._userOverride) return;

        // ── Tracking strength ramp ──
        var trackStrength = 1.0;
        if (this._trackingResumeTime > 0) {
            var rampElapsed = (performance.now() - this._trackingResumeTime) / 1000;
            trackStrength = Math.min(1.0, rampElapsed / 1.5);
            if (trackStrength >= 1.0) this._trackingResumeTime = 0;
        }

        // ── Zoom out on track switch ──
        var zoomOutY = 0, zoomOutZ = 0;
        if (this._trackSwitchTime > 0) {
            var switchElapsed = (performance.now() - this._trackSwitchTime) / 1000;
            if (switchElapsed < 3.0) {
                var pullBack = 4.0 * switchElapsed * Math.exp(-switchElapsed * 2.0);
                zoomOutY = pullBack * 3.0;
                zoomOutZ = pullBack * 2.0;
            } else {
                this._trackSwitchTime = 0;
            }
        }

        // ── Compute target position ──
        var progress = currentTime / totalDuration;
        var noteStartX = MV.scoreNoteStartX || (MV.scorePlayableX || 100);
        var noteAreaW = MV.scoreNoteAreaW || (this._scoreW - 200);
        var targetX = this._cx(noteStartX + progress * noteAreaW);

        var trackH = this._scoreH / Math.max(1, this._trackCount);
        var focusZ = this._cz(focusTrack * trackH + trackH / 2);

        // ── Lerp camera ──
        var dx = targetX - controls.target.x;
        var lerpX = dx * 0.2 * trackStrength;
        camera.position.x += lerpX;
        controls.target.x += lerpX;

        var baseY = 1.5;
        var baseZOffset = 3;
        controls.target.z += (focusZ - controls.target.z) * 0.15 * trackStrength;
        camera.position.z += (controls.target.z + baseZOffset + zoomOutZ - camera.position.z) * 0.15 * trackStrength;
        camera.position.y += (baseY + zoomOutY - camera.position.y) * 0.1 * trackStrength;
    };

    CameraController.prototype.reset = function (cx, ptracks) {
        this._userOverride = false;
        this._userOverrideEndTime = 0;
        this._trackingResumeTime = 0;
        this._trackSwitchTime = 0;
        this._lastFocusTrack = 0;
        for (var i = 0; i < ptracks.length; i++) {
            if (!ptracks[i].isDrum && ptracks[i].momentCount > 0) {
                this._lastFocusTrack = i;
                break;
            }
        }
    };

    MV.CameraController = CameraController;
})();
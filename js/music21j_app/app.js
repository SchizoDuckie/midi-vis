/* ═══════════════════════════════════════════════════════════
   music21j_app/app.js — Core VexFlow / Music21 playback tracking
   ═══════════════════════════════════════════════════════════ */

(function () {
    const $info = document.getElementById('info');
    const $playBtn = document.getElementById('playBtn');
    const $stopBtn = document.getElementById('stopBtn');
    const $splash = document.getElementById('splash');
    const $container = document.getElementById('score-container');

    let currentStream = null;
    let player = null;

    async function handleFile(file) {
        if (!file) return;

        $info.textContent = 'Parsing MIDI...';
        $splash.classList.remove('hidden');
        $container.innerHTML = ''; // clear old

        try {
            const arrayBuffer = await file.arrayBuffer();
            // conver to uint8 for m21
            const uint8Array = new Uint8Array(arrayBuffer);

            // music21j converts raw MIDI bytes back into a parsed Stream
            const parsedStream = await m21.miditools.convertToStream(uint8Array);

            currentStream = parsedStream;

            $info.textContent = 'Rendering Sheet Music...';

            // We append a wrapper per vexflow
            const renderDiv = document.createElement('div');
            renderDiv.className = 'stream-render-area';
            $container.appendChild(renderDiv);

            // Render stream using its built-in method
            currentStream.appendNewDOM(renderDiv);

            $info.textContent = 'Ready';
            $splash.classList.add('hidden');
            $playBtn.disabled = false;

            // Initialize internal player tracking
            player = new m21.player.Player();
            player.timeOffset = 0.5; // Audio offset from visual click

            // Wire up the play button logic inside m21 player
            $playBtn.onclick = () => {
                if (player.state === 'playing') {
                    player.pause();
                    $playBtn.innerHTML = '&#9654; Resume';
                } else {
                    player.playStream(currentStream);
                    $playBtn.innerHTML = '&#10074;&#10074; Pause';
                    $stopBtn.disabled = false;
                }
            };

            $stopBtn.onclick = () => {
                player.stop();
                $playBtn.innerHTML = '&#9654; Play';
                $stopBtn.disabled = true;
            };

        } catch (err) {
            console.error(err);
            $info.textContent = 'Error parsing MIDI: ' + err.message;
        }
    }

    // ── Setup File Drag and File Input ──
    document.getElementById('fileInput').addEventListener('change', e => {
        if (e.target.files[0]) handleFile(e.target.files[0]);
    });
})();

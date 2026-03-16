/* ═══════════════════════════════════════════════════════════
   scene.js — Thin Orchestrator v6.0
   Three.js setup + delegates to NotePool, BallSystem,
   CameraController. Zero per-note/ball logic here.
   ═══════════════════════════════════════════════════════════ */
(function () {
  var MV = window.MV || {};
  window.MV = MV;

  var PIXELS_PER_UNIT = 50;
  var COLORS = [
    0x00aaff, 0xff3322, 0x00ffbb, 0xffcc00, 0xdd44ff,
    0x44ff22, 0xff8800, 0x00eeff, 0x9988ff, 0xff6666
  ];

  var scene, camera, renderer, controls;
  var planeW, planeH, scoreW, scoreH;
  var notePool = null;
  var ballSystem = null;
  var cameraCtrl = null;
  var ready = false;

  function cx(canvasX) { if (!scoreW) return 0; return (canvasX / scoreW - 0.5) * planeW; }
  function cz(canvasY) { if (!scoreH) return 0; return (canvasY / scoreH - 0.5) * planeH; }

  // ── Deep resource disposal ──
  MV.disposeScene = function () {
    console.log('[scene] Disposing...');
    ready = false;
    if (!scene) return;

    scene.traverse(function (obj) {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(function (m) { m.dispose(); });
        else obj.material.dispose();
      }
    });
    while (scene.children.length > 0) scene.remove(scene.children[0]);
    if (renderer && renderer.renderLists) renderer.renderLists.dispose();
    if (controls) controls.dispose();
    if (MV._noteUniforms) MV._noteUniforms.length = 0;

    notePool = null;
    ballSystem = null;
    cameraCtrl = null;
    scene = null;
    console.log('[scene] Disposal complete.');
  };

  MV.initScene = function (scoreCanvas, tracks) {
    console.log('[scene] Initializing v6.0');
    if (scene) MV.disposeScene();

    scoreW = scoreCanvas.width;
    scoreH = scoreCanvas.height;
    planeW = scoreW / PIXELS_PER_UNIT;
    planeH = scoreH / PIXELS_PER_UNIT;

    // ── Renderer (reuse if exists) ──
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setClearColor(0x080810);
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      document.body.appendChild(renderer.domElement);
    }
    renderer.setSize(innerWidth, innerHeight);

    // ── Scene + fog ──
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080810, 0.012);

    // ── Camera ──
    camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.5, 5000);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    // ── Score surface ──
    var tex = new THREE.CanvasTexture(scoreCanvas);
    tex.generateMipmaps = true;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.encoding = THREE.sRGBEncoding;
    var planeMat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x111122, emissiveIntensity: 0.3 });
    var planeMesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), planeMat);
    planeMesh.rotation.x = -Math.PI / 2;
    scene.add(planeMesh);

    // ── Lighting (minimal) ──
    scene.add(new THREE.HemisphereLight(0x334466, 0x111122, 0.8));
    var keyLight = new THREE.DirectionalLight(0xffeedd, 0.6);
    keyLight.position.set(15, 40, 20);
    scene.add(keyLight);

    // ── Calculate world coords for all notes ──
    for (var t = 0; t < tracks.length; t++) {
      for (var ni = 0; ni < tracks[t].notes.length; ni++) {
        tracks[t].notes[ni].calculateWorldCoords(cx, cz);
      }
    }

    // ════════════════════════════════════════
    //  NOTE POOL — precomputed InstancedMesh
    // ════════════════════════════════════════
    var POOL_SIZE = MV.NotePool.POOL_SIZE;
    var jewelGeom = new THREE.SphereGeometry(0.025, 6, 4);
    var jewelMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    jewelMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = { value: 0 };
      MV._noteUniforms = [shader.uniforms];
      shader.vertexShader = 'attribute float startTime;\nuniform float uTime;\nvarying float vDt;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' +
        'vDt = uTime - startTime;\n' +
        'if (vDt < -0.05) { transformed *= 0.0; }\n' +
        'else if (vDt >= 0.0) { transformed *= 1.0 + 0.8 * exp(-vDt * 5.0); }\n'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\nvarying float vDt;\n'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        'if (vDt < -0.05) discard;\n' +
        'float flare = 3.0 * exp(-max(0.0, vDt) * 6.0);\n' +
        'float sustain = 0.6 * exp(-max(0.0, vDt) * 0.12);\n' +
        'float glow = sustain + flare;\n' +
        'vec3 col = vec3(1.0);\n' +
        '#ifdef USE_INSTANCING_COLOR\n  col = vInstanceColor.rgb;\n#endif\n' +
        'gl_FragColor = vec4(col * glow, 1.0);\n'
      );
    };

    var noteMesh = new THREE.InstancedMesh(jewelGeom, jewelMat, POOL_SIZE);
    noteMesh.count = 0;
    // Explicitly allocate instanceColor buffer to avoid lazy allocation at size 0
    noteMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(POOL_SIZE * 3), 3);
    noteMesh.geometry.setAttribute('startTime',
      new THREE.InstancedBufferAttribute(new Float32Array(POOL_SIZE), 1));
    scene.add(noteMesh);

    notePool = new MV.NotePool(tracks, COLORS);
    notePool.setMesh(noteMesh);

    // ════════════════════════════════════════
    //  BALL SYSTEM — precomputed arcs
    // ════════════════════════════════════════
    var BALLS_PER_TRACK = MV.BallSystem.BALLS_PER_TRACK;
    var totalBallSlots = tracks.length * BALLS_PER_TRACK;
    var ballGeom = new THREE.SphereGeometry(0.03, 8, 6);
    var ballMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    ballMat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
        'vec3 bCol = outgoingLight;\n' +
        '#ifdef USE_INSTANCING_COLOR\n  bCol *= vInstanceColor.rgb;\n#endif\n' +
        'gl_FragColor = vec4(bCol * 2.0, 1.0);\n'
      );
    };

    var ballMesh = new THREE.InstancedMesh(ballGeom, ballMat, totalBallSlots);
    // Explicitly allocate instanceColor buffer
    ballMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(totalBallSlots * 3), 3);
    scene.add(ballMesh);

    ballSystem = new MV.BallSystem(tracks, cx, cz, COLORS);
    ballSystem.setMesh(ballMesh);

    // ════════════════════════════════════════
    //  CAMERA CONTROLLER — precomputed focus
    // ════════════════════════════════════════
    cameraCtrl = new MV.CameraController(ballSystem.getTracks(), cx, cz, scoreW, scoreH);
    cameraCtrl.setCamera(camera, controls);

    MV.resetCamera();
    ready = true;
  };

  // ── Per-frame update: delegate everything ──
  MV.updateScene = function (currentTime, totalDuration, isPlaying) {
    if (!ready || !renderer) return;

    notePool.setShaderTime(currentTime);
    notePool.update(currentTime);
    ballSystem.update(currentTime);
    cameraCtrl.update(currentTime, totalDuration, isPlaying);

    controls.update();
    renderer.render(scene, camera);
  };

  MV.resetCamera = function () {
    if (!camera) return;
    if (cameraCtrl) cameraCtrl.reset(cx, ballSystem ? ballSystem.getTracks() : []);
    var px = MV.scorePlayableX || 100;
    var targetWorldX = cx(px);
    camera.position.set(targetWorldX - 6, 4, 10);
    if (controls) {
      controls.target.set(targetWorldX, 0, 0);
      controls.update();
    }
  };

  MV.resizeScene = function () {
    if (!camera || !renderer) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  };

  MV.resetNotes = function () {
    if (notePool) notePool.reset();
  };

  MV.markNotePlayed = function () { return undefined; };

  MV.resetNoteCursors = function () {
    if (notePool) notePool.reset();
    if (ballSystem) ballSystem.reset();
    if (cameraCtrl) cameraCtrl.reset(cx, ballSystem ? ballSystem.getTracks() : []);
  };
})();
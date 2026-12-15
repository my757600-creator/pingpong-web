/*
 * AI 카메라: 손 인식 · 얼굴 인식 (MediaPipe Hands / Face Mesh, 브라우저에서 바로 실행 — 영상은 밖으로 나가지 않음)
 *  - 손: 손가락 21개 점 → 손 모양(✋ 손바닥, ✊ 주먹, 👍 엄지 위, 👎 엄지 아래, ✌️ 브이, ☝️ 검지)과 손 위치
 *  - 얼굴: 얼굴 점 468개 → 고개 좌우·위아래 각도, 입 벌림
 * 인식 파일은 jsdelivr CDN 에서 처음 한 번 받아옴 (깃허브 사용량에 포함되지 않음)
 */
(function () {
  'use strict';
  const VER = { hands: '0.4.1675469240', face_mesh: '0.4.1633559619' };
  const base = (pkg) => (window.PP_MP_BASE ? window.PP_MP_BASE + pkg + '/' : `https://cdn.jsdelivr.net/npm/@mediapipe/${pkg}@${VER[pkg]}/`);

  const GESTURES = {
    open: { icon: '✋', name: '손바닥' }, fist: { icon: '✊', name: '주먹' },
    thumb_up: { icon: '👍', name: '엄지 위' }, thumb_down: { icon: '👎', name: '엄지 아래' },
    victory: { icon: '✌️', name: '브이' }, point: { icon: '☝️', name: '검지' }, none: { icon: '…', name: '모름' },
  };

  const state = {
    on: false, mode: null, fps: 0,
    hand: { seen: false, gesture: 'none', x: 50, y: 50 },
    face: { seen: false, yaw: 0, pitch: 0, mouth: 0, dir: 'center', mouthOpen: false },
  };
  let model = null, stream = null, video = null, canvas = null, ctx = null, running = false, raf = 0;
  let neutral = null, calibUntil = 0, listeners = [];
  const loaded = {};

  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.crossOrigin = 'anonymous';
      s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error('인식 파일을 받지 못했어요. 인터넷 연결을 확인해 주세요.')); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }

  /* ---------------- 손 모양 판별 (손가락 점 위치로) ---------------- */
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function classifyHand(L) {
    const W = L[0];
    const ext = (tip, pip) => d(L[tip], W) > d(L[pip], W) * 1.15;      // 끝마디가 가운데 마디보다 손목에서 멀면 폄
    const idx = ext(8, 6), mid = ext(12, 10), ring = ext(16, 14), pinky = ext(20, 18);
    const palm = d(L[0], L[9]);                                          // 손 크기 기준
    const thumbOut = d(L[4], L[5]) > palm * 0.4 && d(L[4], W) > d(L[3], W);   // 엄지 끝이 검지 뿌리에서 멀고, 손목에서 가장 멀면 폄
    const n = [idx, mid, ring, pinky].filter(Boolean).length;
    if (n === 0) {
      if (thumbOut) {
        const dy = (L[4].y - L[2].y) / palm;                             // 화면에서 위쪽이 y 작음
        if (dy < -0.45) return 'thumb_up';
        if (dy > 0.45) return 'thumb_down';
      }
      return 'fist';
    }
    if (n >= 4) return 'open';
    if (idx && mid && !ring && !pinky) return 'victory';
    if (idx && !mid && !ring && !pinky) return 'point';
    if (n === 3 && thumbOut) return 'open';
    return 'none';
  }

  /* ---------------- 얼굴 방향 (얼굴 점으로 각도 추정) ---------------- */
  function facePose(F) {
    const nose = F[1], lc = F[234], rc = F[454], top = F[10], chin = F[152], ul = F[13], ll = F[14];
    const fw = d(lc, rc), fh = d(top, chin);
    // 좌우: 코가 두 볼 사이 어디에 있는지 (화면 좌우 반전 고려: 사용자 기준 왼쪽 = +)
    const ratio = (nose.x - lc.x) / (rc.x - lc.x);                       // 0.5 이면 정면
    const yaw = (ratio - 0.5) * 120;
    // 위아래: 코가 이마~턱 사이 어디에 있는지
    const vr = (nose.y - top.y) / (chin.y - top.y);
    const pitch = (0.55 - vr) * 140;
    const mouth = d(ul, ll) / fh;
    return { yaw, pitch, mouth };
  }

  function emit() { for (const f of listeners) { try { f(state); } catch (e) {} } }

  function draw(points, connections, color) {
    if (!ctx) return;
    ctx.save();
    ctx.translate(canvas.width, 0); ctx.scale(-1, 1);                    // 거울처럼 보이게
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.fillStyle = '#fff';
    if (connections) for (const [a, b] of connections) {
      ctx.beginPath(); ctx.moveTo(points[a].x * canvas.width, points[a].y * canvas.height);
      ctx.lineTo(points[b].x * canvas.width, points[b].y * canvas.height); ctx.stroke();
    }
    const step = points.length > 100 ? 6 : 1;
    for (let i = 0; i < points.length; i += step) {
      ctx.beginPath(); ctx.arc(points[i].x * canvas.width, points[i].y * canvas.height, points.length > 100 ? 1.5 : 3.5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

  function onHands(r) {
    if (ctx) { ctx.clearRect(0, 0, canvas.width, canvas.height); }
    const L = r.multiHandLandmarks && r.multiHandLandmarks[0];
    if (!L) { state.hand.seen = false; state.hand.gesture = 'none'; emit(); return; }
    state.hand.seen = true;
    state.hand.gesture = classifyHand(L);
    const cx = (L[0].x + L[9].x) / 2, cy = (L[0].y + L[9].y) / 2;
    state.hand.x = Math.round((1 - cx) * 100);                           // 거울 기준: 화면 왼쪽 0 ~ 오른쪽 100
    state.hand.y = Math.round(cy * 100);
    draw(L, HAND_LINKS, '#ff7a1a');
    emit();
  }

  function onFace(r) {
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    const F = r.multiFaceLandmarks && r.multiFaceLandmarks[0];
    if (!F) { state.face.seen = false; state.face.dir = 'center'; emit(); return; }
    const p = facePose(F);
    const now = performance.now();
    if (!neutral || now < calibUntil) {                                  // 처음 1초: 정면 자세를 기준으로 기억
      neutral = neutral ? { yaw: neutral.yaw * 0.8 + p.yaw * 0.2, pitch: neutral.pitch * 0.8 + p.pitch * 0.2 } : { yaw: p.yaw, pitch: p.pitch };
    }
    const f = state.face;
    f.seen = true;
    f.yaw = Math.round(p.yaw - neutral.yaw);                             // 사용자가 자기 왼쪽으로 돌리면 + (원본 영상에선 코가 화면 오른쪽으로 감)
    f.pitch = Math.round(p.pitch - neutral.pitch);                       // 고개 들면 +
    f.mouth = Math.round(p.mouth * 100);
    f.mouthOpen = p.mouth > 0.09;
    f.dir = Math.abs(f.yaw) >= Math.abs(f.pitch) * 1.1
      ? (f.yaw > 14 ? 'left' : f.yaw < -14 ? 'right' : 'center')
      : (f.pitch > 10 ? 'up' : f.pitch < -10 ? 'down' : 'center');
    draw(F, null, '#5cb1d6');
    emit();
  }

  async function ensureModel(mode) {
    if (mode === 'hand') {
      await loadScript(base('hands') + 'hands.js');
      const m = new window.Hands({ locateFile: (f) => base('hands') + f });
      m.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      m.onResults(onHands);
      await m.initialize();
      return m;
    }
    await loadScript(base('face_mesh') + 'face_mesh.js');
    const m = new window.FaceMesh({ locateFile: (f) => base('face_mesh') + f });
    m.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    m.onResults(onFace);
    await m.initialize();
    return m;
  }

  const models = {};
  async function start(mode, videoEl, canvasEl) {
    if (state.on && state.mode === mode) return;
    if (state.on) await stop();
    video = videoEl; canvas = canvasEl; ctx = canvas ? canvas.getContext('2d') : null;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('이 브라우저는 카메라를 쓸 수 없어요.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' ? '카메라 사용을 허용해 주세요. (주소창 왼쪽 자물쇠 → 카메라 허용)' : '카메라를 켜지 못했어요: ' + e.message);
    }
    video.srcObject = stream; video.muted = true; video.playsInline = true;
    await video.play();
    if (canvas) { canvas.width = video.videoWidth || 640; canvas.height = video.videoHeight || 480; }
    model = models[mode] || (models[mode] = await ensureModel(mode));
    state.mode = mode; state.on = true; running = true;
    neutral = null; calibUntil = performance.now() + 1000;
    let last = 0, frames = 0, fpsT = performance.now();
    const loop = async () => {
      if (!running) return;
      const now = performance.now();
      if (now - last > 60 && video.readyState >= 2) {                     // 초당 최대 약 15번
        last = now;
        try { await model.send({ image: video }); state.err = ''; } catch (e) { state.err = String(e && e.message || e); }
        frames++;
        if (now - fpsT > 1000) { state.fps = frames; frames = 0; fpsT = now; }
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  async function stop() {
    running = false; cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; state.on = false; state.mode = null;
    state.hand.seen = false; state.face.seen = false;
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    emit();
  }

  function recalibrate() { neutral = null; calibUntil = performance.now() + 1000; }

  window.PPVision = {
    GESTURES, state, start, stop, recalibrate,
    onChange: (f) => listeners.push(f),
    _emit: emit, _classifyHand: classifyHand, _facePose: facePose,
  };
})();

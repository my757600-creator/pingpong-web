/*
 * 핑퐁 공연: 도형 그리기 5가지 + 음악에 맞춰 춤추기 3곡 (바퀴 로봇: 오토카·미니카·드로잉봇·큐브 2개)
 *  - 음악은 이 파일에서 직접 작곡한 곡을 브라우저(Web Audio)로 연주 → 노트북 스피커로 나옴
 *  - 도형은 바퀴 두 개를 서로 다른 속도로 돌리는 "호(arc)" 명령으로 부드럽게 그림
 */
(function () {
  'use strict';
  const P = PingPong.Packets;

  /* 핑퐁 속도값(SPS)과 실제 속도의 관계 (원본 calculateTimeFromSPSSTEPS):
   *   한 걸음 시간 = (1100 - SPS) / 99 ms  →  초당 걸음 = 99000 / (1100 - SPS)
   *   SPS 1000 → 초당 990걸음(최고), SPS 100 → 초당 99걸음(최저). 비례하지 않으므로 꼭 변환해서 씀 */
  const RATE_MAX = 990, RATE_MIN = 99;
  const rateToSps = (r) => Math.round(1100 - 99000 / Math.min(RATE_MAX, Math.max(RATE_MIN, r)));
  const spsToRate = (sps) => 99000 / (1100 - Math.min(1000, Math.max(100, sps)));

  /* =====================================================================
   * 1) 호(arc) 이동 — 두 바퀴를 다른 속도·거리로 동시에 돌려 곡선 주행
   * ===================================================================== */
  // 바퀴 간격의 절반(cm): 제자리 회전 상수(turnK)와 직진 상수(moveK)에서 계산 (오토카 ≈ 5cm)
  PingPong.prototype.halfTrack = function () {
    const k = this.info.moveK || 24.44444, tk = this.info.turnK || 2.14;
    return (tk / k) * 180 / Math.PI;
  };

  /** 반지름 R(cm) 원을 따라 deg 도만큼 dir('left'|'right') 쪽으로 돌며 앞으로 감 */
  PingPong.prototype.robotArc = async function (R, deg, dir, sps = 700) {
    const k = this.info.moveK || 24.44444;
    const hw = this.halfTrack();
    const th = Math.abs(Number(deg) || 0) * Math.PI / 180;
    if (!th) { this._checkStop(); return; }
    const outer = (Number(R) + hw) * th, inner = (Number(R) - hw) * th;
    const so = Math.min(32768, Math.round(outer * k)), si = Math.min(32768, Math.round(Math.abs(inner) * k));
    // 두 바퀴가 동시에 끝나도록 "실제 초당 걸음"을 거리 비율대로 나눈 뒤 SPS로 변환
    // 안쪽 바퀴가 최저 속도(초당 99걸음)보다 느려지지 않도록 바깥 바퀴 속도를 올림
    let rO = spsToRate(sps);
    if (inner !== 0) rO = Math.max(rO, RATE_MIN * outer / Math.abs(inner) * 1.01);
    rO = Math.min(RATE_MAX, rO);
    const rI = rO * Math.abs(inner) / outer;
    const spsO = rateToSps(rO), spsI = inner === 0 ? 0 : rateToSps(rI) * Math.sign(inner);
    const outerW = [spsO, so], innerW = [spsI, si];
    const L = dir === 'right' ? outerW : innerW, Rw = dir === 'right' ? innerW : outerW;
    const a = P.singleByStep(0, 0, -L[0], L[1]), b = P.singleByStep(1, 0, Rw[0], Rw[1]);
    a[12] = 2; b[12] = 2;
    this.sensors[0].motorSpeed = 0; this.sensors[1].motorSpeed = 0;
    return this.send(P.aggregate([a, b], 2, 1), Math.round(so / rO * 1000) + 300);
  };

  /* =====================================================================
   * 2) 도형 그리기 (시작: 로봇 앞쪽이 위를 보는 상태)
   * ===================================================================== */
  const SHAPES = {
    circle: { name: '동그라미', icon: '○' },
    heart: { name: '하트', icon: '♡' },
    s: { name: 'S', icon: 'S' },
    square: { name: '네모', icon: '□' },
    triangle: { name: '세모', icon: '△' },
  };

  PingPong.prototype.drawShape = async function (shape) {
    if (this.count < 2) throw new Error('도형 그리기는 바퀴 로봇(큐브 2개 이상)에서만 돼요');
    const color = { circle: '#00ff00', heart: '#ff0000', s: '#0000ff', square: '#ffff00', triangle: '#ff00ff' }[shape] || '#ffffff';
    await this.led('all', color);
    switch (shape) {
      case 'circle':
        await this.robotArc(10, 360, 'right');
        break;
      case 'square':
        for (let i = 0; i < 4; i++) { await this.robotMove(1, 15); await this.robotRotate('right', 90); }
        break;
      case 'triangle':
        for (let i = 0; i < 3; i++) { await this.robotMove(1, 18); await this.robotRotate('right', 120); }
        break;
      case 'heart': { // 아래 꼭짓점에서 출발: 왼쪽 위로 → 왼쪽 반원 → 오른쪽 반원 → 꼭짓점으로
        const Ls = 16, r = 8;
        await this.robotRotate('left', 45);
        await this.robotMove(1, Ls);
        await this.robotArc(r, 180, 'right');
        await this.robotRotate('left', 90);
        await this.robotArc(r, 180, 'right');
        await this.robotMove(1, Ls);
        await this.robotRotate('right', 135);
        break;
      }
      case 's': // 위에서 시작해 왼쪽으로 반원, 오른쪽으로 반원
        await this.robotRotate('left', 90);
        await this.robotArc(7, 180, 'left');
        await this.robotArc(7, 180, 'right');
        await this.robotRotate('right', 90);
        break;
    }
    await this.stopMotors('all');
    for (let i = 0; i < 2; i++) { await this.led('all', '#ffffff'); await this.led('all', color); }
  };

  /* =====================================================================
   * 3) 음악 (직접 작곡, Web Audio 합성)
   *    마디 = 8분음표 8칸. '-' 쉼, '_' 앞 음 이어서
   * ===================================================================== */
  const SONGS = {
    disco: {
      name: '통통 디스코', desc: '신나는 디스코 · 118 BPM', bpm: 118, wave: 'square', color: '#ff7a1a',
      chords: ['C', 'Am', 'F', 'G'],
      melody: [
        'E5 - G5 - C6 - G5 E5', 'A5 - E5 - C5 - E5 A5', 'F5 - A5 - C6 - A5 F5', 'G5 - B5 - D6 - B5 G5',
        'C6 _ B5 A5 G5 - E5 -', 'A5 _ G5 E5 C5 - E5 -', 'F5 - E5 - D5 - C5 -', 'D5 - G5 - B4 - D5 -',
      ],
      drums: 'disco',
      dance: ['F F B B', 'w w w w', 'L L R R', 'F B F B', 'X X X X', 'S w S w', 'R R L L', 'F F B S'],
    },
    march: {
      name: '로봇 행진곡', desc: '씩씩한 행진 · 104 BPM', bpm: 104, wave: 'triangle', color: '#2f9e44',
      chords: ['Am', 'F', 'C', 'G'],
      melody: [
        'A4 - A4 B4 C5 - A4 -', 'F5 - E5 - C5 - A4 -', 'G4 - C5 - E5 - G5 -', 'G5 _ F5 E5 D5 - B4 -',
        'A4 C5 E5 A5 E5 - C5 -', 'F5 _ _ E5 D5 - C5 -', 'E5 - G5 - C6 - G5 -', 'B5 _ A5 G5 D5 - - -',
      ],
      drums: 'march',
      dance: ['F F F S', 'L L L L', 'F F F S', 'R R R R', 'B B B S', 'w w F F', 'X X S S', 'B B F S'],
    },
    run: {
      name: '반짝 질주', desc: '빠르고 경쾌하게 · 136 BPM', bpm: 136, wave: 'sawtooth', color: '#7048e8',
      chords: ['F', 'G', 'Em', 'Am'],
      melody: [
        'C5 F5 A5 F5 C6 A5 F5 A5', 'D5 G5 B5 G5 D6 B5 G5 B5', 'E5 G5 B5 G5 E5 G5 B5 E6', 'A5 _ _ G5 E5 _ C5 -',
        'F5 - F5 G5 A5 - C6 -', 'B5 - A5 G5 D5 - G5 -', 'E5 G5 E5 G5 B5 - E6 -', 'A5 - E5 - A4 - - -',
      ],
      drums: 'rock',
      dance: ['X X X X', 'F B F B', 'w w w w', 'L R L R', 'F F B B', 'X X R R', 'w S w S', 'L L L S'],
    },
  };
  const CHORD_ROOT = { C: 'C3', Am: 'A2', F: 'F2', G: 'G2', Em: 'E2' };
  const CHORD_FIFTH = { C: 'G2', Am: 'E2', F: 'C3', G: 'D3', Em: 'B2' };

  const NOTE_IDX = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  function freq(n) {
    const m = /^([A-G]#?)(\d)$/.exec(n);
    if (!m) return 0;
    return 440 * Math.pow(2, ((Number(m[2]) + 1) * 12 + NOTE_IDX[m[1]] - 69) / 12);
  }

  let actx = null, master = null, noiseBuf = null;
  let live = []; // 예약된 소리들 (정지할 때 한꺼번에 끔)
  const track = (n) => { live.push(n); return n; };
  let stopMusic = function () { for (const n of live) { try { n.stop(0); } catch (e) {} } live = []; };
  function audio() {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = 0.5; master.connect(actx.destination);
      noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }

  function tone(t, f, dur, wave, vol) {
    if (!f) return;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = wave; o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.setValueAtTime(vol, t + Math.max(0.02, dur - 0.05));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
    return track(o);
  }
  function kick(t) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.22); track(o);
  }
  function noise(t, dur, f, type, vol) {
    const s = actx.createBufferSource(), fl = actx.createBiquadFilter(), g = actx.createGain();
    s.buffer = noiseBuf; fl.type = type; fl.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.02); track(s);
  }
  const hat = (t) => noise(t, 0.05, 8000, 'highpass', 0.25);
  const snare = (t) => noise(t, 0.14, 1800, 'bandpass', 0.6);

  /** 곡 전체를 t0 에 시작하도록 예약. 반환: 곡 길이(초) */
  function scheduleSong(song, t0, bars) {
    const beat = 60 / song.bpm, e8 = beat / 2;
    for (let bar = 0; bar < bars; bar++) {
      const tb = t0 + bar * 4 * beat;
      const isLast = bar === bars - 1;
      // 멜로디 (8분음표 8칸)
      const toks = song.melody[bar % song.melody.length].split(/\s+/);
      for (let i = 0; i < 8; i++) {
        const n = toks[i];
        if (!n || n === '-' || n === '_') continue;
        let len = 1; while (toks[i + len] === '_') len++;
        tone(tb + i * e8, freq(n), len * e8 * 0.95, song.wave, song.wave === 'sawtooth' ? 0.07 : 0.11);
      }
      // 베이스 + 화음
      const ch = song.chords[bar % song.chords.length];
      const root = freq(CHORD_ROOT[ch]), fifth = freq(CHORD_FIFTH[ch]);
      for (let b = 0; b < 4; b++) {
        const f = song.drums === 'march' ? (b % 2 ? fifth : root) : (b === 2 ? fifth : root);
        tone(tb + b * beat, f, beat * 0.85, 'triangle', 0.22);
        if (song.drums === 'disco') tone(tb + b * beat + e8, f * 2, e8 * 0.8, 'triangle', 0.12);
      }
      // 드럼
      for (let b = 0; b < 4; b++) {
        const t = tb + b * beat;
        if (song.drums === 'disco') { kick(t); hat(t + e8); if (b % 2) snare(t); }
        else if (song.drums === 'march') { if (b % 2 === 0) kick(t); else snare(t); hat(t); hat(t + e8); }
        else { if (b === 0 || b === 2) kick(t); if (b % 2) snare(t); hat(t); hat(t + e8); }
      }
      if (isLast) { kick(tb + 4 * beat); noise(tb + 4 * beat, 1.2, 6000, 'highpass', 0.35); tone(tb + 4 * beat, root * 2, 1.2, song.wave, 0.1); }
    }
    return bars * 4 * beat + 1.2;
  }

  /* =====================================================================
   * 4) 춤추기 — 음악 박자에 맞춰 바퀴·LED·매트릭스 움직임
   * ===================================================================== */
  const MOVE = { F: [55, 55], B: [-55, -55], L: [-70, 70], R: [70, -70], X: [100, -100], S: [0, 0] };
  const RAINBOW = ['#ff0000', '#ff7f00', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#8b00ff', '#ff00ff'];
  const FACES = ['하트', '웃음', '위', '하트', '웃음', '왼쪽', '오른쪽', '모두 켜기'];

  function matrixBytes(cube, bits) {
    // PingPong.matrix 와 같은 변환을 바로 보내기용으로
    const st = new Uint8Array(8);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) st[(i + 1) % 8] += Number(bits[j + 8 * (7 - i)]) * Math.pow(2, 7 - j);
    return P.matrixPicture(0xe2, cube, st);
  }

  PingPong.prototype._fireWheels = function (l, r) {
    l = Math.round(l); r = Math.round(r);
    if (this._dw && this._dw[0] === l && this._dw[1] === r) return;
    this._dw = [l, r];
    this.sensors[0].motorSpeed = -l; this.sensors[1].motorSpeed = r;
    this._write(P.aggregate([P.continuous(0, 0, -l), P.continuous(1, 0, r)], 2, 0));
  };
  PingPong.prototype._fireLED = function (hexc) {
    const h = hexc.replace('#', '');
    const r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
    for (let c = 0; c < Math.min(2, this.count); c++) this._write(P.colorLED(c, r, g, b));
  };

  /**
   * @param {string} id   곡 이름 (disco | march | run)
   * @param {object} o    o.sync: 시계 10초 단위에 맞춰 시작(여러 대 동시), o.onCount(sec)
   */
  PingPong.prototype.dance = async function (id, o = {}) {
    if (APP_SONGS[id]) {
      if (this.count < 2) throw new Error('춤추기는 바퀴 로봇(큐브 2개 이상)에서만 돼요');
      if (!this.connected) throw new Error('먼저 핑퐁로봇을 연결해 주세요');
      audio();
      return this.danceApp(id, o);
    }
    const song = SONGS[id];
    if (!song) throw new Error('없는 곡이에요');
    if (this.count < 2) throw new Error('춤추기는 바퀴 로봇(큐브 2개 이상)에서만 돼요');
    if (!this.connected) throw new Error('먼저 핑퐁로봇을 연결해 주세요');
    const ctx = audio();
    const bars = song.dance.length * 2; // 16마디
    const beatMs = 60000 / song.bpm;

    // 시작 시각 정하기 (같이 시작: 다음 10초 정각, 최소 3초 뒤)
    let startWall = Date.now() + 800;
    if (o.sync) { startWall = Math.ceil((Date.now() + 3000) / 10000) * 10000; }
    while (Date.now() < startWall - 1000) {
      this._checkStop();
      o.onCount && o.onCount(Math.ceil((startWall - Date.now()) / 1000));
      await this._sleep(200);
    }
    const t0 = ctx.currentTime + (startWall - Date.now()) / 1000;
    const perf0 = performance.now() + (startWall - Date.now());
    stopMusic();
    const total = scheduleSong(song, t0, bars);
    this._dw = null;
    const waitUntil = async (ms) => {
      while (performance.now() < perf0 + ms) {
        if (this.stopped || !this.connected) { stopMusic(); throw new PingPong.StopError(); }
        await this._sleep(Math.min(15, Math.max(1, perf0 + ms - performance.now())));
      }
    };

    try {
      for (let bar = 0; bar < bars; bar++) {
        const moves = song.dance[bar % song.dance.length].split(/\s+/);
        const face = window.PP_PRESETS ? window.PP_PRESETS[FACES[bar % FACES.length]] : null;
        for (let b = 0; b < 4; b++) {
          const at = (bar * 4 + b) * beatMs;
          await waitUntil(at);
          const m = moves[b] || 'S';
          if (m === 'w') {
            this._fireWheels(...MOVE.L);
            setTimeout(() => { if (!this.stopped && this.connected) this._fireWheels(...MOVE.R); }, beatMs / 2);
          } else this._fireWheels(...(MOVE[m] || MOVE.S));
          if (bar === 0 && b === 0) { this._fireLED(song.color); if (face) for (let c = 0; c < Math.min(2, this.count); c++) this._write(matrixBytes(c, face)); } // LED·매트릭스는 처음 한 번만 (모터 우선)
        }
      }
      await waitUntil(bars * 4 * beatMs);
      this._fireWheels(0, 0);
      this._fireLED(song.color);
      await waitUntil(total * 1000);
    } finally {
      this._dw = null;
    }
  };

  // 핑퐁앱 군무곡: 녹음 파일에서 측정한 박자(첫 소리 기준 초), 마디별 세기(0 조용 ~ 2 신남)
  const APP_SONGS = {
    rockstar: { hits: [3.715,4.284,4.981,5.143,5.282,5.422,5.561,5.712,6.269,6.699,7.268,7.558,7.697,7.976,8.266,8.556,8.986,9.543,9.845,9.996,10.252,10.565,10.844,11.273,11.842,12.132,12.55,12.829,13.119,13.409,13.851,14.129,14.269,14.42,14.559,14.698,14.837,15.406,15.836,16.416,16.695,16.846,17.125,17.415,17.694,18.123,18.692,18.982,19.377,19.69,19.981,20.41,20.968,21.269,21.687,21.978,22.256,22.546,22.848,22.988,23.359,23.603,23.847,24.102,24.334,24.543,48.414,48.715,48.855,48.994,49.133,49.691,50.004,50.561],
      name: 'Rock Star PingPong', ko: '록스타 핑퐁', color: '#f59f00', bpm: 103.4, fileSec: 54.7, end: 51.19,
      levels: [1, 0, 1, 2, 2, 2, 1, 2, 2, 2, 0, 0, 1, 1, 0, 0, 0, 2, 2, 1, 0, 1],
      beats: [0.07,0.697,1.324,1.927,2.531,3.135,3.762,4.342,5.016,5.596,6.177,6.757,7.338,8.011,8.591,9.172,9.729,10.31,10.89,11.471,12.028,12.585,13.166,13.746,14.303,14.884,15.441,16.022,16.579,17.16,17.74,18.321,18.878,19.435,20.016,20.596,21.153,21.734,22.314,22.872,23.406,23.986,24.567,25.17,25.751,26.331,26.912,27.492,28.073,28.653,29.234,29.814,30.395,30.975,31.556,32.136,32.74,33.344,33.948,34.528,35.109,35.689,36.27,36.85,37.431,38.011,38.592,39.172,39.753,40.333,40.914,41.471,42.051,42.632,43.236,43.816,44.42,45.0,45.604,46.208,46.788,47.392,47.996,48.599,49.18,49.737,50.318,50.898] },
    bbanggoo: { name: 'BbanggooPingPong', ko: '빵구 핑퐁', color: '#fcc419', bpm: 136.0, fileSec: 19.8, end: 17.01,
      levels: [0, 1, 2, 0, 2, 1, 2, 1, 2, 0],
      beats: [0.081,0.522,0.964,1.405,1.869,2.31,2.752,3.193,3.634,4.075,4.516,4.957,5.422,5.863,6.304,6.745,7.187,7.628,8.069,8.533,8.975,9.416,9.857,10.298,10.739,11.18,11.622,12.086,12.527,12.968,13.41,13.851,14.292,14.733,15.174,15.615,16.057,16.498] },
    pongpingpong: { name: 'PongPingPong', ko: '퐁핑퐁', color: '#ff8787', bpm: 117.5, fileSec: 22.8, end: 18.12,
      levels: [2, 2, 1, 0, 2, 1, 1, 0, 0],
      beats: [0.36,0.871,1.358,1.869,2.357,2.844,3.355,3.866,4.354,4.841,5.352,5.84,6.351,6.838,7.349,7.86,8.348,8.858,9.369,9.857,10.344,10.855,11.343,11.854,12.341,12.852,13.363,13.851,14.362,14.849,15.36,15.848,16.358,16.869,17.38,17.891] },
  };

  /* ---------- 음악 파일 보관 (이 노트북 브라우저 안에만 저장, 인터넷에 올리지 않음) ---------- */
  const DBN = 'pingpong-web-music';
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function dbGet(k) {
    try { const db = await idb(); return await new Promise(r => { const q = db.transaction('songs').objectStore('songs').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); }
    catch (e) { return null; }
  }
  async function dbPut(k, v) {
    const db = await idb();
    return new Promise((r, j) => { const t = db.transaction('songs', 'readwrite'); t.objectStore('songs').put(v, k); t.oncomplete = () => r(); t.onerror = () => j(t.error); });
  }
  async function dbDel(k) {
    const db = await idb();
    return new Promise(r => { const t = db.transaction('songs', 'readwrite'); t.objectStore('songs').delete(k); t.oncomplete = () => r(); });
  }

  // 파일을 읽어 길이와 "첫 소리" 위치를 찾음 (녹음 앞부분 무음이 달라도 박자가 맞도록)
  async function analyzeFile(file) {
    const ab = await audio().decodeAudioData((await file.arrayBuffer()).slice(0));
    const ch = ab.getChannelData(0), sr = ab.sampleRate, win = Math.round(sr * 0.0116);
    const rms = [];
    for (let i = 0; i + win <= ch.length; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += ch[j] * ch[j]; rms.push(Math.sqrt(s / win)); }
    const sm = rms.map((_, i) => { let s = 0, n = 0; for (let k = i - 2; k <= i + 2; k++) if (k >= 0 && k < rms.length) { s += rms[k]; n++; } return s / n; });
    const mx = Math.max(...sm);
    const idx = sm.findIndex(v => v > mx * 0.05);
    return { duration: ab.duration, onset: Math.max(0, idx) * win / sr };
  }
  async function saveMusic(id, file) {
    const a = await analyzeFile(file);
    await dbPut(id, { blob: file, name: file.name, type: file.type, onset: a.onset, duration: a.duration });
    return a;
  }
  /** 여러 파일을 한꺼번에: 이름(rock/bbang/pong)이나 길이로 어느 곡인지 알아서 맞춤 */
  async function addMusicFiles(files) {
    const done = [], fail = [], used = new Set();
    for (const f of files) {
      if (await isBundle(f)) { try { done.push(...await importBundle(f)); } catch (e) { fail.push(f.name); } continue; }
      let a;
      try { a = await analyzeFile(f); } catch (e) { fail.push(f.name); continue; }
      const n = f.name.toLowerCase();
      let id = /rock/.test(n) ? 'rockstar' : /bbang|빵구/.test(n) ? 'bbanggoo' : /pongping|퐁핑/.test(n) ? 'pongpingpong' : null;
      if (!id) {
        let best = null, bd = 1e9;
        for (const [k, v] of Object.entries(APP_SONGS)) { if (used.has(k)) continue; const dd = Math.abs(v.fileSec - a.duration); if (dd < bd) { bd = dd; best = k; } }
        if (best && bd < 6) id = best;
      }
      if (!id) { fail.push(f.name); continue; }
      used.add(id);
      await dbPut(id, { blob: f, name: f.name, type: f.type, onset: a.onset, duration: a.duration });
      done.push(APP_SONGS[id].ko);
    }
    return { done, fail };
  }

  /* ---------- 음악 묶음 파일 (.ppmusic): 3곡을 파일 하나로 → 패들렛 등으로 학생에게 나눠주기 ----------
   * 형식: "PPMUSIC1"(8바이트) + JSON 길이(uint32 LE) + JSON {songs:[{id,name,type,size}]} + 파일 내용 차례로 */
  const MAGIC = 'PPMUSIC1';
  async function isBundle(file) {
    if (/\.ppmusic$/i.test(file.name)) return true;
    const h = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    return String.fromCharCode(...h) === MAGIC;
  }
  async function importBundle(file) {
    const buf = await file.arrayBuffer();
    const dv = new DataView(buf);
    if (String.fromCharCode(...new Uint8Array(buf, 0, 8)) !== MAGIC) throw new Error('핑퐁 음악 묶음 파일이 아니에요');
    const jl = dv.getUint32(8, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, jl)));
    let at = 12 + jl;
    const done = [];
    for (const sg of meta.songs) {
      const blob = new Blob([buf.slice(at, at + sg.size)], { type: sg.type || 'audio/mp4' });
      at += sg.size;
      if (!APP_SONGS[sg.id]) continue;
      await saveMusic(sg.id, new File([blob], sg.name || sg.id + '.m4a', { type: blob.type }));
      done.push(APP_SONGS[sg.id].ko);
    }
    return done;
  }
  async function exportBundle() {
    const parts = [], songs = [];
    for (const id of Object.keys(APP_SONGS)) {
      const r = await dbGet(id);
      if (!r) continue;
      parts.push(r.blob); songs.push({ id, name: r.name, type: r.type || r.blob.type, size: r.blob.size });
    }
    if (!songs.length) throw new Error('먼저 음악 파일을 넣어 주세요');
    const js = new TextEncoder().encode(JSON.stringify({ songs }));
    const head = new Uint8Array(12); head.set(new TextEncoder().encode(MAGIC)); new DataView(head.buffer).setUint32(8, js.length, true);
    return new Blob([head, js, ...parts], { type: 'application/octet-stream' });
  }

  /* ---------- 수업 링크로 음악 자동 받기 ----------
   * music/dance.bin 은 잠긴(암호화된) 음악 묶음. 열쇠는 선생님이 나눠주는 수업 링크(#k=...)에만 있음.
   * 링크로 한 번 들어오면 열쇠를 이 노트북에 기억 → 군무 버튼을 누르면 음악을 받아 바로 재생 */
  const KEY_LS = 'pingpong-web-classkey';
  function readKeyFromURL() {
    const m = /[#&]k=([A-Za-z0-9_-]{20,})/.exec(location.hash);
    if (!m) return;
    try { localStorage.setItem(KEY_LS, m[1]); } catch (e) {}
    history.replaceState(null, '', location.pathname + location.search);
  }
  readKeyFromURL();
  const classKey = () => { try { return localStorage.getItem(KEY_LS) || ''; } catch (e) { return ''; } };
  async function loadClassMusic() {
    const k = classKey();
    if (!k) return false;
    const res = await fetch('music/dance.bin', { cache: 'force-cache' });
    if (!res.ok) throw new Error('음악을 받지 못했어요');
    const all = new Uint8Array(await res.arrayBuffer());
    const raw = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12));
    await importBundle(new File([plain], 'class.ppmusic'));
    return true;
  }
  let classLoading = null;
  function ensureClassMusic() {
    if (!classLoading) classLoading = loadClassMusic().catch(() => { classLoading = null; return false; });
    return classLoading;
  }

  /* ---------- 군무 안무 (v2) ----------
   * 모든 동작을 "정확한 바퀴 스텝 수" 명령으로 → 오토카가 차지하는 공간이 30cm를 넘지 않음
   *   제자리 회전(S/T/K/Z), 3cm 찌르기 후 제자리(J), 반지름 7cm 원(정방향 → 같은 원을 되감기)
   * 각 동작의 속도 = 남은 박자 시간 안에 끝나도록 계산 → 음악이 빠르면 빠르게, 느리면 느리게 */
  /* ---------- 군무 안무 (v3: 반짝 질주처럼 박자 내내 쉬지 않고 움직이기) ----------
   * 한 박자 = 한 동작, 다음 박자까지 계속 움직임 (연속 회전 방식)
   *   X 오른쪽 빠른 회전, Y 왼쪽 빠른 회전, L/R 꺾기 회전, F/B 앞·뒤(항상 짝으로 → 제자리), w 흔들기(반 박자씩)
   * 앞뒤 이동 속도는 한 박자에 약 10cm가 되도록 박자 길이로 계산 → 빠른 곡일수록 빠름, 공간은 30cm 안 */
  const BARS = {
    p1: ['X', 'X', 'Y', 'Y'], p2: ['F', 'B', 'F', 'B'], p3: ['w', 'w', 'w', 'w'], p4: ['L', 'R', 'L', 'R'],
    p5: ['X', 'Y', 'F', 'B'], p6: ['R', 'R', 'L', 'L'], p7: ['w', 'X', 'w', 'Y'], p8: ['X', 'X', 'X', 'X'],
  };
  const CHOREO = {
    // 51초: 인트로 → 신나는 부분 → 쉼 → 느린 부분(원 돌기·되감기) → 고조 → 피날레
    rockstar: [BARS.p4, BARS.p3, BARS.p1, BARS.p2, BARS.p5, BARS.p4, BARS.p7, BARS.p6, BARS.p2, BARS.p8,
      ['S', 'w', 'S', 'w'], 'CF', 'CB', 'CF', 'CB', 'CF', 'CB', 'CF', 'CB',
      BARS.p5, BARS.p1, ['X', 'X', 'X', 'FIN']],
    bbanggoo: [BARS.p3, BARS.p1, BARS.p2, BARS.p5, BARS.p4, BARS.p7, BARS.p2, BARS.p6, BARS.p8, ['X', 'FIN']],
    pongpingpong: [BARS.p4, BARS.p1, BARS.p2, BARS.p7, BARS.p5, BARS.p3, BARS.p6, BARS.p2, ['X', 'X', 'Y', 'FIN']],
  };
  const PALETTE = {
    rockstar: ['#ff0000', '#ff7f00', '#ffff00', '#ff00ff', '#ff3300', '#ffcc00'],
    bbanggoo: ['#ffff00', '#00ffff', '#ff00ff', '#00ff00', '#ffaa00', '#0066ff'],
    pongpingpong: ['#ff3399', '#8b00ff', '#00ffff', '#ff66cc', '#3366ff', '#ff0000'],
  };
  const row = (...r) => r.join('');
  const MX = {
    full: '1'.repeat(64),
    x: row('10000001', '01000010', '00100100', '00011000', '00011000', '00100100', '01000010', '10000001'),
    box: row('11111111', '10000001', '10111101', '10100101', '10100101', '10111101', '10000001', '11111111'),
    dot: row('00000000', '00000000', '00011000', '00111100', '00111100', '00011000', '00000000', '00000000'),
    star: row('00011000', '00011000', '11111111', '01111110', '00111100', '01100110', '11000011', '00000000'),
    ring: row('00111100', '01000010', '10000001', '10000001', '10000001', '10000001', '01000010', '00111100'),
    right: row('00010000', '00011000', '11111100', '11111110', '11111110', '11111100', '00011000', '00010000'),
    left: row('00001000', '00011000', '00111111', '01111111', '01111111', '00111111', '00011000', '00001000'),
  };
  const BAR_FACES = ['star', 'x', 'box', 'right', 'left', 'dot', 'ring', 'x'];

  /* Rock Star 전용: 실제 드럼 소리가 나는 순간마다 동작을 바꿈 (곡 빠르기가 바뀌어도 그대로 따라감)
   *   0~3.7초 인트로(드럼 없음) 천천히 좌우 훑기 → 4~23초 드럼마다 빠른 동작 → 23~25초 드럼 필인 스냅
   *   25~42초 드럼 없는 느린 부분: 원 돌기·되감기 → 42~47초 점점 빨라지는 회전 → 잠깐 멈춤 → 48~51초 피날레 */
  function buildRock(song, info, hw) {
    const CMPS = 9.9 / (info.moveK || 24.44444);
    const ev = [], H = song.hits;
    const heart = window.PP_PRESETS ? window.PP_PRESETS['하트'] : MX.ring;
    const W = (t, l, r) => ev.push({ t, w: [l, r] });
    // 드럼 구간의 소리 순간을 묶기: 0.26초보다 가까운 소리(드럼 롤)는 하나로 → 롤은 빠른 회전
    const group = (a, b) => {
      const src = H.filter(x => x >= a && x < b), out = [];
      for (const x of src) {
        const last = out[out.length - 1];
        if (last && x - last.t < 0.26) last.n++; else out.push({ t: x, n: 1 });
      }
      return out;
    };
    ev.push({ t: 0, led: [song.color, song.color], face: [MX.star, MX.star] });
    // 인트로: 천천히 왼쪽·오른쪽 훑기
    W(0, -35, 35); W(1.85, 35, -35); W(3.6, 0, 0);
    // 드럼 구간: 소리마다 동작 (앞뒤는 항상 짝, 거리 약 9cm)
    const seq = ['X', 'Y', 'F', 'B', 'R', 'L', 'w', 'F', 'B', 'X', 'Y', 'w'];
    let k = 0, fbPending = null;
    const drum = (a, b, endT) => {
      const g = group(a, b);
      for (let i = 0; i < g.length; i++) {
        const t = g[i].t, next = i + 1 < g.length ? g[i + 1].t : endT, gap = Math.max(0.12, next - t);
        let m = g[i].n >= 3 ? 'X' : seq[k++ % seq.length];
        if (fbPending && m !== 'B') m = 'B';               // 앞으로 갔으면 다음은 꼭 뒤로
        const fb = Math.min(100, Math.max(25, Math.round(9 / gap / CMPS)));
        switch (m) {
          case 'X': W(t, 100, -100); break;
          case 'Y': W(t, -100, 100); break;
          case 'R': W(t, 100, -100); break;
          case 'L': W(t, -100, 100); break;
          case 'F': W(t, fb, fb); fbPending = { d: 9 }; break;
          case 'B': W(t, -fb, -fb); fbPending = null; break;
          case 'w': W(t, -100, 100); W(t + gap / 2, 100, -100); break;
        }
      }
      if (fbPending) { const t = endT; W(t, -60, -60); W(t + 9 / (60 * CMPS), 0, 0); fbPending = null; }
    };
    drum(3.6, 23.2, 23.3);
    // 필인: 소리마다 좌우 스냅
    group(23.2, 24.7).forEach((h, i) => W(h.t, i % 2 ? -100 : 100, i % 2 ? 100 : -100));
    W(24.75, 0, 0);
    ev.push({ t: 24.75, face: [MX.full, MX.full] });
    // 느린 부분 25.2~41.7초: 반지름 8cm 원 4번 (정방향·되감기 번갈아), 원 한 바퀴 약 4.1초
    {
      const R = 8, ratio = (R - hw) / (R + hw), t0 = 25.2, t1 = 41.7, n = 4, dur = (t1 - t0) / n;
      const outerSp = Math.min(100, Math.round(2 * Math.PI * (R + hw) / dur / CMPS));
      ev.push({ t: t0, face: [heart, heart] });
      for (let i = 0; i < n; i++) { const sg = i % 2 ? -1 : 1; W(t0 + i * dur, sg * outerSp, sg * Math.round(outerSp * ratio)); }
      W(t1, 0, 0);
    }
    // 고조 41.7~46.7초: 점점 빨라지는 회전
    [30, 45, 60, 80, 100].forEach((sp, i) => W(41.7 + i, sp, -sp));
    W(46.7, 0, 0);
    ev.push({ t: 46.7, face: [MX.full, MX.full] });
    // 피날레: 드럼마다 빠른 동작 → 마지막 회전 후 멈춤
    const fin = group(48.3, 51.5);
    fin.forEach((h, i) => { if (i < fin.length - 1) W(h.t, i % 2 ? -100 : 100, i % 2 ? 100 : -100); });
    const lastHit = fin.length ? fin[fin.length - 1].t : 50.5;
    W(lastHit, 100, -100);
    ev.push({ t: song.end - 0.05, stop: 1, face: [heart, heart] });
    ev.sort((a, b) => a.t - b.t);
    return ev;
  }

  function buildChoreo(id, info, hw) {
    if (APP_SONGS[id].hits) return buildRock(APP_SONGS[id], info, hw);
    const song = APP_SONGS[id], B = song.beats, plan = CHOREO[id], pal = PALETTE[id];
    const beatLen = (i) => (B[i + 1] !== undefined ? B[i + 1] - B[i] : 60 / song.bpm);
    const CMPS = 9.9 / (info.moveK || 24.44444);              // 속도 1당 cm/s (연속 회전: 초당 9.9×속도 걸음)
    const ev = [];
    const heart = window.PP_PRESETS ? window.PP_PRESETS['하트'] : MX.ring;
    for (let bar = 0; bar < plan.length; bar++) {
      const i0 = bar * 4;
      if (i0 >= B.length) break;
      const p = plan[bar], nb = Math.min(4, B.length - i0);
      if (p === 'CF' || p === 'CB') {
        // 원: 두 바퀴 속도 비율로 반지름 8cm 원(바깥 바퀴 지름 약 26cm), 한 마디에 한 바퀴. CB는 같은 원을 되감기
        const R = 8, ratio = (R - hw) / (R + hw), sg = p === 'CF' ? 1 : -1;
        let dur = 0; for (let j = 0; j < nb; j++) dur += beatLen(i0 + j);
        const outerSp = Math.min(100, Math.round(2 * Math.PI * (R + hw) / dur / CMPS));
        ev.push({ t: B[i0], w: [sg * outerSp, sg * Math.round(outerSp * ratio)] });
        continue;
      }
      if (bar === 0) ev.push({ t: B[0], face: [MX.star, MX.star] });   // 매트릭스는 시작·끝에만 (모터 명령 우선)
      for (let j = 0; j < nb && j < p.length; j++) {
        const i = i0 + j, bl = beatLen(i), t = B[i], m = p[j];
        const fb = Math.min(100, Math.max(40, Math.round(18 / bl / CMPS)));   // 한 박자에 약 18cm (50cm 안)
        switch (m) {
          case 'X': ev.push({ t, w: [100, -100] }); break;
          case 'Y': ev.push({ t, w: [-100, 100] }); break;
          case 'R': ev.push({ t, w: [100, -100] }); break;
          case 'L': ev.push({ t, w: [-100, 100] }); break;
          case 'F': ev.push({ t, w: [fb, fb] }); break;
          case 'B': ev.push({ t, w: [-fb, -fb] }); break;
          case 'w': ev.push({ t, w: [-100, 100] }); ev.push({ t: t + bl / 2, w: [100, -100] }); break;
          case 'S': ev.push({ t, w: [0, 0] }); break;
          case 'FIN':
            ev.push({ t, w: [100, -100] });
            ev.push({ t: t + bl * 0.9, stop: 1, face: [heart, heart] });
            break;
        }
      }
    }
    ev.push({ t: B[0], led: [song.color, song.color] });           // LED는 시작할 때 한 번만
    const lastT = B[B.length - 1] + beatLen(B.length - 1);
    ev.push({ t: lastT, stop: 1 });
    ev.sort((a, b) => a.t - b.t);
    return ev;
  }

  // 왼쪽·오른쪽 바퀴를 정해진 스텝만큼, dur 초 안에 끝나도록 (둘이 동시에 끝남)
  PingPong.prototype._fireSteps = function (L, R, dur) {
    L = Math.round(L); R = Math.round(R);
    const big = Math.max(Math.abs(L), Math.abs(R));
    if (!big) return 0;
    const t = Math.max(0.08, dur * (dur > 2 ? 0.92 : 0.6));   // 짧은 동작은 박자 앞 60%에 '착!' 끝내고 멈춤 (긴 원은 천천히 이어서)
    const rBig = Math.min(RATE_MAX, Math.max(RATE_MIN, big / t));   // 박자 안에 끝나는 실제 속도 (최고 990걸음/초)
    const tt = big / rBig;                                            // 실제 걸리는 시간
    const sps = (s) => (s === 0 ? 0 : Math.sign(s) * rateToSps(Math.abs(s) / tt));
    const a = P.singleByStep(0, 0, -sps(L), Math.abs(L)), b = P.singleByStep(1, 0, sps(R), Math.abs(R));
    a[12] = 2; b[12] = 2;
    this.sensors[0].motorSpeed = 0; this.sensors[1].motorSpeed = 0;
    this._write(P.aggregate([a, b], 2, 1));
    return tt;
  };
  // 통신이 밀리면 LED·매트릭스는 건너뜀 (바퀴 동작이 늦어지지 않게)
  PingPong.prototype._busy = function () { return (this._qlen || 0) > 2; };
  const bufCache = {};

  PingPong.prototype.danceApp = async function (id, o = {}) {
    const song = APP_SONGS[id];
    const B = song.beats;
    let rec = o.silent ? null : await dbGet(id);
    if (!rec && !o.silent && classKey()) { await ensureClassMusic(); rec = await dbGet(id); }
    if (!rec && !o.silent) this._emit('nomusic', { id, name: song.name });
    const ctx = audio();
    let buf = null;
    if (rec) {
      buf = bufCache[id];
      if (!buf || buf._src !== rec.blob) {
        try { buf = await ctx.decodeAudioData((await rec.blob.arrayBuffer()).slice(0)); buf._src = rec.blob; bufCache[id] = buf; }
        catch (e) { buf = null; }
      }
    }
    // 같이 시작: 다음 10초 정각 (최소 3초 뒤). 아니면 바로 시작
    let startWall = Date.now() + 150;
    if (o.sync) startWall = Math.ceil((Date.now() + 3000) / 10000) * 10000;
    while (Date.now() < startWall - 30) {
      this._checkStop();
      if (startWall - Date.now() > 900) o.onCount && o.onCount(Math.ceil((startWall - Date.now()) / 1000));
      await this._sleep(Math.min(40, Math.max(1, startWall - Date.now() - 30)));
    }
    stopMusic();
    const ctx0 = ctx.currentTime + Math.max(0, (startWall - Date.now()) / 1000) + 0.03;
    let src = null;
    if (buf) {
      src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = 1.6; src.connect(g); g.connect(master);
      src.start(ctx0, rec.onset);
      track(src);
    }
    o.onCount && o.onCount(0);
    const songT = () => ctx.currentTime - ctx0;   // 음악과 같은 시계(오디오 시계)로 박자 맞춤
    const playing = () => !!src && songT() < (buf.duration - rec.onset);

    const ev = buildChoreo(id, this.info, this.halfTrack());
    const lastT = ev.length ? ev[ev.length - 1].t : 0;

    this._dw = null;
    const waitFor = async (t) => {
      while (songT() < t - 0.008) {
        if (this.stopped || !this.connected) { stopMusic(); throw new PingPong.StopError(); }
        await this._sleep(5);
      }
    };
    try {
      for (const e of ev) {
        await waitFor(e.t);
        if (e.stop) this._fireWheels(0, 0);
        if (e.w) this._fireWheels(e.w[0], e.w[1]);
        if (e.led && (!this._busy() || e.stop)) for (let c = 0; c < 2; c++) {
          const h = e.led[c].replace('#', '');
          this._write(P.colorLED(c, parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)));
        }
        if (e.face && (!this._busy() || e.stop)) for (let c = 0; c < 2; c++) this._write(matrixBytes(c, e.face[c]));
      }
      await waitFor(Math.max(song.end, lastT));
      while (playing()) { if (this.stopped) break; await this._sleep(50); }
    } finally {
      this._dw = null;
      if (src) stopMusic();
    }
  };

  window.PPShow = { SHAPES, SONGS, APP_SONGS, unlockAudio: audio, _buildChoreo: buildChoreo, _rate: { rateToSps, spsToRate }, hasMusic: async (id) => !!(await dbGet(id)), classKey, ensureClassMusic, stopMusic: () => stopMusic(), addMusicFiles, saveMusic, exportBundle, musicInfo: dbGet, deleteMusic: dbDel };
})();

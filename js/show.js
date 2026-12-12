/*
 * 핑퐁 공연: 도형 그리기 5가지 + 음악에 맞춰 춤추기 3곡 (바퀴 로봇: 오토카·미니카·드로잉봇·큐브 2개)
 *  - 음악은 이 파일에서 직접 작곡한 곡을 브라우저(Web Audio)로 연주 → 노트북 스피커로 나옴
 *  - 도형은 바퀴 두 개를 서로 다른 속도로 돌리는 "호(arc)" 명령으로 부드럽게 그림
 */
(function () {
  'use strict';
  const P = PingPong.Packets;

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
    const spsO = sps, spsI = Math.round(sps * Math.abs(inner) / outer) * Math.sign(inner);
    const outerW = [spsO, so], innerW = [spsI, si];
    const L = dir === 'right' ? outerW : innerW, Rw = dir === 'right' ? innerW : outerW;
    const a = P.singleByStep(0, 0, -L[0], L[1]), b = P.singleByStep(1, 0, Rw[0], Rw[1]);
    a[12] = 2; b[12] = 2;
    this.sensors[0].motorSpeed = 0; this.sensors[1].motorSpeed = 0;
    return this.send(P.aggregate([a, b], 2, 1), P.timeSPS(spsO, so) + 300);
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
  function stopMusic() { for (const n of live) { try { n.stop(0); } catch (e) {} } live = []; }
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
          this._fireLED(b % 2 ? '#ffffff' : RAINBOW[(bar * 2 + b / 2) % RAINBOW.length]);
          if (b === 0 && face) for (let c = 0; c < Math.min(2, this.count); c++) this._write(matrixBytes(c, face));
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

  window.PPShow = { SHAPES, SONGS, unlockAudio: audio, stopMusic };
})();

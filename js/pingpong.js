/*
 * 핑퐁로봇 웹 드라이버
 * PingPong Scratch 3.0 (v3.5.0, 로보라이즌)의 통신 규칙을 브라우저로 옮긴 것.
 *  - USB 동글(링크보드): Web Serial  (VID 0x1915 / PID 0xC00A, 115200bps, 하드웨어 흐름제어)
 *  - 블루투스: Web Bluetooth (Nordic UART 6e400001…)
 * 패킷 공통: [0..3]=큐브 주소, [4..5]=할당ID, [6]=명령(opcode), [7..8]=패킷 길이(빅엔디언)
 * 그래서 Scratch Link, PingPong Scratch 프로그램, 드라이버 설치가 필요 없음.
 */
(function (global) {
  'use strict';

  const UUID = {
    service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    tx: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
    rx: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  };
  const DONGLE = { usbVendorId: 0x1915, usbProductId: 0xC00A };
  const DEFAULT_DELAY = 128; // 원본과 같은 기본 명령 간격(ms)

  /* 로봇 모델: 큐브 개수, 바퀴 상수(원본 moveRobot/rotateRobot 값) */
  const MODELS = {
    g1: { name: '큐브 1개', count: 1 },
    g2: { name: '큐브 2개', count: 2 },
    g3: { name: '큐브 3개', count: 3 },
    g4: { name: '큐브 4개', count: 4 },
    autocar: { name: '오토카', count: 2, robot: true, moveK: 24.44444, turnK: 2.14 },
    minicar: { name: '미니카', count: 2, robot: true, moveK: 99, turnK: 7.35 },
    drawingbot: { name: '드로잉봇', count: 3, robot: true, moveK: 99, turnK: 7.35, pen: true },
  };

  class StopError extends Error {
    constructor() { super('STOP'); this.name = 'StopError'; }
  }

  const num = (v, d = 0) => { v = Number(v); return isNaN(v) ? d : v; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, num(v)));
  const hex = (a) => Array.from(a, b => ('0' + (b & 0xff).toString(16)).slice(-2)).join(' ');
  const s8 = (b) => (b >= 128 ? b - 256 : b);
  const deg90 = (b) => clamp(s8(b), -90, 90);

  /* =====================================================================
   * 패킷 만들기 — 원본 util/pingpong-util.js 를 그대로 옮김
   * ===================================================================== */
  const P = {
    genericHeader(d, cube, count, op, binSize, method, stepType, pause) {
      const size = 13 + binSize;
      d[0] = 0xff; d[1] = 0xff; d[2] = 0xff; d[3] = cube === -1 ? 0xff : cube;
      d[4] = count * 16; d[5] = 0; d[6] = op;
      d[7] = size >> 8; d[8] = size & 0xff;
      d[9] = 2; d[10] = method; d[11] = stepType; d[12] = pause;
    },
    taskHeader(d, cube, task, op, size, prop, pSize) {
      let i = 0;
      d[i++] = 0xff; d[i++] = 0xff; d[i++] = 0xff; d[i++] = cube === -1 ? 0xff : cube;
      d[i++] = 0x00; d[i++] = task; d[i++] = op; d[i++] = 0x00; d[i++] = size;
      if (pSize === 1) d[i++] = prop;
      d[i++] = 0x00; d[i++] = prop;
    },
    u16(d, at, v) { if (v < 0) v = 65536 + v; d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; },

    // 연속 회전 (속도 -100~100)
    continuous(cube, count, speed) {
      speed = clamp(speed, -100, 100);
      let sps = 0;
      if (speed !== 0) {
        const inv = speed < 0; let s = Math.abs(speed);
        if (s < 10) s = 10;
        sps = Math.round((1100 * s - 10000) / s) * (inv ? -1 : 1);
      }
      const d = new Uint8Array(15);
      P.genericHeader(d, cube, count, 0xcc, 2, 0, 0, sps === 0 ? 1 : 2);
      P.u16(d, 13, sps);
      return d;
    },
    // 속도·거리(보정계수) 단일 스텝
    single(cube, count, speed, dist, salt) {
      speed = clamp(speed, -100, 100);
      let sps = 0;
      if (speed !== 0) { sps = Math.round(Math.abs(speed) * 9 + 100) * (speed < 0 ? -1 : 1); }
      let step = Math.round(Math.max(0, num(dist)) * salt);
      if (step > 32768) step = 32768;
      const d = new Uint8Array(19);
      P.genericHeader(d, cube, count, 0xc1, 6, 1, 0, 1);
      P.u16(d, 13, sps); d[15] = 0; d[16] = 0; P.u16(d, 17, step);
      return d;
    },
    // SPS·스텝 직접 지정
    singleByStep(cube, count, sps, step) {
      if (sps > 0 && sps < 100) sps = 100;
      if (sps < 0 && sps > -100) sps = -100;
      if (step > 32768) step = 32768;
      const d = new Uint8Array(19);
      P.genericHeader(d, cube, count, 0xc1, 6, 1, 0, 1);
      P.u16(d, 13, sps); d[15] = 0; d[16] = 0; P.u16(d, 17, step);
      return d;
    },
    // 여러 큐브 묶음 전송
    aggregate(list, count, method) {
      const len = list[0].length;
      const d = new Uint8Array(13 + list.length * len);
      P.genericHeader(d, -1, count, 0xcd, len * list.length, method, 0, 0);
      d[3] = 0xaa;
      list.forEach((x, i) => d.set(x, 13 + i * len));
      return d;
    },
    timeSPS(sps, step) { if (step > 32768) step = 32768; return Math.round((1100 - Math.round(sps)) / 99 * step); },
    timeSpeedDist(speed, dist, salt) {
      speed = Math.abs(clamp(speed, -100, 100));
      const sps = speed === 0 ? 0 : Math.round(speed * 9 + 100);
      let step = Math.round(Math.max(0, num(dist)) * salt); if (step > 32768) step = 32768;
      return Math.round((1100 - sps) / 99 * step);
    },
    colorLED(cube, r, g, b) {
      return Uint8Array.from([0xff, 0xff, 0x00, cube, 0x00, 0x00, 0xce, 0x00, 0x0e, 0x01, r, g, b, 0x50]);
    },
    orangeConnect() { return Uint8Array.from([0xff, 0xff, 0x00, 0x07, 0x00, 0x00, 0xce, 0x00, 0x0e, 0x02, 0x00, 0x00, 0x07, 0x50]); },
    multirole(count, groupId) {
      const d = Uint8Array.from([0xff, 0xff, 0xff, 0xaa, count << 4, 0x00, 0xad, 0x00, 0x0b, 0x0a, 0x00]);
      const g = num(groupId);
      if (g !== 0) { d[9] = 0x1a; d[10] = (((Math.floor(g / 10) * 10) << 4) + (g % 10)) & 0xff; } // 원본 계산식 그대로
      return d;
    },
    sensorsOn(pos, interval) { return Uint8Array.from([0xff, 0xff, 0xff, pos, 0x00, 0xc8, 0xb8, 0x00, 0x0b, interval, 0x01]); },
    reboot() { return Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0xa8, 0x00, 0x0a, 0x01]); },
    matrixPixel(task, cube, x, y, on) {
      const d = new Uint8Array(13);
      P.taskHeader(d, cube, task, 0xa2, 0x0d, 0x70, 1);
      d[10] = y; d[11] = x; d[12] = on;
      return d;
    },
    matrixPicture(task, cube, pic) {
      const d = new Uint8Array(18);
      P.taskHeader(d, cube, task, 0xa2, 0x12, 0x70, 1);
      for (let i = 0; i < 8; i++) d[10 + i] = pic[i];
      return d;
    },
    matrixString(task, cube, str, period) {
      const size = 12 + str.length;
      const d = new Uint8Array(size);
      P.taskHeader(d, cube, task, 0xa2, size, 0x70, 1);
      d[10] = period; d[11] = 0x00;
      for (let i = 0; i < str.length; i++) d[12 + i] = str.charCodeAt(i);
      return d;
    },
    servo(cube, deg) {
      const d = new Uint8Array(13);
      P.taskHeader(d, cube, 0x00, 0xe1, 13, 0x01, 1);
      d[11] = deg; d[12] = 0x00;
      return d;
    },
    note(cube, note, dur, type = 1) {
      const d = new Uint8Array(14);
      P.taskHeader(d, cube, 0xa1, 0xe8, 14, 0x00, 2);
      d[11] = note - 8;
      if (type === 1) { d[12] = dur; d[13] = 0; } else { d[12] = 0; d[13] = dur; }
      return d;
    },
    chord(cubes, notes, dur) {
      const n = cubes.length;
      const size = 11 + 14 * n;
      const d = new Uint8Array(size);
      d.set([0xff, 0xff, 0xff, 0xaa, n << 4, 0xa2, 0xe8, 0x00, size, 0x00, 0x00]);
      for (let i = 0; i < n; i++) d.set(P.note(cubes[i], notes[i], dur, 1), 11 + i * 14);
      return d;
    },
    arduinoDigital(state, cube, port, on) {
      const bit = { D4: 4, D5: 5, D6: 6, D7: 7, D8: 10, D9: 11, D10: 12, D11: 13, D12: 14, D13: 15 }[port];
      if (bit === undefined) return null;
      state = on ? (state | (1 << bit)) : (state & ~(1 << bit));
      const d = Uint8Array.from([0xff, 0xff, 0xff, cube, 0x00, 0xeb, 0xa3, 0x00, 0x0c, 0x00, (state >> 8) & 0xff, state & 0xff]);
      return { data: d, state };
    },
    setGroupID(gid) {
      return Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0xfa, 0x00, 0x0b, 0xfe, parseInt(gid, 16) || 0]);
    },
    // 동글 전용
    dongleCheck() { return Uint8Array.from([0xdd, 0xdd, 0xdd, 0xdd, 0x00, 0x01, 0xda, 0x00, 0x0b, 0x00, 0x0d]); },
    dongleConnect(gid) { return Uint8Array.from([0x00, 0x00, parseInt(gid, 16) || 0, 0x00, 0x00, 0x00, 0xda, 0x00, 0x0b, 0x00, 0x00]); },
  };

  /* =====================================================================
   * 통신 통로 (USB 동글 / 블루투스)
   * ===================================================================== */
  class SerialLink {
    constructor(port, onData, onClose) {
      this.kind = 'usb'; this.port = port; this.onData = onData; this.onClose = onClose;
      this.reader = null; this.writer = null; this.closed = false;
    }
    async open() {
      try { await this.port.open({ baudRate: 115200, flowControl: 'hardware', bufferSize: 4096 }); }
      catch (e) {
        if (!/already open/i.test(e.message)) {
          if (e.name === 'NetworkError' || e.name === 'InvalidStateError') throw new Error('동글을 열 수 없어요. 다른 창이나 PingPong 프로그램이 동글을 쓰고 있는지 확인하세요.');
          throw e;
        }
      }
      this.writer = this.port.writable.getWriter();
      this._loop();
    }
    async _loop() {
      while (!this.closed && this.port.readable) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            if (value) this.onData(value);
          }
        } catch (e) { /* 동글 뽑힘 */ }
        finally { try { this.reader.releaseLock(); } catch (e) {} }
        break;
      }
      if (!this.closed) { this.closed = true; this.onClose(); }
    }
    async write(bytes) {
      for (let i = 0; i < bytes.length; i += 20) await this.writer.write(bytes.slice(i, i + 20));
    }
    async close() {
      if (this.closed) return;
      this.closed = true;
      try { await this.reader?.cancel(); } catch (e) {}
      try { this.writer?.releaseLock(); } catch (e) {}
      try { await this.port.close(); } catch (e) {}
    }
    get name() { return 'USB 동글'; }
  }

  class BleLink {
    constructor(device, onData, onClose) {
      this.kind = 'ble'; this.device = device; this.onData = onData; this.onClose = onClose;
      this.tx = null; this.rx = null; this.closed = false; this.noResp = true;
      this._notify = (e) => this.onData(new Uint8Array(e.target.value.buffer));
      this._gone = () => { if (!this.closed) { this.closed = true; this.onClose(); } };
    }
    async open() {
      this.device.addEventListener('gattserverdisconnected', this._gone);
      let server, err;
      for (let i = 0; i < 3; i++) {
        try { server = await this.device.gatt.connect(); break; } catch (e) { err = e; await new Promise(r => setTimeout(r, 700)); }
      }
      if (!server) throw err || new Error('연결 실패');
      const svc = await server.getPrimaryService(UUID.service);
      this.tx = await svc.getCharacteristic(UUID.tx);
      this.rx = await svc.getCharacteristic(UUID.rx);
      this.noResp = !!this.tx.properties.writeWithoutResponse;
      await this.rx.startNotifications();
      this.rx.addEventListener('characteristicvaluechanged', this._notify);
    }
    async write(bytes) {
      for (let i = 0; i < bytes.length; i += 20) {
        const chunk = bytes.slice(i, i + 20);
        if (this.noResp && this.tx.writeValueWithoutResponse) await this.tx.writeValueWithoutResponse(chunk);
        else await this.tx.writeValue(chunk);
      }
    }
    async close() {
      if (this.closed) return;
      this.closed = true;
      try { this.rx?.removeEventListener('characteristicvaluechanged', this._notify); } catch (e) {}
      try { this.device.gatt.disconnect(); } catch (e) {}
    }
    get name() { return this.device.name || '핑퐁 큐브'; }
  }

  /* =====================================================================
   * 핑퐁로봇
   * ===================================================================== */
  function newSensor() {
    return { tiltX: 0, tiltY: 0, tiltZ: 0, moveX: 0, moveY: 0, moveZ: 0, button: 0, prox: 0, ad: 0,
      raw: new Array(20).fill(0), battery: null, firmware: null, motorSpeed: 0, digitalPort: 0 };
  }

  class PingPong extends EventTarget {
    constructor() {
      super();
      this.model = 'g1';
      this.groupId = '00';
      this.safeStop = true;   // 연결이 끊기면 1초 안에 멈춤
      this.link = null;
      this.linked = false;     // 통로(동글/블루투스) 열림
      this.connected = false;  // 큐브 모두 연결 완료
      this.stopped = false;
      this.debug = false;
      this.sensors = [];
      this.tempo = [];
      this.matrixState = new Uint8Array(8);
      this.penDown = false;
      this._rx = new Uint8Array(0);
      this._writeChain = Promise.resolve();
      this._dongleWait = null;
      this._fullWait = null;
      this._sensorTimer = null;
      this.lastPort = null;
      this.lastDevice = null;
      this._reset();
    }

    static get MODELS() { return MODELS; }
    static get StopError() { return StopError; }
    static get Packets() { return P; }
    static canUSB() { return !!(navigator.serial && navigator.serial.requestPort); }
    static canBLE() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

    get count() { return MODELS[this.model].count; }
    get info() { return MODELS[this.model]; }

    setModel(m) { if (MODELS[m]) { this.model = m; this._reset(); } }
    _reset() {
      this.sensors = Array.from({ length: 4 }, newSensor);
      this.tempo = [60, 60, 60, 60];
    }

    _emit(type, detail = {}) { this.dispatchEvent(new CustomEvent(type, { detail })); }
    _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
    _checkStop() { if (this.stopped) throw new StopError(); }
    async _wait(ms) {
      const end = Date.now() + Math.max(0, ms);
      while (Date.now() < end) { this._checkStop(); await this._sleep(Math.min(40, end - Date.now())); }
    }

    /* ---------------- 연결 ---------------- */
    /**
     * @param {object} o  o.mode: 'usb' | 'ble',  o.showAll: 목록에 모든 기기,  o.quick: 기억한 동글 바로 사용
     */
    async connect(o = {}) {
      await this.disconnect(false);
      this._reset();
      this.stopped = false;
      const onData = (d) => this._onData(d);
      const onClose = () => this._onClose();
      if (o.mode === 'ble') {
        if (!PingPong.canBLE()) throw new Error('이 브라우저는 블루투스를 지원하지 않아요. 크롬·엣지·웨일로 접속하세요.');
        const hasGroup = this.groupId && this.groupId !== '00';
        // 그룹 ID가 있으면 내 그룹 큐브(예: PINGPONG.11.AIR)만 목록에 보이게 함
        const filters = hasGroup
          ? [{ namePrefix: 'PINGPONG.' + this.groupId + '.' }]
          : [{ namePrefix: 'PINGPONG' }, { namePrefix: 'PingPong' }, { services: [UUID.service] }];
        const opts = o.showAll
          ? { acceptAllDevices: true, optionalServices: [UUID.service] }
          : { filters, optionalServices: [UUID.service] };
        let device = (o.reuse && this.lastDevice) ? this.lastDevice : null;
        // 예전에 이 노트북에서 페어링한 내 그룹 큐브가 있으면 목록 창 없이 바로 연결 (크롬이 getDevices를 지원할 때)
        let known = false;
        if (!device && !o.showAll && !this._skipKnown) { device = await this._knownBleDevice(hasGroup ? 'PINGPONG.' + this.groupId + '.' : 'PINGPONG'); known = !!device; }
        this._skipKnown = false;
        if (!device) {
          this._emit('status', { step: 'choose', prefix: hasGroup ? 'PINGPONG.' + this.groupId : 'PINGPONG' });
          device = await navigator.bluetooth.requestDevice(opts);
        }
        this.lastDevice = device;
        this.lastMode = 'ble';
        this.link = new BleLink(device, onData, onClose);
        this._emit('status', { text: known ? `그룹 ${this.groupId} 큐브에 바로 연결 중…` : '블루투스 연결 중…' });
        try { await this.link.open(); }
        catch (e) {
          if (known) { this._skipKnown = true; this.link = null; throw new Error('저장된 큐브에 바로 연결하지 못했어요. 한 번 더 누르면 목록이 떠요'); }
          throw e;
        }
        this.linked = true;
        await this._startCubes();
      } else {
        if (!PingPong.canUSB()) throw new Error('이 브라우저는 USB 동글 연결을 지원하지 않아요. PC용 크롬·엣지·웨일로 접속하세요.');
        let port = null;
        if (o.quick) {
          const ports = await navigator.serial.getPorts();
          port = ports.find(p => { const i = p.getInfo(); return i.usbVendorId === DONGLE.usbVendorId && i.usbProductId === DONGLE.usbProductId; }) || null;
        }
        if (!port) port = await navigator.serial.requestPort(o.showAll ? {} : { filters: [DONGLE] });
        this.lastPort = port;
        this.lastMode = 'usb';
        this.link = new SerialLink(port, onData, onClose);
        this._emit('status', { text: '동글 여는 중…' });
        await this.link.open();
        this.linked = true;
        await this._dongleHandshake();
        await this._startCubes();
      }
    }

    /** 기억한 USB 동글이 있는지 (목록 없이 바로 연결 가능) */
    static async hasRememberedDongle() {
      if (!PingPong.canUSB() || !navigator.serial.getPorts) return false;
      const ports = await navigator.serial.getPorts();
      return ports.some(p => { const i = p.getInfo(); return i.usbVendorId === DONGLE.usbVendorId && i.usbProductId === DONGLE.usbProductId; });
    }

    // 동글: 동글 확인 → 큐브 연결 요청 (큐브 노란 버튼 두 번)
    async _dongleHandshake() {
      await this._sleep(200);
      const ok = await this._waitDongle('check', () => this._write(P.dongleCheck()), 1500);
      if (!ok) await this._waitDongle('check', () => this._write(P.dongleCheck()), 1500);
      this._emit('status', { text: '큐브의 노란 버튼을 두 번 눌러 주세요', step: 'press' });
      const conn = this._waitDongle('connect', () => this._write(P.dongleConnect(this.groupId)), 0);
      this._connectAbort = conn.abort;
      await conn;
    }
    _waitDongle(kind, fire, timeout) {
      let abort;
      const p = new Promise((resolve, reject) => {
        const timer = timeout ? setTimeout(() => { this._dongleWait = null; resolve(false); }, timeout) : null;
        this._dongleWait = { kind, resolve: (v) => { clearTimeout(timer); this._dongleWait = null; resolve(v); } };
        abort = () => { clearTimeout(timer); this._dongleWait = null; reject(new Error('연결을 취소했어요')); };
        fire();
      });
      p.abort = abort;
      return p;
    }

    // 큐브(들) 연결: 1개면 주황 LED, 여러 개면 멀티롤 → 모두 연결되면 센서 켜기
    async _startCubes() {
      await this._sleep(500);
      const n = this.count;
      const full = new Promise((resolve) => { this._fullWait = resolve; });
      await this._write(n === 1 ? P.orangeConnect() : P.multirole(n, this.groupId));
      if (n > 1) this._emit('status', { step: 'multi', got: 1, need: n });
      await full;
      this.connected = true;
      this._emit('connect', { name: this.link.name, kind: this.link.kind, count: n });
      clearTimeout(this._sensorTimer);
      this._sensorTimer = setTimeout(() => { if (this.connected) this._write(P.sensorsOn(0xff, 10)); }, 3000);
    }

    /** 이 사이트에 이미 허용된 블루투스 큐브 중 이름이 prefix로 시작하는 것 (없거나 지원 안 하면 null) */
    static canSkipChooser() { return !!(navigator.bluetooth && navigator.bluetooth.getDevices); }
    async _knownBleDevice(prefix) {
      if (!PingPong.canSkipChooser()) return null;
      try {
        const list = (await navigator.bluetooth.getDevices()).filter(d => (d.name || '').startsWith(prefix));
        if (!list.length) return null;
        const d = list[list.length - 1];
        // 켜져 있는지(광고 중인지) 최대 2.5초 확인 — 안 보이면 목록 창으로 넘어감
        if (d.watchAdvertisements) {
          const seen = await new Promise((res) => {
            const ac = new AbortController();
            const t = setTimeout(() => { ac.abort(); res(false); }, 2500);
            d.addEventListener('advertisementreceived', () => { clearTimeout(t); ac.abort(); res(true); }, { once: true });
            d.watchAdvertisements({ signal: ac.signal }).catch(() => { clearTimeout(t); res(false); });
          });
          if (!seen) return null;
        }
        return d;
      } catch (e) { return null; }
    }

    /** 끊긴 로봇에 목록 없이 다시 연결 (같은 페이지에서 연결했던 큐브/동글) */
    canReconnect() { return !this.connected && ((this.lastMode === 'ble' && !!this.lastDevice) || (this.lastMode === 'usb' && !!this.lastPort)); }
    async reconnect() {
      if (this.lastMode === 'ble') return this.connect({ mode: 'ble', reuse: true });
      return this.connect({ mode: 'usb', quick: true });
    }

    cancelConnect() {
      if (this._connectAbort) { try { this._connectAbort(); } catch (e) {} this._connectAbort = null; }
      this.disconnect(false);
    }

    async disconnect(sendReboot = true) {
      clearTimeout(this._sensorTimer);
      this._leashReset();
      const link = this.link;
      if (!link) return;
      if (sendReboot && this.linked) {
        try { await this._write(P.reboot()); await this._sleep(300); } catch (e) {}
      }
      this.link = null;
      const was = this.connected || this.linked;
      this.connected = false; this.linked = false;
      this._fullWait = null; this._dongleWait = null;
      await link.close();
      if (was) this._emit('disconnect', {});
    }

    _onClose() {
      clearTimeout(this._sensorTimer);
      this._leashReset();
      const was = this.connected || this.linked;
      this.connected = false; this.linked = false; this.link = null;
      if (this._connectAbort) { try { this._connectAbort(); } catch (e) {} this._connectAbort = null; }
      if (was) this._emit('disconnect', {});
    }

    /* ---------------- 받기 ---------------- */
    _onData(chunk) {
      const buf = new Uint8Array(this._rx.length + chunk.length);
      buf.set(this._rx); buf.set(chunk, this._rx.length);
      let i = 0;
      while (buf.length - i >= 9) {
        const size = (buf[i + 7] << 8) | buf[i + 8];
        if (size < 9 || size > 512) { i++; continue; }  // 어긋난 바이트는 버리고 다시 맞춤
        if (buf.length - i < size) break;
        this._onPacket(buf.slice(i, i + size));
        i += size;
      }
      this._rx = buf.slice(i);
      if (this._rx.length > 1024) this._rx = new Uint8Array(0);
    }

    _onPacket(v) {
      if (this.debug && v[6] !== 0xb8) console.log('🧊→🖥️', hex(v));
      if (v[6] === 0xda) { // 동글 응답 (원본 dongle.js 와 같은 판정)
        if (v[10] === 0x0d && this._dongleWait?.kind === 'check') return this._dongleWait.resolve(true);
        if (v[9] === 0xc1) { this._connectAbort = null; if (this._dongleWait?.kind === 'connect') this._dongleWait.resolve(true); return; }
        if (v[9] === 0xc0) {
          if (this.connected) { this._emit('lost', {}); this.disconnect(false); }
          else if (this._dongleWait?.kind === 'connect') this._write(P.dongleConnect(this.groupId)); // 아직 못 찾음 → 다시 요청
        }
        return;
      }
      switch (v[6]) {
        case 0xad: { // 큐브 n개 중 몇 개 연결됨 / 하위 큐브 끊김
          // 그룹 ID를 쓰면 [9]에 그룹 모드 표시(0x1a 등)가 오므로, 큐브 개수보다 큰 값은 순서로 보지 않음
          const idx = v[9];
          if (this.debug || !this.connected) console.log('[핑퐁] 연결 신호 0xad', hex(v));
          if (idx >= this.count) break;
          if (v.length === 18 && this.connected && this.count - 1 > idx) {
            this._emit('lost', {});
            this._write(P.reboot());
            this.disconnect(false);
            return;
          }
          if (!this.connected) this._emit('status', { step: 'multi', got: idx + 1, need: this.count });
          break;
        }
        case 0xce:
          if (v.length === 14 && this._fullWait) { const f = this._fullWait; this._fullWait = null; f(); }
          break;
        case 0xae:
          console.log('[핑퐁] 연결 완료 신호 0xae', hex(v));
          // 원본은 [9] === 큐브수-1 일 때 완료. 그룹 모드 표시값(큐브수보다 큰 값)이 와도 완료로 봄
          if (v.length === 18 && v[9] >= this.count - 1 && this._fullWait) { const f = this._fullWait; this._fullWait = null; f(); }
          break;
        case 0xb8:
          if (v.length === 20) this._onSensor(v);
          break;
      }
    }

    _onSensor(v) {
      const single = this.count === 1;
      let c;
      if (v[3] === 0x77) { // 펌웨어 1.0.4.85 이상
        c = (v[0] === 0xa7 && single) ? 0 : v[0] - 0xa0;
        if (!this.sensors[c]) return;
        this.sensors[c].battery = v[1];
        this.sensors[c].firmware = '1.0.4.' + v[2];
      } else {
        c = (v[3] === 0x07 && single) ? 0 : v[3];
      }
      const s = this.sensors[c];
      if (!s) return;
      s.moveX = s8(v[12]); s.moveY = s8(v[13]); s.moveZ = s8(v[14]);
      s.tiltX = deg90(v[15]); s.tiltY = -deg90(v[16]); s.tiltZ = deg90(v[17]);
      s.button = v[11]; s.prox = v[18]; s.ad = v[19];
      s.raw = Array.from(v);
      this._emit('sensor', { cube: c });
    }

    /* ---------------- 보내기 ---------------- */
    /* ---- 안전 모드: 연속 회전을 '1초짜리 이동'으로 바꿔 계속 갱신 → 연결이 끊기면 1초 안에 멈춤 ---- */
    _leashConv(list) {   // list: [[cube, sps], ...] → 패킷
      const LEASE = 1.0;
      const mk = (c, sps) => {
        const rate = sps === 0 ? 0 : 99000 / (1100 - Math.abs(sps));
        const h = P.singleByStep(c, 0, sps, Math.round(rate * LEASE)); h[12] = 2; return h;
      };
      if (list.length === 1) return mk(list[0][0], list[0][1]);
      return P.aggregate(list.map(([c, sps]) => mk(c, sps)), list.length, 1);
    }
    _leash(bytes) {
      if (!this.safeStop || !bytes || bytes.length < 15) return bytes;
      const s16 = (b, i) => { const v = (b[i] << 8) | b[i + 1]; return v > 32767 ? v - 65536 : v; };
      let items = null;
      if (bytes[6] === 0xcc && bytes.length === 15) items = [[bytes[3], s16(bytes, 13)]];
      else if (bytes[6] === 0xcd && bytes.length > 13 && (bytes.length - 13) % 15 === 0 && bytes[13 + 6] === 0xcc) {
        items = [];
        for (let k = 13; k < bytes.length; k += 15) items.push([bytes[k + 3], s16(bytes, k + 13)]);
      }
      if (!items) {
        // 스텝 이동·정지 등 다른 모터 명령이 오면 해당 큐브는 갱신 대상에서 뺌
        if (bytes[6] === 0xc1 || (bytes[6] === 0xcd && bytes[13 + 6] === 0xc1)) { this._mv = {}; this._leashTimer(); }
        return bytes;
      }
      this._mv = this._mv || {};
      for (const [c, sps] of items) this._mv[c] = sps;
      this._leashTimer();
      if (items.every(([, sps]) => sps === 0)) return bytes;          // 정지는 원래 명령 그대로
      return this._leashConv(items);
    }
    _leashTimer() {
      const moving = this._mv && Object.values(this._mv).some(v => v !== 0);
      if (moving && !this._leaseT) {
        this._leaseT = setInterval(() => {
          if (!this.link || !this.connected) return;
          if (this._qlen > 2) return;                                   // 밀려 있으면 이번 갱신은 건너뜀
          const list = Object.entries(this._mv || {}).map(([c, v]) => [Number(c), v]).filter(([, v]) => v !== 0);
          if (!list.length) return;
          this._writeRaw(this._leashConv(list));
        }, 400);
      } else if (!moving && this._leaseT) { clearInterval(this._leaseT); this._leaseT = null; }
    }
    _leashReset() { this._mv = {}; if (this._leaseT) { clearInterval(this._leaseT); this._leaseT = null; } }

    _write(bytes) {
      return this._writeRaw(this._leash(bytes));
    }
    _writeRaw(bytes) {
      const link = this.link;
      if (!link) return Promise.resolve();
      if (this.debug) console.log('🖥️→🧊', hex(bytes));
      this._qlen = (this._qlen || 0) + 1;
      this._writeChain = this._writeChain.then(() => link.write(bytes)).catch((e) => { if (this.debug) console.warn(e); })
        .then(() => { this._qlen--; });
      return this._writeChain;
    }

    // 원본 send(message, delay): 보내고 delay 만큼 기다림
    async send(bytes, delay = DEFAULT_DELAY) {
      this._checkStop();
      if (!this.connected) { await this._wait(100); return; }
      await this._write(bytes);
      await this._wait(delay);
    }

    /* ---------------- 실행 제어 ---------------- */
    begin() { this.stopped = false; }

    async stopAll() {
      this.stopped = true;
      if (!this.connected) return;
      for (let i = 0; i < this.count; i++) this.sensors[i].motorSpeed = 0;
      const n = this.count;
      await this._write(n === 1 ? P.continuous(0, 0, 0) : P.aggregate(Array.from({ length: n }, (_, i) => P.continuous(i, 0, 0)), n, 0));
    }

    async wait(sec) { await this._wait(clamp(sec, 0, 36000) * 1000); this._checkStop(); }

    _cube(c) { c = Math.floor(num(c, 1)) - 1; return Math.min(this.count - 1, Math.max(0, c)); }
    _cubes(c) { return c === 'all' ? [...Array(this.count).keys()] : [this._cube(c)]; }

    /* ---------------- 모터 ---------------- */
    async motorSpeed(cube, speed) {
      speed = clamp(Math.round(num(speed)), -100, 100);
      if (cube === 'all') return this.multiMotorSpeed(Array(this.count).fill(speed));
      const c = this._cube(cube);
      if (speed !== 0 && this.sensors[c].motorSpeed === speed) { this._checkStop(); return; }
      this.sensors[c].motorSpeed = speed;
      return this.send(P.continuous(c, 0, speed));
    }
    async multiMotorSpeed(speeds) {
      const n = this.count;
      speeds = Array.from({ length: n }, (_, i) => clamp(Math.round(num(speeds[i])), -100, 100));
      if (n === 1) return this.motorSpeed(1, speeds[0]);
      if (speeds.every((sp, i) => sp !== 0 && this.sensors[i].motorSpeed === sp)) { this._checkStop(); return; }
      const list = speeds.map((sp, i) => { this.sensors[i].motorSpeed = sp; return P.continuous(i, 0, sp); });
      return this.send(P.aggregate(list, n, 0));
    }
    // dir: 1=시계, -1=반시계
    async motorAngle(cube, dir, degree) {
      let speed = Math.round(800 * (num(dir, 1) || 1));
      let r = num(degree);
      if (r < 0) { r = -r; speed = -speed; }
      const step = Math.round(r * 5.5);
      let data;
      if (cube === 'all' && this.count > 1) {
        const list = [];
        for (let i = 0; i < this.count; i++) { const h = P.singleByStep(i, 0, speed, step); h[12] = 2; list.push(h); this.sensors[i].motorSpeed = 0; }
        data = P.aggregate(list, list.length, 1);
      } else {
        const c = cube === 'all' ? 0 : this._cube(cube);
        data = P.singleByStep(c, 0, speed, step); data[12] = 2;
        this.sensors[c].motorSpeed = 0;
      }
      return this.send(data, P.timeSPS(Math.abs(speed), step) + DEFAULT_DELAY);
    }
    async multiMotorAngle(items) { // [[dir, degree], ...]
      const list = [], times = [];
      for (let i = 0; i < this.count; i++) {
        const it = items[i]; if (!it) continue;
        let speed = 800 * (num(it[0], 1) >= 0 ? 1 : -1);
        let r = num(it[1]);
        if (!r) continue;
        if (r < 0) { r = -r; speed = -speed; }
        const step = Math.round(r * 5.5);
        const h = P.singleByStep(i, 0, speed, step); h[12] = 2;
        list.push(h); times.push(P.timeSPS(Math.abs(speed), step) + DEFAULT_DELAY);
        this.sensors[i].motorSpeed = 0;
      }
      if (!list.length) { this._checkStop(); return; }
      return this.send(P.aggregate(list, list.length, 1), Math.max(...times));
    }
    async stopMotors(cube) {
      if (cube === 'all' || cube === undefined) {
        if (this.count === 1) return this.motorSpeed(1, 0);
        return this.multiMotorSpeed(Array(this.count).fill(0));
      }
      return this.motorSpeed(cube, 0);
    }

    /* ---------------- 바퀴 로봇 (오토카·미니카·드로잉봇) ---------------- */
    async robotMove(dir, cm) {
      const k = this.info.moveK || 24.44444;
      const speed = num(dir, 1) * 80;
      const a = P.single(0, 0, -speed, cm, k), b = P.single(1, 0, speed, cm, k);
      a[12] = 2; b[12] = 2;
      this.sensors[0].motorSpeed = 0; this.sensors[1].motorSpeed = 0;
      return this.send(P.aggregate([a, b], 2, 1), P.timeSpeedDist(speed, cm, k) + 400);
    }
    async robotRotate(dir, degree) { // dir: 'left' | 'right'
      const k = this.info.turnK || 2.14;
      const speed = dir === 'right' ? -80 : 80;
      const a = P.single(0, 0, speed, degree, k), b = P.single(1, 0, speed, degree, k);
      a[12] = 2; b[12] = 2;
      this.sensors[0].motorSpeed = 0; this.sensors[1].motorSpeed = 0;
      return this.send(P.aggregate([a, b], 2, 1), P.timeSpeedDist(speed, degree, k) + 400);
    }
    async robotWheels(left, right) {
      const sp = Array(this.count).fill(0).map((_, i) => this.sensors[i].motorSpeed);
      sp[0] = -num(left); sp[1] = num(right);
      return this.multiMotorSpeed(sp);
    }
    async robotWheel(which, speed) { // which: 'left' | 'right' | 'all'
      if (which === 'all') return this.robotWheels(speed, speed);
      return which === 'left' ? this.motorSpeed(1, -num(speed)) : this.motorSpeed(2, num(speed));
    }
    async pen(down) { // 드로잉봇: 3번 큐브로 펜 올리기/내리기
      if (!!down === this.penDown) { this._checkStop(); return; }
      this.penDown = !!down;
      return this.motorAngle(3, down ? -1.25 : 1.25, 90); // 원본 funcOn/funcOff
    }

    /* ---------------- LED · 매트릭스 ---------------- */
    async led(cube, color) {
      const h = String(color || '#000000').replace('#', '');
      const r = parseInt(h.substring(0, 2), 16) || 0, g = parseInt(h.substring(2, 4), 16) || 0, b = parseInt(h.substring(4, 6), 16) || 0;
      for (const c of this._cubes(cube)) await this.send(P.colorLED(c, r, g, b));
    }

    static rotateMatrix(data) {
      const o = Array.from({ length: 8 }, (_, i) => data.slice(i * 8, i * 8 + 8).split(''));
      const r = Array.from({ length: 8 }, () => Array(8).fill('0'));
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) r[j][7 - i] = o[i][j];
      return r.map(x => x.join('')).join('');
    }
    async matrix(cube, angle, bits) {
      let m = String(bits).replace(/[^01]/g, '').padEnd(64, '0').slice(0, 64);
      const turns = { '90': 1, '180': 2, '-90': 3 }[String(angle)] || 0;
      for (let t = 0; t < turns; t++) m = PingPong.rotateMatrix(m);
      const st = this.matrixState;
      for (let i = 0; i < 8; i++) {
        st[(i + 1) % 8] = 0;
        for (let j = 0; j < 8; j++) st[(i + 1) % 8] += Number(m[j + 8 * (7 - i)]) * Math.pow(2, 7 - j);
      }
      return this.send(P.matrixPicture(0xe2, this._cube(cube), st), 300);
    }
    async matrixPixel(cube, x, y, on) {
      x = clamp(Math.round(num(x)), 0, 7); y = clamp(Math.round(num(y)), 0, 7);
      return this.send(P.matrixPixel(0xe1, this._cube(cube), 7 - x, y, on ? 1 : 0), 300);
    }
    async matrixText(cube, text) {
      const s = String(text).replace(/\s/g, '').replace(/[^\x20-\x7e]/g, '').slice(0, 20);
      if (!s) { this._checkStop(); return; }
      const c = this._cube(cube);
      const d = P.matrixString(0xe3, c, s, 0x0a);
      await this.send(d, d[10] * 110 * s.length);
      await this.send(P.matrixString(0xe3, c, ' ', 0x00));
    }
    async matrixClear(cube) { return this.send(P.matrixString(0xe3, this._cube(cube), ' ', 0x00), 300); }

    /* ---------------- 서보 · 소리 ---------------- */
    async servo(cube, deg) { return this.send(P.servo(this._cube(cube), clamp(Math.round(num(deg)), 0, 180))); }

    setTempo(cube, t) { this.tempo[this._cube(cube)] = clamp(t, 20, 500); }
    getTempo(cube) { return this.tempo[this._cube(cube)]; }
    _dur(cube, beats) { return Math.min(255, Math.round((60 / this.getTempo(cube)) * clamp(beats, 0, 40) * 50)); }
    async playNote(cube, note, beats) {
      const d = this._dur(cube, beats);
      return this.send(P.note(this._cube(cube), clamp(Math.round(num(note)), 0, 96), d, 1), d * 10 + 30);
    }
    async chord(notes, beats) {
      const n = this.count;
      if (n === 1) return this.playNote(1, notes[0], beats);
      const d = this._dur(1, beats);
      const cubes = [...Array(n).keys()];
      return this.send(P.chord(cubes, cubes.map(i => clamp(Math.round(num(notes[i])), 0, 96)), d), d * 20 + 30);
    }
    async rest(cube, beats) { await this._wait(this._dur(cube, beats) * 10 + 30); this._checkStop(); }

    /* ---------------- 아두이노 확장 ---------------- */
    async arduinoDigital(cube, port, on) {
      const c = this._cube(cube);
      const r = P.arduinoDigital(this.sensors[c].digitalPort, c, port, on);
      if (!r) return;
      this.sensors[c].digitalPort = r.state;
      return this.send(r.data);
    }
    arduinoAnalog(cube, port) {
      const r = this.sensors[this._cube(cube)].raw;
      switch (port) {
        case 'A0': return r[9] * 16 + r[7];
        case 'A1': return r[4];
        case 'A2': return r[2];
        case 'A3': return r[1];
      }
      return 0;
    }

    /* ---------------- 센서 ---------------- */
    isButton(cube) { return this.sensors[this._cube(cube)].button === 1; }
    tilt(cube, dir) {
      const s = this.sensors[this._cube(cube)];
      switch (dir) {
        case 'circle': return -s.tiltX;
        case 'triangle': return s.tiltX;
        case 'rectangle': return -s.tiltY;
        case 'star': return s.tiltY;
        case 'heart': return s.tiltZ;
        case 'none': return -s.tiltZ;
      }
      return 0;
    }
    isTilted(cube, dir) { return Math.round(this.tilt(cube, dir)) > 20; }
    sensor(cube, type) {
      const s = this.sensors[this._cube(cube)], r = s.raw;
      switch (type) {
        case 'Proximity': return s.prox;
        case 'Light': case 'Sound': case 'ColorKey': case 'Motion': case 'PM10': return r[19];
        case 'Megnetic': return Math.round((r[19] * 16 + r[10]) * 256 / 4096);
        case 'Volume': { const x = r[19] * 16 + r[10]; return x > 3400 ? 256 : Math.round(x / 3400 * 256); }
        case 'Temperature': return Number((((r[19] - 25) - 32) * 5 / 9).toFixed(1));
        case 'Distance': return Math.round((r[19] * 16 + r[10]) * 520 / 4096);
        case 'Red': case 'Temperature(SCD40)': case 'PM1_0': return r[12];
        case 'Green': case 'Humidity(SCD40)': case 'PM2_5': return r[13];
        case 'Blue': case 'PM4_0': return r[14];
        case 'CO2(SCD40)': return r[19] * 256 + r[14];
      }
      return 0;
    }
    battery(cube = 1) { const b = this.sensors[this._cube(cube)].battery; return b == null ? -1 : b; }

    /* ---------------- 내 로봇 찾기 / 교사 도구 ---------------- */
    async findMe() {
      if (!this.connected) return;
      this.stopped = false;
      const cols = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff'];
      try {
        this.playNote(1, 72, 0.25).catch(() => {});
        for (let k = 0; k < 2; k++) for (const c of cols) await this.led('all', c);
        await this.led('all', '#00ff00');
      } catch (e) {}
    }
    async writeGroupId(gid) { // 연결된 큐브에 그룹ID 저장 (원본 setGroupID)
      if (!this.connected) throw new Error('먼저 연결해 주세요');
      await this._write(P.setGroupID(gid));
    }
    async raw(hexText) {
      const bytes = Uint8Array.from(String(hexText).trim().split(/[\s,]+/).map(x => parseInt(x, 16) & 0xff));
      return this.send(bytes);
    }
  }

  global.PingPong = PingPong;
})(window);

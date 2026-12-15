/*
 * 핑퐁로봇 블록 정의 + 코드 생성기
 *  - 블록 글자는 PingPong Scratch 3.0 한국어 블록과 같게 맞춤
 *  - 자바스크립트: 실제 실행용 (await pp.xxx())
 *  - 파이썬: 학생 보기용
 */
(function () {
  'use strict';
  const JS = javascript.javascriptGenerator;
  const JO = javascript.Order;
  const PY = python.pythonGenerator;
  const PO = python.Order;

  const C = {
    start: '#FFAB19', robot: '#4C97FF', motor: '#3373CC', matrix: '#0FBD8C', led: '#FF6680',
    sound: '#CF63CF', servo: '#9966FF', sensor: '#5CB1D6', ext: '#7A8597', ai: '#E6569E',
  };

  /* ---------------- 공통 메뉴 ---------------- */
  const cubeCount = () => (window.bot ? window.bot.count : 1);
  const cubeOpts = () => Array.from({ length: cubeCount() }, (_, i) => [String(i + 1), String(i + 1)]);
  const cubeOptsAll = () => [...cubeOpts(), ...(cubeCount() > 1 ? [['모든', 'all']] : [])];
  const CUBE = { type: 'field_dropdown', name: 'CUBE', options: cubeOpts };
  const CUBE_ALL = { type: 'field_dropdown', name: 'CUBE', options: cubeOptsAll };
  const CL = { type: 'field_label', name: 'CL', text: '큐브' };

  const SHAPES = [['네모', 'rectangle'], ['별', 'star'], ['동그라미', 'circle'], ['세모', 'triangle'], ['하트', 'heart'], ['없음', 'none']];
  const SHAPE_ICON = { rectangle: '■', star: '★', circle: '●', triangle: '▲', heart: '♥', none: '○' };
  const SHAPES_I = SHAPES.map(([t, v]) => [SHAPE_ICON[v] + ' ' + t, v]);
  const LODIRECT = [['시계', '1'], ['반시계', '-1']];
  const COLORS = [['🔴 빨강', '#ff0000'], ['🟠 주황', '#ff7f00'], ['🟡 노랑', '#ffff00'], ['🟢 초록', '#00ff00'],
    ['🩵 청록', '#00ffff'], ['🔵 파랑', '#0000ff'], ['🟣 보라', '#8b00ff'], ['🩷 자홍', '#ff00ff'], ['⚪ 하양', '#ffffff'], ['⚫ 끄기', '#000000']];
  const NOTE_NAMES = ['라', '라#', '시', '도', '도#', '레', '레#', '미', '파', '파#', '솔', '솔#'];
  const NOTE_OCT = ['A3', 'A#3', 'B3', 'C4', 'C#4', 'D4', 'D#4', 'E4', 'F4', 'F#4', 'G4', 'G#4'];
  const NOTES = [['무음', '0']];
  for (let n = 45; n <= 72; n++) {
    const k = (n - 45) % 12, oct = Math.floor((n - 45 + 9) / 12) + 3;
    NOTES.push([`${n}: ${NOTE_NAMES[k]} (${NOTE_OCT[k].replace(/\d/, '') + oct})`, String(n)]);
  }
  const SENSORS = [['근접', 'Proximity'], ['빛', 'Light'], ['소리', 'Sound'], ['자석', 'Megnetic'], ['볼륨', 'Volume'],
    ['온도', 'Temperature'], ['초음파(거리)', 'Distance'], ['컬러(빨강)', 'Red'], ['컬러(초록)', 'Green'], ['컬러(파랑)', 'Blue'],
    ['컬러(컬러 키)', 'ColorKey'], ['움직임', 'Motion'], ['CO2 (SCD40)', 'CO2(SCD40)'], ['온도 (SCD40)', 'Temperature(SCD40)'],
    ['습도 (SCD40)', 'Humidity(SCD40)'], ['미세먼지 PM1.0', 'PM1_0'], ['미세먼지 PM2.5', 'PM2_5'], ['미세먼지 PM4.0', 'PM4_0'], ['미세먼지 PM10', 'PM10']];
  const DIGITAL = ['D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13'].map(x => [x, x]);
  const ANALOG = ['A0', 'A1', 'A2', 'A3'].map(x => [x, x]);

  const num = (name) => ({ type: 'input_value', name, check: 'Number' });
  const any = (name) => ({ type: 'input_value', name });
  const dd = (name, options) => ({ type: 'field_dropdown', name, options });

  // 한글 변수·함수 이름을 그대로 쓰기
  Blockly.Names.prototype.safeName = function (name) {
    if (!name) return 'unnamed';
    let s = name.replace(/\s+/g, '_').replace(/[^\wㄱ-ㆎ가-힣]/g, '_');
    if (/^[0-9]/.test(s)) s = '_' + s;
    return s;
  };

  /* =====================================================================
   * 8×8 매트릭스 그림 필드 (누르면 칸을 눌러 그리는 창이 열림)
   * ===================================================================== */
  const PRESETS = {
    '하트': '0110011011111111111111111111111101111110001111000001100000000000',
    '웃음': '0011110001000010101001011000000110100101100110010100001000111100',
    '위': '0001100000111100011111101101101100011000000110000001100000011000',
    '아래': '0001100000011000000110000001100011011011011111100011110000011000',
    '왼쪽': '0001000000110000011111111111111111111111011111110011000000010000',
    '오른쪽': '0000100000001100111111101111111111111111111111100000110000001000',
    '모두 켜기': '1'.repeat(64),
    '지우기': '0'.repeat(64),
  };
  const CELL = 5, GAP = 1, PAD = 3;

  class FieldMatrix extends Blockly.Field {
    constructor(value, validator) {
      super(value || PRESETS['하트'], validator);
      this.SERIALIZABLE = true;
      this.CURSOR = 'pointer';
      this.cells_ = [];
    }
    static fromJson(o) { return new FieldMatrix(o.value); }
    doClassValidation_(v) {
      if (v == null) return null;
      v = String(v).replace(/[^01]/g, '');
      return v.length === 64 ? v : null;
    }
    initView() {
      const S = Blockly.utils.Svg, dom = Blockly.utils.dom;
      const W = PAD * 2 + 8 * CELL + 7 * GAP;
      this.size_ = new Blockly.utils.Size(W, W);
      // 블록리 기본 CSS가 필드 바로 아래 rect 를 흰색으로 칠하므로 g 로 한 번 감쌈
      this.grid_ = dom.createSvgElement(S.G, {}, this.fieldGroup_);
      this.bg_ = dom.createSvgElement(S.RECT, { rx: 3, ry: 3, width: W, height: W, style: 'fill:#1d2b36;stroke:#ffffff99;stroke-width:1' }, this.grid_);
      this.cells_ = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        this.cells_.push(dom.createSvgElement(S.RECT, {
          x: PAD + c * (CELL + GAP), y: PAD + r * (CELL + GAP), width: CELL, height: CELL, rx: 1, ry: 1,
        }, this.grid_));
      }
      this.clickTarget_ = this.fieldGroup_;
    }
    updateSize_() {
      const W = PAD * 2 + 8 * CELL + 7 * GAP;
      this.size_.width = W; this.size_.height = W;
    }
    render_() {
      const v = this.getValue() || '';
      this.cells_.forEach((el, i) => el.setAttribute('style', 'fill:' + (v[i] === '1' ? '#ff4d4d' : '#3c4b57')));
      this.updateSize_();
    }
    getText_() { return '매트릭스 그림'; }
    showEditor_() {
      const div = document.createElement('div');
      div.className = 'mx-editor';
      let val = (this.getValue() || '').split('');
      const grid = document.createElement('div');
      grid.className = 'mx-grid';
      const btns = [];
      let painting = null;
      const set = (i, on) => { val[i] = on ? '1' : '0'; btns[i].classList.toggle('on', on); this.setValue(val.join('')); };
      for (let i = 0; i < 64; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mx-cell' + (val[i] === '1' ? ' on' : '');
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); painting = val[i] !== '1'; set(i, painting); });
        b.addEventListener('pointerenter', () => { if (painting !== null) set(i, painting); });
        btns.push(b); grid.appendChild(b);
      }
      const up = () => { painting = null; };
      document.addEventListener('pointerup', up);
      div.appendChild(grid);
      const pre = document.createElement('div');
      pre.className = 'mx-presets';
      Object.entries(PRESETS).forEach(([name, bits]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = name;
        b.onclick = () => { val = bits.split(''); btns.forEach((x, i) => x.classList.toggle('on', val[i] === '1')); this.setValue(bits); };
        pre.appendChild(b);
      });
      const inv = document.createElement('button');
      inv.type = 'button'; inv.textContent = '반전';
      inv.onclick = () => { val = val.map(x => (x === '1' ? '0' : '1')); btns.forEach((x, i) => x.classList.toggle('on', val[i] === '1')); this.setValue(val.join('')); };
      pre.appendChild(inv);
      div.appendChild(pre);
      Blockly.DropDownDiv.getContentDiv().appendChild(div);
      Blockly.DropDownDiv.setColour('#ffffff', '#cfd6e3');
      Blockly.DropDownDiv.showPositionedByField(this, () => document.removeEventListener('pointerup', up));
    }
  }
  Blockly.fieldRegistry.register('field_matrix', FieldMatrix);
  window.PP_PRESETS = PRESETS;

  /* =====================================================================
   * 블록
   * ===================================================================== */
  const stmt = { previousStatement: null, nextStatement: null };
  const multiArgs = (n, make) => { const a = []; let m = ''; for (let i = 1; i <= n; i++) { m += make(i, a); } return [m, a]; };

  const defs = [
    /* ---------- 시작 ---------- */
    { type: 'pp_start', message0: '▶ 시작하기를 클릭했을 때', nextStatement: null, colour: C.start,
      tooltip: '실행 버튼을 누르면 이 아래 블록이 실행됩니다.' },
    { type: 'pp_when_button', message0: '%1%2의 버튼을 눌렀을 때', args0: [CL, CUBE], nextStatement: null, colour: C.start,
      tooltip: '실행 중에 큐브 윗면 버튼을 누를 때마다 아래 블록이 실행됩니다.' },
    { type: 'pp_when_tilted', message0: '%1%2(이)가 %3 (으)로 기울어졌을 때', args0: [CL, CUBE, dd('DIR', SHAPES_I)], nextStatement: null, colour: C.start,
      tooltip: '큐브 옆면 그림 쪽으로 기울일 때마다 아래 블록이 실행됩니다.' },
    { type: 'pp_wait', message0: '%1 초 기다리기', args0: [num('SEC')], ...stmt, colour: C.start },
    { type: 'pp_forever', message0: '무한 반복하기 %1 %2', args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }], previousStatement: null, colour: C.start },
    { type: 'pp_wait_until', message0: '%1 까지 기다리기', args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }], ...stmt, colour: C.start },
    { type: 'pp_stop_all', message0: '모두 멈추기', previousStatement: null, colour: C.start },

    /* ---------- 바퀴 로봇 ---------- */
    { type: 'pp_robot_move', message0: '%1 %2 cm 이동하기', args0: [dd('DIR', [['앞쪽', '1'], ['뒤쪽', '-1']]), num('CM')], ...stmt, colour: C.robot },
    { type: 'pp_robot_rotate', message0: '%1으로 %2 도 회전하기', args0: [dd('DIR', [['왼쪽', 'left'], ['오른쪽', 'right']]), num('DEG')], ...stmt, colour: C.robot },
    { type: 'pp_robot_wheels', message0: '왼쪽 큐브 모터의 속도를 %1 로 오른쪽 큐브 모터의 속도를 %2 로 회전하기', args0: [num('L'), num('R')],
      inputsInline: true, ...stmt, colour: C.robot, tooltip: '-100 ~ 100, 둘 다 같은 값이면 앞으로 갑니다.' },
    { type: 'pp_robot_wheel', message0: '%1 바퀴 속도를 %2 로 회전하기', args0: [dd('W', [['왼쪽', 'left'], ['오른쪽', 'right'], ['모든', 'all']]), num('S')],
      inputsInline: true, ...stmt, colour: C.robot, tooltip: '-100 ~ 100' },
    { type: 'pp_robot_stop', message0: '로봇 멈추기', ...stmt, colour: C.robot },
    { type: 'pp_draw_shape', message0: '%1 그리기', args0: [dd('S', [['○ 동그라미', 'circle'], ['♡ 하트', 'heart'], ['S 에스', 's'], ['□ 네모', 'square'], ['△ 세모', 'triangle']])],
      ...stmt, colour: C.robot, tooltip: '로봇이 바닥에 도형 모양으로 움직여요' },
    { type: 'pp_dance', message0: '음악 %1 에 맞춰 춤추기', args0: [dd('SONG', [['Rock Star PingPong', 'rockstar'], ['BbanggooPingPong', 'bbanggoo'], ['PongPingPong', 'pongpingpong'], ['통통 디스코', 'disco'], ['로봇 행진곡', 'march'], ['반짝 질주', 'run']])],
      ...stmt, colour: C.robot, tooltip: '노트북 스피커로 음악이 나오고 로봇이 춤춰요 (약 30초)' },
    { type: 'pp_pen', message0: '펜 %1', args0: [dd('D', [['내리기', '1'], ['올리기', '0']])], ...stmt, colour: C.robot },

    /* ---------- 모터 ---------- */
    { type: 'pp_motor_speed', message0: '%1%2 모터의 속도를 %3 로 회전하기', args0: [CL, CUBE_ALL, num('SPEED')], inputsInline: true, ...stmt, colour: C.motor,
      tooltip: '-100 ~ 100 (0이면 멈춤). 멈추라고 할 때까지 계속 돕니다.' },
    { type: 'pp_motor_angle', message0: '%1%2 모터를 %3 방향으로 %4 도 회전하기', args0: [CL, CUBE_ALL, dd('DIR', LODIRECT), num('DEG')], inputsInline: true, ...stmt, colour: C.motor },
    { type: 'pp_motor_stop', message0: '%1%2 모터 멈추기', args0: [CL, CUBE_ALL], ...stmt, colour: C.motor },

    /* ---------- 매트릭스 ---------- */
    { type: 'pp_matrix', message0: '%1%2 매트릭스 %3 도로 %4 보여주기',
      args0: [CL, CUBE, dd('ANGLE', [['0', '0'], ['90', '90'], ['180', '180'], ['-90', '-90']]), { type: 'field_matrix', name: 'M' }], ...stmt, colour: C.matrix },
    { type: 'pp_matrix_pixel', message0: '%1%2 매트릭스 x: %3 y: %4 %5', args0: [CL, CUBE, num('X'), num('Y'), dd('ON', [['켜기', '1'], ['끄기', '0']])],
      inputsInline: true, ...stmt, colour: C.matrix, tooltip: 'x, y 는 0 ~ 7' },
    { type: 'pp_matrix_text', message0: '%1%2 매트릭스 글자 %3 를 보여주기', args0: [CL, CUBE, any('TEXT')], inputsInline: true, ...stmt, colour: C.matrix,
      tooltip: '영어·숫자·기호만 (최대 20자). 한글은 표시되지 않아요.' },
    { type: 'pp_matrix_clear', message0: '%1%2 매트릭스 화면 지우기', args0: [CL, CUBE], ...stmt, colour: C.matrix },

    /* ---------- LED ---------- */
    { type: 'pp_led', message0: '%1%2 LED를 %3 색으로 바꾸기', args0: [CL, CUBE_ALL, dd('COLOR', COLORS)], ...stmt, colour: C.led },
    { type: 'pp_led_rgb', message0: '%1%2 LED 빨강 %3 초록 %4 파랑 %5 으로 바꾸기', args0: [CL, CUBE_ALL, num('R'), num('G'), num('B')],
      inputsInline: true, ...stmt, colour: C.led, tooltip: '각 0 ~ 255' },

    /* ---------- 소리 ---------- */
    { type: 'pp_note', message0: '%1%2 %3 번 음을 %4 박자로 연주하기', args0: [CL, CUBE, dd('NOTE', NOTES), num('BEATS')], inputsInline: true, ...stmt, colour: C.sound },
    { type: 'pp_note_num', message0: '%1%2 %3 번 음을 %4 박자로 연주하기', args0: [CL, CUBE, num('NOTE'), num('BEATS')], inputsInline: true, ...stmt, colour: C.sound,
      tooltip: '음 번호 45(라) ~ 72(높은 도), 0은 무음' },
    { type: 'pp_rest', message0: '%1%2 %3 박자 쉬기', args0: [CL, CUBE, num('BEATS')], inputsInline: true, ...stmt, colour: C.sound },
    { type: 'pp_tempo', message0: '%1%2 악보 빠르기를 %3 (으)로 정하기', args0: [CL, CUBE, num('T')], inputsInline: true, ...stmt, colour: C.sound, tooltip: '20 ~ 500 (기본 60)' },
    { type: 'pp_get_tempo', message0: '%1%2 악보 빠르기', args0: [CL, CUBE], output: 'Number', colour: C.sound },

    /* ---------- 서보 ---------- */
    { type: 'pp_servo', message0: '%1%2 서보 모터 %3 도로 정하기', args0: [CL, CUBE, num('DEG')], inputsInline: true, ...stmt, colour: C.servo, tooltip: '0 ~ 180도' },

    /* ---------- 센서 ---------- */
    { type: 'pp_button', message0: '%1%2의 버튼이 눌렸는가?', args0: [CL, CUBE], output: 'Boolean', colour: C.sensor },
    { type: 'pp_is_tilted', message0: '%1%2(이)가 %3 (으)로 기울어졌는가?', args0: [CL, CUBE, dd('DIR', SHAPES_I)], output: 'Boolean', colour: C.sensor },
    { type: 'pp_tilt', message0: '%1%2 %3 방향 기울기', args0: [CL, CUBE, dd('DIR', SHAPES_I)], output: 'Number', colour: C.sensor, tooltip: '-90 ~ 90' },
    { type: 'pp_sensor', message0: '%1%2 %3 센서 값', args0: [CL, CUBE, dd('S', SENSORS)], output: 'Number', colour: C.sensor,
      tooltip: '근접은 큐브 기본 센서, 나머지는 큐브에 꽂은 확장 센서 값' },
    { type: 'pp_battery', message0: '%1%2 배터리(%)', args0: [CL, CUBE], output: 'Number', colour: C.sensor, tooltip: '펌웨어 1.0.4.85 이상에서 표시 (-1이면 알 수 없음)' },

    /* ---------- AI 카메라 (손·얼굴 인식) ---------- */
    { type: 'pp_cam_start', message0: '📷 카메라 켜고 %1 시작하기', args0: [dd('MODE', [['✋ 손 인식', 'hand'], ['🙂 얼굴 인식', 'face']])], ...stmt, colour: C.ai,
      tooltip: '노트북 카메라로 손 모양이나 얼굴 방향을 알아봐요 (처음엔 인식 파일을 받느라 몇 초 걸려요)' },
    { type: 'pp_cam_stop', message0: '📷 카메라 끄기', ...stmt, colour: C.ai },
    { type: 'pp_hand_is', message0: '손 모양이 %1 인가?', args0: [dd('G', [['✋ 손바닥', 'open'], ['✊ 주먹', 'fist'], ['👍 엄지 위', 'thumb_up'], ['👎 엄지 아래', 'thumb_down'], ['✌️ 브이', 'victory'], ['☝️ 검지', 'point']])],
      output: 'Boolean', colour: C.ai },
    { type: 'pp_hand_seen', message0: '손이 보이는가?', output: 'Boolean', colour: C.ai },
    { type: 'pp_hand_pos', message0: '손 위치 %1', args0: [dd('A', [['가로 (왼쪽 0 ~ 오른쪽 100)', 'x'], ['세로 (위 0 ~ 아래 100)', 'y']])], output: 'Number', colour: C.ai },
    { type: 'pp_face_is', message0: '얼굴 방향이 %1 인가?', args0: [dd('D', [['⬅️ 왼쪽', 'left'], ['➡️ 오른쪽', 'right'], ['⬆️ 위', 'up'], ['⬇️ 아래', 'down'], ['🙂 정면', 'center']])],
      output: 'Boolean', colour: C.ai },
    { type: 'pp_face_mouth', message0: '입을 벌렸는가?', output: 'Boolean', colour: C.ai },
    { type: 'pp_face_val', message0: '고개 %1 각도', args0: [dd('A', [['좌우 (왼쪽 +)', 'yaw'], ['위아래 (위 +)', 'pitch']])], output: 'Number', colour: C.ai },

    /* ---------- 아두이노 확장 ---------- */
    { type: 'pp_ard_analog', message0: '%1%2 아두이노 %3 센서 값', args0: [CL, CUBE, dd('PORT', ANALOG)], output: 'Number', colour: C.ext },
    { type: 'pp_ard_digital', message0: '%1%2 아두이노 디지털 %3 번 포트를 %4 하기', args0: [CL, CUBE, dd('PORT', DIGITAL), dd('ON', [['켜기', '1'], ['끄기', '0']])], ...stmt, colour: C.ext },
  ];

  // 큐브 2~4개: 한 번에 여러 모터·화음
  for (const n of [2, 3, 4]) {
    let m = '모터를 지정된 속도로 회전하기', a = [];
    for (let i = 1; i <= n; i++) { m += ` 큐브${i}: %${i}`; a.push(num('S' + i)); }
    defs.push({ type: 'pp_multi_speed' + n, message0: m, args0: a, inputsInline: true, ...stmt, colour: C.motor, tooltip: '-100 ~ 100' });

    m = '모터를 지정된 각도만큼 회전하기'; a = [];
    for (let i = 1; i <= n; i++) { m += ` 모터${i}: %${a.length + 1} 방향으로 %${a.length + 2} 도`; a.push(dd('D' + i, LODIRECT), num('A' + i)); }
    defs.push({ type: 'pp_multi_angle' + n, message0: m, args0: a, inputsInline: true, ...stmt, colour: C.motor });

    m = '큐브를 연주하기'; a = [];
    for (let i = 1; i <= n; i++) { m += ` 큐브${i}: %${i}`; a.push(dd('N' + i, NOTES)); }
    m += ` %${n + 1} 박자로 연주하기`; a.push(num('BEATS'));
    defs.push({ type: 'pp_chord' + n, message0: m, args0: a, inputsInline: true, ...stmt, colour: C.sound });
  }
  Blockly.defineBlocksWithJsonArray(defs);

  // 시작·이벤트 블록을 모자 모양으로
  for (const t of ['pp_start', 'pp_when_button', 'pp_when_tilted']) {
    Blockly.Blocks[t].init = (function (orig) { return function () { orig.call(this); this.hat = 'cap'; }; })(Blockly.Blocks[t].init);
  }

  /** 큐브가 1개면 "큐브 [1]" 칸을 숨겨서 원본 G1 블록처럼 보이게 */
  window.PP_refreshCubeFields = function (ws) {
    const show = cubeCount() > 1;
    for (const b of ws.getAllBlocks(false)) {
      const cl = b.getField('CL'), cf = b.getField('CUBE');
      if (!cl || !cf) continue;
      cl.setVisible(show); cf.setVisible(show);
      if (!show && cf.getValue() !== '1') cf.setValue('1');
      if (b.rendered) b.render();
    }
  };

  /* ===================== 자바스크립트 (실행용) ===================== */
  const v = (b, n, d = '0') => JS.valueToCode(b, n, JO.NONE) || d;
  const q = (s) => JSON.stringify(s);
  const cube = (b) => q(b.getFieldValue('CUBE') || '1');
  const J = JS.forBlock;

  J['pp_start'] = () => '';
  J['pp_when_button'] = () => '';
  J['pp_when_tilted'] = () => '';
  J['pp_wait'] = (b) => `await pp.wait(${v(b, 'SEC')});\n`;
  J['pp_forever'] = (b) => `while (true) {\n${JS.addLoopTrap(JS.statementToCode(b, 'DO'), b)}}\n`;
  J['pp_wait_until'] = (b) => `while (!(${v(b, 'COND', 'false')})) { await __trap(); }\n`;
  J['pp_stop_all'] = () => `await __stopAll();\n`;

  J['pp_robot_move'] = (b) => `await pp.robotMove(${b.getFieldValue('DIR')}, ${v(b, 'CM', '10')});\n`;
  J['pp_robot_rotate'] = (b) => `await pp.robotRotate(${q(b.getFieldValue('DIR'))}, ${v(b, 'DEG', '90')});\n`;
  J['pp_robot_wheels'] = (b) => `await pp.robotWheels(${v(b, 'L')}, ${v(b, 'R')});\n`;
  J['pp_robot_wheel'] = (b) => `await pp.robotWheel(${q(b.getFieldValue('W'))}, ${v(b, 'S')});\n`;
  J['pp_robot_stop'] = () => `await pp.stopMotors("all");\n`;
  J['pp_draw_shape'] = (b) => `await pp.drawShape(${q(b.getFieldValue('S'))});\n`;
  J['pp_dance'] = (b) => `await pp.dance(${q(b.getFieldValue('SONG'))});\n`;
  J['pp_pen'] = (b) => `await pp.pen(${b.getFieldValue('D') === '1'});\n`;

  J['pp_motor_speed'] = (b) => `await pp.motorSpeed(${cube(b)}, ${v(b, 'SPEED')});\n`;
  J['pp_motor_angle'] = (b) => `await pp.motorAngle(${cube(b)}, ${b.getFieldValue('DIR')}, ${v(b, 'DEG', '90')});\n`;
  J['pp_motor_stop'] = (b) => `await pp.stopMotors(${cube(b)});\n`;
  for (const n of [2, 3, 4]) {
    J['pp_multi_speed' + n] = (b) => `await pp.multiMotorSpeed([${Array.from({ length: n }, (_, i) => v(b, 'S' + (i + 1))).join(', ')}]);\n`;
    J['pp_multi_angle' + n] = (b) => `await pp.multiMotorAngle([${Array.from({ length: n }, (_, i) => `[${b.getFieldValue('D' + (i + 1))}, ${v(b, 'A' + (i + 1))}]`).join(', ')}]);\n`;
    J['pp_chord' + n] = (b) => `await pp.chord([${Array.from({ length: n }, (_, i) => b.getFieldValue('N' + (i + 1))).join(', ')}], ${v(b, 'BEATS', '1')});\n`;
  }

  J['pp_matrix'] = (b) => `await pp.matrix(${cube(b)}, ${q(b.getFieldValue('ANGLE'))}, ${q(b.getFieldValue('M'))});\n`;
  J['pp_matrix_pixel'] = (b) => `await pp.matrixPixel(${cube(b)}, ${v(b, 'X')}, ${v(b, 'Y')}, ${b.getFieldValue('ON')});\n`;
  J['pp_matrix_text'] = (b) => `await pp.matrixText(${cube(b)}, ${v(b, 'TEXT', '""')});\n`;
  J['pp_matrix_clear'] = (b) => `await pp.matrixClear(${cube(b)});\n`;

  J['pp_led'] = (b) => `await pp.led(${cube(b)}, ${q(b.getFieldValue('COLOR'))});\n`;
  J['pp_led_rgb'] = (b) => `await pp.led(${cube(b)}, __rgb(${v(b, 'R')}, ${v(b, 'G')}, ${v(b, 'B')}));\n`;

  J['pp_note'] = (b) => `await pp.playNote(${cube(b)}, ${b.getFieldValue('NOTE')}, ${v(b, 'BEATS', '1')});\n`;
  J['pp_note_num'] = (b) => `await pp.playNote(${cube(b)}, ${v(b, 'NOTE', '60')}, ${v(b, 'BEATS', '1')});\n`;
  J['pp_rest'] = (b) => `await pp.rest(${cube(b)}, ${v(b, 'BEATS', '1')});\n`;
  J['pp_tempo'] = (b) => `pp.setTempo(${cube(b)}, ${v(b, 'T', '60')});\n`;
  J['pp_get_tempo'] = (b) => [`pp.getTempo(${cube(b)})`, JO.FUNCTION_CALL];

  J['pp_servo'] = (b) => `await pp.servo(${cube(b)}, ${v(b, 'DEG', '90')});\n`;

  J['pp_button'] = (b) => [`pp.isButton(${cube(b)})`, JO.FUNCTION_CALL];
  J['pp_is_tilted'] = (b) => [`pp.isTilted(${cube(b)}, ${q(b.getFieldValue('DIR'))})`, JO.FUNCTION_CALL];
  J['pp_tilt'] = (b) => [`pp.tilt(${cube(b)}, ${q(b.getFieldValue('DIR'))})`, JO.FUNCTION_CALL];
  J['pp_sensor'] = (b) => [`pp.sensor(${cube(b)}, ${q(b.getFieldValue('S'))})`, JO.FUNCTION_CALL];
  J['pp_battery'] = (b) => [`pp.battery(${cube(b)})`, JO.FUNCTION_CALL];
  J['pp_cam_start'] = (b) => `await __cam(${q(b.getFieldValue('MODE'))});\n`;
  J['pp_cam_stop'] = () => `await __camStop();\n`;
  J['pp_hand_is'] = (b) => [`(PPVision.state.hand.seen && PPVision.state.hand.gesture === ${q(b.getFieldValue('G'))})`, JO.LOGICAL_AND];
  J['pp_hand_seen'] = () => ['PPVision.state.hand.seen', JO.MEMBER];
  J['pp_hand_pos'] = (b) => [`PPVision.state.hand.${b.getFieldValue('A')}`, JO.MEMBER];
  J['pp_face_is'] = (b) => [`(PPVision.state.face.seen && PPVision.state.face.dir === ${q(b.getFieldValue('D'))})`, JO.LOGICAL_AND];
  J['pp_face_mouth'] = () => ['(PPVision.state.face.seen && PPVision.state.face.mouthOpen)', JO.LOGICAL_AND];
  J['pp_face_val'] = (b) => [`PPVision.state.face.${b.getFieldValue('A')}`, JO.MEMBER];
  J['pp_ard_analog'] = (b) => [`pp.arduinoAnalog(${cube(b)}, ${q(b.getFieldValue('PORT'))})`, JO.FUNCTION_CALL];
  J['pp_ard_digital'] = (b) => `await pp.arduinoDigital(${cube(b)}, ${q(b.getFieldValue('PORT'))}, ${b.getFieldValue('ON')});\n`;

  // 함수(프로시저)를 async 로
  const origCallNo = J['procedures_callnoreturn'];
  J['procedures_callnoreturn'] = function (b, g) { return 'await ' + origCallNo.call(this, b, g); };
  const origCallRet = J['procedures_callreturn'];
  J['procedures_callreturn'] = function (b, g) { const r = origCallRet.call(this, b, g); return ['(await ' + r[0] + ')', JO.ATOMIC]; };

  /* ===================== 파이썬 (보기용) ===================== */
  const pv = (b, n, d = '0') => PY.valueToCode(b, n, PO.NONE) || d;
  const P = PY.forBlock;
  const pq = (s) => `'${s}'`;
  const pc = (b) => (b.getFieldValue('CUBE') === 'all' ? "'all'" : (b.getFieldValue('CUBE') || '1'));
  const colorName = (hex) => (COLORS.find(c => c[1] === hex) || ['', hex])[0].replace(/^\S+\s/, '');
  const shape = (b) => pq(b.getFieldValue('DIR'));

  P['pp_start'] = () => '# ▶ 시작하기를 클릭했을 때\n';
  P['pp_when_button'] = (b) => `# 큐브${pc(b)} 버튼을 눌렀을 때\n`;
  P['pp_when_tilted'] = (b) => `# 큐브${pc(b)} 기울였을 때 (${b.getFieldValue('DIR')})\n`;
  P['pp_wait'] = (b) => `time.sleep(${pv(b, 'SEC')})\n`;
  P['pp_forever'] = (b) => `while True:\n${PY.statementToCode(b, 'DO') || PY.INDENT + 'pass\n'}`;
  P['pp_wait_until'] = (b) => `while not (${pv(b, 'COND', 'False')}):\n${PY.INDENT}pass\n`;
  P['pp_stop_all'] = () => `robot.stop_all()\n`;

  P['pp_robot_move'] = (b) => `robot.move(${b.getFieldValue('DIR') === '1' ? '' : '-'}${pv(b, 'CM', '10')})  # cm\n`;
  P['pp_robot_rotate'] = (b) => `robot.turn(${pq(b.getFieldValue('DIR'))}, ${pv(b, 'DEG', '90')})\n`;
  P['pp_robot_wheels'] = (b) => `robot.wheels(${pv(b, 'L')}, ${pv(b, 'R')})\n`;
  P['pp_robot_wheel'] = (b) => `robot.wheel(${pq(b.getFieldValue('W'))}, ${pv(b, 'S')})\n`;
  P['pp_robot_stop'] = () => `robot.stop()\n`;
  P['pp_draw_shape'] = (b) => `robot.draw(${pq(b.getFieldValue('S'))})\n`;
  P['pp_dance'] = (b) => `robot.dance(${pq(b.getFieldValue('SONG'))})\n`;
  P['pp_pen'] = (b) => `robot.pen_${b.getFieldValue('D') === '1' ? 'down' : 'up'}()\n`;

  P['pp_motor_speed'] = (b) => `robot.motor_speed(${pc(b)}, ${pv(b, 'SPEED')})\n`;
  P['pp_motor_angle'] = (b) => `robot.motor_angle(${pc(b)}, ${b.getFieldValue('DIR') === '1' ? "'cw'" : "'ccw'"}, ${pv(b, 'DEG', '90')})\n`;
  P['pp_motor_stop'] = (b) => `robot.motor_stop(${pc(b)})\n`;
  for (const n of [2, 3, 4]) {
    P['pp_multi_speed' + n] = (b) => `robot.motor_speeds(${Array.from({ length: n }, (_, i) => pv(b, 'S' + (i + 1))).join(', ')})\n`;
    P['pp_multi_angle' + n] = (b) => `robot.motor_angles(${Array.from({ length: n }, (_, i) => `(${b.getFieldValue('D' + (i + 1)) === '1' ? "'cw'" : "'ccw'"}, ${pv(b, 'A' + (i + 1))})`).join(', ')})\n`;
    P['pp_chord' + n] = (b) => `robot.chord([${Array.from({ length: n }, (_, i) => b.getFieldValue('N' + (i + 1))).join(', ')}], ${pv(b, 'BEATS', '1')})\n`;
  }
  P['pp_matrix'] = (b) => {
    const m = b.getFieldValue('M');
    const rows = Array.from({ length: 8 }, (_, i) => `    '${m.slice(i * 8, i * 8 + 8)}',`).join('\n');
    return `robot.matrix(${pc(b)}, [\n${rows}\n], angle=${b.getFieldValue('ANGLE')})\n`;
  };
  P['pp_matrix_pixel'] = (b) => `robot.pixel(${pc(b)}, ${pv(b, 'X')}, ${pv(b, 'Y')}, ${b.getFieldValue('ON') === '1' ? 'True' : 'False'})\n`;
  P['pp_matrix_text'] = (b) => `robot.text(${pc(b)}, ${pv(b, 'TEXT', "''")})\n`;
  P['pp_matrix_clear'] = (b) => `robot.clear(${pc(b)})\n`;
  P['pp_led'] = (b) => `robot.led(${pc(b)}, ${pq(colorName(b.getFieldValue('COLOR')))})\n`;
  P['pp_led_rgb'] = (b) => `robot.led(${pc(b)}, (${pv(b, 'R')}, ${pv(b, 'G')}, ${pv(b, 'B')}))\n`;
  P['pp_note'] = (b) => `robot.note(${pc(b)}, ${b.getFieldValue('NOTE')}, ${pv(b, 'BEATS', '1')})\n`;
  P['pp_note_num'] = (b) => `robot.note(${pc(b)}, ${pv(b, 'NOTE', '60')}, ${pv(b, 'BEATS', '1')})\n`;
  P['pp_rest'] = (b) => `robot.rest(${pc(b)}, ${pv(b, 'BEATS', '1')})\n`;
  P['pp_tempo'] = (b) => `robot.tempo(${pc(b)}, ${pv(b, 'T', '60')})\n`;
  P['pp_get_tempo'] = (b) => [`robot.get_tempo(${pc(b)})`, PO.FUNCTION_CALL];
  P['pp_servo'] = (b) => `robot.servo(${pc(b)}, ${pv(b, 'DEG', '90')})\n`;
  P['pp_button'] = (b) => [`robot.button(${pc(b)})`, PO.FUNCTION_CALL];
  P['pp_is_tilted'] = (b) => [`robot.is_tilted(${pc(b)}, ${shape(b)})`, PO.FUNCTION_CALL];
  P['pp_tilt'] = (b) => [`robot.tilt(${pc(b)}, ${shape(b)})`, PO.FUNCTION_CALL];
  P['pp_sensor'] = (b) => [`robot.sensor(${pc(b)}, ${pq(b.getFieldValue('S'))})`, PO.FUNCTION_CALL];
  P['pp_battery'] = (b) => [`robot.battery(${pc(b)})`, PO.FUNCTION_CALL];
  P['pp_cam_start'] = (b) => `camera.start(${pq(b.getFieldValue('MODE'))})\n`;
  P['pp_cam_stop'] = () => `camera.stop()\n`;
  P['pp_hand_is'] = (b) => [`camera.hand_is(${pq(b.getFieldValue('G'))})`, PO.FUNCTION_CALL];
  P['pp_hand_seen'] = () => ['camera.hand_seen()', PO.FUNCTION_CALL];
  P['pp_hand_pos'] = (b) => [`camera.hand_${b.getFieldValue('A')}()`, PO.FUNCTION_CALL];
  P['pp_face_is'] = (b) => [`camera.face_is(${pq(b.getFieldValue('D'))})`, PO.FUNCTION_CALL];
  P['pp_face_mouth'] = () => ['camera.mouth_open()', PO.FUNCTION_CALL];
  P['pp_face_val'] = (b) => [`camera.face_${b.getFieldValue('A')}()`, PO.FUNCTION_CALL];
  P['pp_ard_analog'] = (b) => [`robot.analog(${pc(b)}, ${pq(b.getFieldValue('PORT'))})`, PO.FUNCTION_CALL];
  P['pp_ard_digital'] = (b) => `robot.digital(${pc(b)}, ${pq(b.getFieldValue('PORT'))}, ${b.getFieldValue('ON') === '1' ? 'True' : 'False'})\n`;

  /* ===================== 도구 상자 (모델에 따라 바뀜) ===================== */
  const N = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const T = (s) => ({ shadow: { type: 'text', fields: { TEXT: s } } });
  const blk = (type, inputs, fields) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}), ...(fields ? { fields } : {}) });
  const label = (text) => ({ kind: 'label', text });

  window.PP_buildToolbox = function (model) {
    const info = PingPong.MODELS[model];
    const n = info.count;
    const cats = [];
    cats.push({ kind: 'category', name: '시작', colour: C.start, contents: [
      blk('pp_start'), blk('pp_when_button'), blk('pp_when_tilted'),
      blk('pp_wait', { SEC: N(1) }), blk('pp_forever'),
      blk('controls_repeat_ext', { TIMES: N(4) }),
      blk('controls_if'), { kind: 'block', type: 'controls_if', extraState: { hasElse: true } },
      blk('pp_wait_until'), blk('controls_whileUntil'), blk('pp_stop_all'),
    ] });
    if (info.robot) {
      const c = [label(`${info.name} 전용 — 1번 큐브가 왼쪽 바퀴, 2번이 오른쪽 바퀴`),
        blk('pp_robot_move', { CM: N(10) }), blk('pp_robot_rotate', { DEG: N(90) }),
        blk('pp_robot_wheels', { L: N(50), R: N(50) }), blk('pp_robot_wheel', { S: N(50) }), blk('pp_robot_stop'),
        label('공연'), blk('pp_draw_shape'), blk('pp_dance')];
      if (info.pen) c.push(blk('pp_pen'));
      cats.push({ kind: 'category', name: '바퀴', colour: C.robot, contents: c });
    }
    const motor = [blk('pp_motor_speed', { SPEED: N(50) }), blk('pp_motor_angle', { DEG: N(90) })];
    if (n > 1) motor.push(blk('pp_multi_speed' + n, Object.fromEntries(Array.from({ length: n }, (_, i) => ['S' + (i + 1), N(50)]))),
      blk('pp_multi_angle' + n, Object.fromEntries(Array.from({ length: n }, (_, i) => ['A' + (i + 1), N(90)]))));
    motor.push(blk('pp_motor_stop'));
    cats.push({ kind: 'category', name: '모터', colour: C.motor, contents: motor });
    cats.push({ kind: 'category', name: '매트릭스', colour: C.matrix, contents: [
      label('그림을 누르면 8×8 칸을 직접 그릴 수 있어요'),
      blk('pp_matrix'), blk('pp_matrix_pixel', { X: N(0), Y: N(0) }), blk('pp_matrix_text', { TEXT: T('HELLO') }), blk('pp_matrix_clear'),
    ] });
    cats.push({ kind: 'category', name: 'LED', colour: C.led, contents: [
      blk('pp_led'), blk('pp_led_rgb', { R: N(255), G: N(0), B: N(0) }),
    ] });
    const snd = [blk('pp_note', { BEATS: N(1) }, { NOTE: '60' }), blk('pp_note_num', { NOTE: N(60), BEATS: N(0.5) })];
    if (n > 1) snd.push(blk('pp_chord' + n, { BEATS: N(1) }, Object.fromEntries(Array.from({ length: n }, (_, i) => ['N' + (i + 1), String([60, 64, 67, 72][i])]))));
    snd.push(blk('pp_rest', { BEATS: N(1) }), blk('pp_tempo', { T: N(60) }), blk('pp_get_tempo'));
    cats.push({ kind: 'category', name: '소리', colour: C.sound, contents: snd });
    cats.push({ kind: 'category', name: '서보', colour: C.servo, contents: [
      label('큐브에 서보 모터를 연결했을 때'), blk('pp_servo', { DEG: N(90) }),
    ] });
    cats.push({ kind: 'category', name: '센서', colour: C.sensor, contents: [
      blk('pp_button'), blk('pp_is_tilted'), blk('pp_tilt'), blk('pp_sensor'), blk('pp_battery'),
    ] });
    cats.push({ kind: 'category', name: 'AI 카메라', colour: C.ai, contents: [
      label('노트북 카메라로 손 모양·얼굴 방향 알아보기'),
      blk('pp_cam_start'), blk('pp_cam_stop'),
      label('손 인식'), blk('pp_hand_is'), blk('pp_hand_seen'), blk('pp_hand_pos'),
      label('얼굴 인식'), blk('pp_face_is'), blk('pp_face_mouth'), blk('pp_face_val'),
    ] });
    cats.push({ kind: 'category', name: '아두이노', colour: C.ext, contents: [
      label('큐브에 아두이노 확장 보드를 연결했을 때'), blk('pp_ard_analog'), blk('pp_ard_digital'),
    ] });
    cats.push({ kind: 'sep' });
    cats.push({ kind: 'category', name: '판단', categorystyle: 'logic_category', contents: [
      blk('logic_compare'), blk('logic_operation'), blk('logic_negate'), blk('logic_boolean'),
    ] });
    cats.push({ kind: 'category', name: '연산', categorystyle: 'math_category', contents: [
      blk('math_number'), blk('math_arithmetic', { A: N(1), B: N(1) }), blk('math_random_int', { FROM: N(1), TO: N(10) }),
      blk('math_round'), blk('math_modulo', { DIVIDEND: N(10), DIVISOR: N(3) }), blk('text'), blk('text_join'),
    ] });
    cats.push({ kind: 'category', name: '변수', categorystyle: 'variable_category', custom: 'VARIABLE' });
    cats.push({ kind: 'category', name: '함수', categorystyle: 'procedure_category', custom: 'PROCEDURE' });
    return { kind: 'categoryToolbox', contents: cats };
  };

  /* ===================== 코드 만들기 ===================== */
  const HATS = ['pp_start', 'pp_when_button', 'pp_when_tilted'];
  window.PP_CODE = {
    // 실행용: 시작 블록마다 하나의 흐름, 버튼·기울기 블록은 "조건이 생길 때마다" 반복
    javascript(ws) {
      JS.STATEMENT_PREFIX = 'await __hl(%1);\n';
      JS.INFINITE_LOOP_TRAP = 'await __trap();\n';
      JS.init(ws);
      const threads = [];
      for (const b of ws.getTopBlocks(true)) {
        if (!b.isEnabled()) continue;
        if (HATS.includes(b.type)) {
          let body = JS.blockToCode(b);
          if (b.type !== 'pp_start') {
            const cond = b.type === 'pp_when_button'
              ? `pp.isButton(${cube(b)})`
              : `pp.isTilted(${cube(b)}, ${q(b.getFieldValue('DIR'))})`;
            body = `while (true) {\n  while (!(${cond})) { await __trap(); }\n${body}  while (${cond}) { await __trap(); }\n}\n`;
          }
          threads.push(body);
        } else if (b.type.startsWith('procedures_def')) JS.blockToCode(b);
      }
      const body = threads.length
        ? 'await Promise.all([\n' + threads.map(t => '(async () => {\n' + t + '})()').join(',\n') + '\n]);\n'
        : '';
      const names = new Set();
      const [a, c] = Blockly.Procedures.allProcedures(ws);
      for (const p of [...a, ...c]) names.add(JS.getProcedureName ? JS.getProcedureName(p[0]) : p[0]);
      let code = JS.finish(body);
      code = code.replace(/^function ([^\s(]+)\(/gm, (m, name) => (names.has(name) ? 'async function ' : 'function ') + name + '(');
      JS.STATEMENT_PREFIX = null;
      JS.INFINITE_LOOP_TRAP = null;
      return { code, threads: threads.length };
    },
    python(ws) {
      const code = PY.workspaceToCode(ws);
      const cam = /camera\./.test(code) ? 'from ai_camera import Camera\ncamera = Camera()\n' : '';
      return 'import time\nfrom pingpong import PingPong\nrobot = PingPong()\n' + cam + '\n' + code;
    },
    javascriptView(ws) {
      const { code } = this.javascript(ws);
      return code.replace(/^\s*await __hl\('.*?'\);\n/gm, '').replace(/^\s*await __trap\(\);\n/gm, '');
    },
  };
})();

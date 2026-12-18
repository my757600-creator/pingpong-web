/* 핑퐁로봇 웹 코딩 - 화면 동작 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const STORAGE_KEY = 'pingpong-web-project';
  const MODEL_KEY = 'pingpong-web-model';
  const GID_KEY = 'pingpong-web-groupid';
  const bot = new PingPong();
  window.bot = bot; // 블록 메뉴·개발자 도구에서 사용

  const lsGet = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  /* ---------------- 알림 ---------------- */
  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('error', isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  /* ---------------- 모델 ---------------- */
  const savedModel = lsGet(MODEL_KEY, 'g1');
  bot.setModel(PingPong.MODELS[savedModel] ? savedModel : 'g1');
  bot.groupId = (lsGet(GID_KEY, '00') || '00').padStart(2, '0').slice(0, 2);

  /* ---------------- 블록 작업공간 ---------------- */
  const workspace = Blockly.inject('blocklyDiv', {
    toolbox: PP_buildToolbox(bot.model),
    media: 'lib/blockly/media/',
    renderer: 'zelos',
    grid: { spacing: 24, length: 3, colour: '#dde3ee', snap: true },
    zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4, scaleSpeed: 1.15 },
    trashcan: true,
    move: { scrollbars: true, drag: true, wheel: false },
  });

  const N = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  function defaultProject(model) {
    const info = PingPong.MODELS[model];
    const chain = (list) => list.reduceRight((next, b) => (next ? { ...b, next: { block: next } } : b), null);
    const list = [{ type: 'pp_led', fields: { CUBE: info.count > 1 ? 'all' : '1', COLOR: '#00ff00' } },
      { type: 'pp_matrix', fields: { CUBE: '1', ANGLE: '0', M: PP_PRESETS['웃음'] } }];
    if (info.robot) {
      list.push({ type: 'pp_robot_move', fields: { DIR: '1' }, inputs: { CM: N(10) } },
        { type: 'pp_robot_rotate', fields: { DIR: 'right' }, inputs: { DEG: N(90) } });
    } else {
      list.push({ type: 'pp_motor_angle', fields: { CUBE: info.count > 1 ? 'all' : '1', DIR: '1' }, inputs: { DEG: N(90) } });
    }
    list.push({ type: 'pp_note', fields: { CUBE: '1', NOTE: '60' }, inputs: { BEATS: N(1) } });
    return { app: 'pingpong-web', model,
      workspace: { blocks: { languageVersion: 0, blocks: [{ type: 'pp_start', x: 60, y: 60, next: { block: chain(list) } }] } } };
  }

  function loadWorkspace(json) {
    workspace.clear();
    try { Blockly.serialization.workspaces.load(json, workspace); }
    catch (e) { console.error(e); toast('파일을 읽지 못했어요', true); }
    PP_refreshCubeFields(workspace);
  }
  const saveJSON = () => ({ app: 'pingpong-web', model: bot.model, workspace: Blockly.serialization.workspaces.save(workspace) });

  function applyModel(model, { keepBlocks = true } = {}) {
    const cur = keepBlocks ? Blockly.serialization.workspaces.save(workspace) : null;
    bot.setModel(model);
    lsSet(MODEL_KEY, model);
    $('#modelLabel').textContent = bot.info.name;
    workspace.updateToolbox(PP_buildToolbox(model));
    if (cur) loadWorkspace(cur);
    buildRemote();
    buildSensorCards();
    renderModelGrid();
    buildShow();
  }

  // 시작할 때 불러오기
  try {
    const saved = JSON.parse(lsGet(STORAGE_KEY, 'null'));
    if (saved && saved.workspace) {
      if (saved.model && PingPong.MODELS[saved.model]) { bot.setModel(saved.model); workspace.updateToolbox(PP_buildToolbox(saved.model)); }
      loadWorkspace(saved.workspace);
    } else loadWorkspace(defaultProject(bot.model).workspace);
  } catch (e) { loadWorkspace(defaultProject(bot.model).workspace); }
  $('#modelLabel').textContent = bot.info.name;

  let saveTimer;
  workspace.addChangeListener((e) => {
    if (e.type === Blockly.Events.BLOCK_CREATE) PP_refreshCubeFields(workspace);
    if (e.isUiEvent) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { lsSet(STORAGE_KEY, JSON.stringify(saveJSON())); updateCode(); }, 300);
  });
  // 도구 상자 블록도 큐브 1개면 "큐브 1" 숨기기
  workspace.addChangeListener((e) => {
    if (e.type === Blockly.Events.TOOLBOX_ITEM_SELECT) setTimeout(() => {
      const f = workspace.getToolbox()?.getFlyout()?.getWorkspace();
      if (f) { PP_refreshCubeFields(f); workspace.getToolbox().getFlyout().reflow?.(); }
    }, 0);
  });

  /* ---------------- 실행 / 정지 ---------------- */
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  let running = false;
  const rgb = (r, g, b) => '#' + [r, g, b].map(x => ('0' + Math.max(0, Math.min(255, Math.round(Number(x) || 0))).toString(16)).slice(-2)).join('');

  async function run() {
    if (running) return;
    if (!bot.connected) { toast('먼저 [핑퐁 연결] 버튼을 눌러 주세요', true); return; }
    const { code, threads } = PP_CODE.javascript(workspace);
    if (!threads) { toast('"▶ 시작하기를 클릭했을 때" 블록 아래에 블록을 붙여 주세요', true); return; }
    running = true;
    $('#btnRun').classList.add('running');
    bot.begin();
    try { PPShow.unlockAudio(); } catch (e) {}
    const trap = async () => { if (bot.stopped) throw new PingPong.StopError(); await new Promise(r => setTimeout(r, 10)); };
    const hl = async (id) => { if (bot.stopped) throw new PingPong.StopError(); workspace.highlightBlock(id); };
    const stopAll = async () => { await stop(); throw new PingPong.StopError(); };
    try {
      const fn = new AsyncFunction('pp', '__trap', '__hl', '__stopAll', '__rgb', '__cam', '__camStop', code);
      await fn(bot, trap, hl, stopAll, rgb, camStart, camStop);
    } catch (e) {
      if (!(e instanceof PingPong.StopError) && e.message !== 'STOP') {
        console.error(e, '\n' + code);
        toast('실행 오류: ' + e.message, true);
      }
    } finally {
      running = false;
      $('#btnRun').classList.remove('running');
      workspace.highlightBlock(null);
    }
  }
  async function stop() {
    try { PPShow.stopMusic(); } catch (e) {}
    try { if (aiDrive) setAiDrive(false); } catch (e) {}
    await bot.stopAll();
    workspace.highlightBlock(null);
  }
  $('#btnRun').onclick = run;
  $('#btnStop').onclick = stop;

  /* ---------------- 연결 ---------------- */
  const btnConnect = $('#btnConnect');
  let userClosing = false;   // 사용자가 직접 끊은 경우에는 끊김 안내창을 띄우지 않음
  const closeByUser = async () => { try { stopAutoReconnect(); } catch (e) {} userClosing = true; try { await bot.disconnect(true); } finally { setTimeout(() => { userClosing = false; }, 300); } };
  if (!PingPong.canUSB() && !PingPong.canBLE()) $('#unsupported').classList.remove('hidden');
  if (!PingPong.canUSB()) { $('#btnUSB').disabled = true; $('#btnUSB small').textContent = '이 브라우저는 USB 동글을 지원하지 않아요 (PC 크롬·엣지·웨일 필요)'; }
  if (!PingPong.canBLE()) { $('#btnBLE').disabled = true; $('#btnBLE small').textContent = '이 브라우저는 블루투스를 지원하지 않아요'; }

  function renderModelGrid() {
    const g = $('#modelGrid');
    g.innerHTML = '';
    for (const [id, m] of Object.entries(PingPong.MODELS)) {
      const b = document.createElement('button');
      b.className = 'modelbtn' + (id === bot.model ? ' active' : '');
      b.innerHTML = `<span class="cubes">${'▣'.repeat(m.count)}</span><b>${m.name}</b><small>${m.robot ? '큐브 ' + m.count + '개 · 바퀴 블록' : '기본 블록'}</small>`;
      b.onclick = async () => {
        if (id === bot.model) return;
        if (bot.connected || bot.linked) {
          if (!confirm('로봇 종류를 바꾸려면 연결을 끊어야 해요. 끊을까요?')) return;
          await closeByUser();
        }
        applyModel(id);
        toast(`로봇 종류: ${m.name}`);
      };
      g.appendChild(b);
    }
  }
  renderModelGrid();

  const gidInput = $('#groupId');
  gidInput.value = bot.groupId;
  gidInput.addEventListener('input', () => { gidInput.value = gidInput.value.replace(/\D/g, '').slice(0, 2); });
  gidInput.addEventListener('change', () => {
    bot.groupId = (gidInput.value || '0').padStart(2, '0');
    gidInput.value = bot.groupId;
    lsSet(GID_KEY, bot.groupId);
  });

  const openConnect = () => { renderModelGrid(); $('#connectModal').classList.remove('hidden'); };
  $('#btnModel').onclick = openConnect;
  $$('[data-close]').forEach(b => b.onclick = () => $('#' + b.dataset.close).classList.add('hidden'));

  function setConnectLabel() {
    if (bot.connected) return;
    $('#connectLabel').textContent = '핑퐁 연결';
  }

  // 진행 창
  function showProgress(title, text, hint) {
    $('#lostModal').classList.add('hidden');
    $('#progressModal').classList.remove('hidden');
    $('#pgTitle').textContent = title;
    $('#pgText').textContent = text || '';
    $('#pgHint').innerHTML = hint || '';
  }
  function drawCubes(got, need) {
    $('#pgCubes').innerHTML = Array.from({ length: need }, (_, i) =>
      `<span class="cube ${i < got ? 'ok' : (i === got ? 'now' : '')}">${i + 1}</span>`).join('');
  }
  const hideProgress = () => $('#progressModal').classList.add('hidden');
  $('#pgCancel').onclick = () => { userClosing = true; setTimeout(() => { userClosing = false; }, 500); bot.cancelConnect(); hideProgress(); btnConnect.classList.remove('busy'); setConnectLabel(); };

  bot.addEventListener('status', (e) => {
    const d = e.detail;
    if (d.step === 'choose') {
      $('#pgCubes').innerHTML = '';
      showProgress('블루투스 창에서 내 큐브를 골라요', `목록에 나온 ${d.prefix}… 를 누르고 [페어링]을 눌러 주세요`,
        '목록에는 <b>내 그룹 큐브만</b> 보여요. 아무것도 안 보이면 큐브 전원을 켜 주세요.');
    } else if (d.step === 'press') {
      drawCubes(0, bot.count);
      showProgress('큐브 연결', (bot.groupId !== '00' ? `그룹 ${bot.groupId} · ` : '') + '1번째 큐브의 노란 버튼을 두 번 눌러 주세요',
        `큐브 전원이 켜져 있어야 해요. 그룹 ID: <b>${bot.groupId}</b><br>여러 번 눌러도 안 되면 큐브를 껐다 켜 보세요.`);
    } else if (d.step === 'multi') {
      const got = Math.min(d.got, d.need);
      const gid = bot.groupId && bot.groupId !== '00' ? `그룹 ${bot.groupId} · ` : '';
      drawCubes(got, d.need);
      showProgress('큐브 연결', `${gid}${got + 1}번째 큐브의 노란 버튼을 두 번 눌러 주세요`,
        `연결된 큐브: ${got} / ${d.need}<br>큐브 번호는 버튼을 누른 순서대로 정해져요.` +
        (bot.groupId !== '00' ? `<br>그룹 ID가 <b>${bot.groupId}</b>번인 큐브만 연결돼요.` : '') +
        (bot.info.robot ? '<br><b>왼쪽 바퀴 큐브를 먼저</b> 연결하세요.' : ''));
    } else {
      $('#pgCubes').innerHTML = '';
      if (autoRe.on) {
        const gid = bot.groupId && bot.groupId !== '00' ? `그룹 ${bot.groupId} ` : '';
        showProgress('🔄 자동으로 다시 연결하는 중', `${gid}큐브를 찾고 있어요 (${autoRe.tries}/${AUTO_MAX})`,
          '큐브 전원이 켜져 있는지 확인해 주세요. 그대로 기다리면 다시 연결돼요.');
      } else showProgress('연결 중…', d.text, '');
    }
  });

  async function doConnect(mode, showAll) {
    try { stopAutoReconnect(); } catch (e) {}
    $('#lostModal').classList.add('hidden');
    $('#connectModal').classList.add('hidden');
    btnConnect.classList.add('busy');
    $('#connectLabel').textContent = '연결 중…';
    try {
      const quick = mode === 'usb' && !showAll && await PingPong.hasRememberedDongle();
      await bot.connect({ mode, showAll, quick });
    } catch (e) {
      hideProgress();
      btnConnect.classList.remove('busy');
      setConnectLabel();
      if (e.name !== 'NotFoundError' && e.message !== '연결을 취소했어요') toast((e.message || '연결 실패') + ' — 다시 눌러 보세요', true);
    }
  }
  { const cb = $('#safeStop'); let v = true; try { v = localStorage.getItem('pingpong-web-safestop') !== '0'; } catch (e) {}
    bot.safeStop = v; if (cb) { cb.checked = v; cb.onchange = () => { bot.safeStop = cb.checked; try { localStorage.setItem('pingpong-web-safestop', cb.checked ? '1' : '0'); } catch (e) {} toast(cb.checked ? '안전 모드 켬: 연결이 끊기면 1초 안에 멈춰요' : '안전 모드 끔'); }; } }
  $('#btnUSB').onclick = (ev) => doConnect('usb', ev.shiftKey);
  $('#btnBLE').onclick = (ev) => doConnect('ble', ev.shiftKey);

  btnConnect.onclick = async () => {
    if (btnConnect.classList.contains('busy')) return;
    if (bot.connected) {
      if (confirm('핑퐁로봇 연결을 끊을까요?')) await closeByUser();
      setConnectLabel();
      return;
    }
    openConnect();
  };

  bot.addEventListener('connect', (e) => {
    hideProgress();
    btnConnect.classList.remove('busy');
    btnConnect.classList.add('on');
    $('#connectLabel').textContent = `${e.detail.kind === 'usb' ? '🔌' : '📶'} ${bot.info.name} 연결됨`;
    $('#battery').classList.remove('hidden');
    $('#btnFind').classList.remove('hidden');
    toast('연결됐어요! 블록을 붙이고 [▶ 실행]을 누르세요');
  });

  /* ---- 블루투스가 끊기면 내 그룹 큐브로 자동 재연결 ---- */
  let autoRe = { on: false, timer: null, tries: 0 };
  const AUTO_MAX = 12, AUTO_GAP = 3000;          // 3초마다, 최대 12번(약 40초~1분)
  function stopAutoReconnect(msg) {
    autoRe.on = false; clearTimeout(autoRe.timer); autoRe.timer = null;
    $('#lostAuto').classList.add('hidden');
    if (msg) $('#lostHint').textContent = msg;
  }
  function startAutoReconnect() {
    if (!(bot.lastMode === 'ble' && bot.canReconnect())) return false;
    autoRe = { on: true, timer: null, tries: 0 };
    $('#lostAuto').classList.remove('hidden');
    const gid = bot.groupId && bot.groupId !== '00' ? `그룹 ${bot.groupId} ` : '';
    const tick = async () => {
      if (!autoRe.on) return;
      if (bot.connected) { stopAutoReconnect(); return; }
      autoRe.tries++;
      $('#lostAutoText').textContent = `${gid}큐브에 자동으로 다시 연결하는 중… (${autoRe.tries}/${AUTO_MAX})`;
      btnConnect.classList.add('busy');
      $('#connectLabel').textContent = '자동 재연결 중…';
      try {
        await bot.reconnect();
        stopAutoReconnect();
        $('#lostModal').classList.add('hidden');
        toast(`${gid}큐브에 다시 연결됐어요!`);
        return;
      } catch (e) {
        btnConnect.classList.remove('busy'); setConnectLabel();
        if (!autoRe.on) return;
        if (e && e.message === '연결을 취소했어요') { stopAutoReconnect(''); return; }
        if (autoRe.tries >= AUTO_MAX) {
          stopAutoReconnect('자동 재연결이 안 됐어요. 큐브 전원을 확인하고 [다시 연결]을 눌러 주세요.');
          $('#lostModal').classList.remove('hidden');
          return;
        }
        // 큐브 버튼 안내 창이 떠 있다가 실패하면 끊김 창을 다시 보여 줌
        if ($('#progressModal').classList.contains('hidden')) $('#lostModal').classList.remove('hidden');
        autoRe.timer = setTimeout(tick, AUTO_GAP);
      }
    };
    autoRe.timer = setTimeout(tick, 800);
    return true;
  }

  bot.addEventListener('disconnect', () => {
    const wasConnecting = !$('#progressModal').classList.contains('hidden');
    if (!userClosing && !wasConnecting && !autoRe.on) {
      try { PPShow.stopMusic(); } catch (e) {}
      $('#lostHint').textContent = bot.canReconnect()
        ? (bot.count > 1 ? '다시 연결할 때 큐브 노란 버튼을 순서대로 두 번씩 눌러야 할 수 있어요.' : '')
        : '';
      $('#lostModal').classList.remove('hidden');
      startAutoReconnect();
    }
    hideProgress();
    btnConnect.classList.remove('on', 'busy');
    setConnectLabel();
    $('#battery').classList.add('hidden');
    $('#btnFind').classList.add('hidden');
    if (running) bot.stopped = true;
  });
  $('#btnFind').onclick = () => bot.findMe();
  bot.addEventListener('nomusic', (e) => toast(`이 노트북에 ${e.detail.name} 음악이 없어서 로봇만 춤춰요. [공연] 탭에서 음악 파일을 넣어 주세요`, true));
  $('#lostClose').onclick = () => { stopAutoReconnect(); $('#lostModal').classList.add('hidden'); };
  $('#lostReconnect').onclick = async () => {
    stopAutoReconnect();
    $('#lostModal').classList.add('hidden');
    if (!bot.canReconnect()) { openConnect(); return; }
    btnConnect.classList.add('busy');
    $('#connectLabel').textContent = '다시 연결 중…';
    try { await bot.reconnect(); }
    catch (e) {
      hideProgress(); btnConnect.classList.remove('busy'); setConnectLabel();
      if (e.message !== '연결을 취소했어요') { toast('다시 연결하지 못했어요. 큐브 전원을 확인하고 [핑퐁 연결]을 눌러 주세요', true); }
    }
  };

  $('#btnWriteGid').onclick = async () => {
    gidInput.dispatchEvent(new Event('change'));
    if (!bot.connected) return toast('먼저 큐브 1개를 연결해 주세요', true);
    if (!confirm(`연결된 큐브에 그룹 ID ${bot.groupId} 를 저장할까요?`)) return;
    try { await bot.writeGroupId(bot.groupId); toast(`그룹 ID ${bot.groupId} 저장! 큐브를 껐다 켜세요`); } catch (e) { toast(e.message, true); }
  };
  $('#btnForgetUSB').onclick = async () => {
    try {
      const ports = await navigator.serial.getPorts();
      for (const p of ports) { if (p.forget) await p.forget(); }
      toast('기억한 동글을 지웠어요');
    } catch (e) { toast('지우지 못했어요', true); }
  };

  /* ---------------- 리모컨 ---------------- */
  const speedInput = $('#remoteSpeed');
  speedInput.oninput = () => { $('#remoteSpeedVal').textContent = speedInput.value; };
  const needBot = () => { if (!bot.connected) { toast('먼저 핑퐁로봇을 연결해 주세요', true); return false; } return true; };

  async function remoteMove(dir) {
    if (!bot.connected || running || bot.count < 2) return;
    bot.begin();
    const sp = Number(speedInput.value);
    const map = { forward: [sp, sp], backward: [-sp, -sp], left: [-sp * 0.6, sp * 0.6], right: [sp * 0.6, -sp * 0.6], stop: [0, 0] };
    const [l, r] = map[dir].map(Math.round);
    try { await bot.robotWheels(l, r); } catch (e) {}
  }
  $$('.padbtn').forEach((btn) => {
    const dir = btn.dataset.move;
    const down = (e) => { e.preventDefault(); if (!needBot()) return; btn.classList.add('active'); remoteMove(dir); };
    const up = () => { if (!btn.classList.contains('active')) return; btn.classList.remove('active'); if (dir !== 'stop') remoteMove('stop'); };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  });
  const KEY_MAP = { ArrowUp: 'forward', ArrowDown: 'backward', ArrowLeft: 'left', ArrowRight: 'right' };
  const isTyping = () => /INPUT|TEXTAREA/.test(document.activeElement.tagName) || document.querySelector('.blocklyWidgetDiv input');
  const pressed = new Set();
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $$('.modal').forEach(m => { if (m.id !== 'progressModal') m.classList.add('hidden'); }); stop(); return; }
    if (e.key === 'F5') { e.preventDefault(); run(); return; }
    if (!$('#tab-remote').classList.contains('active') || isTyping() || bot.count < 2) return;
    const dir = KEY_MAP[e.key];
    if (dir && !pressed.has(e.key)) { e.preventDefault(); pressed.add(e.key); remoteMove(dir); }
  });
  document.addEventListener('keyup', (e) => {
    if (KEY_MAP[e.key] && pressed.has(e.key)) { pressed.delete(e.key); if (!pressed.size) remoteMove('stop'); }
  });

  function buildRemote() {
    $('#padBox').classList.toggle('hidden', bot.count < 2);
    $('#padHint').textContent = bot.info.robot
      ? '버튼을 누르고 있는 동안 움직여요. 키보드 방향키도 돼요.'
      : '1번 큐브를 왼쪽 바퀴, 2번 큐브를 오른쪽 바퀴로 움직여요. 키보드 방향키도 돼요.';
    const box = $('#motorSliders');
    box.innerHTML = '';
    for (let i = 1; i <= bot.count; i++) {
      const row = document.createElement('label');
      row.className = 'slider';
      row.innerHTML = `큐브${i} <input type="range" min="-100" max="100" value="0" step="10"><b>0</b><button class="btn small">멈춤</button>`;
      const inp = row.querySelector('input'), val = row.querySelector('b'), stopB = row.querySelector('button');
      let t;
      inp.oninput = () => {
        val.textContent = inp.value;
        clearTimeout(t);
        t = setTimeout(async () => { if (!needBot() || running) return; bot.begin(); try { await bot.motorSpeed(i, Number(inp.value)); } catch (e) {} }, 120);
      };
      stopB.onclick = (e) => { e.preventDefault(); inp.value = 0; inp.oninput(); };
      box.appendChild(row);
    }
  }
  buildRemote();

  const SW = [['빨강', '#ff0000'], ['주황', '#ff7f00'], ['노랑', '#ffff00'], ['초록', '#00ff00'], ['청록', '#00ffff'],
    ['파랑', '#0000ff'], ['보라', '#8b00ff'], ['자홍', '#ff00ff'], ['하양', '#ffffff'], ['끄기', '#000000']];
  for (const [name, hexv] of SW) {
    const el = document.createElement('button');
    el.className = 'swatch';
    el.style.background = hexv === '#000000' ? '#2b2f3a' : hexv;
    el.style.color = ['#0000ff', '#8b00ff', '#000000'].includes(hexv) ? '#fff' : '#333';
    el.textContent = name;
    el.onclick = async () => { if (!needBot()) return; bot.begin(); try { await bot.led('all', hexv); } catch (e) {} };
    $('#swatches').appendChild(el);
  }
  for (const name of ['하트', '웃음', '위', '지우기']) {
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = name;
    b.onclick = async () => {
      if (!needBot()) return; bot.begin();
      try { for (let i = 1; i <= bot.count; i++) await bot.matrix(i, '0', PP_PRESETS[name]); } catch (e) {}
    };
    $('#mxButtons').appendChild(b);
  }
  $('#btnBeep').onclick = async () => { if (!needBot()) return; bot.begin(); try { await bot.playNote(1, 72, 0.3); } catch (e) {} };
  $('#btnMelody').onclick = async () => {
    if (!needBot()) return; bot.begin();
    try { for (const n of [60, 62, 64, 65, 67]) await bot.playNote(1, n, 0.5); } catch (e) {}
  };

  /* ---------------- 공연 (도형·춤) ---------------- */
  let showBusy = false;
  async function runShow(btn, fn) {
    if (!needBot()) return;
    if (bot.count < 2) return toast('도형·춤은 바퀴 로봇(오토카 등, 큐브 2개 이상)에서 돼요', true);
    if (running || showBusy) return toast('지금 실행 중이에요. [■ 멈추기] 후 다시 눌러 주세요', true);
    showBusy = true; btn.classList.add('busy'); bot.begin();
    try { PPShow.unlockAudio(); await fn(); }
    catch (e) { if (!(e instanceof PingPong.StopError)) toast(e.message || '실행 오류', true); }
    finally {
      showBusy = false; btn.classList.remove('busy'); $('#countdown').classList.add('hidden');
      try { await bot.stopMotors('all'); } catch (e) {}
    }
  }
  function buildShow() {
    const ok = bot.count >= 2;
    $('#tab-show').classList.toggle('showoff', !ok);
    $('#showNeed').textContent = ok ? '버튼만 누르면 바로 실행돼요. 군무는 책상 위 30cm 공간이면 충분해요.'
      : '도형 그리기와 춤추기는 바퀴 로봇에서 돼요. [로봇 종류]에서 오토카를 골라 주세요.';
  }
  for (const [id, sh] of Object.entries(PPShow.SHAPES)) {
    const b = document.createElement('button');
    b.className = 'shapebtn';
    b.innerHTML = `<span class="ic">${sh.icon}</span><small>${sh.name}</small>`;
    b.onclick = () => runShow(b, () => bot.drawShape(id));
    $('#shapeBtns').appendChild(b);
  }
  for (const [id, so] of Object.entries(PPShow.SONGS)) {
    const b = document.createElement('button');
    b.className = 'dancebtn';
    b.innerHTML = `<span class="disc" style="background:${so.color}">♪</span><span><b>${so.name}</b><small>${so.desc}</small></span>`;
    b.onclick = () => runShow(b, () => bot.dance(id, danceOpts()));
    $('#danceBtns').appendChild(b);
  }
  // 핑퐁앱 군무곡
  const danceOpts = () => ({
    sync: $('#chkSync').checked,
    onCount: (sec) => { const c = $('#countdown'); c.classList.remove('hidden'); c.textContent = sec > 0 ? `${sec}초 뒤 시작!` : '시작!'; },
  });
  async function renderAppSongs() {
    const box = $('#appDanceBtns');
    box.innerHTML = '';
    for (const [id, so] of Object.entries(PPShow.APP_SONGS)) {
      const rec = await PPShow.musicInfo(id);
      const b = document.createElement('button');
      b.className = 'dancebtn';
      b.dataset.song = id;
      b.innerHTML = `<span class="disc" style="background:${so.color}">♪</span>
        <span><b>${so.name}</b><small>${so.ko} · ${Math.round(so.end)}초 · ${Math.round(so.bpm)} BPM</small>
        ${rec ? '' : '<span class="mstate no">🔇 음악 없음 — 로봇만 춤춰요</span>'}</span>`;
      b.onclick = async () => {
        try { PPShow.unlockAudio(); } catch (e) {}
        if (!needBot()) return;
        let silent = false;
        if (!(await PPShow.hasMusic(id)) && PPShow.classKey()) {
          const cur0 = $(`#appDanceBtns [data-song="${id}"]`) || b;
          cur0.classList.add('busy');
          await PPShow.ensureClassMusic();
          await renderAppSongs();
        }
        if (!(await PPShow.hasMusic(id))) {
          const choice = await askMusic(so);
          if (choice === 'cancel') return;
          if (choice === 'file') {
            const files = await pickFiles(true);
            if (!files.length) return;
            await takeMusic(files);
            if (!(await PPShow.hasMusic(id))) return toast('이 곡의 음악이 파일에 없어요. 다른 파일을 골라 주세요', true);
          } else silent = true;
        }
        const cur = $(`#appDanceBtns [data-song="${id}"]`) || b;   // 음악을 넣으면 목록이 새로 그려지므로 새 버튼을 찾음
        runShow(cur, () => bot.dance(id, { ...danceOpts(), silent }));
      };
      box.appendChild(b);
    }
  }
  function askMusic(so) {
    return new Promise((res) => {
      $('#mmTitle').textContent = `${so.name} 음악 파일이 필요해요`;
      $('#musicModal').classList.remove('hidden');
      const done = (v) => { $('#musicModal').classList.add('hidden'); res(v); };
      $('#mmOpen').onclick = () => done('file');
      $('#mmSilent').onclick = () => done('silent');
      $('#mmCancel').onclick = () => done('cancel');
    });
  }
  function pickFiles(multi) {
    return new Promise((res) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.multiple = !!multi;
      inp.accept = 'audio/*,video/mp4,.mp4,.m4a,.mp3,.ppmusic';
      inp.onchange = () => res([...inp.files]);
      inp.addEventListener('cancel', () => res([]));
      inp.click();
    });
  }
  const musicInput = document.createElement('input');
  musicInput.type = 'file'; musicInput.accept = 'audio/*,video/mp4,.mp4,.m4a,.mp3,.ppmusic';
  let pickFor = null;
  function pickMusic(id) { pickFor = id || null; musicInput.multiple = !id; musicInput.click(); }
  if (musicInput) musicInput.onchange = async () => {
    const files = [...musicInput.files];
    musicInput.value = '';
    await takeMusic(files);
  };
  async function takeMusic(files) {
    if (!files.length) return;
    try {
      PPShow.unlockAudio();
      if (pickFor) {
        await PPShow.saveMusic(pickFor, files[0]);
        toast(`${PPShow.APP_SONGS[pickFor].name} 음악을 넣었어요`);
      } else {
        const r = await PPShow.addMusicFiles(files);
        if (r.done.length) toast(`음악을 넣었어요: ${r.done.join(', ')}`);
        if (r.fail.length) toast(`어느 곡인지 모르는 파일: ${r.fail.join(', ')} — 곡 옆 [파일 넣기]로 골라 주세요`, true);
      }
    } catch (e) { toast('음악 파일을 읽지 못했어요: ' + e.message, true); }
    pickFor = null;
    await renderAppSongs();
  }
  renderAppSongs();
  // 수업 링크로 들어왔으면 음악을 미리 받아 둠 (버튼 누를 때 바로 나오도록)
  (async () => {
    if (!PPShow.classKey()) return;
    const have = await Promise.all(Object.keys(PPShow.APP_SONGS).map(k => PPShow.hasMusic(k)));
    if (have.every(Boolean)) return;
    if (await PPShow.ensureClassMusic()) renderAppSongs();
  })();

  // 화면에 음악 파일 끌어다 놓기
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; dragDepth++; $('#dropHint').classList.remove('hidden'); });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#dropHint').classList.add('hidden'); } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); dragDepth = 0; $('#dropHint').classList.add('hidden');
    const files = [...e.dataTransfer.files].filter(f => /\.(ppmusic|mp3|m4a|mp4|wav|ogg|aac)$/i.test(f.name) || /^(audio|video)\//.test(f.type));
    if (!files.length) return toast('음악 파일(.ppmusic, mp3, mp4)만 넣을 수 있어요', true);
    pickFor = null;
    takeMusic(files);
  });

  $('#btnShowStop').onclick = stop;
  buildShow();

  /* ---------------- AI 조종 (손·얼굴 인식) ---------------- */
  let aiMode = null, aiDrive = false, aiLastSent = 0, aiParty = 0, aiHorn = 0;
  const camBox = $('#camBox');
  async function camStart(mode) {
    if (PPVision.state.on && PPVision.state.mode === mode) return;
    camBox.classList.remove('hidden');
    $('#camLabel').textContent = '인식 준비 중…';
    $('#aiWhat').textContent = '인식 준비 중… (처음엔 몇 초 걸려요)';
    try { await PPVision.start(mode, $('#camVideo'), $('#camCanvas')); }
    catch (e) { camBox.classList.add('hidden'); toast(e.message, true); throw e; }
    aiMode = mode;
    $$('.aimode').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    $('#aiGuideHand').classList.toggle('hidden', mode !== 'hand');
    $('#aiGuideFace').classList.toggle('hidden', mode !== 'face');
    $('#btnAiDrive').disabled = false;
    if (mode === 'face') toast('1초 동안 화면을 똑바로 봐 주세요 (정면 맞추는 중)');
  }
  async function camStop() {
    setAiDrive(false);
    await PPVision.stop();
    aiMode = null;
    camBox.classList.add('hidden');
    $$('.aimode').forEach(b => b.classList.remove('active'));
    $('#btnAiDrive').disabled = true;
    $('#aiIcon').textContent = '📷'; $('#aiWhat').textContent = '카메라가 꺼져 있어요'; $('#aiCmd').textContent = '위에서 손 인식이나 얼굴 인식을 눌러 주세요';
  }
  function setAiDrive(on) {
    aiDrive = on;
    const b = $('#btnAiDrive');
    b.textContent = on ? '■ 로봇 멈추기' : '🚗 로봇 움직이기 시작';
    b.classList.toggle('drive-on', on);
    bot._dw = null;
    if (!on && bot.connected) { try { bot._fireWheels(0, 0); } catch (e) {} }
  }
  $$('.aimode').forEach(b => b.onclick = () => camStart(b.dataset.mode).catch(() => {}));
  $('#btnCamOff').onclick = camStop;
  $('#camClose').onclick = camStop;
  $('#btnAiCalib').onclick = () => { PPVision.recalibrate(); toast('1초 동안 화면을 똑바로 봐 주세요'); };
  $('#aiSpeed').oninput = () => { $('#aiSpeedVal').textContent = $('#aiSpeed').value; };
  $('#btnAiDrive').onclick = () => {
    if (aiDrive) return setAiDrive(false);
    if (!needBot()) return;
    if (running || showBusy) return toast('블록 실행이나 공연이 끝난 뒤에 눌러 주세요', true);
    bot.begin();
    setAiDrive(true);
  };

  // 인식 결과 → 오토카 명령 [왼쪽 바퀴, 오른쪽 바퀴, 설명]
  function aiCommand(s) {
    const sp = Number($('#aiSpeed').value);
    if (aiMode === 'hand') {
      const h = s.hand;
      if (!h.seen) return [0, 0, '손이 안 보여요 → 멈춤'];
      switch (h.gesture) {
        case 'open': {
          const steer = Math.max(-1, Math.min(1, (h.x - 50) / 35));
          if (Math.abs(steer) < 0.25) return [sp, sp, '앞으로'];
          return steer < 0 ? [Math.round(sp * (1 + steer * 0.8)), sp, '왼쪽으로 돌며 앞으로'] : [sp, Math.round(sp * (1 - steer * 0.8)), '오른쪽으로 돌며 앞으로'];
        }
        case 'fist': return [0, 0, '멈춤'];
        case 'thumb_down': return [-sp, -sp, '뒤로'];
        case 'point': return h.x < 50 ? [-sp, sp, '왼쪽으로 제자리 회전'] : [sp, -sp, '오른쪽으로 제자리 회전'];
        case 'victory': return [100, -100, '빙글빙글'];
        case 'thumb_up': return [0, 0, '삐! 하트', 'party'];
      }
      return [0, 0, '모르는 손 모양 → 멈춤'];
    }
    const f = s.face;
    if (!f.seen) return [0, 0, '얼굴이 안 보여요 → 멈춤'];
    const extra = f.mouthOpen ? 'horn' : null;
    switch (f.dir) {
      case 'up': return [sp, sp, '앞으로', extra];
      case 'down': return [-sp, -sp, '뒤로', extra];
      case 'left': return [-Math.round(sp * 0.8), Math.round(sp * 0.8), '왼쪽으로 회전', extra];
      case 'right': return [Math.round(sp * 0.8), -Math.round(sp * 0.8), '오른쪽으로 회전', extra];
    }
    return [0, 0, '정면 → 멈춤', extra];
  }
  const FACE_ICON = { left: '⬅️', right: '➡️', up: '⬆️', down: '⬇️', center: '🙂' };
  PPVision.onChange((s) => {
    if (!s.on) return;
    let icon, what;
    if (aiMode === 'hand') {
      const g = PPVision.GESTURES[s.hand.seen ? s.hand.gesture : 'none'];
      icon = s.hand.seen ? g.icon : '🖐️'; what = s.hand.seen ? `${g.name} (위치 ${s.hand.x})` : '손을 카메라에 보여 주세요';
    } else {
      icon = s.face.seen ? (s.face.mouthOpen ? '😮' : FACE_ICON[s.face.dir]) : '🙂';
      what = s.face.seen ? `좌우 ${s.face.yaw}° · 위아래 ${s.face.pitch}°${s.face.mouthOpen ? ' · 입 벌림' : ''}` : '얼굴을 카메라에 보여 주세요';
    }
    const cmd = aiCommand(s);
    $('#aiIcon').textContent = icon; $('#aiWhat').textContent = what;
    $('#aiCmd').textContent = (aiDrive ? '🚗 ' : '(멈춤 상태) ') + cmd[2];
    $('#camLabel').textContent = icon + ' ' + cmd[2];
    if (!aiDrive || !bot.connected) return;
    const now = performance.now();
    if (now - aiLastSent < 120) return;                     // 너무 자주 보내지 않기
    aiLastSent = now;
    if (bot.count >= 2) bot._fireWheels(cmd[0], cmd[1]);
    else { const v = Math.round((cmd[0] + cmd[1]) / 2); if (bot._ai1 !== v) { bot._ai1 = v; bot._write(PingPong.Packets.continuous(0, 0, v)); } }
    if (cmd[3] === 'party' && now - aiParty > 2500) {
      aiParty = now;
      bot._write(PingPong.Packets.note(0, 72, 15, 1));
      for (let c = 0; c < Math.min(2, bot.count); c++) {
        const st = new Uint8Array(8), bits = PP_PRESETS['하트'];
        for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) st[(i + 1) % 8] += Number(bits[j + 8 * (7 - i)]) << (7 - j);
        bot._write(PingPong.Packets.matrixPicture(0xe2, c, st));
      }
    }
    if (cmd[3] === 'horn' && now - aiHorn > 1500) { aiHorn = now; bot._write(PingPong.Packets.note(0, 60, 12, 1)); }
  });
  bot.addEventListener('disconnect', () => setAiDrive(false));

  // 블록 예제: 손으로 운전하기
  $('#btnAiExample').onclick = () => {
    if (!confirm('지금 블록을 지우고 "손으로 운전하기" 예제를 불러올까요?')) return;
    const N = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
    const wheels = (l, r) => ({ type: 'pp_robot_wheels', inputs: { L: N(l), R: N(r) } });
    const branch = (g, act) => ({ IF: { block: { type: 'pp_hand_is', fields: { G: g } } }, DO: { block: act } });
    const ifBlock = { type: 'controls_if', extraState: { elseIfCount: 3, hasElse: true }, inputs: {} };
    [['open', wheels(50, 50)], ['fist', wheels(0, 0)], ['thumb_down', wheels(-50, -50)], ['victory', wheels(80, -80)]].forEach(([g, act], i) => {
      const b = branch(g, act); ifBlock.inputs['IF' + i] = b.IF; ifBlock.inputs['DO' + i] = b.DO;
    });
    ifBlock.inputs.ELSE = { block: wheels(0, 0) };
    if (!bot.info.robot && bot.model !== 'g2') applyModel('autocar');
    loadWorkspace({ blocks: { languageVersion: 0, blocks: [{ type: 'pp_start', x: 40, y: 40, next: { block: {
      type: 'pp_cam_start', fields: { MODE: 'hand' }, next: { block: { type: 'pp_forever', inputs: { DO: { block: ifBlock } } } } } } }] } });
    toast('예제를 불러왔어요. 연결 후 [▶ 실행]을 누르고 손을 보여 주세요');
  };

  /* ---------------- 센서 표시 ---------------- */
  const SHAPE_LABEL = [['■', 'rectangle'], ['★', 'star'], ['●', 'circle'], ['▲', 'triangle'], ['♥', 'heart'], ['○', 'none']];
  function buildSensorCards() {
    const box = $('#sensorCards');
    box.innerHTML = '';
    for (let i = 1; i <= bot.count; i++) {
      const card = document.createElement('div');
      card.className = 'scard';
      card.innerHTML = `<div class="shead">큐브 ${i} <span class="sbtn" id="sb${i}">버튼</span><span class="sbat" id="sbat${i}"></span></div>
        <table class="sensors"><tbody>
          <tr><th>근접</th><td><div class="bar"><i id="sp${i}"></i></div></td><td id="vp${i}">-</td></tr>
          <tr><th>확장 센서</th><td><div class="bar"><i id="sa${i}"></i></div></td><td id="va${i}">-</td></tr>
          <tr><th>기울기</th><td colspan="2" class="tilts" id="vt${i}">-</td></tr>
        </tbody></table>`;
      box.appendChild(card);
    }
  }
  buildSensorCards();
  let sensorFrame = false;
  bot.addEventListener('sensor', () => {
    if (sensorFrame) return;
    sensorFrame = true;
    requestAnimationFrame(() => {
      sensorFrame = false;
      for (let i = 1; i <= bot.count; i++) {
        const s = bot.sensors[i - 1];
        const sp = $('#sp' + i); if (!sp) continue;
        sp.style.width = Math.min(100, s.prox / 255 * 100) + '%'; $('#vp' + i).textContent = s.prox;
        $('#sa' + i).style.width = Math.min(100, s.ad / 255 * 100) + '%'; $('#va' + i).textContent = s.ad;
        $('#sb' + i).classList.toggle('on', s.button === 1);
        $('#sbat' + i).textContent = s.battery == null ? '' : `🔋${s.battery}%`;
        $('#vt' + i).innerHTML = SHAPE_LABEL.map(([ic, k]) => {
          const t = Math.round(bot.tilt(i, k));
          return `<span class="${t > 20 ? 'hot' : ''}">${ic} ${t}</span>`;
        }).join('');
      }
      const b = bot.sensors.slice(0, bot.count).map(s => s.battery).filter(x => x != null);
      $('#battery b').textContent = b.length ? Math.min(...b) + '%' : '-';
    });
  });
  $('#chkDebug').onchange = (e) => { bot.debug = e.target.checked; };

  /* ---------------- 코드 보기 ---------------- */
  let codeLang = 'python';
  function updateCode() {
    if (!$('#tab-code').classList.contains('active')) return;
    try { $('#codeView').textContent = codeLang === 'python' ? PP_CODE.python(workspace) : PP_CODE.javascriptView(workspace); }
    catch (e) { $('#codeView').textContent = '코드 만들기 오류: ' + e.message; }
  }
  $$('.seg').forEach((b) => b.onclick = () => {
    $$('.seg').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    codeLang = b.dataset.lang;
    updateCode();
  });
  $('#btnCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#codeView').textContent); toast('코드를 복사했어요'); } catch (e) {} };

  /* ---------------- 패널 / 탭 ---------------- */
  $$('.tab').forEach((t) => t.onclick = () => {
    $$('.tab').forEach(x => x.classList.remove('active'));
    $$('.tabpage').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    $('#tab-' + t.dataset.tab).classList.add('active');
    updateCode();
  });
  $('#btnPanel').onclick = () => { $('#panel').classList.toggle('closed'); setTimeout(() => Blockly.svgResize(workspace), 50); };
  if (window.innerWidth < 680) $('#panel').classList.add('closed');
  window.addEventListener('resize', () => Blockly.svgResize(workspace));

  /* ---------------- 파일 ---------------- */
  $('#btnNew').onclick = () => {
    if (!confirm('지금 만든 블록을 지우고 새로 시작할까요?')) return;
    loadWorkspace(defaultProject(bot.model).workspace);
  };
  $('#btnSave').onclick = () => {
    const name = (prompt('파일 이름을 입력하세요', '핑퐁작품') || '').trim();
    if (!name) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(saveJSON(), null, 1)], { type: 'application/json' }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '') + '.pingpong.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#btnOpen').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.model && PingPong.MODELS[j.model] && j.model !== bot.model) {
        if (bot.connected) await closeByUser();
        applyModel(j.model, { keepBlocks: false });
      }
      loadWorkspace(j.workspace || j);
      toast('불러왔어요: ' + f.name);
    } catch (err) { toast('핑퐁 웹 코딩 파일이 아니에요', true); }
    e.target.value = '';
  };

  window.addEventListener('beforeunload', () => { userClosing = true; if (bot.connected) bot.disconnect(true); });
  PP_refreshCubeFields(workspace);
  updateCode();
})();

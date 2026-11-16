/* ============================================================
   Metrónomo Musicala — extras.js v6
   · Modo silencioso: vibración por pulso y destello
   · Pantalla encendida y reproducción en segundo plano (APK)
   · Compensación de latencia Bluetooth
   · Setlist y compartir por enlace / QR
   · Registro de práctica
   Se carga después de script.js y usa sus funciones globales.
   script.js consulta window.metroFx en cada tick.
   ============================================================ */
'use strict';

(function () {
  // Dirección pública de la versión web: es la que va en enlaces y QR cuando
  // se comparte desde el APK (allí la página vive en https://localhost).
  const PUBLIC_URL = 'https://musicalaescuela.github.io/metronomomusicala/';

  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform
                      && window.Capacitor.isNativePlatform());

  /** Llama al plugin nativo del APK. En la web no hace nada. */
  function nat(method, opts) {
    if (!isNative) return Promise.resolve(null);
    try {
      return window.Capacitor.nativePromise('MetroNative', method, opts || {}).catch(() => null);
    } catch { return Promise.resolve(null); }
  }

  const store = {
    get(key, def) {
      try { const v = JSON.parse(localStorage.getItem(key)); return v ?? def; } catch { return def; }
    },
    set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} },
  };

  // ──────────────────────────────────────────────
  // Preferencias del dispositivo
  // ──────────────────────────────────────────────
  const $vibChk      = $('vibChk');
  const $silentChk   = $('silentChk');
  const $flashAllChk = $('flashAllChk');
  const $vibForce    = $('vibForce');
  const $vibNotice   = $('vibNotice');
  const $latencyMs   = $('latencyMs');
  const $awakeChk    = $('awakeChk');
  const $bgRow       = $('bgRow');
  const $bgChk       = $('bgChk');

  const canVibrate = isNative || typeof navigator.vibrate === 'function';

  const prefs = Object.assign(
    { vib: false, vibForce: 3, silent: false, flashAll: false, latency: 0, awake: true, bg: true },
    store.get('metro-prefs', {})
  );
  if (!canVibrate) prefs.vib = false;
  prefs.vibForce = clamp(parseInt(prefs.vibForce) || 3, 1, 4);

  const metroFx = {
    get silent()    { return prefs.silent; },
    get flashAll()  { return prefs.flashAll; },
    get latencyMs() { return prefs.latency; },
    pulse, start, stop,
  };
  window.metroFx = metroFx;

  function savePrefs() { store.set('metro-prefs', prefs); }

  function syncPrefsUI() {
    $vibChk.checked      = prefs.vib;
    $silentChk.checked   = prefs.silent;
    $flashAllChk.checked = prefs.flashAll;
    $latencyMs.value     = String(prefs.latency);
    $awakeChk.checked    = prefs.awake;
    $bgChk.checked       = prefs.bg;
    $bgRow.hidden        = !isNative;
    $vibChk.disabled     = !canVibrate;
    $vibForce.value      = String(prefs.vibForce);
    $vibForce.disabled   = !canVibrate || !prefs.vib;

    if (!canVibrate) {
      $vibNotice.textContent = 'Este dispositivo o navegador no permite vibrar (pasa en iPhone y en computadores). El destello sí funciona.';
    } else if (prefs.silent && !prefs.vib && !prefs.flashAll) {
      $vibNotice.textContent = 'Sin sonido y sin vibración: solo verás las luces y el péndulo.';
    } else {
      $vibNotice.textContent = 'Vibración larga en los acentos fuertes, corta en los normales y doble al empezar el compás.';
    }
  }

  $vibChk.addEventListener('change', () => {
    prefs.vib = $vibChk.checked && canVibrate;
    if (prefs.vib) buzz(0, VIB_FORCE[prefs.vibForce].strong[0], VIB_FORCE[prefs.vibForce].strong[1], false);
    savePrefs(); syncPrefsUI();
  });
  $vibForce.addEventListener('change', () => {
    prefs.vibForce = clamp(parseInt($vibForce.value) || 3, 1, 4);
    const f = VIB_FORCE[prefs.vibForce];
    buzz(0, f.strong[0], f.strong[1], false);   // muestra de cómo se siente
    savePrefs(); syncPrefsUI();
  });
  $silentChk.addEventListener('change', () => { prefs.silent = $silentChk.checked; savePrefs(); syncPrefsUI(); });
  $flashAllChk.addEventListener('change', () => { prefs.flashAll = $flashAllChk.checked; savePrefs(); syncPrefsUI(); });
  $latencyMs.addEventListener('change', () => {
    prefs.latency = clamp(parseInt($latencyMs.value) || 0, 0, 500);
    savePrefs(); syncPrefsUI();
  });
  $awakeChk.addEventListener('change', () => {
    prefs.awake = $awakeChk.checked; savePrefs();
    isPlaying && prefs.awake ? lockScreen() : unlockScreen();
  });
  $bgChk.addEventListener('change', () => {
    prefs.bg = $bgChk.checked; savePrefs();
    if (isPlaying) prefs.bg ? startBackground() : nat('stopBackground');
  });

  // ──────────────────────────────────────────────
  // Vibración
  // ──────────────────────────────────────────────
  let vibTimers = [];

  // Fuerza de la vibración: [duración en ms, amplitud 1-255] para el pulso
  // normal y el acentuado. La duración es lo que más se nota: muchos teléfonos
  // no dejan regular la amplitud y en ellos solo cambia el largo del golpe.
  const VIB_FORCE = {
    1: { normal: [20,  90], strong: [50,  180] },
    2: { normal: [35, 160], strong: [80,  255] },
    3: { normal: [55, 220], strong: [110, 255] },
    4: { normal: [80, 255], strong: [150, 255] },
  };

  function buzz(delayMs, duration, amplitude, double) {
    if (isNative) {
      nat('vibrate', { delay: Math.round(delayMs), duration: Math.round(duration), amplitude, double });
      return;
    }
    if (typeof navigator.vibrate !== 'function') return;
    const id = setTimeout(() => {
      vibTimers = vibTimers.filter(t => t !== id);
      try { navigator.vibrate(double ? [duration, 50, duration] : duration); } catch {}
    }, delayMs);
    vibTimers.push(id);
  }

  /** Llamado por el scheduler en cada pulso (no en las subdivisiones).
   *  level: 2 fuerte · 1 normal · 0 silencio.  durSec: duración del pulso. */
  function pulse(level, delayMs, durSec, isBar1) {
    if (!prefs.vib || level <= 0) return;
    const ms = durSec * 1000;
    const f = VIB_FORCE[prefs.vibForce] || VIB_FORCE[3];
    const [base, amp] = level === 2 ? f.strong : f.normal;
    // El motor tarda en arrancar y frenar: nunca más de la mitad del pulso.
    const dur  = Math.round(Math.max(12, Math.min(base, ms * 0.5)));
    // Primer tiempo del compás: dos golpes, si caben con holgura en el pulso.
    const each = Math.round(dur * 0.6);
    const double = isBar1 && level === 2 && ms >= each * 2 + 170;
    buzz(delayMs, double ? each : dur, amp, double);
  }

  function cancelVibration() {
    vibTimers.forEach(clearTimeout);
    vibTimers = [];
    if (isNative) nat('cancelVibration');
    else if (typeof navigator.vibrate === 'function') { try { navigator.vibrate(0); } catch {} }
  }

  // ──────────────────────────────────────────────
  // Pantalla encendida y segundo plano
  // ──────────────────────────────────────────────
  let wakeLock = null;

  async function lockScreen() {
    if (!prefs.awake) return;
    nat('keepAwake', { on: true });
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { wakeLock = null; }
  }
  function unlockScreen() {
    nat('keepAwake', { on: false });
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  // El navegador suelta el bloqueo al ocultar la pestaña: se vuelve a pedir.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && isPlaying) lockScreen();
  });

  function startBackground() {
    nat('startBackground', { text: `${getBPM()} BPM · ${getMeterId()}` });
  }
  // Botón "Detener" de la notificación del APK.
  window.addEventListener('metroNativeStop', () => { if (isPlaying) stopMetronome(); });

  // ──────────────────────────────────────────────
  // Registro de práctica
  // ──────────────────────────────────────────────
  const $logToday  = $('logToday');
  const $logWeek   = $('logWeek');
  const $logStreak = $('logStreak');
  const $logBars   = $('logBars');
  const $logName   = $('logName');
  const $logShare  = $('logShare');
  const $logClear  = $('logClear');
  const $logNotice = $('logNotice');

  let log = store.get('metro-log', {});          // { 'AAAA-MM-DD': segundos }
  if (!log || typeof log !== 'object' || Array.isArray(log)) log = {};
  let playSince = null;
  let logTimer  = null;

  const dayKey = d => {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };

  function flushLog() {
    if (playSince === null) return;
    const now = Date.now();
    const sec = (now - playSince) / 1000;
    playSince = now;
    if (sec <= 0 || sec > 3600) return;          // descarta saltos de reloj
    const k = dayKey(new Date());
    log[k] = Math.round(((log[k] || 0) + sec) * 10) / 10;
    store.set('metro-log', log);
    renderLog();
  }

  const fmtMin = sec => {
    const m = Math.round(sec / 60);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  };

  function logSummary() {
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const d = daysAgo(i);
      last7.push({ d, sec: log[dayKey(d)] || 0 });
    }
    // Racha: días seguidos con al menos un minuto. Hoy no la rompe si aún no se practica.
    let streak = 0;
    for (let i = 0; i < 3650; i++) {
      const ok = (log[dayKey(daysAgo(i))] || 0) >= 60;
      if (ok) streak++;
      else if (i > 0) break;
    }
    return { last7, today: last7[6].sec, week: last7.reduce((a, x) => a + x.sec, 0), streak };
  }

  function renderLog() {
    const s = logSummary();
    $logToday.textContent  = fmtMin(s.today);
    $logWeek.textContent   = fmtMin(s.week);
    $logStreak.textContent = String(s.streak);
    const max = Math.max(60, ...s.last7.map(x => x.sec));
    $logBars.innerHTML = '';
    for (const x of s.last7) {
      const col = document.createElement('div');
      col.className = 'log-bar' + (x.sec >= 30 ? ' has' : '');
      const bar = document.createElement('i');
      bar.style.height = Math.round(x.sec / max * 100) + '%';
      const lbl = document.createElement('span');
      lbl.textContent = x.d.toLocaleDateString('es', { weekday: 'short' }).slice(0, 2);
      col.title = `${x.d.toLocaleDateString('es')}: ${fmtMin(x.sec)}`;
      col.append(bar, lbl);
      $logBars.appendChild(col);
    }
  }

  $logName.value = store.get('metro-student', '') || '';
  $logName.addEventListener('change', () => store.set('metro-student', $logName.value.trim()));

  $logShare.addEventListener('click', async () => {
    flushLog();
    const s = logSummary();
    const name = $logName.value.trim();
    const lines = [
      `Práctica con metrónomo${name ? ' — ' + name : ''}`,
      `Hoy: ${fmtMin(s.today)}`,
      `Últimos 7 días: ${fmtMin(s.week)}`,
      `Días seguidos: ${s.streak}`,
      ...s.last7.map(x => `· ${x.d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })}: ${fmtMin(x.sec)}`),
    ];
    const done = await shareText(lines.join('\n'), 'Registro de práctica');
    $logNotice.textContent = done === 'copied' ? 'Resumen copiado: pégalo en el chat con tu profesor.'
                           : done === 'shared' ? 'Resumen enviado.'
                           : 'No se pudo compartir en este dispositivo.';
  });

  $logClear.addEventListener('click', () => {
    if (!confirm('¿Borrar todo el registro de práctica de este dispositivo?')) return;
    log = {};
    store.set('metro-log', log);
    renderLog();
  });

  // ──────────────────────────────────────────────
  // Arranque / parada (llamados por script.js)
  // ──────────────────────────────────────────────
  function start() {
    playSince = Date.now();
    clearInterval(logTimer);
    logTimer = setInterval(flushLog, 20000);
    lockScreen();
    if (isNative && prefs.bg) startBackground();
  }
  function stop() {
    flushLog();
    playSince = null;
    clearInterval(logTimer); logTimer = null;
    cancelVibration();
    unlockScreen();
    nat('stopBackground');
  }
  window.addEventListener('pagehide', flushLog);

  // ──────────────────────────────────────────────
  // Ajustes como dato: capturar, aplicar, codificar
  // ──────────────────────────────────────────────
  function captureConfig() {
    const c = {
      b: tempoRampBase !== null ? tempoRampBase : getBPM(),
      m: getMeterId(),
      s: $subdiv.value,
      a: accents.slice(),
      t: $sonido.value,
      p: activePattern,
    };
    if (isIrregular()) c.g = $grouping.value;
    if ($countInChk.checked) c.ci = intOf($countInBars, 1, 1, 4);
    if ($gapChk.checked)  c.gp = [intOf($gapPlay, 2, 1, 32), intOf($gapMute, 2, 0, 32)];
    if ($rampChk.checked) c.rp = [intOf($rampBars, 4, 1, 64), intOf($rampAmount, 4, 1, 40), intOf($rampMax, 180, 30, 400)];
    return c;
  }

  const hasOption = (sel, v) => [...sel.options].some(o => o.value === v);
  const num = (v, def, lo, hi) => clamp(parseInt(v) || def, lo, hi);

  function applyConfig(c) {
    if (!c || typeof c !== 'object') return false;
    const was = isPlaying;
    if (was) stopMetronome();

    $compas.value = METERS[c.m] ? c.m : '4/4';
    accents = [];
    buildGroupingOptions();
    if (typeof c.g === 'string' && hasOption($grouping, c.g)) $grouping.value = c.g;

    activePattern = (PATTERNS[c.p] && PATTERN_METER[c.p] === $compas.value) ? c.p : 'off';
    setPatternUI(activePattern);
    buildAll();

    if (typeof c.s === 'string' && hasOption($subdiv, c.s)) $subdiv.value = c.s;
    const n = getGroups().length;
    if (Array.isArray(c.a) && c.a.length === n) {
      accents = c.a.map(x => clamp(parseInt(x) || 0, 0, 2));
      buildAccentGrid();
    }
    if (typeof c.t === 'string' && hasOption($sonido, c.t)) $sonido.value = c.t;

    $countInChk.checked = !!c.ci;
    if (c.ci) $countInBars.value = String(num(c.ci, 1, 1, 4));
    $gapChk.checked = Array.isArray(c.gp);
    if (Array.isArray(c.gp)) {
      $gapPlay.value = String(num(c.gp[0], 2, 1, 32));
      $gapMute.value = String(clamp(parseInt(c.gp[1]) || 0, 0, 32));
    }
    $rampChk.checked = Array.isArray(c.rp);
    if (Array.isArray(c.rp)) {
      $rampBars.value   = String(num(c.rp[0], 4, 1, 64));
      $rampAmount.value = String(num(c.rp[1], 4, 1, 40));
      $rampMax.value    = String(num(c.rp[2], 180, 30, 400));
    }

    $bpm.value = String(num(c.b, 120, 30, 400));
    onBPMChanged();
    rebuildTiming();
    rebuildPattern();
    if (was) startMetronome();
    return true;
  }

  // base64url sobre UTF-8, para que los nombres con tildes viajen bien.
  function encode(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(str) {
    try {
      const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch { return null; }
  }

  function shareBase() {
    if (isNative || !location.protocol.startsWith('http')
        || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return PUBLIC_URL;
    return location.origin + location.pathname;
  }
  const linkFor = (kind, data) => `${shareBase()}#${kind}=${encode(data)}`;

  /** Lee "#p=…" (un ajuste) o "#s=…" (un setlist) de un enlace o del hash. */
  function parseShared(text) {
    const m = /[#&?]([ps])=([A-Za-z0-9_-]+)/.exec(String(text || ''));
    if (!m) return null;
    const data = decode(m[2]);
    if (!data) return null;
    if (m[1] === 'p' && data.c) return { kind: 'p', item: cleanItem(data) };
    if (m[1] === 's' && Array.isArray(data)) {
      return { kind: 's', items: data.slice(0, 60).map(cleanItem).filter(Boolean) };
    }
    return null;
  }
  function cleanItem(it) {
    if (!it || typeof it !== 'object' || !it.c || typeof it.c !== 'object') return null;
    return { n: String(it.n || 'Sin nombre').slice(0, 40), c: it.c };
  }

  // ──────────────────────────────────────────────
  // Setlist
  // ──────────────────────────────────────────────
  const $setName     = $('setName');
  const $setSave     = $('setSave');
  const $setList     = $('setList');
  const $setPrev     = $('setPrev');
  const $setNext     = $('setNext');
  const $setShareCur = $('setShareCur');
  const $setShareAll = $('setShareAll');
  const $setImport   = $('setImport');
  const $setNotice   = $('setNotice');

  let setlist = store.get('metro-setlist', []);
  if (!Array.isArray(setlist)) setlist = [];
  setlist = setlist.map(cleanItem).filter(Boolean);
  let setCur = -1;

  const saveSetlist = () => store.set('metro-setlist', setlist);

  function renderSetlist() {
    $setList.innerHTML = '';
    setlist.forEach((it, i) => {
      const li = document.createElement('li');
      li.className = 'set-item' + (i === setCur ? ' cur' : '');

      const load = document.createElement('button');
      load.type = 'button';
      load.className = 'set-load';
      load.dataset.act = 'load';
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = `${i + 1}. ${it.n}`;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${num(it.c.b, 120, 30, 400)} · ${METERS[it.c.m] ? it.c.m : '4/4'}`;
      load.append(nm, meta);

      const share = document.createElement('button');
      share.type = 'button';
      share.className = 'set-mini';
      share.dataset.act = 'share';
      share.textContent = '↗';
      share.setAttribute('aria-label', `Compartir ${it.n}`);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'set-mini';
      del.dataset.act = 'del';
      del.textContent = '✕';
      del.setAttribute('aria-label', `Eliminar ${it.n}`);

      li.dataset.idx = String(i);
      li.append(load, share, del);
      $setList.appendChild(li);
    });
    const many = setlist.length > 1;
    $setPrev.disabled = $setNext.disabled = !many;
    $setShareAll.disabled = setlist.length === 0;
  }

  function loadItem(i) {
    if (!setlist.length) return;
    setCur = (i + setlist.length) % setlist.length;
    const it = setlist[setCur];
    applyConfig(it.c);
    $setName.value = it.n;
    $setNotice.textContent = `Cargado: ${it.n}`;
    $srStatus.textContent = `Ajuste ${it.n} cargado`;
    renderSetlist();
  }

  $setSave.addEventListener('click', () => {
    const name = $setName.value.trim() || `Ajuste ${setlist.length + 1}`;
    const item = { n: name.slice(0, 40), c: captureConfig() };
    const same = setlist.findIndex(x => x.n.toLowerCase() === item.n.toLowerCase());
    if (same >= 0) { setlist[same] = item; setCur = same; }
    else { setlist.push(item); setCur = setlist.length - 1; }
    saveSetlist();
    renderSetlist();
    $setNotice.textContent = same >= 0 ? `Actualizado: ${item.n}` : `Guardado: ${item.n}`;
  });

  $setList.addEventListener('click', e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const i = parseInt(btn.closest('.set-item').dataset.idx);
    const it = setlist[i];
    if (!it) return;
    if (btn.dataset.act === 'load') loadItem(i);
    else if (btn.dataset.act === 'share') openShare(it.n, linkFor('p', it));
    else if (btn.dataset.act === 'del') {
      if (!confirm(`¿Eliminar "${it.n}" del setlist?`)) return;
      setlist.splice(i, 1);
      if (setCur === i) setCur = -1; else if (setCur > i) setCur--;
      saveSetlist();
      renderSetlist();
    }
  });

  $setPrev.addEventListener('click', () => loadItem((setCur < 0 ? 0 : setCur) - 1));
  $setNext.addEventListener('click', () => loadItem(setCur + 1));

  $setShareCur.addEventListener('click', () => {
    const name = $setName.value.trim() || 'Ajuste';
    openShare(name, linkFor('p', { n: name.slice(0, 40), c: captureConfig() }));
  });
  $setShareAll.addEventListener('click', () => {
    if (setlist.length) openShare(`Setlist (${setlist.length})`, linkFor('s', setlist));
  });
  $setImport.addEventListener('click', () => {
    const txt = prompt('Pega aquí el enlace que te compartieron:');
    if (txt === null) return;
    if (!receiveShared(parseShared(txt)))
      $setNotice.textContent = 'Ese enlace no contiene ajustes del metrónomo.';
  });

  /** Aplica lo recibido por enlace. Un ajuste se carga; un setlist se agrega. */
  function receiveShared(shared) {
    if (!shared) return false;
    if (shared.kind === 'p' && shared.item) {
      applyConfig(shared.item.c);
      $setName.value = shared.item.n;
      $setNotice.textContent = `Recibido: ${shared.item.n}. Toca "Guardar actual" para dejarlo en tu setlist.`;
      return true;
    }
    if (shared.kind === 's' && shared.items.length) {
      let added = 0;
      for (const it of shared.items) {
        if (setlist.length >= 200) break;
        const same = setlist.findIndex(x => x.n.toLowerCase() === it.n.toLowerCase());
        if (same >= 0) setlist[same] = it; else setlist.push(it);
        added++;
      }
      saveSetlist();
      renderSetlist();
      $setNotice.textContent = `Se agregaron ${added} ajustes al setlist.`;
      return true;
    }
    return false;
  }

  // ──────────────────────────────────────────────
  // Compartir: enlace, QR y hoja de compartir del sistema
  // ──────────────────────────────────────────────
  const $shareDlg    = $('shareDlg');
  const $shareTitle  = $('shareTitle');
  const $shareQr     = $('shareQr');
  const $shareLink   = $('shareLink');
  const $shareCopy   = $('shareCopy');
  const $shareSend   = $('shareSend');
  const $shareClose  = $('shareClose');
  const $shareNotice = $('shareNotice');
  const SHARE_HINT   = 'Quien abra el enlace o escanee el código recibe estos ajustes.';

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      ($shareDlg.open ? $shareDlg : document.body).appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }

  /** Devuelve 'shared', 'copied' o 'failed'. */
  async function shareText(text, title) {
    if (isNative) {
      const r = await nat('share', { text, title });
      if (r && r.ok) return 'shared';
    } else if (navigator.share) {
      try { await navigator.share({ title, text }); return 'shared'; }
      catch (e) { if (e && e.name === 'AbortError') return 'shared'; }
    }
    return (await copyText(text)) ? 'copied' : 'failed';
  }

  function qrSvg(text) {
    if (typeof qrcode !== 'function') return '';
    try {
      const qr = qrcode(0, 'L');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch { return ''; }   // demasiado largo para un QR
  }

  function openShare(title, link) {
    $shareTitle.textContent = `Compartir: ${title}`;
    $shareLink.value = link;
    const svg = qrSvg(link);
    $shareQr.innerHTML = svg;
    $shareNotice.textContent = svg ? SHARE_HINT
      : 'Es demasiado largo para un código QR: comparte el enlace.';
    $shareSend.hidden = !(isNative || navigator.share);
    if ($shareDlg.showModal) $shareDlg.showModal(); else $shareDlg.setAttribute('open', '');
  }

  $shareCopy.addEventListener('click', async () => {
    $shareNotice.textContent = (await copyText($shareLink.value))
      ? 'Enlace copiado.' : 'No se pudo copiar: mantén presionado el enlace y cópialo.';
  });
  $shareSend.addEventListener('click', async () => {
    const r = await shareText($shareLink.value, 'Metrónomo Musicala');
    if (r === 'copied') $shareNotice.textContent = 'Enlace copiado.';
  });
  $shareClose.addEventListener('click', () => {
    if ($shareDlg.close) $shareDlg.close(); else $shareDlg.removeAttribute('open');
  });
  $shareLink.addEventListener('focus', () => $shareLink.select());

  // ──────────────────────────────────────────────
  // Init
  // ──────────────────────────────────────────────
  syncPrefsUI();
  renderLog();
  renderSetlist();

  // Enlace compartido abierto en el navegador: se aplica y se limpia el hash
  // para que recargar la página no lo vuelva a importar.
  function consumeHash() {
    const shared = parseShared(location.hash);
    if (!shared) return;
    if (receiveShared(shared)) {
      const card = $setName.closest('details');
      if (card) card.open = true;
    }
    try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  }
  consumeHash();
  window.addEventListener('hashchange', consumeHash);
})();

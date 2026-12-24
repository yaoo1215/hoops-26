/* Continuous 60fps 2D Basketball Tactical Simulation Engine.
   - Zero mid-play teleports: possessions flow continuously from tip-off, made-basket
     baseline inbounds, live defensive rebounds, and live steals.
   - Arrival-driven NBA playbooks: PnR (roll/pop/kick), 5-Out Drive & Kick, Off-Screen
     Floppy/Pindown, High-Post Give-and-Go Cut, Low-Post Backdown/Split, Clearout ISO,
     and 3-Lane Fast Break.
   - Unified simulation clock: pause freezes all players/ball/clocks seamlessly, and
     1x/2x/4x speed scales movement & timing identically so players always reach their
     true court spots before passing or shooting. */
const root = typeof window !== 'undefined' ? window : globalThis;

  const W = 940, H = 500, MID = 470;
  const HOOP = { right: [872, 250], left: [68, 250] };
  const NS = 'http://www.w3.org/2000/svg';

  const PLAY_LABEL = {
    transition: '转换快攻',
    pnr: '挡拆配合',
    iso: '清空单打',
    post: '低位背打',
    spot: '五外传导',
    cut: '高位策应空切',
    offscreen: '无球掩护兜出',
  };

  let el = null;
  let svg = null;
  let meta = { home: {}, away: {} };
  let raf = null;
  let lastFrame = 0;
  let simTime = 0;
  let runToken = 0;
  let frameCount = 0;
  let cachedDom = { spLayer: null, spPoly: null, spLanes: [], ballDot: null, ballShadow: null };
  let compactMode = false;
  let speed = 1;
  let paused = false;
  let showShots = true;
  let showTactics = true;
  let soundOn = (function () {
    try { return localStorage.getItem('nbagm.sound') !== '0'; } catch (e) { return true; }
  })();

  const waiters = []; // { resolve, token, until, cond }
  let activeBallAnim = null; // { fromX, fromY, toX, toY, arcH, t, dur, token, resolve, trackId, holdOnEnd, onApex }

  const state = {
    five: { home: [], away: [] },
    off: 'home',
    initialized: false,
    pos: {},          // id -> { x, y, vx, vy, tx, ty, spd, baseSpd, side, node, ph, pos, mark, offX, offY }
    pmap: {},         // id -> { id, pos, num, name, three, spd }
    hot: {},          // id -> heat
    shots: [],
    defMode: 'man',   // 'man' | 'transition' | 'crash' | 'ft' | 'tip'
    screen: null,     // { x, y, until }
    helpDriver: null, // id currently driving paint
    ball: { x: MID, y: 250, z: 0, holder: null, flight: false, loose: false },
    clockAnim: null,  // { startGame, endGame, startSim, durSim, shotStart, onClock }
  };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist2 = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  const hoopFor = (side) => HOOP[side === 'home' ? 'right' : 'left'];
  const ownHoopFor = (side) => HOOP[side === 'home' ? 'left' : 'right'];
  const dirFor = (side) => (side === 'home' ? 1 : -1);

  // Convert attacking-hoop-relative (dx behind hoop, dy from center) -> absolute court coords
  function pt(offSide, dx, dy) {
    const [hx, hy] = hoopFor(offSide);
    const d = dirFor(offSide);
    return [clamp(hx - d * dx, 24, W - 24), clamp(hy + dy, 26, H - 26)];
  }
  function ownPt(offSide, dx, dy) {
    const [ox, oy] = ownHoopFor(offSide);
    const d = dirFor(offSide);
    return [clamp(ox + d * dx, 18, W - 18), clamp(oy + dy, 26, H - 26)];
  }

  /* ---------------- Web Audio SFX ---------------- */
  let audioCtx = null;
  function getAudio() {
    if (!soundOn) return null;
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch (e) { return null; }
  }

  function playSfx(kind) {
    const ctx = getAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      if (kind === 'swish' || kind === 'swish3') {
        const len = Math.floor(ctx.sampleRate * 0.14);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filt = ctx.createBiquadFilter();
        filt.type = 'bandpass';
        filt.frequency.setValueAtTime(2800, now);
        filt.frequency.exponentialRampToValueAtTime(950, now + 0.13);
        filt.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.17, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        src.connect(filt).connect(g).connect(ctx.destination);
        src.start(now);
        if (kind === 'swish3') {
          const osc = ctx.createOscillator(), og = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(660, now + 0.03);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.16);
          og.gain.setValueAtTime(0.055, now + 0.03);
          og.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
          osc.connect(og).connect(ctx.destination);
          osc.start(now + 0.03); osc.stop(now + 0.23);
        }
      } else if (kind === 'clank') {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(205, now);
        osc.frequency.exponentialRampToValueAtTime(112, now + 0.09);
        g.gain.setValueAtTime(0.13, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(g).connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.11);
      } else if (kind === 'whistle') {
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o1.type = 'sine'; o2.type = 'sine';
        o1.frequency.setValueAtTime(2820, now); o2.frequency.setValueAtTime(2895, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.07, now + 0.02);
        g.gain.setValueAtTime(0.07, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
        o1.connect(g); o2.connect(g); g.connect(ctx.destination);
        o1.start(now); o2.start(now); o1.stop(now + 0.21); o2.stop(now + 0.21);
      } else if (kind === 'block') {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(175, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.12);
        g.gain.setValueAtTime(0.17, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(g).connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.14);
      } else if (kind === 'pass') {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(250, now);
        osc.frequency.exponentialRampToValueAtTime(135, now + 0.045);
        g.gain.setValueAtTime(0.04, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(g).connect(ctx.destination);
        osc.start(now); osc.stop(now + 0.055);
      } else if (kind === 'buzzer') {
        [130, 195, 260].forEach((f) => {
          const osc = ctx.createOscillator(), g = ctx.createGain();
          osc.type = 'sawtooth'; osc.frequency.setValueAtTime(f, now);
          g.gain.setValueAtTime(0.045, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          osc.connect(g).connect(ctx.destination);
          osc.start(now); osc.stop(now + 0.46);
        });
      }
    } catch (e) { /* ignore */ }
  }

  function setSound(on) {
    soundOn = !!on;
    try { localStorage.setItem('nbagm.sound', soundOn ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  function isSoundOn() { return soundOn; }

  /* ---------------- colors & labels ---------------- */
  function teamColor(hex) {
    if (!hex) return '#8fb3d9';
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#8fb3d9';
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, sat = 0;
    const l0 = (max + min) / 2, d = max - min;
    if (d > 0.0001) {
      sat = l0 > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    const grey = sat < 0.12;
    const l = grey ? 0.66 : clamp(l0, 0.48, 0.58);
    const S = grey ? 0 : clamp(sat, 0.40, 0.72);
    const hue2rgb = (p1, q1, t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p1 + (q1 - p1) * 6 * tt;
      if (tt < 1 / 2) return q1;
      if (tt < 2 / 3) return p1 + (q1 - p1) * (2 / 3 - tt) * 6;
      return p1;
    };
    const q = l < 0.5 ? l * (1 + S) : l + S - l * S;
    const p1 = 2 * l - q;
    return `rgb(${Math.round(hue2rgb(p1, q, h + 1 / 3) * 255)},${Math.round(hue2rgb(p1, q, h) * 255)},${Math.round(hue2rgb(p1, q, h - 1 / 3) * 255)})`;
  }

  function shortLabel(name) {
    if (!name) return '';
    const s = String(name).trim();
    if (s.includes('·')) return s.split('·').pop().slice(0, 4);
    if (/[\u4e00-\u9fa5]/.test(s)) return s.slice(-3);
    const parts = s.split(/\s+/);
    return parts[parts.length - 1].slice(0, 7);
  }

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbDist(a, b) {
    if (!a || !b) return 999;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function parseRgbStr(s) {
    const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(s || '');
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }

  // Ensure home & away jersey colors are always clearly distinguishable (like NBA Home vs Away jerseys)
  function resolveMatchColors(homeMeta, awayMeta) {
    const hFill = teamColor(homeMeta && homeMeta.color);
    let aFill = teamColor(awayMeta && awayMeta.color);
    let aStroke = '#ffffff';
    let aText = '#080c12';
    const hRgb = parseRgbStr(hFill);
    const aRgb = parseRgbStr(aFill);
    if (rgbDist(hRgb, aRgb) < 110) {
      // Try away team's alt color first if it isn't white/black and is distinct from home
      const altHex = awayMeta && awayMeta.alt;
      const altRgbRaw = hexToRgb(altHex);
      const isAltChromatic = altRgbRaw && (Math.max(...altRgbRaw) - Math.min(...altRgbRaw) > 35);
      const altFill = isAltChromatic ? teamColor(altHex) : null;
      if (altFill && rgbDist(hRgb, parseRgbStr(altFill)) >= 115) {
        aFill = altFill;
      } else {
        // Classic NBA crisp white/ice road jersey with away team color trim
        aFill = '#e8f0fa';
        aStroke = aFill === '#e8f0fa' ? (teamColor(awayMeta && awayMeta.color) || '#2fb5ff') : '#ffffff';
        aText = '#0b1220';
      }
    }
    return {
      home: { fill: hFill, stroke: '#ffffff', text: '#080c12' },
      away: { fill: aFill, stroke: aStroke, text: aText },
    };
  }

  let matchPalette = {
    home: { fill: '#ff6b35', stroke: '#ffffff', text: '#080c12' },
    away: { fill: '#2fb5ff', stroke: '#ffffff', text: '#080c12' },
  };

  /* ---------------- court SVG ---------------- */
  function courtSvg() {
    matchPalette = resolveMatchColors(meta.home, meta.away);
    const hCol = matchPalette.home.fill;
    const aCol = matchPalette.away.fill;
    const hAbbr = (meta.home && meta.home.abbr) || '';
    let planks = '';
    for (let y = 26; y < H - 14; y += 22) {
      planks += `<line x1="14" y1="${y}" x2="${W - 14}" y2="${y}" stroke="#ffffff" stroke-opacity="0.025" stroke-width="1"/>`;
    }
    return `
      <defs>
        <radialGradient id="ct-glow" cx="50%" cy="50%" r="65%">
          <stop offset="0%" stop-color="#182438"/>
          <stop offset="65%" stop-color="#101827"/>
          <stop offset="100%" stop-color="#0b101a"/>
        </radialGradient>
        <radialGradient id="ct-ball-grad" cx="35%" cy="30%" r="65%">
          <stop offset="0%" stop-color="#ffbb55"/>
          <stop offset="55%" stop-color="#f07d22"/>
          <stop offset="100%" stop-color="#9e4308"/>
        </radialGradient>
        <filter id="ct-shadow" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55"/>
        </filter>
        <marker id="ct-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 0 1 L 8 5 L 0 9 z" fill="#2fb5ff" fill-opacity="0.75"/>
        </marker>
      </defs>
      <g id="ct-floor">
        <rect x="0" y="0" width="${W}" height="${H}" fill="url(#ct-glow)" rx="12"/>
        ${planks}
        <rect x="14" y="14" width="${W - 28}" height="${H - 28}" fill="none" stroke="#314563" stroke-width="3" rx="4"/>
        <rect x="14" y="170" width="190" height="160" fill="${aCol}" fill-opacity="0.11" stroke="#314563" stroke-width="2.5"/>
        <rect x="${W - 204}" y="170" width="190" height="160" fill="${hCol}" fill-opacity="0.11" stroke="#314563" stroke-width="2.5"/>
        <line x1="${MID}" y1="14" x2="${MID}" y2="${H - 14}" stroke="#314563" stroke-width="2"/>
        <circle cx="${MID}" cy="250" r="54" fill="${hCol}" fill-opacity="0.08" stroke="#3a5173" stroke-width="2"/>
        <circle cx="${MID}" cy="250" r="14" fill="none" stroke="#3a5173" stroke-width="1.5"/>
        ${hAbbr ? `<text x="${MID}" y="256" text-anchor="middle" font-size="20" font-weight="900" letter-spacing="2" fill="#ffffff" fill-opacity="0.10">${hAbbr}</text>` : ''}
        <!-- seamless 3-point lines (r=225 around hoop, intersecting y=44/456 at dx=90.5) -->
        <path d="M 14 44 L 158.5 44 A 225 225 0 0 1 158.5 456 L 14 456" fill="none" stroke="#314563" stroke-width="2"/>
        <path d="M ${W - 14} 44 L ${W - 158.5} 44 A 225 225 0 0 0 ${W - 158.5} 456 L ${W - 14} 456" fill="none" stroke="#314563" stroke-width="2"/>
        <!-- free throw circles & restricted areas -->
        <path d="M 204 170 A 80 80 0 0 1 204 330" fill="none" stroke="#314563" stroke-width="2"/>
        <path d="M 204 170 A 80 80 0 0 0 204 330" fill="none" stroke="#314563" stroke-width="1.6" stroke-dasharray="6 5"/>
        <path d="M 52 214 A 38 38 0 0 1 52 286" fill="none" stroke="#3c5477" stroke-width="1.8"/>
        <path d="M ${W - 204} 170 A 80 80 0 0 0 ${W - 204} 330" fill="none" stroke="#314563" stroke-width="2"/>
        <path d="M ${W - 204} 170 A 80 80 0 0 1 ${W - 204} 330" fill="none" stroke="#314563" stroke-width="1.6" stroke-dasharray="6 5"/>
        <path d="M ${W - 52} 214 A 38 38 0 0 0 ${W - 52} 286" fill="none" stroke="#3c5477" stroke-width="1.8"/>
        <!-- backboards -->
        <line x1="50" y1="222" x2="50" y2="278" stroke="#c8d8ef" stroke-width="4" stroke-linecap="round" stroke-opacity="0.72"/>
        <line x1="${W - 50}" y1="222" x2="${W - 50}" y2="278" stroke="#c8d8ef" stroke-width="4" stroke-linecap="round" stroke-opacity="0.72"/>
      </g>
      <g id="ct-shots" style="display:${showShots ? '' : 'none'}"></g>
      <g id="ct-spacing"></g>
      <g id="ct-tactics" style="display:${showTactics ? '' : 'none'}"></g>
      <g id="ct-fx"></g>
      <g id="ct-players"></g>
      <g id="ct-ball-shadow-layer"><ellipse id="ct-ball-shadow" cx="${MID}" cy="250" rx="7" ry="4" fill="#000000" fill-opacity="0.45"/></g>
      <g id="ct-ball"></g>
      <g id="ct-rims">
        <g id="ct-rim-left" transform="translate(${HOOP.left[0]},${HOOP.left[1]})">
          <circle r="10.5" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="3 3" id="ct-net-left"/>
          <circle r="8.5" fill="none" stroke="#ff7a33" stroke-width="3.2"/>
        </g>
        <g id="ct-rim-right" transform="translate(${HOOP.right[0]},${HOOP.right[1]})">
          <circle r="10.5" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="3 3" id="ct-net-right"/>
          <circle r="8.5" fill="none" stroke="#ff7a33" stroke-width="3.2"/>
        </g>
      </g>
      <g id="ct-banner" opacity="0">
        <rect x="${MID - 108}" y="18" width="216" height="26" rx="13" fill="#09101c" fill-opacity="0.88" stroke="#334c70" stroke-width="1"/>
        <text id="ct-banner-text" x="${MID}" y="35" text-anchor="middle" font-size="12" font-weight="700" fill="#dbe9ff"></text>
      </g>
      <g id="ct-overlay"></g>`;
  }

  function init(svgEl, m) {
    el = svgEl;
    meta = m || { home: {}, away: {} };
    cancelAll();
    simTime = 0;
    frameCount = 0;
    paused = false;
    compactMode = typeof window !== 'undefined' && (
      window.innerWidth <= 820
      || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
    );
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:430px;display:block;margin:0 auto" preserveAspectRatio="xMidYMid meet">${courtSvg()}</svg>`;
    svg = el.querySelector('svg');
    state.pos = {};
    state.shots = [];
    state.hot = {};
    state.initialized = false;
    state.defMode = 'man';
    state.screen = null;
    state.helpDriver = null;
    state.clockAnim = null;
    state.ball = { x: MID, y: 250, z: 0, holder: null, flight: false, loose: false };

    const bg = document.createElementNS(NS, 'g');
    bg.setAttribute('id', 'ct-ball-dot');
    bg.innerHTML = `
      <circle r="8" fill="url(#ct-ball-grad)" stroke="#3d1b02" stroke-width="1.2"/>
      <path d="M -7 0 Q 0 -3 7 0 M 0 -7.5 Q 2.5 0 0 7.5" fill="none" stroke="#3d1b02" stroke-width="0.9" stroke-opacity="0.72"/>`;
    el.querySelector('#ct-ball').appendChild(bg);

    // Pre-allocate reusable SVG spacing polygon & 4 passing lane lines (0 innerHTML GC churn per frame!)
    const spLayer = svg.querySelector('#ct-spacing');
    const spPoly = document.createElementNS(NS, 'polygon');
    spPoly.setAttribute('fill-opacity', '0.06');
    spPoly.setAttribute('stroke-opacity', '0.24');
    spPoly.setAttribute('stroke-width', '1.4');
    spPoly.setAttribute('visibility', 'hidden');
    spLayer.appendChild(spPoly);
    const spLanes = [];
    for (let i = 0; i < 4; i++) {
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('stroke-opacity', '0.22');
      ln.setAttribute('stroke-width', '1.3');
      ln.setAttribute('stroke-dasharray', '4 5');
      ln.setAttribute('visibility', 'hidden');
      spLayer.appendChild(ln);
      spLanes.push(ln);
    }
    cachedDom = {
      spLayer,
      spPoly,
      spLanes,
      ballDot: bg,
      ballShadow: svg.querySelector('#ct-ball-shadow'),
    };

    if (raf) cancelAnimationFrame(raf);
    lastFrame = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function cancelAll() {
    runToken++;
    activeBallAnim = null;
    state.clockAnim = null;
    while (waiters.length) {
      const w = waiters.pop();
      try { w.resolve(false); } catch (e) { /* ignore */ }
    }
  }

  function stop() {
    cancelAll();
    if (raf) { cancelAnimationFrame(raf); raf = null; }
  }

  function setPaused(p) { paused = !!p; }
  function isPaused() { return paused; }
  function setSpeed(x) { speed = Math.max(0.5, Math.min(8, Number(x) || 1)); }
  function setHot(hotMap) { state.hot = hotMap || {}; }

  function setShotChart(visible) {
    showShots = !!visible;
    const layer = svg && svg.querySelector('#ct-shots');
    if (layer) layer.style.display = showShots ? '' : 'none';
  }
  function setTacticsVisible(visible) {
    showTactics = !!visible;
    const layer = svg && svg.querySelector('#ct-tactics');
    if (layer) layer.style.display = showTactics ? '' : 'none';
  }
  function isTacticsVisible() { return showTactics; }

  function clearShots() {
    state.shots = [];
    const layer = svg && svg.querySelector('#ct-shots');
    if (layer) layer.innerHTML = '';
  }
  function clearTactics() {
    const layer = svg && svg.querySelector('#ct-tactics');
    if (layer) layer.innerHTML = '';
  }

  /* ---------------- sim-clock waiters (pause & speed coherent!) ---------------- */
  function simWait(sec) {
    const myRun = runToken;
    if (sec <= 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      waiters.push({ resolve, token: myRun, until: simTime + sec, cond: null });
    });
  }

  function simWaitUntil(condFn, maxSec = 3.0) {
    const myRun = runToken;
    if (condFn()) return Promise.resolve(true);
    return new Promise((resolve) => {
      waiters.push({ resolve, token: myRun, until: simTime + maxSec, cond: condFn });
    });
  }

  function arrived(id, tol = 14) {
    const p = state.pos[id];
    if (!p) return true;
    return dist2(p.x, p.y, p.tx, p.ty) <= tol;
  }

  function arrivedAll(ids, tol = 18) {
    return ids.every((id) => arrived(id, tol));
  }

  /* ---------------- player nodes & lineups ---------------- */
  function makeNode(id, p, side) {
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('data-pid', id);
    const pal = side === 'home' ? matchPalette.home : matchPalette.away;
    const num = (p.jersey || p.num || p.pos || '').toString().slice(0, 3);
    const label = shortLabel(p.name);
    const isSpacer = (p.three || 0) >= 76 && ((p.tendency && p.tendency.three >= 24) || p.offRole === 'stretchBig' || p.offRole === 'moreyShooter' || p.offRole === 'threeAndD');
    g.innerHTML = `
      <ellipse cx="0" cy="11" rx="12" ry="5" fill="#000000" fill-opacity="0.38"/>
      <polygon class="ct-dir" points="18,0 11,-5 11,5" fill="${pal.stroke}" fill-opacity="0.72"/>
      <circle class="ct-ring-spacer" r="17" fill="none" stroke="#2fb5ff" stroke-width="1.3" stroke-dasharray="3 3" opacity="${isSpacer ? '0.45' : '0'}"/>
      <circle class="ct-ring-hot" r="20.5" fill="none" stroke="#ff6b35" stroke-width="2" stroke-dasharray="4 3" opacity="0"/>
      <circle class="ct-ring-ball" r="19" fill="none" stroke="#ffd27a" stroke-width="2.4" opacity="0"/>
      <circle class="ct-body" r="13.5" fill="${pal.fill}" stroke="${pal.stroke}" stroke-width="${pal.stroke === '#ffffff' ? '2' : '2.6'}" stroke-opacity="0.95"${compactMode ? '' : ' filter="url(#ct-shadow)"'}/>
      <text text-anchor="middle" y="4" font-size="10" font-weight="800" fill="${pal.text}">${num}</text>
      ${label ? `<text class="ct-lbl" text-anchor="middle" y="25" font-size="9.5" font-weight="700" fill="#dce7f7" stroke="#080c12" stroke-width="2.6" paint-order="stroke">${label}</text>` : ''}`;
    g._dir = g.querySelector('.ct-dir');
    g._spRing = g.querySelector('.ct-ring-spacer');
    g._ballRing = g.querySelector('.ct-ring-ball');
    g._hotRing = g.querySelector('.ct-ring-hot');
    el.querySelector('#ct-players').appendChild(g);
    return g;
  }

  function baseSpeedOf(p) {
    const s = (p && p.spd != null) ? p.spd : 76;
    return 145 + (s - 68) * 1.35; // realistic ~130 to ~200 px/sec at 1x
  }

  // Initial tip-off lineup placement OR seamless live substitution (never teleports staying players!)
  function setLineups(five, players, offSide, forceReset = false) {
    if (!el || !svg) return;
    state.five = five;
    state.pmap = players || state.pmap || {};
    if (offSide) state.off = offSide;

    const keepIds = new Set([...(five.home || []), ...(five.away || [])]);
    // remove subbed-out players
    for (const id of Object.keys(state.pos)) {
      if (!keepIds.has(id) || forceReset) {
        if (state.pos[id].node) state.pos[id].node.remove();
        delete state.pos[id];
      }
    }

    const firstInit = !state.initialized || forceReset;
    for (const side of ['home', 'away']) {
      const ids = five[side] || [];
      const d = dirFor(side);
      ids.forEach((id, i) => {
        if (state.pos[id]) {
          state.pos[id].side = side;
          return;
        }
        const p = state.pmap[id] || { id, pos: 'SF', num: '', name: '' };
        let sx, sy;
        if (firstInit) {
          // natural tip-off / center-court positioning
          if (i === 4) { sx = MID - d * 24; sy = 250; }
          else if (i === 0) { sx = MID - d * 105; sy = 250; }
          else if (i === 1) { sx = MID - d * 78; sy = 155; }
          else if (i === 2) { sx = MID - d * 78; sy = 345; }
          else { sx = MID - d * 55; sy = i % 2 ? 205 : 295; }
        } else {
          // newly subbed player enters from the scorer's table sideline
          sx = MID + (side === 'home' ? 28 : -28) + rnd(-12, 12);
          sy = H - 20;
        }
        const node = makeNode(id, p, side);
        const bs = baseSpeedOf(p);
        state.pos[id] = {
          x: sx, y: sy, vx: 0, vy: 0, tx: sx, ty: sy,
          spd: bs, baseSpd: bs, side, node, ph: rnd(0, 6.28),
          pos: p.pos || 'SF', mark: null, offX: 10, offY: 8,
        };
      });
    }
    state.initialized = true;
    assignMarks(state.off);
  }

  function playersOn(side) { return (state.five[side] || []).filter((id) => state.pos[id]); }
  function bigsOn(side) { return playersOn(side).filter((id) => state.pos[id].pos === 'C' || state.pos[id].pos === 'PF'); }
  function guardsOn(side) { return playersOn(side).filter((id) => state.pos[id].pos === 'PG' || state.pos[id].pos === 'SG'); }

  function go(id, x, y, speedMul = 1.0) {
    const p = state.pos[id];
    if (!p) return;
    p.tx = clamp(x, 20, W - 20);
    p.ty = clamp(y, 24, H - 24);
    p.spd = p.baseSpd * speedMul;
  }
  function goPt(id, offSide, dx, dy, speedMul = 1.0) {
    const [x, y] = pt(offSide, dx, dy);
    go(id, x, y, speedMul);
    return [x, y];
  }

  function assignMarks(offSide) {
    const defSide = offSide === 'home' ? 'away' : 'home';
    const offIds = playersOn(offSide);
    const defIds = playersOn(defSide);
    // match by position order (PG->PG ... C->C)
    defIds.forEach((id, i) => {
      const p = state.pos[id];
      p.mark = offIds[i] || offIds[0] || null;
      p.offX = i % 2 ? 10 : -10;
      p.offY = i % 2 ? 8 : -8;
    });
  }

  /* ---------------- visual FX & tactical floor markers ---------------- */
  function setBanner(text) {
    if (!svg) return;
    const g = svg.querySelector('#ct-banner');
    const t = svg.querySelector('#ct-banner-text');
    if (!g || !t) return;
    if (!text) { g.setAttribute('opacity', '0'); return; }
    t.textContent = text;
    g.setAttribute('opacity', '1');
  }

  function drawCutArrow(x1, y1, x2, y2, color = '#2fb5ff') {
    if (!svg || !showTactics) return;
    const layer = svg.querySelector('#ct-tactics');
    if (!layer) return;
    const mx = (x1 + x2) * 0.5 + (y1 - y2) * 0.12;
    const my = (y1 + y2) * 0.5 + (x2 - x1) * 0.12;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-dasharray', '6 4');
    path.setAttribute('stroke-opacity', '0.68');
    path.setAttribute('marker-end', 'url(#ct-arrow)');
    layer.appendChild(path);
    setTimeout(() => { if (path.isConnected) path.remove(); }, Math.max(250, 1400 / speed));
  }

  function drawScreenMark(x, y, angDeg = 0) {
    if (!svg || !showTactics) return;
    const layer = svg.querySelector('#ct-tactics');
    if (!layer) return;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${angDeg})`);
    g.innerHTML = `<line x1="-16" y1="0" x2="16" y2="0" stroke="#2fb5ff" stroke-width="3.2" stroke-linecap="round" opacity="0.88"/>
      <line x1="0" y1="0" x2="0" y2="12" stroke="#2fb5ff" stroke-width="2.2" stroke-linecap="round" opacity="0.72"/>`;
    layer.appendChild(g);
    setTimeout(() => { if (g.isConnected) g.remove(); }, Math.max(250, 1100 / speed));
  }

  function drawPassLine(x1, y1, x2, y2, color = '#ffd27a') {
    if (!svg) return;
    const fx = svg.querySelector('#ct-fx');
    if (!fx) return;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', x1.toFixed(1)); line.setAttribute('y1', y1.toFixed(1));
    line.setAttribute('x2', x2.toFixed(1)); line.setAttribute('y2', y2.toFixed(1));
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', '2.2');
    line.setAttribute('stroke-dasharray', '6 5');
    line.setAttribute('stroke-opacity', '0.78');
    fx.appendChild(line);
    setTimeout(() => {
      line.style.transition = 'opacity 0.35s';
      line.style.opacity = '0';
      setTimeout(() => line.remove(), 380);
    }, Math.max(140, 420 / speed));
  }

  function spawnRing(x, y, color, r0 = 10, r1 = 44, dur = 480) {
    if (!svg) return;
    const fx = svg.querySelector('#ct-fx');
    if (!fx) return;
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', y.toFixed(1));
    c.setAttribute('r', r0); c.setAttribute('fill', 'none');
    c.setAttribute('stroke', color); c.setAttribute('stroke-width', '2.6');
    c.setAttribute('opacity', '0.9');
    fx.appendChild(c);
    const start = performance.now();
    const d = Math.max(120, dur / Math.sqrt(speed));
    function anim(now) {
      const t = clamp((now - start) / d, 0, 1);
      c.setAttribute('r', (r0 + (r1 - r0) * (1 - Math.pow(1 - t, 2))).toFixed(1));
      c.setAttribute('opacity', (0.9 * (1 - t)).toFixed(2));
      if (t < 1 && c.isConnected) requestAnimationFrame(anim);
      else c.remove();
    }
    requestAnimationFrame(anim);
  }

  function animateRim(side, made) {
    if (!svg) return;
    const rim = svg.querySelector(side === 'home' ? '#ct-rim-right' : '#ct-rim-left');
    const net = svg.querySelector(side === 'home' ? '#ct-net-right' : '#ct-net-left');
    const [hx, hy] = hoopFor(side);
    if (made) {
      spawnRing(hx, hy, '#37c98b', 9, 46, 520);
      if (net) {
        net.setAttribute('r', '14.5');
        net.setAttribute('stroke-opacity', '0.9');
        setTimeout(() => {
          if (!net.isConnected) return;
          net.setAttribute('r', '10.5');
          net.setAttribute('stroke-opacity', '0.22');
        }, Math.max(120, 280 / speed));
      }
    } else if (rim) {
      let k = 0;
      const shake = () => {
        if (!rim.isConnected || k >= 4) { if (rim.isConnected) rim.setAttribute('transform', `translate(${hx},${hy})`); return; }
        rim.setAttribute('transform', `translate(${hx + (k % 2 ? 2.5 : -2.5)},${hy})`);
        k++; setTimeout(shake, 42);
      };
      shake();
    }
  }

  function recordShot(x, y, made, side) {
    if (!svg) return;
    const layer = svg.querySelector('#ct-shots');
    if (!layer) return;
    state.shots.push({ x, y, made, side });
    const col = side === 'home' ? matchPalette.home.fill : matchPalette.away.fill;
    if (made) {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', y.toFixed(1));
      c.setAttribute('r', '5'); c.setAttribute('fill', col);
      c.setAttribute('fill-opacity', '0.80'); c.setAttribute('stroke', '#ffffff'); c.setAttribute('stroke-width', '1.2');
      layer.appendChild(c);
    } else {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
      g.innerHTML = `<line x1="-4" y1="-4" x2="4" y2="4" stroke="${col}" stroke-width="2" stroke-opacity="0.68"/>
        <line x1="4" y1="-4" x2="-4" y2="4" stroke="${col}" stroke-width="2" stroke-opacity="0.68"/>`;
      layer.appendChild(g);
    }
  }

  function flash(text, color, x, y) {
    if (!el || !svg) return;
    const overlay = svg.querySelector('#ct-overlay') || svg;
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('x', clamp(x, 68, W - 68).toFixed(1));
    t.setAttribute('y', clamp(y, 44, H - 24).toFixed(1));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('font-size', '17.5');
    t.setAttribute('font-weight', '800');
    t.setAttribute('fill', color);
    t.setAttribute('stroke', '#070b12');
    t.setAttribute('stroke-width', '3.6');
    t.setAttribute('paint-order', 'stroke');
    t.textContent = text;
    t.style.transition = 'opacity .9s ease-out, transform .9s ease-out';
    overlay.appendChild(t);
    requestAnimationFrame(() => { t.style.opacity = '0'; t.setAttribute('transform', 'translate(0,-24)'); });
    setTimeout(() => t.remove(), 960);
  }

  /* ---------------- defense AI steering ---------------- */
  function defenseTarget(id, hx, hy) {
    const p = state.pos[id];
    const d = dirFor(state.off);
    if (state.defMode === 'ft' || state.defMode === 'tip') return null;

    // On shot release: crash the paint for rebound positioning
    if (state.defMode === 'crash') {
      const isBig = p.pos === 'C' || p.pos === 'PF';
      const idx = playersOn(p.side).indexOf(id);
      const rad = isBig ? 56 : 118;
      const yOff = (idx - 2) * 34;
      return [clamp(hx - d * rad, 32, W - 32), clamp(hy + yOff, 48, H - 48)];
    }

    const man = p.mark && state.pos[p.mark];
    if (!man) return null;

    // Transition defense: sprint back between hoop and ball/man
    if (state.defMode === 'transition') {
      const rx = hx - d * 115 + (man.x - hx) * 0.25;
      const ry = hy + (man.y - hy) * 0.55;
      return [clamp(rx, 34, W - 34), clamp(ry, 36, H - 36)];
    }

    const onBall = state.ball.holder === p.mark;
    // Help defense collapses when a driver penetrates deep into the paint
    if (!onBall && state.helpDriver && state.pos[state.helpDriver]) {
      const drv = state.pos[state.helpDriver];
      const drvDist = dist2(drv.x, drv.y, hx, hy);
      if (drvDist < 175) {
        const isBig = p.pos === 'C' || p.pos === 'PF';
        const weakSide = (man.y < 250) !== (drv.y < 250);
        if (isBig || weakSide) {
          const helpK = isBig ? 0.62 : 0.42;
          return [
            clamp(man.x + (hx - d * 48 - man.x) * helpK, 30, W - 30),
            clamp(man.y + (hy - man.y) * helpK, 34, H - 34),
          ];
        }
      }
    }

    if (onBall) {
      // tight on-ball positioning: ~28px cushion toward the hoop
      const ang = Math.atan2(hy - man.y, hx - man.x);
      let tx = man.x + Math.cos(ang) * 28;
      let ty = man.y + Math.sin(ang) * 28;
      // if there is an active ball screen nearby, defender gets slightly hung up behind it
      if (state.screen && simTime < state.screen.until) {
        const sd = dist2(p.x, p.y, state.screen.x, state.screen.y);
        if (sd < 42) {
          tx = state.screen.x - d * 18;
          ty = state.screen.y + (p.y < state.screen.y ? -22 : 22);
        }
      }
      return [clamp(tx, 26, W - 26), clamp(ty, 26, H - 26)];
    }

    // Off-ball defensive gravity: respect real shooters outside the 3PT arc, sag deep off non-shooters!
    const manMeta = state.pmap[p.mark] || {};
    const manThree = manMeta.three != null ? manMeta.three : 70;
    const manT3 = manMeta.tendency ? manMeta.tendency.three : 25;
    const isShooter = manThree >= 76 && manT3 >= 24;
    const isNonShooter = manThree < 60 || manT3 <= 9 || manMeta.offRole === 'blueCenter';

    const ballSide = state.ball.y < 250 ? -1 : 1;
    const weak = (man.y < 250 ? -1 : 1) !== ballSide;
    // Shooters force defenders to stay glued near the 3PT arc; non-shooters let defenders camp in the paint!
    const sag = isShooter ? (weak ? 0.18 : 0.10) : isNonShooter ? 0.65 : (weak ? 0.42 : 0.24);
    const maxGap = isShooter ? 50 : isNonShooter ? 188 : 118;
    let tx = man.x + (hx - man.x) * sag;
    let ty = man.y + (hy - man.y) * sag;
    const gap = dist2(tx, ty, man.x, man.y);
    if (gap > maxGap) {
      tx = man.x + (tx - man.x) * (maxGap / gap);
      ty = man.y + (ty - man.y) * (maxGap / gap);
    }
    const minRim = isNonShooter ? 48 : 64;
    const rimD = dist2(tx, ty, hx, hy);
    if (rimD < minRim) {
      const a = Math.atan2(ty - hy, tx - hx);
      tx = hx + Math.cos(a) * minRim;
      ty = hy + Math.sin(a) * minRim;
    }
    return [clamp(tx, 26, W - 26), clamp(ty, 26, H - 26)];
  }

  /* ---------------- unified 60fps simulation tick ---------------- */
  function tick(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    const dt = paused ? 0 : rawDt * speed;
    simTime += dt;

    // 1) Update live game clock & 24s shot clock smoothly
    if (!paused && state.clockAnim) {
      const ca = state.clockAnim;
      const frac = clamp((simTime - ca.startSim) / Math.max(0.2, ca.durSim), 0, 1);
      const curGame = ca.startGame + (ca.endGame - ca.startGame) * frac;
      const elapsed = Math.max(0, ca.startGame - curGame);
      const curShot = clamp(Math.ceil((ca.shotStart || 24) - elapsed), 0, 24);
      if (ca.onClock) ca.onClock(Math.max(0, Math.round(curGame)), curShot);
    }

    // 2) Advance ball flight in simulation time
    if (!paused && activeBallAnim) {
      const ba = activeBallAnim;
      ba.t += dt;
      const frac = clamp(ba.t / ba.dur, 0, 1);
      // smooth ease for passes, crisp ballistic motion for shots
      const e = ba.ease ? (frac < 0.5 ? 2 * frac * frac : 1 - Math.pow(-2 * frac + 2, 2) / 2) : frac;
      let tx = ba.toX, ty = ba.toY;
      if (ba.trackId && state.pos[ba.trackId]) {
        const tp = state.pos[ba.trackId];
        tx = tp.x + dirFor(tp.side) * 14;
        ty = tp.y - 4;
      }
      state.ball.x = ba.fromX + (tx - ba.fromX) * e;
      state.ball.y = ba.fromY + (ty - ba.fromY) * e;
      state.ball.z = ba.arcH * Math.sin(Math.PI * frac);
      if (frac >= 1) {
        state.ball.flight = false;
        state.ball.z = 0;
        if (ba.holdOnEnd) state.ball.holder = ba.holdOnEnd;
        const done = ba;
        activeBallAnim = null;
        done.resolve(true);
      }
    }

    // 3) Advance player physics (acceleration + smooth arrival)
    const [hx, hy] = hoopFor(state.off);
    const ids = Object.keys(state.pos);
    if (!paused) {
      for (const id of ids) {
        const p = state.pos[id];
        if (p.side !== state.off) {
          const dtg = defenseTarget(id, hx, hy);
          if (dtg) {
            p.tx = dtg[0]; p.ty = dtg[1];
            p.spd = p.baseSpd * (state.defMode === 'transition' ? 1.18 : 1.0);
          }
        }
        const dx = p.tx - p.x, dy = p.ty - p.y;
        const d = Math.hypot(dx, dy);
        if (d > 1.5) {
          // decelerate smoothly inside last 18px
          const desiredSpd = d < 18 ? p.spd * (d / 18) : p.spd;
          const dvx = (dx / d) * desiredSpd;
          const dvy = (dy / d) * desiredSpd;
          const blend = clamp(dt * 12, 0, 1);
          p.vx += (dvx - p.vx) * blend;
          p.vy += (dvy - p.vy) * blend;
          const step = Math.hypot(p.vx * dt, p.vy * dt);
          if (step >= d) { p.x = p.tx; p.y = p.ty; p.vx = 0; p.vy = 0; }
          else { p.x += p.vx * dt; p.y += p.vy * dt; }
        } else {
          p.vx *= 0.6; p.vy *= 0.6;
        }
      }

      // Soft physical separation (2 passes) so bodies & name labels stay legible even on tight screens
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < ids.length; i++) {
          const a = state.pos[ids[i]];
          for (let j = i + 1; j < ids.length; j++) {
            const b = state.pos[ids[j]];
            const dx = b.x - a.x, dy = b.y - a.y;
            const d = Math.hypot(dx, dy);
            const minGap = 38;
            if (d > 0.1 && d < minGap) {
              const push = (minGap - d) * 0.34;
              const nx = dx / d, ny = dy / d;
              a.x = clamp(a.x - nx * push, 16, W - 16);
              a.y = clamp(a.y - ny * push, 22, H - 22);
              b.x = clamp(b.x + nx * push, 16, W - 16);
              b.y = clamp(b.y + ny * push, 22, H - 22);
            }
          }
        }
      }
    }

    // 4) Render players + FC-style directional facing cones + rings (using cached DOM refs, 0 querySelector!)
    frameCount++;
    for (const id of ids) {
      const p = state.pos[id];
      if (!p.node) continue;
      const spdNow = Math.hypot(p.vx, p.vy);
      const moving = spdNow > 12;
      const wob = moving ? 0 : Math.sin(simTime * 2.4 + p.ph) * 1.4;
      const bob = moving ? 0 : Math.cos(simTime * 2.0 + p.ph * 1.3) * 1.2;
      p.node.setAttribute('transform', `translate(${(p.x + wob).toFixed(1)},${(p.y + bob).toFixed(1)})`);

      const dirEl = p.node._dir;
      if (dirEl) {
        let ang;
        if (moving) ang = Math.atan2(p.vy, p.vx);
        else if (p.side === state.off) ang = Math.atan2(hy - p.y, hx - p.x);
        else ang = Math.atan2(state.ball.y - p.y, state.ball.x - p.x);
        dirEl.setAttribute('transform', `rotate(${(ang * 180 / Math.PI).toFixed(1)})`);
      }

      const spRing = p.node._spRing;
      if (spRing) {
        const metaP = state.pmap[id] || {};
        const isSp = (metaP.three || 0) >= 76 && ((metaP.tendency && metaP.tendency.three >= 24) || metaP.offRole === 'stretchBig');
        spRing.setAttribute('opacity', (showTactics && p.side === state.off && isSp) ? '0.52' : '0');
      }

      const hasBall = state.ball.holder === id;
      const br = p.node._ballRing;
      if (br) br.setAttribute('opacity', hasBall ? (0.68 + 0.28 * Math.sin(simTime * 7)).toFixed(2) : '0');
      const hr = p.node._hotRing;
      if (hr) {
        const isHot = (state.hot[id] || 0) >= 2;
        hr.setAttribute('opacity', isHot ? (0.62 + 0.28 * Math.sin(simTime * 5)).toFixed(2) : '0');
        if (isHot) hr.setAttribute('transform', `rotate(${(simTime * 60) % 360})`);
      }
    }

    // 4b) FC-style live tactical spacing web & passing lanes (reused SVG nodes, updated every 2nd frame)
    const { spPoly, spLanes } = cachedDom;
    if (spPoly && (frameCount % 2 === 0)) {
      if (!showTactics || state.defMode === 'tip' || state.defMode === 'ft') {
        spPoly.setAttribute('visibility', 'hidden');
        for (let i = 0; i < spLanes.length; i++) spLanes[i].setAttribute('visibility', 'hidden');
      } else {
        const offIds = playersOn(state.off);
        const pts = offIds.map((id) => state.pos[id]).filter(Boolean);
        if (pts.length >= 3) {
          const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
          const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
          const ordered = pts.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
          const polyPts = ordered.map((q) => `${q.x.toFixed(0)},${q.y.toFixed(0)}`).join(' ');
          const offCol = state.off === 'home' ? matchPalette.home.fill : matchPalette.away.fill;
          spPoly.setAttribute('points', polyPts);
          spPoly.setAttribute('fill', offCol);
          spPoly.setAttribute('stroke', offCol);
          spPoly.setAttribute('visibility', 'visible');

          const holder = state.ball.holder && state.pos[state.ball.holder];
          let li = 0;
          if (holder && holder.side === state.off) {
            const hx0 = holder.x.toFixed(0);
            const hy0 = holder.y.toFixed(0);
            for (const q of pts) {
              if (q === holder || li >= spLanes.length) continue;
              const ln = spLanes[li++];
              ln.setAttribute('x1', hx0);
              ln.setAttribute('y1', hy0);
              ln.setAttribute('x2', q.x.toFixed(0));
              ln.setAttribute('y2', q.y.toFixed(0));
              ln.setAttribute('stroke', offCol);
              ln.setAttribute('visibility', 'visible');
            }
          }
          for (; li < spLanes.length; li++) spLanes[li].setAttribute('visibility', 'hidden');
        }
      }
    }

    // 5) Render ball + altitude shadow (cached DOM refs)
    const dot = cachedDom.ballDot;
    const sh = cachedDom.ballShadow;
    if (dot) {
      let dribbleZ = 0;
      if (state.ball.holder && state.pos[state.ball.holder]) {
        const h = state.pos[state.ball.holder];
        const d = dirFor(h.side);
        state.ball.x = h.x + 14 * d;
        state.ball.y = h.y - 4;
        state.ball.z = 0;
        const moving = Math.hypot(h.vx, h.vy) > 10;
        dribbleZ = Math.abs(Math.sin(simTime * (moving ? 9.5 : 5.5))) * (moving ? 8 : 5);
      }
      const z = state.ball.flight ? state.ball.z : dribbleZ;
      const sc = 1 + clamp(z / 105, 0, 0.58);
      dot.setAttribute('transform', `translate(${state.ball.x.toFixed(1)},${(state.ball.y - z).toFixed(1)}) scale(${sc.toFixed(2)})`);
      if (sh) {
        sh.setAttribute('cx', state.ball.x.toFixed(1));
        sh.setAttribute('cy', (state.ball.y + 6).toFixed(1));
        const srx = clamp(7.5 - z * 0.04, 3.2, 8);
        sh.setAttribute('rx', srx.toFixed(1));
        sh.setAttribute('ry', (srx * 0.52).toFixed(1));
        sh.setAttribute('fill-opacity', clamp(0.46 - z * 0.004, 0.14, 0.46).toFixed(2));
      }
    }

    // 6) Resolve sim-clock waiters
    if (!paused && waiters.length) {
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.token !== runToken) { waiters.splice(i, 1); w.resolve(false); continue; }
        if ((w.cond && w.cond()) || simTime >= w.until) {
          waiters.splice(i, 1);
          w.resolve(true);
        }
      }
    }

    raf = requestAnimationFrame(tick);
  }

  /* ---------------- ball flight primitives ---------------- */
  function holdBall(id) {
    activeBallAnim = null;
    state.ball.holder = id;
    state.ball.flight = false;
    state.ball.z = 0;
  }

  function flyBallTo(x, y, durSec, arcH = 20, opts = {}) {
    const myRun = runToken;
    state.ball.holder = null;
    state.ball.flight = true;
    return new Promise((resolve) => {
      activeBallAnim = {
        fromX: state.ball.x, fromY: state.ball.y,
        toX: x, toY: y, arcH, t: 0, dur: Math.max(0.08, durSec),
        token: myRun, resolve, ease: !!opts.ease,
        trackId: opts.trackId || null, holdOnEnd: opts.holdOnEnd || null,
      };
    });
  }

  async function passTo(targetId, highlight = false) {
    const p = state.pos[targetId];
    if (!p) return false;
    const fromX = state.ball.x, fromY = state.ball.y;
    const d = dist2(fromX, fromY, p.x, p.y);
    const dur = clamp(d / 520, 0.22, 0.56);
    if (highlight) drawPassLine(fromX, fromY, p.x, p.y, '#ffd27a');
    playSfx('pass');
    return flyBallTo(p.x, p.y, dur, clamp(d * 0.06, 8, 28), { ease: true, trackId: targetId, holdOnEnd: targetId });
  }

  /* ---------------- role allocation ---------------- */
  function resolveRoles(ev, offSide) {
    const ids = playersOn(offSide);
    const byAttr = (list, fn) => list.slice().sort((a, b) => fn(state.pmap[b] || {}) - fn(state.pmap[a] || {}));

    const shooter = (ev.pid && state.pos[ev.pid]) ? ev.pid : ids[0];
    let handler = (ev.handler && state.pos[ev.handler]) ? ev.handler : null;
    if (!handler) {
      const g = guardsOn(offSide);
      handler = (g.length ? g[0] : ids[0]);
    }
    const passer = (ev.ast && state.pos[ev.ast] && ev.ast !== shooter) ? ev.ast : null;
    let screener = (ev.screener && state.pos[ev.screener] && ev.screener !== handler) ? ev.screener : null;
    if (!screener) {
      const bigs = bigsOn(offSide).filter((id) => id !== handler && id !== shooter);
      const anyBig = bigsOn(offSide).filter((id) => id !== handler);
      screener = bigs[0] || anyBig[0] || ids.find((id) => id !== handler && id !== shooter) || ids[0];
    }
    const used = new Set([handler, shooter, screener, passer].filter(Boolean));
    const others = ids.filter((id) => !used.has(id));
    return { ids, shooter, handler, passer, screener, others, byAttr };
  }

  function spaceOthers(offSide, idsToPlace, sideBias = 1) {
    // Role-aware NBA floor spacing:
    // - Shooters & Stretch Bigs space explicitly OUTSIDE the 3-point arc (corners/wings/slots)
    // - Blue-collar / non-shooting centers sit in the Dunker Spot near the baseline/rim
    // - Mid-range specialists occupy the elbows
    const threeSlots = [
      [44, -218 * sideBias],   // weak-side corner 3 (outside y=44/456)
      [44, 218 * sideBias],    // strong-side corner 3
      [182, -182 * sideBias],  // weak wing 3 (clearly behind r=225 arc)
      [252, -96 * sideBias],   // top slot 3
      [182, 182 * sideBias],   // strong wing 3
    ];
    const dunkerSlots = [
      [56, -82 * sideBias],
      [56, 82 * sideBias],
    ];
    const midSlots = [
      [152, -104 * sideBias],
      [152, 104 * sideBias],
    ];
    let tIdx = 0; let dIdx = 0; let mIdx = 0;
    idsToPlace.forEach((id) => {
      const metaP = state.pmap[id] || {};
      const t3 = metaP.tendency ? metaP.tendency.three : 25;
      const isBlueBig = metaP.offRole === 'blueCenter' || ((metaP.three || 65) < 58 && (metaP.pos === 'C' || metaP.pos === 'PF'));
      const isMid = metaP.offRole === 'midMaster';
      let s;
      if (isBlueBig && dIdx < dunkerSlots.length) s = dunkerSlots[dIdx++];
      else if (isMid && mIdx < midSlots.length) s = midSlots[mIdx++];
      else if (t3 <= 10 && dIdx < dunkerSlots.length) s = dunkerSlots[dIdx++];
      else s = threeSlots[tIdx++ % threeSlots.length];
      goPt(id, offSide, s[0], s[1], 1.05);
    });
  }

  /* ---------------- possession entry: Tip-off / Inbound / Rebound / Steal ---------------- */
  async function runEntry(ev, offSide, handler) {
    const myRun = runToken;
    state.off = offSide;
    state.helpDriver = null;
    state.screen = null;
    assignMarks(offSide);
    const ids = playersOn(offSide);
    const entry = ev.entry || 'inbound';

    // 1) Tip-off at center court (Q1 / OT start)
    if (entry === 'tip') {
      setBanner('中圈跳球');
      state.defMode = 'tip';
      const [hC] = bigsOn('home').slice(-1);
      const [aC] = bigsOn('away').slice(-1);
      const jumpH = hC || playersOn('home')[4] || playersOn('home')[0];
      const jumpA = aC || playersOn('away')[4] || playersOn('away')[0];
      if (jumpH) go(jumpH, MID - 16, 250, 1.3);
      if (jumpA) go(jumpA, MID + 16, 250, 1.3);
      state.ball.holder = null;
      state.ball.x = MID; state.ball.y = 250; state.ball.z = 0;
      await simWaitUntil(() => (!jumpH || arrived(jumpH, 16)) && (!jumpA || arrived(jumpA, 16)), 0.7);
      if (myRun !== runToken) return false;
      playSfx('whistle');
      await flyBallTo(MID, 250, 0.36, 72);
      if (myRun !== runToken) return false;
      await passTo(handler, false);
      state.defMode = 'man';
      return myRun === runToken;
    }

    // 2) Live rebound or steal: NO teleport, push directly from current floor position!
    if ((entry === 'rebound' || entry === 'steal') && state.ball.holder && state.pos[state.ball.holder]) {
      state.defMode = 'transition';
      const holder = state.ball.holder;
      // If fast break, push straight up immediately!
      if (ev.play === 'transition') return true;
      // Otherwise outlet pass to primary ball handler if rebounder isn't handler
      if (holder !== handler && state.pos[handler]) {
        const [ox, oy] = ownPt(offSide, 225, rnd(-70, 70));
        go(handler, ox, oy, 1.15);
        await simWaitUntil(() => arrived(handler, 26), 0.55);
        if (myRun !== runToken) return false;
        await passTo(handler, false);
      }
      state.defMode = 'man';
      return myRun === runToken;
    }

    // 3) Made basket / Dead ball: real baseline inbound pass to PG!
    state.defMode = 'transition';
    const bigs = bigsOn(offSide);
    const inbounder = (bigs.find((id) => id !== handler) || ids.find((id) => id !== handler) || handler);
    const [bx, by] = ownPt(offSide, -2, 34); // right behind own baseline
    const [pgX, pgY] = ownPt(offSide, 125, 0);
    go(inbounder, bx, by, 1.35);
    go(handler, pgX, pgY, 1.2);
    // teammates start jogging toward frontcourt while inbound happens
    ids.filter((id) => id !== inbounder && id !== handler).forEach((id, i) => {
      goPt(id, offSide, 260 + i * 24, (i - 1) * 125, 1.0);
    });
    await simWaitUntil(() => arrived(inbounder, 24) && arrived(handler, 28), 1.05);
    if (myRun !== runToken) return false;
    holdBall(inbounder);
    await simWait(0.14);
    await passTo(handler, false);
    state.defMode = 'man';
    return myRun === runToken;
  }

  /* ---------------- shot release + outcome + rim/rebound physics ---------------- */
  async function executeShot(ev, offSide, shooterId, shotType, hooks, isFirstOfSecondChance = false) {
    const myRun = runToken;
    const [hx, hy] = hoopFor(offSide);
    const d = dirFor(offSide);
    const sp = state.pos[shooterId];
    if (!sp) return false;

    const isThree = shotType === 'three';
    const isRim = shotType === 'rim';
    const shotX = sp.x, shotY = sp.y;

    // 1) Blocked shot!
    if (ev.blocked && !ev.made && !isFirstOfSecondChance) {
      const blkId = (ev.blocker && state.pos[ev.blocker]) ? ev.blocker : null;
      if (blkId) {
        go(blkId, shotX + d * 14, shotY, 1.5);
        await simWaitUntil(() => arrived(blkId, 24), 0.35);
        if (myRun !== runToken) return false;
      }
      const midX = shotX + (hx - shotX) * 0.25;
      const midY = shotY + (hy - shotY) * 0.25;
      await flyBallTo(midX, midY, 0.16, 22);
      if (myRun !== runToken) return false;
      playSfx('block');
      spawnRing(midX, midY, '#ff5470', 10, 48, 440);
      flash('大帽!', '#ff5470', midX, midY - 28);
      recordShot(shotX, shotY, false, offSide);
      if (hooks && hooks.onResolve) hooks.onResolve();
      const bx = clamp(midX - d * rnd(65, 130), 46, W - 46);
      const by = clamp(midY + rnd(-100, 100), 44, H - 44);
      state.defMode = 'crash';
      const rebId = (ev.reb && state.pos[ev.reb]) ? ev.reb : null;
      if (rebId) go(rebId, bx, by, 1.35);
      await flyBallTo(bx, by, 0.34, 24);
      if (rebId) {
        await simWaitUntil(() => arrived(rebId, 20), 0.55);
        holdBall(rebId);
      }
      state.defMode = 'man';
      return true;
    }

    // 2) Shot leaves shooter's hands -> everyone crashes for boards!
    const shotLbl = isThree ? '三分出手' : isRim ? '篮下终结' : '中距离跳投';
    flash(shotLbl, 'rgba(220,235,255,.82)', shotX, shotY - 28);
    state.defMode = 'crash';
    // offensive bigs crash paint on shots
    bigsOn(offSide).filter((id) => id !== shooterId).forEach((id, i) => {
      goPt(id, offSide, 56, i % 2 ? 42 : -42, 1.2);
    });

    const flightDist = dist2(shotX, shotY, hx, hy);
    const flightDur = isThree ? clamp(flightDist / 380, 0.62, 0.85) : isRim ? 0.28 : clamp(flightDist / 410, 0.44, 0.62);
    const arc = isThree ? 86 : isRim ? 24 : 52;
    await flyBallTo(hx, hy, flightDur, arc);
    if (myRun !== runToken) return false;

    const made = isFirstOfSecondChance ? false : !!ev.made;
    recordShot(shotX, shotY, made, offSide);

    if (made) {
      playSfx(isThree ? 'swish3' : 'swish');
      animateRim(offSide, true);
      if (hooks && hooks.onResolve) hooks.onResolve();
      if (ev.andOne) {
        flash(isThree ? '3+1!' : '2+1!', '#f5c451', hx - d * 54, hy - 54);
        await simWait(0.32);
        playSfx('whistle');
        spawnRing(shotX, shotY, '#f5c451', 10, 42, 420);
        // quick bonus free throw from FT line
        await runFreeThrows(offSide, shooterId, [!!ev.bonusFt], true);
      } else {
        const tag = ev.clutch ? `关键球 +${ev.pts}` : (ev.pts >= 3 ? '+3 命中!' : '+2');
        flash(tag, ev.clutch ? '#f5c451' : '#37c98b', hx - d * 48, hy - 48);
        // ball drops softly toward baseline for next inbound
        await flyBallTo(hx + d * 8, hy + 18, 0.24, 6);
      }
      state.defMode = 'man';
      return true;
    }

    // 3) Missed shot: realistic rim clank & bounce to rebound spot!
    playSfx('clank');
    animateRim(offSide, false);
    if (!isFirstOfSecondChance && hooks && hooks.onResolve) hooks.onResolve();

    const rebId = isFirstOfSecondChance
      ? ((ev.oreb && state.pos[ev.oreb]) ? ev.oreb : bigsOn(offSide)[0])
      : ((ev.reb && state.pos[ev.reb]) ? ev.reb : null);

    // Long rebound on 3s, tighter paint bounce on layups/midrange
    const bounceDist = isThree ? rnd(78, 155) : isRim ? rnd(36, 70) : rnd(48, 105);
    const bounceSide = shotY < 250 ? 1 : -1;
    const bx = clamp(hx - d * bounceDist, 42, W - 42);
    const by = clamp(hy + bounceSide * rnd(26, isThree ? 115 : 68), 44, H - 44);
    if (rebId) go(rebId, bx, by, 1.45);
    await flyBallTo(bx, by, isThree ? 0.42 : 0.30, isThree ? 34 : 20);
    if (myRun !== runToken) return false;
    if (rebId) {
      await simWaitUntil(() => arrived(rebId, 20), 0.55);
      holdBall(rebId);
    }
    state.defMode = 'man';
    return myRun === runToken;
  }

  /* ---------------- free throw choreography ---------------- */
  async function runFreeThrows(offSide, shooterId, seq, isAndOne = false) {
    const myRun = runToken;
    const [hx, hy] = hoopFor(offSide);
    const d = dirFor(offSide);
    state.defMode = 'ft';

    // shooter jogs to exact FT line, others line up along lane blocks
    goPt(shooterId, offSide, 184, 0, 1.25);
    const offOthers = playersOn(offSide).filter((id) => id !== shooterId);
    const defOthers = playersOn(offSide === 'home' ? 'away' : 'home');
    offOthers.forEach((id, i) => {
      if (i < 2) goPt(id, offSide, 96 + i * 32, i % 2 ? 96 : -96, 1.15);
      else goPt(id, offSide, 260, i % 2 ? 92 : -92, 1.15);
    });
    defOthers.forEach((id, i) => {
      if (i < 3) goPt(id, offSide, 68 + i * 30, i % 2 ? -94 : 94, 1.15);
      else goPt(id, offSide, 245, i % 2 ? -78 : 78, 1.15);
    });

    await simWaitUntil(() => arrived(shooterId, 16), 1.0);
    if (myRun !== runToken) return false;

    const list = (seq && seq.length) ? seq : [true];
    for (let i = 0; i < list.length; i++) {
      holdBall(shooterId);
      await simWait(0.20);
      if (myRun !== runToken) return false;
      const ok = list[i];
      await flyBallTo(hx, hy, 0.42, 42);
      if (myRun !== runToken) return false;
      if (ok) {
        playSfx('swish');
        animateRim(offSide, true);
        if (isAndOne) flash('加罚命中 +1', '#37c98b', hx - d * 68, hy - 36);
      } else {
        playSfx('clank');
        animateRim(offSide, false);
        if (isAndOne) flash('加罚不中', '#ff9aa8', hx - d * 68, hy - 36);
        // bounce off rim on last missed FT
        if (i === list.length - 1) {
          const rx = hx - d * rnd(52, 85), ry = hy + rnd(-52, 52);
          await flyBallTo(rx, ry, 0.28, 18);
        }
      }
      await simWait(0.18);
    }
    state.defMode = 'man';
    return myRun === runToken;
  }

  /* ---------------- 7 authentic multi-phase NBA playbooks ---------------- */
  async function runPlayPnR(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, screener, passer, others } = roles;
    const side = Math.random() < 0.5 ? 1 : -1;
    const isRoll = shooter === screener && ev.shot !== 'three';
    const isPop = shooter === screener && ev.shot === 'three';
    setBanner(ev.clutch ? '关键时刻 · 挡拆' : (isRoll ? '挡拆顺下' : isPop ? '挡拆外弹' : '高位挡拆'));

    // Phase 1: Handler brings ball to top of key; wings space to corners/wings; big comes up to screen
    goPt(handler, offSide, 276, 14 * side, 1.15);
    const wingSide = -side;
    const extra = [...others, ...(passer && passer !== handler ? [passer] : [])];
    if (shooter !== handler && shooter !== screener) {
      goPt(shooter, offSide, ev.shot === 'three' ? 44 : 168, (ev.shot === 'three' ? 214 : 138) * wingSide, 1.05);
    }
    spaceOthers(offSide, extra.filter((id) => id !== shooter), side);
    goPt(screener, offSide, 240, 48 * side, 1.25);

    await simWaitUntil(() => arrived(handler, 20) && arrived(screener, 22), 1.65);
    if (myRun !== runToken) return false;

    // Phase 2: Hard ball screen set right next to handler's defender
    const hp = state.pos[handler];
    const d = dirFor(offSide);
    const sx = hp.x + d * 18, sy = hp.y + 24 * side;
    go(screener, sx, sy, 1.0);
    await simWaitUntil(() => arrived(screener, 14), 0.45);
    if (myRun !== runToken) return false;
    state.screen = { x: sx, y: sy, until: simTime + 0.9 };
    drawScreenMark(sx, sy, side > 0 ? 30 : -30);
    await simWait(0.18);

    // Phase 3: Handler turns the corner off the screen, big rolls or pops!
    state.helpDriver = handler;
    const turnX = ev.shot === 'three' && shooter === handler ? 242 : 124;
    const turnY = ev.shot === 'three' && shooter === handler ? 102 * side : 34 * side;
    const [tx, ty] = goPt(handler, offSide, turnX, turnY, 1.32);
    if (isRoll) {
      const [rx, ry] = goPt(screener, offSide, 44, -14 * side, 1.28);
      drawCutArrow(sx, sy, rx, ry, '#2fb5ff');
    } else if (isPop) {
      const [px, py] = goPt(screener, offSide, 256, -98 * side, 1.15);
      drawCutArrow(sx, sy, px, py, '#2fb5ff');
    } else {
      goPt(screener, offSide, 68, -24 * side, 1.15);
    }

    await simWaitUntil(() => arrived(handler, 20), 1.0);
    if (myRun !== runToken) return false;

    // Phase 4: Finish or deliver pocket/kickout pass!
    if (shooter === handler) {
      if (ev.shot === 'rim') {
        goPt(handler, offSide, 36, rnd(-20, 20), 1.4);
        await simWaitUntil(() => arrived(handler, 16), 0.75);
      } else if (ev.shot === 'mid') {
        goPt(handler, offSide, 142, 68 * side, 1.15);
        await simWaitUntil(() => arrived(handler, 16), 0.55);
      }
      return myRun === runToken;
    }

    // Wait for roll/pop/shooter to be in position then pass!
    await simWaitUntil(() => arrived(shooter, 24), 0.75);
    if (myRun !== runToken) return false;
    await passTo(shooter, !!ev.ast);
    return myRun === runToken;
  }

  async function runPlayDriveKick(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, passer, screener, others } = roles;
    const side = Math.random() < 0.5 ? 1 : -1;
    const driver = (passer && passer !== shooter) ? passer : (handler !== shooter ? handler : screener);
    setBanner(ev.shot === 'three' ? '五外突破分球' : '五外传导进攻');

    // Phase 1: True 5-Out perimeter spacing
    goPt(handler, offSide, 278, 0, 1.15);
    if (driver !== handler) goPt(driver, offSide, 198, 178 * side, 1.1);
    if (shooter !== handler && shooter !== driver) {
      goPt(shooter, offSide, ev.shot === 'three' ? 196 : 148, -176 * side, 1.1);
    }
    const rem = [screener, ...others].filter((id) => id && id !== handler && id !== driver && id !== shooter);
    spaceOthers(offSide, rem, side);

    await simWaitUntil(() => arrived(handler, 22) && arrived(driver, 26), 1.6);
    if (myRun !== runToken) return false;

    // Phase 2: Swing pass to driver (if distinct)
    if (driver !== handler) {
      await passTo(driver, false);
      if (myRun !== runToken) return false;
    }

    // Phase 3: Driver attacks downhill into the lane -> collapses weak-side defense!
    state.helpDriver = driver;
    const [dx, dy] = goPt(driver, offSide, 68, 36 * side, 1.38);
    // Shooter relocates to clean open window on opposite side
    if (shooter !== driver) {
      const [sx, sy] = ev.shot === 'three'
        ? goPt(shooter, offSide, Math.random() < 0.5 ? 44 : 196, (Math.random() < 0.5 ? -216 : -180) * side, 1.15)
        : ev.shot === 'rim'
          ? goPt(shooter, offSide, 42, -32 * side, 1.25)
          : goPt(shooter, offSide, 148, -110 * side, 1.1);
      drawCutArrow(state.pos[shooter].x, state.pos[shooter].y, sx, sy, '#2fb5ff');
    }
    await simWaitUntil(() => arrived(driver, 22), 1.05);
    if (myRun !== runToken) return false;

    // Phase 4: Kickout pass or rim finish
    if (shooter !== driver) {
      await simWaitUntil(() => arrived(shooter, 22), 0.55);
      await passTo(shooter, !!ev.ast);
    } else if (ev.shot === 'rim') {
      goPt(driver, offSide, 34, rnd(-18, 18), 1.35);
      await simWaitUntil(() => arrived(driver, 16), 0.45);
    }
    return myRun === runToken;
  }

  async function runPlayOffScreen(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, screener, passer, others } = roles;
    const feeder = (passer && passer !== shooter) ? passer : (handler !== shooter ? handler : others[0] || handler);
    const side = Math.random() < 0.5 ? 1 : -1;
    setBanner('底线掩护兜出');

    // Phase 1: Feeder brings ball to top slot; shooter starts low near baseline; big sets pindown
    goPt(feeder, offSide, 264, -78 * side, 1.15);
    goPt(shooter, offSide, 48, 62 * side, 1.1);
    const [scrX, scrY] = goPt(screener, offSide, 142, 108 * side, 1.2);
    const rem = [handler, ...others].filter((id) => id && id !== feeder && id !== shooter && id !== screener);
    spaceOthers(offSide, rem, -side);

    await simWaitUntil(() => arrived(feeder, 22) && arrived(screener, 22) && arrived(shooter, 26), 1.65);
    if (myRun !== runToken) return false;
    if (state.ball.holder !== feeder) await passTo(feeder, false);

    // Phase 2: Pindown screen set + shooter curls aggressively to 3PT wing or elbow
    state.screen = { x: scrX, y: scrY, until: simTime + 1.0 };
    drawScreenMark(scrX, scrY, 90);
    const [tx, ty] = ev.shot === 'three'
      ? goPt(shooter, offSide, 198, 178 * side, 1.36)
      : ev.shot === 'mid'
        ? goPt(shooter, offSide, 162, 112 * side, 1.32)
        : goPt(shooter, offSide, 46, 18 * side, 1.38);
    drawCutArrow(state.pos[shooter].x, state.pos[shooter].y, tx, ty, '#2fb5ff');

    await simWaitUntil(() => arrived(shooter, 20), 1.1);
    if (myRun !== runToken) return false;
    if (feeder !== shooter) await passTo(shooter, !!ev.ast);
    return myRun === runToken;
  }

  async function runPlayCut(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, screener, passer, others } = roles;
    const hub = (passer && passer !== shooter) ? passer : (screener !== shooter ? screener : handler);
    const side = Math.random() < 0.5 ? 1 : -1;
    setBanner('高位策应空切');

    // Phase 1: Hub flashes to high-post elbow; cutter starts on opposite wing; corners clear paint
    goPt(handler, offSide, 268, 86 * side, 1.15);
    goPt(hub, offSide, 186, 70 * side, 1.2);
    if (shooter !== handler) goPt(shooter, offSide, 204, -168 * side, 1.1);
    const rem = [screener, ...others].filter((id) => id && id !== handler && id !== hub && id !== shooter);
    spaceOthers(offSide, rem, side);

    await simWaitUntil(() => arrived(handler, 22) && arrived(hub, 22), 1.6);
    if (myRun !== runToken) return false;

    // Phase 2: Entry pass to high-post hub
    if (hub !== handler) {
      await passTo(hub, false);
      if (myRun !== runToken) return false;
    }

    // Phase 3: Sharp backdoor cut straight to the rim!
    const [cx, cy] = ev.shot === 'rim'
      ? goPt(shooter, offSide, 36, -12 * side, 1.44)
      : ev.shot === 'mid'
        ? goPt(shooter, offSide, 138, -64 * side, 1.3)
        : goPt(shooter, offSide, 200, -174 * side, 1.2);
    drawCutArrow(state.pos[shooter].x, state.pos[shooter].y, cx, cy, '#2fb5ff');

    await simWaitUntil(() => arrived(shooter, 26), 1.05);
    if (myRun !== runToken) return false;
    if (hub !== shooter) await passTo(shooter, !!ev.ast);
    return myRun === runToken;
  }

  async function runPlayPost(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, screener, passer, others } = roles;
    const postMan = ev.shot === 'three' ? screener : shooter;
    const feeder = (passer && passer !== postMan) ? passer : (handler !== postMan ? handler : others[0] || handler);
    const side = Math.random() < 0.5 ? 1 : -1;
    setBanner(ev.shot === 'three' ? '低位吸引包夹分球' : '低位背打单吃');

    // Phase 1: Post man establishes deep seal on the low block; feeder moves to entry wing
    goPt(postMan, offSide, 76, 76 * side, 1.1);
    goPt(feeder, offSide, 202, 168 * side, 1.15);
    const rem = [handler, shooter, screener, ...others].filter((id) => id && id !== postMan && id !== feeder);
    spaceOthers(offSide, rem, -side);

    await simWaitUntil(() => arrived(postMan, 20) && arrived(feeder, 24), 1.65);
    if (myRun !== runToken) return false;
    if (state.ball.holder !== feeder) await passTo(feeder, false);

    // Phase 2: Post entry pass
    await passTo(postMan, !!(ev.ast && postMan === shooter));
    if (myRun !== runToken) return false;

    // Phase 3: Two physical backdown dribbles deeper into the paint
    state.helpDriver = postMan;
    goPt(postMan, offSide, 54, 48 * side, 0.72);
    await simWaitUntil(() => arrived(postMan, 14), 0.75);
    if (myRun !== runToken) return false;
    goPt(postMan, offSide, ev.shot === 'mid' ? 98 : 38, 22 * side, 0.75);
    await simWaitUntil(() => arrived(postMan, 14), 0.65);
    if (myRun !== runToken) return false;

    // Phase 4: If kickout 3, skip pass out to shooter on weak-side arc
    if (shooter !== postMan) {
      await passTo(shooter, !!ev.ast);
    }
    return myRun === runToken;
  }

  async function runPlayIso(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, screener, others } = roles;
    const side = Math.random() < 0.5 ? 1 : -1;
    setBanner(ev.clutch ? '关键时刻 · 清空单打' : '侧翼清空单打');

    // Phase 1: Iso star gets the ball at strong-side wing/slot; all 4 teammates clear to opposite side!
    goPt(shooter, offSide, 250, 96 * side, 1.18);
    const clearSlots = [
      [42, -214 * side],
      [195, -180 * side],
      [46, -86 * side],
      [268, -98 * side],
    ];
    [handler, screener, ...others].filter((id) => id && id !== shooter).forEach((id, i) => {
      const s = clearSlots[i % clearSlots.length];
      goPt(id, offSide, s[0], s[1], 1.08);
    });

    await simWaitUntil(() => arrived(shooter, 22), 1.55);
    if (myRun !== runToken) return false;
    if (state.ball.holder !== shooter) await passTo(shooter, !!ev.ast);

    // Phase 2: Hesitation & crossover jab!
    goPt(shooter, offSide, 218, 128 * side, 1.25);
    await simWaitUntil(() => arrived(shooter, 16), 0.45);
    if (myRun !== runToken) return false;

    // Phase 3: Explosive finish (drive to rim / midrange pull-up / stepback 3)
    state.helpDriver = shooter;
    if (ev.shot === 'rim') {
      goPt(shooter, offSide, 118, 46 * side, 1.45);
      await simWaitUntil(() => arrived(shooter, 18), 0.55);
      goPt(shooter, offSide, 36, 12 * side, 1.48);
      await simWaitUntil(() => arrived(shooter, 16), 0.55);
    } else if (ev.shot === 'mid') {
      goPt(shooter, offSide, 152, 72 * side, 1.35);
      await simWaitUntil(() => arrived(shooter, 16), 0.65);
    } else {
      // stepback behind 3PT line
      goPt(shooter, offSide, 208, 102 * side, 1.3);
      await simWaitUntil(() => arrived(shooter, 14), 0.35);
      goPt(shooter, offSide, 254, 118 * side, 1.42);
      await simWaitUntil(() => arrived(shooter, 14), 0.38);
    }
    return myRun === runToken;
  }

  async function runPlayFastBreak(ev, offSide, roles) {
    const myRun = runToken;
    const { handler, shooter, passer, screener, others } = roles;
    const ballCarrier = (state.ball.holder && state.pos[state.ball.holder] && state.pos[state.ball.holder].side === offSide)
      ? state.ball.holder : handler;
    setBanner('转换快攻!');
    state.defMode = 'transition';

    // 3-lane fast break push!
    const side = Math.random() < 0.5 ? 1 : -1;
    goPt(ballCarrier, offSide, 235, 0, 1.48);
    if (shooter !== ballCarrier) {
      const [fx, fy] = ev.shot === 'three'
        ? goPt(shooter, offSide, 204, 180 * side, 1.45)
        : goPt(shooter, offSide, 48, 36 * side, 1.52);
      drawCutArrow(state.pos[shooter].x, state.pos[shooter].y, fx, fy, '#37c98b');
    }
    [handler, screener, passer, ...others].filter((id) => id && id !== ballCarrier && id !== shooter).forEach((id, i) => {
      goPt(id, offSide, 170 + i * 75, (i % 2 ? -155 : 155) * side, 1.35);
    });

    await simWaitUntil(() => arrived(ballCarrier, 26), 1.35);
    if (myRun !== runToken) return false;

    if (shooter === ballCarrier) {
      if (ev.shot === 'rim') {
        goPt(shooter, offSide, 36, rnd(-18, 18), 1.52);
        await simWaitUntil(() => arrived(shooter, 18), 0.95);
      } else if (ev.shot === 'three') {
        goPt(shooter, offSide, 258, rnd(-60, 60), 1.25);
        await simWaitUntil(() => arrived(shooter, 18), 0.45);
      } else {
        goPt(shooter, offSide, 145, rnd(-45, 45), 1.35);
        await simWaitUntil(() => arrived(shooter, 18), 0.65);
      }
    } else {
      await simWaitUntil(() => arrived(shooter, 32), 0.85);
      await passTo(shooter, !!ev.ast);
    }
    state.defMode = 'man';
    return myRun === runToken;
  }

  /* ---------------- turnover & foul plays ---------------- */
  async function runTurnover(ev, offSide, roles, hooks) {
    const myRun = runToken;
    const { handler, screener, others } = roles;
    const actor = (ev.pid && state.pos[ev.pid]) ? ev.pid : handler;
    const side = Math.random() < 0.5 ? 1 : -1;
    setBanner('阵地进攻');

    // Bring ball into frontcourt legitimately first!
    goPt(actor, offSide, 258, 42 * side, 1.15);
    const target = (ev.passTarget && state.pos[ev.passTarget] && ev.passTarget !== actor)
      ? ev.passTarget : (others[0] || screener);
    if (target && target !== actor) goPt(target, offSide, 188, -142 * side, 1.1);
    spaceOthers(offSide, [screener, ...others].filter((id) => id !== actor && id !== target), side);

    await simWaitUntil(() => arrived(actor, 24), 1.5);
    if (myRun !== runToken) return false;
    if (state.ball.holder !== actor) await passTo(actor, false);

    if (ev.steal && state.pos[ev.steal]) {
      setBanner('防守抢断!');
      const thief = state.pos[ev.steal];
      const ap = state.pos[actor];
      const tp = target && state.pos[target];
      const ix = tp ? (ap.x + tp.x) * 0.5 : ap.x + dirFor(offSide) * 28;
      const iy = tp ? (ap.y + tp.y) * 0.5 : ap.y;
      go(ev.steal, ix, iy, 1.55);
      await simWaitUntil(() => arrived(ev.steal, 22), 0.45);
      if (myRun !== runToken) return false;
      await flyBallTo(thief.x, thief.y, 0.22, 12, { trackId: ev.steal, holdOnEnd: ev.steal });
      spawnRing(thief.x, thief.y, '#2fb5ff', 10, 44, 440);
      playSfx('pass');
      flash('抢断!', '#2fb5ff', thief.x, thief.y - 30);
      if (hooks && hooks.onResolve) hooks.onResolve();
      await simWait(0.28);
      return true;
    }

    if (ev.kind === 'offfoul' || ev.kind === 'travel') {
      const txt = ev.kind === 'offfoul' ? '进攻犯规' : '走步违例';
      goPt(actor, offSide, 125, 34 * side, 1.32);
      await simWaitUntil(() => arrived(actor, 20), 0.75);
      if (myRun !== runToken) return false;
      setBanner(txt);
      const ap = state.pos[actor];
      playSfx('whistle');
      spawnRing(ap.x, ap.y, '#f5c451', 10, 46, 480);
      flash(txt, '#f5c451', ap.x, ap.y - 30);
      if (hooks && hooks.onResolve) hooks.onResolve();
      await simWait(0.35);
      return true;
    }

    // Unforced bad pass out of bounds
    setBanner('失误');
    const ap = state.pos[actor];
    await flyBallTo(clamp(ap.x + dirFor(offSide) * 95, 22, W - 22), ap.y < 250 ? 14 : H - 14, 0.34, 16);
    flash('传球失误', '#ff5470', ap.x, ap.y - 28);
    if (hooks && hooks.onResolve) hooks.onResolve();
    await simWait(0.28);
    return true;
  }

  async function runShootingFoul(ev, offSide, roles, hooks) {
    const myRun = runToken;
    const { shooter } = roles;
    // Run the actual play up to the shot spot first, then draw the foul!
    const play = ev.play || 'pnr';
    if (play === 'transition') await runPlayFastBreak(ev, offSide, roles);
    else if (play === 'post') await runPlayPost(ev, offSide, roles);
    else if (play === 'iso') await runPlayIso(ev, offSide, roles);
    else if (play === 'cut') await runPlayCut(ev, offSide, roles);
    else await runPlayPnR(ev, offSide, roles);
    if (myRun !== runToken) return false;

    const sp = state.pos[shooter];
    if (sp) {
      if (ev.defender && state.pos[ev.defender]) {
        go(ev.defender, sp.x + dirFor(offSide) * 14, sp.y, 1.45);
      }
      setBanner('造犯规 · 罚球');
      playSfx('whistle');
      spawnRing(sp.x, sp.y, '#f5c451', 10, 48, 520);
      flash('造犯规!', '#f5c451', sp.x, sp.y - 30);
      await simWait(0.32);
    }

    const fta = ev.fta || (ev.shot === 'three' ? 3 : 2);
    const ftm = ev.ftm != null ? ev.ftm : (ev.pts || 0);
    const seq = (ev.ftSeq && ev.ftSeq.length)
      ? ev.ftSeq
      : Array.from({ length: fta }, (_, i) => i < ftm);
    await runFreeThrows(offSide, shooter, seq, false);
    if (myRun !== runToken) return false;
    const [hx, hy] = hoopFor(offSide);
    flash(ftm > 0 ? `罚球 ${ftm}/${fta} (+${ftm})` : `罚球 0/${fta}`, ftm > 0 ? '#37c98b' : '#ff5470', hx - dirFor(offSide) * 68, hy - 52);
    if (hooks && hooks.onResolve) hooks.onResolve();
    // If last FT missed and there's a rebounder, hand him the live board
    if (!seq[seq.length - 1] && ev.reb && state.pos[ev.reb]) {
      go(ev.reb, state.ball.x, state.ball.y, 1.4);
      await simWaitUntil(() => arrived(ev.reb, 22), 0.5);
      holdBall(ev.reb);
    }
    await simWait(0.22);
    return true;
  }

  /* ---------------- main possession entry point ---------------- */
  async function showEvent(ev, players, offSide, hooks = {}) {
    if (!el || !svg) return;
    const myRun = runToken;
    if (players) state.pmap = players;
    clearTactics();

    const roles = resolveRoles(ev, offSide);
    const estSimDur = ev.play === 'transition' ? 2.4 : 4.2;
    if (hooks && hooks.onClock && ev.clockStart != null) {
      state.clockAnim = {
        startGame: ev.clockStart,
        endGame: ev.clock != null ? ev.clock : Math.max(0, ev.clockStart - (ev.dur || 14)),
        startSim: simTime,
        durSim: estSimDur,
        shotStart: 24,
        onClock: hooks.onClock,
      };
    }

    // 1) Continuous entry (tip-off / baseline inbound / live rebound or steal push)
    const okEntry = await runEntry(ev, offSide, roles.handler);
    if (!okEntry || myRun !== runToken) return;

    // 2) Turnovers
    if (ev.action === 'turnover') {
      await runTurnover(ev, offSide, roles, hooks);
      state.clockAnim = null;
      setBanner('');
      return;
    }

    // 3) Shooting fouls + free throws
    if (ev.action === 'foul') {
      await runShootingFoul(ev, offSide, roles, hooks);
      state.clockAnim = null;
      setBanner('');
      return;
    }

    // 4) Second-chance possession (first miss -> real offensive board -> putback / kickout 3)
    if (ev.action === 'secondChance' || ev.action === 'secondChanceMiss') {
      const firstEv = {
        ...ev,
        pid: (ev.firstPid && state.pos[ev.firstPid]) ? ev.firstPid : roles.shooter,
        shot: ev.firstShot || 'mid',
        made: false,
      };
      const firstRoles = resolveRoles(firstEv, offSide);
      await runPlayPnR(firstEv, offSide, firstRoles);
      if (myRun !== runToken) return;
      await executeShot(firstEv, offSide, firstRoles.shooter, firstEv.shot, null, true);
      if (myRun !== runToken) return;

      const orebId = (ev.oreb && state.pos[ev.oreb]) ? ev.oreb : firstRoles.screener;
      if (orebId && state.pos[orebId]) {
        setBanner('前场篮板 · 二次进攻');
        const op = state.pos[orebId];
        spawnRing(op.x, op.y, '#ffd27a', 8, 34, 380);
        flash('前场板!', '#ffd27a', op.x, op.y - 26);
        await simWait(0.22);
        if (ev.pid !== orebId && state.pos[ev.pid]) {
          if (ev.shot === 'three') goPt(ev.pid, offSide, 202, Math.random() < 0.5 ? 176 : -176, 1.2);
          else goPt(ev.pid, offSide, 38, rnd(-20, 20), 1.3);
          await simWaitUntil(() => arrived(ev.pid, 24), 0.65);
          await passTo(ev.pid, true);
        } else if (ev.shot === 'rim') {
          goPt(orebId, offSide, 34, rnd(-18, 18), 1.25);
          await simWaitUntil(() => arrived(orebId, 16), 0.35);
        }
      }
      await executeShot(ev, offSide, roles.shooter, ev.shot || 'rim', hooks, false);
      state.clockAnim = null;
      setBanner('');
      return;
    }

    // 5) Regular half-court / transition playbooks
    const play = ev.play || 'pnr';
    if (play === 'transition') await runPlayFastBreak(ev, offSide, roles);
    else if (play === 'pnr') await runPlayPnR(ev, offSide, roles);
    else if (play === 'spot') await runPlayDriveKick(ev, offSide, roles);
    else if (play === 'offscreen') await runPlayOffScreen(ev, offSide, roles);
    else if (play === 'cut') await runPlayCut(ev, offSide, roles);
    else if (play === 'post') await runPlayPost(ev, offSide, roles);
    else if (play === 'iso') await runPlayIso(ev, offSide, roles);
    else await runPlayPnR(ev, offSide, roles);

    if (myRun !== runToken) return;
    if (state.ball.holder !== roles.shooter && state.pos[roles.shooter]) {
      await passTo(roles.shooter, !!ev.ast);
    }
    if (myRun !== runToken) return;

    await executeShot(ev, offSide, roles.shooter, ev.shot || 'mid', hooks, false);
    state.clockAnim = null;
    setBanner('');
  }

  export const Court = {
    init, stop, setLineups, showEvent, setSpeed, setPaused, isPaused,
    setShotChart, clearShots, setTacticsVisible, isTacticsVisible,
    setHot, setSound, isSoundOn, playSfx, setBanner,
    state, HOOP, teamColor, resolveMatchColors, go, holdBall,
  };
export default Court;

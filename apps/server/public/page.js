{
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PINKS = ['#E8456B', '#F27A95', '#F7A9BA', '#C7304F', '#FF8FA8', '#FFC2CE'];
  const HEART = new Path2D('M12 21s-7.5-4.6-9.6-9.3C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.7 0 5.7 3.9 4.2 7.2C19.5 16.4 12 21 12 21z');
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const dpr = Math.min(2, devicePixelRatio || 1);
  root.classList.add('js');
  if (!still && window.Lenis) new Lenis({ autoRaf: true, lerp: 0.09 });

  const drawHeart = (x, px, py, turn, size, color) => {
    x.save();
    x.translate(px, py);
    x.rotate(turn);
    x.scale(size / 20, size / 20);
    x.translate(-12, -12.4);
    x.fillStyle = color;
    x.fill(HEART);
    x.restore();
  };
  /** Runs `tick(steps)` at the same speed on every screen, as long as it returns true. Call it to start again. */
  const loop = (tick) => {
    let on = false;
    let last = 0;
    const frame = (now) => {
      const steps = Math.min(4, Math.round((now - last) / 16.7));
      if (steps < 1) return requestAnimationFrame(frame);
      last = now;
      on = tick(steps, now);
      if (on) requestAnimationFrame(frame);
    };
    return () => {
      if (on) return;
      on = true;
      last = performance.now();
      requestAnimationFrame(frame);
    };
  };

  // ---------- Hearts flying over the whole screen ----------
  const sky = $('sky');
  const sx = sky.getContext('2d');
  let bits = [];
  const fitSky = () => {
    sky.width = innerWidth * dpr;
    sky.height = innerHeight * dpr;
  };
  fitSky();
  addEventListener('resize', fitSky);
  const flySky = loop((steps) => {
    for (let n = 0; n < steps; n++)
      for (const b of bits) {
        b.vx *= 0.985;
        b.vy = b.vy * 0.985 + b.g;
        b.x += b.vx;
        b.y += b.vy;
        b.turn += b.spin;
        b.age++;
      }
    bits = bits.filter((b) => b.age < b.life && b.y < innerHeight + 200);
    sx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sx.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      sx.globalAlpha = clamp((b.life - b.age) / 25);
      if (b.lid) drawLid(sx, b.x, b.y, b.turn, b.size);
      else drawHeart(sx, b.x, b.y, b.turn, b.size, b.color);
    }
    sx.globalAlpha = 1;
    return bits.length > 0;
  });
  const burst = (x, y, count, power, size = 24) => {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = power * Math.sqrt(Math.random());
      bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.4, g: 0.16, turn: rnd(-1, 1), spin: rnd(-0.08, 0.08), size: rnd(0.5, 1.3) * size, color: PINKS[i % PINKS.length], age: 0, life: rnd(50, 100) });
    }
    flySky();
  };

  // ---------- The jar ----------
  function drawLid(x, px, py, turn, k) {
    x.save();
    x.translate(px, py);
    x.rotate(turn);
    x.scale(k, k);
    x.fillStyle = '#E8456B';
    x.beginPath();
    x.roundRect(-90, -18, 180, 34, 12);
    x.fill();
    x.fillStyle = '#F27A95';
    x.beginPath();
    x.roundRect(-90, -18, 180, 13, 8);
    x.fill();
    x.restore();
  }
  const c = $('c');
  const x = c.getContext('2d');
  const hint = $('hint');
  const memory = $('memory');
  const [W, H, R, FULL, START] = [320, 450, 14.5, 80, 32];
  const glass = new Path2D('M62 44C62 58 14 66 14 104V312C14 342 32 360 62 360H218C248 360 266 342 266 312V104C266 66 218 58 218 44Z');
  let hearts = [];
  let state = 'fill'; // then 'full', 'shake', 'open', and around again
  let [lid, waiting, calm, shake, lean, leanTo] = [0, 0, 0, 0, 0, 0];
  const add = (px, py, down = 0) => hearts.push({ x: px, y: py, ox: px, oy: py - down, turn: rnd(-0.6, 0.6), color: PINKS[hearts.length % PINKS.length] });
  // In loose rows, so they don't start on top of each other and burst apart.
  const rows = (n) => {
    for (let i = 0; i < n; i++) add(48 + (i % 7) * 30 + rnd(0, 6), 338 - Math.floor(i / 7) * 31 - rnd(0, 6));
  };
  rows(START);

  function stepJar() {
    // One at a time through the neck, or they push each other back out.
    if (waiting && lid > 0.5 && !hearts.some((h) => h.y < 40)) {
      waiting--;
      add(140 + rnd(-24, 24), 4, 6);
    }
    lean += (leanTo - lean) * 0.12;
    if (state === 'shake') shake = Math.min(1, shake + 1 / 75);
    const kick = shake * shake * 2.6;
    for (const h of hearts) {
      const vx = (h.x - h.ox) * 0.965;
      const vy = (h.y - h.oy) * 0.965;
      h.ox = h.x;
      h.oy = h.y;
      h.x += vx + lean * 0.3 + rnd(-kick, kick);
      h.y += vy + 0.4 - rnd(0, kick * 1.3);
    }
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < hearts.length; i++)
        for (let j = i + 1; j < hearts.length; j++) {
          const [a, b] = [hearts[i], hearts[j]];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (dx > 2 * R || dx < -2 * R || dy > 2 * R || dy < -2 * R) continue;
          const d = Math.hypot(dx, dy) || 0.01;
          if (d >= 2 * R) continue;
          const p = (2 * R - d) / d / 2;
          a.x -= dx * p;
          a.y -= dy * p;
          b.x += dx * p;
          b.y += dy * p;
        }
      for (const h of hearts) {
        // The neck is narrow, the floor has round corners.
        const k = clamp((h.y - 44) / 80);
        const side = 60 + 47 * k * k * (3 - 2 * k);
        h.x = clamp(h.x, 140 - side, 140 + side);
        h.y = Math.min(356 - R, h.y);
        if (shake) h.y = Math.max(60, h.y);
        const cx = clamp(h.x, 64, 216);
        const dx = h.x - cx;
        const dy = h.y - 310;
        const d = Math.hypot(dx, dy);
        if (dy > 0 && d > 46 - R) {
          h.x = cx + (dx * (46 - R)) / d;
          h.y = 310 + (dy * (46 - R)) / d;
        }
      }
    }
    lid += ((waiting ? 1 : 0) - lid) * 0.16;
  }
  function drawJar(now = 0) {
    const s = c.width / W;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.setTransform(s, 0, 0, s, 20 * s, 74 * s);
    if (shake) {
      x.translate(140 + shake * 5 * Math.sin(now / 13), 360);
      x.rotate(shake * 0.07 * Math.sin(now / 26));
      x.translate(-140, -360);
    }
    x.fillStyle = '#ffffffa8';
    x.fill(glass);
    for (const h of hearts) drawHeart(x, h.x, h.y, h.turn + h.x * 0.026, 31, h.color);
    x.lineCap = x.lineJoin = 'round';
    x.lineWidth = 5;
    x.strokeStyle = '#EE7F99';
    x.stroke(glass);
    x.lineWidth = 8;
    x.strokeStyle = '#ffffffd0';
    x.beginPath();
    x.moveTo(34, 120);
    x.lineTo(34, 210);
    x.moveTo(34, 232);
    x.lineTo(34, 242);
    x.stroke();
    if (state !== 'open') drawLid(x, 140 + lid * 30, 30 - lid * 46, lid * 0.22, 1);
  }
  let seen = true;
  const roll = loop((steps, now) => {
    for (let i = 0; i < steps; i++) stepJar();
    if (shake >= 1) pop();
    drawJar(now);
    const lying = !waiting && !shake && lid < 0.004 && Math.abs(leanTo - lean) < 0.01 && hearts.every((h) => Math.hypot(h.x - h.ox, h.y - h.oy) < 0.12);
    calm = lying ? calm + steps : 0;
    return seen && calm < 30;
  });
  const wake = () => {
    calm = 0;
    if (!still) return roll();
    for (let i = 0; i < 500; i++) stepJar();
    lid = 0;
    drawJar();
  };
  /** Everything jumps out over the screen, and an old memory with it. */
  function pop() {
    const box = c.getBoundingClientRect();
    const k = box.width / W;
    const at = (px, py) => [box.left + (px + 20) * k, box.top + (py + 74) * k];
    // As high as the screen allows, and wide enough to fill it.
    const up = Math.min(34, 9 + innerHeight / 42);
    const wide = innerWidth / 70;
    hearts.forEach((h, i) => {
      for (let n = 0; n < 2; n++) {
        const [px, py] = at(n ? 140 + rnd(-50, 50) : h.x, n ? 40 : h.y);
        bits.push({ x: px, y: py, vx: rnd(-1, 1) * wide * (0.3 + Math.random()), vy: -up * rnd(0.35, 1), g: 0.32, turn: h.turn, spin: rnd(-0.09, 0.09), size: 31 * k * rnd(0.6, n ? 2 : 1.2), color: PINKS[i % PINKS.length], age: 0, life: 260 });
      }
    });
    const [lx, ly] = at(140, 30);
    bits.push({ lid: true, x: lx, y: ly, vx: wide * 0.45, vy: -up * 0.95, g: 0.42, turn: 0, spin: 0.13, size: k, age: 0, life: 260 });
    hearts = [];
    shake = 0;
    state = 'open';
    hint.textContent = 'Here it comes';
    navigator.vibrate?.([60, 50, 160]);
    if (!still) flySky();
    setTimeout(() => {
      memory.hidden = false;
      hint.textContent = '';
      $('again').focus({ preventScroll: true });
    }, still ? 0 : 750);
  }
  const again = () => {
    memory.hidden = true;
    state = 'fill';
    hint.textContent = 'Tap the jar to fill it';
    lid = 1;
    waiting = 7;
    wake();
  };
  $('again').addEventListener('click', again);
  $('jar').addEventListener('click', () => {
    if (state === 'fill') {
      waiting += Math.min(5, FULL - hearts.length - waiting);
      const left = FULL - hearts.length - waiting;
      if (left <= 0) state = 'full';
      hint.textContent = left > 0 ? `${left} more to fill it` : 'It’s full! Tap to open it';
      wake();
    } else if (state === 'full' && !waiting) {
      state = 'shake';
      hint.textContent = 'Hold on tight';
      if (still) return pop(), drawJar();
      navigator.vibrate?.([20, 40, 20, 40, 30, 40, 30, 40, 40, 30, 50, 30, 60]);
      wake();
    }
  });
  const fitJar = () => {
    if (!c.clientWidth) return;
    c.width = Math.round(c.clientWidth * dpr);
    c.height = Math.round((c.width * H) / W);
    drawJar();
  };
  new ResizeObserver(fitJar).observe(c);
  for (let i = 0; i < 20; i++) stepJar();
  fitJar();
  wake();
  // The hearts roll with the mouse, or with the phone in your hand.
  const leanBy = (v) => {
    const to = clamp(v, -1, 1);
    if (Math.abs(to - leanTo) < 0.04 || still) return;
    leanTo = to;
    if (seen) wake();
  };
  $('hero').addEventListener('pointermove', (e) => e.pointerType === 'mouse' && leanBy((e.clientX / innerWidth - 0.5) * 1.8));
  addEventListener('deviceorientation', (e) => e.gamma !== null && leanBy(e.gamma / 40));
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (seen) wake();
  }).observe($('hero'));

  // ---------- The drawing that travels, and the big heart at the end: they follow the scrolling ----------
  const lines = [...$('ink').children];
  // How long each line takes, so the pen moves at one speed.
  const parts = lines.map((l) => l.getTotalLength());
  const total = parts.reduce((a, b) => a + b);
  const [mine, theirs, fly, pen, words] = [document.querySelector('.mine'), document.querySelector('.theirs'), $('fly'), $('pen'), $('words')];
  const steps = [...document.querySelectorAll('.steps li')];
  const follow = () => {
    const lock = $('lock').getBoundingClientRect();
    const p = still ? 1 : clamp(-lock.top / (lock.height - innerHeight));
    let left = clamp(p / 0.36) * total;
    let tip = null;
    lines.forEach((l, i) => {
      const k = clamp(left / parts[i]);
      l.style.strokeDasharray = '1 1';
      l.style.strokeDashoffset = 1 - k;
      l.style.opacity = k ? 1 : 0;
      if (left > 0) tip = [l, k];
      left -= parts[i];
    });
    const w = clamp((p - 0.36) / 0.1);
    words.style.clipPath = `inset(-20% ${100 - w * 100}% -20% 0)`;
    pen.style.opacity = tip && p < 0.36 ? 1 : 0;
    if (tip && p < 0.36) {
      const at = tip[0].getPointAtLength(tip[1] * tip[0].getTotalLength()).matrixTransform(tip[0].getCTM());
      const box = $('sketch');
      const scr = box.parentElement;
      pen.style.transform = `translate(${scr.offsetLeft + (scr.clientWidth - box.clientWidth) / 2 + at.x}px,${scr.offsetTop + (scr.clientHeight - box.clientHeight) / 2 + at.y}px)`;
    }
    // Over to the other phone, in a curve.
    const f = clamp((p - 0.5) / 0.2);
    const e = f * f * (3 - 2 * f);
    const box = mine.parentElement;
    const from = [mine.offsetLeft + mine.offsetWidth / 2, mine.offsetTop + mine.offsetHeight / 2];
    const to = [theirs.offsetLeft + theirs.offsetWidth / 2, theirs.offsetTop + theirs.offsetHeight / 2];
    fly.style.opacity = f > 0 && f < 1 ? clamp(Math.min(f, 1 - f) * 9) : 0;
    fly.style.transform = `translate(${from[0] + (to[0] - from[0]) * e}px,${from[1] + (to[1] - from[1]) * e - Math.sin(e * Math.PI) * box.clientHeight * 0.32}px) rotate(${(e - 0.5) * 60}deg) scale(${1 + Math.sin(e * Math.PI)})`;
    mine.style.transform = `rotate(${-5 - e * 5}deg) scale(${1 - e * 0.08})`;
    theirs.style.transform = `rotate(${9 - e * 6}deg) scale(${0.92 + e * 0.08})`;
    theirs.style.zIndex = e > 0.5 ? 2 : 0;
    const got = p > 0.69;
    if (got && !theirs.classList.contains('on') && p < 0.95) {
      const r = theirs.getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, 26, 11, 26);
    }
    theirs.classList.toggle('on', got);
    const now = p < 0.46 ? 0 : got ? 2 : 1;
    steps.forEach((s, i) => s.classList.toggle('on', still || i === now));

    const end = $('end').getBoundingClientRect();
    const q = still ? 1 : clamp((innerHeight - end.top) / innerHeight);
    $('big').style.transform = `rotate(${20 - q * 32}deg) scale(${0.55 + q * 0.45})`;
  };
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
  follow();

  // ---------- Moods: two rows drifting by, faster while you scroll ----------
  const belt = $('belt');
  const moods = [...belt.children];
  const lanes = [moods.slice(0, moods.length / 2), moods.slice(moods.length / 2)].map((some, i) => {
    const lane = document.createElement('div');
    lane.append(...some);
    // Once more behind it, so it never ends. Only for the eyes.
    for (let n = 0; n < 2; n++)
      for (const m of some) {
        const copy = m.cloneNode(true);
        copy.tabIndex = -1;
        copy.setAttribute('aria-hidden', 'true');
        lane.append(copy);
      }
    belt.append(lane);
    return { lane, way: i ? 1 : -1, at: i ? 0.66 : 0.33 };
  });
  let [beltSeen, hold, rush, lastY] = [false, false, 0, scrollY];
  const place = () => {
    for (const l of lanes) {
      const one = (l.lane.scrollWidth + 18) / 3;
      l.at = (l.at + 1) % 1;
      l.lane.style.transform = `translate3d(${-l.at * one - (l.way > 0 ? 40 : 0)}px,0,0)`;
    }
  };
  const drift = loop((steps) => {
    rush += (clamp(Math.abs(scrollY - lastY) / 14, 0, 5) - rush) * 0.12;
    lastY = scrollY;
    for (const l of lanes) l.at -= (l.way * steps * (hold ? 0.0001 : 0.0004) * (1 + rush)) / 1;
    place();
    return beltSeen;
  });
  new IntersectionObserver(([e]) => {
    beltSeen = e.isIntersecting && !still;
    if (beltSeen) drift();
  }).observe(belt);
  place();
  belt.addEventListener('pointerenter', (e) => (hold = e.pointerType === 'mouse'));
  belt.addEventListener('pointerleave', () => (hold = false));
  belt.addEventListener('click', (e) => {
    const m = e.target.closest('button');
    if (!m) return;
    belt.querySelectorAll('.on').forEach((o) => o.classList.remove('on'));
    m.classList.add('on');
    const r = m.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + 60, 14, 8, 20);
    $('said').textContent = `Your love ${m.dataset.notice}`;
    const note = $('note');
    note.classList.remove('pop');
    void note.offsetWidth;
    note.classList.add('pop');
  });

  // ---------- Touch: their glow wanders, yours is where you point ----------
  const touch = $('touch');
  const g = $('glow');
  const gx = g.getContext('2d');
  /** A soft round light, painted once. */
  const light = (rgb) => {
    const l = document.createElement('canvas');
    l.width = l.height = 256;
    const lx = l.getContext('2d');
    const grad = lx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, a] of [[0, 0.95], [0.25, 0.7], [0.55, 0.22], [1, 0]]) grad.addColorStop(at, `rgba(${rgb},${a})`);
    lx.fillStyle = grad;
    lx.fillRect(0, 0, 256, 256);
    return l;
  };
  const lights = [light('255,96,140'), light('255,168,120')];
  let [touchSeen, gw, gh, t, me, warm, kissed] = [false, 1, 1, 0, null, 0, 0];
  const pos = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  let dust = [];
  const say = $('touchsay');
  const fitGlow = () => {
    [gw, gh] = [touch.clientWidth, touch.clientHeight];
    g.width = gw * dpr;
    g.height = gh * dpr;
  };
  new ResizeObserver(fitGlow).observe(touch);
  fitGlow();
  const glow = loop((steps) => {
    const size = Math.min(gw, gh) * 0.62;
    for (let n = 0; n < steps; n++) {
      t++;
      const them = { x: gw * (0.6 + 0.26 * Math.sin(t / 90)), y: gh * (0.36 + 0.2 * Math.sin(t / 61 + 1)) };
      if (me) {
        // They reach for you too.
        const near = clamp(warm * 0.9);
        them.x += (me.x - them.x) * near;
        them.y += (me.y - them.y) * near;
        pos[0].x += (me.x - pos[0].x) * 0.35;
        pos[0].y += (me.y - pos[0].y) * 0.35;
      }
      warm = clamp(warm + (me ? 1 / 130 : -1 / 40));
      pos[1].x += (them.x - pos[1].x) * 0.07;
      pos[1].y += (them.y - pos[1].y) * 0.07;
      const far = Math.hypot(pos[0].x - pos[1].x, pos[0].y - pos[1].y);
      if (me && !kissed && warm > 0.3 && far < size * 0.22) {
        kissed = 1;
        const r = touch.getBoundingClientRect();
        burst(r.left + (pos[0].x + pos[1].x) / 2, r.top + (pos[0].y + pos[1].y) / 2, 70, 19, 34);
        navigator.vibrate?.([35, 70, 90]);
        say.textContent = 'There you are';
      } else if (kissed && (!me || far > size * 0.6)) kissed = 0;
      for (const [i, p] of pos.entries())
        if ((i || warm > 0.02) && Math.random() < 0.6) {
          const a = rnd(0, 6.283);
          const d = size * 0.3 * Math.sqrt(Math.random());
          dust.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, vx: Math.cos(a) * 0.5, vy: Math.sin(a) * 0.5 - 0.2, age: 0, life: rnd(40, 90), r: rnd(0.7, 2.6) });
        }
      for (const d of dust) {
        d.x += d.vx;
        d.y += d.vy;
        d.age++;
      }
      dust = dust.filter((d) => d.age < d.life);
    }
    gx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gx.globalCompositeOperation = 'source-over';
    gx.clearRect(0, 0, gw, gh);
    gx.globalCompositeOperation = 'lighter';
    for (const i of [1, 0]) {
      const s = size * (1 + 0.05 * Math.sin(t / 14 + i)) * (kissed ? 1.25 : 1);
      gx.globalAlpha = i ? 1 : clamp(warm * 6);
      gx.drawImage(lights[i], pos[i].x - s / 2, pos[i].y - s / 2, s, s);
    }
    gx.fillStyle = '#FFE9EE';
    for (const d of dust) {
      gx.globalAlpha = Math.sin((d.age / d.life) * Math.PI) * (0.5 + 0.5 * Math.sin(d.age * 0.5 + d.r * 9));
      gx.fillRect(d.x - d.r / 2, d.y - d.r / 2, d.r, d.r);
    }
    return touchSeen;
  });
  new IntersectionObserver(([e]) => {
    touchSeen = e.isIntersecting && !still;
    if (touchSeen) glow();
  }).observe(touch);
  const point = (e) => {
    const r = touch.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (!me && warm < 0.05) Object.assign(pos[0], at);
    me = at;
  };
  const lift = () => (me = null);
  touch.addEventListener('pointermove', point);
  touch.addEventListener('pointerdown', point);
  for (const name of ['pointerleave', 'pointercancel']) touch.addEventListener(name, lift);
  touch.addEventListener('pointerup', (e) => e.pointerType !== 'mouse' && lift());

  // ---------- Chat and the question ----------
  document.querySelectorAll('.b').forEach((b, i) => b.style.setProperty('--n', i));
  $('bars').innerHTML = [9, 16, 26, 14, 30, 22, 12, 28, 18, 32, 20, 10, 24, 15, 8].map((h, i) => `<i style="height:${h}px;--n:${i}"></i>`).join('');
  new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('go');
    me.disconnect();
  }, { threshold: 0.4 }).observe($('chat'));
  $('ask').addEventListener('submit', (e) => {
    e.preventDefault();
    const field = $('answer');
    if (!field.value.trim()) return field.focus();
    e.currentTarget.classList.add('done');
    field.blur();
    const r = document.querySelector('.their').getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, 24, 10, 22);
  });
}

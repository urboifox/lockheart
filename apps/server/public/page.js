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
  new IntersectionObserver((seen) => {
    const e = seen.at(-1);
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
  new IntersectionObserver((seen) => {
    const e = seen.at(-1);
    beltSeen = e.isIntersecting && !still;
    if (beltSeen) drift();
  }).observe(belt);
  place();
  belt.addEventListener('pointerenter', (e) => (hold = e.pointerType === 'mouse'));
  belt.addEventListener('pointerleave', () => (hold = false));
  let bounce = null;
  belt.addEventListener('click', (e) => {
    const m = e.target.closest('button');
    if (!m) return;
    // Every copy of it: the row can start over at any moment, and then another one is on the screen.
    for (const o of belt.querySelectorAll('button')) o.classList.toggle('on', o.dataset.notice === m.dataset.notice);
    const r = m.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + 60, 14, 8, 20);
    $('said').textContent = `Your love ${m.dataset.notice}`;
    // It only bounces, and never fades: pressing quickly would make it flicker.
    bounce?.cancel();
    if (!still) bounce = $('note').animate([{ transform: 'none' }, { transform: 'translateY(-10px) scale(1.04)', offset: 0.35 }, { transform: 'none' }], { duration: 380, easing: 'ease-out' });
  });

  // ---------- Touch: the app's own glow (WarmGlow.tsx) and liquid (ChatLiquid.tsx) ----------
  const touch = $('touch');
  const g = $('glow');
  const gx = g.getContext('2d');
  const STAR = new Path2D('M10 0C10.7 6 14 9.3 20 10C14 10.7 10.7 14 10 20C9.3 14 6 10.7 0 10C6 9.3 9.3 6 10 0Z');
  const LITTLE = new Path2D('M0 .55L-.5 .05A.35355 .35355 0 0 1 0 -.45A.35355 .35355 0 0 1 .5 .05Z');
  const SLOTS = 26;
  const EMBERS = 14;
  /** An ember, the warmth left behind where a finger was, cools down in this time. */
  const EMBER_S = 1.5;
  const HEAD = `precision highp float;
uniform vec2 size;
uniform float t;
uniform float scale;
#define AT vec2(gl_FragCoord.x / scale, size.y - gl_FragCoord.y / scale)
`;
  const LIQUID = `${HEAD}uniform float slosh;
float swell(float x, float shift, float speed) {
  float a = 7.0 + 12.0 * slosh;
  float w = min(size.x, 700.0);
  return a * sin(x / w * 5.2 + t * speed + shift) + a * 0.55 * sin(x / w * 9.4 - t * speed * 1.35 + shift * 2.0);
}
void main() {
  vec2 p = AT;
  vec3 c = mix(vec3(1.0, 0.886, 0.914), vec3(1.0, 0.835, 0.878), clamp((p.y + 40.0) / size.y, 0.0, 1.0));
  for (int i = 0; i < 3; i++) {
    float n = float(i);
    float y = size.y * (0.3 + 0.25 * n) + 2.2 * swell(p.x, n * 1.9, 0.35 + 0.1 * n);
    c = mix(c, vec3(1.0, 0.8, 0.85), 0.22 * smoothstep(-1.5, 1.5, p.y - y));
  }
  gl_FragColor = vec4(c, 1.0);
}`;
  // Yours is a cooler pink than your partner's, and where they meet it turns golden. `a` is x, y, radius and half length,
  // `b` is the direction, how warm it is, and whose (0 yours, 1 theirs, 2 and 3 the same for embers).
  const WARM = `${HEAD}uniform vec4 a[${SLOTS}];
uniform vec4 b[${SLOTS}];
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1137));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 17.0);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 ramp(float h, vec3 edge, vec3 mid, vec3 core) {
  return mix(mix(edge, mid, smoothstep(0.05, 0.8, h)), core, smoothstep(0.72, 1.0, h));
}
float grains(vec2 p, float cell, float much) {
  vec2 id = floor(p / cell);
  float h = hash(id + 50.0);
  vec2 c = (id + 0.5 + 0.5 * (vec2(hash(id + 11.0), hash(id + 27.0)) - 0.5)) * cell;
  float blink = pow(0.5 + 0.5 * sin(t * (1.0 + 2.6 * h) + h * 44.0), 4.0);
  float r = cell * (0.1 + 0.14 * hash(id + 3.0));
  return step(1.0 - much, hash(id + 7.0)) * blink * (1.0 - smoothstep(r * 0.5, r, length(p - c)));
}
float glint(vec2 p, float cell, float much) {
  vec2 id = floor(p / cell);
  float h = hash(id + 90.0);
  vec2 d = abs(p - (id + 0.5 + 0.4 * (vec2(hash(id + 31.0), hash(id + 57.0)) - 0.5)) * cell);
  float blink = pow(0.5 + 0.5 * sin(t * (0.8 + 1.7 * h) + h * 70.0), 10.0);
  float r = cell * 0.3 * (0.5 + 0.5 * blink);
  return step(1.0 - much, hash(id + 17.0)) * blink * smoothstep(0.0, 0.25, max(0.0, 1.0 - sqrt(d.x / r) - sqrt(d.y / r)));
}
void main() {
  vec2 p = AT;
  vec2 q = p + 26.0 * (vec2(noise(p * 0.013 + vec2(t * 0.3, 0.0)), noise(p * 0.013 + vec2(7.0, -t * 0.27))) - 0.5);
  vec2 cold = vec2(1.0);
  vec2 rest = vec2(0.0);
  for (int i = 0; i < ${SLOTS}; i++) {
    if (b[i].z <= 0.0) break;
    vec2 d = q - a[i].xy;
    float u = max(abs(dot(d, b[i].xy)) - a[i].w, 0.0);
    float v = dot(d, vec2(-b[i].y, b[i].x));
    float f = b[i].z * exp(-1.9 * (u * u + v * v) / (a[i].z * a[i].z));
    if (b[i].w < 0.5) cold.x *= 1.0 - f;
    else if (b[i].w < 1.5) cold.y *= 1.0 - f;
    else if (b[i].w < 2.5) rest.x = max(rest.x, f);
    else rest.y = max(rest.y, f);
  }
  vec2 h = max(1.0 - cold, rest);
  float sum = 1.0 - (1.0 - h.x) * (1.0 - h.y);
  if (sum < 0.004) discard;
  float meet = smoothstep(0.03, 0.42, h.x * h.y);
  vec3 mine = ramp(sum, vec3(1.0, 0.72, 0.85), vec3(0.965, 0.45, 0.68), vec3(0.94, 0.30, 0.57));
  vec3 theirs = ramp(sum, vec3(1.0, 0.72, 0.76), vec3(0.965, 0.42, 0.52), vec3(0.92, 0.27, 0.41));
  vec3 warm = mix(mine, theirs, h.y / max(h.x + h.y, 0.001));
  warm = mix(warm, vec3(1.0, 0.90, 0.80), meet * (0.62 + 0.14 * sin(t * 5.0)));
  float alpha = pow(sum, 0.85) * 0.96 * smoothstep(0.004, 0.05, sum);
  float lit = smoothstep(0.03, 0.42, sum);
  float g = lit <= 0.0 ? 0.0 : min(1.0, grains(p, 4.0, 0.3 + 0.65 * lit) * 0.8 + grains(p + 40.0, 7.0, 0.3 + 0.6 * lit) + glint(p, 24.0, 0.3 + 0.4 * lit + 0.3 * meet)) * lit;
  gl_FragColor = vec4(mix(warm * alpha, mix(vec3(1.0), vec3(1.0, 0.93, 0.80), hash(floor(p / 9.0))), g), mix(alpha, 1.0, g));
}`;

  // Without WebGL the page's own pink stays, with the sparkles on it.
  const tide = $('tide');
  const gl = tide.getContext('webgl', { alpha: false, antialias: false });
  let paints = null;
  const setUp = () => {
    const make = (source, names) => {
      const program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, 'attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, source]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, 'at');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
      return { program, ...Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)])) };
    };
    const liquid = make(LIQUID, ['size', 't', 'scale', 'slosh']);
    const warm = make(WARM, ['size', 't', 'scale', 'a', 'b']);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    paints = liquid && warm && { liquid, warm };
    tide.hidden = !paints;
  };
  if (gl) {
    setUp();
    tide.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      paints = null;
    });
    tide.addEventListener('webglcontextrestored', setUp);
  }

  // Everything below is in the app's points: a big screen shows the same thing bigger.
  let [touchSeen, k, gw, gh, t, near, slosh, kissed, together] = [false, 1, 1, 1, 0, 0, 0, 0, 0];
  let me = null;
  const them = { x: 0, y: 0 };
  let blobs = [];
  let embers = [];
  let sparks = [];
  let bursts = [];
  const px = Math.min(1.5, dpr);
  const say = $('touchsay');
  const fitGlow = () => {
    const [w, h] = [touch.clientWidth, touch.clientHeight];
    k = clamp(Math.min(w / 390, h / 560), 1, 1.7);
    [gw, gh] = [w / k, h / k];
    [g.width, g.height] = [w * dpr, h * dpr];
    [tide.width, tide.height] = [w * px, h * px];
  };
  new ResizeObserver(() => {
    fitGlow();
    glow();
  }).observe(touch);
  fitGlow();
  Object.assign(them, { x: gw * 0.6, y: gh * 0.4 });

  /** A fingertip, lying the way a thumb comes in from the lower corner on its side. */
  const lookOf = ({ x, y }) => ({ x, y, r: 46 + 1.9 * 18, len: 18 * 0.28 * 1.35, ang: Math.atan2(y - gh * 1.02, x - (x < gw / 2 ? -0.12 : 1.12) * gw) });
  const stepGlow = (dt) => {
    t += dt;
    slosh *= Math.exp(-1.3 * dt);
    together = clamp(together + (me ? dt / 1.8 : -dt / 0.7));
    // They wander, and reach for you once you're there.
    const go = { x: gw * (0.6 + 0.24 * Math.sin(t * 0.66)), y: gh * (0.36 + 0.18 * Math.sin(t * 0.98 + 1)) };
    if (me) {
      go.x += (me.x - go.x) * together * 0.93;
      go.y += (me.y - go.y) * together * 0.93;
    }
    const ease = 1 - Math.exp(-4.4 * dt);
    them.x += (go.x - them.x) * ease;
    them.y += (go.y - them.y) * ease;

    for (const b of blobs) b.gone = true;
    for (const [who, at] of [me, them].entries()) {
      if (!at) continue;
      const to = lookOf(at);
      let b = blobs.find((o) => o.who === who);
      if (!b || (!who && b.warm < 0.05)) {
        blobs = blobs.filter((o) => o !== b);
        blobs.push((b = { ...to, who, warm: 0, held: 0, owed: 0, leftX: to.x, leftY: to.y }));
      }
      b.gone = false;
      const quick = 1 - Math.exp(-dt * (who ? 18 : 60));
      b.x += (to.x - b.x) * quick;
      b.y += (to.y - b.y) * quick;
      // Half a turn looks the same, so it goes the short way.
      let d = (to.ang - b.ang) % Math.PI;
      if (d > Math.PI / 2) d -= Math.PI;
      if (d < -Math.PI / 2) d += Math.PI;
      b.ang += d * (1 - Math.exp(-dt * 12));
    }
    for (const e of embers) e.age += dt;
    for (const b of blobs) {
      b.held += dt;
      // Warmer the longer it stays. Lifted, it cools down.
      const want = b.gone ? 0 : 0.74 + 0.25 * (1 - Math.exp(-b.held / 1.6));
      b.warm += (want - b.warm) * (1 - Math.exp(-dt * (b.gone ? 3.2 : 9)));
      if (!b.gone && Math.hypot(b.x - b.leftX, b.y - b.leftY) > b.r * 0.42) {
        embers.push({ x: b.leftX, y: b.leftY, r: b.r * 0.95, len: b.len, ang: b.ang, who: b.who, warm: b.warm * 0.62, age: 0 });
        b.leftX = b.x;
        b.leftY = b.y;
      }
    }
    embers = embers.filter((e) => e.age < EMBER_S).slice(-EMBERS);
    blobs = blobs.filter((b) => !b.gone || b.warm > 0.01);

    const pair = [0, 1].map((who) => blobs.find((b) => b.who === who && !b.gone));
    const far = pair[0] && pair[1] ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : Infinity;
    near += (clamp((330 - far) / 230) - near) * Math.min(1, dt * 5);
    if (!kissed && together > 0.35 && far < 62) {
      kissed = 1;
      slosh = 1;
      bursts.push({ x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2, age: 0 });
      navigator.vibrate?.([60, 80, 180]);
      say.textContent = 'There you are';
    } else if (kissed && far > 170) kissed = 0;

    const slow = Math.exp(-0.9 * dt);
    for (const s of sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= slow;
      s.vy *= slow;
      s.age += dt;
    }
    sparks = sparks.filter((s) => s.age < s.life);
    for (const b of blobs) {
      if (b.gone) continue;
      b.owed += dt * (26 + 14 * near);
      for (; b.owed >= 1; b.owed--) {
        // Out of the glow, in every direction, slowing down as they go.
        const turn = rnd(0, Math.PI * 2);
        const along = rnd(-1, 1) * b.len;
        const from = b.r * rnd(0.35, 0.95);
        const speed = rnd(35, 100);
        const s = { x: b.x + Math.cos(b.ang) * along + Math.cos(turn) * from, y: b.y + Math.sin(b.ang) * along + Math.sin(turn) * from, vx: Math.cos(turn) * speed, vy: Math.sin(turn) * speed - 12, age: 0, life: rnd(1.2, 2.1), size: 7 + 13 * Math.random() * Math.random(), id: Math.floor(rnd(0, 1e4)) };
        const other = pair[b.who ? 0 : 1];
        if (other && near > 0.1 && Math.random() < 0.35) {
          // Over to the other finger.
          s.life = rnd(1.1, 1.6);
          s.vx = ((other.x - s.x) / s.life) * 1.6;
          s.vy = ((other.y - s.y) / s.life) * 1.6;
        }
        sparks.push(s);
      }
    }
    for (const b of bursts) b.age += dt;
    bursts = bursts.filter((b) => b.age < 2.4);
  };

  const paintTide = () => {
    if (!paints) return;
    const use = (p) => {
      gl.useProgram(p.program);
      gl.uniform2f(p.size, gw, gh);
      gl.uniform1f(p.t, t);
      gl.uniform1f(p.scale, px * k);
    };
    gl.viewport(0, 0, tide.width, tide.height);
    use(paints.liquid);
    gl.uniform1f(paints.liquid.slosh, slosh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const a = new Float32Array(SLOTS * 4);
    const b = new Float32Array(SLOTS * 4);
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let n = 0;
    const add = (l, r, warm, who) => {
      if (n >= SLOTS || warm <= 0) return;
      a.set([l.x, l.y, r, l.len], n * 4);
      b.set([Math.cos(l.ang), Math.sin(l.ang), warm, who], n * 4);
      n++;
      const reach = r * 1.75 + 14 + l.len;
      box[0] = Math.min(box[0], l.x - reach);
      box[1] = Math.min(box[1], l.y - reach);
      box[2] = Math.max(box[2], l.x + reach);
      box[3] = Math.max(box[3], l.y + reach);
    };
    // It starts small and spreads while you hold.
    for (const o of blobs) add(o, o.r * (0.72 + 0.28 * Math.min(1, o.warm / 0.74)) * (0.9 + 0.5 * (1 - Math.exp(-o.held / 2.2))), o.warm, o.who);
    for (const e of embers) add(e, e.r, e.warm * (1 - e.age / EMBER_S) ** 1.6, e.who + 2);
    if (!n) return;
    use(paints.warm);
    gl.uniform4fv(paints.warm.a, a);
    gl.uniform4fv(paints.warm.b, b);
    // Only where something is warm: it's too much work for a whole screen.
    const z = px * k;
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.scissor(Math.floor(box[0] * z), Math.floor((gh - box[3]) * z), Math.ceil((box[2] - box[0]) * z), Math.ceil((box[3] - box[1]) * z));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  };

  /** Always the same "random" number for the same n. */
  const seeded = (n) => {
    const v = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
    return v - Math.floor(v);
  };
  const stamp = (path, x, y, size, turn, color, mid) => {
    gx.save();
    gx.translate(x, y);
    gx.rotate(turn);
    gx.scale(size / 20, size / 20);
    gx.translate(-mid[0], -mid[1]);
    gx.fillStyle = color;
    gx.fill(path);
    gx.restore();
  };
  const TONES = ['#FFFFFF', '#F9B4C4', '#FFD3DC', '#FFFFFF', '#F27A95'];
  const SOFT = ['#F48DA4', '#F9BCCA', '#F7A9BA', '#F2708D', '#FFE4EA'];
  const paintLights = () => {
    gx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    gx.clearRect(0, 0, gw, gh);
    // The little hearts drifting up while you're both in.
    gx.fillStyle = '#FFF7FA';
    for (let n = 0; n < 9; n++) {
      const seed = seeded(n);
      const up = (t * (0.035 + 0.03 * seed) + seed * 7) % 1;
      const r = 9 + 11 * ((seed * 13.7) % 1);
      gx.save();
      gx.globalAlpha = 0.6 * Math.sin(up * Math.PI);
      gx.translate((gw * (n + 0.5)) / 9 + 14 * Math.sin(t * 0.6 + n * 2), gh * (1.05 - 1.15 * up));
      gx.scale(r, r);
      gx.fill(LITTLE);
      gx.restore();
    }
    for (const s of sparks) {
      const lit = Math.sin((s.age / s.life) * Math.PI);
      const tone = TONES[s.id % TONES.length];
      gx.globalAlpha = clamp(lit * (0.65 + 0.35 * Math.sin(s.age * 9 + s.id)));
      if (s.id % 3) stamp(STAR, s.x, s.y, s.size * (0.6 + 0.6 * lit), (20 * (seeded(s.id) - 0.5) * Math.PI) / 180, tone, [10, 10]);
      else {
        gx.fillStyle = tone;
        gx.beginPath();
        gx.arc(s.x, s.y, s.size * 0.16, 0, 7);
        gx.fill();
      }
    }
    for (const b of bursts)
      for (let i = 0; i < 54; i++) {
        const turn = (i / 54) * Math.PI * 2 + seeded(i);
        const far = (90 + 240 * seeded(i + 7)) * (1 - Math.exp(-3 * b.age));
        gx.globalAlpha = clamp((2.4 - b.age) / 0.9);
        // Every third one is a sparkle.
        stamp(i % 3 ? HEART : STAR, b.x + Math.cos(turn) * far, b.y + Math.sin(turn) * far + 70 * b.age * b.age, (12 + 24 * seeded(i + 3)) * Math.min(1, b.age * 7), (40 * Math.sin(b.age * 3 + i) * Math.PI) / 180, i % 3 ? SOFT[i % 5] : i % 2 ? '#FFFFFF' : '#FBC3D0', i % 3 ? [12, 12.5] : [10, 10]);
      }
    gx.globalAlpha = 1;
  };
  const glow = loop((steps) => {
    // With reduced motion it's one still picture.
    if (still) for (let i = 0; i < 90 && t < 1.5; i++) stepGlow(1 / 60);
    else for (let i = 0; i < steps; i++) stepGlow(1 / 60);
    paintTide();
    paintLights();
    return touchSeen;
  });
  new IntersectionObserver((seen) => {
    const e = seen.at(-1);
    touchSeen = e.isIntersecting && !still;
    if (touchSeen) glow();
  }).observe(touch);
  const point = (e) => {
    const r = touch.getBoundingClientRect();
    me = { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };
  const lift = () => (me = null);
  touch.addEventListener('pointermove', point);
  touch.addEventListener('pointerdown', point);
  for (const name of ['pointerleave', 'pointercancel']) touch.addEventListener(name, lift);
  touch.addEventListener('pointerup', (e) => e.pointerType !== 'mouse' && lift());

  // ---------- Chat and the question ----------
  $('bars').innerHTML = [9, 16, 26, 14, 30, 22, 12, 28, 18, 32, 20, 10, 24, 15, 8].map((h, i) => `<i style="height:${h}px;--n:${i}"></i>`).join('');
  // The app's typing bubble (TypingHearts.tsx): hearts on a wave, or a heart beating with a voice.
  {
    const chat = $('chat');
    const typing = $('typing');
    const tx = typing.getContext('2d');
    typing.width = 160 * dpr;
    typing.height = 90 * dpr;
    let [chatSeen, chatting, typed, recording, spot] = [false, false, 0, false, null];
    const blend = (up) => `rgb(${[[249, 232], [188, 69], [203, 107]].map(([from, to]) => Math.round(from + (to - from) * up)).join()})`;
    const deg = Math.PI / 180;
    const voice = (at) => {
      const word = Math.max(0, Math.sin(at * 2.3) + 0.5 * Math.sin(at * 3.7 + 1) + 0.25);
      return Math.min(1, word * (0.55 + 0.45 * Math.abs(Math.sin(at * 9.1))));
    };
    /** Small hearts that come off and drift away. */
    const driftAway = (many, seconds, each) => {
      for (let i = 0; i < many; i++) {
        const round = typed / seconds + i / many;
        const f = round - Math.floor(round);
        const id = Math.floor(round) * many + i;
        tx.globalAlpha = 0.9 * Math.min(1, f * 5) * (1 - f) * (1 - f);
        drawHeart(tx, each(f, id), 33 - 34 * f, 16 * deg * Math.sin(f * 4 + id), 5 + 3.5 * seeded(id + 0.5), '#F2708D');
      }
      tx.globalAlpha = 1;
    };
    const glowing = (x, y, turn, size, color, light) => {
      tx.shadowColor = `rgba(232,69,107,${light})`;
      tx.shadowBlur = 10 * dpr;
      tx.shadowOffsetY = 2 * dpr;
      drawHeart(tx, x, y, turn, size, color);
      tx.shadowColor = 'transparent';
    };
    const paintTyping = () => {
      // In the app's points, as much bigger as the messages here are. The bubble's own corner is at 10, 78.
      const z = 1.25 * dpr;
      tx.setTransform(1, 0, 0, 1, 0, 0);
      tx.clearRect(0, 0, typing.width, typing.height);
      tx.setTransform(z, 0, 0, z, 10 * dpr, 78 * dpr - 58 * z);
      tx.fillStyle = '#fff';
      tx.shadowColor = '#c7304f1a';
      tx.shadowBlur = 8 * dpr;
      tx.shadowOffsetY = 2 * dpr;
      tx.beginPath();
      tx.roundRect(0, 20, recording ? 118 : 78, 38, [20, 20, 20, 7]);
      tx.fill();
      tx.shadowColor = 'transparent';
      if (recording) {
        driftAway(5, 2.2, (f, id) => 21 + 84 * f * seeded(id) + 4 * Math.sin(f * 5 + id));
        for (let i = 0; i < 11; i++) {
          const level = voice(typed - i * 0.085);
          const h = 4 + 18 * level;
          tx.globalAlpha = 1 - (0.5 * i) / 11;
          tx.fillStyle = blend(Math.min(1, level * 1.4));
          tx.beginPath();
          tx.roundRect(37 + i * 6.4, 39 - h / 2, 3.6, h, 1.8);
          tx.fill();
        }
        tx.globalAlpha = 1;
        const loud = voice(typed);
        return glowing(21, 39.5, 5 * deg * Math.sin(typed * 2.6), 13.5 + 5 * loud, '#E8456B', 0.35 * loud);
      }
      driftAway(4, 2.4, (f, id) => 21 + 36 * seeded(id) + 5 * Math.sin(f * 5 + id));
      for (let i = 0; i < 3; i++) {
        const phase = typed * 4.4 - i * 0.95;
        const wave = 0.5 + 0.5 * Math.sin(phase);
        const up = wave * wave * (3 - 2 * wave);
        glowing(21 + i * 18, 41.2 - 5.4 * up, 8 * deg * Math.cos(phase), 11 + 4.2 * up, blend(up), 0.4 * up);
      }
    };
    const type = loop((steps) => {
      typed += steps / 60;
      paintTyping();
      return chatSeen && !still;
    });
    const place = () => {
      if (spot) [typing.style.left, typing.style.top] = [`${spot.offsetLeft - 10}px`, `${spot.offsetTop - 30}px`];
    };
    const showTyping = (at, voiced = false) => {
      [spot, recording] = [at, voiced];
      place();
      typing.classList.add('on');
    };
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    const talk = async () => {
      for (const b of still ? [] : chat.querySelectorAll('.b')) {
        const theirs = b.classList.contains('a');
        await pause(theirs ? 500 : 750);
        if (theirs) {
          showTyping(b, b.classList.contains('voice'));
          await pause(1500);
          typing.classList.remove('on');
          await pause(90);
        }
        b.classList.add('said');
      }
      if (!still) await pause(1900);
      showTyping($('next'));
    };
    new ResizeObserver(place).observe(chat);
    new IntersectionObserver((seen) => {
      chatSeen = seen.at(-1).isIntersecting;
      if (!chatSeen) return;
      type();
      if (!chatting) void talk();
      chatting = true;
    }, { threshold: 0.25 }).observe(chat);
  }
  const field = $('answer');
  field.addEventListener('animationend', () => field.classList.remove('nope'));
  $('ask').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text) {
      field.classList.add('nope');
      return field.focus();
    }
    const card = e.currentTarget;
    const from = card.offsetHeight;
    $('yours').textContent = text;
    $('write').hidden = $('locked').hidden = true;
    $('both').hidden = $('keep').hidden = false;
    card.classList.add('done');
    const to = card.offsetHeight;
    if (!still) card.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 450, easing: 'cubic-bezier(.3,1,.4,1)' });
    const r = card.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + 10, 34, 13, 24);
  });
  $('keep').addEventListener('click', (e) => {
    const heart = e.currentTarget;
    const on = heart.getAttribute('aria-pressed') !== 'true';
    heart.setAttribute('aria-pressed', on);
    const r = heart.getBoundingClientRect();
    if (on) burst(r.left + 24, r.top + 24, 10, 6, 16);
  });

  // ---------- The board: cards you can move, like in the app ----------
  {
    const board = $('board');
    const cards = [...board.querySelectorAll('.card')];
    let held = null;
    let top = 1;
    const lift = (o) => {
      held = o;
      o.card.style.zIndex = ++top;
      o.card.classList.add('held');
      if (o.touch) navigator.vibrate?.(12);
    };
    const movable = (card) => {
      const o = { card, x: 0, y: 0 };
      let from = null;
      let timer = 0;
      const drop = () => {
        clearTimeout(timer);
        from = null;
        if (held !== o) return;
        held = null;
        card.classList.remove('held');
        card.style.setProperty('--sway', '0deg');
      };
      card.addEventListener('pointerdown', (e) => {
        if (e.button || held) return;
        from = { x: e.clientX - o.x, y: e.clientY - o.y, atX: e.clientX, atY: e.clientY, last: e.clientX };
        o.touch = e.pointerType === 'touch';
        // A finger has to rest on it first, otherwise it's scrolling the page.
        if (o.touch) timer = setTimeout(() => lift(o), 220);
        else lift(o);
        card.setPointerCapture(e.pointerId);
      });
      card.addEventListener('pointermove', (e) => {
        if (!from) return;
        if (held !== o) {
          if (Math.hypot(e.clientX - from.atX, e.clientY - from.atY) > 9) drop();
          return;
        }
        // Its middle stays on the board.
        const [w, h] = [board.clientWidth, board.clientHeight];
        const [cx, cy] = [card.offsetLeft + card.offsetWidth / 2, card.offsetTop + card.offsetHeight / 2];
        o.x = clamp(e.clientX - from.x, -cx, w - cx);
        o.y = clamp(e.clientY - from.y, -cy, h - cy);
        card.style.setProperty('--dx', `${o.x}px`);
        card.style.setProperty('--dy', `${o.y}px`);
        // It swings on its pin.
        if (!still) card.style.setProperty('--sway', `${clamp((e.clientX - from.last) * 0.9, -13, 13)}deg`);
        from.last = e.clientX;
      });
      for (const name of ['pointerup', 'pointercancel']) card.addEventListener(name, drop);
      card.addEventListener('contextmenu', (e) => o.touch && e.preventDefault());
    };
    cards.forEach((card, i) => {
      card.style.setProperty('--n', i);
      movable(card);
    });
    board.addEventListener('touchmove', (e) => held && e.preventDefault(), { passive: false });
    board.addEventListener('dragstart', (e) => e.preventDefault());

    const titles = ['the day you found us', 'and pressed it again', 'okay, one more'];
    const tints = ['#FFF1D6', '#F0E8FA', '#FFE4EA'];
    let added = 0;
    $('plus').addEventListener('click', (e) => {
      const n = added++;
      if (n > 2) return;
      const card = board.querySelector('.c2').cloneNode(true);
      const now = new Date();
      card.className = 'card dated more';
      card.removeAttribute('style');
      const shot = card.querySelector('.shot');
      shot.style.background = tints[n];
      shot.innerHTML = `<b>${now.getDate()}</b>${now.toLocaleDateString('en', { month: 'long' })}`;
      card.querySelector('figcaption').textContent = titles[n];
      card.style.setProperty('--n', 0);
      card.style.setProperty('--r', `${[-4, 5, -2][n]}deg`);
      card.style.zIndex = ++top;
      card.style.setProperty('--off', n);
      board.append(card);
      movable(card);
      const r = card.getBoundingClientRect();
      setTimeout(() => burst(r.left + r.width / 2, r.top, 16, 8, 20), still ? 0 : 430);
      if (n === 2) e.currentTarget.classList.add('gone');
    });
    new IntersectionObserver((seen, me) => {
      if (!seen.at(-1).isIntersecting) return;
      board.classList.add('go');
      me.disconnect();
    }, { threshold: 0.3 }).observe(board);
  }
}

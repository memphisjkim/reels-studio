import { PRESETS } from './presets.js';
import { sinceBeat } from './beat.js';

function cover(ctx, el, W, H, zoom = 1, dx = 0, dy = 0, box = null) {
  const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
  if (!w) return;
  const bx = box ? box.x : 0, by = box ? box.y : 0, bw = box ? box.w : W, bh = box ? box.h : H;
  ctx.save();
  if (box) { ctx.beginPath(); ctx.rect(bx, by, bw, bh); ctx.clip(); }
  const s = Math.max(bw / w, bh / h) * zoom;
  const dw = w * s, dh = h * s;
  ctx.drawImage(el, bx + (bw - dw) / 2 + dx, by + (bh - dh) * 0.4 + dy, dw, dh);
  ctx.restore();
}

const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
const spring = t => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(2, -10 * t) * Math.cos((t * 10 - 0.75) * ((2 * Math.PI) / 3));
};

function beatIndex(t, beats) {
  if (!beats?.length) return Math.floor(t * 2);
  let idx = 0;
  for (let i = 0; i < beats.length; i++) {
    if (beats[i] <= t) idx = i + 1;
    else break;
  }
  return idx;
}

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.plan = null;
    this.items = [];
    this.t = 0;
    this.playing = false;
    this.cur = -1;
    this.audio = null;
    this._grain = this._makeGrain();
  }

  _makeGrain() {
    const gc = document.createElement('canvas');
    gc.width = 128; gc.height = 128;
    const gctx = gc.getContext('2d');
    const img = gctx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 16;
    }
    gctx.putImageData(img, 0, 0);
    return gc;
  }

  load(plan, items, audioEl) {
    this.plan = plan; this.items = items; this.audio = audioEl;
    let t = 0;
    // 프리스타일 모드일 때 컷마다 5가지 연출 모드를 다채롭게 배정
    const modes = ['camcorder', 'blue_scrapbook', 'polaroid_pop', 'split', 'full_punch'];
    this.tl = plan.segments.map((s, idx) => {
      const o = { ...s, at: t, mode: modes[idx % modes.length] };
      t += s.duration;
      return o;
    });
    this.total = t; this.cur = -1; this.seek(0);
  }

  segAt(t) { for (let i = this.tl.length - 1; i >= 0; i--) if (t >= this.tl[i].at) return i; return 0; }

  activate(i) {
    this.items.forEach(it => { if (it.kind === 'video') it.el.pause(); });
    const s = this.tl[i], it = this.items[s.clip];
    if (it.kind === 'video') { it.el.muted = true; it.el.currentTime = s.start; if (this.playing) it.el.play().catch(() => {}); }
    this.cur = i;
  }

  seek(t) {
    this.t = t; if (!this.tl?.length) return;
    this.activate(this.segAt(t)); this.draw(t);
  }

  async play(onEnd) {
    this.playing = true; this.cur = -1;
    if (this.audio) { this.audio.currentTime = 0; this.audio.play().catch(() => {}); }
    const t0 = performance.now();
    return new Promise(res => {
      const loop = () => {
        if (!this.playing) return res();
        const t = (performance.now() - t0) / 1000;
        if (t >= this.total) { this.stop(); onEnd?.(); return res(); }
        const i = this.segAt(t); if (i !== this.cur) this.activate(i);
        this.draw(t); requestAnimationFrame(loop);
      };
      loop();
    });
  }

  stop() { this.playing = false; this.items.forEach(i => i.kind === 'video' && i.el.pause()); this.audio?.pause(); }

  frame(seg, W, H, p, tr, alpha, box = null) {
    const ctx = this.ctx, it = this.items[seg.clip], pr = PRESETS[this.plan.style] || PRESETS.vlog;
    ctx.save(); ctx.globalAlpha = alpha; ctx.filter = pr.filter;

    let zoom = 1.03 + p * 0.08, dx = 0, dy = 0;
    if (this.beats?.length) {
      const sb = sinceBeat(this.gt, this.beats);
      const punch = Math.max(0, 1 - sb / 0.16);
      zoom += punch * punch * 0.1;
      if (punch > 0.55) { dx += (Math.random() - 0.5) * 5 * punch; dy += (Math.random() - 0.5) * 5 * punch; }
    }

    if (tr === 'zoom') zoom += (1 - ease(Math.min(1, p * 5))) * 0.25;
    if (tr === 'slide') dx += (1 - ease(Math.min(1, p * 6))) * W * .5 * (alpha < 1 ? 1 : 0);
    if (tr === 'glitch' && p < .14) {
      dx += (Math.random() - .5) * 45;
      ctx.filter += ' contrast(1.25) saturate(1.4)';
    }

    cover(ctx, it.el, W, H, zoom, dx, dy, box);
    ctx.restore();
  }

  draw(t) {
    const { ctx, c } = this, W = c.width, H = c.height;
    this.gt = t;
    const i = this.segAt(t), s = this.tl[i], p = Math.min(1, (t - s.at) / s.duration);
    const local = t - s.at, TD = 0.22;
    const pr = PRESETS[this.plan.style] || PRESETS.vlog;

    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);

    // 🎨 프리스타일 모드: 컷마다 완전히 다른 5가지 크리에이티브 씬 자동 전환
    if (pr.freestyle) {
      this.drawFreestyle(i, s, p, local, W, H, pr);
      return;
    }

    // 기존 스타일들 (Y2K 콜라주, 시네마틱, 밈 등)
    if (local < TD && i > 0 && s.transition !== 'cut') {
      const prev = this.tl[i - 1];
      this.frame(prev, W, H, 1, 'none', 1);
      this.frame(s, W, H, p, s.transition, ease(local / TD));
    } else {
      this.frame(s, W, H, p, 'none', 1);
    }

    if (this.items.length >= 2 && i % 2 === 1) this.collage(i, s, local, W, H);
    this.drawOverlay(W, H, pr);
    this.bug(t, W, H);
    this.stickers(s, local, W, H);
    if (s.caption) this.caption(s.caption, local, s.duration, pr, W, H);
  }

  // [NEW] 자유분방한 프리스타일 멀티 씬 엔진
  drawFreestyle(i, s, p, local, W, H, pr) {
    const ctx = this.ctx;
    const letterbox = { x: 0, y: H * 0.22, w: W, h: H * 0.52 }; // 16:9 레터박스 영역

    if (s.mode === 'blue_scrapbook') {
      // 씬 1: 일렉트릭 블루 스크랩북 + 사방 폴라로이드 + 중앙 스톱모션 누끼
      ctx.fillStyle = '#0038ff';
      ctx.fillRect(letterbox.x, letterbox.y, letterbox.w, letterbox.h);
      this.scrapbookBurst(i, s, local, W, H, letterbox);
    } else if (s.mode === 'split' && this.items.length >= 2) {
      // 씬 2: 위/아래 2분할 다이나믹 화면
      const nextClip = { ...s, clip: (s.clip + 1) % this.items.length };
      this.frame(s, W, H, p, 'none', 1, { x: 0, y: 0, w: W, h: H * 0.5 - 3 });
      this.frame(nextClip, W, H, p, 'none', 1, { x: 0, y: H * 0.5 + 3, w: W, h: H * 0.5 - 3 });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, H * 0.5 - 3, W, 6);
    } else if (s.mode === 'camcorder' || s.mode === 'polaroid_pop') {
      // 씬 3 & 4: 레터박스 캠코더 브이로그 + 폴라로이드 팝업
      this.frame(s, W, H, p, 'none', 1, letterbox);
      if (s.mode === 'polaroid_pop' && this.items.length >= 2) {
        this.collage(i, s, local, W, H);
      }
    } else {
      // 씬 5: 풀스크린 9:16 비트 펀치
      this.frame(s, W, H, p, 'zoom', 1);
    }

    this.drawOverlay(W, H, { ...pr, bars: false });

    // 좌상단 캠코더 날짜/시간 타임스탬프 (시간이 흐르는 일기장 느낌)
    const boxTop = (s.mode === 'split' || s.mode === 'full_punch') ? H * 0.06 : letterbox.y + 18;
    this.timestamp(this.gt, W, boxTop);

    // 우상단 미니 스톱모션 아바타 (누끼가 있을 때 화면 구석에서 계속 리액션)
    if (s.mode !== 'blue_scrapbook') {
      this.cornerAvatar(W, boxTop);
    }

    // 로우파이 미니멀 자막
    if (s.caption) this.caption(s.caption, local, s.duration, pr, W, H, true);
  }

  // 일렉트릭 블루 배경 위에 폴라로이드 흩뿌리기 + 중앙 누끼
  scrapbookBurst(segIdx, s, local, W, H, box) {
    const ctx = this.ctx, k = W / 540;
    const bNow = beatIndex(this.gt, this.beats);
    const bStart = beatIndex(s.at, this.beats);
    const count = Math.min(5, Math.max(2, bNow - bStart + 2));

    const spots = [
      { x: W * 0.2,  y: box.y + box.h * 0.35, rot: -0.18 },
      { x: W * 0.8,  y: box.y + box.h * 0.32, rot: 0.16 },
      { x: W * 0.24, y: box.y + box.h * 0.72, rot: 0.12 },
      { x: W * 0.78, y: box.y + box.h * 0.70, rot: -0.14 },
      { x: W * 0.5,  y: box.y + box.h * 0.24, rot: -0.05 }
    ];

    for (let j = 0; j < count; j++) {
      const item = this.items[(s.clip + j) % this.items.length];
      const w = item.el.videoWidth || item.el.naturalWidth;
      const h = item.el.videoHeight || item.el.naturalHeight;
      if (!w) continue;
      const sp = spots[j % spots.length];
      const sc = spring(Math.min(1, Math.max(0, local - j * 0.08) / 0.25));
      const cw = W * 0.28, ch = cw * 1.15;

      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.rot);
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 16 * k;
      ctx.fillStyle = '#fff';
      ctx.fillRect(-cw / 2 - 5 * k, -ch / 2 - 5 * k, cw + 10 * k, ch + 22 * k);
      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.rect(-cw / 2, -ch / 2, cw, ch); ctx.clip();
      const scale = Math.max(cw / w, ch / h);
      ctx.drawImage(item.el, (-w * scale) / 2, (-h * scale) / 2, w * scale, h * scale);
      ctx.restore();
    }

    // 중앙에 스톱모션 누끼 스티커 배치
    if (this.stickerList?.length) {
      const st = this.stickerList[bNow % this.stickerList.length];
      const cv = st.canvas;
      const h = box.h * 0.72, w = h * cv.width / cv.height;
      ctx.save();
      ctx.translate(W / 2, box.y + box.h * 0.54);
      ctx.rotate(bNow % 2 === 0 ? -0.07 : 0.07);
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 20 * k;
      ctx.drawImage(cv, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }

  // 좌상단 캠코더 날짜/시간 표시 (시간이 흐르는 효과)
  timestamp(t, W, topY) {
    const ctx = this.ctx, k = W / 540;
    const now = new Date();
    const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
    const totalMins = 9 * 60 + Math.floor((t / Math.max(1, this.total)) * 720); // 09:00 ~ 21:00 흐름
    const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');

    ctx.save();
    ctx.font = `600 ${19 * k}px "Courier New", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 6 * k;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(dateStr, 20 * k, topY);
    ctx.fillText(`${hh}:${mm}`, 20 * k, topY + 22 * k);
    ctx.restore();
  }

  // 우상단 미니 스톱모션 아바타 (영상 내내 포즈 변경)
  cornerAvatar(W, topY) {
    if (!this.stickerList?.length) return;
    const ctx = this.ctx, k = W / 540;
    const bIdx = beatIndex(this.gt, this.beats);
    const cv = this.stickerList[bIdx % this.stickerList.length].canvas;
    const h = 115 * k, w = h * cv.width / cv.height;

    ctx.save();
    ctx.translate(W - 24 * k - w / 2, topY + h / 2);
    ctx.rotate(bIdx % 2 === 0 ? -0.1 : 0.1);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10 * k;
    ctx.drawImage(cv, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  drawOverlay(W, H, pr) {
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(W / 2, H / 2, H * .32, W / 2, H / 2, H * .78);
    g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = ctx.createPattern(this._grain, 'repeat');
    ctx.translate((Math.random() * 64) | 0, (Math.random() * 64) | 0);
    ctx.fillRect(-64, -64, W + 128, H + 128);
    ctx.restore();

    if (pr.bars) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H * .08);
      ctx.fillRect(0, H * .92, W, H * .08);
    }
  }

  collage(segIdx, s, local, W, H) {
    const ctx = this.ctx, k = W / 540;
    const bNow = beatIndex(this.gt, this.beats);
    const bStart = beatIndex(s.at, this.beats);
    const count = Math.min(3, bNow - bStart);
    if (count <= 0) return;

    const slots = [
      { x: W * 0.28, y: H * 0.34, rot: -0.11 },
      { x: W * 0.72, y: H * 0.46, rot: 0.09 },
      { x: W * 0.32, y: H * 0.58, rot: -0.06 }
    ];

    for (let j = 0; j < count; j++) {
      const item = this.items[(s.clip + j + 1) % this.items.length];
      const w = item.el.videoWidth || item.el.naturalWidth;
      const h = item.el.videoHeight || item.el.naturalHeight;
      if (!w) continue;

      const beatTime = this.beats?.[bStart + j] ?? (s.at + j * 0.45);
      const age = Math.max(0, this.gt - beatTime);
      const sc = spring(Math.min(1, age / 0.28));
      const out = Math.min(1, (s.duration - local) / 0.15);

      const cardW = W * 0.38, cardH = cardW * 1.18;
      const sl = slots[(segIdx + j) % slots.length];

      ctx.save();
      ctx.globalAlpha = Math.max(0, out);
      ctx.translate(sl.x, sl.y);
      ctx.rotate(sl.rot);
      ctx.scale(sc, sc);

      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 22 * k; ctx.shadowOffsetY = 8 * k;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.roundRect(-cardW / 2 - 6 * k, -cardH / 2 - 6 * k, cardW + 12 * k, cardH + 22 * k, 12 * k); ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.beginPath(); ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 8 * k); ctx.clip();
      const scale = Math.max(cardW / w, cardH / h);
      ctx.drawImage(item.el, (-w * scale) / 2, (-h * scale) / 2, w * scale, h * scale);
      ctx.restore();
    }
  }

  bug(t, W, H) {
    const b = this.bugInfo; if (!b) return;
    const k = W / 540, ctx = this.ctx, e = spring(Math.min(1, t / 0.45));
    if (e <= 0) return;

    ctx.save();
    const topY = (this.tl[0] && PRESETS[this.plan.style]?.bars ? H * .08 : 0) + 26 * k;
    ctx.translate(22 * k, topY);
    ctx.scale(e, e);

    ctx.font = `700 ${17 * k}px Outfit, -apple-system, sans-serif`;
    const label = `${b.logo} · ${b.title}`.toUpperCase();
    const tw = ctx.measureText(label).width;
    const bh = 34 * k, bw = tw + 38 * k;

    ctx.fillStyle = 'rgba(15, 15, 18, 0.55)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath(); ctx.roundRect(0, 0, bw, bh, bh / 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = Math.floor(t * 2.5) % 2 === 0 ? '#ff2d55' : 'rgba(255, 45, 85, 0.35)';
    ctx.beginPath(); ctx.arc(16 * k, bh / 2, 4.5 * k, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(label, 28 * k, bh / 2 + 1 * k);
    ctx.restore();
  }

  stickers(s, local, W, H) {
    if (!this.stickerList?.length) return;
    const bIdx = beatIndex(this.gt, this.beats);
    const baseId = s.sticker?.id ?? 0;
    const activeSticker = this.stickerList[(baseId + bIdx) % this.stickerList.length] || this.stickerList[baseId];
    if (!activeSticker) return;

    const cv = activeSticker.canvas;
    const side = s.sticker?.side || (bIdx % 2 === 0 ? 'left' : 'right');
    const scale = s.sticker?.scale || 1;
    const delay = s.sticker?.delay || 0;

    let bd = delay;
    if (this.beats?.length) {
      const b = this.beats.find(x => x >= s.at + .05);
      if (b !== undefined && b - s.at < s.duration) bd = b - s.at;
    }

    const t = local - bd; if (t < 0) return;
    const pop = spring(Math.min(1, t / 0.3));
    const out = Math.min(1, (s.duration - local) / .15);
    const snapRot = (bIdx % 2 === 0 ? -0.14 : 0.14);
    const beatBounce = this.beats?.length ? Math.max(0, 1 - sinceBeat(this.gt, this.beats) / 0.14) * 0.08 : 0;

    const h = H * .44 * scale * pop * (1 + beatBounce);
    const w = h * cv.width / cv.height;
    const x = side === 'left' ? W * .04 : W * .96 - w;
    const y = H * .97 - h;

    const ctx = this.ctx, k = W / 540;
    ctx.save();
    ctx.globalAlpha = Math.max(0, out);
    ctx.translate(x + w / 2, y + h);
    ctx.rotate(snapRot);

    ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 0;
    const border = 5 * k;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      ctx.drawImage(cv, -w / 2 + Math.cos(ang) * border, -h + Math.sin(ang) * border, w, h);
    }

    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 18 * k;
    ctx.drawImage(cv, -w / 2, -h, w, h);
    ctx.restore();
  }

  caption(text, local, dur, pr, W, H, minimal = false) {
    const ctx = this.ctx, k = W / 540, words = text.split(' ');
    ctx.save();
    ctx.font = pr.font.replace(/(\d+)px/, (_, n) => n * k * (minimal ? 0.52 : 0.78) + 'px');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    if (minimal) {
      const a = Math.min(1, local / 0.2), out = Math.min(1, (dur - local) / 0.2);
      ctx.globalAlpha = a * Math.max(0, out);
      ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 10 * k;
      ctx.fillStyle = '#fff';
      ctx.fillText(text, W / 2, H * 0.70);
      ctx.restore();
      return;
    }

    const lines = words.length > 3
      ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')]
      : [text];
    const y0 = H * .68;
    let wi = 0;

    lines.forEach((ln, li) => {
      const ws = ln.split(' ');
      const total = ws.map(w => ctx.measureText(w + ' ').width);
      let x = W / 2 - total.reduce((a, b) => a + b, 0) / 2;

      ws.forEach((w, j) => {
        const delay = wi++ * 0.08;
        const a = Math.max(0, Math.min(1, (local - delay) / 0.22));
        const out = Math.min(1, (dur - local) / 0.18);
        const e = spring(a), y = y0 + li * 86 * k;

        ctx.globalAlpha = Math.min(1, a * 2) * Math.max(0, out);
        ctx.save(); ctx.translate(x + total[j] / 2, y);
        if (pr.caption === 'pop') ctx.scale(e, e);
        else if (pr.caption === 'slide') ctx.translate((1 - ease(a)) * -50 * k, 0);
        else ctx.translate(0, (1 - ease(a)) * 20 * k);

        ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = 14 * k;
        if (pr.stroke) {
          ctx.lineWidth = 7 * k; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round';
          ctx.strokeText(w, 0, 0);
        }
        ctx.fillStyle = pr.color;
        ctx.fillText(w, 0, 0);
        ctx.restore();
        x += total[j];
      });
    });
    ctx.restore();
  }
}
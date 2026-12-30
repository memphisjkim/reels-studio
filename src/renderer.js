import { PRESETS } from './presets.js';
import { sinceBeat } from './beat.js';

// 9:16 cover 크롭 (중앙 기준, 약간 위쪽 가중)
function cover(ctx, el, W, H, zoom = 1, dx = 0, dy = 0) {
  const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
  if (!w) return;
  const s = Math.max(W / w, H / h) * zoom;
  const dw = w * s, dh = h * s;
  ctx.drawImage(el, (W - dw) / 2 + dx, (H - dh) * 0.4 + dy, dw, dh);
}

const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
const spring = t => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(2, -10 * t) * Math.cos((t * 10 - 0.75) * ((2 * Math.PI) / 3));
};

// 현재 시간까지 지난 비트 개수 계산 (스톱모션 & 콜라주 타이밍용)
function beatIndex(t, beats) {
  if (!beats?.length) return Math.floor(t * 2); // 비트 없으면 0.5초 간격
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

  // 필름 그레인 텍스처 미리 생성 (성능 최적화)
  _makeGrain() {
    const gc = document.createElement('canvas');
    gc.width = 128; gc.height = 128;
    const gctx = gc.getContext('2d');
    const img = gctx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 18; // 은은한 질감
    }
    gctx.putImageData(img, 0, 0);
    return gc;
  }

  load(plan, items, audioEl) {
    this.plan = plan; this.items = items; this.audio = audioEl;
    let t = 0;
    this.tl = plan.segments.map(s => { const o = { ...s, at: t }; t += s.duration; return o; });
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

  frame(seg, W, H, p, tr, alpha) {
    const ctx = this.ctx, it = this.items[seg.clip], pr = PRESETS[this.plan.style] || PRESETS.vlog;
    ctx.save(); ctx.globalAlpha = alpha; ctx.filter = pr.filter;

    let zoom = 1.03 + p * 0.08, dx = 0, dy = 0;
    // 더 쫀득한 비트 펀치 줌 + 미세 흔들림
    if (this.beats?.length) {
      const sb = sinceBeat(this.gt, this.beats);
      const punch = Math.max(0, 1 - sb / 0.16);
      zoom += punch * punch * 0.11;
      if (punch > 0.5) { dx += (Math.random() - 0.5) * 6 * punch; dy += (Math.random() - 0.5) * 6 * punch; }
    }

    if (tr === 'zoom') zoom += (1 - ease(Math.min(1, p * 5))) * 0.25;
    if (tr === 'slide') dx += (1 - ease(Math.min(1, p * 6))) * W * .5 * (alpha < 1 ? 1 : 0);
    if (tr === 'glitch' && p < .14) {
      dx += (Math.random() - .5) * 45;
      ctx.filter += ' contrast(1.25) saturate(1.4)';
    }

    cover(ctx, it.el, W, H, zoom, dx, dy);
    ctx.restore();
  }

  draw(t) {
    const { ctx, c } = this, W = c.width, H = c.height;
    this.gt = t;
    const i = this.segAt(t), s = this.tl[i], p = Math.min(1, (t - s.at) / s.duration);
    const local = t - s.at, TD = 0.22; // 더 빠르고 경쾌한 전환

    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (local < TD && i > 0 && s.transition !== 'cut') {
      const prev = this.tl[i - 1];
      this.frame(prev, W, H, 1, 'none', 1);
      this.frame(s, W, H, p, s.transition, ease(local / TD));
    } else {
      this.frame(s, W, H, p, 'none', 1);
    }

    const pr = PRESETS[this.plan.style] || PRESETS.vlog;

    // 1. 비트 싱크 멀티 콜라주 팝업 (짝수 세그먼트에서 자동 발동)
    if (this.items.length >= 2 && i % 2 === 1) {
      this.collage(i, s, local, W, H);
    }

    // 2. 은은한 비네팅 & 필름 그레인
    const g = ctx.createRadialGradient(W / 2, H / 2, H * .32, W / 2, H / 2, H * .78);
    g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalAlpha = 0.35;
    const pat = ctx.createPattern(this._grain, 'repeat');
    ctx.fillStyle = pat;
    ctx.translate((Math.random() * 64) | 0, (Math.random() * 64) | 0);
    ctx.fillRect(-64, -64, W + 128, H + 128);
    ctx.restore();

    if (pr.bars) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H * .08);
      ctx.fillRect(0, H * .92, W, H * .08);
    }

    // 3. 미니멀 릴스 뱃지 & 스톱모션 누끼 스티커 & 타이포
    this.bug(t, W, H);
    this.stickers(s, local, W, H);
    if (s.caption) this.caption(s.caption, local, s.duration, pr, W, H);
  }

  // [NEW] 박자에 맞춰 사진 카드가 팡팡 쌓이는 콜라주(PiP) 연출
  collage(segIdx, s, local, W, H) {
    const ctx = this.ctx, k = W / 540;
    const bNow = beatIndex(this.gt, this.beats);
    const bStart = beatIndex(s.at, this.beats);
    const count = Math.min(3, bNow - bStart); // 세그먼트 내 비트마다 최대 3장 팝업
    if (count <= 0) return;

    const slots = [
      { x: W * 0.28, y: H * 0.28, rot: -0.11 },
      { x: W * 0.72, y: H * 0.44, rot: 0.09 },
      { x: W * 0.32, y: H * 0.56, rot: -0.06 }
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

      const cardW = W * 0.42;
      const cardH = cardW * 1.18;
      const sl = slots[(segIdx + j) % slots.length];

      ctx.save();
      ctx.globalAlpha = Math.max(0, out);
      ctx.translate(sl.x, sl.y);
      ctx.rotate(sl.rot);
      ctx.scale(sc, sc);

      // 흰색 폴라로이드/스티커 프레임 + 그림자
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24 * k;
      ctx.shadowOffsetY = 8 * k;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(-cardW / 2 - 6 * k, -cardH / 2 - 6 * k, cardW + 12 * k, cardH + 12 * k, 16 * k);
      ctx.fill();

      // 카드 내부 이미지 크롭
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 11 * k);
      ctx.clip();

      const scale = Math.max(cardW / w, cardH / h);
      ctx.drawImage(item.el, (-w * scale) / 2, (-h * scale) / 2, w * scale, h * scale);
      ctx.restore();
    }
  }

  // [UPGRADE] 트렌디한 미니멀 릴스/캠코더 상단 뱃지 (촌스러운 예능 자막 대체)
  bug(t, W, H) {
    const b = this.bugInfo; if (!b) return;
    const k = W / 540, ctx = this.ctx;
    const e = spring(Math.min(1, t / 0.45));
    if (e <= 0) return;

    ctx.save();
    const topY = (this.tl[0] && PRESETS[this.plan.style]?.bars ? H * .08 : 0) + 26 * k;
    ctx.translate(22 * k, topY);
    ctx.scale(e, e);

    ctx.font = `700 ${17 * k}px Outfit, -apple-system, sans-serif`;
    const label = `${b.logo} · ${b.title}`.toUpperCase();
    const tw = ctx.measureText(label).width;
    const bh = 34 * k, bw = tw + 38 * k;

    // 반투명 다크 글래스 알약 형태
    ctx.fillStyle = 'rgba(15, 15, 18, 0.55)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1.5 * k;
    ctx.beginPath();
    ctx.roundRect(0, 0, bw, bh, bh / 2);
    ctx.fill();
    ctx.stroke();

    // 깜빡이는 빨간 REC 포인트 점
    ctx.fillStyle = Math.floor(t * 2.5) % 2 === 0 ? '#ff2d55' : 'rgba(255, 45, 85, 0.35)';
    ctx.beginPath();
    ctx.arc(16 * k, bh / 2, 4.5 * k, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, 28 * k, bh / 2 + 1 * k);
    ctx.restore();
  }

  // [UPGRADE] 비트 싱크 스톱모션 누끼 + 흰색 다이컷 스티커 테두리
  stickers(s, local, W, H) {
    if (!this.stickerList?.length) return;
    const bIdx = beatIndex(this.gt, this.beats);

    // 박자마다 스티커 포즈(이미지)를 번갈아 바꿔 스톱모션 느낌 구현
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

    // 박자마다 뚝뚝 끊기는 각도 스냅 (-9도 / +9도)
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

    // 흰색 스티커 테두리(다이컷) + 그림자
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 0;
    const border = 5 * k;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      ctx.drawImage(cv, -w / 2 + Math.cos(ang) * border, -h + Math.sin(ang) * border, w, h);
    }

    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 * k;
    ctx.drawImage(cv, -w / 2, -h, w, h);
    ctx.restore();
  }

  // 모션 타이포그래피: 단어 단위 펀치 등장
  caption(text, local, dur, pr, W, H) {
    const ctx = this.ctx, k = W / 540, words = text.split(' ');
    ctx.save();
    ctx.font = pr.font.replace(/(\d+)px/, (_, n) => n * k * 0.78 + 'px');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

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
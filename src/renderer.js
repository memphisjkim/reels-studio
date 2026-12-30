import { PRESETS } from './presets.js';
import { sinceBeat } from './beat.js';

// 9:16 cover 크롭 (중앙 기준, 약간 위쪽 가중 = 얼굴 휴리스틱)
function cover(ctx, el, W, H, zoom = 1, dx = 0) {
  const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
  if (!w) return;
  const s = Math.max(W / w, H / h) * zoom;
  const dw = w * s, dh = h * s;
  ctx.drawImage(el, (W - dw) / 2 + dx, (H - dh) * 0.4, dw, dh);
}
const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

export class Renderer {
  constructor(canvas) { this.c = canvas; this.ctx = canvas.getContext('2d'); this.plan = null; this.items = []; this.t = 0; this.playing = false; this.cur = -1; this.audio = null; }

  load(plan, items, audioEl) {
    this.plan = plan; this.items = items; this.audio = audioEl;
    let t = 0; this.tl = plan.segments.map(s => { const o = { ...s, at: t }; t += s.duration; return o; });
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
    let zoom = 1.04 + p * 0.1, dx = 0;
    if (this.beats?.length) zoom += Math.max(0, 1 - sinceBeat(this.gt, this.beats) / 0.18) * 0.06; // 비트 펀치 줌
    if (tr === 'zoom') zoom += (1 - ease(Math.min(1, p * 5))) * 0.2;
    if (tr === 'slide') dx = (1 - ease(Math.min(1, p * 6))) * W * .5 * (alpha < 1 ? 1 : 0);
    if (tr === 'glitch' && p < .12) { dx = (Math.random() - .5) * 40; ctx.filter += ' hue-rotate(' + (Math.random() * 90) + 'deg)'; }
    cover(ctx, it.el, W, H, zoom, dx);
    ctx.restore();
  }

  draw(t) {
    const { ctx, c } = this, W = c.width, H = c.height;
    this.gt = t;
    const i = this.segAt(t), s = this.tl[i], p = Math.min(1, (t - s.at) / s.duration);
    const local = t - s.at, TD = 0.35;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    if (local < TD && i > 0 && s.transition !== 'cut') {
      const prev = this.tl[i - 1]; // 이전 클립 마지막 프레임 유지
      this.frame(prev, W, H, 1, 'none', 1);
      this.frame(s, W, H, p, s.transition, ease(local / TD));
    } else this.frame(s, W, H, p, 'none', 1);

    const pr = PRESETS[this.plan.style] || PRESETS.vlog;
    // 비네팅
    const g = ctx.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, H * .75);
    g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (pr.bars) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H * .1); ctx.fillRect(0, H * .9, W, H * .1); }
    this.bug(t, W, H);
    this.stickers(s, local, W, H);
    if (s.caption) this.caption(s.caption, local, s.duration, pr, W, H);
  }

  // 예능식 좌상단 로고 + 제목 (시작하자마자 통통 튀며 등장)
  bug(t, W, H) {
    const b = this.bugInfo; if (!b) return;
    const k = W / 540, ctx = this.ctx, e = Math.min(1, t / 0.5), pop = ease(e) * (1 + Math.sin(e * Math.PI) * .2);
    if (e <= 0) return;
    ctx.save(); ctx.translate(18 * k, (this.tl[0] && PRESETS[this.plan.style]?.bars ? H * .1 : 0) + 24 * k);
    ctx.rotate(-0.05 + Math.sin(t * 3) * .012); ctx.scale(pop, pop);
    const r = 26 * k, fs = 30 * k;
    ctx.font = `${fs}px "Black Han Sans", Outfit, sans-serif`; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(b.title).width, lw = ctx.measureText(b.logo).width;
    const cw = Math.max(2 * r, lw + 18 * k), bw = tw + 28 * k, bh = 2 * r;
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 12 * k; ctx.shadowOffsetY = 4 * k;
    ctx.fillStyle = '#ffe600'; ctx.beginPath(); ctx.roundRect(cw - 10 * k, 4 * k, bw + 10 * k, bh - 8 * k, 12 * k); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 4 * k; ctx.strokeStyle = '#111'; ctx.stroke();
    ctx.fillStyle = '#e8174b'; ctx.beginPath(); ctx.roundRect(0, 0, cw, bh, r); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(b.logo, cw / 2, r + 2 * k);
    ctx.textAlign = 'left'; ctx.fillStyle = '#111'; ctx.fillText(b.title, cw + 8 * k, r + 2 * k);
    ctx.restore();
  }

  // 인물 스티커: 튀어나오며 흔들림
  stickers(s, local, W, H) {
    if (!s.sticker || !this.stickerList?.[s.sticker.id]) return;
    const cv = this.stickerList[s.sticker.id].canvas, { side, scale, delay } = s.sticker;
    let bd = delay; if (this.beats?.length) { const b = this.beats.find(x => x >= s.at + .1); if (b !== undefined && b - s.at < s.duration) bd = b - s.at; }
    const t = local - bd; if (t < 0) return;
    const e = Math.min(1, t / 0.35), bounce = e < 1 ? 1 + Math.sin(e * Math.PI) * .25 : 1, out = Math.min(1, (s.duration - local) / .2);
    const h = H * .42 * scale * ease(e) * bounce, w = h * cv.width / cv.height;
    const x = side === 'left' ? W * .02 : W * .98 - w, y = H * .98 - h;
    const ctx = this.ctx; ctx.save(); ctx.globalAlpha = Math.max(0, out);
    ctx.translate(x + w / 2, y + h); ctx.rotate(Math.sin(local * 7) * .06 * (side === 'left' ? 1 : -1));
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 20 * (W / 540);
    ctx.drawImage(cv, -w / 2, -h, w, h); ctx.restore();
  }

  // 모션 타이포그래피: 단어 단위 등장
  caption(text, local, dur, pr, W, H) {
    const ctx = this.ctx, k = W / 540, words = text.split(' ');
    ctx.save(); ctx.font = pr.font.replace(/(\d+)px/, (_, n) => n * k * 0.75 + 'px'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = words.length > 3 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [text];
    const y0 = H * .68;
    let wi = 0;
    lines.forEach((ln, li) => {
      const ws = ln.split(' '); const total = ws.map(w => ctx.measureText(w + ' ').width); let x = W / 2 - total.reduce((a, b) => a + b, 0) / 2;
      ws.forEach((w, j) => {
        const delay = wi++ * 0.1, a = Math.max(0, Math.min(1, (local - delay) / 0.25)), out = Math.min(1, (dur - local) / 0.2);
        const e = ease(a), y = y0 + li * 90 * k;
        ctx.globalAlpha = e * Math.max(0, out);
        ctx.save(); ctx.translate(x + total[j] / 2, y);
        if (pr.caption === 'pop') ctx.scale(1 + (1 - e) * .8 + Math.sin(e * Math.PI) * .15, 1 + (1 - e) * .8 + Math.sin(e * Math.PI) * .15);
        else if (pr.caption === 'slide') ctx.translate((1 - e) * -60 * k, 0);
        else ctx.translate(0, (1 - e) * 20 * k);
        ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 16 * k;
        if (pr.stroke) { ctx.lineWidth = 8 * k; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.strokeText(w, 0, 0); }
        ctx.fillStyle = pr.color; ctx.fillText(w, 0, 0); ctx.restore();
        x += total[j];
      });
    });
    ctx.restore();
  }
}

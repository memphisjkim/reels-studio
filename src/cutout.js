// 인물 오려내기 (MediaPipe selfie segmenter, 브라우저 내 처리)
const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
let seg;
async function getSeg() {
  if (seg) return seg;
  const { ImageSegmenter, FilesetResolver } = await import(`${BASE}/vision_bundle.mjs`);
  const fs = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  seg = await ImageSegmenter.createFromOptions(fs, {
    baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite' },
    runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
  });
  return seg;
}

// el: video/img → { canvas(흰 테두리 스티커), png(dataURL), plain(테두리 없는 canvas) }
export async function cutout(el) {
  const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
  const sc = Math.min(1, 720 / Math.max(w, h)), W = Math.round(w * sc), H = Math.round(h * sc);
  const src = document.createElement('canvas'); src.width = W; src.height = H;
  src.getContext('2d').drawImage(el, 0, 0, W, H);
  const s = await getSeg(), res = s.segment(src);
  const masks = res.confidenceMasks; let m = masks.length > 1 ? masks[1] : masks[0];
  const mk = m.getAsFloat32Array(), mw = m.width, mh = m.height;
  // 사람이 중앙에 있다는 가정으로 마스크 방향 자동 보정
  let c = 0, b = 0, cn = 0, bn = 0;
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    const v = mk[y * mw + x], inC = x > mw * .35 && x < mw * .65 && y > mh * .35 && y < mh * .65;
    if (inC) { c += v; cn++; } else if (x < mw * .08 || x > mw * .92) { b += v; bn++; }
  }
  const invert = c / cn < b / bn;
  const sd = src.getContext('2d').getImageData(0, 0, W, H), out = sd.data;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = mk[Math.min(mh - 1, Math.floor(y * mh / H)) * mw + Math.min(mw - 1, Math.floor(x * mw / W))];
    if (invert) v = 1 - v;
    const a = Math.max(0, Math.min(1, (v - .35) / .3)); // 경계 부드럽게
    out[(y * W + x) * 4 + 3] = a * 255;
    if (a > .5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  res.close?.();
  if (x1 <= x0) throw new Error('인물을 찾지 못했어요');
  const full = document.createElement('canvas'); full.width = W; full.height = H; full.getContext('2d').putImageData(sd, 0, 0);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, pad = 14;
  const plain = document.createElement('canvas'); plain.width = cw; plain.height = ch;
  plain.getContext('2d').drawImage(full, x0, y0, cw, ch, 0, 0, cw, ch);
  // 흰 테두리 스티커
  const st = document.createElement('canvas'); st.width = cw + pad * 2; st.height = ch + pad * 2;
  const g = st.getContext('2d');
  const sil = document.createElement('canvas'); sil.width = cw; sil.height = ch;
  const sg = sil.getContext('2d'); sg.drawImage(plain, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#fff'; sg.fillRect(0, 0, cw, ch);
  for (let a = 0; a < 24; a++) g.drawImage(sil, pad + Math.cos(a / 24 * 6.283) * 9, pad + Math.sin(a / 24 * 6.283) * 9);
  g.drawImage(plain, pad, pad);
  return { canvas: st, plain, png: plain.toDataURL('image/png') };
}

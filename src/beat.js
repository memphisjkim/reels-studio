// 에너지 기반 간단 비트 검출 (오프라인 디코딩)
export async function analyzeBeats(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  const data = buf.getChannelData(0), sr = buf.sampleRate;
  const win = Math.floor(sr * 0.02);
  const env = [];
  for (let i = 0; i + win < data.length; i += win) {
    let s = 0; for (let j = 0; j < win; j++) s += data[i + j] ** 2;
    env.push(s / win);
  }
  const beats = []; const W = 25; let last = -1;
  for (let i = W; i < env.length; i++) {
    let avg = 0; for (let k = i - W; k < i; k++) avg += env[k]; avg /= W;
    const t = i * 0.02;
    if (env[i] > avg * 1.5 && env[i] > 1e-4 && t - last > 0.3) { beats.push(+t.toFixed(2)); last = t; }
  }
  const bpm = beats.length > 2 ? Math.round(60 / ((beats.at(-1) - beats[0]) / (beats.length - 1))) : 0;
  ctx.close();
  return { beats, bpm, duration: buf.duration };
}

// 컷 지점을 가장 가까운 비트에 스냅
export function snapToBeat(t, beats, tol = 0.35) {
  let best = t, d = tol;
  for (const b of beats) { const x = Math.abs(b - t); if (x < d) { d = x; best = b; } }
  return best;
}

// 모든 컷 경계를 비트에 스냅 (최소 컷 길이 0.5초 보장)
export function snapPlan(plan, beats) {
  if (!beats?.length) return plan;
  let t = 0, prev = 0;
  for (const s of plan.segments) {
    const end = snapToBeat(t + s.duration, beats, 0.5);
    s.duration = Math.max(0.5, +(end - prev).toFixed(2));
    prev += s.duration; t = prev;
  }
  return plan;
}
// 시간 t 이후 처음 오는 비트까지의 간격 / 직전 비트 이후 경과시간
export function sinceBeat(t, beats) {
  let last = -1; for (const b of beats) { if (b <= t) last = b; else break; }
  return last < 0 ? 9 : t - last;
}

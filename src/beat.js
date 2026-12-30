// 음악의 구조(저음 킥, 고음 타격, 에너지 곡선, 드롭) 정밀 분석
export async function analyzeBeats(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  const data = buf.getChannelData(0), sr = buf.sampleRate;
  const win = Math.floor(sr * 0.02); // 20ms 프레임

  // 1-pole 필터로 저음(킥/808)과 고음(스네어/하이햇) 분리
  const alphaLow = 0.04; // ~150Hz 부근 저역대
  let lp = 0;

  const envAll = [], envLow = [], envHigh = [];
  for (let i = 0; i + win < data.length; i += win) {
    let sAll = 0, sLow = 0, sHigh = 0;
    for (let j = 0; j < win; j++) {
      const x = data[i + j];
      lp += alphaLow * (x - lp);
      const hp = x - lp;
      sAll += x * x;
      sLow += lp * lp;
      sHigh += hp * hp;
    }
    envAll.push(Math.sqrt(sAll / win));
    envLow.push(Math.sqrt(sLow / win));
    envHigh.push(Math.sqrt(sHigh / win));
  }

  // 피크 검출 헬퍼
  const detectPeaks = (env, mult, minGap, floor) => {
    const out = [], W = 25;
    let last = -1;
    for (let i = W; i < env.length; i++) {
      let avg = 0;
      for (let k = i - W; k < i; k++) avg += env[k];
      avg /= W;
      const t = i * 0.02;
      if (env[i] > avg * mult && env[i] > floor && t - last > minGap) {
        out.push(+t.toFixed(2));
        last = t;
      }
    }
    return out;
  };

  // 저음(킥/808) 비트, 고음(하이햇/스네어) 비트, 메인 비트 추출
  const lowBeats = detectPeaks(envLow, 1.45, 0.28, 0.015);
  const highBeats = detectPeaks(envHigh, 1.55, 0.16, 0.01);
  const beats = lowBeats.length >= 4 ? lowBeats : detectPeaks(envAll, 1.4, 0.28, 0.01);

  // 0.1초 단위 정규화 에너지 곡선 (0.0 ~ 1.0)
  const step = 5; // 5 * 20ms = 100ms
  const rawCurve = [];
  let maxE = 1e-5;
  for (let i = 0; i < envAll.length; i += step) {
    let s = 0, c = 0;
    for (let k = i; k < Math.min(i + step, envAll.length); k++) { s += envAll[k]; c++; }
    const v = s / (c || 1);
    if (v > maxE) maxE = v;
    rawCurve.push(v);
  }
  const energyCurve = rawCurve.map(v => +(v / maxE).toFixed(3));

  // 드롭(Drop) 구간 감지: 직전 1.5초 대비 에너지가 급상승하는 지점
  const drops = [];
  let lastDrop = -5;
  for (let i = 15; i < energyCurve.length; i++) {
    let prevAvg = 0;
    for (let k = i - 15; k < i; k++) prevAvg += energyCurve[k];
    prevAvg /= 15;
    const t = i * 0.1;
    if (energyCurve[i] > 0.65 && energyCurve[i] > prevAvg * 1.45 && t - lastDrop > 4) {
      drops.push(+t.toFixed(2));
      lastDrop = t;
    }
  }

  const bpm = beats.length > 2
    ? Math.round(60 / ((beats.at(-1) - beats[0]) / (beats.length - 1)))
    : 0;

  ctx.close();
  return { beats, lowBeats, highBeats, energyCurve, drops, bpm, duration: buf.duration };
}

// 컷 지점을 가장 가까운 비트에 스냅
export function snapToBeat(t, beats, tol = 0.35) {
  let best = t, d = tol;
  for (const b of beats) {
    const x = Math.abs(b - t);
    if (x < d) { d = x; best = b; }
  }
  return best;
}

// 모든 컷 경계를 비트에 스냅 (드롭 구간은 더 빠른 0.35초 컷 허용)
export function snapPlan(plan, beats) {
  if (!beats?.length) return plan;
  let t = 0, prev = 0;
  for (const s of plan.segments) {
    const minCut = s.energy === 'drop' ? 0.35 : 0.5;
    const end = snapToBeat(t + s.duration, beats, 0.45);
    s.duration = Math.max(minCut, +(end - prev).toFixed(2));
    prev += s.duration; t = prev;
  }
  return plan;
}

// 직전 비트 이후 경과시간
export function sinceBeat(t, beats) {
  let last = -1;
  for (const b of beats) { if (b <= t) last = b; else break; }
  return last < 0 ? 9 : t - last;
}

// 다음 비트까지 남은 시간 (드롭 직전 정지/긴장감 연출용)
export function untilBeat(t, beats) {
  for (const b of beats) { if (b > t) return b - t; }
  return 9;
}

// 시간 t에서의 음악 에너지 (0.0 ~ 1.0)
export function energyAt(t, energyCurve) {
  if (!energyCurve?.length) return 0.5;
  const idx = t * 10;
  const i0 = Math.max(0, Math.min(energyCurve.length - 1, Math.floor(idx)));
  const i1 = Math.min(energyCurve.length - 1, i0 + 1);
  const f = idx - i0;
  return energyCurve[i0] * (1 - f) + energyCurve[i1] * f;
}
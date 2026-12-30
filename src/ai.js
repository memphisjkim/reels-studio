import { PRESETS } from './presets.js';
import { snapToBeat } from './beat.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

// clips: [{kind:'video'|'image', duration}]
export async function makePlan({ key, prompt, clips, length, preset, beats }) {
  if (key) {
    try { return await geminiPlan({ key, prompt, clips, length, preset, beats }); }
    catch (e) { console.warn('Gemini 실패, 폴백 사용', e); }
  }
  return fallbackPlan({ prompt, clips, length, preset, beats });
}

async function geminiPlan({ key, prompt, clips, length, preset, beats }) {
  const sys = `You are an avant-garde music video & reels art director. Do NOT make boring repetitive slideshows.
Build a cinematic emotional arc (calm intro -> rhythmic build-up -> explosive drop) synced strictly to the beat times.
Return ONLY JSON:
{
  "style": "freestyle|zine|cinematic|meme|vlog|emotional|hype",
  "segments": [
    {
      "clip": int,
      "start": sec,
      "duration": sec,
      "caption": "감각적이고 짧은 자막(없으면 빈문자열)",
      "transition": "cut|zoom|slide|glitch|whip",
      "layout": "full|letterbox|split|collage|scrapbook",
      "energy": "calm|build|drop",
      "motion": "drift|handheld|punch|stopmotion|freeze",
      "fx": "none|rgb|flash|halation"
    }
  ]
}
Rules:
- Total duration ≈ ${length}s.
- Clips available: ${JSON.stringify(clips.map((c, i) => ({ i, kind: c.kind, duration: c.duration })))}.
- start + duration must not exceed clip duration. Reuse clips creatively.
- Vary duration! Use longer breathing shots (1.8~3.0s) in 'calm', faster cuts (0.4~1.0s) in 'drop'.
- Mix layouts & motions so no two consecutive segments feel identical. Use 'freeze' briefly right before a 'drop'.
- ${beats?.length ? 'Beat times (sec): ' + beats.slice(0, 80).join(',') : 'No beat data, infer rhythmic cuts.'}
- Preset mood hint: ${preset}. Captions max 12 chars, sparse (not on every cut).`;

  const r = await fetch(`${API}/gemini-2.5-flash:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: sys + '\nUser creative direction: ' + (prompt || '음악에 완벽히 맞물리는 독창적인 비주얼') }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const plan = JSON.parse(j.candidates[0].content.parts[0].text);

  plan.segments = plan.segments.filter(s => clips[s.clip]).map(s => {
    const c = clips[s.clip];
    const dur = Math.max(0.35, Math.min(s.duration, c.kind === 'video' ? c.duration : 6));
    return {
      ...s,
      duration: dur,
      start: c.kind === 'video' ? Math.max(0, Math.min(s.start || 0, c.duration - dur)) : 0,
      layout: s.layout || 'full',
      energy: s.energy || 'build',
      motion: s.motion || 'drift',
      fx: s.fx || 'none',
    };
  });
  if (!plan.segments.length) throw new Error('empty plan');
  if (!PRESETS[plan.style]) plan.style = preset;
  return plan;
}

// API 키 없을 때도 기승전결(도입 -> 빌드업 -> 드롭)과 레이아웃 변주를 자동으로 설계
export function fallbackPlan({ prompt, clips, length, preset, beats }) {
  const p = PRESETS[preset] || PRESETS.vlog;
  const segs = []; let t = 0, i = 0;
  const words = prompt.split(/[,\n.]+/).map(s => s.trim()).filter(Boolean);

  const dropLayouts = ['collage', 'split', 'full', 'scrapbook'];
  const dropMotions = ['punch', 'stopmotion', 'handheld'];

  while (t < length && clips.length) {
    const progress = t / length;
    const energy = progress < 0.25 ? 'calm' : progress < 0.55 ? 'build' : 'drop';

    // 에너지 구간에 따라 호흡(컷 길이)을 다르게 가져감
    const baseCut = energy === 'calm' ? p.cut * 1.35 : energy === 'build' ? p.cut * 0.9 : Math.max(0.55, p.cut * 0.65);
    const c = clips[i % clips.length];
    let dur = baseCut;
    if (beats?.length) dur = Math.max(0.45, snapToBeat(t + baseCut, beats) - t);
    dur = Math.min(dur, c.kind === 'video' ? c.duration : 6, length - t);
    if (dur < 0.3) break;

    const round = Math.floor(i / clips.length);
    const start = c.kind === 'video' ? Math.min(round * baseCut, Math.max(0, c.duration - dur)) : 0;

    // 구간별 연출 조합
    const layout = energy === 'calm' ? (i === 0 ? 'letterbox' : 'full')
                 : energy === 'build' ? (i % 2 === 0 ? 'full' : 'collage')
                 : dropLayouts[i % dropLayouts.length];
    const motion = energy === 'calm' ? 'drift'
                 : energy === 'build' ? 'handheld'
                 : dropMotions[i % dropMotions.length];
    const fx = energy === 'drop' ? (i % 2 === 0 ? 'rgb' : 'flash') : (energy === 'calm' ? 'halation' : 'none');

    segs.push({
      clip: i % clips.length,
      start,
      duration: dur,
      caption: i < words.length ? words[i].slice(0, 14) : '',
      transition: energy === 'drop' ? 'whip' : p.transition,
      layout,
      energy,
      motion,
      fx,
    });
    t += dur; i++;
    if (i > 200) break;
  }
  return { style: preset, segments: segs };
}

// 선택: AI 이미지 B-roll 생성 → dataURL
export async function genBroll(key, text) {
  const r = await fetch(`${API}/gemini-2.5-flash-image:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: `Vertical 9:16 cinematic b-roll photo, no text: ${text}` }] }] }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const part = j.candidates[0].content.parts.find(p => p.inlineData);
  return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
}

// 오려낸 인물 PNG로 웃긴 장면 이미지 생성 (이미지 편집)
export async function genFunny(key, pngDataUrl, prompt) {
  const b64 = pngDataUrl.split(',')[1];
  const ask = `Put this exact person into an absurd, hilarious, meme-worthy vertical 9:16 scene (exaggerated expression, surreal situation). Keep the face recognizable. Theme: ${prompt || 'random funny'}. No text.`;
  const r = await fetch(`${API}/gemini-2.5-flash-image:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }, { text: ask }] }] }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const part = j.candidates[0].content.parts.find(p => p.inlineData);
  return `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
}

// 예능 자막 스타일의 웃긴 제목 생성 (15자 이내)
export async function funnyTitle(key, prompt) {
  if (!key) return (prompt.split(/[,\n.]/)[0] || '오늘의 레전드').slice(0, 14);
  try {
    const r = await fetch(`${API}/gemini-2.5-flash:generateContent?key=${key}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: `한국 예능 프로그램 로고 옆 제목처럼 웃기고 짧은(12자 이내) 제목 1개만, 따옴표 없이 출력. 주제: ${prompt || '일상'}` }] }] }),
    });
    const j = await r.json(); return j.candidates[0].content.parts[0].text.trim().split('\n')[0].slice(0, 16);
  } catch { return '오늘의 레전드'; }
}
// 대화형 부분 수정: 현재 플랜 + 내 피드백을 받아 원하는 부분만 정교하게 수정
export async function refinePlan({ key, currentPlan, message, history, clips, beats }) {
  if (!key) {
    // API 키 없을 때 기본 키워드 반응 폴백
    const next = structuredClone(currentPlan);
    const m = message.toLowerCase();
    if (m.includes('빠르') || m.includes('짧')) next.segments.forEach(s => s.duration = Math.max(0.4, +(s.duration * 0.75).toFixed(2)));
    if (m.includes('느리') || m.includes('길')) next.segments.forEach(s => s.duration = Math.min(4, +(s.duration * 1.3).toFixed(2)));
    if (m.includes('분할')) next.segments.forEach((s, i) => { if (i % 2 === 1) s.layout = 'split'; });
    if (m.includes('콜라주')) next.segments.forEach((s, i) => { if (i % 2 === 1) s.layout = 'collage'; });
    if (m.includes('글리치')) next.segments.forEach(s => s.transition = 'glitch');
    return { plan: next, reply: '키워드에 맞춰 컷을 조정했어! (API 키를 넣으면 훨씬 디테일한 디렉팅이 가능해)' };
  }

  const sys = `You are a collaborative short-form video editor sitting next to the director.
Modify the CURRENT JSON plan based ONLY on the user's latest feedback. Keep parts they didn't complain about intact.
Return ONLY JSON:
{
  "reply": "수정 내용을 짧고 친근하게 설명하는 한국어 1~2문장",
  "plan": { "style": "...", "segments": [ { "clip": int, "start": sec, "duration": sec, "caption": "...", "transition": "cut|zoom|slide|glitch|whip", "layout": "full|letterbox|split|collage|scrapbook", "energy": "calm|build|drop", "motion": "drift|handheld|punch|stopmotion|freeze", "fx": "none|rgb|flash|halation" } ] }
}
Available clips: ${JSON.stringify(clips.map((c, i) => ({ i, kind: c.kind, duration: c.duration })))}.
${beats?.length ? 'Beat times: ' + beats.slice(0, 80).join(',') : ''}
Current plan: ${JSON.stringify(currentPlan)}
Recent chat: ${JSON.stringify(history.slice(-6))}`;

  const r = await fetch(`${API}/gemini-2.5-flash:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: sys + '\nDirector feedback: ' + message }] }],
      generationConfig: { responseMimeType: 'application/json' }
    }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const out = JSON.parse(j.candidates[0].content.parts[0].text);

  out.plan.segments = out.plan.segments.filter(s => clips[s.clip]).map(s => {
    const c = clips[s.clip];
    const dur = Math.max(0.35, Math.min(s.duration, c.kind === 'video' ? c.duration : 6));
    return { ...s, duration: dur, start: c.kind === 'video' ? Math.max(0, Math.min(s.start || 0, c.duration - dur)) : 0 };
  });
  if (!PRESETS[out.plan.style]) out.plan.style = currentPlan.style;
  return { plan: out.plan, reply: out.reply || '요청한 대로 수정했어!' };
}
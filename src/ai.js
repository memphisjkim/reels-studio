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
  const sys = `You are a pro short-form video editor. Return ONLY JSON:
{"style":"cinematic|meme|vlog|emotional|hype","segments":[{"clip":int,"start":sec,"duration":sec,"caption":"짧은 한국어 자막(없으면 빈문자열)","transition":"fade|zoom|slide|glitch"}]}
Total duration ≈ ${length}s. Clips: ${JSON.stringify(clips.map((c, i) => ({ i, kind: c.kind, duration: c.duration })))}.
start+duration must not exceed the clip duration. First segment must be a strong hook. ${beats?.length ? 'Beat times (sec): ' + beats.slice(0, 60).join(',') : ''}
Preset hint: ${preset}. Reuse clips if needed. Captions are punchy, max 12 chars.`;
  const r = await fetch(`${API}/gemini-2.5-flash:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: sys + '\nUser direction: ' + prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const plan = JSON.parse(j.candidates[0].content.parts[0].text);
  plan.segments = plan.segments.filter(s => clips[s.clip]).map(s => {
    const c = clips[s.clip];
    const dur = Math.max(0.5, Math.min(s.duration, c.kind === 'video' ? c.duration : 6));
    return { ...s, duration: dur, start: c.kind === 'video' ? Math.max(0, Math.min(s.start || 0, c.duration - dur)) : 0 };
  });
  if (!plan.segments.length) throw new Error('empty plan');
  if (!PRESETS[plan.style]) plan.style = preset;
  return plan;
}

export function fallbackPlan({ prompt, clips, length, preset, beats }) {
  const p = PRESETS[preset];
  const segs = []; let t = 0, i = 0;
  const words = prompt.split(/[,\n.]+/).map(s => s.trim()).filter(Boolean);
  while (t < length && clips.length) {
    const c = clips[i % clips.length];
    let dur = p.cut;
    if (beats?.length) dur = Math.max(0.6, snapToBeat(t + p.cut, beats) - t);
    dur = Math.min(dur, c.kind === 'video' ? c.duration : 6, length - t);
    if (dur < 0.3) break;
    const round = Math.floor(i / clips.length);
    const start = c.kind === 'video' ? Math.min(round * p.cut, Math.max(0, c.duration - dur)) : 0;
    segs.push({ clip: i % clips.length, start, duration: dur, caption: i < words.length ? words[i].slice(0, 14) : '', transition: p.transition });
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

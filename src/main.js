import { PRESETS } from './presets.js';
import { makePlan, genBroll, genFunny, funnyTitle } from './ai.js';
import { cutout } from './cutout.js';
import { analyzeBeats, snapPlan } from './beat.js';
import { Renderer } from './renderer.js';

const $ = id => document.getElementById(id);
const canvas = $('stage'), R = new Renderer(canvas);
let items = [], beatData = null, preset = 'cinematic', musicEl = null, plan = null, audioNodes = null;
const status = m => $('status').textContent = m;

// 프리셋 칩
for (const [k, v] of Object.entries(PRESETS)) {
  const b = document.createElement('button'); b.className = 'chip' + (k === preset ? ' on' : ''); b.textContent = v.label; b.type = 'button';
  b.onclick = () => { preset = k; document.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); b.classList.add('on'); if (plan) { plan.style = k; R.load(plan, items, musicEl); } };
  $('presets').append(b);
}

// 설정
$('btn-settings').onclick = () => { $('api-key').value = localStorage.getItem('gk') || ''; $('dlg').showModal(); };
$('save-key').onclick = () => localStorage.setItem('gk', $('api-key').value.trim());

// 업로드
const drop = $('drop');
['dragover', 'dragenter'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(e => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', ev => { ev.preventDefault(); addFiles(ev.dataTransfer.files); });
$('file-media').onchange = e => addFiles(e.target.files);

function addUrl(kind, url, name) {
  return new Promise(res => {
    const el = document.createElement(kind === 'video' ? 'video' : 'img');
    el.src = url; el.crossOrigin = 'anonymous';
    if (kind === 'video') { el.muted = true; el.playsInline = true; el.preload = 'auto'; el.onloadedmetadata = () => done(el.duration); }
    else el.onload = () => done(6);
    function done(duration) {
      const it = { kind, el, duration }; items.push(it);
      const d = document.createElement('div'); d.className = 'clip';
      const th = el.cloneNode(); th.muted = true; d.append(th); d.insertAdjacentHTML('beforeend', `<i>${kind === 'video' ? duration.toFixed(1) + 's' : 'IMG'}</i>`);
      d.style.cursor = 'pointer'; d.title = '클릭: 인물 오려내기';
      d.onclick = () => makeSticker(it, d);
      $('clips').append(d); res(it);
    }
  });
}
async function addFiles(files) {
  for (const f of files) await addUrl(f.type.startsWith('video') ? 'video' : 'image', URL.createObjectURL(f), f.name);
  status(`${items.length}개 소스 로드됨`);
}

// 인물 스티커
let stickers = [];
async function makeSticker(it, tile) {
  if (it.kind === 'video') {
    it.el.currentTime = Math.min(it.duration / 2, 1); await new Promise(r => it.el.addEventListener('seeked', r, { once: true }));
  }
  status('인물 오려내는 중… (첫 실행은 모델 다운로드로 몇 초 걸려요)'); tile.style.opacity = .5;
  try {
    const s = await cutout(it.el); stickers.push(s);
    const d = document.createElement('div'); d.className = 'clip'; d.style.background = '#2a2a3a';
    d.append(s.canvas); s.canvas.style.cssText = 'width:100%;height:100%;object-fit:contain';
    d.title = '클릭: 삭제'; d.onclick = () => { stickers = stickers.filter(x => x !== s); d.remove(); };
    $('stickers').append(d); status(`스티커 ${stickers.length}개`);
  } catch (e) { status('오려내기 실패: ' + e.message); }
  tile.style.opacity = 1;
}

// 음악
$('file-music').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  musicEl = new Audio(URL.createObjectURL(f)); musicEl.crossOrigin = 'anonymous';
  $('beat-info').textContent = '비트 분석 중…';
  try { beatData = await analyzeBeats(f); $('beat-info').textContent = `BPM ≈ ${beatData.bpm}, 비트 ${beatData.beats.length}개 감지`; }
  catch { $('beat-info').textContent = '비트 분석 실패'; }
};

// 플랜 생성
$('btn-plan').onclick = async () => {
  if (!items.length) return status('먼저 영상/사진을 올려주세요');
  const key = localStorage.getItem('gk') || '';
  status('AI가 편집 중…'); $('btn-plan').disabled = true;
  try {
    if ($('gen-broll').checked && key) {
      status('AI B-roll 생성 중…');
      try { await addUrl('image', await genBroll(key, $('prompt').value || 'cinematic scene'), 'ai'); } catch (e) { status('B-roll 실패: ' + e.message.slice(0, 80)); }
    }
    plan = await makePlan({ key, prompt: $('prompt').value, clips: items, length: +$('length').value, preset, beats: beatData?.beats });
    if ($('use-bug').checked) {
      const title = $('bug-title').value.trim() || await funnyTitle(key, $('prompt').value);
      R.bugInfo = { title, logo: $('bug-logo').value.trim() || '🎬' };
    } else R.bugInfo = null;
    const beats = beatData?.beats; if (beats) snapPlan(plan, beats); R.beats = beats;
    // 인물 스티커를 컷 옆에 번갈아 붙이기
    R.stickerList = stickers;
    if (stickers.length) plan.segments.forEach((s, i) => { if (i % 2 === 1 || i === 0 && plan.segments.length < 3) s.sticker = { id: i % stickers.length, side: i % 4 < 2 ? 'right' : 'left', scale: .9 + (i % 3) * .1, delay: .15 }; });
    // AI가 만든 웃긴 장면을 마지막에 이어붙이기
    if (stickers.length && $('gen-funny').checked && key) {
      status('AI가 웃긴 장면 만드는 중…');
      try {
        const it = await addUrl('image', await genFunny(key, stickers[0].png, $('prompt').value), 'funny');
        plan.segments.push({ clip: items.indexOf(it), start: 0, duration: 3.5, caption: '??!', transition: 'glitch' });
      } catch (e) { status('웃긴 장면 실패: ' + e.message.slice(0, 80)); }
    }
    $('plan-out').textContent = JSON.stringify(plan, null, 1);
    R.load(plan, items, musicEl);
    status(`플랜 완료 (${plan.segments.length}컷, ${key ? 'Gemini' : '규칙 기반'}). ▶ 미리보기를 눌러보세요`);
  } catch (e) { status('오류: ' + e.message); }
  $('btn-plan').disabled = false;
};

$('btn-play').onclick = () => {
  if (!plan) return status('먼저 플랜을 생성하세요');
  if (R.playing) { R.stop(); $('btn-play').textContent = '▶ 미리보기'; return; }
  $('btn-play').textContent = '■ 정지';
  R.play(() => $('btn-play').textContent = '▶ 미리보기');
};

// 내보내기: 1080x1920 실시간 녹화
$('btn-export').onclick = async () => {
  if (!plan) return status('먼저 플랜을 생성하세요');
  R.stop(); canvas.width = 1080; canvas.height = 1920;
  const stream = canvas.captureStream(30);
  if (musicEl) {
    if (!audioNodes) { const ac = new AudioContext(), src = ac.createMediaElementSource(musicEl), dest = ac.createMediaStreamDestination(); src.connect(dest); src.connect(ac.destination); audioNodes = dest; }
    audioNodes.stream.getAudioTracks().forEach(t => stream.addTrack(t));
  }
  const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12e6 }), chunks = [];
  rec.ondataavailable = e => chunks.push(e.data);
  const done = new Promise(r => rec.onstop = r);
  status('렌더링 중… (영상 길이만큼 소요)'); rec.start();
  await R.play(); await new Promise(r => setTimeout(r, 300)); rec.stop(); await done;
  canvas.width = 540; canvas.height = 960; R.seek(0);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: mime }));
  a.download = 'reel.' + (mime.includes('mp4') ? 'mp4' : 'webm'); a.click();
  status('내보내기 완료 ✔');
};

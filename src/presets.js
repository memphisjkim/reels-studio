// 스타일 프리셋: 색보정(canvas filter), 전환, 자막 스타일, 컷 속도
export const PRESETS = {
  freestyle: { label: '🎨 프리스타일', filter: 'contrast(1.12) saturate(1.18) brightness(1.03)', transition: 'cut', font: '700 44px Outfit, -apple-system, sans-serif', caption: 'fade', freestyle: true, cut: 1.6, color: '#ffffff' },
  zine:      { label: '🔥 Y2K 콜라주', filter: 'contrast(1.18) saturate(1.25) brightness(1.02)', transition: 'zoom', font: '900 72px Outfit, "Black Han Sans"', caption: 'pop', stroke: true, bars: true, cut: 0.9, color: '#ff2d55' },
  cinematic: { label: '🎬 시네마틱',   filter: 'contrast(1.15) saturate(.85) sepia(.12) brightness(.95)', transition: 'zoom', font: '800 64px Outfit', caption: 'fade', bars: true, cut: 2.8, color: '#ffe9c7' },
  meme:      { label: '😂 밈',         filter: 'contrast(1.2) saturate(1.5)', transition: 'glitch', font: '64px "Black Han Sans"', caption: 'pop', stroke: true, cut: 1.4, color: '#ffffff' },
  vlog:      { label: '🌿 브이로그',   filter: 'saturate(1.2) brightness(1.06) contrast(1.05)', transition: 'slide', font: '800 56px Outfit', caption: 'slide', cut: 2.2, color: '#ffffff' },
  emotional: { label: '🌙 감성',       filter: 'saturate(.8) brightness(1.02) contrast(.95) hue-rotate(-8deg)', transition: 'fade', font: '600 52px Outfit', caption: 'fade', cut: 3.2, color: '#fff' },
  hype:      { label: '⚡ 하이프',     filter: 'contrast(1.3) saturate(1.4)', transition: 'glitch', font: '64px "Black Han Sans"', caption: 'pop', stroke: true, cut: 1.0, color: '#ffeb3b' },
};
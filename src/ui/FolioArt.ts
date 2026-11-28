// Original ink illustrations for the Sunlit Valley field guide.
const GLYPHS = {
  compass: '<circle cx="12" cy="12" r="8"/><path d="m15 9-2 4-4 2 2-4 4-2ZM12 2v2m0 16v2M2 12h2m16 0h2"/>',
  town: '<path d="M3 20h18M5 20V9l7-6 7 6v11M9 20v-6a3 3 0 0 1 6 0v6M2 11l10-9 10 9M11 8h2"/>',
  glade: '<path d="M12 3C5 3 3 9 5 14c2 4 6 5 9 3 4-2 6-7 6-12-3 2-5 0-8-2ZM4 21c4-5 8-7 12-10m-5 5-1-5"/>',
  ruins: '<path d="M3 21h18M4 18h16M6 18V9m5 9V9m6 9V9M4 8l8-5 8 5H4Z"/>',
  peak: '<path d="m2 20 7-12 3 5 3-9 7 16H2Zm9-6 2 2 2-3 3 1"/>',
  flask: '<path d="M9 3h6m-5 0v6l-5 7a3 3 0 0 0 3 5h8a3 3 0 0 0 3-5l-5-7V3M7 15h10m-6 3h2"/>',
  speech: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4v-4H3V7a2 2 0 0 1 2-2Zm2 5h10M7 13h7"/>',
  star: '<path d="M12 2c1 6 4 9 10 10-6 1-9 4-10 10C11 16 8 13 2 12 8 11 11 8 12 2Zm0 8v4m-2-2h4"/>',
  dash: '<path d="M2 8h11c5 0 5-5 1-5m-9 9h14c4 0 4 5 0 5h-2M2 16h8m-3 4h6"/>',
  cast: '<path d="M12 2 8 10l-6 2 6 2 4 8 4-8 6-2-6-2-4-8Z"/><circle cx="12" cy="12" r="2"/>',
  jump: '<path d="m5 11 7-7 7 7m-7-7v13M7 20h10"/>',
  target: '<path d="M8 3H3v5m13-5h5v5m0 8v5h-5m-8 0H3v-5"/><circle cx="12" cy="12" r="4"/>',
  blade: '<path d="m7 14 8-10 6-1-1 6-10 8M5 12l7 7M3 21l5-5m-5 5 3 1"/>',
  book: '<path d="M12 6c-4-3-7-3-10-2v14c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2v14M5 8l3 1m8 0 3-1"/>',
  settings: '<path d="M3 6h18M3 12h18M3 18h18"/><path fill="var(--glyph-ground, #fff1cf)" d="M6 4h4v4H6zm8 6h4v4h-4zM8 16h4v4H8z"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5"/>',
  eye: '<path d="M2 12c5-9 15-9 20 0-5 9-15 9-20 0Z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pack: '<path d="M7 8V6a5 5 0 0 1 10 0v2M4 9h16l1 12H3L4 9Zm0 3 8 4 8-4m-10 3h4v3h-4z"/>',
  ore: '<path d="m2 18 5-10 5-4 7 3 3 12-10 3-10-4Zm5-10 5 14m0-18 5 9 5 6m-5-6-5 9"/>',
  flower: '<path d="M12 14v8m0-3L7 17m5 1 5-2M12 5c-2-6-8-1-4 3-5 0-4 7 1 5 1 5 7 3 6-1 5 2 7-5 2-5 2-5-4-6-5-2Z"/><circle cx="12.5" cy="9" r="1.5"/>',
  essence: '<path d="M13 2c1 5 6 7 6 13a7 7 0 0 1-14 0c0-3 2-5 3-7 0 4 3 4 3 0 0-3 1-5 2-6Z"/><path d="M12 16c2 1 2 3 0 4-2-1-2-3 0-4Z"/>',
  bone: '<path d="M5 10a3 3 0 1 1 2-4l9 8a3 3 0 1 1 3 4 3 3 0 1 1-5 2l-8-8a3 3 0 0 1-1-2Z"/>',
  scale: '<path d="M12 2c6 4 9 8 8 13-1 4-5 7-8 7s-7-3-8-7c-1-5 2-9 8-13Zm0 20V7m-7 5 7 4 7-4"/>',
  save: '<path d="M5 3h14v17l-7-4-7 4V3Zm4 7 2 2 4-4"/>',
  exit: '<path d="M10 4H4v16h6m0-8h10m-4-4 4 4-4 4"/>',
  screen: '<path d="M3 4h18v13H3zM8 21h8m-4-4v4"/>',
  phone: '<path d="M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm4 17h2"/>',
  rest: '<path d="M2 15h20c0 4-3 6-10 6S2 19 2 15ZM12 3c4 4 4 7 0 8-4-1-4-4 0-8ZM6 10l2 2m10-2-2 2"/>',
};

export function folioIcon(name: keyof typeof GLYPHS): string {
  return `<svg class="folio-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name]}</svg>`;
}

export const LANDMARK_ICONS = { hub: 'town', witch: 'glade', lich: 'ruins', dragon: 'peak' } as const;

export const FOLIO_ASTROLABE = `<svg class="folio-astrolabe" viewBox="0 0 116 116" aria-hidden="true">
  <circle cx="58" cy="58" r="54" fill="#203f65" stroke="#b8893b" stroke-width="2"/>
  <circle cx="58" cy="58" r="47" fill="none" stroke="#e3a942" stroke-width="2"/>
  <circle cx="58" cy="58" r="40" fill="none" stroke="#f5d390" stroke-width="3" stroke-dasharray="1 5.3"/>
  <circle cx="58" cy="58" r="31" fill="#336775" stroke="#f5d390"/>
  <path d="M58 13v90M13 58h90m-77-32 64 64m0-64L26 90" stroke="#b4b8a2" opacity=".72"/>
  <ellipse cx="58" cy="58" rx="19" ry="36" transform="rotate(36 58 58)" fill="none" stroke="#ffe0a4" stroke-width="3"/>
  <path d="m58 33 6 19 19 6-19 6-6 19-6-19-19-6 19-6Z" fill="#f6c56f" stroke="#493f3a" stroke-width="2"/>
  <circle cx="58" cy="58" r="5" fill="#fff0bd"/>
</svg>`;

const PORTRAITS: Record<string, string> = {
  aurelius: '<path fill="#40547d" d="M12 52 22 29 33 30 42 51 32 54 21 52ZM19 27 28 5l5 13 11 9-17 4Z"/><path fill="#e5ac65" d="m18 28 19-6 6 4-23 7Z"/><path fill="#fbefd0" d="m21 37 5 3 8-3 2 8-7 12-9-10Z"/><path stroke="#e7b85b" d="M28 15v8m-4-4h8"/>',
  blacksmith: '<path fill="#78464b" d="m9 53 13-24 14 3 9 20-15 4Z"/><path fill="#e2ac6b" d="m25 42 10 1 5 13-19 2Z"/><path fill="#724537" d="m19 27 4-9 11 1 6 12-5 2-1-7-7-2-4 8Z"/><path fill="#724537" d="m21 36 6 4 9-3 2 8-8 8-10-7Z"/>',
  herbalist: '<path fill="#325b59" d="M13 53 17 27 28 14l11 6 8 33-19 5Z"/><path fill="#7da271" d="m13 34 4-13 12-10 13 12 2 15-8-10-9-4-8 12Z"/><path fill="#bd815a" d="m17 40 5 7 11 4 6-11v13l-14 3Z"/><path stroke="#f4d588" d="m39 38 4-5m-2 2 3 1m-3 0v5"/>',
  scout: '<path fill="#427c76" d="m10 53 11-26 19 2 7 23-19 6Z"/><path fill="#b97948" d="M18 30v-8l8-9 12 5 2 13-7-6-9 1-3 8Z"/><path fill="#c5d58f" d="m36 18 2-8 8-5-2 11-4 4Z"/><path fill="#d69350" d="m20 44 18 1-5 12-12-1Z"/>',
};

export function folioPortrait(role: string): string {
  const costume = PORTRAITS[role];
  if (!costume) return folioIcon('star');
  // Hands and faces use the same warm ink palette as the illustrated toybox world.
  return `<svg class="folio-portrait" viewBox="0 0 56 58" aria-hidden="true" stroke="#283c47" stroke-width="1.2" stroke-linejoin="round">
    <path fill="#e1aa79" d="m20 25 8-5 9 5v16l-8 6-9-6Z"/>
    ${costume}
    <path fill="#e1aa79" d="m22 31 5-4 9 1v9l-7 5-7-4Z"/>
    <path fill="none" stroke-linecap="round" d="M24 33h2m6 0h2m-6 5 3-1"/>
  </svg>`;
}

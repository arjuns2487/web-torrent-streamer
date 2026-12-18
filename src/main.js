import JASSUB from 'jassub';

const STREAM_SERVER =
  import.meta.env.VITE_STREAM_SERVER !== undefined
    ? import.meta.env.VITE_STREAM_SERVER
    : `${window.location.protocol}//${window.location.hostname}:3001`;

const HISTORY_STORAGE_KEY = 'torrstream_history_v1';
const SETTINGS_STORAGE_KEY = 'torrstream_settings_v8';

const PROVIDER_CATALOG = [
  { key: 'apibay', label: 'apibay', hint: 'Magnet' },
  { key: 'yts', label: 'yts', hint: 'Poster + IMDb' },
  { key: 'nyaa', label: 'nyaa', hint: 'RSS Magnet' },
  { key: 'subsplease', label: 'subsplease', hint: 'Anime Magnet' },
  { key: 'internet-archive', label: 'internet-archive', hint: 'Direct Link' },
];

const appRoot = document.getElementById('app') || document.body;
const statusEl = document.getElementById('status');
const subOverlay = document.getElementById('sub-overlay');
const stageEl = document.getElementById('stage');

function loadSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
    const enabledProviders =
      Array.isArray(parsed.enabledProviders) && parsed.enabledProviders.length
        ? parsed.enabledProviders.filter((k) => PROVIDER_CATALOG.some((p) => p.key === k))
        : ['apibay', 'yts', 'nyaa', 'subsplease', 'internet-archive'];
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      enableGlow: parsed.enableGlow !== false,
      offlineMode: Boolean(parsed.offlineMode),
      allowedExtensions:
        Array.isArray(parsed.allowedExtensions) && parsed.allowedExtensions.length
          ? parsed.allowedExtensions
          : ['.mkv', '.mp4', '.webm', '.avi', '.mov', '.m4v', '.srt', '.ass', '.vtt'],
      enabledProviders: enabledProviders.length ? enabledProviders : ['apibay'],
      useCustomTorrentDir: Boolean(parsed.useCustomTorrentDir),
      customTorrentDir: String(parsed.customTorrentDir || ''),
      useCustomLinkDir: Boolean(parsed.useCustomLinkDir),
      customLinkDir: String(parsed.customLinkDir || ''),
      quotaWarnGb: Math.max(0, Number(parsed.quotaWarnGb ?? 50) || 0),
      defaultSpeed: ['0.75', '1', '1.25', '1.5', '2'].includes(String(parsed.defaultSpeed))
        ? String(parsed.defaultSpeed)
        : '1',
      defaultSort: ['seeders', 'size', 'rating', 'date'].includes(String(parsed.defaultSort))
        ? String(parsed.defaultSort)
        : 'seeders',
      defaultQuality: ['all', '2160', '1080', '720'].includes(String(parsed.defaultQuality))
        ? String(parsed.defaultQuality)
        : 'all',
      autoSelectFirstSub: parsed.autoSelectFirstSub !== false,
      autoNextEpisode: Boolean(parsed.autoNextEpisode),
      subFontSize: Math.max(14, Math.min(44, Number(parsed.subFontSize || 22) || 22)),
      subColor: String(parsed.subColor || '#ffffff'),
      subShadow: parsed.subShadow !== false,
      subOffset: Number.isFinite(Number(parsed.subOffset)) ? Number(parsed.subOffset) : 0,
    };
  } catch {
    return {
      theme: 'dark',
      enableGlow: true,
      offlineMode: false,
      allowedExtensions: ['.mkv', '.mp4', '.webm', '.avi', '.mov', '.m4v', '.srt', '.ass', '.vtt'],
      enabledProviders: ['apibay', 'yts', 'nyaa', 'subsplease', 'internet-archive'],
      useCustomTorrentDir: false,
      customTorrentDir: '',
      useCustomLinkDir: false,
      customLinkDir: '',
      quotaWarnGb: 50,
      defaultSpeed: '1',
      defaultSort: 'seeders',
      defaultQuality: 'all',
      autoSelectFirstSub: true,
      autoNextEpisode: false,
      subFontSize: 22,
      subColor: '#ffffff',
      subShadow: true,
      subOffset: 0,
    };
  }
}

function saveSettings(cfg) {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(cfg));
  } catch {}
}

let appSettings = loadSettings();

const THEMES = {
  dark: {
    bg: '#05070A',
    headerBg: '#0B2A30',
    cardBg: '#0B2A30',
    surfaceBg: '#05070A',
    border: 'rgba(1, 229, 239, 0.20)',
    borderMuted: 'rgba(1, 229, 239, 0.15)',
    accent: '#A5FB48',
    accentText: '#05070A',
    accentNeon: '#01E5EF',
    badgeNeon: '#CCFF00',
    text: '#FFFFFF',
    muted: '#8FA3A8',
    glowAccent: '0 0 14px rgba(165, 251, 72, 0.40)',
    glowCyan: '0 0 14px rgba(1, 229, 239, 0.35)',
    barFill: '#01E5EF',
  },
  light: {
    bg: '#eef2ff',
    headerBg: '#dbeafe',
    cardBg: '#ffffff',
    surfaceBg: '#f1f5f9',
    border: '#3730a3',
    borderMuted: '#94a3b8',
    accent: '#4338ca',
    accentText: '#FFFFFF',
    accentNeon: '#0369a1',
    badgeNeon: '#be185d',
    text: '#0f172a',
    muted: '#334155',
    glowAccent: 'none',
    glowCyan: 'none',
    barFill: '#0284c7',
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';
function createIcon(paths, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'square');
  svg.setAttribute('stroke-linejoin', 'miter');
  svg.style.pointerEvents = 'none';
  for (const d of paths) {
    const el = document.createElementNS(SVG_NS, d.tag || 'path');
    for (const [k, v] of Object.entries(d.attrs || {})) {
      el.setAttribute(k, String(v));
    }
    svg.appendChild(el);
  }
  return svg;
}

// Animated Eye-Slash SVG matching components/ui/eye-toggle-icon.tsx
function createEyeToggleSvg(hidden, duration = 300) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.style.pointerEvents = 'none';
  svg.style.transition = `opacity ${duration}ms ease-in-out`;

  const outline = document.createElementNS(SVG_NS, 'path');
  outline.setAttribute(
    'd',
    'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0'
  );
  outline.style.opacity = hidden ? '0.6' : '1';
  outline.style.transition = `opacity ${duration}ms ease-in-out`;

  const pupil = document.createElementNS(SVG_NS, 'circle');
  pupil.setAttribute('cx', '12');
  pupil.setAttribute('cy', '12');
  pupil.setAttribute('r', '3');
  pupil.style.transformOrigin = 'center';
  pupil.style.opacity = hidden ? '0.6' : '1';
  pupil.style.transform = hidden ? 'scale(0.75)' : 'scale(1)';
  pupil.style.transition = `all ${duration}ms ease-in-out`;

  const slash = document.createElementNS(SVG_NS, 'line');
  slash.setAttribute('x1', '2');
  slash.setAttribute('y1', '2');
  slash.setAttribute('x2', '22');
  slash.setAttribute('y2', '22');
  slash.setAttribute('stroke-dasharray', '30');
  slash.setAttribute('stroke-dashoffset', hidden ? '0' : '30');
  slash.style.transition = `stroke-dashoffset ${duration}ms ease-in-out`;

  svg.append(outline, pupil, slash);
  return {
    svg,
    setHidden(isHidden) {
      outline.style.opacity = isHidden ? '0.6' : '1';
      pupil.style.opacity = isHidden ? '0.6' : '1';
      pupil.style.transform = isHidden ? 'scale(0.75)' : 'scale(1)';
      slash.setAttribute('stroke-dashoffset', isHidden ? '0' : '30');
    },
  };
}

const ICONS = {
  infoCircle: () =>
    createIcon([
      { tag: 'circle', attrs: { cx: 12, cy: 12, r: 10 } },
      { tag: 'line', attrs: { x1: 12, y1: 16, x2: 12, y2: 12 } },
      { tag: 'line', attrs: { x1: 12, y1: 8, x2: 12.01, y2: 8 } },
    ]),
  settings: () =>
    createIcon([
      { tag: 'circle', attrs: { cx: 12, cy: 12, r: 3 } },
      {
        tag: 'path',
        attrs: {
          d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
        },
      },
    ]),
  play: () => createIcon([{ tag: 'polygon', attrs: { points: '6 4 20 12 6 20 6 4' } }]),
  pause: () =>
    createIcon([
      { tag: 'rect', attrs: { x: 5, y: 4, width: 5, height: 16 } },
      { tag: 'rect', attrs: { x: 14, y: 4, width: 5, height: 16 } },
    ]),
  back10: () =>
    createIcon([
      { tag: 'polyline', attrs: { points: '11 17 6 12 11 7' } },
      { tag: 'polyline', attrs: { points: '18 17 13 12 18 7' } },
    ]),
  fwd10: () =>
    createIcon([
      { tag: 'polyline', attrs: { points: '6 17 11 12 6 7' } },
      { tag: 'polyline', attrs: { points: '13 17 18 12 13 7' } },
    ]),
  episodes: () =>
    createIcon([
      { tag: 'rect', attrs: { x: 3, y: 5, width: 4, height: 4 } },
      { tag: 'line', attrs: { x1: 10, y1: 7, x2: 21, y2: 7 } },
      { tag: 'rect', attrs: { x: 3, y: 11, width: 4, height: 4 } },
      { tag: 'line', attrs: { x1: 10, y1: 13, x2: 21, y2: 13 } },
      { tag: 'rect', attrs: { x: 3, y: 17, width: 4, height: 4 } },
      { tag: 'line', attrs: { x1: 10, y1: 19, x2: 21, y2: 19 } },
    ]),
  cc: () =>
    createIcon([
      { tag: 'rect', attrs: { x: 2, y: 5, width: 20, height: 14, rx: 0 } },
      { tag: 'path', attrs: { d: 'M10 10.5a2 2 0 1 0 0 3' } },
      { tag: 'path', attrs: { d: 'M17 10.5a2 2 0 1 0 0 3' } },
    ]),
  fullscreen: () =>
    createIcon([
      { tag: 'polyline', attrs: { points: '15 3 21 3 21 9' } },
      { tag: 'polyline', attrs: { points: '9 21 3 21 3 15' } },
      { tag: 'line', attrs: { x1: 21, y1: 3, x2: 14, y2: 10 } },
      { tag: 'line', attrs: { x1: 3, y1: 21, x2: 10, y2: 14 } },
    ]),
};

appRoot.style.cssText = 'display:flex;flex-direction:column;min-height:100vh;';

// --- HEADER ---
const siteHeader = document.createElement('header');
siteHeader.style.cssText =
  'position:sticky;top:0;z-index:50;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:12px 20px;';

const brandWrap = document.createElement('div');
brandWrap.style.cssText = 'display:flex;align-items:center;gap:10px;';

const brandIconBox = document.createElement('div');
brandIconBox.style.cssText =
  'display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;background:#A5FB48;color:#05070A;font-weight:900;';
brandIconBox.appendChild(ICONS.play());

const brandTitle = document.createElement('div');
brandTitle.className = 'pixel-heading';
brandTitle.textContent = 'TORRSTREAM';
brandTitle.style.cssText = 'font-size:16px;color:#FFFFFF;';
brandWrap.append(brandIconBox, brandTitle);

const headerRight = document.createElement('div');
headerRight.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

const quotaWarnBadge = document.createElement('span');
quotaWarnBadge.style.cssText =
  'display:none;padding:5px 10px;font-size:12px;font-weight:800;background:#CCFF00;color:#05070A;';
quotaWarnBadge.textContent = 'QUOTA ALERT';

// Offline Mode Toggle Button (with animated EyeToggleIcon)
const offlineToggleBtn = document.createElement('button');
offlineToggleBtn.type = 'button';
offlineToggleBtn.style.cssText =
  'display:inline-flex;align-items:center;gap:8px;padding:7px 12px;font-size:13px;font-weight:800;cursor:pointer;';
const eyeAnim = createEyeToggleSvg(appSettings.offlineMode, 300);
const offlineBtnLabel = document.createElement('span');
offlineBtnLabel.textContent = appSettings.offlineMode ? 'OFFLINE: ON' : 'OFFLINE MODE';
offlineToggleBtn.append(eyeAnim.svg, offlineBtnLabel);

const storageBadgeEl = document.createElement('button');
storageBadgeEl.type = 'button';
storageBadgeEl.style.cssText = 'padding:7px 12px;font-size:14px;font-weight:700;cursor:pointer;';
storageBadgeEl.title = 'Open Disk File Manager';
storageBadgeEl.textContent = 'DISK: 0 B';

const topIconBtnStyle = (btn, title) => {
  btn.type = 'button';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.style.cssText =
    'display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;cursor:pointer;';
};

const infoCircleBtn = document.createElement('button');
topIconBtnStyle(infoCircleBtn, 'Guide & Shortcuts');
infoCircleBtn.appendChild(ICONS.infoCircle());

const settingsBtn = document.createElement('button');
topIconBtnStyle(settingsBtn, 'Settings & Customization');
settingsBtn.appendChild(ICONS.settings());

headerRight.append(
  quotaWarnBadge,
  offlineToggleBtn,
  storageBadgeEl,
  infoCircleBtn,
  settingsBtn
);
siteHeader.append(brandWrap, headerRight);
appRoot.insertBefore(siteHeader, appRoot.firstChild);

// --- BEAUTIFIED SYSTEM GUIDE & KEYMAP MODAL ---
function buildKeycapRow(keys, action, detail) {
  const row = document.createElement('div');
  row.style.cssText =
    'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 10px;background:#05070A;border:1px solid rgba(1,229,239,0.16);flex-wrap:wrap;';
  const left = document.createElement('div');
  left.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;';
  for (const k of keys) {
    const kbd = document.createElement('kbd');
    kbd.textContent = k;
    kbd.style.cssText =
      'padding:3px 8px;font-size:12px;font-weight:800;background:#0B2A30;color:#01E5EF;border:1px solid rgba(1,229,239,0.35);font-family:monospace;';
    left.appendChild(kbd);
  }
  const right = document.createElement('div');
  right.style.cssText = 'flex:1;min-width:190px;text-align:right;font-size:13px;';
  right.innerHTML = `<strong style="color:#FFFFFF;">${action}</strong> <span style="color:#8FA3A8;">— ${detail}</span>`;
  row.append(left, right);
  return row;
}

const infoModalBackdrop = document.createElement('div');
infoModalBackdrop.style.cssText =
  'position:fixed;inset:0;background:rgba(5,7,10,0.88);z-index:95;display:none;align-items:center;justify-content:center;padding:16px;';
const infoModalCard = document.createElement('div');
infoModalCard.style.cssText =
  'width:100%;max-width:740px;max-height:88vh;overflow-y:auto;padding:20px;display:flex;flex-direction:column;gap:14px;';
const infoModalHeader = document.createElement('div');
infoModalHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
const infoModalTitle = document.createElement('div');
infoModalTitle.className = 'pixel-heading';
infoModalTitle.textContent = 'TORRSTREAM GUIDE & KEYMAP';
infoModalTitle.style.cssText = 'font-size:13px;color:#01E5EF;';
const closeInfoBtn = document.createElement('button');
closeInfoBtn.type = 'button';
closeInfoBtn.textContent = 'CLOSE';
closeInfoBtn.style.cssText =
  'padding:6px 12px;cursor:pointer;background:#CCFF00;color:#05070A;border:none;font-weight:800;font-size:13px;';
infoModalHeader.append(infoModalTitle, closeInfoBtn);

const guideSection = (heading, rows) => {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
  const h = document.createElement('div');
  h.textContent = heading;
  h.style.cssText = 'font-size:12px;font-weight:800;color:#A5FB48;letter-spacing:0.06em;';
  wrap.appendChild(h);
  for (const r of rows) wrap.appendChild(buildKeycapRow(...r));
  return wrap;
};

const guideContent = document.createElement('div');
guideContent.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
guideContent.append(
  guideSection('PLAYER SHORTCUTS (ACTIVE WHEN NOT TYPING)', [
    [['Space'], 'Play / Pause', 'Toggles active video playback and auto-hides controls'],
    [['←'], 'Seek -10s', 'Rewinds stream via seamless dual-video buffer swap'],
    [['→'], 'Seek +10s', 'Skips forward and clears stale subtitle cues'],
    [['F'], 'Fullscreen', 'Borderless stage mode with glow and borders removed'],
    [['Drag & Drop'], 'Subtitles', 'Drop .srt, .ass, .ssa, or .vtt directly onto stage'],
  ]),
  guideSection('STUDIO EDITOR SHORTCUTS (WHILE EDIT MODAL IS OPEN)', [
    [['Space'], 'Preview Play/Pause', 'Controls canvas compositor playback'],
    [['I'], 'Set IN Point', 'Locks clip start at current playhead'],
    [['O'], 'Set OUT Point', 'Locks clip end at current playhead'],
    [['←'], 'Step -1 Frame', 'Moves 1/30s backward for frame-accurate trims'],
    [['→'], 'Step +1 Frame', 'Moves 1/30s forward for frame-accurate trims'],
    [['Ctrl', 'Z'], 'Undo Edit', 'Reverts grade, fade, aspect, or IN/OUT change'],
    [['Ctrl', 'Y'], 'Redo Edit', 'Re-applies undone editor state'],
  ]),
  guideSection('OFFLINE MODE, SEARCH & STORAGE', [
    [['Offline Toggle'], 'Local Library', 'Shows Offline Torrents & Inspect Downloads; player opens only on PLAY'],
    [['IMDb ID'], 'Direct Lookup', 'Paste tt0903747 to resolve title, poster & metadata across sources'],
    [['Sub Priority'], 'Auto-Default Subs', 'External subtitle files download first; track #1 auto-activates'],
    [['Folders'], 'Separate Paths', 'Torrents & Links default to ./torrents-data or override in Settings'],
  ])
);

infoModalCard.append(infoModalHeader, guideContent);
infoModalBackdrop.appendChild(infoModalCard);
appRoot.appendChild(infoModalBackdrop);

infoCircleBtn.addEventListener('click', () => {
  infoModalBackdrop.style.display = 'flex';
});
closeInfoBtn.addEventListener('click', () => {
  infoModalBackdrop.style.display = 'none';
});
infoModalBackdrop.addEventListener('click', (e) => {
  if (e.target === infoModalBackdrop) infoModalBackdrop.style.display = 'none';
});

// --- EXPANDED SETTINGS & CUSTOMIZATION MODAL ---
const settingsBackdrop = document.createElement('div');
settingsBackdrop.style.cssText =
  'position:fixed;inset:0;background:rgba(5,7,10,0.88);z-index:95;display:none;align-items:center;justify-content:center;padding:16px;';
const settingsCard = document.createElement('div');
settingsCard.style.cssText =
  'width:100%;max-width:640px;max-height:88vh;overflow-y:auto;padding:20px;display:flex;flex-direction:column;gap:14px;';
const settingsHeader = document.createElement('div');
settingsHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;';
const settingsTitle = document.createElement('div');
settingsTitle.className = 'pixel-heading';
settingsTitle.textContent = 'SETTINGS & CUSTOMIZATION';
settingsTitle.style.cssText = 'font-size:13px;color:#01E5EF;';
const closeSettingsBtn = document.createElement('button');
closeSettingsBtn.type = 'button';
closeSettingsBtn.textContent = 'CLOSE';
closeSettingsBtn.style.cssText =
  'padding:6px 12px;cursor:pointer;background:#CCFF00;color:#05070A;border:none;font-weight:800;font-size:13px;';
settingsHeader.append(settingsTitle, closeSettingsBtn);

const makeSettingsSection = (titleText) => {
  const sec = document.createElement('div');
  sec.style.cssText =
    'padding:14px;border:1px solid rgba(1,229,239,0.16);display:flex;flex-direction:column;gap:10px;';
  const h = document.createElement('div');
  h.textContent = titleText;
  h.style.cssText = 'font-size:12px;font-weight:800;color:#01E5EF;letter-spacing:0.06em;';
  sec.appendChild(h);
  return { sec, h };
};

const { sec: dlSection } = makeSettingsSection('STORAGE // FOLDERS, QUOTA & FILE TYPES');

const torrentDirToggleRow = document.createElement('label');
torrentDirToggleRow.style.cssText =
  'display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;cursor:pointer;';
const torrentDirCheckbox = document.createElement('input');
torrentDirCheckbox.type = 'checkbox';
torrentDirCheckbox.checked = Boolean(appSettings.useCustomTorrentDir);
torrentDirToggleRow.append(
  torrentDirCheckbox,
  document.createTextNode('Custom Torrent Folder (default: ./torrents-data)')
);
const torrentDirInput = document.createElement('input');
torrentDirInput.type = 'text';
torrentDirInput.placeholder = 'e.g. D:\\TorrStream\\Torrents';
torrentDirInput.value = appSettings.customTorrentDir || '';
torrentDirInput.disabled = !torrentDirCheckbox.checked;
torrentDirCheckbox.addEventListener('change', () => {
  torrentDirInput.disabled = !torrentDirCheckbox.checked;
});

const linkDirToggleRow = document.createElement('label');
linkDirToggleRow.style.cssText =
  'display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;cursor:pointer;';
const linkDirCheckbox = document.createElement('input');
linkDirCheckbox.type = 'checkbox';
linkDirCheckbox.checked = Boolean(appSettings.useCustomLinkDir);
linkDirToggleRow.append(
  linkDirCheckbox,
  document.createTextNode('Custom Link Folder (default: ./torrents-data)')
);
const linkDirInput = document.createElement('input');
linkDirInput.type = 'text';
linkDirInput.placeholder = 'e.g. D:\\TorrStream\\Links';
linkDirInput.value = appSettings.customLinkDir || '';
linkDirInput.disabled = !linkDirCheckbox.checked;
linkDirCheckbox.addEventListener('change', () => {
  linkDirInput.disabled = !linkDirCheckbox.checked;
});

const quotaRow = document.createElement('div');
quotaRow.style.cssText =
  'display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;';
const quotaLabel = document.createElement('span');
quotaLabel.textContent = 'Disk Quota Warning (GB, 0 = off):';
const quotaInput = document.createElement('input');
quotaInput.type = 'number';
quotaInput.min = '0';
quotaInput.max = '10000';
quotaInput.value = String(appSettings.quotaWarnGb);
quotaInput.style.width = '100px';
quotaRow.append(quotaLabel, quotaInput);

const PRESET_EXTS = ['.mkv', '.mp4', '.webm', '.avi', '.mov', '.srt', '.ass', '.vtt'];
const extCheckboxes = new Map();
const extGrid = document.createElement('div');
extGrid.style.cssText = 'display:grid;grid-template-columns:repeat(4,minmax(70px,1fr));gap:8px;';
for (const ext of PRESET_EXTS) {
  const lbl = document.createElement('label');
  lbl.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:14px;cursor:pointer;';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = appSettings.allowedExtensions.includes(ext);
  extCheckboxes.set(ext, cb);
  lbl.append(cb, document.createTextNode(ext));
  extGrid.appendChild(lbl);
}
const customExtInput = document.createElement('input');
customExtInput.type = 'text';
customExtInput.placeholder = 'Extra extensions (e.g. .m4v, .sub)';
const extraExts = appSettings.allowedExtensions.filter((e) => !PRESET_EXTS.includes(e));
if (extraExts.length) customExtInput.value = extraExts.join(', ');

dlSection.append(
  torrentDirToggleRow,
  torrentDirInput,
  linkDirToggleRow,
  linkDirInput,
  quotaRow,
  extGrid,
  customExtInput
);

const { sec: pbSection } = makeSettingsSection('PLAYBACK & SUBTITLES // DEFAULTS');

const makeToggleRow = (labelText, checked) => {
  const lbl = document.createElement('label');
  lbl.style.cssText =
    'display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;cursor:pointer;';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = Boolean(checked);
  lbl.append(cb, document.createTextNode(labelText));
  return { lbl, cb };
};

const { lbl: autoSubLbl, cb: autoSubCb } = makeToggleRow(
  'Auto-select first available subtitle track on playback',
  appSettings.autoSelectFirstSub
);
const { lbl: autoNextLbl, cb: autoNextCb } = makeToggleRow(
  'Auto-play next episode when current file finishes',
  appSettings.autoNextEpisode
);

const pbSelectGrid = document.createElement('div');
pbSelectGrid.style.cssText = 'display:grid;grid-template-columns:repeat(3,minmax(120px,1fr));gap:8px;';

const makeLabeledSelect = (label, options, value) => {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:13px;';
  const l = document.createElement('span');
  l.textContent = label;
  l.style.color = '#8FA3A8';
  const sel = document.createElement('select');
  for (const [v, t] of options) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = t;
    if (v === value) o.selected = true;
    sel.appendChild(o);
  }
  wrap.append(l, sel);
  return { wrap, sel };
};

const { wrap: defSpeedWrap, sel: defSpeedSel } = makeLabeledSelect(
  'Default Speed',
  [
    ['0.75', '0.75x'],
    ['1', '1.0x'],
    ['1.25', '1.25x'],
    ['1.5', '1.5x'],
    ['2', '2.0x'],
  ],
  appSettings.defaultSpeed
);
const { wrap: defSortWrap, sel: defSortSel } = makeLabeledSelect(
  'Default Sort',
  [
    ['seeders', 'Seeders'],
    ['size', 'Size'],
    ['rating', 'Rating'],
    ['date', 'Newest'],
  ],
  appSettings.defaultSort
);
const { wrap: defQualWrap, sel: defQualSel } = makeLabeledSelect(
  'Default Quality',
  [
    ['all', 'All'],
    ['2160', '4K / 2160p'],
    ['1080', '1080p'],
    ['720', '720p'],
  ],
  appSettings.defaultQuality
);
pbSelectGrid.append(defSpeedWrap, defSortWrap, defQualWrap);

const subSizeRow = document.createElement('div');
subSizeRow.style.cssText =
  'display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;';
const subSizeLabel = document.createElement('span');
subSizeLabel.textContent = 'Subtitle Font Size (px):';
const subSizeInput = document.createElement('input');
subSizeInput.type = 'number';
subSizeInput.min = '14';
subSizeInput.max = '44';
subSizeInput.value = String(appSettings.subFontSize);
subSizeInput.style.width = '100px';
subSizeRow.append(subSizeLabel, subSizeInput);

pbSection.append(autoSubLbl, autoNextLbl, pbSelectGrid, subSizeRow);

const { sec: uiSection } = makeSettingsSection('THEME & SURFACE // CONTRAST & GLOW');
const { lbl: glowLbl, cb: glowCb } = makeToggleRow(
  'Enable neon glow on primary CTAs & focused controls (off in fullscreen)',
  appSettings.enableGlow
);
const themeBtnRow = document.createElement('div');
themeBtnRow.style.cssText = 'display:flex;gap:8px;';
const darkModeBtn = document.createElement('button');
darkModeBtn.type = 'button';
darkModeBtn.textContent = 'NEON DARK (#05070A)';
darkModeBtn.style.cssText = 'flex:1;padding:10px 12px;font-size:14px;font-weight:700;cursor:pointer;';
const lightModeBtn = document.createElement('button');
lightModeBtn.type = 'button';
lightModeBtn.textContent = 'LIGHT MODE';
lightModeBtn.style.cssText = 'flex:1;padding:10px 12px;font-size:14px;font-weight:700;cursor:pointer;';
themeBtnRow.append(darkModeBtn, lightModeBtn);

const applyDlFilterBtn = document.createElement('button');
applyDlFilterBtn.type = 'button';
applyDlFilterBtn.textContent = 'SAVE ALL SETTINGS';
applyDlFilterBtn.style.cssText =
  'padding:10px 16px;font-size:14px;font-weight:800;cursor:pointer;align-self:flex-start;';

uiSection.append(glowLbl, themeBtnRow, applyDlFilterBtn);

settingsCard.append(settingsHeader, dlSection, pbSection, uiSection);
settingsBackdrop.appendChild(settingsCard);
appRoot.appendChild(settingsBackdrop);

settingsBtn.addEventListener('click', () => {
  settingsBackdrop.style.display = 'flex';
});
closeSettingsBtn.addEventListener('click', () => {
  settingsBackdrop.style.display = 'none';
});
settingsBackdrop.addEventListener('click', (e) => {
  if (e.target === settingsBackdrop) settingsBackdrop.style.display = 'none';
});

// --- MAIN CONTAINER ---
const mainContainer = document.createElement('main');
mainContainer.style.cssText = 'flex:1;width:100%;max-width:1180px;margin:0 auto;padding:16px;';

if (stageEl) mainContainer.appendChild(stageEl);
if (statusEl) {
  statusEl.style.cssText =
    'margin-top:10px;padding:10px 14px;border-width:1px;border-style:solid;font-size:15px;';
  mainContainer.appendChild(statusEl);
}
appRoot.appendChild(mainContainer);

// --- DUAL-VIDEO SEAMLESS STAGE ---
if (stageEl) {
  stageEl.style.cssText =
    'position:relative;background-color:#05070A;border-width:1px;border-style:solid;overflow:hidden;aspect-ratio:16 / 9;';
  stageEl.addEventListener('dragover', (e) => e.preventDefault());
  stageEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      /\.(ass|ssa|srt|vtt)$/i.test(f.name)
    );
    if (files.length) {
      ingestSubtitleFiles(files);
      setStatusText(`Loaded subtitle: ${files[0].name}`);
    }
  });
}

const videoA = document.createElement('video');
const videoB = document.createElement('video');
for (const v of [videoA, videoB]) {
  v.controls = false;
  v.playsInline = true;
  v.preload = 'auto';
  v.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none;opacity:0;z-index:5;';
  if (stageEl) stageEl.appendChild(v);
}

let activeVideo = videoA;
let standbyVideo = videoB;

function positionSubtitleOverlay() {
  if (!subOverlay) return;
  const isFull = document.fullscreenElement === stageEl;
  subOverlay.style.setProperty('position', 'absolute', 'important');
  subOverlay.style.setProperty('left', '50%', 'important');
  subOverlay.style.setProperty('right', 'auto', 'important');
  subOverlay.style.setProperty('top', 'auto', 'important');
  subOverlay.style.setProperty('bottom', isFull ? '96px' : '84px', 'important');
  subOverlay.style.setProperty('height', 'auto', 'important');
  subOverlay.style.setProperty('min-height', '0', 'important');
  subOverlay.style.setProperty('max-height', 'none', 'important');
  subOverlay.style.setProperty('transform', 'translateX(-50%)', 'important');
  subOverlay.style.setProperty('width', 'max-content', 'important');
  subOverlay.style.setProperty('max-width', '80%', 'important');
  subOverlay.style.setProperty('text-align', 'center', 'important');
  subOverlay.style.setProperty('pointer-events', 'none', 'important');
  subOverlay.style.setProperty('z-index', '20', 'important');
  subOverlay.style.setProperty('font-size', `${appSettings.subFontSize || 22}px`, 'important');
  subOverlay.style.setProperty('line-height', '1.3', 'important');
  subOverlay.style.setProperty('padding', '4px 12px', 'important');
}
positionSubtitleOverlay();

function syncFullscreenStageChrome() {
  if (!stageEl) return;
  const t = THEMES[appSettings.theme] || THEMES.dark;
  const isFull = document.fullscreenElement === stageEl;
  if (isFull) {
    stageEl.style.border = 'none';
    stageEl.style.boxShadow = 'none';
    stageEl.style.borderRadius = '0px';
  } else {
    stageEl.style.border = `1px solid ${t.border}`;
    stageEl.style.boxShadow =
      appSettings.enableGlow && appSettings.theme !== 'light' ? t.glowCyan : 'none';
  }
  positionSubtitleOverlay();
  resetControlsHideTimer();
}
document.addEventListener('fullscreenchange', syncFullscreenStageChrome);

const episodesDrawer = document.createElement('div');
episodesDrawer.style.cssText =
  'position:absolute;top:12px;right:12px;bottom:74px;width:320px;max-width:85%;background:rgba(11,42,48,0.96);border:1px solid rgba(1,229,239,0.35);padding:12px;z-index:40;pointer-events:auto;display:none;flex-direction:column;gap:6px;overflow-y:auto;';
episodesDrawer.addEventListener('click', (e) => e.stopPropagation());
const drawerHeader = document.createElement('div');
drawerHeader.className = 'pixel-heading';
drawerHeader.style.cssText = 'font-size:10px;color:#01E5EF;';
drawerHeader.textContent = 'EPISODES // FILES';
const drawerList = document.createElement('div');
drawerList.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
episodesDrawer.append(drawerHeader, drawerList);
if (stageEl) stageEl.appendChild(episodesDrawer);

const subPopover = document.createElement('div');
subPopover.style.cssText =
  'position:absolute;right:12px;bottom:74px;width:320px;max-width:88%;background:rgba(11,42,48,0.96);border:1px solid rgba(1,229,239,0.35);padding:12px;z-index:40;pointer-events:auto;display:none;flex-direction:column;gap:8px;font-size:14px;';
subPopover.addEventListener('click', (e) => e.stopPropagation());

const popInputStyle = (el) => {
  el.style.cssText =
    'width:100%;background:#05070A;color:#FFFFFF;border:1px solid rgba(1,229,239,0.25);padding:6px 8px;font-size:14px;';
};

const speedLabel = document.createElement('div');
speedLabel.textContent = 'PLAYBACK SPEED';
speedLabel.style.cssText = 'font-size:12px;color:#01E5EF;font-weight:700;';
const speedSelect = document.createElement('select');
popInputStyle(speedSelect);
for (const spd of ['0.75', '1', '1.25', '1.5', '2']) {
  const opt = document.createElement('option');
  opt.value = spd;
  opt.textContent = `${spd}x`;
  if (spd === appSettings.defaultSpeed) opt.selected = true;
  speedSelect.appendChild(opt);
}
speedSelect.addEventListener('change', () => {
  const rate = Number(speedSelect.value) || 1;
  videoA.playbackRate = rate;
  videoB.playbackRate = rate;
});

const audioTrackLabel = document.createElement('div');
audioTrackLabel.textContent = 'AUDIO TRACK';
audioTrackLabel.style.cssText = 'font-size:12px;color:#01E5EF;font-weight:700;';
const audioTrackSelect = document.createElement('select');
popInputStyle(audioTrackSelect);
const defaultAudioOpt = document.createElement('option');
defaultAudioOpt.value = '';
defaultAudioOpt.textContent = 'Default Audio';
audioTrackSelect.appendChild(defaultAudioOpt);

const subTrackLabel = document.createElement('div');
subTrackLabel.textContent = 'SUBTITLES';
subTrackLabel.style.cssText = 'font-size:12px;color:#01E5EF;font-weight:700;';
const subTrackSelect = document.createElement('select');
popInputStyle(subTrackSelect);

const popAddSubBtn = document.createElement('button');
popAddSubBtn.type = 'button';
popAddSubBtn.textContent = '+ ADD SUBTITLE';
popAddSubBtn.style.cssText =
  'background:#A5FB48;color:#05070A;border:none;padding:7px 10px;font-size:14px;font-weight:800;cursor:pointer;';

const multiSubInput = document.createElement('input');
multiSubInput.type = 'file';
multiSubInput.accept = '.ass,.ssa,.srt,.vtt';
multiSubInput.multiple = true;
multiSubInput.style.display = 'none';

const popOffsetRow = document.createElement('div');
popOffsetRow.style.cssText =
  'display:flex;align-items:center;justify-content:space-between;gap:8px;';
const popOffsetLabel = document.createElement('span');
popOffsetLabel.textContent = 'OFFSET (S):';
const offsetInput = document.createElement('input');
offsetInput.type = 'number';
offsetInput.step = '0.25';
offsetInput.min = '-30';
offsetInput.max = '30';
offsetInput.value = String(appSettings.subOffset || 0);
offsetInput.style.cssText =
  'width:82px;background:#05070A;color:#FFFFFF;border:1px solid rgba(1,229,239,0.25);padding:5px 8px;font-size:14px;';
popOffsetRow.append(popOffsetLabel, offsetInput);

const popStyleRow = document.createElement('div');
popStyleRow.style.cssText =
  'display:flex;align-items:center;justify-content:space-between;gap:8px;';
const colorWrap = document.createElement('label');
colorWrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
colorWrap.textContent = 'COLOR';
const colorInput = document.createElement('input');
colorInput.type = 'color';
colorInput.value = appSettings.subColor || '#ffffff';
colorInput.style.cssText =
  'width:28px;height:24px;border:1px solid #334155;background:transparent;cursor:pointer;';
colorWrap.appendChild(colorInput);
const shadowWrap = document.createElement('label');
shadowWrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;cursor:pointer;';
const shadowCheckbox = document.createElement('input');
shadowCheckbox.type = 'checkbox';
shadowCheckbox.checked = appSettings.subShadow !== false;
shadowWrap.append(shadowCheckbox, document.createTextNode('SHADOW'));
popStyleRow.append(colorWrap, shadowWrap);

subPopover.append(
  speedLabel,
  speedSelect,
  audioTrackLabel,
  audioTrackSelect,
  subTrackLabel,
  subTrackSelect,
  popAddSubBtn,
  multiSubInput,
  popOffsetRow,
  popStyleRow
);
if (stageEl) stageEl.appendChild(subPopover);

const playerBar = document.createElement('div');
playerBar.style.cssText =
  'position:absolute;left:0;right:0;bottom:0;z-index:35;pointer-events:auto;display:flex;flex-direction:column;gap:6px;padding:8px 12px;background:linear-gradient(transparent,rgba(5,7,10,0.95));transition:opacity 0.28s ease;opacity:1;';
playerBar.addEventListener('click', (e) => e.stopPropagation());

const seekSlider = document.createElement('input');
seekSlider.type = 'range';
seekSlider.className = 'pixel-slider';
seekSlider.min = '0';
seekSlider.max = '7200';
seekSlider.step = '1';
seekSlider.value = '0';
seekSlider.style.width = '100%';

const controlsRow = document.createElement('div');
controlsRow.style.cssText = 'display:flex;align-items:center;gap:8px;';

const iconBtnStyle = (btn, title) => {
  btn.type = 'button';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.style.cssText =
    'display:inline-flex;align-items:center;justify-content:center;background:#0B2A30;color:#01E5EF;border:1px solid rgba(1,229,239,0.30);padding:6px;cursor:pointer;pointer-events:auto;';
};

const barPlayBtn = document.createElement('button');
iconBtnStyle(barPlayBtn, 'Play / Pause (Space)');
barPlayBtn.appendChild(ICONS.play());

const back10Btn = document.createElement('button');
iconBtnStyle(back10Btn, 'Seek -10s (Left Arrow)');
back10Btn.appendChild(ICONS.back10());

const fwd10Btn = document.createElement('button');
iconBtnStyle(fwd10Btn, 'Seek +10s (Right Arrow)');
fwd10Btn.appendChild(ICONS.fwd10());

const timeLabel = document.createElement('span');
timeLabel.className = 'pixel-heading';
timeLabel.textContent = '00:00';
timeLabel.style.cssText = 'font-size:10px;color:#CCFF00;';

const rowSpacer = document.createElement('div');
rowSpacer.style.flex = '1';

const episodesBtn = document.createElement('button');
iconBtnStyle(episodesBtn, 'Episodes & Files');
episodesBtn.appendChild(ICONS.episodes());

const ccBtn = document.createElement('button');
iconBtnStyle(ccBtn, 'Audio, Speed & Subtitles');
ccBtn.appendChild(ICONS.cc());

const fullscreenBtn = document.createElement('button');
iconBtnStyle(fullscreenBtn, 'Fullscreen (F)');
fullscreenBtn.appendChild(ICONS.fullscreen());

controlsRow.append(
  barPlayBtn,
  back10Btn,
  fwd10Btn,
  timeLabel,
  rowSpacer,
  episodesBtn,
  ccBtn,
  fullscreenBtn
);
playerBar.append(seekSlider, controlsRow);
if (stageEl) stageEl.appendChild(playerBar);

// --- DEDICATED OFFLINE LIBRARY VIEW (2 SECTIONS: TORRENT + INSPECT; NO PLAYER UNTIL PLAY CLICKED) ---
const offlinePanel = document.createElement('div');
offlinePanel.style.cssText = 'display:none;flex-direction:column;gap:16px;';

const offlineBanner = document.createElement('div');
offlineBanner.style.cssText =
  'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:14px 18px;background:#0B2A30;border:1px solid rgba(1,229,239,0.25);';
const offlineBannerTitle = document.createElement('div');
offlineBannerTitle.innerHTML =
  '<div class="pixel-heading" style="font-size:12px;color:#A5FB48;">OFFLINE LIBRARY MODE</div><div style="font-size:14px;color:#8FA3A8;margin-top:4px;">Showing downloaded offline files only. Click PLAY on any item to launch the player.</div>';
const refreshOfflineBtn = document.createElement('button');
refreshOfflineBtn.type = 'button';
refreshOfflineBtn.textContent = 'REFRESH LIBRARY';
refreshOfflineBtn.style.cssText =
  'background:#01E5EF;color:#05070A;border:none;padding:8px 14px;font-size:13px;font-weight:800;cursor:pointer;';
offlineBanner.append(offlineBannerTitle, refreshOfflineBtn);

// Offline Section 1: Torrents Downloaded Offline
const offlineTorrentSection = document.createElement('div');
offlineTorrentSection.style.cssText =
  'padding:18px;background:#0B2A30;border:1px solid rgba(1,229,239,0.20);display:flex;flex-direction:column;gap:12px;';
const offlineTorrentHeading = document.createElement('div');
offlineTorrentHeading.className = 'pixel-heading';
offlineTorrentHeading.textContent = 'OFFLINE TORRENTS // DOWNLOADS & METADATA';
offlineTorrentHeading.style.cssText = 'font-size:12px;color:#01E5EF;';
const offlineTorrentGrid = document.createElement('div');
offlineTorrentGrid.style.cssText =
  'display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:14px;';
offlineTorrentSection.append(offlineTorrentHeading, offlineTorrentGrid);

// Offline Section 2: Inspect / Link Downloads
const offlineInspectSection = document.createElement('div');
offlineInspectSection.style.cssText =
  'padding:18px;background:#0B2A30;border:1px solid rgba(1,229,239,0.20);display:flex;flex-direction:column;gap:12px;';
const offlineInspectHeading = document.createElement('div');
offlineInspectHeading.className = 'pixel-heading';
offlineInspectHeading.textContent = 'OFFLINE INSPECT // DOWNLOADED MEDIA & AUDIO';
offlineInspectHeading.style.cssText = 'font-size:12px;color:#CCFF00;';
const offlineInspectGrid = document.createElement('div');
offlineInspectGrid.style.cssText =
  'display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px;';
offlineInspectSection.append(offlineInspectHeading, offlineInspectGrid);

offlinePanel.append(offlineBanner, offlineTorrentSection, offlineInspectSection);
mainContainer.appendChild(offlinePanel);

async function loadOfflineLibrary() {
  const t = THEMES[appSettings.theme] || THEMES.dark;
  offlineTorrentGrid.innerHTML = '<div style="font-size:14px;color:#8FA3A8;">Scanning offline torrents...</div>';
  offlineInspectGrid.innerHTML = '<div style="font-size:14px;color:#8FA3A8;">Scanning inspect downloads...</div>';

  try {
    const res = await fetch(`${STREAM_SERVER}/api/offline/library`);
    if (!res.ok) return;
    const data = await res.json();
    const torrents = Array.isArray(data.torrents) ? data.torrents : [];
    const inspect = Array.isArray(data.inspect) ? data.inspect : [];

    // Render Offline Torrents Section
    offlineTorrentGrid.innerHTML = '';
    if (!torrents.length) {
      offlineTorrentGrid.innerHTML =
        '<div style="font-size:14px;color:#8FA3A8;">No offline torrent files found on disk yet.</div>';
    } else {
      for (const item of torrents) {
        const card = document.createElement('div');
        card.style.cssText = `display:flex;flex-direction:column;gap:12px;background:${t.surfaceBg};color:${t.text};border:1px solid ${t.border};padding:14px;`;

        const top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:14px;align-items:flex-start;';

        if (item.image) {
          const poster = document.createElement('img');
          poster.src = item.image;
          poster.loading = 'lazy';
          poster.style.cssText =
            'width:100px;height:144px;object-fit:cover;flex-shrink:0;background:#05070A;border:1px solid rgba(1,229,239,0.25);';
          top.appendChild(poster);
        } else {
          const fallback = document.createElement('div');
          fallback.textContent = 'TORRENT';
          fallback.style.cssText =
            'width:100px;height:144px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#8FA3A8;background:#05070A;border:1px dashed rgba(1,229,239,0.25);flex-shrink:0;';
          top.appendChild(fallback);
        }

        const info = document.createElement('div');
        info.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;';

        const title = document.createElement('div');
        title.textContent = item.name || item.infoHash;
        title.style.cssText = 'font-size:16px;font-weight:700;line-height:1.35;word-break:break-word;';

        const metaBadge = document.createElement('div');
        metaBadge.textContent = [
          `${item.percent}% DOWNLOADED`,
          item.year ? String(item.year) : '',
          item.rating > 0 ? `★ ${item.rating}` : '',
          item.runtime > 0 ? `${item.runtime}m` : '',
          `${formatBytes(item.downloaded)} / ${formatBytes(item.totalLength)}`,
        ]
          .filter(Boolean)
          .join(' • ');
        metaBadge.style.cssText = 'font-size:13px;font-weight:700;color:#01E5EF;';

        info.append(title, metaBadge);

        if (Array.isArray(item.genres) && item.genres.length) {
          const genresEl = document.createElement('div');
          genresEl.textContent = item.genres.join(' · ');
          genresEl.style.cssText = 'font-size:12px;color:#CCFF00;font-weight:700;';
          info.appendChild(genresEl);
        }

        if (item.summary) {
          const sumEl = document.createElement('div');
          sumEl.textContent = item.summary.slice(0, 180) + (item.summary.length > 180 ? '...' : '');
          sumEl.style.cssText = 'font-size:13px;color:#8FA3A8;line-height:1.4;';
          info.appendChild(sumEl);
        }

        // Progress Bar
        const barTrack = document.createElement('div');
        barTrack.style.cssText =
          'width:100%;height:10px;background:#0B2A30;border:1px solid rgba(1,229,239,0.2);overflow:hidden;';
        const barFill = document.createElement('div');
        barFill.style.cssText = `width:${Math.min(100, item.percent)}%;height:100%;background:#A5FB48;`;
        barTrack.appendChild(barFill);
        info.appendChild(barTrack);

        top.appendChild(info);
        card.appendChild(top);

        // File list with PLAY buttons (player only opens on click)
        const filesBox = document.createElement('div');
        filesBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
        for (const f of item.files || []) {
          const fRow = document.createElement('div');
          fRow.style.cssText =
            'display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;background:#0B2A30;border:1px solid rgba(1,229,239,0.16);font-size:13px;';
          const fName = document.createElement('span');
          fName.textContent = `${f.name} (${f.percent}% • ${formatBytes(f.downloaded)})`;
          fName.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';

          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.textContent = f.available ? 'PLAY' : 'NOT ON DISK';
          playBtn.disabled = !f.available;
          playBtn.style.cssText = f.available
            ? 'background:#A5FB48;color:#05070A;border:none;padding:5px 12px;font-size:12px;font-weight:800;cursor:pointer;'
            : 'background:#05070A;color:#8FA3A8;border:1px solid #334155;padding:5px 10px;font-size:12px;cursor:not-allowed;';
          playBtn.addEventListener('click', () => {
            openPopupPlayer(
              f.name,
              `${STREAM_SERVER}/api/offline/torrent/${encodeURIComponent(item.infoHash)}/${f.index}/play`
            );
          });
          fRow.append(fName, playBtn);
          filesBox.appendChild(fRow);
        }
        card.appendChild(filesBox);
        offlineTorrentGrid.appendChild(card);
      }
    }

    // Render Offline Inspect Section
    offlineInspectGrid.innerHTML = '';
    if (!inspect.length) {
      offlineInspectGrid.innerHTML =
        '<div style="font-size:14px;color:#8FA3A8;">No offline inspect downloads found yet.</div>';
    } else {
      for (const job of inspect) {
        const card = document.createElement('div');
        card.style.cssText = `display:flex;flex-direction:column;justify-content:space-between;gap:10px;background:${t.surfaceBg};color:${t.text};border:1px solid ${t.border};padding:14px;`;

        const head = document.createElement('div');
        head.style.cssText = 'display:flex;gap:12px;align-items:flex-start;';
        if (job.thumbnail) {
          const thumb = document.createElement('img');
          thumb.src = job.thumbnail;
          thumb.loading = 'lazy';
          thumb.style.cssText =
            'width:96px;height:64px;object-fit:cover;flex-shrink:0;background:#05070A;border:1px solid rgba(1,229,239,0.2);';
          head.appendChild(thumb);
        }
        const metaCol = document.createElement('div');
        metaCol.style.cssText = 'flex:1;min-width:0;';
        const title = document.createElement('div');
        title.textContent = job.title || job.fileName;
        title.style.cssText = 'font-size:15px;font-weight:700;line-height:1.35;word-break:break-word;';
        const sub = document.createElement('div');
        sub.textContent = [
          job.kind.toUpperCase(),
          job.extractor || '',
          job.duration > 0 ? formatDurationClock(job.duration) : '',
          job.size > 0 ? formatBytes(job.size) : '',
        ]
          .filter(Boolean)
          .join(' • ');
        sub.style.cssText = 'font-size:13px;color:#8FA3A8;margin-top:4px;';
        metaCol.append(title, sub);
        head.appendChild(metaCol);

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;';
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.textContent = 'PLAY';
        playBtn.style.cssText =
          'background:#A5FB48;color:#05070A;border:none;padding:7px 14px;font-size:13px;font-weight:800;cursor:pointer;';
        playBtn.addEventListener('click', () => {
          openPopupPlayer(
            job.title || job.fileName,
            `${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}/play`
          );
        });

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = 'EDIT';
        editBtn.style.cssText =
          'background:#01E5EF;color:#05070A;border:none;padding:7px 14px;font-size:13px;font-weight:800;cursor:pointer;';
        editBtn.addEventListener('click', () => {
          openStudioEditor(
            job.id,
            job.title || job.fileName,
            `${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}/play`
          );
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.textContent = 'DELETE';
        delBtn.style.cssText =
          'background:#be123c;color:#fff;border:none;padding:7px 12px;font-size:13px;font-weight:700;cursor:pointer;';
        delBtn.addEventListener('click', async () => {
          await fetch(`${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}`, {
            method: 'DELETE',
          });
          loadOfflineLibrary();
          refreshServerStorage();
        });

        actions.append(playBtn, editBtn, delBtn);
        card.append(head, actions);
        offlineInspectGrid.appendChild(card);
      }
    }
  } catch {
    offlineTorrentGrid.innerHTML =
      '<div style="font-size:14px;color:#f87171;">Could not load offline library.</div>';
  }
}

refreshOfflineBtn.addEventListener('click', loadOfflineLibrary);

// --- LOWER WORKSPACE (ONLINE MODE) ---
const lowerWrap = document.createElement('div');
lowerWrap.style.cssText = 'margin-top:16px;display:flex;flex-direction:column;gap:14px;';

function syncOfflineModeUi() {
  const isOff = Boolean(appSettings.offlineMode);
  eyeAnim.setHidden(isOff);
  offlineBtnLabel.textContent = isOff ? 'OFFLINE: ON' : 'OFFLINE MODE';
  offlineToggleBtn.style.background = isOff ? '#CCFF00' : '#05070A';
  offlineToggleBtn.style.color = isOff ? '#05070A' : '#01E5EF';
  offlineToggleBtn.style.border = `1px solid ${isOff ? '#CCFF00' : 'rgba(1,229,239,0.25)'}`;

  if (stageEl) stageEl.style.display = isOff ? 'none' : 'block';
  if (statusEl) statusEl.style.display = isOff ? 'none' : 'block';
  lowerWrap.style.display = isOff ? 'none' : 'flex';
  offlinePanel.style.display = isOff ? 'flex' : 'none';

  if (isOff) {
    loadOfflineLibrary();
  }
}

offlineToggleBtn.addEventListener('click', () => {
  appSettings.offlineMode = !appSettings.offlineMode;
  saveSettings(appSettings);
  syncOfflineModeUi();
});

const themedCards = [];
const themedInputs = [];
const themedPrimaryBtns = [];
const themedSecondaryBtns = [];
const themedHeadings = [];

const registerCard = (el) => {
  el.style.cssText += 'padding:18px;';
  themedCards.push(el);
};
const registerInput = (inp) => {
  inp.style.cssText += 'padding:10px 12px;font-size:15px;';
  themedInputs.push(inp);
};
const registerPrimaryBtn = (btn) => {
  btn.style.cssText += 'padding:10px 16px;font-size:15px;font-weight:800;cursor:pointer;';
  themedPrimaryBtns.push(btn);
};
const registerSecondaryBtn = (btn) => {
  btn.style.cssText += 'padding:10px 14px;font-size:15px;font-weight:700;cursor:pointer;';
  themedSecondaryBtns.push(btn);
};
const registerHeading = (el) => {
  themedHeadings.push(el);
};

const navRow = document.createElement('div');
navRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
const tabStreamBtn = document.createElement('button');
tabStreamBtn.type = 'button';
tabStreamBtn.textContent = 'STREAM';
registerPrimaryBtn(tabStreamBtn);
const tabLinksBtn = document.createElement('button');
tabLinksBtn.type = 'button';
tabLinksBtn.textContent = 'LINKS';
registerSecondaryBtn(tabLinksBtn);
const tabQueueBtn = document.createElement('button');
tabQueueBtn.type = 'button';
tabQueueBtn.textContent = 'QUEUE & FILES';
registerSecondaryBtn(tabQueueBtn);
const tabHistoryBtn = document.createElement('button');
tabHistoryBtn.type = 'button';
tabHistoryBtn.textContent = 'HISTORY';
registerSecondaryBtn(tabHistoryBtn);
navRow.append(tabStreamBtn, tabLinksBtn, tabQueueBtn, tabHistoryBtn);

// Tab 1: Stream & Search
const streamTabPanel = document.createElement('div');
streamTabPanel.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
const sourceCard = document.createElement('div');
registerCard(sourceCard);

const magnetRow = document.createElement('div');
magnetRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;';
const magnetInput = document.createElement('input');
magnetInput.type = 'text';
magnetInput.placeholder = 'Paste magnet link (magnet:?xt=urn:btih:...)';
magnetInput.style.cssText = 'flex:1;min-width:240px;';
registerInput(magnetInput);
const addMagnetBtn = document.createElement('button');
addMagnetBtn.type = 'button';
addMagnetBtn.textContent = 'LOAD MAGNET';
registerPrimaryBtn(addMagnetBtn);
const torrentFileLabel = document.createElement('label');
torrentFileLabel.style.cssText = 'display:inline-flex;align-items:center;cursor:pointer;';
torrentFileLabel.textContent = '.TORRENT';
registerSecondaryBtn(torrentFileLabel);
const torrentFileInput = document.createElement('input');
torrentFileInput.type = 'file';
torrentFileInput.accept = '.torrent';
torrentFileInput.style.display = 'none';
torrentFileLabel.appendChild(torrentFileInput);
magnetRow.append(magnetInput, addMagnetBtn, torrentFileLabel);

const quickChipsRow = document.createElement('div');
quickChipsRow.style.cssText =
  'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;';
const quickChipsLabel = document.createElement('span');
quickChipsLabel.textContent = 'SOURCES:';
quickChipsLabel.style.cssText = 'font-size:13px;font-weight:700;color:#8FA3A8;';
quickChipsRow.appendChild(quickChipsLabel);

const quickChipButtons = new Map();
function refreshQuickChipsStyle() {
  const t = THEMES[appSettings.theme] || THEMES.dark;
  for (const [key, btn] of quickChipButtons.entries()) {
    const enabled = appSettings.enabledProviders.includes(key);
    btn.style.background = enabled ? t.accentNeon : t.surfaceBg;
    btn.style.color = enabled ? t.accentText : t.muted;
    btn.style.border = `1px solid ${enabled ? t.accentNeon : t.borderMuted}`;
  }
}
for (const p of PROVIDER_CATALOG) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.textContent = p.label;
  chip.style.cssText = 'padding:6px 12px;font-size:13px;font-weight:700;cursor:pointer;';
  chip.addEventListener('click', () => {
    const has = appSettings.enabledProviders.includes(p.key);
    if (has && appSettings.enabledProviders.length > 1) {
      appSettings.enabledProviders = appSettings.enabledProviders.filter((k) => k !== p.key);
    } else if (!has) {
      appSettings.enabledProviders.push(p.key);
    }
    saveSettings(appSettings);
    refreshQuickChipsStyle();
  });
  quickChipButtons.set(p.key, chip);
  quickChipsRow.appendChild(chip);
}

const providerRow = document.createElement('div');
providerRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px;';
const searchInput = document.createElement('input');
searchInput.type = 'text';
searchInput.placeholder = 'Search movies, anime, shows, or IMDb ID (e.g. tt0903747)...';
searchInput.style.cssText = 'flex:1;min-width:240px;';
registerInput(searchInput);
const searchBtn = document.createElement('button');
searchBtn.type = 'button';
searchBtn.textContent = 'SEARCH';
registerPrimaryBtn(searchBtn);
const sortSelect = document.createElement('select');
registerInput(sortSelect);
for (const [val, label] of [
  ['seeders', 'Sort: Seeders'],
  ['size', 'Sort: Size'],
  ['rating', 'Sort: Rating'],
  ['date', 'Sort: Newest'],
]) {
  const o = document.createElement('option');
  o.value = val;
  o.textContent = label;
  if (val === appSettings.defaultSort) o.selected = true;
  sortSelect.appendChild(o);
}
const qualitySelect = document.createElement('select');
registerInput(qualitySelect);
for (const [val, label] of [
  ['all', 'All Qualities'],
  ['2160', '4K / 2160p'],
  ['1080', '1080p'],
  ['720', '720p'],
]) {
  const o = document.createElement('option');
  o.value = val;
  o.textContent = label;
  if (val === appSettings.defaultQuality) o.selected = true;
  qualitySelect.appendChild(o);
}
providerRow.append(searchInput, searchBtn, sortSelect, qualitySelect);

const providerStatusEl = document.createElement('div');
providerStatusEl.style.cssText = 'font-size:14px;margin-bottom:10px;';
providerStatusEl.textContent = 'Toggle source chips above or search directly by title or IMDb ID.';

const providerResultsEl = document.createElement('div');
providerResultsEl.style.cssText =
  'display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px;max-height:520px;overflow-y:auto;padding-right:4px;';
sourceCard.append(magnetRow, quickChipsRow, providerRow, providerStatusEl, providerResultsEl);

let lastProviderItems = [];
function applySearchFiltersAndRender() {
  let items = [...lastProviderItems];
  const qVal = qualitySelect.value;
  if (qVal !== 'all') {
    const rx = qVal === '2160' ? /\b(2160p|4k)\b/i : new RegExp(`\\b${qVal}p\\b`, 'i');
    items = items.filter((it) => rx.test(it.title || ''));
  }
  const sortBy = sortSelect.value;
  items.sort((a, b) => {
    if (sortBy === 'size') return (b.size || 0) - (a.size || 0);
    if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
    if (sortBy === 'date') return String(b.date || '').localeCompare(String(a.date || ''));
    return (b.seeders || 0) - (a.seeders || 0);
  });
  renderProviderResults(items);
}
sortSelect.addEventListener('change', applySearchFiltersAndRender);
qualitySelect.addEventListener('change', applySearchFiltersAndRender);

const statsCard = document.createElement('div');
registerCard(statsCard);
const statsHeader = document.createElement('div');
statsHeader.style.cssText =
  'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;';
const torrentTitleEl = document.createElement('div');
torrentTitleEl.style.cssText = 'font-weight:700;font-size:16px;';
torrentTitleEl.textContent = 'NO ACTIVE TORRENT';
const metricsTextEl = document.createElement('div');
metricsTextEl.style.cssText = 'font-size:14px;';
metricsTextEl.textContent = 'PEERS: 0 | DL: 0 B/s | 0 / 0 B (0.0%)';
statsHeader.append(torrentTitleEl, metricsTextEl);
const progressTrack = document.createElement('div');
progressTrack.style.cssText =
  'width:100%;height:18px;border-width:1px;border-style:solid;overflow:hidden;margin-bottom:12px;';
const progressFill = document.createElement('div');
progressFill.style.cssText = 'width:0%;height:100%;transition:width 0.2s steps(12);';
progressTrack.appendChild(progressFill);
const fileListEl = document.createElement('div');
fileListEl.style.cssText =
  'display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;';
statsCard.append(statsHeader, progressTrack, fileListEl);
streamTabPanel.append(sourceCard, statsCard);

// Tab 2: Links
const linkGrabberPanel = document.createElement('div');
linkGrabberPanel.style.cssText = 'display:none;flex-direction:column;gap:14px;';
const linkCard = document.createElement('div');
registerCard(linkCard);
const linkHeading = document.createElement('div');
linkHeading.className = 'pixel-heading';
linkHeading.textContent = 'LINK GRABBER // VIDEO & AUDIO';
linkHeading.style.cssText = 'font-size:12px;margin-bottom:12px;';
registerHeading(linkHeading);
const linkInputRow = document.createElement('div');
linkInputRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;';
const linkUrlInput = document.createElement('input');
linkUrlInput.type = 'text';
linkUrlInput.placeholder = 'Paste YouTube, Instagram, Dailymotion, X, TikTok, Vimeo URL...';
linkUrlInput.style.cssText = 'flex:1;min-width:260px;';
registerInput(linkUrlInput);
const inspectLinkBtn = document.createElement('button');
inspectLinkBtn.type = 'button';
inspectLinkBtn.textContent = 'INSPECT LINK';
registerPrimaryBtn(inspectLinkBtn);
linkInputRow.append(linkUrlInput, inspectLinkBtn);
const linkStatusEl = document.createElement('div');
linkStatusEl.style.cssText = 'font-size:15px;font-weight:700;margin-bottom:12px;line-height:1.4;';
linkStatusEl.textContent = 'Paste any supported media URL and click INSPECT LINK.';
const linkFormatsEl = document.createElement('div');
linkFormatsEl.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
linkCard.append(linkHeading, linkInputRow, linkStatusEl, linkFormatsEl);
linkGrabberPanel.appendChild(linkCard);

// Tab 3: Queue & Files
const queueHubPanel = document.createElement('div');
queueHubPanel.style.cssText = 'display:none;flex-direction:column;gap:12px;';
const subPillRow = document.createElement('div');
subPillRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
const subTorrentsBtn = document.createElement('button');
subTorrentsBtn.type = 'button';
subTorrentsBtn.textContent = 'TORRENTS QUEUE';
registerSecondaryBtn(subTorrentsBtn);
const subDownloadsBtn = document.createElement('button');
subDownloadsBtn.type = 'button';
subDownloadsBtn.textContent = 'LINK DOWNLOADS';
registerSecondaryBtn(subDownloadsBtn);
const subDiskBtn = document.createElement('button');
subDiskBtn.type = 'button';
subDiskBtn.textContent = 'DISK MANAGER';
registerSecondaryBtn(subDiskBtn);
subPillRow.append(subTorrentsBtn, subDownloadsBtn, subDiskBtn);

const torrentsSubPanel = document.createElement('div');
torrentsSubPanel.style.cssText = 'display:flex;flex-direction:column;gap:12px;';
const queueAddCard = document.createElement('div');
registerCard(queueAddCard);
const queueAddHeading = document.createElement('div');
queueAddHeading.className = 'pixel-heading';
queueAddHeading.textContent = 'QUEUE NEW TORRENT';
queueAddHeading.style.cssText = 'font-size:11px;margin-bottom:10px;';
registerHeading(queueAddHeading);
const queueAddRow = document.createElement('div');
queueAddRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;';
const queueMagnetInput = document.createElement('input');
queueMagnetInput.type = 'text';
queueMagnetInput.placeholder = 'Queue another magnet link (active stream keeps priority)...';
queueMagnetInput.style.cssText = 'flex:1;min-width:220px;';
registerInput(queueMagnetInput);
const queueAddBtn = document.createElement('button');
queueAddBtn.type = 'button';
queueAddBtn.textContent = '+ QUEUE';
registerPrimaryBtn(queueAddBtn);
const refreshQueueBtn = document.createElement('button');
refreshQueueBtn.type = 'button';
refreshQueueBtn.textContent = 'REFRESH';
registerSecondaryBtn(refreshQueueBtn);
queueAddRow.append(queueMagnetInput, queueAddBtn, refreshQueueBtn);
queueAddCard.append(queueAddHeading, queueAddRow);

const queueListCard = document.createElement('div');
registerCard(queueListCard);
const queueListHeading = document.createElement('div');
queueListHeading.className = 'pixel-heading';
queueListHeading.textContent = 'ACTIVE & QUEUED TORRENTS';
queueListHeading.style.cssText = 'font-size:11px;margin-bottom:10px;';
registerHeading(queueListHeading);
const queueListEl = document.createElement('div');
queueListEl.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
queueListCard.append(queueListHeading, queueListEl);
torrentsSubPanel.append(queueAddCard, queueListCard);

const downloadsSubPanel = document.createElement('div');
downloadsSubPanel.style.cssText = 'display:none;flex-direction:column;gap:12px;';
const downloadsCard = document.createElement('div');
registerCard(downloadsCard);
const downloadsHeader = document.createElement('div');
downloadsHeader.style.cssText =
  'display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;';
const downloadsHeading = document.createElement('div');
downloadsHeading.className = 'pixel-heading';
downloadsHeading.textContent = 'LINK DOWNLOADS';
downloadsHeading.style.cssText = 'font-size:12px;';
registerHeading(downloadsHeading);
const refreshDownloadsBtn = document.createElement('button');
refreshDownloadsBtn.type = 'button';
refreshDownloadsBtn.textContent = 'REFRESH';
registerSecondaryBtn(refreshDownloadsBtn);
downloadsHeader.append(downloadsHeading, refreshDownloadsBtn);
const downloadsListEl = document.createElement('div');
downloadsListEl.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
downloadsCard.append(downloadsHeader, downloadsListEl);
downloadsSubPanel.appendChild(downloadsCard);

const diskSubPanel = document.createElement('div');
diskSubPanel.style.cssText = 'display:none;flex-direction:column;gap:12px;';
const diskCard = document.createElement('div');
registerCard(diskCard);
const diskHeader = document.createElement('div');
diskHeader.style.cssText =
  'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;';
const diskTitleWrap = document.createElement('div');
const diskTitle = document.createElement('div');
diskTitle.className = 'pixel-heading';
diskTitle.textContent = 'DISK FILE MANAGER';
diskTitle.style.cssText = 'font-size:12px;';
registerHeading(diskTitle);
const diskPathSub = document.createElement('div');
diskPathSub.textContent = 'Stored on host PC (not browser storage)';
diskPathSub.style.cssText = 'font-size:14px;margin-top:4px;';
diskTitleWrap.append(diskTitle, diskPathSub);
const diskBtnsRow = document.createElement('div');
diskBtnsRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
const cleanTempBtn = document.createElement('button');
cleanTempBtn.type = 'button';
cleanTempBtn.textContent = 'CLEAN TEMP (.part)';
registerSecondaryBtn(cleanTempBtn);
const refreshDiskBtn = document.createElement('button');
refreshDiskBtn.type = 'button';
refreshDiskBtn.textContent = 'REFRESH';
registerSecondaryBtn(refreshDiskBtn);
diskBtnsRow.append(cleanTempBtn, refreshDiskBtn);
diskHeader.append(diskTitleWrap, diskBtnsRow);
const diskTreeEl = document.createElement('div');
diskTreeEl.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
diskCard.append(diskHeader, diskTreeEl);
diskSubPanel.appendChild(diskCard);

queueHubPanel.append(subPillRow, torrentsSubPanel, downloadsSubPanel, diskSubPanel);

// Tab 4: History
const historyTabPanel = document.createElement('div');
historyTabPanel.style.cssText = 'display:none;flex-direction:column;gap:12px;';
const historyCard = document.createElement('div');
registerCard(historyCard);
const historyTitle = document.createElement('div');
historyTitle.className = 'pixel-heading';
historyTitle.textContent = 'WATCH HISTORY';
historyTitle.style.cssText = 'font-size:12px;margin-bottom:12px;';
registerHeading(historyTitle);
const historyListEl = document.createElement('div');
historyListEl.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
historyCard.append(historyTitle, historyListEl);
historyTabPanel.appendChild(historyCard);

lowerWrap.append(navRow, streamTabPanel, linkGrabberPanel, queueHubPanel, historyTabPanel);
mainContainer.appendChild(lowerWrap);

let activeTabName = 'stream';
let activeQueueSubTab = 'torrents';
let downloadsPollTimer = null;
let isLoadingDownloads = false;
let lastDownloadsSignature = '';

function switchQueueSubTab(subName) {
  activeQueueSubTab = subName;
  const t = THEMES[appSettings.theme] || THEMES.dark;
  torrentsSubPanel.style.display = subName === 'torrents' ? 'flex' : 'none';
  downloadsSubPanel.style.display = subName === 'downloads' ? 'flex' : 'none';
  diskSubPanel.style.display = subName === 'disk' ? 'flex' : 'none';
  for (const [btn, key] of [
    [subTorrentsBtn, 'torrents'],
    [subDownloadsBtn, 'downloads'],
    [subDiskBtn, 'disk'],
  ]) {
    const active = key === subName;
    btn.style.background = active ? t.accentNeon : t.cardBg;
    btn.style.color = active ? t.accentText : t.text;
    btn.style.borderColor = t.border;
  }
  if (downloadsPollTimer) {
    clearInterval(downloadsPollTimer);
    downloadsPollTimer = null;
  }
  if (activeTabName === 'queue' && subName === 'downloads') {
    loadLinkDownloads(true);
    downloadsPollTimer = setInterval(() => loadLinkDownloads(false), 1200);
  }
  if (activeTabName === 'queue' && subName === 'torrents') loadTorrentsQueue();
  if (activeTabName === 'queue' && subName === 'disk') loadDiskFileManager();
}

function switchActiveTab(tabName) {
  activeTabName = tabName;
  const t = THEMES[appSettings.theme] || THEMES.dark;
  streamTabPanel.style.display = tabName === 'stream' ? 'flex' : 'none';
  linkGrabberPanel.style.display = tabName === 'links' ? 'flex' : 'none';
  queueHubPanel.style.display = tabName === 'queue' ? 'flex' : 'none';
  historyTabPanel.style.display = tabName === 'history' ? 'flex' : 'none';
  for (const [btn, key] of [
    [tabStreamBtn, 'stream'],
    [tabLinksBtn, 'links'],
    [tabQueueBtn, 'queue'],
    [tabHistoryBtn, 'history'],
  ]) {
    const active = key === tabName;
    btn.style.background = active ? t.accent : t.cardBg;
    btn.style.color = active ? t.accentText : t.text;
    btn.style.borderColor = active ? t.accent : t.border;
    btn.style.boxShadow =
      active && appSettings.enableGlow && appSettings.theme !== 'light' ? t.glowAccent : 'none';
  }
  if (downloadsPollTimer) {
    clearInterval(downloadsPollTimer);
    downloadsPollTimer = null;
  }
  if (tabName === 'queue') switchQueueSubTab(activeQueueSubTab);
  if (tabName === 'history') renderHistoryView();
}

tabStreamBtn.addEventListener('click', () => {
  switchActiveTab('stream');
  refreshServerStorage();
});
tabLinksBtn.addEventListener('click', () => switchActiveTab('links'));
tabQueueBtn.addEventListener('click', () => {
  switchActiveTab('queue');
  refreshServerStorage();
});
tabHistoryBtn.addEventListener('click', () => {
  switchActiveTab('history');
  refreshServerStorage();
});
subTorrentsBtn.addEventListener('click', () => switchQueueSubTab('torrents'));
subDownloadsBtn.addEventListener('click', () => switchQueueSubTab('downloads'));
subDiskBtn.addEventListener('click', () => switchQueueSubTab('disk'));
storageBadgeEl.addEventListener('click', () => {
  if (appSettings.offlineMode) {
    appSettings.offlineMode = false;
    saveSettings(appSettings);
    syncOfflineModeUi();
  }
  activeQueueSubTab = 'disk';
  switchActiveTab('queue');
  refreshServerStorage();
});

function applyTheme() {
  const t = THEMES[appSettings.theme] || THEMES.dark;
  const isDark = appSettings.theme !== 'light';
  document.body.style.backgroundColor = t.bg;
  document.body.style.color = t.text;
  siteHeader.style.background = t.headerBg;
  siteHeader.style.borderBottom = `1px solid ${t.border}`;
  infoModalCard.style.background = t.cardBg;
  infoModalCard.style.color = t.text;
  infoModalCard.style.border = `1px solid ${t.border}`;
  infoModalCard.style.boxShadow = isDark && appSettings.enableGlow ? t.glowCyan : 'none';
  settingsCard.style.background = t.cardBg;
  settingsCard.style.color = t.text;
  settingsCard.style.border = `1px solid ${t.border}`;
  settingsCard.style.boxShadow = isDark && appSettings.enableGlow ? t.glowCyan : 'none';
  for (const sec of [dlSection, pbSection, uiSection]) {
    sec.style.background = t.surfaceBg;
    sec.style.border = `1px solid ${t.borderMuted}`;
  }
  storageBadgeEl.style.background = t.surfaceBg;
  storageBadgeEl.style.color = t.accentNeon;
  storageBadgeEl.style.border = `1px solid ${t.border}`;
  infoCircleBtn.style.background = t.surfaceBg;
  infoCircleBtn.style.color = t.accentNeon;
  infoCircleBtn.style.border = `1px solid ${t.border}`;
  settingsBtn.style.background = t.surfaceBg;
  settingsBtn.style.color = t.badgeNeon;
  settingsBtn.style.border = `1px solid ${t.badgeNeon}`;
  progressTrack.style.background = t.surfaceBg;
  progressTrack.style.borderColor = t.border;
  progressFill.style.background = t.barFill;
  metricsTextEl.style.color = t.muted;
  providerStatusEl.style.color = t.muted;
  linkStatusEl.style.color = t.muted;
  diskPathSub.style.color = t.muted;
  for (const h of themedHeadings) h.style.color = t.accentNeon;
  if (statusEl) {
    statusEl.style.background = t.cardBg;
    statusEl.style.borderColor = t.borderMuted;
    statusEl.style.color = t.text;
  }
  for (const c of themedCards) {
    c.style.background = t.cardBg;
    c.style.color = t.text;
    c.style.border = `1px solid ${t.borderMuted}`;
    c.style.boxShadow = 'none';
  }
  for (const inp of themedInputs) {
    inp.style.background = t.surfaceBg;
    inp.style.color = t.text;
    inp.style.border = `1px solid ${t.border}`;
  }
  for (const inp of [torrentDirInput, linkDirInput, customExtInput, quotaInput, subSizeInput]) {
    inp.style.background = t.surfaceBg;
    inp.style.color = t.text;
    inp.style.border = `1px solid ${t.border}`;
    inp.style.padding = '8px 10px';
    inp.style.fontSize = '14px';
  }
  applyDlFilterBtn.style.background = t.accent;
  applyDlFilterBtn.style.color = t.accentText;
  applyDlFilterBtn.style.border = 'none';
  applyDlFilterBtn.style.boxShadow = isDark && appSettings.enableGlow ? t.glowAccent : 'none';
  darkModeBtn.style.background = appSettings.theme === 'dark' ? t.accent : t.surfaceBg;
  darkModeBtn.style.color = appSettings.theme === 'dark' ? t.accentText : t.text;
  darkModeBtn.style.border = `1px solid ${t.border}`;
  lightModeBtn.style.background = appSettings.theme === 'light' ? t.accent : t.surfaceBg;
  lightModeBtn.style.color = appSettings.theme === 'light' ? t.accentText : t.text;
  lightModeBtn.style.border = `1px solid ${t.border}`;
  for (const btn of themedPrimaryBtns) {
    btn.style.background = t.accent;
    btn.style.color = t.accentText;
    btn.style.border = 'none';
    btn.style.boxShadow = isDark && appSettings.enableGlow ? t.glowAccent : 'none';
  }
  for (const btn of themedSecondaryBtns) {
    btn.style.background = t.cardBg;
    btn.style.color = t.text;
    btn.style.border = `1px solid ${t.border}`;
    btn.style.boxShadow = 'none';
  }
  refreshQuickChipsStyle();
  syncFullscreenStageChrome();
  switchActiveTab(activeTabName);
  syncOfflineModeUi();
}

function getSelectedExtensionsFromSettings() {
  const chosen = [];
  for (const [ext, cb] of extCheckboxes.entries()) if (cb.checked) chosen.push(ext);
  for (const item of customExtInput.value.split(',')) {
    const cleaned = item.trim().toLowerCase();
    if (!cleaned) continue;
    const norm = cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
    if (!chosen.includes(norm)) chosen.push(norm);
  }
  return chosen;
}

async function syncDownloadDirWithServer() {
  try {
    const res = await fetch(`${STREAM_SERVER}/api/settings/download-dir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        useCustomTorrentDir: appSettings.useCustomTorrentDir,
        torrentDownloadDir: appSettings.customTorrentDir,
        useCustomLinkDir: appSettings.useCustomLinkDir,
        linkDownloadDir: appSettings.customLinkDir,
      }),
    });
    if (res.ok) {
      const d = await res.json();
      if (typeof d.storageUsedBytes === 'number') updateStorageDisplay(d.storageUsedBytes);
      diskPathSub.textContent =
        d.torrentDownloadDir === d.linkDownloadDir
          ? `Shared Folder: ${d.torrentDownloadDir}`
          : `Torrents: ${d.torrentDownloadDir} | Links: ${d.linkDownloadDir}`;
      return d;
    }
  } catch {}
  return null;
}

applyDlFilterBtn.addEventListener('click', async () => {
  const chosen = getSelectedExtensionsFromSettings();
  if (!chosen.length) {
    setStatusText('Select at least one file extension.');
    return;
  }
  appSettings.allowedExtensions = chosen;
  appSettings.useCustomTorrentDir = Boolean(torrentDirCheckbox.checked);
  appSettings.customTorrentDir = torrentDirInput.value.trim();
  appSettings.useCustomLinkDir = Boolean(linkDirCheckbox.checked);
  appSettings.customLinkDir = linkDirInput.value.trim();
  appSettings.quotaWarnGb = Math.max(0, Number(quotaInput.value || 0));
  appSettings.autoSelectFirstSub = Boolean(autoSubCb.checked);
  appSettings.autoNextEpisode = Boolean(autoNextCb.checked);
  appSettings.defaultSpeed = defSpeedSel.value;
  appSettings.defaultSort = defSortSel.value;
  appSettings.defaultQuality = defQualSel.value;
  appSettings.subFontSize = Math.max(14, Math.min(44, Number(subSizeInput.value || 22)));
  appSettings.enableGlow = Boolean(glowCb.checked);
  saveSettings(appSettings);
  speedSelect.value = appSettings.defaultSpeed;
  sortSelect.value = appSettings.defaultSort;
  qualitySelect.value = appSettings.defaultQuality;
  positionSubtitleOverlay();
  applyTheme();
  const dirInfo = await syncDownloadDirWithServer();
  setStatusText(
    `Saved settings • Torrents: ${dirInfo?.torrentDownloadDir || './torrents-data'} • Links: ${dirInfo?.linkDownloadDir || './torrents-data'}`
  );
  settingsBackdrop.style.display = 'none';
});

darkModeBtn.addEventListener('click', () => {
  appSettings.theme = 'dark';
  saveSettings(appSettings);
  applyTheme();
});
lightModeBtn.addEventListener('click', () => {
  appSettings.theme = 'light';
  saveSettings(appSettings);
  applyTheme();
});

// Link Grabber & Downloads
async function inspectMediaLink() {
  const url = linkUrlInput.value.trim();
  if (!url) return;
  linkStatusEl.textContent = 'Inspecting media formats...';
  linkFormatsEl.innerHTML = '';
  try {
    const res = await fetch(`${STREAM_SERVER}/api/yt/inspect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      linkStatusEl.textContent = `Inspect failed: ${data.error || res.status}`;
      return;
    }
    linkStatusEl.textContent = `${data.extractor ? `[${data.extractor}] ` : ''}${data.title}`;
    const t = THEMES[appSettings.theme] || THEMES.dark;
    for (const opt of data.options || []) {
      const row = document.createElement('div');
      row.style.cssText = `display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:${t.surfaceBg};color:${t.text};border:1px solid ${t.borderMuted};padding:12px 14px;`;
      const label = document.createElement('span');
      label.textContent = `[${opt.kind.toUpperCase()}] ${opt.label}`;
      label.style.cssText = 'font-size:15px;font-weight:700;';
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.textContent = 'DOWNLOAD';
      dlBtn.style.cssText = `background:${t.accent};color:${t.accentText};border:none;padding:8px 16px;font-size:14px;font-weight:800;cursor:pointer;`;
      dlBtn.addEventListener('click', async () => {
        const customLinkDir = appSettings.useCustomLinkDir ? appSettings.customLinkDir.trim() : '';
        const r = await fetch(`${STREAM_SERVER}/api/yt/download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: data.webpageUrl || url,
            title: data.title,
            extractor: data.extractor || '',
            duration: Number(data.duration || 0),
            thumbnail: data.thumbnail || '',
            kind: opt.kind,
            selector: opt.selector,
            audioFormat: opt.audioFormat || 'mp3',
            customDownloadDir: customLinkDir || undefined,
          }),
        });
        if (r.ok) {
          activeQueueSubTab = 'downloads';
          switchActiveTab('queue');
          loadLinkDownloads(true);
        }
      });
      row.append(label, dlBtn);
      linkFormatsEl.appendChild(row);
    }
  } catch (err) {
    linkStatusEl.textContent = `Error: ${err?.message || 'network error'}`;
  }
}

async function loadLinkDownloads(force = false) {
  if (isLoadingDownloads) return;
  isLoadingDownloads = true;
  const t = THEMES[appSettings.theme] || THEMES.dark;
  try {
    const res = await fetch(`${STREAM_SERVER}/api/yt/downloads`);
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data.downloads) ? data.downloads : [];
    const sig = JSON.stringify(
      list.map((j) => [j.id, j.status, j.progress, j.speedText, j.etaText, j.size, j.fileName, j.error])
    );
    if (!force && sig === lastDownloadsSignature) return;
    lastDownloadsSignature = sig;
    downloadsListEl.innerHTML = '';
    if (!list.length) {
      downloadsListEl.innerHTML = '<div style="font-size:15px;">No link downloads yet.</div>';
      return;
    }
    for (const job of list) {
      const pct = Math.max(0, Math.min(100, Number(job.progress || (job.status === 'done' ? 100 : 0))));
      const row = document.createElement('div');
      row.style.cssText = `display:flex;flex-direction:column;gap:8px;background:${t.surfaceBg};color:${t.text};border:1px solid ${job.status === 'done' ? t.accentNeon : t.borderMuted};padding:12px 14px;`;
      const top = document.createElement('div');
      top.style.cssText =
        'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;';
      const info = document.createElement('div');
      info.style.cssText = 'flex:1;min-width:200px;';
      const title = document.createElement('div');
      title.textContent = `[${String(job.status).toUpperCase()}] ${job.title || job.url}`;
      title.style.cssText = 'font-size:15px;font-weight:700;';
      const sub = document.createElement('div');
      sub.textContent = job.error
        ? `Error: ${job.error}`
        : [job.kind.toUpperCase(), `${pct.toFixed(1)}%`, job.speedText, job.etaText ? `ETA ${job.etaText}` : '']
            .filter(Boolean)
            .join(' • ');
      sub.style.cssText = `font-size:14px;color:${job.error ? '#f87171' : t.muted};`;
      info.append(title, sub);
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
      if (job.status === 'downloading') {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.textContent = 'CANCEL';
        cancelBtn.style.cssText =
          'background:#CCFF00;color:#05070A;border:none;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer;';
        cancelBtn.addEventListener('click', async () => {
          await fetch(`${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}/cancel`, {
            method: 'POST',
          });
          loadLinkDownloads(true);
        });
        actions.appendChild(cancelBtn);
      }
      if ((job.status === 'error' || job.status === 'canceled') && job.url) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.textContent = 'RETRY';
        retryBtn.style.cssText = `background:${t.accent};color:${t.accentText};border:none;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer;`;
        retryBtn.addEventListener('click', async () => {
          const customLinkDir = appSettings.useCustomLinkDir ? appSettings.customLinkDir.trim() : '';
          await fetch(`${STREAM_SERVER}/api/yt/download`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: job.url,
              title: job.title,
              extractor: job.extractor || '',
              duration: Number(job.duration || 0),
              thumbnail: job.thumbnail || '',
              kind: job.kind,
              selector: job.selector || 'bestvideo+bestaudio/best',
              audioFormat: job.audioFormat || 'mp3',
              customDownloadDir: customLinkDir || undefined,
            }),
          });
          loadLinkDownloads(true);
        });
        actions.appendChild(retryBtn);
      }
      if (job.status === 'done') {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.textContent = 'PLAY';
        playBtn.style.cssText = `background:${t.accent};color:${t.accentText};border:none;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer;`;
        playBtn.addEventListener('click', () =>
          openPopupPlayer(
            job.title || job.fileName,
            `${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}/play`
          )
        );
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = 'EDIT';
        editBtn.style.cssText = `background:${t.accentNeon};color:${t.accentText};border:none;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer;`;
        editBtn.addEventListener('click', () =>
          openStudioEditor(
            job.id,
            job.title || job.fileName,
            `${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}/play`
          )
        );
        actions.append(playBtn, editBtn);
      }
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = 'DELETE';
      delBtn.style.cssText =
        'background:#be123c;color:#fff;border:none;padding:6px 12px;font-size:13px;font-weight:700;cursor:pointer;';
      delBtn.addEventListener('click', async () => {
        await fetch(`${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(job.id)}`, {
          method: 'DELETE',
        });
        loadLinkDownloads(true);
        refreshServerStorage();
      });
      actions.appendChild(delBtn);
      top.append(info, actions);
      const barTrack = document.createElement('div');
      barTrack.style.cssText = `width:100%;height:12px;background:${t.cardBg};border:1px solid ${t.borderMuted};overflow:hidden;`;
      const barFill = document.createElement('div');
      barFill.style.cssText = `width:${pct}%;height:100%;background:${job.status === 'error' ? '#be123c' : job.status === 'canceled' ? '#CCFF00' : t.barFill};transition:width 0.25s linear;`;
      barTrack.appendChild(barFill);
      row.append(top, barTrack);
      downloadsListEl.appendChild(row);
    }
  } finally {
    isLoadingDownloads = false;
  }
}

inspectLinkBtn.addEventListener('click', inspectMediaLink);
linkUrlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') inspectMediaLink();
});
refreshDownloadsBtn.addEventListener('click', () => loadLinkDownloads(true));

// Modals (Details + Popup Player + Studio Editor)
const detailsBackdrop = document.createElement('div');
detailsBackdrop.style.cssText =
  'position:fixed;inset:0;background:rgba(5,7,10,0.9);z-index:105;display:none;align-items:center;justify-content:center;padding:16px;';
const detailsCard = document.createElement('div');
detailsCard.style.cssText =
  'width:100%;max-width:700px;max-height:88vh;overflow-y:auto;background:#0B2A30;color:#FFFFFF;border:1px solid rgba(1,229,239,0.35);padding:18px;display:flex;flex-direction:column;gap:12px;';
const detailsTitleEl = document.createElement('div');
detailsTitleEl.style.cssText = 'font-weight:700;font-size:18px;color:#01E5EF;flex:1;';
const closeDetailsBtn = document.createElement('button');
closeDetailsBtn.type = 'button';
closeDetailsBtn.textContent = 'CLOSE';
closeDetailsBtn.style.cssText =
  'background:#CCFF00;color:#05070A;border:none;padding:6px 12px;font-weight:800;cursor:pointer;';
const detailsHeader = document.createElement('div');
detailsHeader.style.cssText = 'display:flex;justify-content:space-between;gap:10px;';
detailsHeader.append(detailsTitleEl, closeDetailsBtn);
const detailsPosterEl = document.createElement('img');
detailsPosterEl.style.cssText =
  'width:180px;height:260px;object-fit:cover;background:#05070A;flex-shrink:0;';
const detailsMetaEl = document.createElement('div');
detailsMetaEl.style.cssText = 'color:#CCFF00;font-weight:700;font-size:14px;';
const detailsGenresEl = document.createElement('div');
detailsGenresEl.style.cssText = 'color:#01E5EF;font-size:14px;';
const detailsSummaryEl = document.createElement('div');
detailsSummaryEl.style.cssText = 'line-height:1.5;color:#FFFFFF;font-size:15px;';
const detailsHashEl = document.createElement('div');
detailsHashEl.style.cssText = 'font-size:12px;color:#8FA3A8;word-break:break-all;';
const detailsStreamBtn = document.createElement('button');
detailsStreamBtn.type = 'button';
detailsStreamBtn.textContent = 'STREAM NOW';
detailsStreamBtn.style.cssText =
  'align-self:flex-start;background:#A5FB48;color:#05070A;border:none;padding:9px 16px;font-size:14px;font-weight:800;cursor:pointer;';
const detailsInfoCol = document.createElement('div');
detailsInfoCol.style.cssText = 'flex:1;display:flex;flex-direction:column;gap:8px;';
detailsInfoCol.append(detailsMetaEl, detailsGenresEl, detailsSummaryEl, detailsHashEl, detailsStreamBtn);
const detailsBody = document.createElement('div');
detailsBody.style.cssText = 'display:flex;gap:16px;flex-wrap:wrap;';
detailsBody.append(detailsPosterEl, detailsInfoCol);
detailsCard.append(detailsHeader, detailsBody);
detailsBackdrop.appendChild(detailsCard);
appRoot.appendChild(detailsBackdrop);

let activeDetailsItem = null;
closeDetailsBtn.addEventListener('click', () => {
  activeDetailsItem = null;
  detailsBackdrop.style.display = 'none';
});
detailsBackdrop.addEventListener('click', (e) => {
  if (e.target === detailsBackdrop) detailsBackdrop.style.display = 'none';
});
detailsStreamBtn.addEventListener('click', () => {
  if (activeDetailsItem?.magnet) {
    magnetInput.value = activeDetailsItem.magnet;
    handleAddTorrent({ magnet: activeDetailsItem.magnet, meta: activeDetailsItem });
    detailsBackdrop.style.display = 'none';
  }
});
async function openDetailsModal(item) {
  activeDetailsItem = item;
  detailsTitleEl.textContent = item.title || 'Details';
  detailsPosterEl.src = item.image || '';
  detailsPosterEl.style.display = item.image ? 'block' : 'none';
  detailsMetaEl.textContent = [
    `[${item.source}]`,
    item.year || '',
    item.rating > 0 ? `★ ${item.rating}` : '',
    item.size > 0 ? formatBytes(item.size) : '',
  ]
    .filter(Boolean)
    .join(' • ');
  detailsGenresEl.textContent = item.genres?.length ? `Genres: ${item.genres.join(', ')}` : '';
  detailsSummaryEl.textContent = item.summary || 'Loading metadata...';
  detailsHashEl.textContent = item.infoHash ? `InfoHash: ${item.infoHash}` : '';
  detailsStreamBtn.style.display = item.magnet ? 'inline-block' : 'none';
  detailsBackdrop.style.display = 'flex';
  if (!item.image || !item.summary) {
    try {
      const r = await fetch(
        `${STREAM_SERVER}/api/providers/details?source=${encodeURIComponent(item.source || '')}&title=${encodeURIComponent(item.title || '')}`
      );
      if (r.ok) {
        const extra = await r.json();
        if (extra.image && !item.image) {
          item.image = extra.image;
          detailsPosterEl.src = extra.image;
          detailsPosterEl.style.display = 'block';
        }
        if (extra.summary && !item.summary) item.summary = extra.summary;
        if (extra.genres?.length && !item.genres?.length) item.genres = extra.genres;
        if (extra.rating && !item.rating) item.rating = extra.rating;
        if (extra.year && !item.year) item.year = extra.year;
        detailsSummaryEl.textContent = item.summary || 'No synopsis available.';
      }
    } catch {}
  }
}

const modalPlayerBackdrop = document.createElement('div');
modalPlayerBackdrop.style.cssText =
  'position:fixed;inset:0;background:rgba(5,7,10,0.92);z-index:100;display:none;align-items:center;justify-content:center;padding:16px;';
const modalPlayerCard = document.createElement('div');
modalPlayerCard.style.cssText =
  'width:100%;max-width:860px;background:#0B2A30;border:1px solid rgba(1,229,239,0.35);padding:14px;display:flex;flex-direction:column;gap:10px;';
const modalPlayerTitle = document.createElement('div');
modalPlayerTitle.style.cssText = 'font-weight:700;font-size:15px;color:#01E5EF;flex:1;';
const closeModalPlayerBtn = document.createElement('button');
closeModalPlayerBtn.type = 'button';
closeModalPlayerBtn.textContent = 'CLOSE';
closeModalPlayerBtn.style.cssText =
  'background:#CCFF00;color:#05070A;border:none;padding:5px 12px;font-weight:800;cursor:pointer;';
const modalPlayerTop = document.createElement('div');
modalPlayerTop.style.cssText = 'display:flex;justify-content:space-between;gap:8px;';
modalPlayerTop.append(modalPlayerTitle, closeModalPlayerBtn);
const modalVideoEl = document.createElement('video');
modalVideoEl.controls = true;
modalVideoEl.style.cssText = 'width:100%;max-height:72vh;background:#05070A;';
modalPlayerCard.append(modalPlayerTop, modalVideoEl);
modalPlayerBackdrop.appendChild(modalPlayerCard);
appRoot.appendChild(modalPlayerBackdrop);

function openPopupPlayer(title, playUrl) {
  modalPlayerTitle.textContent = title;
  modalVideoEl.src = playUrl;
  modalPlayerBackdrop.style.display = 'flex';
  modalVideoEl.play().catch(() => {});
}
closeModalPlayerBtn.addEventListener('click', () => {
  modalVideoEl.pause();
  modalVideoEl.removeAttribute('src');
  modalPlayerBackdrop.style.display = 'none';
});

const editorBackdrop = document.createElement('div');
editorBackdrop.style.cssText =
  'position:fixed;inset:0;background:#05070A;z-index:110;display:none;flex-direction:column;color:#FFFFFF;font-family:monospace;';
const editorTopBar = document.createElement('div');
editorTopBar.style.cssText =
  'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;background:#0B2A30;border-bottom:1px solid rgba(1,229,239,0.25);flex-wrap:wrap;';
const editorTitleEl = document.createElement('div');
editorTitleEl.style.cssText = 'font-weight:700;font-size:15px;color:#01E5EF;';
const edBtn = (label, bg = '#05070A', color = '#FFFFFF', border = 'rgba(1,229,239,0.3)') => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText = `background:${bg};color:${color};border:1px solid ${border};padding:6px 11px;font-size:13px;font-weight:800;cursor:pointer;`;
  return b;
};
const edUndoBtn = edBtn('UNDO');
const edRedoBtn = edBtn('REDO');
const edAspectSelect = document.createElement('select');
edAspectSelect.style.cssText =
  'background:#05070A;color:#01E5EF;border:1px solid rgba(1,229,239,0.35);padding:6px 8px;font-size:13px;font-weight:700;';
for (const ar of ['16:9', '9:16', '1:1']) {
  const o = document.createElement('option');
  o.value = ar;
  o.textContent = ar;
  edAspectSelect.appendChild(o);
}
const edOpenExportBtn = edBtn('EXPORT', '#A5FB48', '#05070A', 'none');
const edCloseBtn = edBtn('CLOSE', '#CCFF00', '#05070A', 'none');
const editorTopControls = document.createElement('div');
editorTopControls.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
editorTopControls.append(edUndoBtn, edRedoBtn, edAspectSelect, edOpenExportBtn, edCloseBtn);
editorTopBar.append(editorTitleEl, editorTopControls);

const editorBody = document.createElement('div');
editorBody.style.cssText =
  'flex:1;display:grid;grid-template-columns:210px 1fr 250px;gap:10px;padding:10px;min-height:0;overflow:hidden;';
const edLeftPanel = document.createElement('div');
edLeftPanel.style.cssText =
  'background:#0B2A30;border:1px solid rgba(1,229,239,0.18);padding:12px;display:flex;flex-direction:column;gap:8px;font-size:13px;';
const edSafeGuidesCb = document.createElement('input');
edSafeGuidesCb.type = 'checkbox';
edSafeGuidesCb.checked = true;
const edSafeGuidesLbl = document.createElement('label');
edSafeGuidesLbl.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;';
edSafeGuidesLbl.append(edSafeGuidesCb, document.createTextNode('Safe-Area Guides'));
const edPresetWarm = edBtn('Warm Cinema');
const edPresetCool = edBtn('Cyber Teal');
const edPresetBw = edBtn('Noir B&W');
const edPresetReset = edBtn('Reset Grade');
edLeftPanel.append(edSafeGuidesLbl, edPresetWarm, edPresetCool, edPresetBw, edPresetReset);

const edCenterPanel = document.createElement('div');
edCenterPanel.style.cssText =
  'background:#05070A;border:1px solid rgba(1,229,239,0.18);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:10px;min-height:0;';
const edCanvas = document.createElement('canvas');
edCanvas.width = 960;
edCanvas.height = 540;
edCanvas.style.cssText = 'max-width:100%;max-height:calc(100% - 44px);background:#000;';
const edSourceVideo = document.createElement('video');
edSourceVideo.crossOrigin = 'anonymous';
edSourceVideo.style.display = 'none';
const edStepBackBtn = edBtn('|< -1F');
const edPlayPauseBtn = edBtn('PLAY', '#A5FB48', '#05070A', 'none');
const edStepFwdBtn = edBtn('+1F >|');
const edTimecodeEl = document.createElement('span');
edTimecodeEl.style.cssText = 'color:#CCFF00;font-weight:700;font-size:14px;';
const edTransportRow = document.createElement('div');
edTransportRow.style.cssText = 'display:flex;align-items:center;gap:8px;';
edTransportRow.append(edStepBackBtn, edPlayPauseBtn, edStepFwdBtn, edTimecodeEl);
edCenterPanel.append(edCanvas, edTransportRow);

const edRightPanel = document.createElement('div');
edRightPanel.style.cssText =
  'background:#0B2A30;border:1px solid rgba(1,229,239,0.18);padding:12px;display:flex;flex-direction:column;gap:8px;font-size:13px;';
const makeSlider = (label, min, max, step, val) => {
  const wrap = document.createElement('div');
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;justify-content:space-between;';
  const num = document.createElement('span');
  num.textContent = String(val);
  head.append(document.createTextNode(label), num);
  const inp = document.createElement('input');
  inp.type = 'range';
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(val);
  inp.style.width = '100%';
  inp.addEventListener('input', () => {
    num.textContent = inp.value;
  });
  wrap.append(head, inp);
  return { wrap, inp, num };
};
const edBright = makeSlider('Brightness', -0.5, 0.5, 0.05, 0);
const edContrast = makeSlider('Contrast', 0.5, 2, 0.05, 1);
const edSat = makeSlider('Saturation', 0, 2, 0.05, 1);
const edFadeIn = makeSlider('Fade In (s)', 0, 5, 0.2, 0);
const edFadeOut = makeSlider('Fade Out (s)', 0, 5, 0.2, 0);
const edStatusEl = document.createElement('div');
edStatusEl.style.cssText = 'color:#01E5EF;margin-top:auto;';
edRightPanel.append(
  edBright.wrap,
  edContrast.wrap,
  edSat.wrap,
  edFadeIn.wrap,
  edFadeOut.wrap,
  edStatusEl
);
editorBody.append(edLeftPanel, edCenterPanel, edRightPanel);

const edTimelinePanel = document.createElement('div');
edTimelinePanel.style.cssText =
  'background:#0B2A30;border-top:1px solid rgba(1,229,239,0.25);padding:10px 14px;display:flex;flex-direction:column;gap:8px;user-select:none;';
const edInLabel = document.createElement('span');
const edOutLabel = document.createElement('span');
const edDurLabel = document.createElement('span');
edDurLabel.style.color = '#01E5EF';
const edSplitInBtn = edBtn('SET IN (I)');
const edSplitOutBtn = edBtn('SET OUT (O)');
const edResetRangeBtn = edBtn('RESET');
const edTimelineTools = document.createElement('div');
edTimelineTools.style.cssText =
  'display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px;';
const rLeft = document.createElement('div');
rLeft.style.cssText = 'display:flex;gap:12px;';
rLeft.append(edInLabel, edOutLabel, edDurLabel);
const rRight = document.createElement('div');
rRight.style.cssText = 'display:flex;gap:6px;';
rRight.append(edSplitInBtn, edSplitOutBtn, edResetRangeBtn);
edTimelineTools.append(rLeft, rRight);

const edTrackWrap = document.createElement('div');
edTrackWrap.style.cssText =
  'position:relative;height:54px;background:#05070A;border:1px solid rgba(1,229,239,0.25);overflow:hidden;cursor:pointer;touch-action:none;';
const edDimLeft = document.createElement('div');
edDimLeft.style.cssText = 'position:absolute;top:0;bottom:0;left:0;background:rgba(5,7,10,0.75);z-index:2;';
const edDimRight = document.createElement('div');
edDimRight.style.cssText = 'position:absolute;top:0;bottom:0;right:0;background:rgba(5,7,10,0.75);z-index:2;';
const edClipBarEl = document.createElement('div');
edClipBarEl.style.cssText =
  'position:absolute;top:4px;bottom:4px;background:rgba(1,229,239,0.22);border-top:2px solid #01E5EF;border-bottom:2px solid #01E5EF;z-index:3;pointer-events:none;';
const edInHandle = document.createElement('div');
edInHandle.textContent = '‹';
edInHandle.style.cssText =
  'position:absolute;top:0;bottom:0;width:16px;transform:translateX(-2px);background:#01E5EF;color:#05070A;font-weight:900;display:flex;align-items:center;justify-content:center;cursor:ew-resize;z-index:6;';
const edOutHandle = document.createElement('div');
edOutHandle.textContent = '›';
edOutHandle.style.cssText =
  'position:absolute;top:0;bottom:0;width:16px;transform:translateX(-14px);background:#A5FB48;color:#05070A;font-weight:900;display:flex;align-items:center;justify-content:center;cursor:ew-resize;z-index:6;';
const edPlayheadLine = document.createElement('div');
edPlayheadLine.style.cssText =
  'position:absolute;top:0;bottom:0;width:2px;background:#FFFFFF;pointer-events:none;z-index:8;';
edTrackWrap.append(edDimLeft, edDimRight, edClipBarEl, edInHandle, edOutHandle, edPlayheadLine);
edTimelinePanel.append(edTimelineTools, edTrackWrap);
editorBackdrop.append(editorTopBar, editorBody, edTimelinePanel);
appRoot.appendChild(editorBackdrop);

let editorState = {
  jobId: null,
  inSec: 0,
  outSec: 0,
  brightness: 0,
  contrast: 1,
  saturation: 1,
  fadeInSec: 0,
  fadeOutSec: 0,
  aspect: '16:9',
};
let editorUndoStack = [];
let editorRedoStack = [];
let editorRafId = null;
let edDragMode = null;

function getEdDuration() {
  const d = Number(edSourceVideo.duration);
  return Number.isFinite(d) && d > 0 ? d : 60;
}
function syncTimelineVisuals() {
  const dur = getEdDuration();
  const inSec = Math.max(0, Math.min(dur, Number(editorState.inSec || 0)));
  const outSec = editorState.outSec > inSec && editorState.outSec <= dur ? editorState.outSec : dur;
  const inPct = (inSec / dur) * 100;
  const outPct = (outSec / dur) * 100;
  const playPct = Math.max(0, Math.min(100, ((edSourceVideo.currentTime || 0) / dur) * 100));
  edDimLeft.style.width = `${inPct}%`;
  edDimRight.style.width = `${Math.max(0, 100 - outPct)}%`;
  edClipBarEl.style.left = `${inPct}%`;
  edClipBarEl.style.width = `${Math.max(1, outPct - inPct)}%`;
  edInHandle.style.left = `${inPct}%`;
  edOutHandle.style.left = `${outPct}%`;
  edPlayheadLine.style.left = `${playPct}%`;
  edInLabel.textContent = `IN ${formatDurationClock(inSec)}`;
  edOutLabel.textContent = `OUT ${formatDurationClock(outSec)}`;
  edDurLabel.textContent = `CLIP ${formatDurationClock(Math.max(0, outSec - inSec))}`;
}
function applyEditorControlsFromState() {
  edBright.inp.value = String(editorState.brightness);
  edBright.num.textContent = String(editorState.brightness);
  edContrast.inp.value = String(editorState.contrast);
  edContrast.num.textContent = String(editorState.contrast);
  edSat.inp.value = String(editorState.saturation);
  edSat.num.textContent = String(editorState.saturation);
  edFadeIn.inp.value = String(editorState.fadeInSec);
  edFadeIn.num.textContent = String(editorState.fadeInSec);
  edFadeOut.inp.value = String(editorState.fadeOutSec);
  edFadeOut.num.textContent = String(editorState.fadeOutSec);
  edAspectSelect.value = editorState.aspect;
  if (editorState.aspect === '9:16') {
    edCanvas.width = 540;
    edCanvas.height = 960;
  } else if (editorState.aspect === '1:1') {
    edCanvas.width = 720;
    edCanvas.height = 720;
  } else {
    edCanvas.width = 960;
    edCanvas.height = 540;
  }
  syncTimelineVisuals();
}
function drawEditorFrame() {
  const ctx = edCanvas.getContext('2d');
  if (!ctx) return;
  const w = edCanvas.width,
    h = edCanvas.height;
  ctx.fillStyle = '#05070A';
  ctx.fillRect(0, 0, w, h);
  ctx.filter = `brightness(${Math.round((1 + editorState.brightness) * 100)}%) contrast(${Math.round(editorState.contrast * 100)}%) saturate(${Math.round(editorState.saturation * 100)}%)`;
  if (edSourceVideo.readyState >= 2) {
    const vw = edSourceVideo.videoWidth || w,
      vh = edSourceVideo.videoHeight || h;
    const scale = Math.min(w / vw, h / vh);
    const dw = vw * scale,
      dh = vh * scale;
    ctx.drawImage(edSourceVideo, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }
  ctx.filter = 'none';
  if (edSafeGuidesCb.checked) {
    ctx.strokeStyle = 'rgba(1, 229, 239, 0.35)';
    ctx.strokeRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84);
  }
  const s = Math.max(0, edSourceVideo.currentTime || 0);
  edTimecodeEl.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  syncTimelineVisuals();
  editorRafId = requestAnimationFrame(drawEditorFrame);
}
function openStudioEditor(jobId, title, playUrl) {
  editorState = {
    jobId,
    inSec: 0,
    outSec: 0,
    brightness: 0,
    contrast: 1,
    saturation: 1,
    fadeInSec: 0,
    fadeOutSec: 0,
    aspect: '16:9',
  };
  editorUndoStack = [];
  editorRedoStack = [];
  editorTitleEl.textContent = `STUDIO EDITOR — ${title}`;
  edStatusEl.textContent = '';
  applyEditorControlsFromState();
  edSourceVideo.src = playUrl;
  edSourceVideo.load();
  editorBackdrop.style.display = 'flex';
  if (editorRafId) cancelAnimationFrame(editorRafId);
  drawEditorFrame();
}
function closeStudioEditor() {
  if (editorRafId) cancelAnimationFrame(editorRafId);
  editorRafId = null;
  edDragMode = null;
  edSourceVideo.pause();
  edSourceVideo.removeAttribute('src');
  editorBackdrop.style.display = 'none';
}
edSourceVideo.addEventListener('loadedmetadata', () => {
  const dur = getEdDuration();
  if (!editorState.outSec || editorState.outSec > dur) editorState.outSec = Number(dur.toFixed(1));
  syncTimelineVisuals();
});
const secFromPointerEvent = (e) => {
  const rect = edTrackWrap.getBoundingClientRect();
  return (
    Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))) * getEdDuration()
  );
};
edInHandle.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  editorUndoStack.push({ ...editorState });
  edDragMode = 'in';
  edInHandle.setPointerCapture(e.pointerId);
});
edOutHandle.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  editorUndoStack.push({ ...editorState });
  edDragMode = 'out';
  edOutHandle.setPointerCapture(e.pointerId);
});
edTrackWrap.addEventListener('pointerdown', (e) => {
  if (e.target === edInHandle || e.target === edOutHandle) return;
  edDragMode = 'playhead';
  edSourceVideo.currentTime = secFromPointerEvent(e);
  syncTimelineVisuals();
});
window.addEventListener('pointermove', (e) => {
  if (!edDragMode) return;
  const dur = getEdDuration(),
    sec = secFromPointerEvent(e);
  if (edDragMode === 'in') {
    editorState.inSec = Number(Math.min(Math.max(0, (editorState.outSec || dur) - 0.5), sec).toFixed(1));
    edSourceVideo.currentTime = editorState.inSec;
  } else if (edDragMode === 'out') {
    editorState.outSec = Number(Math.max(Math.min(dur, (editorState.inSec || 0) + 0.5), sec).toFixed(1));
    edSourceVideo.currentTime = editorState.outSec;
  } else edSourceVideo.currentTime = sec;
  syncTimelineVisuals();
});
window.addEventListener('pointerup', () => {
  edDragMode = null;
});
edCloseBtn.addEventListener('click', closeStudioEditor);
edPlayPauseBtn.addEventListener('click', () => {
  if (edSourceVideo.paused) {
    edSourceVideo.play().catch(() => {});
    edPlayPauseBtn.textContent = 'PAUSE';
  } else {
    edSourceVideo.pause();
    edPlayPauseBtn.textContent = 'PLAY';
  }
});
edStepBackBtn.addEventListener('click', () => {
  edSourceVideo.currentTime = Math.max(0, (edSourceVideo.currentTime || 0) - 1 / 30);
});
edStepFwdBtn.addEventListener('click', () => {
  edSourceVideo.currentTime = (edSourceVideo.currentTime || 0) + 1 / 30;
});
edSplitInBtn.addEventListener('click', () => {
  editorUndoStack.push({ ...editorState });
  editorState.inSec = Number((edSourceVideo.currentTime || 0).toFixed(1));
  syncTimelineVisuals();
});
edSplitOutBtn.addEventListener('click', () => {
  editorUndoStack.push({ ...editorState });
  editorState.outSec = Number((edSourceVideo.currentTime || 0).toFixed(1));
  syncTimelineVisuals();
});
edResetRangeBtn.addEventListener('click', () => {
  editorUndoStack.push({ ...editorState });
  editorState.inSec = 0;
  editorState.outSec = Number(getEdDuration().toFixed(1));
  syncTimelineVisuals();
});
edAspectSelect.addEventListener('change', () => {
  editorUndoStack.push({ ...editorState });
  editorState.aspect = edAspectSelect.value;
  applyEditorControlsFromState();
});
edBright.inp.addEventListener('input', () => {
  editorState.brightness = Number(edBright.inp.value);
});
edContrast.inp.addEventListener('input', () => {
  editorState.contrast = Number(edContrast.inp.value);
});
edSat.inp.addEventListener('input', () => {
  editorState.saturation = Number(edSat.inp.value);
});
edFadeIn.inp.addEventListener('input', () => {
  editorState.fadeInSec = Number(edFadeIn.inp.value);
});
edFadeOut.inp.addEventListener('input', () => {
  editorState.fadeOutSec = Number(edFadeOut.inp.value);
});
edPresetWarm.addEventListener('click', () => {
  editorState.brightness = 0.05;
  editorState.contrast = 1.15;
  editorState.saturation = 1.3;
  applyEditorControlsFromState();
});
edPresetCool.addEventListener('click', () => {
  editorState.brightness = 0;
  editorState.contrast = 1.25;
  editorState.saturation = 1.1;
  applyEditorControlsFromState();
});
edPresetBw.addEventListener('click', () => {
  editorState.brightness = 0;
  editorState.contrast = 1.2;
  editorState.saturation = 0;
  applyEditorControlsFromState();
});
edPresetReset.addEventListener('click', () => {
  editorState.brightness = 0;
  editorState.contrast = 1;
  editorState.saturation = 1;
  editorState.fadeInSec = 0;
  editorState.fadeOutSec = 0;
  applyEditorControlsFromState();
});
edUndoBtn.addEventListener('click', () => {
  if (!editorUndoStack.length) return;
  editorRedoStack.push({ ...editorState });
  editorState = editorUndoStack.pop();
  applyEditorControlsFromState();
});
edRedoBtn.addEventListener('click', () => {
  if (!editorRedoStack.length) return;
  editorUndoStack.push({ ...editorState });
  editorState = editorRedoStack.pop();
  applyEditorControlsFromState();
});
edOpenExportBtn.addEventListener('click', async () => {
  if (!editorState.jobId) return;
  edStatusEl.textContent = 'Exporting graded clip...';
  const r = await fetch(
    `${STREAM_SERVER}/api/yt/downloads/${encodeURIComponent(editorState.jobId)}/edit`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'grade',
        startSec: editorState.inSec,
        endSec: editorState.outSec,
        brightness: editorState.brightness,
        contrast: editorState.contrast,
        saturation: editorState.saturation,
        aspect: editorState.aspect,
        fadeInSec: editorState.fadeInSec,
        fadeOutSec: editorState.fadeOutSec,
      }),
    }
  );
  edStatusEl.textContent = r.ok ? 'Queued in Downloads!' : 'Export failed';
  if (r.ok) loadLinkDownloads(true);
});

// Playback, Subtitles & Storage
let jassubInstance = null,
  srtCues = [],
  subtitleTracks = [],
  activeSubtitleId = 'off',
  selectedAudioStreamIndex = '',
  subtitleOffsetSec = Number(appSettings.subOffset || 0);
let isPlaying = false,
  isScrubbing = false,
  currentTorrentHash = null,
  currentFileIndex = null,
  currentTorrentData = null,
  baseSeekOffset = 0,
  seekToken = 0,
  autoPlayedKey = null,
  pollTimer = null,
  subRafId = null,
  controlsHideTimer = null;

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}
function formatDurationClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
function setStatusText(msg) {
  if (statusEl) statusEl.textContent = msg;
}
function updateStorageDisplay(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return;
  storageBadgeEl.textContent = `DISK: ${formatBytes(bytes)}`;
  const warnBytes = (appSettings.quotaWarnGb || 0) * 1024 ** 3;
  quotaWarnBadge.style.display = warnBytes > 0 && bytes >= warnBytes ? 'inline-flex' : 'none';
}
async function refreshServerStorage() {
  try {
    const r = await fetch(`${STREAM_SERVER}/api/health`);
    if (r.ok) {
      const d = await r.json();
      if (typeof d.storageUsedBytes === 'number') updateStorageDisplay(d.storageUsedBytes);
      if (d.torrentDownloadDir && d.linkDownloadDir) {
        diskPathSub.textContent =
          d.torrentDownloadDir === d.linkDownloadDir
            ? `Shared Folder: ${d.torrentDownloadDir}`
            : `Torrents: ${d.torrentDownloadDir} | Links: ${d.linkDownloadDir}`;
      }
    }
  } catch {}
}

function showPlayerControls() {
  playerBar.style.opacity = '1';
  playerBar.style.pointerEvents = 'auto';
  if (stageEl) stageEl.style.cursor = 'default';
}
function hidePlayerControls() {
  if (
    !isPlaying ||
    activeVideo.paused ||
    isScrubbing ||
    episodesDrawer.style.display === 'flex' ||
    subPopover.style.display === 'flex'
  ) {
    showPlayerControls();
    return;
  }
  playerBar.style.opacity = '0';
  playerBar.style.pointerEvents = 'none';
  if (stageEl) stageEl.style.cursor = 'none';
}
function resetControlsHideTimer() {
  showPlayerControls();
  if (controlsHideTimer) clearTimeout(controlsHideTimer);
  if (isPlaying && !activeVideo.paused) controlsHideTimer = setTimeout(hidePlayerControls, 2500);
}
if (stageEl) {
  stageEl.addEventListener('mousemove', resetControlsHideTimer);
  stageEl.addEventListener('mouseleave', () => {
    if (isPlaying && !activeVideo.paused) hidePlayerControls();
  });
}

function parseSrtOrVtt(text) {
  const cues = [];
  for (const block of text.replace(/\r/g, '').trim().split(/\n\n+/)) {
    const lines = block.split('\n');
    const tl = lines.find((l) => l.includes('-->'));
    if (!tl) continue;
    const [s, e] = tl.split('-->').map((x) => x.trim());
    const toSec = (t) => {
      const p = t.replace(',', '.').split(':').map(Number);
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
    };
    cues.push({ start: toSec(s), end: toSec(e), text: lines.slice(lines.indexOf(tl) + 1).join('<br>') });
  }
  return cues;
}
function updateSubtitles(rawMediaTime) {
  const t = Math.max(0, (rawMediaTime || 0) + subtitleOffsetSec);
  if (jassubInstance?.setCurrentTime) jassubInstance.setCurrentTime(t);
  if (srtCues.length && subOverlay) {
    const active = srtCues.find((c) => t >= c.start && t <= c.end);
    subOverlay.innerHTML = active ? active.text : '';
  }
}
async function activateSubtitleTrack(trackId) {
  activeSubtitleId = trackId;
  if (jassubInstance) {
    try {
      jassubInstance.destroy();
    } catch {}
    jassubInstance = null;
  }
  srtCues = [];
  if (subOverlay) subOverlay.innerHTML = '';
  positionSubtitleOverlay();
  if (trackId === 'off') return;
  const track = subtitleTracks.find((t) => t.id === trackId);
  if (!track) return;
  if (track.type === 'ass')
    jassubInstance = new JASSUB({
      video: activeVideo,
      subUrl: track.url,
      workerUrl: `${window.location.origin}/jassub-worker.js`,
      wasmUrl: `${window.location.origin}/jassub-worker.wasm`,
    });
  else if (track.type === 'vtt_url') {
    try {
      const r = await fetch(track.url);
      if (r.ok) srtCues = parseSrtOrVtt(await r.text());
    } catch {}
  } else srtCues = track.cues || [];
  updateSubtitles(baseSeekOffset + (activeVideo.currentTime || 0));
}
function refreshSubtitleDropdown() {
  subTrackSelect.innerHTML = '<option value="off">Subtitles: Off</option>';
  for (const t of subtitleTracks) {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = t.label || t.name;
    if (t.id === activeSubtitleId) o.selected = true;
    subTrackSelect.appendChild(o);
  }
}
async function loadMediaTracksForFile(infoHash, fileIndex, metaFiles = []) {
  audioTrackSelect.innerHTML = '<option value="">Default Audio</option>';
  selectedAudioStreamIndex = '';
  subtitleTracks = subtitleTracks.filter((t) => !t.embedded && !t.torrentExternal);
  let firstId = null;
  for (const sf of metaFiles.filter((f) => f?.isSubtitle && !f.deleted && f.url)) {
    const id = `tsub-${infoHash}-${sf.index}`;
    const ext = String(sf.name || '').split('.').pop().toLowerCase();
    subtitleTracks.push({
      id,
      name: sf.name,
      label: `[Torrent Sub] ${sf.name}`,
      type: ext === 'ass' || ext === 'ssa' ? 'ass' : 'vtt_url',
      torrentExternal: true,
      url: `${STREAM_SERVER}${sf.url}`,
    });
    if (!firstId) firstId = id;
  }
  try {
    const r = await fetch(
      `${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/tracks?fileIndex=${fileIndex}`
    );
    if (r.ok) {
      const d = await r.json();
      for (const a of d.audioTracks || []) {
        const o = document.createElement('option');
        o.value = String(a.streamIndex);
        o.textContent = `Audio #${a.streamIndex} [${a.language}] (${a.codec})`;
        audioTrackSelect.appendChild(o);
      }
      for (const s of d.subtitleTracks || []) {
        const id = `emb-${infoHash}-${fileIndex}-${s.streamIndex}`;
        subtitleTracks.push({
          id,
          name: s.title || `Sub #${s.streamIndex}`,
          label: `[Embedded] Sub #${s.streamIndex} [${s.language}]`,
          type: 'vtt_url',
          embedded: true,
          url: `${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/subtitle?fileIndex=${fileIndex}&subIndex=${s.streamIndex}&t=${Math.max(0, Math.floor(baseSeekOffset))}`,
        });
        if (!firstId) firstId = id;
      }
    }
  } catch {}
  if (appSettings.autoSelectFirstSub && firstId) {
    activeSubtitleId = firstId;
    refreshSubtitleDropdown();
    await activateSubtitleTrack(firstId);
  } else refreshSubtitleDropdown();
}
async function ingestSubtitleFiles(fileList) {
  for (const file of Array.from(fileList || [])) {
    const ext = file.name.split('.').pop().toLowerCase();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    subtitleTracks.push(
      ext === 'ass' || ext === 'ssa'
        ? { id, name: file.name, type: 'ass', url: URL.createObjectURL(file) }
        : { id, name: file.name, type: 'srt', cues: parseSrtOrVtt(await file.text()) }
    );
    activeSubtitleId = id;
  }
  refreshSubtitleDropdown();
  await activateSubtitleTrack(activeSubtitleId);
}

function renderProviderResults(items = []) {
  const t = THEMES[appSettings.theme] || THEMES.dark;
  providerResultsEl.innerHTML = '';
  if (!items.length) {
    providerResultsEl.innerHTML = '<div style="font-size:15px;">No matching results.</div>';
    return;
  }
  for (const item of items) {
    const card = document.createElement('div');
    card.style.cssText = `display:flex;flex-direction:column;gap:12px;background:${t.surfaceBg};color:${t.text};border:1px solid ${t.borderMuted};padding:12px;`;
    const topTier = document.createElement('div');
    topTier.style.cssText = 'display:flex;gap:14px;align-items:flex-start;';
    if (item.image) {
      const img = document.createElement('img');
      img.src = item.image;
      img.loading = 'lazy';
      img.style.cssText =
        'width:96px;height:138px;object-fit:cover;flex-shrink:0;background:#05070A;';
      topTier.appendChild(img);
    }
    const info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;';
    const title = document.createElement('div');
    title.textContent = item.title;
    title.style.cssText = 'font-size:16px;font-weight:700;line-height:1.35;';
    const meta = document.createElement('div');
    meta.textContent = [
      `[${item.source}]`,
      item.year || '',
      item.rating > 0 ? `★ ${item.rating}` : '',
      item.size > 0 ? formatBytes(item.size) : '',
      item.seeders > 0 ? `S:${item.seeders}` : '',
    ]
      .filter(Boolean)
      .join(' • ');
    meta.style.cssText = `font-size:14px;color:${t.muted};`;
    info.append(title, meta);
    topTier.appendChild(info);
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;';
    const detBtn = document.createElement('button');
    detBtn.type = 'button';
    detBtn.textContent = 'DETAILS';
    detBtn.style.cssText = `background:${t.cardBg};color:${t.badgeNeon};border:1px solid ${t.badgeNeon};padding:8px 14px;font-size:14px;font-weight:700;cursor:pointer;`;
    detBtn.addEventListener('click', () => openDetailsModal(item));
    actions.appendChild(detBtn);
    if (item.magnet) {
      const sBtn = document.createElement('button');
      sBtn.type = 'button';
      sBtn.textContent = 'STREAM';
      sBtn.style.cssText = `background:${t.accent};color:${t.accentText};border:none;padding:8px 16px;font-size:14px;font-weight:800;cursor:pointer;`;
      sBtn.addEventListener('click', () => {
        magnetInput.value = item.magnet;
        handleAddTorrent({ magnet: item.magnet, meta: item });
      });
      actions.appendChild(sBtn);
    }
    card.append(topTier, actions);
    providerResultsEl.appendChild(card);
  }
}

function renderTorrentFiles(data) {
  const t = THEMES[appSettings.theme] || THEMES.dark;
  currentTorrentData = data;
  if (typeof data?.storageUsedBytes === 'number') updateStorageDisplay(data.storageUsedBytes);
  const files = Array.isArray(data?.files) ? data.files : [];
  const pct = ((data?.progress || 0) * 100).toFixed(1);
  torrentTitleEl.textContent = data?.name || 'ACTIVE TORRENT';
  metricsTextEl.textContent = `PEERS: ${data?.numPeers ?? 0} | DL: ${formatBytes(data?.downloadSpeed || 0)}/s | ${formatBytes(data?.downloaded || 0)} / ${formatBytes(data?.totalLength || 0)} (${pct}%)`;
  progressFill.style.width = `${Math.min(100, Number(pct))}%`;
  fileListEl.innerHTML = '';
  for (const f of files) {
    const row = document.createElement('div');
    row.style.cssText = `display:flex;justify-content:space-between;align-items:center;gap:10px;background:${t.surfaceBg};border:1px solid ${f.index === currentFileIndex ? t.accentNeon : t.borderMuted};padding:8px 12px;font-size:14px;`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${f.isSubtitle ? '[SUB] ' : ''}${f.name}`;
    btn.style.cssText = `background:transparent;color:${t.text};border:none;text-align:left;cursor:pointer;flex:1;`;
    btn.addEventListener('click', () => {
      if (f.isSubtitle) {
        const id = `tsub-${data.infoHash}-${f.index}`;
        if (subtitleTracks.some((x) => x.id === id)) {
          activateSubtitleTrack(id);
          refreshSubtitleDropdown();
        }
      } else playTorrentFile(data.infoHash, f.index, f.name);
    });
    const sz = document.createElement('span');
    sz.textContent = formatBytes(f.length);
    sz.style.color = t.accentNeon;
    row.append(btn, sz);
    fileListEl.appendChild(row);
  }
}

async function playTorrentFile(infoHash, fileIndex, fileName) {
  const r = await fetch(`${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/files`).catch(
    () => null
  );
  if (!r?.ok) return;
  const d = await r.json();
  const files = d.files || [];
  if (!files[fileIndex]) return;
  currentTorrentHash = infoHash;
  currentFileIndex = fileIndex;
  isPlaying = true;
  baseSeekOffset = 0;
  if (subOverlay) subOverlay.innerHTML = '';
  activeVideo.style.display = 'block';
  activeVideo.style.opacity = '1';
  activeVideo.style.zIndex = '6';
  activeVideo.playbackRate = Number(speedSelect.value) || 1;
  await loadMediaTracksForFile(infoHash, fileIndex, files);
  renderTorrentFiles(d);
  activeVideo.src = `${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/stream?fileIndex=${fileIndex}&t=0`;
  activeVideo.load();
  activeVideo.play().catch(() => {});
  setStatusText(`Streaming: ${fileName || files[fileIndex].name}`);
  if (subRafId) cancelAnimationFrame(subRafId);
  const loop = () => {
    if (!activeVideo.paused) updateSubtitles(baseSeekOffset + (activeVideo.currentTime || 0));
    subRafId = requestAnimationFrame(loop);
  };
  subRafId = requestAnimationFrame(loop);
}

async function seekTorrentTo(targetSec) {
  if (!currentTorrentHash || currentFileIndex === null) return;
  const myToken = ++seekToken;
  const clamped = Math.max(0, Math.floor(targetSec));
  baseSeekOffset = clamped;
  if (subOverlay) subOverlay.innerHTML = '';
  standbyVideo.pause();
  standbyVideo.style.zIndex = '6';
  standbyVideo.style.display = 'block';
  standbyVideo.style.opacity = '0';
  const onReady = async () => {
    if (myToken !== seekToken) return;
    standbyVideo.playbackRate = Number(speedSelect.value) || 1;
    try {
      await standbyVideo.play();
    } catch {}
    standbyVideo.style.opacity = '1';
    activeVideo.style.zIndex = '5';
    const old = activeVideo;
    activeVideo = standbyVideo;
    standbyVideo = old;
    old.pause();
    old.removeAttribute('src');
    old.style.display = 'none';
    old.style.opacity = '0';
    updateSubtitles(clamped);
  };
  standbyVideo.addEventListener('canplay', onReady, { once: true });
  standbyVideo.src = `${STREAM_SERVER}/torrents/${encodeURIComponent(currentTorrentHash)}/stream?fileIndex=${currentFileIndex}&t=${clamped}`;
  standbyVideo.load();
}

async function handleAddTorrent(payload, opts = { autoStream: true }) {
  setStatusText('Adding torrent & prioritizing subtitles...');
  const customTorrentDir = appSettings.useCustomTorrentDir
    ? appSettings.customTorrentDir.trim()
    : '';
  const isFd = payload instanceof FormData;
  if (isFd) {
    payload.append('allowedExtensions', JSON.stringify(appSettings.allowedExtensions));
    if (customTorrentDir) payload.append('customDownloadDir', customTorrentDir);
  } else {
    payload.allowedExtensions = appSettings.allowedExtensions;
    if (customTorrentDir) payload.customDownloadDir = customTorrentDir;
  }
  const r = await fetch(`${STREAM_SERVER}/torrents/add`, {
    method: 'POST',
    headers: isFd ? undefined : { 'Content-Type': 'application/json' },
    body: isFd ? payload : JSON.stringify(payload),
  });
  const d = await r.json();
  if (!r.ok) {
    setStatusText(`Torrent error: ${d.error || r.status}`);
    return;
  }
  renderTorrentFiles(d);
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const fr = await fetch(`${STREAM_SERVER}/torrents/${encodeURIComponent(d.infoHash)}/files`);
      if (!fr.ok) return;
      const fd = await fr.json();
      renderTorrentFiles(fd);
      const vid = (fd.files || []).find((f) => /\.(mkv|mp4|webm|avi|mov|m4v)$/i.test(f.name) && !f.deleted);
      if (
        opts.autoStream &&
        vid &&
        autoPlayedKey !== `${fd.infoHash}:${vid.index}` &&
        ((fd.numPeers || 0) > 0 || (fd.progress || 0) > 0)
      ) {
        autoPlayedKey = `${fd.infoHash}:${vid.index}`;
        await playTorrentFile(fd.infoHash, vid.index, vid.name);
      }
    } catch {}
  }, 1200);
}

async function runProviderSearch() {
  const q = searchInput.value.trim();
  if (!q) return;
  providerStatusEl.textContent = `Searching (${appSettings.enabledProviders.join(', ')}) for "${q}"...`;
  const r = await fetch(
    `${STREAM_SERVER}/api/providers/search?q=${encodeURIComponent(q)}&providers=${encodeURIComponent(appSettings.enabledProviders.join(','))}`
  );
  const d = await r.json();
  if (!r.ok) {
    providerStatusEl.textContent = d.error || 'Search failed.';
    return;
  }
  const imdbNote = d.imdbResolved ? ` • IMDb → "${d.resolvedTitle}"` : '';
  providerStatusEl.textContent = `Found ${d.results?.length || 0} result(s)${imdbNote}`;
  lastProviderItems = d.results || [];
  applySearchFiltersAndRender();
}

async function loadTorrentsQueue() {
  const r = await fetch(`${STREAM_SERVER}/torrents`);
  if (!r.ok) return;
  const d = await r.json();
  updateStorageDisplay(d.storageUsedBytes);
  queueListEl.innerHTML =
    (d.torrents || [])
      .map(
        (t) =>
          `<div style="padding:10px 12px;border:1px solid rgba(1,229,239,0.2);">${t.name || t.infoHash} — ${((t.progress || 0) * 100).toFixed(1)}%</div>`
      )
      .join('') || '<div>No active torrents.</div>';
}
async function loadDiskFileManager() {
  const r = await fetch(`${STREAM_SERVER}/api/storage/files`);
  if (!r.ok) return;
  const d = await r.json();
  updateStorageDisplay(d.storageUsedBytes);
  diskTreeEl.innerHTML =
    (d.items || [])
      .map(
        (it) =>
          `<div style="padding:8px 12px;border:1px solid rgba(1,229,239,0.2);">[${it.bucket}] ${it.name} (${formatBytes(it.size)})</div>`
      )
      .join('') || '<div>No files on disk.</div>';
}
function renderHistoryView() {
  historyListEl.innerHTML = '<div>Watch history stored locally per torrent.</div>';
}

function togglePlayPause() {
  if (!activeVideo.src) return;
  if (activeVideo.paused) {
    activeVideo.play().catch(() => {});
    isPlaying = true;
  } else {
    activeVideo.pause();
    isPlaying = false;
  }
  barPlayBtn.innerHTML = '';
  barPlayBtn.appendChild(isPlaying && !activeVideo.paused ? ICONS.pause() : ICONS.play());
  resetControlsHideTimer();
}
function toggleFullscreen() {
  if (!stageEl) return;
  if (!document.fullscreenElement) stageEl.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
}

episodesBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  subPopover.style.display = 'none';
  episodesDrawer.style.display = episodesDrawer.style.display === 'flex' ? 'none' : 'flex';
});
ccBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  episodesDrawer.style.display = 'none';
  subPopover.style.display = subPopover.style.display === 'flex' ? 'none' : 'flex';
});
popAddSubBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  multiSubInput.click();
});
multiSubInput.addEventListener('change', (e) => ingestSubtitleFiles(e.target.files));
subTrackSelect.addEventListener('change', (e) => activateSubtitleTrack(e.target.value));
offsetInput.addEventListener('input', () => {
  subtitleOffsetSec = Number(offsetInput.value) || 0;
  appSettings.subOffset = subtitleOffsetSec;
  saveSettings(appSettings);
  updateSubtitles(baseSeekOffset + (activeVideo.currentTime || 0));
});
colorInput.addEventListener('input', () => {
  appSettings.subColor = colorInput.value;
  saveSettings(appSettings);
  positionSubtitleOverlay();
  if (subOverlay) subOverlay.style.color = colorInput.value;
});
shadowCheckbox.addEventListener('change', () => {
  appSettings.subShadow = shadowCheckbox.checked;
  saveSettings(appSettings);
});
seekSlider.addEventListener('pointerdown', () => {
  isScrubbing = true;
});
seekSlider.addEventListener('change', () => {
  isScrubbing = false;
  seekTorrentTo(Number(seekSlider.value));
});
back10Btn.addEventListener('click', () =>
  seekTorrentTo(baseSeekOffset + (activeVideo.currentTime || 0) - 10)
);
fwd10Btn.addEventListener('click', () =>
  seekTorrentTo(baseSeekOffset + (activeVideo.currentTime || 0) + 10)
);
fullscreenBtn.addEventListener('click', toggleFullscreen);
barPlayBtn.addEventListener('click', togglePlayPause);
cleanTempBtn.addEventListener('click', async () => {
  const r = await fetch(`${STREAM_SERVER}/api/storage/clean-temp`, { method: 'POST' });
  if (r.ok) {
    const d = await r.json();
    setStatusText(`Cleaned ${d.removed || 0} temp file(s).`);
    loadDiskFileManager();
  }
});
refreshDiskBtn.addEventListener('click', loadDiskFileManager);
refreshQueueBtn.addEventListener('click', loadTorrentsQueue);
queueAddBtn.addEventListener('click', () => {
  const m = queueMagnetInput.value.trim();
  if (!m) return;
  queueMagnetInput.value = '';
  handleAddTorrent({ magnet: m }, { autoStream: false });
});

document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable)
    return;
  if (editorBackdrop.style.display === 'flex') {
    if (e.code === 'Space') {
      e.preventDefault();
      edPlayPauseBtn.click();
    } else if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      edSplitInBtn.click();
    } else if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      edSplitOutBtn.click();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      edStepBackBtn.click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      edStepFwdBtn.click();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      edUndoBtn.click();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      edRedoBtn.click();
    }
    return;
  }
  if (appSettings.offlineMode) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    seekTorrentTo(baseSeekOffset + (activeVideo.currentTime || 0) - 10);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    seekTorrentTo(baseSeekOffset + (activeVideo.currentTime || 0) + 10);
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    toggleFullscreen();
  }
});

searchBtn.addEventListener('click', runProviderSearch);
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runProviderSearch();
});
addMagnetBtn.addEventListener('click', () => {
  const m = magnetInput.value.trim();
  if (m) handleAddTorrent({ magnet: m });
});
torrentFileInput.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) {
    const fd = new FormData();
    fd.append('torrentFile', f);
    handleAddTorrent(fd);
  }
});

applyTheme();
refreshSubtitleDropdown();
syncDownloadDirWithServer().then(refreshServerStorage);
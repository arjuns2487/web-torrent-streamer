import { create } from 'zustand';

export type ClipKind = 'video' | 'text' | 'audio';
export type FilterPreset = 'none' | 'vivid' | 'bw' | 'warm' | 'vintage';
export type AspectRatio = '16:9' | '9:16' | '1:1';

export interface TimelineClip {
  id: string;
  kind: ClipKind;
  name: string;
  src?: string;
  start: number; // timeline start (sec)
  duration: number; // clip length (sec)
  trimStart: number; // source offset (sec)
  speed: number;
  volume: number;
  filter: FilterPreset;
  fitMode: 'fit' | 'fill';
  // Text overlay fields
  text?: string;
  x?: number; // 0..1 normalized
  y?: number; // 0..1 normalized
  fontStyle?: 'modern' | 'bold' | 'handwriting';
  color?: string;
  bgPill?: boolean;
  // Audio fades
  fadeIn?: boolean;
  fadeOut?: boolean;
}

interface Snapshot {
  clips: TimelineClip[];
  selectedId: string | null;
}

interface EditorState {
  projectTitle: string;
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  selectedId: string | null;
  playhead: number;
  isPlaying: boolean;
  zoom: number; // px per second
  past: Snapshot[];
  future: Snapshot[];
  setTitle: (title: string) => void;
  setAspectRatio: (ar: AspectRatio) => void;
  setPlayhead: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setZoom: (zoom: number) => void;
  selectClip: (id: string | null) => void;
  addClip: (clip: TimelineClip) => void;
  updateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  splitAtPlayhead: () => void;
  deleteSelectedRipple: () => void;
  undo: () => void;
  redo: () => void;
}

const SAMPLE_CLIPS: TimelineClip[] = [
  {
    id: 'vid-1',
    kind: 'video',
    name: 'Sample Clip 01',
    start: 0,
    duration: 8,
    trimStart: 0,
    speed: 1,
    volume: 1,
    filter: 'none',
    fitMode: 'fit',
  },
  {
    id: 'txt-1',
    kind: 'text',
    name: 'Intro Title',
    start: 1,
    duration: 4,
    trimStart: 0,
    speed: 1,
    volume: 1,
    filter: 'none',
    fitMode: 'fit',
    text: 'CapCut Speed Edit',
    x: 0.5,
    y: 0.2,
    fontStyle: 'bold',
    color: '#FFFFFF',
    bgPill: true,
  },
  {
    id: 'aud-1',
    kind: 'audio',
    name: 'Lo-Fi Beat',
    start: 0,
    duration: 8,
    trimStart: 0,
    speed: 1,
    volume: 0.7,
    filter: 'none',
    fitMode: 'fit',
    fadeIn: true,
    fadeOut: true,
  },
];

function rippleSort(clips: TimelineClip[]): TimelineClip[] {
  const byKind: Record<ClipKind, TimelineClip[]> = { video: [], text: [], audio: [] };
  for (const c of clips) byKind[c.kind].push({ ...c });
  const out: TimelineClip[] = [];
  for (const kind of ['video', 'audio'] as ClipKind[]) {
    const list = byKind[kind].sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const c of list) {
      c.start = Math.max(cursor, c.start);
      cursor = c.start + c.duration;
      out.push(c);
    }
  }
  out.push(...byKind.text);
  return out;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  projectTitle: 'Untitled Edit',
  aspectRatio: '9:16',
  clips: SAMPLE_CLIPS,
  selectedId: 'vid-1',
  playhead: 0,
  isPlaying: false,
  zoom: 48,
  past: [],
  future: [],

  setTitle: (projectTitle) => set({ projectTitle }),
  setAspectRatio: (aspectRatio) => set({ aspectRatio }),
  setPlayhead: (playhead) => set({ playhead: Math.max(0, playhead) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setZoom: (zoom) => set({ zoom: Math.max(20, Math.min(140, zoom)) }),
  selectClip: (selectedId) => set({ selectedId }),

  addClip: (clip) => {
    const { clips, past } = get();
    set({
      past: [...past.slice(-29), { clips, selectedId: get().selectedId }],
      future: [],
      clips: [...clips, clip],
      selectedId: clip.id,
    });
  },

  updateClip: (id, patch, recordHistory = true) => {
    const { clips, past, selectedId } = get();
    const nextClips = clips.map((c) => (c.id === id ? { ...c, ...patch } : c));
    set({
      ...(recordHistory ? { past: [...past.slice(-29), { clips, selectedId }], future: [] } : {}),
      clips: nextClips,
    });
  },

  splitAtPlayhead: () => {
    const { clips, selectedId, playhead, past } = get();
    const target = clips.find((c) => c.id === selectedId);
    if (!target) return;
    const rel = playhead - target.start;
    if (rel <= 0.15 || rel >= target.duration - 0.15) return;

    const first: TimelineClip = { ...target, duration: Number(rel.toFixed(2)) };
    const second: TimelineClip = {
      ...target,
      id: `${target.id}-split-${Date.now().toString(36)}`,
      start: Number(playhead.toFixed(2)),
      duration: Number((target.duration - rel).toFixed(2)),
      trimStart: Number((target.trimStart + rel).toFixed(2)),
    };

    set({
      past: [...past.slice(-29), { clips, selectedId }],
      future: [],
      clips: clips.flatMap((c) => (c.id === target.id ? [first, second] : [c])),
      selectedId: second.id,
    });
  },

  deleteSelectedRipple: () => {
    const { clips, selectedId, past } = get();
    if (!selectedId) return;
    const target = clips.find((c) => c.id === selectedId);
    const remaining = clips.filter((c) => c.id !== selectedId);
    const nextClips = target?.kind === 'text' ? remaining : rippleSort(remaining);
    set({
      past: [...past.slice(-29), { clips, selectedId }],
      future: [],
      clips: nextClips,
      selectedId: nextClips[0]?.id ?? null,
    });
  },

  undo: () => {
    const { past, future, clips, selectedId } = get();
    if (!past.length) return;
    const prev = past[past.length - 1];
    set({
      past: past.slice(0, -1),
      future: [{ clips, selectedId }, ...future],
      clips: prev.clips,
      selectedId: prev.selectedId,
    });
  },

  redo: () => {
    const { past, future, clips, selectedId } = get();
    if (!future.length) return;
    const next = future[0];
    set({
      past: [...past, { clips, selectedId }],
      future: future.slice(1),
      clips: next.clips,
      selectedId: next.selectedId,
    });
  },
}));
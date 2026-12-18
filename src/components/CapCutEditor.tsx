'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Music,
  Pause,
  Play,
  Redo2,
  Scissors,
  Sliders,
  Trash2,
  Type,
  Undo2,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditorStore, type AspectRatio, type FilterPreset, type TimelineClip } from '../store/editorStore';

const FILTER_CSS: Record<FilterPreset, string> = {
  none: 'none',
  vivid: 'saturate(1.45) contrast(1.12)',
  bw: 'grayscale(1) contrast(1.2)',
  warm: 'sepia(0.28) saturate(1.25)',
  vintage: 'sepia(0.5) contrast(0.92) brightness(0.95)',
};

const ASPECT_BOX: Record<AspectRatio, { w: number; h: number }> = {
  '9:16': { w: 300, h: 533 },
  '16:9': { w: 640, h: 360 },
  '1:1': { w: 460, h: 460 },
};

export function CapCutEditor() {
  const {
    projectTitle,
    aspectRatio,
    clips,
    selectedId,
    playhead,
    isPlaying,
    zoom,
    setTitle,
    setAspectRatio,
    setPlayhead,
    setIsPlaying,
    setZoom,
    selectClip,
    addClip,
    updateClip,
    splitAtPlayhead,
    deleteSelectedRipple,
    undo,
    redo,
  } = useEditorStore();

  const [drawerTab, setDrawerTab] = useState<'media' | 'text' | 'audio' | 'filters'>('media');
  const [exportOpen, setExportOpen] = useState(false);
  const [resolution, setResolution] = useState<'720p' | '1080p'>('1080p');
  const [quality, setQuality] = useState<'standard' | 'high'>('high');
  const [exportPct, setExportPct] = useState<number | null>(null);
  const [draggingText, setDraggingText] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const trimRef = useRef<{ id: string; edge: 'left' | 'right'; startX: number; orig: TimelineClip } | null>(null);

  const selectedClip = useMemo(() => clips.find((c) => c.id === selectedId) ?? null, [clips, selectedId]);
  const totalDuration = useMemo(
    () => Math.max(10, ...clips.map((c) => c.start + c.duration)),
    [clips]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying(!useEditorStore.getState().isPlaying);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        splitAtPlayhead();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedRipple();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelectedRipple, setIsPlaying, splitAtPlayhead, undo]);

  // 60fps Canvas preview loop
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const state = useEditorStore.getState();
      let t = state.playhead;
      if (state.isPlaying) {
        t += dt;
        if (t >= totalDuration) {
          t = 0;
          state.setIsPlaying(false);
        }
        state.setPlayhead(t);
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.fillStyle = '#09090B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const activeVideos = state.clips.filter(
          (c) => c.kind === 'video' && t >= c.start && t <= c.start + c.duration
        );
        for (const vClip of activeVideos) {
          ctx.save();
          ctx.filter = FILTER_CSS[vClip.filter] || 'none';
          const el = vClip.src ? mediaElsRef.current.get(vClip.id) : null;
          if (el && el.readyState >= 2) {
            const targetTime = vClip.trimStart + (t - vClip.start) * vClip.speed;
            if (Math.abs(el.currentTime - targetTime) > 0.15) el.currentTime = targetTime;
            el.playbackRate = vClip.speed;
            if (state.isPlaying && el.paused) el.play().catch(() => {});
            if (!state.isPlaying && !el.paused) el.pause();

            const scale =
              vClip.fitMode === 'fill'
                ? Math.max(canvas.width / el.videoWidth, canvas.height / el.videoHeight)
                : Math.min(canvas.width / el.videoWidth, canvas.height / el.videoHeight);
            const dw = el.videoWidth * scale;
            const dh = el.videoHeight * scale;
            ctx.drawImage(el, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
          } else {
            const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
            grad.addColorStop(0, '#18181B');
            grad.addColorStop(1, '#2563EB');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#E4E4E7';
            ctx.font = '600 20px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(vClip.name, canvas.width / 2, canvas.height / 2);
          }
          ctx.restore();
        }

        const activeTexts = state.clips.filter(
          (c) => c.kind === 'text' && t >= c.start && t <= c.start + c.duration
        );
        for (const tClip of activeTexts) {
          const x = (tClip.x ?? 0.5) * canvas.width;
          const y = (tClip.y ?? 0.5) * canvas.height;
          const label = tClip.text || 'Text';
          ctx.font =
            tClip.fontStyle === 'bold'
              ? '800 32px sans-serif'
              : tClip.fontStyle === 'handwriting'
                ? 'italic 600 30px Georgia, serif'
                : '600 28px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if (tClip.bgPill) {
            const m = ctx.measureText(label);
            ctx.fillStyle = 'rgba(9,9,11,0.78)';
            ctx.fillRect(x - m.width / 2 - 14, y - 24, m.width + 28, 48);
          }
          ctx.fillStyle = tClip.color || '#FFFFFF';
          ctx.fillText(label, x, y);
        }
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [totalDuration]);

  // Drag-to-trim window listeners with snap-to-playhead
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const tr = trimRef.current;
      if (!tr) return;
      const dxSec = (e.clientX - tr.startX) / useEditorStore.getState().zoom;
      const snap = (val: number) =>
        Math.abs(val - useEditorStore.getState().playhead) < 0.25
          ? useEditorStore.getState().playhead
          : val;

      if (tr.edge === 'left') {
        const nextStart = snap(Math.max(0, Math.min(tr.orig.start + tr.orig.duration - 0.5, tr.orig.start + dxSec)));
        const delta = nextStart - tr.orig.start;
        updateClip(
          tr.id,
          {
            start: Number(nextStart.toFixed(2)),
            duration: Number((tr.orig.duration - delta).toFixed(2)),
            trimStart: Number((tr.orig.trimStart + delta).toFixed(2)),
          },
          false
        );
      } else {
        const nextEnd = snap(Math.max(tr.orig.start + 0.5, tr.orig.start + tr.orig.duration + dxSec));
        updateClip(tr.id, { duration: Number((nextEnd - tr.orig.start).toFixed(2)) }, false);
      }
    };
    const onUp = () => {
      trimRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [updateClip]);

  const handleFilesDrop = (files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((file, i) => {
      const url = URL.createObjectURL(file);
      const isAudio = file.type.startsWith('audio/') || file.name.endsWith('.mp3');
      const kind = isAudio ? 'audio' : 'video';
      const clip: TimelineClip = {
        id: `${kind}-${Date.now()}-${i}`,
        kind,
        name: file.name,
        src: url,
        start: playhead,
        duration: 8,
        trimStart: 0,
        speed: 1,
        volume: 1,
        filter: 'none',
        fitMode: 'fit',
      };
      if (kind === 'video') {
        const el = document.createElement('video');
        el.src = url;
        el.muted = true;
        mediaElsRef.current.set(clip.id, el);
      }
      addClip(clip);
    });
  };

  const runExport = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') return;
    setExportPct(10);
    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: quality === 'high' ? 6_000_000 : 2_500_000,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    setPlayhead(0);
    setIsPlaying(true);
    recorder.start();

    const durationMs = Math.min(8000, totalDuration * 1000);
    const startWall = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(95, 10 + ((Date.now() - startWall) / durationMs) * 85);
      setExportPct(Math.round(p));
    }, 200);

    await new Promise<void>((resolve) => {
      setTimeout(() => {
        clearInterval(timer);
        recorder.stop();
        recorder.onstop = () => resolve();
      }, durationMs);
    });

    setIsPlaying(false);
    setExportPct(100);
    const blob = new Blob(chunks, { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${projectTitle.replace(/\s+/g, '-').toLowerCase()}-${resolution}.webm`;
    a.click();
    setTimeout(() => setExportPct(null), 1200);
    setExportOpen(false);
  };

  const boxSize = ASPECT_BOX[aspectRatio];

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#09090B] text-zinc-100 flex flex-col select-none">
      {/* 1. Top Bar (56px) */}
      <header className="h-14 shrink-0 bg-[#121215] border-b border-[#27272A] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold tracking-tight">
          <span className="h-2.5 w-2.5 rounded-full bg-[#00E5FF]" />
          <span>CutLite</span>
        </div>

        <input
          value={projectTitle}
          onChange={(e) => setTitle(e.target.value)}
          className="bg-[#09090B] border border-[#27272A] rounded-md px-3 py-1 text-sm text-center w-56 focus:outline-none focus:border-[#00E5FF]"
        />

        <div className="flex items-center gap-2">
          <button onClick={undo} className="p-2 rounded-md bg-[#09090B] border border-[#27272A] hover:border-[#00E5FF]" title="Undo (Ctrl+Z)">
            <Undo2 className="w-4 h-4" />
          </button>
          <button onClick={redo} className="p-2 rounded-md bg-[#09090B] border border-[#27272A] hover:border-[#00E5FF]" title="Redo">
            <Redo2 className="w-4 h-4" />
          </button>
          <select
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
            className="bg-[#09090B] border border-[#27272A] rounded-md px-2.5 py-1.5 text-xs font-semibold text-[#00E5FF]"
          >
            <option value="9:16">9:16 Reels</option>
            <option value="16:9">16:9 YouTube</option>
            <option value="1:1">1:1 Square</option>
          </select>
          <button
            onClick={() => setExportOpen(true)}
            className="flex items-center gap-1.5 bg-[#00E5FF] text-[#09090B] font-bold text-xs px-3.5 py-2 rounded-md hover:brightness-110"
          >
            <Download className="w-4 h-4" />
            Export
          </button>
        </div>
      </header>

      {/* Middle Area: Left Tool Rail + Drawer (280px) & Center Stage */}
      <div className="flex-1 min-h-0 flex">
        <aside className="w-[280px] shrink-0 bg-[#121215] border-r border-[#27272A] flex">
          <div className="w-12 border-r border-[#27272A] flex flex-col items-center py-3 gap-2">
            {(
              [
                ['media', Film],
                ['text', Type],
                ['audio', Music],
                ['filters', Sliders],
              ] as const
            ).map(([tab, Icon]) => (
              <button
                key={tab}
                onClick={() => setDrawerTab(tab)}
                className={`p-2.5 rounded-md ${drawerTab === tab ? 'bg-[#00E5FF] text-[#09090B]' : 'text-zinc-400 hover:text-white'}`}
                title={tab.toUpperCase()}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>

          <div
            className="flex-1 p-3 overflow-y-auto flex flex-col gap-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilesDrop(e.dataTransfer.files);
            }}
          >
            {drawerTab === 'media' && (
              <>
                <label className="border border-dashed border-[#27272A] hover:border-[#00E5FF] rounded-lg p-4 text-center text-xs text-zinc-400 cursor-pointer">
                  Drop MP4, MOV, WebM, JPG, PNG
                  <input type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={(e) => handleFilesDrop(e.target.files)} />
                </label>
                {clips
                  .filter((c) => c.kind === 'video')
                  .map((c) => (
                    <button
                      key={c.id}
                      onClick={() => selectClip(c.id)}
                      className="text-left p-2.5 rounded-md bg-[#09090B] border border-[#27272A] hover:border-[#00E5FF] text-xs font-medium truncate"
                    >
                      {c.name}
                    </button>
                  ))}
              </>
            )}

            {drawerTab === 'text' && (
              <button
                onClick={() =>
                  addClip({
                    id: `txt-${Date.now()}`,
                    kind: 'text',
                    name: 'Caption',
                    text: 'New Caption',
                    start: playhead,
                    duration: 4,
                    trimStart: 0,
                    speed: 1,
                    volume: 1,
                    filter: 'none',
                    fitMode: 'fit',
                    x: 0.5,
                    y: 0.5,
                    fontStyle: 'modern',
                    color: '#FFFFFF',
                    bgPill: true,
                  })
                }
                className="w-full py-2.5 rounded-md bg-[#7C3AED] text-white text-xs font-bold"
              >
                + Add Text Overlay
              </button>
            )}

            {drawerTab === 'audio' && (
              <button
                onClick={() =>
                  addClip({
                    id: `aud-${Date.now()}`,
                    kind: 'audio',
                    name: 'SFX Track',
                    start: playhead,
                    duration: 5,
                    trimStart: 0,
                    speed: 1,
                    volume: 0.8,
                    filter: 'none',
                    fitMode: 'fit',
                    fadeIn: true,
                    fadeOut: false,
                  })
                }
                className="w-full py-2.5 rounded-md bg-[#059669] text-white text-xs font-bold"
              >
                + Add Audio Clip
              </button>
            )}

            {drawerTab === 'filters' && (
              <div className="grid grid-cols-2 gap-2">
                {(['none', 'vivid', 'bw', 'warm', 'vintage'] as FilterPreset[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => selectedClip && updateClip(selectedClip.id, { filter: f })}
                    className={`py-2 rounded-md text-xs font-semibold capitalize border ${
                      selectedClip?.filter === f
                        ? 'border-[#00E5FF] text-[#00E5FF]'
                        : 'border-[#27272A] text-zinc-300'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* 3. Center Stage + Contextual Floating Properties Pill */}
        <section className="flex-1 min-w-0 flex flex-col items-center justify-center p-4 relative gap-3">
          {selectedClip && (
            <div className="flex items-center gap-2 bg-[#121215] border border-[#27272A] rounded-full px-3 py-1.5 text-xs flex-wrap">
              {(selectedClip.kind === 'video') && (
                <>
                  <select
                    value={selectedClip.speed}
                    onChange={(e) => updateClip(selectedClip.id, { speed: Number(e.target.value) })}
                    className="bg-[#09090B] border border-[#27272A] rounded px-2 py-0.5"
                  >
                    {[0.5, 1, 1.5, 2].map((s) => (
                      <option key={s} value={s}>{s}x</option>
                    ))}
                  </select>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedClip.volume}
                    onChange={(e) => updateClip(selectedClip.id, { volume: Number(e.target.value) })}
                    className="w-20 accent-[#00E5FF]"
                    title="Volume"
                  />
                  <button
                    onClick={() =>
                      updateClip(selectedClip.id, {
                        fitMode: selectedClip.fitMode === 'fit' ? 'fill' : 'fit',
                      })
                    }
                    className="px-2 py-0.5 rounded bg-[#09090B] border border-[#27272A] uppercase"
                  >
                    {selectedClip.fitMode}
                  </button>
                </>
              )}

              {selectedClip.kind === 'text' && (
                <>
                  <input
                    value={selectedClip.text || ''}
                    onChange={(e) => updateClip(selectedClip.id, { text: e.target.value })}
                    className="bg-[#09090B] border border-[#27272A] rounded px-2 py-0.5 w-32"
                  />
                  <select
                    value={selectedClip.fontStyle || 'modern'}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        fontStyle: e.target.value as TimelineClip['fontStyle'],
                      })
                    }
                    className="bg-[#09090B] border border-[#27272A] rounded px-2 py-0.5"
                  >
                    <option value="modern">Modern</option>
                    <option value="bold">Bold</option>
                    <option value="handwriting">Handwriting</option>
                  </select>
                  <input
                    type="color"
                    value={selectedClip.color || '#FFFFFF'}
                    onChange={(e) => updateClip(selectedClip.id, { color: e.target.value })}
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                  <button
                    onClick={() => updateClip(selectedClip.id, { bgPill: !selectedClip.bgPill })}
                    className="px-2 py-0.5 rounded bg-[#09090B] border border-[#27272A]"
                  >
                    Pill
                  </button>
                </>
              )}

              {selectedClip.kind === 'audio' && (
                <>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selectedClip.volume}
                    onChange={(e) => updateClip(selectedClip.id, { volume: Number(e.target.value) })}
                    className="w-24 accent-[#00E5FF]"
                  />
                  <button
                    onClick={() => updateClip(selectedClip.id, { fadeIn: !selectedClip.fadeIn })}
                    className={`px-2 py-0.5 rounded border ${selectedClip.fadeIn ? 'border-[#00E5FF] text-[#00E5FF]' : 'border-[#27272A]'}`}
                  >
                    Fade In
                  </button>
                  <button
                    onClick={() => updateClip(selectedClip.id, { fadeOut: !selectedClip.fadeOut })}
                    className={`px-2 py-0.5 rounded border ${selectedClip.fadeOut ? 'border-[#00E5FF] text-[#00E5FF]' : 'border-[#27272A]'}`}
                  >
                    Fade Out
                  </button>
                </>
              )}
            </div>
          )}

          <div
            ref={stageRef}
            style={{ width: boxSize.w, height: boxSize.h }}
            className="max-w-full max-h-[62vh] bg-[#09090B] border border-[#27272A] rounded-lg overflow-hidden relative flex items-center justify-center"
            onMouseDown={(e) => {
              if (selectedClip?.kind === 'text') setDraggingText(true);
              const rect = stageRef.current?.getBoundingClientRect();
              if (!rect || !selectedClip || selectedClip.kind !== 'text') return;
              updateClip(selectedClip.id, {
                x: Math.max(0.1, Math.min(0.9, (e.clientX - rect.left) / rect.width)),
                y: Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / rect.height)),
              });
            }}
            onMouseMove={(e) => {
              if (!draggingText || !selectedClip || selectedClip.kind !== 'text') return;
              const rect = stageRef.current?.getBoundingClientRect();
              if (!rect) return;
              updateClip(
                selectedClip.id,
                {
                  x: Math.max(0.1, Math.min(0.9, (e.clientX - rect.left) / rect.width)),
                  y: Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / rect.height)),
                },
                false
              );
            }}
            onMouseUp={() => setDraggingText(false)}
          >
            <canvas ref={canvasRef} width={boxSize.w} height={boxSize.h} className="w-full h-full" />
          </div>

          {/* Floating Playback Bar */}
          <div className="flex items-center gap-3 bg-[#121215] border border-[#27272A] rounded-full px-4 py-1.5 text-xs">
            <button onClick={() => setIsPlaying(!isPlaying)} className="text-[#00E5FF]">
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <span className="font-mono text-zinc-300">
              {playhead.toFixed(1)}s / {totalDuration.toFixed(1)}s
            </span>
            <button onClick={() => setZoom(zoom - 12)} className="text-zinc-400 hover:text-white">
              <ZoomOut className="w-4 h-4" />
            </button>
            <button onClick={() => setZoom(zoom + 12)} className="text-zinc-400 hover:text-white">
              <ZoomIn className="w-4 h-4" />
            </button>
            <button onClick={() => stageRef.current?.requestFullscreen?.().catch(() => {})} className="text-zinc-400 hover:text-white">
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>

      {/* 4. Bottom Timeline (240px) */}
      <footer className="h-[240px] shrink-0 bg-[#121215] border-t border-[#27272A] flex flex-col">
        <div className="h-9 px-4 border-b border-[#27272A] flex items-center gap-2 text-xs">
          <button
            onClick={splitAtPlayhead}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#09090B] border border-[#27272A] hover:border-[#00E5FF]"
          >
            <Scissors className="w-3.5 h-3.5" /> Split (S)
          </button>
          <button
            onClick={deleteSelectedRipple}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#09090B] border border-[#27272A] hover:border-rose-500 text-rose-400"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>

        <div
          className="flex-1 overflow-x-auto relative px-4 py-3"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setPlayhead((e.clientX - rect.left - 16) / zoom);
          }}
        >
          {/* Playhead */}
          <div
            style={{ left: `${16 + playhead * zoom}px` }}
            className="top-0 bottom-0 w-0.5 bg-[#00E5FF] absolute z-30 pointer-events-none"
          />

          <div className="flex flex-col gap-2 min-w-full" style={{ width: `${totalDuration * zoom + 80}px` }}>
            {(['text', 'video', 'audio'] as const).map((kind) => {
              const colorClass =
                kind === 'video' ? 'bg-[#2563EB]' : kind === 'text' ? 'bg-[#7C3AED]' : 'bg-[#059669]';
              return (
                <div key={kind} className="h-12 bg-[#09090B] border border-[#27272A] rounded relative">
                  {clips
                    .filter((c) => c.kind === kind)
                    .map((clip) => {
                      const active = clip.id === selectedId;
                      return (
                        <div
                          key={clip.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectClip(clip.id);
                          }}
                          style={{ left: `${clip.start * zoom}px`, width: `${Math.max(36, clip.duration * zoom)}px` }}
                          className={`top-1 bottom-1 absolute rounded ${colorClass} ${
                            active ? 'ring-2 ring-[#00E5FF]' : ''
                          } flex items-center justify-between px-2 text-xs font-semibold text-white cursor-pointer group`}
                        >
                          <span
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              trimRef.current = { id: clip.id, edge: 'left', startX: e.clientX, orig: { ...clip } };
                            }}
                            className="w-1.5 h-full cursor-ew-resize bg-white/40 rounded-l"
                          />
                          <span className="truncate px-1">{clip.name}</span>
                          <span
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              trimRef.current = { id: clip.id, edge: 'right', startX: e.clientX, orig: { ...clip } };
                            }}
                            className="w-1.5 h-full cursor-ew-resize bg-white/40 rounded-r"
                          />
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
      </footer>

      {/* Simple Export Modal */}
      {exportOpen && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50">
          <div className="w-80 bg-[#121215] border border-[#27272A] rounded-lg p-5 flex flex-col gap-4">
            <div className="text-sm font-bold">Export Video</div>
            <select
              value={resolution}
              onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
              className="bg-[#09090B] border border-[#27272A] rounded px-3 py-2 text-sm"
            >
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
            </select>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as 'standard' | 'high')}
              className="bg-[#09090B] border border-[#27272A] rounded px-3 py-2 text-sm"
            >
              <option value="standard">Standard</option>
              <option value="high">High</option>
            </select>
            {exportPct !== null && (
              <div className="w-full h-2 bg-[#09090B] rounded overflow-hidden">
                <div style={{ width: `${exportPct}%` }} className="h-full bg-[#00E5FF] transition-all" />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setExportOpen(false)} className="px-3 py-1.5 text-xs text-zinc-400">
                Cancel
              </button>
              <button
                onClick={runExport}
                className="px-4 py-1.5 rounded bg-[#00E5FF] text-[#09090B] text-xs font-bold"
              >
                Download Video
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
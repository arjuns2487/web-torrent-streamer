import { WebDemuxer } from 'web-demuxer';
import JASSUB from 'jassub';

const STREAM_SERVER =
  import.meta.env.VITE_STREAM_SERVER !== undefined
    ? import.meta.env.VITE_STREAM_SERVER
    : `${window.location.protocol}//${window.location.hostname}:3001`;

const mkvInput = document.getElementById('mkv-input');
const subInput = document.getElementById('sub-input');
const playPauseBtn = document.getElementById('play-pause');
const statusEl = document.getElementById('status');
const canvas = document.getElementById('video-canvas');
const ctx = canvas.getContext('2d');
const subOverlay = document.getElementById('sub-overlay');
const stageEl = document.getElementById('stage');

const videoEl = document.createElement('video');
videoEl.controls = true;
videoEl.playsInline = true;
videoEl.style.position = 'absolute';
videoEl.style.inset = '0';
videoEl.style.width = '100%';
videoEl.style.height = '100%';
videoEl.style.objectFit = 'contain';
videoEl.style.display = 'none';
stageEl.insertBefore(videoEl, canvas);

const torrentPanel = document.createElement('div');
torrentPanel.style.marginTop = '12px';
torrentPanel.style.padding = '10px';
torrentPanel.style.border = '1px solid #333';
torrentPanel.style.borderRadius = '6px';

const magnetRow = document.createElement('div');
magnetRow.style.display = 'flex';
magnetRow.style.gap = '8px';
magnetRow.style.flexWrap = 'wrap';
magnetRow.style.marginBottom = '8px';

const magnetInput = document.createElement('input');
magnetInput.type = 'text';
magnetInput.placeholder = 'Paste magnet:?xt=urn:btih:... link';
magnetInput.style.flex = '1';
magnetInput.style.minWidth = '260px';

const addMagnetBtn = document.createElement('button');
addMagnetBtn.type = 'button';
addMagnetBtn.textContent = 'Load Magnet';

const torrentFileInput = document.createElement('input');
torrentFileInput.type = 'file';
torrentFileInput.accept = '.torrent';

magnetRow.append(magnetInput, addMagnetBtn, torrentFileInput);

const torrentMetaEl = document.createElement('div');
torrentMetaEl.style.fontSize = '13px';
torrentMetaEl.style.marginBottom = '6px';
torrentMetaEl.textContent = 'Drop/select a .torrent file or paste a magnet link.';

const fileListEl = document.createElement('div');
fileListEl.style.display = 'flex';
fileListEl.style.flexDirection = 'column';
fileListEl.style.gap = '4px';
fileListEl.style.maxHeight = '240px';
fileListEl.style.overflowY = 'auto';

torrentPanel.append(magnetRow, torrentMetaEl, fileListEl);
stageEl.parentElement.insertBefore(torrentPanel, stageEl.nextSibling);

let demuxer = null;
let videoDecoder = null;
let audioDecoder = null;
let audioCtx = null;
let jassubInstance = null;
let srtCues = [];
let isPlaying = false;
let useStreamElement = false;
let currentTorrentHash = null;
let currentFileIndex = null;
let autoPlayedKey = null;
let pollTimer = null;
let startTime = 0;
let pauseOffset = 0;
let audioNextTime = 0;
let subRafId = null;

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function isVideoFileName(name = '') {
  return /\.(mkv|mp4|webm|avi|mov|m4v)$/i.test(name);
}

function parseSrtOrVtt(text) {
  const cues = [];
  const blocks = text.replace(/\r/g, '').trim().split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const timeLine = lines.find((l) => l.includes('-->'));
    if (!timeLine) continue;
    const [startStr, endStr] = timeLine.split('-->').map((s) => s.trim());
    const toSec = (t) => {
      const parts = t.replace(',', '.').split(':').map(Number);
      return parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : parts[0] * 60 + parts[1];
    };
    const msg = lines.slice(lines.indexOf(timeLine) + 1).join('<br>');
    cues.push({ start: toSec(startStr), end: toSec(endStr), text: msg });
  }
  return cues;
}

function getCurrentTime() {
  if (useStreamElement) return videoEl.currentTime || 0;
  if (!isPlaying) return pauseOffset;
  return audioCtx ? audioCtx.currentTime - startTime : performance.now() / 1000 - startTime;
}

function updateSubtitles(now) {
  if (jassubInstance) {
    jassubInstance.setCurrentTime(now);
    return;
  }
  if (srtCues.length) {
    const active = srtCues.find((c) => now >= c.start && now <= c.end);
    subOverlay.innerHTML = active ? active.text : '';
  }
}

function startSubLoop() {
  stopSubLoop();
  const tick = () => {
    if (!useStreamElement) return;
    if (!videoEl.paused && !videoEl.ended) {
      updateSubtitles(videoEl.currentTime || 0);
    }
    subRafId = requestAnimationFrame(tick);
  };
  subRafId = requestAnimationFrame(tick);
}

function stopSubLoop() {
  if (subRafId) {
    cancelAnimationFrame(subRafId);
    subRafId = null;
  }
}

function cleanupPlayback() {
  isPlaying = false;
  useStreamElement = false;
  pauseOffset = 0;
  audioNextTime = 0;
  playPauseBtn.disabled = true;
  playPauseBtn.textContent = 'Pause';
  stopSubLoop();

  if (videoDecoder) {
    try { videoDecoder.close(); } catch {}
    videoDecoder = null;
  }
  if (audioDecoder) {
    try { audioDecoder.close(); } catch {}
    audioDecoder = null;
  }
  if (audioCtx) {
    try { audioCtx.close(); } catch {}
    audioCtx = null;
  }
  if (demuxer) {
    try { demuxer.destroy(); } catch {}
    demuxer = null;
  }

  videoEl.pause();
  videoEl.removeAttribute('src');
  videoEl.style.display = 'none';
  canvas.style.display = 'block';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function renderTorrentFiles(data) {
  const files = Array.isArray(data?.files) ? data.files : [];
  const labelName = data.name || (data.infoHash ? `Hash ${data.infoHash.slice(0, 10)}...` : 'Torrent');
  const canStream = files.length > 0 && (data.numPeers > 0 || (data.progress || 0) > 0);
  const peerNote =
    files.length === 0
      ? ' | Fetching magnet metadata via DHT/trackers...'
      : (!canStream ? ' | Waiting for peers (0 peers connected)...' : '');

  torrentMetaEl.textContent =
    `${labelName} | Files: ${files.length} | Peers: ${data.numPeers} | Down: ${formatBytes(data.downloadSpeed)}/s | Total: ${((data.progress || 0) * 100).toFixed(1)}%${peerNote}`;

  fileListEl.innerHTML = '';
  for (const f of files) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const active = data.infoHash === currentTorrentHash && f.index === currentFileIndex;
    btn.style.textAlign = 'left';
    btn.style.padding = '6px 10px';
    btn.style.cursor = 'pointer';
    btn.style.fontWeight = active ? 'bold' : 'normal';
    btn.style.border = active ? '1px solid #4ea1ff' : '1px solid #444';
    btn.style.borderRadius = '4px';
    btn.textContent =
      `${active ? '▶ ' : ''}${f.name} (${formatBytes(f.length)}) — ${((f.progress || 0) * 100).toFixed(1)}%`;

    btn.addEventListener('click', () => {
      playTorrentFile(data.infoHash, f.index, f.name);
    });
    fileListEl.appendChild(btn);
  }
}

function startPollingTorrent(infoHash) {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/files`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.infoHash !== currentTorrentHash) return;
      renderTorrentFiles(data);

      const files = Array.isArray(data.files) ? data.files : [];
      const canStream = files.length > 0 && (data.numPeers > 0 || (data.progress || 0) > 0);
      if (canStream && autoPlayedKey !== `${data.infoHash}:${currentFileIndex ?? 'auto'}`) {
        const target =
          (currentFileIndex !== null && files[currentFileIndex]) ||
          files.find((f) => isVideoFileName(f.name)) ||
          files[0];
        if (target) {
          autoPlayedKey = `${data.infoHash}:${target.index}`;
          await playTorrentFile(data.infoHash, target.index, target.name);
        }
      }
    } catch {}
  }, 1500);
}

async function playTorrentFile(infoHash, fileIndex, fileName) {
  const metaRes = await fetch(`${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/files`).catch(() => null);
  if (!metaRes || !metaRes.ok) {
    statusEl.textContent = 'Torrent not found on server.';
    return;
  }

  const metaData = await metaRes.json();
  const files = Array.isArray(metaData?.files) ? metaData.files : [];
  if (!files[fileIndex]) {
    statusEl.textContent = 'Waiting for torrent metadata/files...';
    renderTorrentFiles(metaData);
    return;
  }

  const canStream = (metaData.numPeers || 0) > 0 || (metaData.progress || 0) > 0;
  if (!canStream) {
    statusEl.textContent = `Waiting for peers on "${fileName || files[fileIndex].name}" (0 peers connected)...`;
    renderTorrentFiles(metaData);
    return;
  }

  cleanupPlayback();
  currentTorrentHash = infoHash;
  currentFileIndex = fileIndex;
  autoPlayedKey = `${infoHash}:${fileIndex}`;
  useStreamElement = true;
  isPlaying = true;

  canvas.style.display = 'none';
  videoEl.style.display = 'block';
  playPauseBtn.disabled = false;
  playPauseBtn.textContent = 'Pause';

  const streamUrl =
    `${STREAM_SERVER}/torrents/${encodeURIComponent(infoHash)}/stream?fileIndex=${encodeURIComponent(fileIndex)}&t=0`;
  statusEl.textContent = `Streaming: ${fileName || files[fileIndex].name}`;
  renderTorrentFiles(metaData);
  videoEl.src = streamUrl;
  startSubLoop();

  try {
    await videoEl.play();
  } catch (err) {
    console.warn('Playback start:', err);
  }
}

async function handleAddTorrent(formDataOrJson) {
  statusEl.textContent = 'Adding torrent & connecting to swarm...';
  const isFormData = formDataOrJson instanceof FormData;
  const res = await fetch(`${STREAM_SERVER}/torrents/add`, {
    method: 'POST',
    headers: isFormData ? undefined : { 'Content-Type': 'application/json' },
    body: isFormData ? formDataOrJson : JSON.stringify(formDataOrJson),
  });

  const data = await res.json();
  if (!res.ok) {
    statusEl.textContent = `Torrent error: ${data.error || res.status}`;
    return;
  }

  currentTorrentHash = data.infoHash;
  currentFileIndex = null;
  autoPlayedKey = null;
  renderTorrentFiles(data);
  startPollingTorrent(data.infoHash);

  const files = Array.isArray(data.files) ? data.files : [];
  const canStream = files.length > 0 && ((data.numPeers || 0) > 0 || (data.progress || 0) > 0);
  if (canStream) {
    const firstVideo = files.find((f) => isVideoFileName(f.name)) || files[0];
    if (firstVideo) {
      await playTorrentFile(data.infoHash, firstVideo.index, firstVideo.name);
    }
  } else if (files.length > 0) {
    statusEl.textContent = `Parsed ${files.length} file(s). Waiting for peers (0 connected)...`;
  } else {
    statusEl.textContent = `Fetching metadata for ${data.infoHash || 'torrent'}...`;
  }
}

addMagnetBtn.addEventListener('click', () => {
  const magnet = magnetInput.value.trim();
  if (!magnet) return;
  handleAddTorrent({ magnet });
});

torrentFileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('torrentFile', file);
  handleAddTorrent(fd);
});

subInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  if (jassubInstance) {
    jassubInstance.destroy();
    jassubInstance = null;
  }
  srtCues = [];
  subOverlay.innerHTML = '';

  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'ass' || ext === 'ssa') {
    const subUrl = URL.createObjectURL(file);
    jassubInstance = new JASSUB({
      canvas,
      subUrl,
      workerUrl: `${window.location.origin}/jassub-worker.js`,
      wasmUrl: `${window.location.origin}/jassub-worker.wasm`,
    });
  } else {
    const text = await file.text();
    srtCues = parseSrtOrVtt(text);
  }
});

mkvInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  cleanupPlayback();
  statusEl.textContent = 'Probing MKV metadata...';

  demuxer = new WebDemuxer({
    wasmFilePath: `${window.location.origin}/web-demuxer.wasm`,
  });

  await demuxer.load(file);
  const info = await demuxer.getMediaInfo();
  const videoConfig = await demuxer.getDecoderConfig('video');
  const audioConfig = await demuxer.getDecoderConfig('audio').catch(() => null);

  canvas.width = videoConfig.codedWidth || 1280;
  canvas.height = videoConfig.codedHeight || 720;

  const subStreams = info.streams.filter((s) => s.codec_type_string === 'subtitle');
  const videoSupport = await VideoDecoder.isConfigSupported(videoConfig);

  if (!videoSupport.supported) {
    statusEl.textContent =
      `Browser VideoDecoder does not support ${videoConfig.codec} (${canvas.width}x${canvas.height}). ` +
      `Use a magnet link / .torrent file above for chunked FFmpeg streaming.`;
    return;
  }

  videoDecoder = new VideoDecoder({
    output: (frame) => {
      const targetTime = frame.timestamp / 1e6;
      const delay = Math.max(0, (targetTime - getCurrentTime()) * 1000);
      setTimeout(() => {
        if (isPlaying) {
          ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
          updateSubtitles(targetTime);
        }
        frame.close();
      }, delay);
    },
    error: (err) => console.error('VideoDecoder error:', err),
  });
  videoDecoder.configure(videoSupport.config || videoConfig);

  statusEl.textContent = `Loaded: ${videoConfig.codec} (${canvas.width}x${canvas.height}) via WebCodecs | Embedded subs: ${subStreams.length}`;

  audioCtx = new AudioContext();
  startTime = audioCtx.currentTime;
  audioNextTime = startTime;
  isPlaying = true;
  playPauseBtn.disabled = false;

  if (audioConfig) {
    const audioSupport = await AudioDecoder.isConfigSupported(audioConfig);
    if (audioSupport.supported) {
      audioDecoder = new AudioDecoder({
        output: (audioData) => {
          const buffer = audioCtx.createBuffer(
            audioData.numberOfChannels,
            audioData.numberOfFrames,
            audioData.sampleRate
          );
          for (let ch = 0; ch < audioData.numberOfChannels; ch++) {
            const channelData = new Float32Array(audioData.numberOfFrames);
            audioData.copyTo(channelData, { planeIndex: ch, format: 'f32-planar' });
            buffer.copyToChannel(channelData, ch);
          }
          const src = audioCtx.createBufferSource();
          src.buffer = buffer;
          src.connect(audioCtx.destination);
          const playAt = Math.max(audioCtx.currentTime, audioNextTime);
          src.start(playAt);
          audioNextTime = playAt + buffer.duration;
          audioData.close();
        },
        error: (err) => console.error('AudioDecoder error:', err),
      });
      audioDecoder.configure(audioSupport.config || audioConfig);
    } else {
      statusEl.textContent += ` | Audio ${audioConfig.codec} unsupported in WebCodecs`;
    }
  }

  streamPackets();
});

async function streamPackets() {
  const videoReader = demuxer.read('video').getReader();
  const audioReader = audioDecoder ? demuxer.read('audio').getReader() : null;

  (async () => {
    while (true) {
      const { done, value } = await videoReader.read();
      if (done || !isPlaying || !videoDecoder || videoDecoder.state !== 'configured') break;
      while (videoDecoder.decodeQueueSize > 15) {
        await new Promise((r) => setTimeout(r, 10));
      }
      videoDecoder.decode(value);
    }
  })();

  if (audioReader) {
    (async () => {
      while (true) {
        const { done, value } = await audioReader.read();
        if (done || !isPlaying || !audioDecoder || audioDecoder.state !== 'configured') break;
        while (audioDecoder.decodeQueueSize > 30) {
          await new Promise((r) => setTimeout(r, 10));
        }
        audioDecoder.decode(value);
      }
    })();
  }
}

playPauseBtn.addEventListener('click', async () => {
  if (useStreamElement) {
    if (videoEl.paused) {
      await videoEl.play();
      isPlaying = true;
      playPauseBtn.textContent = 'Pause';
    } else {
      videoEl.pause();
      isPlaying = false;
      playPauseBtn.textContent = 'Play';
    }
    return;
  }

  if (!audioCtx) return;
  if (isPlaying) {
    pauseOffset = getCurrentTime();
    await audioCtx.suspend();
    isPlaying = false;
    playPauseBtn.textContent = 'Play';
  } else {
    startTime = audioCtx.currentTime - pauseOffset;
    await audioCtx.resume();
    isPlaying = true;
    playPauseBtn.textContent = 'Pause';
  }
});
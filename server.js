import express from 'express';
import multer from 'multer';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import parseTorrent from 'parse-torrent';
import torrentStream from 'torrent-stream';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3001);
const DIST_DIR = path.join(__dirname, 'dist');
const DOWNLOAD_DIR = path.resolve(process.env.DOWNLOAD_DIR || './torrents-data');
const TORRENT_FILES_DIR = path.resolve(process.env.TORRENT_META_DIR || './torrents-meta');

fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
fs.mkdirSync(TORRENT_FILES_DIR, { recursive: true });

const TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.moeking.me:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'http://tracker.opentrackr.org:1337/announce',
];

const upload = multer({ storage: multer.memoryStorage() });
const engines = new Map();

app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function enrichMagnet(magnetUri) {
  const trimmed = String(magnetUri || '').trim();
  if (!/^magnet:\?/i.test(trimmed)) return trimmed;
  const existing = new Set(
    [...trimmed.matchAll(/[?&]tr=([^&]+)/gi)].map((m) => decodeURIComponent(m[1]))
  );
  const additions = TRACKERS.filter((tr) => !existing.has(tr)).map(
    (tr) => `&tr=${encodeURIComponent(tr)}`
  );
  return trimmed + additions.join('');
}

function extractInfoHashFromMagnet(uri) {
  const match = String(uri || '').match(/urn:btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})/i);
  return match ? match[1].toLowerCase() : null;
}

function getEnginePeersCount(engine) {
  if (!engine?.swarm) return 0;
  const wires = Array.isArray(engine.swarm.wires) ? engine.swarm.wires.length : 0;
  const queued = Array.isArray(engine.swarm._peers) ? engine.swarm._peers.length : 0;
  return Math.max(wires, queued);
}

function serializeEntry(infoHash, entry) {
  const engine = entry?.engine;
  const liveFiles = Array.isArray(engine?.files) ? engine.files : [];
  const cachedFiles = Array.isArray(entry?.parsedMeta?.files) ? entry.parsedMeta.files : [];

  const sourceFiles = liveFiles.length > 0 ? liveFiles : cachedFiles;
  const totalBytes =
    sourceFiles.reduce((acc, f) => acc + (f.length || 0), 0) || entry?.totalLength || 0;

  const downloadedBytes = engine?.swarm?.downloaded || 0;
  const downloadSpeed = typeof engine?.swarm?.downloadSpeed === 'function'
    ? engine.swarm.downloadSpeed()
    : 0;
  const numPeers = getEnginePeersCount(engine);
  const name = engine?.torrent?.name || entry?.parsedMeta?.name || '';

  const files = sourceFiles.map((f, index) => {
    const len = f.length || 0;
    const approxProg =
      liveFiles.length > 0 && len > 0
        ? Math.min(1, downloadedBytes / Math.max(1, totalBytes))
        : 0;
    return {
      index,
      name: f.name || path.basename(f.path || `file-${index}`),
      path: f.path || f.name,
      length: len,
      downloaded: Math.min(len, Math.round(len * approxProg)),
      progress: approxProg,
    };
  });

  return {
    infoHash,
    name,
    metadataReady: Boolean(name && files.length > 0),
    progress: totalBytes > 0 ? Math.min(1, downloadedBytes / totalBytes) : 0,
    downloadSpeed,
    numPeers,
    files,
  };
}

function createOrGetEngine(torrentSource, parsedMeta = null) {
  const isMagnet = typeof torrentSource === 'string' && /^magnet:\?/i.test(torrentSource);
  const normalizedSource = isMagnet ? enrichMagnet(torrentSource) : torrentSource;
  const hashHint = (
    parsedMeta?.infoHash ||
    (isMagnet ? extractInfoHashFromMagnet(normalizedSource) : null) ||
    ''
  ).toLowerCase();

  if (hashHint && engines.has(hashHint)) {
    const existing = engines.get(hashHint);
    if (parsedMeta && !existing.parsedMeta) {
      existing.parsedMeta = parsedMeta;
    }
    return { infoHash: hashHint, entry: existing };
  }

  const engine = torrentStream(normalizedSource, {
    path: DOWNLOAD_DIR,
    trackers: TRACKERS,
    dht: true,
    connections: 100,
    uploads: 10,
  });

  const entry = {
    engine,
    parsedMeta,
    totalLength: parsedMeta?.files?.reduce((s, f) => s + (f.length || 0), 0) || 0,
  };

  const resolvedHash = (engine.infoHash || hashHint || `pending-${Date.now()}`).toLowerCase();
  engines.set(resolvedHash, entry);

  engine.on('torrent', (torrent) => {
    const h = (engine.infoHash || resolvedHash).toLowerCase();
    if (!engines.has(h)) engines.set(h, entry);
    entry.totalLength = (torrent.files || []).reduce((s, f) => s + (f.length || 0), 0);
    console.log('[TS] metadata ready:', h, torrent.name, 'files:', (torrent.files || []).length);
  });

  engine.on('ready', () => {
    const h = (engine.infoHash || resolvedHash).toLowerCase();
    if (!engines.has(h)) engines.set(h, entry);
    console.log('[TS] engine ready:', h, 'files:', (engine.files || []).length);
    if (engine.swarm && typeof engine.swarm.on === 'function') {
      engine.swarm.on('wire', (wire) => {
        console.log('[TS] peer wire connected:', wire.remoteAddress || wire.peerId, 'wires:', engine.swarm.wires?.length || 0);
      });
    }
  });

  engine.on('error', (err) => {
    console.error('[TS] engine error:', resolvedHash, err?.message || err);
  });

  return { infoHash: resolvedHash, entry };
}

function pipeFfmpegStream({ inputSource, startSec, req, res }) {
  const args = [
    ...(startSec > 0 ? ['-ss', String(startSec)] : []),
    '-i', 'pipe:0',
    '-map', '0:v:0',
    '-map', '0:a:0?',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-pix_fmt', 'yuv420p',
    '-crf', '24',
    '-c:a', 'aac',
    '-ac', '2',
    '-b:a', '128k',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4',
    'pipe:1',
  ];

  const ff = spawn('ffmpeg', args, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let headersSent = false;
  let stderrTail = '';

  if (inputSource && ff.stdin) {
    inputSource.on('error', (err) => {
      console.error('[TS] file stream error:', err?.message || err);
      ff.kill('SIGKILL');
    });
    inputSource.pipe(ff.stdin);
  }

  ff.stdout.on('data', (chunk) => {
    if (!headersSent) {
      headersSent = true;
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Transfer-Encoding': 'chunked',
        'Cache-Control': 'no-store',
      });
    }
    if (!res.writableEnded) {
      res.write(chunk);
    }
  });

  ff.stdout.on('end', () => {
    if (headersSent && !res.writableEnded) {
      res.end();
    } else if (!headersSent && !res.headersSent) {
      res.status(502).type('text/plain').send(`FFmpeg produced no output: ${stderrTail.slice(-400)}`);
    }
  });

  ff.stderr.on('data', (data) => {
    stderrTail = (stderrTail + data.toString()).slice(-1000);
  });

  ff.on('error', (err) => {
    console.error('ffmpeg spawn error:', err);
    if (!headersSent && !res.headersSent) {
      res.status(500).type('text/plain').send(`FFmpeg error: ${err.message}`);
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  req.on('close', () => {
    ff.kill('SIGKILL');
    if (inputSource && typeof inputSource.destroy === 'function') {
      inputSource.destroy();
    }
  });
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, engines: engines.size });
});

app.post('/torrents/add', upload.single('torrentFile'), async (req, res) => {
  try {
    let parsedMeta = null;
    let torrentSource = null;

    if (req.file?.buffer?.length) {
      const buf = Buffer.from(req.file.buffer);
      torrentSource = buf;

      try {
        const parsed = await parseTorrent(buf);
        if (parsed) {
          parsedMeta = {
            infoHash: (parsed.infoHash || '').toLowerCase(),
            name: parsed.name || req.file.originalname || '',
            files: Array.isArray(parsed.files)
              ? parsed.files.map((f) => ({
                  name: f.name || path.basename(f.path || 'file'),
                  path: f.path || f.name,
                  length: f.length || 0,
                }))
              : [],
          };
        }
      } catch (err) {
        console.warn('[parse-torrent] warning:', err?.message || err);
      }

      const safeName = `${Date.now()}-${path.basename(req.file.originalname || 'upload.torrent').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      fs.writeFileSync(path.join(TORRENT_FILES_DIR, safeName), buf);
    } else if (req.body?.magnet && String(req.body.magnet).trim()) {
      torrentSource = String(req.body.magnet).trim();
    } else {
      return res.status(400).json({ error: 'Provide a magnet URI or upload a .torrent file' });
    }

    const { infoHash, entry } = createOrGetEngine(torrentSource, parsedMeta);
    res.json(serializeEntry(infoHash, entry));
  } catch (err) {
    console.error('Add torrent error:', err);
    res.status(500).json({ error: err?.message || 'Failed to add torrent' });
  }
});

app.get('/torrents/:infoHash/files', (req, res) => {
  const hash = req.params.infoHash.toLowerCase();
  const entry = engines.get(hash);
  if (!entry) {
    return res.status(404).json({ error: 'Torrent not found' });
  }
  const actualHash = (entry.engine?.infoHash || hash).toLowerCase();
  if (!engines.has(actualHash)) engines.set(actualHash, entry);
  res.json(serializeEntry(actualHash, entry));
});

app.get('/torrents/:infoHash/stream', (req, res) => {
  const hash = req.params.infoHash.toLowerCase();
  const entry = engines.get(hash);
  if (!entry || !entry.engine) {
    return res.status(404).type('text/plain').send('Torrent not found');
  }

  const engineFiles = Array.isArray(entry.engine.files) ? entry.engine.files : [];
  const fileIndex = Number(req.query.fileIndex ?? 0);
  const startSec = Math.max(0, Number(req.query.t || 0));
  const file = engineFiles[fileIndex];

  if (!Number.isInteger(fileIndex) || fileIndex < 0 || !file) {
    return res.status(409).type('text/plain').send('Waiting for torrent engine file handles/peers');
  }

  file.select();

  const approxByteStart =
    startSec > 0 && file.length > 0
      ? Math.min(Math.max(0, file.length - 1024 * 1024), Math.floor(startSec * 300000))
      : 0;

  const readStream = file.createReadStream(approxByteStart > 0 ? { start: approxByteStart } : undefined);
  pipeFfmpegStream({
    inputSource: readStream,
    startSec: approxByteStart > 0 ? 0 : startSec,
    req,
    res,
  });
});

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT} (torrent-stream + FFmpeg fMP4)`);
});
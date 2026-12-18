import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import parseTorrent from 'parse-torrent';
import torrentStream from 'torrent-stream';

process.on('uncaughtException', (err) => {
  console.error('[Process] uncaughtException (kept alive):', err?.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Process] unhandledRejection (kept alive):', reason?.message || reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3001);
const DIST_DIR = path.join(__dirname, 'dist');
const DEFAULT_DOWNLOAD_DIR = path.resolve(process.env.DOWNLOAD_DIR || './torrents-data');
const TORRENT_FILES_DIR = path.resolve(process.env.TORRENT_META_DIR || './torrents-meta');
const YT_DB_FILE = path.join(__dirname, 'yt-downloads.json');
const TORRENT_INDEX_FILE = path.join(__dirname, 'torrents-index.json');

const winGetLink = path.join(
  process.env.LOCALAPPDATA || '',
  'Microsoft',
  'WinGet',
  'Links',
  'yt-dlp.exe'
);
const YTDLP_BIN =
  process.env.YTDLP_PATH || (fs.existsSync(winGetLink) ? winGetLink : 'yt-dlp');
const YTDLP_COOKIES_BROWSER = String(process.env.YTDLP_COOKIES_BROWSER || '').trim();

let torrentDownloadDir = DEFAULT_DOWNLOAD_DIR;
let linkDownloadDir = DEFAULT_DOWNLOAD_DIR;
fs.mkdirSync(torrentDownloadDir, { recursive: true });
fs.mkdirSync(linkDownloadDir, { recursive: true });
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

const SOURCE_TIMEOUT_MS = 6000;
const searchCache = new Map();
const detailsCache = new Map();
const ytDownloads = new Map();
const ytJobProcesses = new Map();
const torrentMetaIndex = new Map();
let nyaaCooldownUntil = 0;

const PROVIDER_CONFIGS = {
  apibay: {
    endpoint: process.env.APIBAY_ENDPOINT || 'https://apibay.org/q.php',
  },
  'internet-archive': {
    endpoint: process.env.ARCHIVE_ENDPOINT || 'https://archive.org/advancedsearch.php',
  },
  yts: {
    endpoints: [
      process.env.YTS_API_URL || 'https://yts.mx/api/v2/list_movies.json',
      'https://yts.lt/api/v2/list_movies.json',
      'https://yts.am/api/v2/list_movies.json',
    ],
  },
  nyaa: {
    endpoint: process.env.NYAA_ENDPOINT || 'https://nyaa.si/?page=rss&f=0&c=0_0',
  },
  subsplease: {
    endpoint: process.env.SUBSPLEASE_ENDPOINT || 'https://subsplease.org/api/',
  },
};

const upload = multer({ storage: multer.memoryStorage() });
const engines = new Map();
let activeStreamingHash = null;

app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function saveYtDownloads() {
  try {
    const arr = Array.from(ytDownloads.values());
    fs.writeFileSync(YT_DB_FILE, JSON.stringify(arr, null, 2), 'utf8');
  } catch (err) {
    console.warn('[YT] failed to save history:', err?.message || err);
  }
}

function loadYtDownloads() {
  if (!fs.existsSync(YT_DB_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(YT_DB_FILE, 'utf8'));
    if (!Array.isArray(raw)) return;
    for (const job of raw) {
      if (!job?.id) continue;
      if (job.status === 'done' && job.filePath && !fs.existsSync(job.filePath)) continue;
      if (job.status === 'downloading') {
        job.status = 'error';
        job.error = 'Server restarted before download finished';
      }
      ytDownloads.set(job.id, job);
    }
  } catch (err) {
    console.warn('[YT] failed to load history:', err?.message || err);
  }
}

function saveTorrentIndex() {
  try {
    fs.writeFileSync(
      TORRENT_INDEX_FILE,
      JSON.stringify(Array.from(torrentMetaIndex.values()), null, 2),
      'utf8'
    );
  } catch {}
}

function loadTorrentIndex() {
  if (!fs.existsSync(TORRENT_INDEX_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(TORRENT_INDEX_FILE, 'utf8'));
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      if (item?.infoHash) torrentMetaIndex.set(String(item.infoHash).toLowerCase(), item);
    }
  } catch {}
}

loadYtDownloads();
loadTorrentIndex();

function upsertTorrentIndexEntry(infoHash, patch = {}) {
  const h = String(infoHash || '').toLowerCase();
  if (!h || h.startsWith('pending-')) return;
  const prev = torrentMetaIndex.get(h) || {
    infoHash: h,
    name: h,
    image: '',
    summary: '',
    genres: [],
    rating: 0,
    year: 0,
    runtime: 0,
    source: '',
    downloadDir: torrentDownloadDir,
    files: [],
    updatedAt: Date.now(),
  };
  const next = {
    ...prev,
    ...patch,
    infoHash: h,
    updatedAt: Date.now(),
  };
  torrentMetaIndex.set(h, next);
  saveTorrentIndex();
}

function resolveDownloadDir(kind, enabled, customDir) {
  const trimmed = String(customDir || '').trim();
  const dir = enabled && trimmed ? path.resolve(trimmed) : DEFAULT_DOWNLOAD_DIR;
  fs.mkdirSync(dir, { recursive: true });
  if (kind === 'torrent') torrentDownloadDir = dir;
  if (kind === 'link') linkDownloadDir = dir;
  return dir;
}

function getCombinedStorageBytes() {
  const tBytes = getFolderSizeBytes(torrentDownloadDir);
  if (linkDownloadDir === torrentDownloadDir) return tBytes;
  return tBytes + getFolderSizeBytes(linkDownloadDir);
}

function isAllowedMediaPageUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return false;
  }
  if (!/^https?:$/i.test(parsed.protocol)) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local')) return false;
  if (
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.')
  ) {
    return false;
  }
  return true;
}

function buildYtDlpBaseArgs() {
  const args = ['--no-playlist', '--no-warnings'];
  if (YTDLP_COOKIES_BROWSER) {
    args.push('--cookies-from-browser', YTDLP_COOKIES_BROWSER);
  }
  return args;
}

function runYtDlpJson(url, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      YTDLP_BIN,
      ['-J', '--remote-components', 'ejs:github', ...buildYtDlpBaseArgs(), url],
      { windowsHide: true }
    );
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {}
      reject(new Error(`yt-dlp inspect timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', (err) => {
      if (timedOut) return;
      clearTimeout(timer);
      reject(new Error(`yt-dlp failed to start: ${err.message}`));
    });
    child.on('close', (code) => {
      if (timedOut) return;
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(stderr.trim().slice(-300) || `yt-dlp exit ${code}`));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error('Failed to parse yt-dlp metadata'));
      }
    });
  });
}

function parseYtProgressChunk(text, job) {
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const pctMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/i);
    if (pctMatch) {
      const pct = Math.max(0, Math.min(100, Number(pctMatch[1])));
      job.progress = Math.max(job.progress || 0, Number(pct.toFixed(1)));
      const speedMatch = line.match(/at\s+([^\s]+\/s)/i);
      const etaMatch = line.match(/ETA\s+([0-9:]+)/i);
      if (speedMatch) job.speedText = speedMatch[1];
      if (etaMatch) job.etaText = etaMatch[1];
    }
    if (/\[Merger\]|\[ExtractAudio\]/i.test(line)) {
      job.progress = Math.max(job.progress || 0, 96);
      job.speedText = 'processing';
    }
    const destMatch = line.match(/(?:Destination:|Merging formats into "?)([^\r\n"]+)/i);
    if (destMatch) {
      const candidate = destMatch[1].trim().replace(/"$/, '');
      if (fs.existsSync(candidate) && !/\.(part|ytdl|temp|tmp)$/i.test(candidate)) {
        job.filePath = candidate;
        job.fileName = path.basename(candidate);
      }
    }
  }
}

function normalizeExtList(rawList) {
  if (!Array.isArray(rawList)) return null;
  const cleaned = rawList
    .map((ext) => String(ext || '').trim().toLowerCase())
    .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
    .filter((ext) => ext.length > 1);
  return cleaned.length > 0 ? cleaned : null;
}

function isSubtitleFileName(name = '') {
  return /\.(srt|ass|ssa|vtt|sub)$/i.test(String(name || ''));
}

function isFileAllowedByExtensions(fileName, allowedExts) {
  if (isSubtitleFileName(fileName)) return true;
  if (!Array.isArray(allowedExts) || allowedExts.length === 0) return true;
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return allowedExts.includes(ext);
}

function applyFileTypeFilterAndSubtitlePriority(entry) {
  if (entry?.paused || entry?.autoStopped) return;
  const allowed = entry?.allowedExtensions;
  const files = Array.isArray(entry?.engine?.files) ? entry.engine.files : [];
  if (files.length === 0) return;

  for (const f of files) {
    if (entry.deletedIndices?.has(f.index)) continue;
    const fName = f.name || f.path || '';
    if (isSubtitleFileName(fName)) {
      try {
        if (typeof f.select === 'function') f.select();
      } catch {}
      continue;
    }
    const match = isFileAllowedByExtensions(fName, allowed);
    try {
      if (!match && typeof f.deselect === 'function') f.deselect();
    } catch {}
  }
}

function applySwarmPriority(infoHash, entry) {
  const engine = entry?.engine;
  if (!engine) return;
  const isStreaming = Boolean(activeStreamingHash && activeStreamingHash === infoHash);
  const isPaused = Boolean(entry.paused || entry.autoStopped);

  try {
    if (isPaused) {
      if (Array.isArray(engine.files)) {
        for (const f of engine.files) {
          if (typeof f.deselect === 'function') f.deselect();
        }
      }
      if (Array.isArray(engine.swarm?.wires)) {
        for (const w of engine.swarm.wires) {
          try {
            w.choke();
          } catch {}
        }
      }
      return;
    }

    if (Array.isArray(engine.swarm?.wires)) {
      for (const w of engine.swarm.wires) {
        try {
          if (isStreaming || !activeStreamingHash) {
            w.unchoke();
            w.interested();
          } else {
            w.choke();
          }
        } catch {}
      }
    }
  } catch {}
}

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

function buildMagnetFromHash(infoHash, title) {
  if (!infoHash || !/^[a-fA-F0-9]{40}$/.test(String(infoHash).trim())) return null;
  const hash = String(infoHash).trim().toLowerCase();
  const trackersQuery = TRACKERS.map((tr) => `&tr=${encodeURIComponent(tr)}`).join('');
  return `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title || hash)}${trackersQuery}`;
}

function extractHashFromMagnet(uri = '') {
  const m = String(uri).match(/urn:btih:([a-fA-F0-9]{40})/i);
  return m ? m[1].toLowerCase() : null;
}

function decodeXmlEntities(str = '') {
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseHumanSizeToBytes(sizeText = '') {
  const m = String(sizeText).trim().match(/([\d.]+)\s*(B|KiB|KB|MiB|MB|GiB|GB|TiB|TB)/i);
  if (!m) return Number(sizeText) || 0;
  const val = Number(m[1]) || 0;
  const unit = m[2].toUpperCase();
  const mult = {
    B: 1,
    KIB: 1024,
    KB: 1000,
    MIB: 1024 ** 2,
    MB: 1000 ** 2,
    GIB: 1024 ** 3,
    GB: 1000 ** 3,
    TIB: 1024 ** 4,
    TB: 1000 ** 4,
  };
  return Math.round(val * (mult[unit] || 1));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = SOURCE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TorrStream/1.0',
        Accept: 'application/json, application/rss+xml, text/xml, text/html, */*',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function httpsRequestWithIpv4(urlString, timeoutMs = SOURCE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      urlString,
      {
        family: 4,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TorrStream/1.0',
          Accept: 'application/json, application/rss+xml, text/xml, */*',
        },
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode || 0,
            text: async () => body,
            json: async () => JSON.parse(body),
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`timeout (${timeoutMs}ms)`)));
    req.on('error', (err) => reject(err));
  });
}

async function fetchSourceResponse(urlString, timeoutMs = SOURCE_TIMEOUT_MS) {
  try {
    return await fetchWithTimeout(urlString, {}, timeoutMs);
  } catch (err) {
    if (urlString.startsWith('https://')) return await httpsRequestWithIpv4(urlString, timeoutMs);
    throw err;
  }
}

async function searchApibay(q) {
  const base = PROVIDER_CONFIGS.apibay.endpoint;
  const sep = base.includes('?') ? '&' : '?';
  const res = await fetchSourceResponse(`${base}${sep}q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item && item.name && item.info_hash && !/^0+$/.test(item.info_hash))
    .slice(0, 15)
    .map((item) => {
      const title = String(item.name);
      const hash = String(item.info_hash).toLowerCase();
      return {
        title,
        magnet: buildMagnetFromHash(hash, title),
        downloadUrl: null,
        size: Number(item.size || 0),
        seeders: Number(item.seeders || 0),
        leechers: Number(item.leechers || 0),
        source: 'apibay',
        date: item.added ? new Date(Number(item.added) * 1000).toISOString().slice(0, 10) : '',
        image: '',
        summary: '',
        genres: [],
        rating: 0,
        runtime: 0,
        year: 0,
        infoHash: hash,
      };
    });
}

async function searchInternetArchive(q) {
  const base = PROVIDER_CONFIGS['internet-archive'].endpoint;
  const sep = base.includes('?') ? '&' : '?';
  const params = new URLSearchParams({ q, output: 'json', rows: '12' });
  for (const field of ['identifier', 'title', 'description', 'date', 'year', 'item_size', 'creator', 'mediatype']) {
    params.append('fl[]', field);
  }
  const res = await fetchSourceResponse(`${base}${sep}${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  return docs
    .filter((d) => d && d.identifier)
    .map((d) => {
      const id = String(d.identifier);
      const rawDesc = Array.isArray(d.description) ? d.description[0] : d.description || '';
      return {
        title: String(d.title || id),
        magnet: null,
        downloadUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
        size: Number(d.item_size || 0),
        seeders: 0,
        leechers: 0,
        source: 'internet-archive',
        date: String(d.date || d.publicdate || '').slice(0, 10),
        image: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        summary: String(rawDesc).replace(/<[^>]+>/g, '').slice(0, 320),
        genres: d.mediatype ? [String(d.mediatype)] : [],
        rating: 0,
        runtime: 0,
        year: Number(d.year || 0),
        creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
      };
    });
}

async function searchYts(q) {
  const endpoints = PROVIDER_CONFIGS.yts.endpoints;
  let lastErr = null;
  for (const base of endpoints) {
    try {
      const cleanBase = base.replace(/\/+$/, '');
      const sep = cleanBase.includes('?') ? '&' : '?';
      const res = await fetchSourceResponse(`${cleanBase}${sep}query_term=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const movies = Array.isArray(data?.data?.movies) ? data.data.movies : [];
      const results = [];
      for (const m of movies.slice(0, 10)) {
        const torrents = Array.isArray(m.torrents) ? m.torrents : [];
        for (const t of torrents) {
          if (!t?.hash) continue;
          const title = `${m.title_long || m.title || 'Movie'} [${t.quality || 'HD'}${t.type ? ` ${t.type}` : ''}]`;
          results.push({
            title,
            magnet: buildMagnetFromHash(t.hash, title),
            downloadUrl: t.url || null,
            size: Number(t.size_bytes || 0),
            seeders: Number(t.seeds || 0),
            leechers: Number(t.peers || 0),
            source: 'yts',
            date: String(t.date_uploaded || m.year || '').slice(0, 10),
            image: m.medium_cover_image || m.large_cover_image || '',
            summary: m.summary || m.synopsis || '',
            genres: Array.isArray(m.genres) ? m.genres : [],
            rating: Number(m.rating || 0),
            runtime: Number(m.runtime || 0),
            year: Number(m.year || 0),
            imdbCode: m.imdb_code || '',
            infoHash: String(t.hash).toLowerCase(),
          });
        }
      }
      return results.slice(0, 15);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All YTS endpoints failed');
}

async function searchNyaa(q) {
  if (Date.now() < nyaaCooldownUntil) {
    throw new Error('rate-limited (HTTP 429 cooldown)');
  }
  const base = PROVIDER_CONFIGS.nyaa.endpoint;
  const sep = base.includes('?') ? '&' : '?';
  const res = await fetchSourceResponse(`${base}${sep}q=${encodeURIComponent(q)}`);
  if (res.status === 429) {
    nyaaCooldownUntil = Date.now() + 60000;
    throw new Error('HTTP 429 (60s cooldown active)');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  const results = [];
  for (const match of items.slice(0, 15)) {
    const block = match[1];
    const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').trim());
    if (!title) continue;
    const rawLink = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim());
    const rawGuid = decodeXmlEntities((block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i)?.[1] || '').trim());
    const hash =
      block.match(/<nyaa:infoHash>([a-fA-F0-9]{40})<\/nyaa:infoHash>/i)?.[1] ||
      extractHashFromMagnet(rawLink) ||
      extractHashFromMagnet(rawGuid);
    const magnet = rawLink.startsWith('magnet:') ? rawLink : buildMagnetFromHash(hash, title);
    results.push({
      title,
      magnet,
      downloadUrl: rawLink.startsWith('http') ? rawLink : null,
      size: parseHumanSizeToBytes(decodeXmlEntities(block.match(/<nyaa:size>([\s\S]*?)<\/nyaa:size>/i)?.[1] || '')),
      seeders: Number(block.match(/<nyaa:seeders>(\d+)<\/nyaa:seeders>/i)?.[1] || 0),
      leechers: Number(block.match(/<nyaa:leechers>(\d+)<\/nyaa:leechers>/i)?.[1] || 0),
      source: 'nyaa',
      date: block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]
        ? new Date(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)[1]).toISOString().slice(0, 10)
        : '',
      image: '',
      summary: '',
      genres: [],
      rating: 0,
      runtime: 0,
      year: 0,
      infoHash: hash ? hash.toLowerCase() : '',
    });
  }
  return results;
}

async function searchSubsplease(q) {
  const base = PROVIDER_CONFIGS.subsplease.endpoint;
  const sep = base.includes('?') ? '&' : '?';
  const res = await fetchSourceResponse(`${base}${sep}f=search&tz=UTC&s=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const entries =
    data && typeof data === 'object' && !Array.isArray(data)
      ? Object.values(data)
      : Array.isArray(data)
        ? data
        : [];
  const results = [];
  for (const ep of entries.slice(0, 15)) {
    if (!ep || typeof ep !== 'object') continue;
    const showName = ep.show || ep.title || q;
    const epNum = ep.episode ? ` - ${ep.episode}` : '';
    for (const dl of Array.isArray(ep.downloads) ? ep.downloads : []) {
      const magnet = typeof dl?.magnet === 'string' && dl.magnet.startsWith('magnet:') ? dl.magnet : null;
      if (!magnet) continue;
      const title = `${showName}${epNum}${dl.res ? ` [${dl.res}]` : ''}`;
      results.push({
        title,
        magnet,
        downloadUrl: null,
        size: parseHumanSizeToBytes(dl.size || ''),
        seeders: 0,
        leechers: 0,
        source: 'subsplease',
        date: String(ep.release_date || '').slice(0, 10),
        image: ep.image_url
          ? `https://subsplease.org${ep.image_url.startsWith('/') ? '' : '/'}${ep.image_url}`
          : '',
        summary: '',
        genres: ['Anime'],
        rating: 0,
        runtime: 0,
        year: 0,
        infoHash: extractInfoHashFromMagnet(magnet) || '',
      });
    }
  }
  return results;
}

const PROVIDER_ADAPTERS = {
  apibay: searchApibay,
  'internet-archive': searchInternetArchive,
  yts: searchYts,
  nyaa: searchNyaa,
  subsplease: searchSubsplease,
};

function cleanQueryTitle(rawTitle = '') {
  return String(rawTitle)
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(
      /\b(1080p|720p|2160p|4k|hdr|bluray|webrip|web-dl|x264|x265|hevc|aac|dts|remux|multi|dual.?audio)\b/gi,
      ' '
    )
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

async function resolveImdbIdMetadata(imdbId) {
  const id = String(imdbId || '').trim().toLowerCase();
  if (!/^tt\d{6,10}$/.test(id)) return null;
  try {
    const r = await fetchSourceResponse(
      `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(id)}`,
      6000
    );
    if (r.ok) {
      const s = await r.json();
      if (s?.name) {
        return {
          title: s.name,
          image: s.image?.medium || s.image?.original || '',
          summary: String(s.summary || '').replace(/<[^>]+>/g, ''),
          genres: Array.isArray(s.genres) ? s.genres : [],
          rating: Number(s.rating?.average || 0),
          runtime: Number(s.runtime || s.averageRuntime || 0),
          year: Number(String(s.premiered || '').slice(0, 4) || 0),
          imdbCode: id,
        };
      }
    }
  } catch {}
  for (const base of PROVIDER_CONFIGS.yts.endpoints) {
    try {
      const cleanBase = base.replace(/\/+$/, '');
      const sep = cleanBase.includes('?') ? '&' : '?';
      const r = await fetchSourceResponse(`${cleanBase}${sep}query_term=${encodeURIComponent(id)}`, 6000);
      if (!r.ok) continue;
      const d = await r.json();
      const m = d?.data?.movies?.[0];
      if (m?.title) {
        return {
          title: m.title,
          image: m.medium_cover_image || m.large_cover_image || '',
          summary: m.summary || m.synopsis || '',
          genres: Array.isArray(m.genres) ? m.genres : [],
          rating: Number(m.rating || 0),
          runtime: Number(m.runtime || 0),
          year: Number(m.year || 0),
          imdbCode: id,
        };
      }
    } catch {}
  }
  return null;
}

app.get('/api/providers/details', async (req, res) => {
  const source = String(req.query.source || '').trim().toLowerCase();
  const cleaned = cleanQueryTitle(req.query.title || '');
  if (!cleaned) return res.status(400).json({ error: 'Missing title' });

  const cacheKey = `${source}:${cleaned.toLowerCase()}`;
  const cached = detailsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return res.json(cached.data);

  try {
    let payload = { title: cleaned, image: '', summary: '', genres: [], rating: 0, runtime: 0, year: 0 };
    if (source === 'nyaa' || source === 'subsplease') {
      const r = await fetchSourceResponse(
        `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(cleaned)}&limit=1`,
        7000
      );
      if (r.ok) {
        const j = await r.json();
        const item = j?.data?.[0];
        if (item) {
          payload = {
            title: item.title_english || item.title || cleaned,
            image: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || '',
            summary: item.synopsis || '',
            genres: Array.isArray(item.genres) ? item.genres.map((g) => g.name) : [],
            rating: Number(item.score || 0),
            runtime: Number(item.episodes || 0),
            year: Number(item.year || item.aired?.prop?.from?.year || 0),
          };
        }
      }
    } else {
      const r = await fetchSourceResponse(
        `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(cleaned)}`,
        7000
      );
      if (r.ok) {
        const s = await r.json();
        if (s) {
          payload = {
            title: s.name || cleaned,
            image: s.image?.medium || s.image?.original || '',
            summary: String(s.summary || '').replace(/<[^>]+>/g, ''),
            genres: Array.isArray(s.genres) ? s.genres : [],
            rating: Number(s.rating?.average || 0),
            runtime: Number(s.runtime || s.averageRuntime || 0),
            year: Number(String(s.premiered || '').slice(0, 4) || 0),
          };
        }
      }
    }
    detailsCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, data: payload });
    res.json(payload);
  } catch (err) {
    res.status(502).json({ error: err?.message || 'Metadata lookup failed' });
  }
});

function resolveSafeDownloadPath(filePath, baseDir = torrentDownloadDir) {
  if (!filePath) return null;
  const candidate = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(baseDir, filePath);
  const rootWithSep = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (candidate === baseDir || candidate.startsWith(rootWithSep)) return candidate;
  return null;
}

function getFolderSizeBytes(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(current, ent.name);
      try {
        if (ent.isDirectory()) stack.push(full);
        else if (ent.isFile()) total += fs.statSync(full).size || 0;
      } catch {}
    }
  }
  return total;
}

function listDiskTree(dirPath, relBase = '', bucket = 'torrent') {
  if (!dirPath || !fs.existsSync(dirPath)) return [];
  const items = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return items;
  }
  for (const ent of entries) {
    const fullPath = path.join(dirPath, ent.name);
    const relPath = relBase ? `${relBase}/${ent.name}` : ent.name;
    try {
      if (ent.isDirectory()) {
        items.push({
          name: ent.name,
          relPath,
          bucket,
          isDirectory: true,
          size: getFolderSizeBytes(fullPath),
          modifiedAt: fs.statSync(fullPath).mtimeMs,
          children: listDiskTree(fullPath, relPath, bucket),
        });
      } else if (ent.isFile()) {
        const st = fs.statSync(fullPath);
        items.push({
          name: ent.name,
          relPath,
          bucket,
          isDirectory: false,
          size: st.size || 0,
          modifiedAt: st.mtimeMs,
        });
      }
    } catch {}
  }
  return items.sort((a, b) => b.size - a.size);
}

function cleanTempFilesInDir(dirPath) {
  let removed = 0;
  if (!dirPath || !fs.existsSync(dirPath)) return removed;
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.isFile() && /\.(part|ytdl|temp|tmp)$/i.test(ent.name)) {
        try {
          fs.rmSync(full, { force: true });
          removed++;
        } catch {}
      }
    }
  }
  return removed;
}

function getConnectedWiresCount(engine) {
  if (!engine?.swarm) return 0;
  const wires = Array.isArray(engine.swarm.wires) ? engine.swarm.wires.length : 0;
  const connecting = Array.isArray(engine.swarm._connecting) ? engine.swarm._connecting.length : 0;
  return wires > 0 ? wires : connecting;
}

function guardWireSocket(wire) {
  if (!wire) return;
  const swallow = () => {};
  try {
    wire.on('error', swallow);
    if (wire.stream?.on) wire.stream.on('error', swallow);
    if (wire.socket?.on) wire.socket.on('error', swallow);
  } catch {}
}

function computeFileDownloaded(file, engine, totalBytes, downloadedSwarmBytes, isEngineReady, isDeleted, baseDir) {
  if (isDeleted) return 0;
  const len = file.length || 0;
  if (!len) return 0;
  const safePath = resolveSafeDownloadPath(file.path || file.name, baseDir);
  if (safePath && fs.existsSync(safePath)) {
    try {
      const st = fs.statSync(safePath);
      if (st.size > 0 && isEngineReady) return Math.min(len, st.size);
    } catch {}
  }
  const pieceLength = engine?.torrent?.pieceLength || 0;
  const bitfield = engine?.bitfield;
  if (pieceLength > 0 && bitfield && typeof file.offset === 'number') {
    const startPiece = Math.floor(file.offset / pieceLength);
    const endPiece = Math.floor((file.offset + len - 1) / pieceLength);
    let havePieces = 0;
    let totalPieces = 0;
    for (let p = startPiece; p <= endPiece; p++) {
      totalPieces++;
      if (typeof bitfield.get === 'function' && bitfield.get(p)) havePieces++;
    }
    if (totalPieces > 0 && havePieces > 0) return Math.min(len, Math.round((havePieces / totalPieces) * len));
  }
  if (totalBytes > 0 && downloadedSwarmBytes > 0) return Math.min(len, Math.round(downloadedSwarmBytes * (len / totalBytes)));
  return 0;
}

function scheduleCompletionStopIfNeeded(infoHash, entry, progress) {
  if (!entry) return;
  if (progress >= 0.999 && !entry.autoStopped && !entry.completionTimer) {
    entry.completionTimer = setTimeout(() => {
      entry.completionTimer = null;
      entry.autoStopped = true;
      applySwarmPriority(infoHash, entry);
    }, 30000);
  }
}

function serializeEntry(infoHash, entry) {
  const engine = entry?.engine;
  const baseDir = entry?.downloadDir || torrentDownloadDir;
  const deletedSet = entry?.deletedIndices || new Set();
  const allowedExts = entry?.allowedExtensions || null;
  const liveFiles = Array.isArray(engine?.files) ? engine.files : [];
  const cachedFiles = Array.isArray(entry?.parsedMeta?.files) ? entry.parsedMeta.files : [];
  const isEngineReady = Boolean(liveFiles.length > 0 && engine?.torrent);
  const sourceFiles = isEngineReady ? liveFiles : cachedFiles;
  const totalBytes = sourceFiles.reduce((acc, f) => acc + (f.length || 0), 0);
  const swarmDownloaded = engine?.swarm?.downloaded || 0;
  const downloadSpeed =
    entry?.paused || entry?.autoStopped || typeof engine?.swarm?.downloadSpeed !== 'function'
      ? 0
      : engine.swarm.downloadSpeed();
  const uploadSpeed =
    entry?.paused || entry?.autoStopped || typeof engine?.swarm?.uploadSpeed !== 'function'
      ? 0
      : engine.swarm.uploadSpeed();
  const numPeers = getConnectedWiresCount(engine);
  const name = engine?.torrent?.name || entry?.parsedMeta?.name || '';

  const files = sourceFiles.map((f, index) => {
    const fName = f.name || path.basename(f.path || `file-${index}`);
    const len = f.length || 0;
    const isDeleted = deletedSet.has(index);
    const isSubtitle = isSubtitleFileName(fName);
    const selectedByType = isFileAllowedByExtensions(fName, allowedExts);
    const downloaded = computeFileDownloaded(
      f,
      engine,
      totalBytes,
      swarmDownloaded,
      isEngineReady,
      isDeleted || !selectedByType,
      baseDir
    );
    return {
      index,
      name: fName,
      path: f.path || f.name,
      length: len,
      downloaded,
      progress: len > 0 ? Math.min(1, downloaded / len) : 0,
      deleted: isDeleted,
      selectedByType,
      isSubtitle,
      prioritySub: isSubtitle,
      url: isSubtitle ? `/torrents/${encodeURIComponent(infoHash)}/files/${index}/raw` : null,
    };
  });

  const totalDownloaded = Math.min(
    totalBytes,
    files.reduce((sum, f) => sum + (f.deleted ? 0 : f.downloaded), 0)
  );
  const progress = totalBytes > 0 ? Math.min(1, totalDownloaded / totalBytes) : 0;
  scheduleCompletionStopIfNeeded(infoHash, entry, progress);

  const resolvedHash = (engine?.infoHash || infoHash || '').toLowerCase();
  if (resolvedHash && !resolvedHash.startsWith('pending-') && (name || files.length)) {
    upsertTorrentIndexEntry(resolvedHash, {
      name: name || torrentMetaIndex.get(resolvedHash)?.name || resolvedHash,
      downloadDir: baseDir,
      files: files.map((f) => ({ index: f.index, name: f.name, path: f.path, length: f.length })),
    });
  }

  return {
    infoHash: resolvedHash,
    name,
    downloadDir: baseDir,
    metadataReady: Boolean(name && files.length > 0),
    engineReady: isEngineReady,
    paused: Boolean(entry?.paused),
    autoStopped: Boolean(entry?.autoStopped),
    isStreaming: activeStreamingHash === resolvedHash,
    progress,
    downloaded: totalDownloaded,
    totalLength: totalBytes,
    storageUsedBytes: getCombinedStorageBytes(),
    downloadSpeed,
    uploadSpeed,
    numPeers,
    allowedExtensions: allowedExts,
    files,
  };
}

function createOrGetEngine(torrentSource, parsedMeta = null, allowedExtensions = null, targetDir = null, seedMeta = null) {
  const activeDir = targetDir ? resolveDownloadDir('torrent', true, targetDir) : torrentDownloadDir;
  const isMagnet = typeof torrentSource === 'string' && /^magnet:\?/i.test(torrentSource);
  const normalizedSource = isMagnet ? enrichMagnet(torrentSource) : torrentSource;
  const hashHint = (
    parsedMeta?.infoHash ||
    (isMagnet ? extractInfoHashFromMagnet(normalizedSource) : null) ||
    ''
  ).toLowerCase();

  if (hashHint && seedMeta) {
    upsertTorrentIndexEntry(hashHint, {
      name: seedMeta.title || parsedMeta?.name || hashHint,
      image: seedMeta.image || '',
      summary: seedMeta.summary || '',
      genres: seedMeta.genres || [],
      rating: Number(seedMeta.rating || 0),
      year: Number(seedMeta.year || 0),
      runtime: Number(seedMeta.runtime || 0),
      source: seedMeta.source || '',
      downloadDir: activeDir,
    });
  }

  if (hashHint && engines.has(hashHint)) {
    const existing = engines.get(hashHint);
    existing.paused = false;
    existing.autoStopped = false;
    if (parsedMeta && !existing.parsedMeta) existing.parsedMeta = parsedMeta;
    if (allowedExtensions !== null) {
      existing.allowedExtensions = allowedExtensions;
      applyFileTypeFilterAndSubtitlePriority(existing);
    }
    applySwarmPriority(hashHint, existing);
    return { infoHash: hashHint, entry: existing };
  }

  const engine = torrentStream(normalizedSource, {
    path: activeDir,
    trackers: TRACKERS,
    dht: true,
    connections: 100,
    uploads: 10,
  });

  const entry = {
    engine,
    downloadDir: activeDir,
    parsedMeta,
    allowedExtensions,
    paused: false,
    autoStopped: false,
    completionTimer: null,
    deletedIndices: new Set(),
    activeStreams: new Set(),
  };

  const resolvedHash = (engine.infoHash || hashHint || `pending-${Date.now()}`).toLowerCase();
  engines.set(resolvedHash, entry);

  if (engine.swarm?.on) {
    engine.swarm.wires?.forEach(guardWireSocket);
    engine.swarm.on('wire', (wire) => {
      guardWireSocket(wire);
      applySwarmPriority(resolvedHash, entry);
    });
  }

  engine.on('torrent', (torrent) => {
    const h = (engine.infoHash || resolvedHash).toLowerCase();
    if (!engines.has(h)) engines.set(h, entry);
    engine.swarm?.wires?.forEach(guardWireSocket);
    applyFileTypeFilterAndSubtitlePriority(entry);
    applySwarmPriority(h, entry);
    upsertTorrentIndexEntry(h, { name: torrent.name, downloadDir: activeDir });
  });

  engine.on('ready', () => {
    const h = (engine.infoHash || resolvedHash).toLowerCase();
    if (!engines.has(h)) engines.set(h, entry);
    engine.swarm?.wires?.forEach(guardWireSocket);
    applyFileTypeFilterAndSubtitlePriority(entry);
    applySwarmPriority(h, entry);
  });

  engine.on('error', (err) => console.error('[TS] engine error:', resolvedHash, err?.message || err));
  return { infoHash: resolvedHash, entry };
}

function closeActiveStreams(entry) {
  if (!entry?.activeStreams) return;
  for (const item of Array.from(entry.activeStreams)) {
    try { item.ff?.kill('SIGKILL'); } catch {}
    try { item.readStream?.destroy?.(); } catch {}
    entry.activeStreams.delete(item);
  }
}

function probeDurationSeconds(file, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (sec) => { if (!settled) { settled = true; resolve(Number.isFinite(sec) && sec > 0 ? sec : 0); } };
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); stream.destroy(); } catch {} finish(0); }, timeoutMs);
    const ff = spawn('ffmpeg', ['-probesize', '10M', '-analyzeduration', '10M', '-i', 'pipe:0'], { stdio: ['pipe', 'ignore', 'pipe'] });
    const stream = file.createReadStream({ start: 0, end: 12 * 1024 * 1024 });
    let stderr = '';
    ff.stdin?.on?.('error', () => {});
    stream.on('error', () => { clearTimeout(timer); try { ff.kill('SIGKILL'); } catch {} finish(0); });
    stream.pipe(ff.stdin);
    ff.stderr.on('data', (d) => { stderr += d.toString(); });
    ff.on('close', () => {
      clearTimeout(timer); try { stream.destroy(); } catch {}
      const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/i);
      if (!m) return finish(0);
      finish((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0));
    });
    ff.on('error', () => { clearTimeout(timer); try { stream.destroy(); } catch {} finish(0); });
  });
}

function probeStreamsFromFile(file, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (payload) => { if (!settled) { settled = true; resolve(payload); } };
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); stream.destroy(); } catch {} finish({ audioTracks: [], subtitleTracks: [] }); }, timeoutMs);
    const ff = spawn('ffmpeg', ['-probesize', '10M', '-analyzeduration', '10M', '-i', 'pipe:0'], { stdio: ['pipe', 'ignore', 'pipe'] });
    const stream = file.createReadStream({ start: 0, end: 12 * 1024 * 1024 });
    let stderr = '';
    ff.stdin?.on?.('error', () => {});
    stream.on('error', () => { clearTimeout(timer); try { ff.kill('SIGKILL'); } catch {} finish({ audioTracks: [], subtitleTracks: [] }); });
    stream.pipe(ff.stdin);
    ff.stderr.on('data', (d) => { stderr += d.toString(); });
    ff.on('close', () => {
      clearTimeout(timer); try { stream.destroy(); } catch {}
      const audioTracks = [], subtitleTracks = [];
      for (const line of stderr.split(/\r?\n/)) {
        const m = line.match(/Stream\s+#0:(\d+)(?:\(([^)]+)\))?:\s+(Audio|Subtitle):\s+([^,\s]+)/i);
        if (!m) continue;
        const title = line.match(/title\s*:\s*([^\r\n]+)/i)?.[1]?.trim() || '';
        const item = { streamIndex: Number(m[1]), language: (m[2] || 'und').trim(), codec: m[4].trim(), title };
        if (m[3].toLowerCase() === 'audio') audioTracks.push(item);
        else subtitleTracks.push(item);
      }
      finish({ audioTracks, subtitleTracks });
    });
    ff.on('error', () => { clearTimeout(timer); try { stream.destroy(); } catch {} finish({ audioTracks: [], subtitleTracks: [] }); });
  });
}

function pipeFfmpegStream({ entry, inputSource, startSec, audioStreamIndex, req, res }) {
  const audioMap = Number.isInteger(audioStreamIndex) && audioStreamIndex >= 0 ? `0:${audioStreamIndex}` : '0:a:0?';
  const args = [
    '-probesize', '2M', '-analyzeduration', '2M',
    ...(startSec > 0 ? ['-ss', String(startSec)] : []),
    '-i', 'pipe:0', '-map', '0:v:0', '-map', audioMap,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-crf', '25', '-g', '30',
    '-c:a', 'aac', '-ac', '2', '-b:a', '128k',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1',
  ];
  const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
  const streamRecord = { ff, readStream: inputSource };
  entry?.activeStreams?.add(streamRecord);
  let headersSent = false, stderrTail = '';
  ff.stdin?.on?.('error', () => {});
  if (inputSource && ff.stdin) { inputSource.on('error', () => ff.kill('SIGKILL')); inputSource.pipe(ff.stdin); }
  ff.stdout.on('data', (chunk) => {
    if (!headersSent) { headersSent = true; res.writeHead(200, { 'Content-Type': 'video/mp4', 'Transfer-Encoding': 'chunked', 'Cache-Control': 'no-store' }); }
    if (!res.writableEnded) res.write(chunk);
  });
  ff.stdout.on('end', () => { entry?.activeStreams?.delete(streamRecord); if (headersSent && !res.writableEnded) res.end(); else if (!headersSent && !res.headersSent) res.status(502).type('text/plain').send(`FFmpeg error: ${stderrTail.slice(-400)}`); });
  ff.stderr.on('data', (d) => { stderrTail = (stderrTail + d.toString()).slice(-1000); });
  ff.on('error', (err) => { entry?.activeStreams?.delete(streamRecord); if (!res.headersSent) res.status(500).send(err.message); });
  req.on('close', () => { entry?.activeStreams?.delete(streamRecord); try { ff.kill('SIGKILL'); inputSource?.destroy?.(); } catch {} });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    engines: engines.size,
    providers: Object.keys(PROVIDER_ADAPTERS).length,
    downloadDir: torrentDownloadDir,
    torrentDownloadDir,
    linkDownloadDir,
    defaultDownloadDir: DEFAULT_DOWNLOAD_DIR,
    storageUsedBytes: getCombinedStorageBytes(),
  });
});

app.post('/api/settings/download-dir', (req, res) => {
  try {
    const tDir = resolveDownloadDir('torrent', Boolean(req.body?.useCustomTorrentDir ?? req.body?.enabled), req.body?.torrentDownloadDir ?? req.body?.downloadDir);
    const lDir = resolveDownloadDir('link', Boolean(req.body?.useCustomLinkDir ?? req.body?.enabled), req.body?.linkDownloadDir ?? req.body?.downloadDir);
    res.json({ ok: true, downloadDir: tDir, torrentDownloadDir: tDir, linkDownloadDir: lDir, defaultDownloadDir: DEFAULT_DOWNLOAD_DIR, storageUsedBytes: getCombinedStorageBytes() });
  } catch (err) {
    res.status(400).json({ error: err?.message || 'Invalid download directory path' });
  }
});

app.get('/api/providers/search', async (req, res) => {
  const rawQ = String(req.query.q || '').trim();
  if (!rawQ) return res.status(400).json({ error: 'Missing query parameter q' });
  const isImdbId = /^tt\d{6,10}$/i.test(rawQ);
  const imdbMeta = isImdbId ? await resolveImdbIdMetadata(rawQ) : null;
  const q = imdbMeta?.title || rawQ;

  const requestedKeys = String(req.query.providers || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const selectedKeys = requestedKeys.length > 0 ? requestedKeys.filter((k) => Boolean(PROVIDER_ADAPTERS[k])) : ['apibay'];

  const settled = await Promise.allSettled(
    selectedKeys.map(async (key) => {
      const queryForKey = key === 'yts' && isImdbId ? rawQ : q;
      const cacheKey = `${key}:${queryForKey.toLowerCase()}`;
      const cached = searchCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) return { key, items: cached.items };
      const items = await PROVIDER_ADAPTERS[key](queryForKey);
      searchCache.set(cacheKey, { expiresAt: Date.now() + 60000, items });
      return { key, items };
    })
  );

  const results = [], errors = [];
  for (let i = 0; i < settled.length; i++) {
    const key = selectedKeys[i], outcome = settled[i];
    if (outcome.status === 'fulfilled') results.push(...outcome.value.items);
    else errors.push(`${key}: ${outcome.reason?.message || 'failed'}`);
  }

  if (imdbMeta) {
    for (const r of results) {
      if (!r.image && imdbMeta.image) r.image = imdbMeta.image;
      if (!r.summary && imdbMeta.summary) r.summary = imdbMeta.summary;
      if (!r.genres?.length && imdbMeta.genres?.length) r.genres = imdbMeta.genres;
      if (!r.rating && imdbMeta.rating) r.rating = imdbMeta.rating;
      if (!r.runtime && imdbMeta.runtime) r.runtime = imdbMeta.runtime;
      if (!r.year && imdbMeta.year) r.year = imdbMeta.year;
    }
  }

  results.sort((a, b) => (b.seeders || 0) - (a.seeders || 0));
  res.json({ query: rawQ, resolvedTitle: q, imdbResolved: Boolean(imdbMeta), providers: selectedKeys, results, errors });
});

app.post('/api/yt/inspect', async (req, res) => {
  const url = String(req.body?.url || '').trim();
  if (!isAllowedMediaPageUrl(url)) return res.status(400).json({ error: 'Provide a valid public http/https media URL' });
  try {
    const info = await runYtDlpJson(url);
    const rawFormats = Array.isArray(info?.formats) ? info.formats : [];
    const videoOptions = [{ id: 'video-best', kind: 'video', label: 'Best Available Video (MP4)', selector: 'bestvideo+bestaudio/best', filesize: Number(info.filesize || info.filesize_approx || 0) }];
    const seenHeights = new Set();
    for (const f of rawFormats.filter((x) => x && x.vcodec && x.vcodec !== 'none' && x.height).sort((a, b) => (b.height || 0) - (a.height || 0))) {
      const h = Number(f.height);
      if (seenHeights.has(h)) continue;
      seenHeights.add(h);
      videoOptions.push({ id: `video-${h}`, kind: 'video', label: `${h}p (${f.ext || 'mp4'})`, selector: `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]/best`, filesize: Number(f.filesize || f.filesize_approx || 0) });
    }
    const audioOptions = [
      { id: 'audio-mp3', kind: 'audio', label: 'Audio Only (MP3)', selector: 'bestaudio/best', audioFormat: 'mp3' },
      { id: 'audio-m4a', kind: 'audio', label: 'Audio Only (M4A)', selector: 'bestaudio/best', audioFormat: 'm4a' },
    ];
    res.json({ title: info.title || info.fulltitle || 'Untitled Media', extractor: info.extractor_key || info.extractor || 'generic', duration: Number(info.duration || 0), thumbnail: info.thumbnail || '', webpageUrl: info.webpage_url || url, options: [...videoOptions.slice(0, 7), ...audioOptions] });
  } catch (err) {
    res.status(502).json({ error: err?.message || 'Inspect failed' });
  }
});

app.post('/api/yt/download', (req, res) => {
  const url = String(req.body?.url || '').trim();
  const kind = req.body?.kind === 'audio' ? 'audio' : 'video';
  const selector = String(req.body?.selector || 'bestvideo+bestaudio/best').trim();
  const audioFormat = String(req.body?.audioFormat || 'mp3').trim();
  const targetDir = req.body?.customDownloadDir ? resolveDownloadDir('link', true, req.body.customDownloadDir) : linkDownloadDir;
  if (!isAllowedMediaPageUrl(url)) return res.status(400).json({ error: 'Invalid URL' });

  const id = crypto.randomUUID().slice(0, 8);
  const outTemplate = path.join(targetDir, `yt-${id}-%(title).80B.%(ext)s`);
  const baseArgs = ['--newline', ...buildYtDlpBaseArgs()];
  const args = kind === 'audio' ? [...baseArgs, '-x', '--audio-format', audioFormat, '-o', outTemplate, url] : [...baseArgs, '-f', selector, '--merge-output-format', 'mp4', '-o', outTemplate, url];

  const job = { id, url, kind, selector, audioFormat, title: String(req.body?.title || '').trim() || 'Downloading link...', extractor: String(req.body?.extractor || '').trim(), duration: Number(req.body?.duration || 0), thumbnail: String(req.body?.thumbnail || '').trim(), status: 'downloading', progress: 0, speedText: '', etaText: '', filePath: null, fileName: null, size: 0, error: null, createdAt: Date.now() };
  ytDownloads.set(id, job);
  saveYtDownloads();

  const child = spawn(YTDLP_BIN, args, { windowsHide: true });
  ytJobProcesses.set(id, child);
  let stderr = '';
  child.stdout.on('data', (c) => parseYtProgressChunk(c.toString(), job));
  child.stderr.on('data', (d) => { const txt = d.toString(); stderr += txt; parseYtProgressChunk(txt, job); });
  child.on('error', (err) => { ytJobProcesses.delete(id); job.status = 'error'; job.error = err.message; saveYtDownloads(); });
  child.on('close', (code) => {
    ytJobProcesses.delete(id);
    if (job.status === 'canceled') { saveYtDownloads(); return; }
    if (!job.filePath && fs.existsSync(targetDir)) {
      const match = fs.readdirSync(targetDir).find((f) => f.startsWith(`yt-${id}-`) && !/\.(part|ytdl|temp|tmp)$/i.test(f));
      if (match) { job.filePath = path.join(targetDir, match); job.fileName = match; }
    }
    if (code !== 0) { job.status = 'error'; job.error = stderr.trim().slice(-240) || `Exit code ${code}`; saveYtDownloads(); return; }
    if (job.filePath && fs.existsSync(job.filePath)) { job.size = fs.statSync(job.filePath).size || 0; job.title = job.fileName; }
    job.progress = 100; job.speedText = ''; job.etaText = ''; job.status = 'done';
    saveYtDownloads();
  });
  res.status(202).json(job);
});

app.post('/api/yt/downloads/:id/cancel', (req, res) => {
  const job = ytDownloads.get(req.params.id);
  const proc = ytJobProcesses.get(req.params.id);
  if (proc) { try { proc.kill('SIGKILL'); } catch {} ytJobProcesses.delete(req.params.id); }
  if (job && job.status === 'downloading') { job.status = 'canceled'; job.speedText = ''; job.etaText = ''; job.error = 'Canceled by user'; saveYtDownloads(); }
  res.json({ canceled: true, id: req.params.id });
});

app.get('/api/yt/downloads', (_req, res) => res.json({ downloads: Array.from(ytDownloads.values()).sort((a, b) => b.createdAt - a.createdAt) }));
app.get('/api/yt/downloads/:id/play', (req, res) => {
  const job = ytDownloads.get(req.params.id);
  if (!job || job.status !== 'done' || !job.filePath || !fs.existsSync(job.filePath)) return res.status(404).send('File not ready');
  res.sendFile(job.filePath);
});

app.post('/api/yt/downloads/:id/edit', (req, res) => {
  const job = ytDownloads.get(req.params.id);
  if (!job || job.status !== 'done' || !job.filePath || !fs.existsSync(job.filePath)) return res.status(404).json({ error: 'Source file not found' });
  const startSec = Math.max(0, Number(req.body?.startSec || 0)), endSec = Number(req.body?.endSec || 0), mode = String(req.body?.mode || 'trim');
  const brightness = Number(req.body?.brightness ?? 0), contrast = Number(req.body?.contrast ?? 1), saturation = Number(req.body?.saturation ?? 1);
  const aspect = String(req.body?.aspect || '16:9'), fadeInSec = Math.max(0, Number(req.body?.fadeInSec || 0)), fadeOutSec = Math.max(0, Number(req.body?.fadeOutSec || 0));
  const outId = crypto.randomUUID().slice(0, 8), baseName = path.basename(job.filePath, path.extname(job.filePath));
  const outName = `${baseName}-${mode}-${outId}${mode === 'audio' ? '.mp3' : '.mp4'}`, outPath = path.join(path.dirname(job.filePath), outName);
  const args = ['-y'];
  if (startSec > 0) args.push('-ss', String(startSec));
  if (endSec > startSec) args.push('-to', String(endSec));
  args.push('-i', job.filePath);
  if (mode === 'audio') args.push('-vn', '-c:a', 'libmp3lame', '-q:a', '2');
  else if (mode === 'mute') args.push('-an', '-c:v', 'copy');
  else if (mode === 'grade') {
    const vf = [`eq=brightness=${brightness.toFixed(2)}:contrast=${contrast.toFixed(2)}:saturation=${saturation.toFixed(2)}`];
    if (aspect === '9:16') vf.push('scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2');
    else if (aspect === '1:1') vf.push('scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2');
    if (fadeInSec > 0) vf.push(`fade=t=in:st=0:d=${fadeInSec.toFixed(2)}`);
    if (fadeOutSec > 0 && endSec > startSec) vf.push(`fade=t=out:st=${Math.max(0, endSec - startSec - fadeOutSec).toFixed(2)}:d=${fadeOutSec.toFixed(2)}`);
    args.push('-vf', vf.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '192k');
  } else args.push('-c', 'copy');
  args.push(outPath);

  const editedJob = { id: outId, url: job.url, kind: mode === 'audio' ? 'audio' : 'video', title: outName, status: 'downloading', progress: 25, speedText: 'ffmpeg', etaText: '', filePath: outPath, fileName: outName, size: 0, error: null, createdAt: Date.now() };
  ytDownloads.set(outId, editedJob); saveYtDownloads();
  const ff = spawn('ffmpeg', args, { windowsHide: true });
  ytJobProcesses.set(outId, ff);
  ff.on('error', (err) => { ytJobProcesses.delete(outId); editedJob.status = 'error'; editedJob.error = err.message; saveYtDownloads(); });
  ff.on('close', (code) => {
    ytJobProcesses.delete(outId);
    if (editedJob.status === 'canceled') { saveYtDownloads(); return; }
    if (code !== 0 || !fs.existsSync(outPath)) { editedJob.status = 'error'; editedJob.error = `ffmpeg exit ${code}`; saveYtDownloads(); return; }
    editedJob.size = fs.statSync(outPath).size || 0; editedJob.progress = 100; editedJob.speedText = ''; editedJob.status = 'done'; saveYtDownloads();
  });
  res.status(202).json(editedJob);
});

app.delete('/api/yt/downloads/:id', (req, res) => {
  const proc = ytJobProcesses.get(req.params.id);
  if (proc) { try { proc.kill('SIGKILL'); } catch {} ytJobProcesses.delete(req.params.id); }
  const job = ytDownloads.get(req.params.id);
  ytDownloads.delete(req.params.id); saveYtDownloads();
  if (job?.filePath && fs.existsSync(job.filePath)) { try { fs.rmSync(job.filePath, { force: true }); } catch {} }
  res.json({ deleted: true, id: req.params.id });
});

app.post('/torrents/add', upload.single('torrentFile'), async (req, res) => {
  try {
    let parsedMeta = null, torrentSource = null, allowedExtensions = null, seedMeta = null;
    const customDownloadDir = req.body?.customDownloadDir || '';
    if (req.body?.allowedExtensions) {
      try { allowedExtensions = normalizeExtList(typeof req.body.allowedExtensions === 'string' ? JSON.parse(req.body.allowedExtensions) : req.body.allowedExtensions); } catch {}
    }
    if (req.body?.meta) {
      try { seedMeta = typeof req.body.meta === 'string' ? JSON.parse(req.body.meta) : req.body.meta; } catch {}
    }
    if (req.file?.buffer?.length) {
      const buf = Buffer.from(req.file.buffer); torrentSource = buf;
      try {
        const parsed = await parseTorrent(buf);
        if (parsed) parsedMeta = { infoHash: (parsed.infoHash || '').toLowerCase(), name: parsed.name || req.file.originalname || '', files: (parsed.files || []).map((f, i) => ({ index: i, name: f.name || path.basename(f.path || 'file'), path: f.path || f.name, length: f.length || 0 })) };
      } catch {}
      fs.writeFileSync(path.join(TORRENT_FILES_DIR, `${Date.now()}-${path.basename(req.file.originalname || 'upload.torrent').replace(/[^a-zA-Z0-9._-]/g, '_')}`), buf);
    } else if (req.body?.magnet && String(req.body.magnet).trim()) torrentSource = String(req.body.magnet).trim();
    else return res.status(400).json({ error: 'Provide a magnet URI or upload a .torrent file' });

    const { infoHash, entry } = createOrGetEngine(torrentSource, parsedMeta, allowedExtensions, customDownloadDir, seedMeta);
    applyFileTypeFilterAndSubtitlePriority(entry);
    res.json(serializeEntry(infoHash, entry));
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Failed to add torrent' });
  }
});

app.get('/torrents', (_req, res) => {
  const list = [];
  for (const [hash, entry] of engines.entries()) {
    const actualHash = (entry.engine?.infoHash || hash).toLowerCase();
    if (actualHash !== hash) continue;
    list.push(serializeEntry(actualHash, entry));
  }
  res.json({ torrents: list, storageUsedBytes: getCombinedStorageBytes() });
});

app.get('/api/offline/library', (_req, res) => {
  const torrents = [];
  for (const [hash, meta] of torrentMetaIndex.entries()) {
    const entry = engines.get(hash);
    const baseDir = entry?.downloadDir || meta.downloadDir || torrentDownloadDir;
    const rawFiles = entry ? serializeEntry(hash, entry).files : meta.files || [];
    const files = rawFiles.map((f, idx) => {
      const safePath = resolveSafeDownloadPath(f.path || f.name, baseDir);
      const diskBytes = safePath && fs.existsSync(safePath) ? fs.statSync(safePath).size || 0 : 0;
      const len = f.length || diskBytes || 0;
      const dl = Math.max(f.downloaded || 0, diskBytes);
      return {
        index: f.index ?? idx,
        name: f.name,
        length: len,
        downloaded: dl,
        percent: len > 0 ? Number(Math.min(100, (dl / len) * 100).toFixed(1)) : 0,
        available: diskBytes > 0,
      };
    });
    const totalLength = files.reduce((s, f) => s + (f.length || 0), 0);
    const downloaded = files.reduce((s, f) => s + (f.downloaded || 0), 0);
    if (downloaded <= 0 && !entry) continue;
    torrents.push({
      infoHash: hash,
      name: entry?.engine?.torrent?.name || meta.name || hash,
      image: meta.image || '',
      summary: meta.summary || '',
      genres: meta.genres || [],
      rating: Number(meta.rating || 0),
      year: Number(meta.year || 0),
      runtime: Number(meta.runtime || 0),
      downloaded,
      totalLength,
      percent: totalLength > 0 ? Number(Math.min(100, (downloaded / totalLength) * 100).toFixed(1)) : 0,
      files,
    });
  }
  const inspect = Array.from(ytDownloads.values())
    .filter((j) => j.status === 'done' && j.filePath && fs.existsSync(j.filePath))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  res.json({ torrents, inspect });
});

app.get('/api/offline/torrent/:infoHash/:fileIndex/play', (req, res) => {
  const hash = req.params.infoHash.toLowerCase();
  const fileIndex = Number(req.params.fileIndex);
  const meta = torrentMetaIndex.get(hash);
  const entry = engines.get(hash);
  const baseDir = entry?.downloadDir || meta?.downloadDir || torrentDownloadDir;
  const f = entry?.engine?.files?.[fileIndex] || meta?.files?.[fileIndex];
  if (!f) return res.status(404).send('File not indexed');
  const safePath = resolveSafeDownloadPath(f.path || f.name, baseDir);
  if (!safePath || !fs.existsSync(safePath)) return res.status(404).send('File not found on disk');
  res.sendFile(safePath);
});

app.post('/torrents/:infoHash/pause', (req, res) => { const h = req.params.infoHash.toLowerCase(); const e = engines.get(h); if (!e) return res.status(404).json({ error: 'Not found' }); e.paused = true; applySwarmPriority(h, e); res.json(serializeEntry(h, e)); });
app.post('/torrents/:infoHash/resume', (req, res) => { const h = req.params.infoHash.toLowerCase(); const e = engines.get(h); if (!e) return res.status(404).json({ error: 'Not found' }); e.paused = false; e.autoStopped = false; applyFileTypeFilterAndSubtitlePriority(e); applySwarmPriority(h, e); res.json(serializeEntry(h, e)); });
app.post('/torrents/:infoHash/prioritize', (req, res) => { const h = req.params.infoHash.toLowerCase(); const e = engines.get(h); if (!e) return res.status(404).json({ error: 'Not found' }); activeStreamingHash = h; e.paused = false; e.autoStopped = false; applyFileTypeFilterAndSubtitlePriority(e); for (const [k, v] of engines.entries()) applySwarmPriority(k, v); res.json(serializeEntry(h, e)); });
app.post('/torrents/:infoHash/filter', (req, res) => { const h = req.params.infoHash.toLowerCase(); const e = engines.get(h); if (!e) return res.status(404).json({ error: 'Not found' }); e.allowedExtensions = normalizeExtList(req.body?.allowedExtensions); applyFileTypeFilterAndSubtitlePriority(e); res.json(serializeEntry(h, e)); });
app.get('/torrents/:infoHash/files', (req, res) => { const h = req.params.infoHash.toLowerCase(); const e = engines.get(h); if (!e) return res.status(404).json({ error: 'Not found' }); applyFileTypeFilterAndSubtitlePriority(e); res.json(serializeEntry((e.engine?.infoHash || h).toLowerCase(), e)); });

app.get('/torrents/:infoHash/files/:fileIndex/raw', (req, res) => {
  const hash = req.params.infoHash.toLowerCase(), entry = engines.get(hash), file = entry?.engine?.files?.[Number(req.params.fileIndex)];
  if (!file) return res.status(404).send('File not found');
  try { file.select?.(); } catch {}
  const stream = file.createReadStream();
  stream.on('error', () => { if (!res.headersSent) res.status(502).end(); });
  stream.pipe(res);
  req.on('close', () => { try { stream.destroy(); } catch {} });
});

app.get('/torrents/:infoHash/duration', async (req, res) => {
  const file = engines.get(req.params.infoHash.toLowerCase())?.engine?.files?.[Number(req.query.fileIndex ?? 0)];
  if (!file) return res.status(400).json({ error: 'File not ready' });
  res.json({ durationSec: await probeDurationSeconds(file) });
});

app.get('/torrents/:infoHash/tracks', async (req, res) => {
  const file = engines.get(req.params.infoHash.toLowerCase())?.engine?.files?.[Number(req.query.fileIndex ?? 0)];
  if (!file) return res.status(400).json({ error: 'File not ready' });
  res.json(await probeStreamsFromFile(file));
});

app.get('/torrents/:infoHash/subtitle', (req, res) => {
  const entry = engines.get(req.params.infoHash.toLowerCase()), file = entry?.engine?.files?.[Number(req.query.fileIndex ?? 0)];
  const subIndex = Number(req.query.subIndex ?? 0), startSec = Math.max(0, Number(req.query.t || 0));
  if (!file || !Number.isInteger(subIndex) || subIndex < 0) return res.status(400).send('Invalid subtitle request');
  const readStream = file.createReadStream();
  const ff = spawn('ffmpeg', ['-probesize', '10M', '-analyzeduration', '10M', ...(startSec > 0 ? ['-ss', String(startSec)] : []), '-i', 'pipe:0', '-map', `0:${subIndex}`, '-f', 'webvtt', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
  ff.stdin?.on?.('error', () => {});
  readStream.on('error', () => { try { ff.kill('SIGKILL'); } catch {} });
  readStream.pipe(ff.stdin);
  res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  ff.stdout.pipe(res);
  req.on('close', () => { try { ff.kill('SIGKILL'); readStream.destroy(); } catch {} });
});

app.delete('/torrents/:infoHash/files/:fileIndex', (req, res) => {
  const hash = req.params.infoHash.toLowerCase(), entry = engines.get(hash), idx = Number(req.params.fileIndex);
  if (!entry) return res.status(404).json({ error: 'Not found' });
  const target = entry.engine?.files?.[idx] || entry.parsedMeta?.files?.[idx];
  if (!target) return res.status(400).json({ error: 'Invalid index' });
  closeActiveStreams(entry);
  try { target.deselect?.(); } catch {}
  const safePath = resolveSafeDownloadPath(target.path || target.name, entry.downloadDir || torrentDownloadDir);
  if (safePath && fs.existsSync(safePath)) fs.rmSync(safePath, { force: true });
  entry.deletedIndices.add(idx);
  res.json({ deleted: true, torrent: serializeEntry(hash, entry) });
});

app.delete('/torrents/:infoHash', (req, res) => {
  const hash = req.params.infoHash.toLowerCase(), entry = engines.get(hash);
  engines.delete(hash); torrentMetaIndex.delete(hash); saveTorrentIndex();
  if (activeStreamingHash === hash) activeStreamingHash = null;
  if (entry) {
    if (entry.completionTimer) clearTimeout(entry.completionTimer);
    closeActiveStreams(entry);
    try {
      const folder = entry.engine?.torrent?.name ? resolveSafeDownloadPath(entry.engine.torrent.name, entry.downloadDir || torrentDownloadDir) : null;
      if (folder && fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
      entry.engine?.destroy?.(() => {});
    } catch {}
  }
  res.json({ deleted: true, infoHash: hash, storageUsedBytes: getCombinedStorageBytes() });
});

app.get('/api/storage/files', (_req, res) => {
  const items = listDiskTree(torrentDownloadDir, '', 'torrent');
  if (linkDownloadDir !== torrentDownloadDir) items.push(...listDiskTree(linkDownloadDir, '', 'link'));
  res.json({ downloadDir: torrentDownloadDir, torrentDownloadDir, linkDownloadDir, storageUsedBytes: getCombinedStorageBytes(), items });
});
app.post('/api/storage/clean-temp', (_req, res) => {
  const removed = cleanTempFilesInDir(torrentDownloadDir) + (linkDownloadDir === torrentDownloadDir ? 0 : cleanTempFilesInDir(linkDownloadDir));
  res.json({ ok: true, removed, storageUsedBytes: getCombinedStorageBytes() });
});
app.delete('/api/storage/files', (req, res) => {
  const relPath = String(req.query.path || '').trim(), bucket = req.query.bucket === 'link' ? 'link' : 'torrent', rootDir = bucket === 'link' ? linkDownloadDir : torrentDownloadDir;
  const target = resolveSafeDownloadPath(relPath, rootDir);
  if (!target || target === rootDir) return res.status(400).json({ error: 'Invalid path' });
  for (const [, e] of engines.entries()) closeActiveStreams(e);
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
  const items = listDiskTree(torrentDownloadDir, '', 'torrent');
  if (linkDownloadDir !== torrentDownloadDir) items.push(...listDiskTree(linkDownloadDir, '', 'link'));
  res.json({ deleted: true, storageUsedBytes: getCombinedStorageBytes(), items });
});

app.get('/torrents/:infoHash/stream', (req, res) => {
  const hash = req.params.infoHash.toLowerCase(), entry = engines.get(hash);
  if (!entry?.engine) return res.status(404).send('Torrent not found');
  activeStreamingHash = hash; entry.paused = false; entry.autoStopped = false;
  applyFileTypeFilterAndSubtitlePriority(entry);
  for (const [k, v] of engines.entries()) applySwarmPriority(k, v);
  const file = entry.engine.files?.[Number(req.query.fileIndex ?? 0)];
  if (!file) return res.status(409).send('Waiting for file handles');
  file.select();
  pipeFfmpegStream({ entry, inputSource: file.createReadStream(), startSec: Math.max(0, Number(req.query.t || 0)), audioStreamIndex: req.query.audioIndex !== undefined && req.query.audioIndex !== '' ? Number(req.query.audioIndex) : undefined, req, res });
});

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
}

app.listen(PORT, '0.0.0.0', () => console.log(`Server running on http://0.0.0.0:${PORT} (TorrStream)`));
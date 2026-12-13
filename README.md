# MKV Web Player

A browser-based media player that supports both local MKV/video files and torrent-backed streaming. It combines Vite, WebCodecs, Web Demuxer, JASSUB, `torrent-stream`, and FFmpeg to play media in the browser.

## Features

- Play local `.mkv`, `.mp4`, and `.webm` files directly in the browser.
- Decode local video and supported audio through the WebCodecs API.
- Load magnet links or `.torrent` files.
- Browse torrent contents and select an individual video file.
- Stream torrent video through FFmpeg as fragmented MP4.
- Load external `.ass`, `.ssa`, `.srt`, or `.vtt` subtitles.
- Render ASS/SSA subtitles with JASSUB.
- Show torrent metadata, peer count, download speed, file progress, and playback status.
- Serve the Vite frontend and torrent API from one Express server.

## How It Works

There are two playback paths:

### Local file playback

1. The browser reads the selected file.
2. `WebDemuxer` inspects container metadata and extracts codec configuration.
3. `VideoDecoder` and `AudioDecoder` decode supported video and audio with WebCodecs.
4. Decoded video frames are drawn to a canvas.
5. External SRT/VTT subtitles are matched against the current playback time, while ASS/SSA subtitles are rendered by JASSUB.

This path does not upload the local file to the server. Browser support for the detected codec is still required.

### Torrent playback

1. A magnet URI or `.torrent` file is sent to Express.
2. `torrent-stream` creates or reuses a torrent engine and connects through configured trackers and DHT.
3. The server exposes torrent metadata and file information through REST endpoints.
4. The browser polls metadata and selects a video file.
5. The server creates a read stream for that torrent file and pipes it into FFmpeg.
6. FFmpeg transcodes the input to fragmented H.264/AAC MP4, which the browser plays in a native `<video>` element.

Torrent downloads are stored locally under `torrents-data/`, and uploaded torrent metadata is stored under `torrents-meta/` by default.

## Requirements

- Node.js 18 or newer
- npm
- FFmpeg available on the server's `PATH`
- A modern browser

Local WebCodecs playback works best in a Chromium-based browser with hardware or software codec support. Torrent playback uses normal HTML video playback after server-side FFmpeg conversion, but FFmpeg remains mandatory for the torrent streaming endpoint.

Install FFmpeg with one of the usual system package managers, for example:

```bash
# Debian/Ubuntu
sudo apt update
sudo apt install ffmpeg

# Fedora
sudo dnf install ffmpeg

# macOS with Homebrew
brew install ffmpeg
```

Verify it is installed:

```bash
ffmpeg -version
```

## Installation

```bash
git clone https://github.com/arjuns2487/web-torrent-streamer.git
cd web-torrent-streamer
npm install
```

For a reproducible install using the committed lockfile:

```bash
npm ci
```

## Running Locally

### Development

Run the torrent API and the Vite frontend in separate terminals.

Terminal 1:

```bash
node server.js
```

Terminal 2:

```bash
npm run dev
```

Vite prints the frontend URL, normally `http://localhost:5173`. The frontend looks for the torrent server at `http://<frontend-hostname>:3001` unless `VITE_STREAM_SERVER` is set.

### Production build

```bash
npm run build
node server.js
```

Open `http://localhost:3001`. The Express server serves `dist/` and falls back to `index.html` for frontend routes.

## Configuration

The server accepts these environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Express listening port |
| `DOWNLOAD_DIR` | `./torrents-data` | Directory where torrent contents are downloaded |
| `TORRENT_META_DIR` | `./torrents-meta` | Directory where uploaded `.torrent` metadata is saved |
| `VITE_STREAM_SERVER` | `http://<current-host>:3001` | Frontend torrent API base URL |

Example:

```bash
PORT=3001 \
DOWNLOAD_DIR=/data/torrents \
TORRENT_META_DIR=/data/torrent-meta \
node server.js
```

When building the frontend with a custom API host:

```bash
VITE_STREAM_SERVER=http://stream-server.local:3001 npm run build
```

## Usage

### Local media

1. Open the app.
2. Choose an `.mkv`, `.mp4`, or `.webm` file.
3. Optionally select an `.ass`, `.ssa`, `.srt`, or `.vtt` subtitle file.
4. Use the play/pause control.

If the browser reports an unsupported video or audio codec, use the torrent playback path or try a supported browser/codec.

### Torrent media

1. Paste a magnet URI and select **Load Magnet**, or choose a `.torrent` file.
2. Wait for peer connections and torrent metadata.
3. Select a video file from the torrent file list.
4. Playback starts automatically when the server can stream a discovered video file.

Torrent metadata is polled every 1.5 seconds while the selected torrent remains active.

## API

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check and active in-memory engine count |
| `POST` | `/torrents/add` | Add a magnet JSON body or multipart `.torrent` upload |
| `GET` | `/torrents/:infoHash/files` | Get torrent metadata, files, peer count, and progress |
| `GET` | `/torrents/:infoHash/stream` | FFmpeg-transcoded video stream |

Example magnet request:

```bash
curl -X POST http://localhost:3001/torrents/add \
  -H 'Content-Type: application/json' \
  -d '{"magnet":"magnet:?xt=urn:btih:YOUR_INFO_HASH"}'
```

The stream endpoint accepts:

- `fileIndex`: index of the torrent file to stream
- `t`: optional starting offset in seconds

Example:

```text
http://localhost:3001/torrents/YOUR_INFO_HASH/stream?fileIndex=0&t=0
```

## Project Structure

```text
.
├── index.html          # Browser UI shell
├── server.js           # Express API, torrent engine, FFmpeg streaming
├── src/
│   └── main.js         # Local playback, torrent UI, and subtitle logic
├── public/
│   ├── jassub-worker.* # JASSUB workers and WebAssembly assets
│   └── wasm/           # HEVC and related WebAssembly assets
├── vite.config.js      # Vite configuration
├── package.json        # Scripts and dependencies
└── package-lock.json   # Reproducible dependency versions
```

`src/style.css` is not imported by the current `index.html` entry point.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Build the frontend into `dist/` |
| `npm run preview` | Preview the production frontend through Vite |

There is no separate npm start script. In development, run `node server.js`; for a production build, run `node server.js` after `npm run build`.

## Troubleshooting

### `FFmpeg error: spawn ffmpeg ENOENT`

FFmpeg is missing or not on `PATH`. Install it and restart the Node server.

### Torrent metadata or files never appear

Check tracker/DHT connectivity, firewall rules, and peer availability. A magnet URI with no active peers or trackers may remain unresolved indefinitely.

### Browser reports an unsupported WebCodecs codec

This is usually codec-specific. Try another browser, a different media file, or the torrent FFmpeg streaming path.

### Video does not start

Confirm that the Express server is reachable on port 3001 and that FFmpeg is installed. When serving the frontend separately, set `VITE_STREAM_SERVER` to the server's reachable URL.

### CORS or remote-host issues

The Express server allows cross-origin requests from browser clients. For remote access, expose the configured `PORT` and ensure `VITE_STREAM_SERVER` points to the publicly reachable host or IP.

## Security and Data Notes

- The server is currently designed for local/self-hosted use.
- It enables broad CORS and has no authentication or authorization.
- Torrent and media streams are not origin-restricted beyond basic CORS headers.
- Downloaded torrent files remain on disk under `DOWNLOAD_DIR`.
- Uploaded torrent metadata remains under `TORRENT_META_DIR`.
- Only load torrents and media that you are legally authorized to access.

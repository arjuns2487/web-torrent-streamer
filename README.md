# MKV Web Player

A browser-based media player for local MKV/video files and torrent streaming.

## Features

- Play local `.mkv`, `.mp4`, and `.webm` files
- Decode local media with WebCodecs
- Load magnet links or `.torrent` files
- Stream torrent files through FFmpeg
- Support `.ass`, `.ssa`, `.srt`, and `.vtt` subtitles

## Requirements

- Node.js 18+
- FFmpeg
- A modern Chromium-based browser

```bash
ffmpeg -version
```

## Setup

```bash
git clone https://github.com/arjuns2487/web-torrent-streamer.git
cd web-torrent-streamer
npm install
npm run build
node server.js
```

Open `http://localhost:3001`.

For development:

```bash
# Terminal 1
node server.js

# Terminal 2
npm run dev
```

Vite will print the development URL, usually `http://localhost:5173`.

## Usage

### Local files

Choose an `.mkv`, `.mp4`, or `.webm` file, then optionally add a subtitle file. The browser decodes supported media using WebCodecs.

### Torrents

Paste a magnet link or upload a `.torrent` file. Wait for peers and metadata, then select a video file to stream.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | Express server port |
| `DOWNLOAD_DIR` | `./torrents-data` | Torrent download directory |
| `TORRENT_META_DIR` | `./torrents-meta` | Torrent metadata directory |
| `VITE_STREAM_SERVER` | `http://<host>:3001` | Torrent API URL |

```bash
PORT=3001 DOWNLOAD_DIR=/data/torrents node server.js
```

## Commands

```bash
npm run dev      # Vite development server
npm run build    # Build frontend into dist/
npm run preview  # Preview the Vite build
```

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server health |
| `POST` | `/torrents/add` | Add a magnet or `.torrent` file |
| `GET` | `/torrents/:infoHash/files` | Get torrent files and status |
| `GET` | `/torrents/:infoHash/stream` | Stream a torrent file through FFmpeg |

## Troubleshooting

- **FFmpeg not found:** Install FFmpeg and ensure `ffmpeg` is in `PATH`.
- **Torrent stuck:** Check internet, tracker/DHT access, firewall, and peer availability.
- **Unsupported codec:** Try another browser or use the torrent streaming path.
- **Cannot connect remotely:** Set `VITE_STREAM_SERVER` to the reachable server URL and open the configured port.

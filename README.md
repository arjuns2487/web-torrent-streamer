# TorrStream

TorrStream is a self-hosted web app for finding and streaming torrent media, downloading media from supported public URLs, and managing media already stored on the server. It includes a browser-based player with subtitle and audio-track controls, an offline library, and a download manager.

> **Use responsibly:** TorrStream connects to third-party search providers and download services. Only access, download, or share content you are legally authorized to use, and follow the laws and provider terms that apply to you.

## Features

- Search Apibay, YTS, Nyaa, SubsPlease, and Internet Archive; search by title or IMDb ID.
- Add a magnet URI or upload a `.torrent` file, then choose files to stream or download.
- Prioritize playable files and subtitles, and filter which file extensions are downloaded.
- Play torrent media through the server, with seeking, playback speed, audio tracks, and subtitle support for embedded and external `.srt`, `.ass`, `.ssa`, and `.vtt` tracks.
- Search for anime subtitles from SubsPlease and drop subtitle files onto the player.
- Inspect supported public media URLs and queue video or audio downloads with `yt-dlp`.
- Edit completed link downloads with trim, aspect ratio, color, and fade controls, then export with FFmpeg.
- Browse downloaded media in offline-library mode; manage torrent and link-download queues, watch history, and disk usage.
- Save playback and app preferences in browser storage.

## Requirements

- Node.js `20.19+` or `22.12+` (required by the installed Vite version).
- npm.
- FFmpeg available on the server's `PATH` for torrent streaming, media probing, subtitle conversion, and editing.
- `yt-dlp` available on the server's `PATH` for media URL inspection and downloads. You can set `YTDLP_PATH` to its executable.
- A modern browser. Chromium-based browsers are recommended.

Check the external tools before starting:

```sh
node --version
npm --version
ffmpeg -version
yt-dlp --version
```

## Quick start

```sh
git clone https://github.com/arjuns2487/web-torrent-streamer.git
cd web-torrent-streamer
npm install
npm run build
node server.js
```

Open [http://localhost:3001](http://localhost:3001). The Express server serves the production frontend from `dist/` when it exists.

### Development

Run the API server and Vite in separate terminals:

```sh
# Terminal 1
node server.js

# Terminal 2
npm run dev
```

Open the Vite URL printed in the terminal (normally [http://localhost:5173](http://localhost:5173)). The frontend connects to the API at `http://<current-host>:3001` by default. To use another API URL, set `VITE_STREAM_SERVER` before starting Vite; it is embedded into the frontend at build time.

```sh
# Example for a Vite development server
VITE_STREAM_SERVER=http://localhost:3001 npm run dev
```

For PowerShell:

```powershell
$env:VITE_STREAM_SERVER = "http://localhost:3001"
npm run dev
```

## Using the app

### Search and torrent streaming

1. Open **STREAM** and choose the provider chips you want to search.
2. Search by title or IMDb ID, or paste a magnet URI.
3. Alternatively, use **QUEUE & FILES** to upload a `.torrent` file.
4. Wait for torrent metadata and peers, then select a file to play or manage it in the queue.

Torrent availability and speed depend on the swarm, network connectivity, trackers, and the selected files.

### Link downloads

1. Open **LINKS** and submit a public HTTP(S) media page URL.
2. Choose one of the formats returned by `yt-dlp`.
3. Monitor, cancel, play, or remove jobs from **QUEUE & FILES**.
4. Use **EDIT** on a completed download to trim or adjust the output and export it.

The available formats and supported sites are determined by the installed `yt-dlp` version and the source site. Some sites may require authentication; `YTDLP_COOKIES_BROWSER` can optionally tell `yt-dlp` to read cookies from a locally installed browser.

### Player and offline library

- Use **Space** to play or pause, **Left/Right Arrow** to seek 10 seconds, and **F** to toggle fullscreen.
- Open the player controls to select playback speed, audio tracks, and subtitles.
- Drop `.srt`, `.ass`, `.ssa`, or `.vtt` files onto the player to load external subtitles.
- Turn on **OFFLINE MODE** to browse downloaded torrent and link media. Files must be present in the configured server-side download folders.
- Use **QUEUE & FILES** to inspect active torrents, link-download jobs, and stored files.

TorrStream plays torrent and server-downloaded media; it does not currently provide a general-purpose local video-file upload/playback workflow.

## Configuration

Environment variables are optional unless noted. Server-side variables are read by `server.js`; set them in the shell that starts the server. `VITE_STREAM_SERVER` is read by Vite when serving or building the frontend.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | HTTP port used by the Express API and production web app. |
| `DOWNLOAD_DIR` | `./torrents-data` | Default directory for torrent and link downloads. Paths are resolved relative to the server's working directory. |
| `TORRENT_META_DIR` | `./torrents-meta` | Directory for uploaded torrent metadata and cached provider artwork. |
| `YTDLP_PATH` | `yt-dlp` | Path or command name for the `yt-dlp` executable. On Windows, the app also checks the standard WinGet link location. |
| `YTDLP_COOKIES_BROWSER` | unset | Optional browser name passed to `yt-dlp --cookies-from-browser`. |
| `VITE_STREAM_SERVER` | `http(s)://<current-host>:3001` | API base URL compiled into the frontend. |
| `APIBAY_ENDPOINT` | `https://apibay.org/q.php` | Apibay search endpoint. |
| `ARCHIVE_ENDPOINT` | `https://archive.org/advancedsearch.php` | Internet Archive search endpoint. |
| `YTS_API_URL` | `https://yts.mx/api/v2/list_movies.json` | Primary YTS API endpoint; fallback endpoints are also configured in the app. |
| `NYAA_ENDPOINT` | Nyaa RSS search endpoint | Nyaa search endpoint. |
| `SUBSPLEASE_ENDPOINT` | `https://subsplease.org/api/` | SubsPlease API endpoint. |

Example:

```sh
PORT=3001 DOWNLOAD_DIR=/data/torrents TORRENT_META_DIR=/data/torrent-meta node server.js
```

PowerShell equivalent:

```powershell
$env:PORT = "3001"
$env:DOWNLOAD_DIR = "D:\Media\torrents"
$env:TORRENT_META_DIR = "D:\Media\torrent-meta"
node server.js
```

You can also configure separate torrent and link-download folders, allowed file types, provider selection, subtitle preferences, and other player settings in the app's **Settings** panel.

## Commands

```sh
npm install       # Install JavaScript dependencies
npm run dev       # Start the Vite frontend development server
npm run build     # Build the frontend into dist/
npm run preview   # Preview the Vite production build
node server.js    # Start the Express API and, if built, production frontend
```

`npm run preview` serves only the Vite build. Keep the Express server running as well when using app features that call the API.

## API overview

The Express server exposes the frontend and a JSON/media API on the same port.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Server status and storage summary. |
| `POST` | `/api/providers/search` | Search selected providers. |
| `GET` | `/api/providers/details` | Fetch provider metadata for a result. |
| `GET` | `/api/subtitles/subsplease` | Search SubsPlease subtitles. |
| `POST` | `/torrents/add` | Add a magnet URI or multipart `.torrent` upload. |
| `GET` | `/torrents` | List active torrent jobs. |
| `GET` | `/torrents/:infoHash/files` | Get torrent file, peer, and progress information. |
| `GET` | `/torrents/:infoHash/stream` | Stream a selected torrent file; accepts `fileIndex`, seek time `t`, and optional `audioIndex` query parameters. |
| `POST` | `/torrents/:infoHash/pause`, `/resume`, `/prioritize`, `/filter` | Control a torrent job and its file selection. |
| `GET` | `/torrents/:infoHash/tracks`, `/subtitle`, `/duration` | Inspect media tracks, convert an embedded subtitle, or probe duration. |
| `DELETE` | `/torrents/:infoHash`, `/torrents/:infoHash/files/:fileIndex` | Remove a torrent job or a downloaded file. |
| `POST` | `/api/yt/inspect`, `/api/yt/download` | Inspect a supported public media URL or queue a download. |
| `GET` | `/api/yt/downloads` | List link-download jobs. |
| `GET` | `/api/offline/library` | List available offline media. |
| `GET` | `/api/storage/files` | List files and report storage use. |
| `POST` | `/api/storage/clean-temp` | Remove recognized temporary download files. |

Additional job endpoints support canceling, playing, editing, and deleting link downloads. These endpoints are intended for use by the local TorrStream frontend.

## Data and project layout

- `server.js` — Express API, torrent engine, provider adapters, download jobs, and media processing.
- `src/main.js` — Active browser UI and player implementation.
- `index.html` — Vite frontend entry page.
- `public/` — Worker scripts and WebAssembly assets used by media/subtitle processing.
- `torrents-data/` — Default downloaded media directory (ignored by Git).
- `torrents-meta/` — Torrent metadata and poster cache directory (ignored by Git).
- `torrents-index.json`, `yt-downloads.json` — Server-side torrent metadata and link-download job state.

The repository also contains TSX editor/store files under `src/components/`, `src/store/`, and `components/`. They are not imported by the active `src/main.js` entry point and are not part of the current shipped UI.

## Security and privacy

The Express server currently binds to `0.0.0.0`, enables permissive cross-origin requests, and does not provide authentication. Run it only on a trusted machine/network; do not expose it directly to the public internet. Anyone who can reach the server may be able to control downloads, stream or delete stored files, and use configured provider/download features.

Media URLs are processed by `yt-dlp` on the server. Be mindful of what URLs you submit and which browser cookies you allow `yt-dlp` to access. Downloaded media, torrent metadata, and job state are stored on the server; player preferences and watch history are stored in the browser.

## Troubleshooting

- **The page loads but API features fail:** Start `node server.js` and check `http://localhost:3001/api/health`. For a Vite dev server on another host, set `VITE_STREAM_SERVER` to the server's reachable URL.
- **The production server shows no app UI:** Run `npm run build` first; the Express server serves the UI from `dist/`.
- **`ffmpeg` or `yt-dlp` is not found:** Install the tool and ensure its executable is on the server process's `PATH`, or set `YTDLP_PATH` for `yt-dlp`.
- **A torrent does not start or seek:** Check peer availability, tracker/DHT access, firewall rules, and whether the selected file has enough data downloaded.
- **A link cannot be inspected or downloaded:** Check that the URL is publicly reachable and supported by your installed `yt-dlp` version. Some sites may rate-limit requests or require cookies.
- **A codec does not play in the browser:** Playback compatibility depends on the browser and the server's FFmpeg output.

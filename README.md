# TestMediaWebApp
Test Media Web Application

## Development container

Open the repository in VS Code and run **Dev Containers: Rebuild and Reopen in Container**.
The container includes Node.js 22 and npm, and automatically installs the application's
dependencies, including TypeScript, webpack, and webpack CLI.
The optional pnpm installation is disabled because this project uses npm.
Python and Node.js setup run independently, so a Python installation failure does
not prevent npm setup. Node.js setup also installs global `tsc`, `webpack`, and
webpack CLI commands and checks their versions. The build commands below use the
project-local versions.

If npm reports a registry TLS handshake failure, check registry connectivity from
both the host and the container, including proxy and trusted CA configuration
(especially on a corporate network or VPN). Application dependency installation
still requires registry access.
Do not disable TLS certificate verification.
After fixing connectivity, retry Node.js setup from the repository root:

```bash
npm install --prefix ./src/MediaWebApp
npm install -g typescript webpack webpack-cli http-server forever
tsc --version
webpack --version
```

Run the project-local tools from the application directory:

```bash
cd src/MediaWebApp
npm run tsc -- --build tsconfig.json
npm run wp -- --config webpack.config.js
npm run serve
```

For watch mode, use `npm run tscw` or `npm run wpw`.

Alternatively, run `bash scripts/local-build.sh` from the repository root. It installs
dependencies without invoking the audit endpoint, updates the application version,
and builds using the project-local compiler and webpack. It stops on the first
failed command. The ES5 compatibility build requires the declared TypeScript 6
dependency; a globally installed TypeScript 7 cannot compile this target.

### Local scripts

Run these commands from the repository root. The build and run scripts also
support being invoked by path from another working directory:

```bash
bash scripts/local-install.sh
bash scripts/local-build.sh
bash scripts/local-run.sh
```

`local-install.sh` installs global development tools; run it from the repository
root. `local-run.sh` serves the built application at http://localhost:8080.
Use `bash scripts/local-create-music-metadata.sh --help` for the music metadata
generator's options.

### Docker

With Node.js, npm, and a running Docker daemon available, run:

```bash
bash scripts/docker-build.sh
bash scripts/docker-run.sh
```

`docker-build.sh` runs the local application build, then packages its output in
the nginx-based image `mediawebapp-image:v1`. `docker-run.sh` starts the image in
the background and serves the application at http://localhost:8081.
The older `build-docker.sh` and `run-docker.sh` names remain compatibility wrappers.

The build checks Docker connectivity before installing dependencies or compiling.
If Docker reports a missing `/var/run/docker.sock`, the daemon is not available
at the selected endpoint; this is not an application compilation error.
This project's dev container uses Docker-outside-of-Docker: it connects to the
host daemon instead of starting a separate, privileged daemon inside the container.
The feature mounts the host socket and configures access for the `vscode` user.
Only use it with trusted code: access to this socket grants control of host Docker,
including its containers, images, and volumes.

On Windows with Docker Desktop and Ubuntu/WSL:

1. Start Docker Desktop with Linux containers and enable **Settings > Resources >
   WSL Integration** for your Ubuntu distribution.
2. Verify `docker ps` works in the Ubuntu/WSL terminal.
3. Open the repository in VS Code from that terminal (`code .`).
4. Run **Dev Containers: Rebuild and Reopen in Container**. An existing container
   must be recreated to apply the host socket mount; reopening a terminal is not enough.
5. In the new dev-container terminal, run `docker ps` and `docker info`, then retry
   `bash scripts/docker-build.sh` and `bash scripts/docker-run.sh`.

Do not run the old Docker-in-Docker initialization command; this setup does not
need an inner daemon or privileged-container mode. Outside the dev container,
start Docker Desktop or your system's Docker service before using the scripts.
Images and containers created from the dev container are visible on the host;
the application port is published on the host at http://localhost:8081.

Dependency auditing is separate from building. Run `npm audit` from
`src/MediaWebApp` when your registry's audit endpoint is available, and review
dependency fixes before applying them. The build does not run `npm audit fix`
or automatically change dependencies to remediate audit findings.

### Local media-server library

The Azure library remains the default. To try the local library with the sample
files in `media/audios`, `media/photos`, and `media/videos`, run:

```bash
bash scripts/docker-mediaserver-build.sh
bash scripts/docker-mediaserver-run.sh
bash scripts/docker-mediaserver-build-datajson.sh
```

In the web app, open **Settings**, select the local media library, set the server
URL to `http://localhost:8082`, and save. Music, pictures, videos, and their
search results then use the local library; radio and TV remain unchanged. Switch
back to Azure in Settings when desired. Local links use `/Local Music`,
`/Local Photo`, and `/Local Video` roots.

The image includes the sample files. To serve other host directories instead,
set any of `MUSIC_DIR`, `PHOTO_DIR`, and `VIDEO_DIR` to absolute paths before
running the container; each directory is mounted read-only. For example:

```bash
MUSIC_DIR=/absolute/path/to/music \
PHOTO_DIR=/absolute/path/to/photos \
VIDEO_DIR=/absolute/path/to/videos \
bash scripts/docker-mediaserver-run.sh
bash scripts/docker-mediaserver-build-datajson.sh
```

The container paths default to `/media/audios`, `/media/photos`, and
`/media/videos`. The `musicpath`, `photopath`, and `videopath` variables can
override them when starting the container; they must be distinct, non-overlapping
absolute paths outside `/app` and `/data`. Host paths must be accessible to the
Docker daemon. The generator indexes MP3, M4A, AAC, FLAC, JPEG, PNG, and MP4
files, ignores symlinks and hidden entries, and infers music artist and album
from directories. Music album artwork can be named `artwork.jpg`; a video poster
can be named `<video-basename>.artwork.jpg`.

The generator writes `musicsdata.json`, `photosdata.json`, `videosdata.json`,
and legacy music index files to `src/mediaserver/data`; it does not change the
Azure catalogs. Run it again after changing media files. Its URLs default to
`http://localhost:8082`; set `MEDIASERVER_PUBLIC_URL` when generating if the
browser reaches the server at another address. Use the same address in Settings.
Set `MEDIASERVER_PORT` consistently for the run and generation commands if
changing the host port. Use `MEDIASERVER_NAME` consistently if changing the
container name. Recreate the container to change its mounts or environment.

The server binds to host loopback by default and has **no authentication**.
Anyone able to reach it can request files from its configured media directories
and catalogs, including files not indexed by the generator. Only serve trusted
media on a trusted network; do not expose it publicly. For remote clients,
configure `MEDIASERVER_BIND`, a reachable `MEDIASERVER_PUBLIC_URL`, firewall
rules, and an authenticated HTTPS reverse proxy as appropriate. HTTPS web apps
cannot generally load media from an HTTP server because of mixed-content rules.
Browser CORS requests are allowed by default only from
`http://localhost:8080`, `http://127.0.0.1:8080`,
`http://localhost:8081`, and `http://127.0.0.1:8081`. Set
`MEDIASERVER_ALLOWED_ORIGINS` when running the container to a comma-separated
list of exact trusted app origins when using other addresses. CORS is not
authentication and does not restrict non-browser clients.

## Asset URL Options

The TV catalog groups free live channels by country. Availability can vary by
location, programme, browser, and broadcaster; parliamentary feeds may not
always be broadcasting. BBC News Pashto is in Pashto; BBC One and other UK
iPlayer channels are not included because they require UK access and sign-in.

The download button saves music, photos, and videos as files. Cross-origin media
servers must allow the app's origin to make CORS GET requests; otherwise the app
reports an error. Cross-origin downloads are buffered in browser memory before
being saved, which can be significant for large videos.

Each music, photo, radio, video, and TV asset panel has a link button (`fa-link`)
immediately to the right of its favorite star. Click it to copy the asset's
absolute app URL with `&action=play&mode=fullscreen`. The app confirms the copy
or reports a clipboard error. Opening the link remains subject to browser
autoplay and fullscreen permissions.

All round icon buttons show a descriptive tooltip on hover, using the same
browser-provided bubble as Copy link (its color depends on the browser and OS).
Labels follow the application language and update with playback actions such
as Play/Pause, Mute/Unmute, and slideshow controls.

Open an asset with `index.html?path=<encoded-asset-path>`. Optional parameters:

- `action=play`: start playback (subject to browser autoplay permissions).
- `action=pause`: initialize and start the audio, video, TV, or radio stream,
	then immediately pause it when playback begins (subject to browser autoplay
	permissions). Press Play to resume the initialized stream.
- `action=stop`: leave playback stopped at the beginning.
- `mode=window`: use the normal inline player.
- `mode=fullwindow`: expand the visual player within the browser window.
- `mode=fullscreen`: request browser fullscreen for the visual player.
- `mode=play`: compatibility alias for `action=play`, including music and radio.
	An explicit `action` takes precedence.
- `start=1300` or `start=00:00:01.300`: begin an audio or video file at 1.3 seconds.
	This is a playback offset, not a delay before playing. Live radio and TV ignore it.

For example, `index.html?path=%2FVideo%2FAlbum%2FMovie&action=pause&mode=fullscreen`
opens a video paused in fullscreen. Audio playback can be started with
`index.html?path=<encoded-audio-path>&action=play`.

Omitted or unrecognized parameters preserve the existing behavior. Options apply
only to the resolved asset, not folders or subsequent manual navigation. Audio
continues to use the mini player. Browsers may require a user gesture for autoplay
or native fullscreen. A URL cannot bypass this browser restriction. When a browser
such as Android Chrome blocks `action=play`, the player stays loaded, the app shows
"Tap anywhere to start playback.", and the first tap or key press outside a
control starts playback. A blocked
fullscreen request temporarily uses a full-window fallback, without an extra
overlay button. The app retries native fullscreen on a click or tap, or an
Enter/Space key press, until fullscreen starts or the requested mode is cancelled.
An automatic URL request is not a guarantee of native fullscreen: the browser
must allow it, and some devices do not support it.
On mobile, `mode=fullwindow` requests fullscreen too. Browsers without native
fullscreen support retain the full-window fallback.

`start` supports nonnegative milliseconds or `hh:mm:ss.sss` timestamps. Invalid
values are ignored; offsets beyond the file duration are clamped to its end.
For example, `index.html?path=<encoded-asset-path>&action=play&start=1300` plays
from 1.3 seconds. With `action=pause`, the file stays paused at that position until
the user presses Play. The start position is applied only once, not on every resume.

## Continuous media browsing

Music, radio, video, photo, TV, and playlist grids automatically reveal another
batch near the bottom (12 cards with the default setting). A **Load more** button
is available as a manual fallback. Modern browsers use IntersectionObserver;
older iOS uses throttled scroll events without requiring that API.

Only the visible batch and its immediate neighbors remain rendered, plus batches
containing active/paused playback, fullscreen/slideshow controls, or keyboard
focus. Evicted batches retain lightweight height placeholders and are recreated
when scrolling back. Artwork loads near the viewport and off-screen images are
released while reserving their layout space; inactive media does not
preload. Scrolling does not reconstruct the playing card or the mini player.

Back and reload preserve the visible asset and its viewport offset using
`ScrollPath`, `ScrollIndex`, and `ScrollOffset` URL parameters. Single-item
navigation retains its existing controls. Catalog loading is unchanged: legacy
music still uses generated sections; other catalogs retain their existing data
loading. This bounds live cards, not the size of the catalog or media buffers.
Real-device testing is still required for old-iPad memory and codec limits.

On iPhone home-screen apps, the navbar stays below the translucent status bar
(safe-area insets, or a 20 px fallback in portrait on iOS before 11). On phones,
the burger menu is limited to the screen height and scrolls, so every entry is
reachable in landscape.

Favorite photo slideshows display only pictures in the opened playlist, skipping
audio, video, and TV entries. They wrap within that playlist; opening another
playlist prevents the previous slideshow from updating the new playlist's pictures.
In **Settings > Favorites**, each item has **Move up**, **Move down**, and
**Remove** controls. Changes are saved immediately and determine playback and
slideshow order. Removal affects only the selected playlist, not the media file.
**Undo** restores the last removed item at its previous position; it remains
available until another edit, playlist selection change, or import.
Leaving or reloading Settings also clears Undo.
On phones, including iPhone SE in portrait and landscape, Favorites uses stacked
playlist rows with wrapped titles and 44 px touch controls. Import/export buttons
and the JSON editor stack vertically; larger screens retain the resizable table.

Run the favorites regression tests with
`node --test src/MediaWebApp/tests/favorites-settings.test.cjs`.

## Search links

Search terms and options are stored in the URL, for example
`/?path=/Search&Beatles&CaseSensitive&WholeWord`.
The term is URL-encoded. Omit `CaseSensitive` for case-insensitive searches and
`WholeWord` for substring searches. Both options are off by default.
The icon dropdown filters by All (default), Music, Radio, Video, Pictures, or TV.
Each result's Play button opens the asset and starts it with `action=play`; photos,
videos, and TV channels also use `mode=fullscreen`. The URL link shows the media
file name and displays the asset in the media panel without starting it
(Ctrl/Cmd-click or middle-click opens it in a new tab).
All searches all five media catalogs; other choices load only the selected catalog
(search-only music chunks on legacy browsers). Changing the type reruns a non-empty search.
Filtered links append `&MediaType=Music`, `Radio`, `Video`, `Photo` (Pictures), or
`TV`; omit this parameter to search all types. The filter is restored on Back
and reload, even when the search term is empty.
Whole Word uses Unicode letters, numbers, and underscores as word characters.
The build generates `data/search-word-ranges.json` for these boundaries, so
older Safari does not need Unicode property escapes or regex lookbehind.
Deploy this file with the application. The build also generates
`data/music-search/index.json` and numbered search chunks, each at most 256 KiB
and 256 tracks. Deploy the entire generated directory with each catalog update.
Legacy browsers scan these chunks sequentially instead of requesting every
artist and album section. The dialog displays completed/total chunks and scanning
yields regularly to keep the UI responsive. Each search download times out after
30 seconds and reports an error rather than waiting indefinitely. Opening a
result still loads only its artist/album path from the navigation sections.
On legacy browsers, results display 100 rows per page with previous/next controls,
so broad queries do not create thousands of table rows at once. All matches
remain accessible; modern browsers retain the existing full results table.
Opening a result adds a history entry; browser Back restores the search term,
options, and results. Search links also work on reload or when opened directly.
Starting a non-empty search displays a `Search for [string]` progress dialog,
which closes when the search finishes or encounters an error. Search terms are displayed as text, not interpreted as HTML.
Each result has a Play button that opens the asset, and a media-type icon. The
Open and Type columns are sized to their translated labels and content. The Match
column lists Artist and Album (Music only), Path, Description, and URL, omitting
empty fields. Description metadata tags such as `{{Track: 1}}` are shown as
`Track: 1`; Music omits Artist and Album there because they have their own lines.
URLs are links whose visible text keeps only the host and a shortened file name,
so query strings such as access signatures are not displayed.

Run the focused search regression tests with
`node --test src/MediaWebApp/tests/search.test.cjs` from the repository root.

## Audio Mini Player

Music and Radio show the mini player when playback starts. The panel hides after
the Mini player display period configured in Settings (10000 ms by default),
without stopping audio. Two flashing buttons beside the app name remain available:
Play/Pause toggles the current song or radio stream without opening the panel,
and the headphones button reopens the mini player. The two buttons stay grouped
on one row, with the app name shortened as needed on narrow screens. Player interaction restarts
the countdown. Stop removes both menu buttons.
Reduced-motion preferences disable flashing.
On iOS versions before 10, mute controls explain that the device's hardware
volume buttons are required; playback continues and the UI does not claim that
sound was muted. This also applies to video and TV controls, including fullscreen.
Modern browsers retain software mute/unmute.
Video and TV mute icons show the available action consistently in inline,
full-window, and fullscreen controls: a crossed-out speaker to mute, or a
speaker with sound waves to unmute. Switching display modes preserves the
current mute setting.
The inline video and TV full-window button is available only during playback;
it is hidden before playback starts and while paused, stopped, or ended.

The timeline, Play/Pause, and Stop share the first row. Artwork sits to the right
of rows 2-4. Music lists artist, album, and track on those rows, with Previous
and Mute at the bottom left and playback mode and Next at the bottom right.
Radio shows the station name on row 2, leaving rows 3-4 empty beside the logo.
Row 5 has Previous and Mute on the left and Next on the right, with no play-mode
button.
Navigation skips non-playable entries in the current album or radio group and
disables at either end. With four media panels per row, the mini player is no
wider than two panel columns and is horizontally centered.

Run its regression tests with
`node --test src/MediaWebApp/tests/mini-player.test.cjs`.

## Icons

The app self-hosts Font Awesome Free 7.3.1 through the pinned
`@fortawesome/fontawesome-free` dependency. Webpack copies its CSS, fonts, and
license into the build. Thin icons require Font Awesome Pro, so the app uses
Free solid icons (and a regular star for the add-favorite action).
Legacy Safari uses explicit glyph mappings in `legacy.css` with the bundled
Font Awesome 4 WOFF font, including the copy-link and show-mini-player icons.
Default category artwork and captions follow the color selected in Settings;
custom album art, photos, and channel logos remain unchanged. Compact desktop
menus show icons with translated tooltips; mobile menus retain their labels.

## Fullscreen On iOS

The app requests native element fullscreen when the browser supports it.
Otherwise, photos and videos use an overlay sized to the visible viewport,
including updates when rotating or when browser controls change size.
Media retains its aspect ratio, so black letterboxing can be expected.

Safari's URL and history toolbar cannot be hidden by CSS or JavaScript using
the overlay fallback on iOS 9.3.5. This applies to photos, videos, and TV;
the overlay fills the page's visible viewport, not Safari's browser window.
For a toolbar-free experience with the app's slideshow and navigation controls:

1. Open the app in Safari and tap Share, then Add to Home Screen.
2. Leave Safari and launch the app using its new Home Screen icon.

The app already declares Apple's standalone web-app metadata. iOS 9 does not
have the newer Open as Web App switch; enable it if offered on newer iOS.
The iOS status bar may still be visible. Launching the bookmark inside Safari
does not activate standalone mode. Native fullscreen and Home Screen behavior
still need verification on the target iOS device.

Run the focused fullscreen tests with
`node --test src/MediaWebApp/tests/fullscreen.test.cjs`.

## Legacy iPad / iOS 9.3.5

The shared application and webpack startup runtime target ES5. A compatibility
bundle loads JavaScript API polyfills before the vendor scripts and application.
Browsers without CSS Grid get theme-aware fallback styling, WOFF icons, and a
non-Grid mini player. Scrolling text remains static without ResizeObserver.
Icon-only fullscreen controls and mini-player buttons use absolute centering
instead of relying on Safari 9's button flex alignment.
Fullscreen overlays use pixel dimensions and also work without VisualViewport.

HLS-capable Safari uses its native player without downloading hls.js or dash.js.
Edge uses hls.js when Media Source is available, even if it reports native HLS
support; it falls back to native playback if hls.js is unsupported.
Modern streaming engines load on demand on MSE-capable browsers. Deploy the
entire build directory, including the compatibility bundle, legacy stylesheet,
fonts, and streaming chunks, rather than copying only main-bundle.js.

Media catalogs use `html/data/[media]sdata.json`: `musicsdata.json`,
`radiosdata.json`, `tvsdata.json`, `videosdata.json`, and `photosdata.json`.
The build copies them to `build/data/` using the same filenames.

The build also generates `data/music/*.json` from `musicsdata.json`. Legacy
browsers download the artist index, then album and track sections on demand instead of parsing the
entire music catalog at startup. Deploy these files together with the application
and original catalog; missing sections report an error rather than downloading
the full catalog as a fallback. Modern browsers keep the original catalog path.
Regression tests enforce a 256 KiB maximum section size for the shipped catalog.

This is an initial compatibility implementation, not certification on iOS 9.
Test on the actual iPad, in portrait and landscape:

1. Navigation: menus, album/folder drill-down, previous/next, browser Back, and reload.
2. Audio: tap Play, pause/resume, seek, stop, change tracks, and reopen the mini player.
3. Video: H.264/AAC MP4 playback, pause/resume, seek, stop, and fullscreen.
4. HLS: an unencrypted H.264/AAC `.m3u8` stream using MPEG-TS segments.
5. Photos: open, previous/next, slideshow, rotate, and exit fullscreen.

Playback must begin with a user tap. Old Safari may use its own native video
fullscreen UI, and automatic advance may require another tap. DASH, DRM,
newer codecs/HLS formats and cloud administration are outside this
legacy test scope. Media hosts must provide HTTPS/certificates and formats
accepted by iOS 9; JavaScript polyfills cannot add missing native codecs or TLS
capabilities. Clear the cached site assets on the iPad after deploying.
Playback failures include the native MediaError code or browser exception name;
report that suffix when investigating AAC streams (2: network, 3: decoding,
4: unsupported source). A reachable stream on a modern computer does not prove
its HTTPS certificate chain or audio format works on iOS 9.
For example, Let's Encrypt's ISRG Root X1 is trusted by default only from
[iOS 10 onward](https://letsencrypt.org/docs/certificate-compatibility/).
Streams using that chain need an alternative endpoint or a server-side relay
with a certificate trusted by iOS 9; changing audio MIME types cannot fix this.

Build and run the compatibility and existing regression tests from the root:

```bash
npm --prefix src/MediaWebApp run tsc -- --noEmit
npm --prefix src/MediaWebApp run wp
node --test src/MediaWebApp/tests/*.test.cjs
```

The compatibility tests check ES5 parsing of every startup script and native
HLS routing; they do not emulate the iOS 9 media engine.

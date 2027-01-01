const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const acorn = require("acorn");
const ts = require("typescript");

const root = path.join(__dirname, "..");

test("copy-link and mini-player menu icons have literal legacy WOFF glyph fallbacks", () => {
    const legacy = fs.readFileSync(path.join(root, "html/legacy.css"), "utf8");
    const fontAwesome = fs.readFileSync(path.join(root, "html/dist/css/font-awesome.min.css"), "utf8");
    const html = fs.readFileSync(path.join(root, "html/index.html"), "utf8");
    const mediaView = fs.readFileSync(path.join(root, "ts/MediaView.ts"), "utf8");
    const menuButton = html.match(/<button\b[^>]*id="media-mini-player-button"[^]*?<\/button>/)?.[0];
    const copyButton = mediaView.match(/protected CreateCopyLinkButtonMarkup\b[^]*?\n    \}/)?.[0];
    assert.ok(menuButton);
    assert.ok(copyButton);
    for(const markup of [menuButton, copyButton.replace(/\\"/g, '"')]) {
        const icon = markup.match(/<i class="fa-solid (fa-[a-z-]+)"/)?.[1];
        assert.ok(icon);
        const glyph = fontAwesome.match(new RegExp("\\." + icon + ':before\\{content:"(\\\\[a-f0-9]+)"\\}'))?.[1];
        assert.ok(glyph, icon + " must exist in the bundled legacy font");
        const fallback = legacy.match(new RegExp("\\.media-legacy \\." + icon + '::before\\s*\\{\\s*content:\\s*"([^"]+)"'))?.[1];
        assert.equal(fallback, glyph, icon + " must render without CSS custom properties");
    }
});

function compile(file) {
    return ts.transpileModule(fs.readFileSync(path.join(root, "ts", file), "utf8"), {
        compilerOptions: {
            target: ts.ScriptTarget.ES5,
            module: ts.ModuleKind.CommonJS,
            downlevelIteration: true,
            esModuleInterop: true
        }
    }).outputText;
}

test("every startup script, including webpack runtime and vendor scripts, parses as ES5", () => {
    const html = fs.readFileSync(path.join(root, "build/index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    for(const [tag, inline] of scripts) {
        const src = tag.match(/\bsrc="([^"]+)"/)?.[1];
        const code = src ? fs.readFileSync(path.join(root, "build", src), "utf8") : inline;
        assert.doesNotThrow(() => acorn.parse(code, { ecmaVersion: 5 }), src || "inline startup script");
    }
    assert.ok(html.indexOf('src="compatibility-bundle.js"') < html.indexOf('src="dist/js/jquery.min.js"'));
});

function tvHarness({ native = true, mediaSource = false, userAgent = "Safari", importPlayer } = {}) {
    const errors = [];
    const imports = [];
    let active = -1;
    const video = {
        isConnected: true, muted: false, src: "", loads: 0, plays: 0,
        canPlayType: () => native ? "maybe" : "",
        load() { this.loads++; },
        removeAttribute() { this.src = ""; }
    };
    class MediaView {
        StopMiniPlayer() {}
        CancelInitialPause() {}
        StopMedia() { active = -1; }
        GetMediaManager() {
            return {
                GetIndexActiveMediaMediaObject: () => active,
                SetIndexActiveMediaMediaObject: value => { active = value; },
                ShowAlertPopupError: message => errors.push(message)
            };
        }
        GetVideoId() { return "video"; }
        GetVideoBackgroundId() { return "background"; }
        GetFullscreenButtonId() { return "fullscreen"; }
        hideButton() {}
    }
    const background = { style: {} };
    const context = {
        exports: {}, Promise,
        console: { error: (...args) => errors.push(args[0]) },
        window: mediaSource ? { MediaSource: function() {} } : {},
        navigator: { userAgent },
        document: { getElementById: id => id === "video" ? video : background },
        require(name) {
            if(name === "./MediaView") return { MediaView, PlayMediaElement: media => { media.plays++; } };
            if(name === "./Common") return { GetCurrentString: text => text };
            imports.push(name);
            if(importPlayer) return importPlayer(name);
            throw new Error("Unexpected streaming engine load: " + name);
        }
    };
    vm.createContext(context);
    // ES2020 keeps the mocked base class native; the startup artifact is checked separately above.
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, "ts/TVView.ts"), "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true }
    }).outputText;
    vm.runInContext(compiled, context);
    const view = new context.exports.TVView();
    const media = url => ({ GetIndex: () => 0, GetContentUrl: () => url, GetParent: () => null });
    return { view, video, imports, errors, media, background };
}

test("native HLS starts synchronously without importing modern streaming libraries", () => {
    const state = tvHarness({ mediaSource: true });
    const url = "https://media.test/live.M3U8?token=test";
    state.view.StartMedia(state.media(url));
    assert.equal(state.video.src, url);
    assert.equal(state.video.plays, 1);
    assert.equal(state.background.style.visibility, "visible");
    assert.deepEqual(state.imports, []);
    assert.deepEqual(state.errors, []);
});

test("Edge prefers HLS.js over native HLS when Media Source is available", async () => {
    let loaded;
    class Hls {
        static Events = { ERROR: "error", MEDIA_ATTACHED: "attached", MANIFEST_PARSED: "manifest" };
        static isSupported() { return true; }
        callbacks = {};
        on(event, callback) { this.callbacks[event] = callback; }
        loadSource(url) { loaded = url; }
        attachMedia() { this.callbacks.attached(); this.callbacks.manifest(); }
    }
    const state = tvHarness({
        native: true, mediaSource: true, userAgent: "Mozilla/5.0 Chrome/159.0 Safari/537.36 Edg/159.0",
        importPlayer: () => ({ __esModule: true, default: Hls })
    });
    const media = state.media("https://media.test/live.m3u8");
    state.view.StartMedia(media);
    await new Promise(setImmediate);
    assert.deepEqual(state.imports, ["hls.js"]);
    assert.equal(loaded, media.GetContentUrl());
    assert.equal(state.video.src, "");
    assert.equal(state.video.plays, 1);
    assert.deepEqual(state.errors, []);
});

test("Edge falls back to native HLS when HLS.js is unsupported", async () => {
    const state = tvHarness({
        native: true, mediaSource: true, userAgent: "Mozilla/5.0 Edg/159.0",
        importPlayer: () => ({ __esModule: true, default: class { static isSupported() { return false; } } })
    });
    const media = state.media("https://media.test/live.m3u8");
    state.view.StartMedia(media);
    await new Promise(setImmediate);
    assert.equal(state.video.src, media.GetContentUrl());
    assert.equal(state.video.loads, 1);
    assert.equal(state.video.plays, 1);
    assert.deepEqual(state.errors, []);
});

test("Edge without Media Source still uses native HLS", () => {
    const state = tvHarness({ native: true, userAgent: "Mozilla/5.0 Edg/159.0" });
    const media = state.media("https://media.test/live.m3u8");
    state.view.StartMedia(media);
    assert.equal(state.video.src, media.GetContentUrl());
    assert.equal(state.video.plays, 1);
    assert.deepEqual(state.imports, []);
    assert.deepEqual(state.errors, []);
});

test("browsers without MSE reject DASH and non-native HLS without loading incompatible code", () => {
    for(const url of ["https://media.test/live.mpd", "https://media.test/live.m3u8"]) {
        const state = tvHarness({ native: false });
        state.view.StartMedia(state.media(url));
        assert.deepEqual(state.imports, []);
        assert.equal(state.video.plays, 0);
        assert.equal(state.errors.length, 1);
    }
});

test("stopping while a streaming engine loads prevents delayed playback", async () => {
    let supportedChecks = 0;
    const state = tvHarness({
        native: false, mediaSource: true,
        importPlayer: () => ({
            __esModule: true,
            default: class {
                static isSupported() { supportedChecks++; return true; }
                constructor() { throw new Error("Cancelled player must not be constructed"); }
            }
        })
    });
    const media = state.media("https://media.test/live.m3u8");
    const request = {};
    state.view.streamRequests[0] = request;
    const loading = state.view.StartStreamingPlayer(media, state.video, request, true);
    state.view.StopMedia(media);
    await loading;
    assert.equal(state.video.plays, 0);
    assert.equal(supportedChecks, 0);
    assert.equal(Object.keys(state.view.hlsPlayers).length, 0);
    assert.equal(state.errors.filter(error => error === "Unable to play this TV stream in this browser.").length, 0);
});

test("streaming engine loading failures are reported", async () => {
    const state = tvHarness({ native: false, mediaSource: true, importPlayer: () => { throw new Error("Offline"); } });
    const request = {};
    state.view.streamRequests[0] = request;
    await state.view.StartStreamingPlayer(state.media("https://media.test/live.m3u8"), state.video, request, true);
    assert.ok(state.errors.includes("Unable to play this TV stream in this browser."));
});

test("modern HLS still loads, attaches, plays, and is destroyed on stop", async () => {
    let attached;
    let loaded;
    let destroyed = false;
    class Hls {
        static Events = { ERROR: "error", MEDIA_ATTACHED: "attached", MANIFEST_PARSED: "manifest" };
        static isSupported() { return true; }
        callbacks = {};
        on(event, callback) { this.callbacks[event] = callback; }
        loadSource(url) { loaded = url; }
        attachMedia(video) {
            attached = video;
            this.callbacks.attached();
            this.callbacks.manifest();
        }
        destroy() { destroyed = true; }
    }
    const state = tvHarness({
        native: false, mediaSource: true,
        importPlayer: () => ({ __esModule: true, default: Hls })
    });
    const media = state.media("https://media.test/live.m3u8");
    state.view.StartMedia(media);
    await new Promise(setImmediate);
    assert.deepEqual(state.imports, ["hls.js"]);
    assert.equal(attached, state.video);
    assert.equal(loaded, media.GetContentUrl());
    assert.equal(state.video.plays, 1);
    state.view.StopMedia(media);
    assert.equal(destroyed, true);
    assert.deepEqual(state.errors, []);
});

test("modern DASH still initializes and is reset on stop", async () => {
    let initialized;
    let reset = false;
    const player = {
        initialize(...args) { initialized = args; },
        on() {},
        reset() { reset = true; }
    };
    const MediaPlayer = () => ({ create: () => player });
    MediaPlayer.events = { ERROR: "error" };
    const state = tvHarness({
        native: false, mediaSource: true,
        importPlayer: () => ({ __esModule: true, MediaPlayer, supportsMediaSource: () => true })
    });
    const media = state.media("https://media.test/live.mpd");
    state.view.StartMedia(media);
    await new Promise(setImmediate);
    assert.deepEqual(state.imports, ["dashjs"]);
    assert.deepEqual(initialized, [state.video, media.GetContentUrl(), true]);
    state.view.StopMedia(media);
    assert.equal(reset, true);
    assert.deepEqual(state.errors, []);
});

test("old Safari play() returning void works, and rejected playback is reported", async () => {
    const context = {
        exports: {}, require: () => ({ isNullOrUndefined: value => value == null, GetCurrentString: text => text }),
        console: { error() {} }, MediaError: { MEDIA_ERR_ABORTED: 1 }
    };
    vm.createContext(context);
    vm.runInContext(compile("MediaView.ts"), context);
    const errors = [];
    const view = { GetMediaManager: () => ({ ShowAlertPopupError: error => errors.push(error) }) };
    context.exports.PlayMediaElement({ play() {} }, view);
    assert.deepEqual(errors, []);
    const denied = new Error("Playback denied");
    denied.name = "NotAllowedError";
    context.exports.PlayMediaElement({ play: () => Promise.reject(denied) }, view);
    await Promise.resolve();
    assert.equal(errors.length, 1);
    assert.match(errors[0], /\(NotAllowedError\)$/);
    const legacyMedia = { play() {}, error: { code: 4 } };
    context.exports.PlayMediaElement(legacyMedia, view);
    legacyMedia.onerror();
    assert.equal(errors.length, 2);
    assert.match(errors[1], /\(MediaError 4\)$/);
    legacyMedia.error.code = 1;
    legacyMedia.onerror();
    assert.equal(errors.length, 2);
    const interrupted = new Error("The play() request was interrupted by a call to pause().");
    interrupted.name = "AbortError";
    context.exports.PlayMediaElement({ paused: true, error: null, play: () => Promise.reject(interrupted) }, view);
    await Promise.resolve();
    assert.equal(errors.length, 2);
    context.exports.PlayMediaElement({ paused: false, error: null, play: () => Promise.reject(interrupted) }, view);
    await Promise.resolve();
    assert.equal(errors.length, 3);
});

test("blocked URL autoplay starts on the first page tap, not on controls, and stops retrying once playing", async () => {
    const listeners = new Map();
    const mediaListeners = new Map();
    const blocked = new Error("play() can only be initiated by a user gesture.");
    blocked.name = "NotAllowedError";
    let allowed = false;
    const audio = {
        paused: true, error: null, isConnected: true, plays: 0,
        getAttribute: () => "https://media.test/song.m4a",
        addEventListener: (type, listener) => mediaListeners.set(type, listener),
        removeEventListener: type => mediaListeners.delete(type),
        play() {
            this.plays++;
            this.paused = !allowed;
            return allowed ? Promise.resolve() : Promise.reject(blocked);
        }
    };
    class Element { constructor(control) { this.control = control; } closest() { return this.control ? this : null; } }
    const context = {
        exports: {}, Element, console: { error() {} }, MediaError: { MEDIA_ERR_ABORTED: 1 },
        require: () => ({ isNullOrUndefined: value => value == null, GetCurrentString: text => text }),
        document: {
            getElementById: id => id === "media-mini-audio" ? audio : null,
            addEventListener: (type, listener) => listeners.set(type, listener),
            removeEventListener: type => listeners.delete(type)
        }
    };
    vm.createContext(context);
    vm.runInContext(compile("MediaView.ts"), context);
    const messages = [];
    const manager = {
        GetIndexActiveMediaMediaObject: () => 3,
        ShowAlertPopupInformation: message => messages.push(["info", message]),
        ShowAlertPopupError: message => messages.push(["error", message])
    };
    const view = Object.create(context.exports.MediaView.prototype);
    view.GetMediaManager = () => manager;
    const song = { GetType: () => "Music", GetIndex: () => 3 };
    view.RetryUrlPlaybackOnGesture(song);
    context.exports.PlayMediaElement(audio, view);
    await Promise.resolve();
    assert.deepEqual(messages, [["info", "Tap anywhere to start playback."]]);
    listeners.get("click")({ target: new Element(true) });
    assert.equal(audio.plays, 1);
    allowed = true;
    listeners.get("touchend")({ target: new Element(false) });
    assert.equal(audio.plays, 2);
    mediaListeners.get("playing")();
    assert.equal(listeners.size, 0);
});

test("media views initialize without ResizeObserver on old Safari", () => {
    const context = { exports: {}, require: () => ({}) };
    vm.createContext(context);
    vm.runInContext(compile("MediaView.ts"), context);
    const view = new context.exports.MediaView(null, null);
    assert.doesNotThrow(() => view.InitializeScrollingText({ GetType: () => "Music" }));
});

function muteHarness(userAgent, type) {
    const messages = [];
    const errors = [];
    const media = { muted: false, paused: false };
    const button = (display, disabled) => ({
        style: { display }, disabled, innerHTML: "",
        setAttribute() {}
    });
    const elements = {
        [type === "Music" || type === "Radio" ? "audio" : "video"]: media,
        mute: button("block", false), unmute: button("none", true), fullscreenMute: button("block", false)
    };
    const manager = {
        ShowModalBox: (title, message) => messages.push(message),
        ShowAlertPopupError: message => errors.push(message)
    };
    const context = {
        exports: {}, navigator: { userAgent },
        document: { getElementById: id => elements[id] ?? null },
        console: { error() {} },
        require: () => ({
            isNullOrUndefined: value => value == null, GetCurrentString: text => text,
            MediaModelBoxType: { Ok: 1 }
        })
    };
    vm.createContext(context);
    vm.runInContext(compile("MediaView.ts"), context);
    const view = new context.exports.MediaView(null, manager);
    view.GetAudioId = () => "audio";
    view.GetVideoId = () => "video";
    view.GetMuteButtonId = () => "mute";
    view.GetUnmuteButtonId = () => "unmute";
    view.GetFullscreenMuteButtonId = () => "fullscreenMute";
    view.ShowFullscreenControls = () => {};
    return { view, media, elements, messages, errors, current: { GetIndex: () => 0 } };
}

test("stopped video volume events do not reveal mute controls", () => {
    const state = muteHarness("Desktop", "Video");
    const manager = state.view.GetMediaManager();
    manager.GetIndexActiveMediaMediaObject = () => -1;
    state.elements.mute.style.display = "block";
    state.elements.unmute.style.display = "block";
    state.view.EventVolumeChangeMedia(null, state.current, state.view);
    assert.equal(state.elements.mute.style.display, "none");
    assert.equal(state.elements.unmute.style.display, "none");
    assert.equal(state.elements.fullscreenMute.style.display, "none");
});

test("paused video hides card and fullscreen mute controls", () => {
    const state = muteHarness("Desktop", "Video");
    state.media.paused = true;
    state.media.currentTime = 12;
    state.elements.mute.style.display = "block";
    state.elements.unmute.style.display = "block";
    state.view.EventPauseMedia(null, state.current, state.view);
    assert.equal(state.elements.mute.style.display, "none");
    assert.equal(state.elements.unmute.style.display, "none");
    assert.equal(state.elements.fullscreenMute.style.display, "none");
});

test("legacy iOS media and fullscreen mute leave playback and mute state unchanged and explain hardware volume", () => {
    for(const type of ["Music", "Radio", "Video", "TV"]) {
        const state = muteHarness("Mozilla/5.0 (iPad; CPU OS 9_3_5 like Mac OS X)", type);
        state.view.MuteMedia(null, state.current, state.view);
        assert.equal(state.media.muted, false);
        assert.equal(state.media.paused, false);
        assert.equal(state.elements.mute.style.display, "block");
        assert.equal(state.elements.unmute.style.display, "none");
        if(type === "Video" || type === "TV")
            state.view.ToggleFullscreenMute(state.current);
        assert.ok(state.messages.every(message => message === "Use the volume buttons on your iOS device to mute sound."));
        assert.equal(state.messages.length, type === "Video" || type === "TV" ? 2 : 1);
        assert.equal(state.media.muted, false);
    }
});

test("modern media and fullscreen controls still mute and unmute", () => {
    const state = muteHarness("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", "Video");
    state.view.MuteMedia(null, state.current, state.view);
    assert.equal(state.media.muted, true);
    assert.equal(state.elements.unmute.style.display, "block");
    state.view.UnmuteMedia(null, state.current, state.view);
    assert.equal(state.media.muted, false);
    state.view.ToggleFullscreenMute(state.current);
    assert.equal(state.media.muted, true);
    state.view.ToggleFullscreenMute(state.current);
    assert.equal(state.media.muted, false);
    assert.deepEqual(state.messages, []);
});

test("failed software mute is reported without updating the buttons to a false mute state", () => {
    const state = muteHarness("Desktop", "Video");
    Object.defineProperty(state.media, "muted", { value: false, writable: false });
    state.view.MuteMedia(null, state.current, state.view);
    assert.equal(state.elements.mute.style.display, "block");
    assert.equal(state.elements.unmute.style.display, "none");
    assert.deepEqual(state.errors, ["Unable to change mute setting."]);
});

test("a delayed loading-popup hide cannot close a newer search dialog", () => {
    const timers = new Map();
    let timerId = 0;
    let visible = false;
    const message = { innerHTML: "" };
    const context = {
        window: {
            clearTimeout: id => timers.delete(id),
            setTimeout: callback => { timers.set(++timerId, callback); return timerId; }
        },
        document: { getElementById: id => id === "modalpopupmessage" ? message : {} },
        isNullOrUndefined: value => value == null
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaManager.ts",
        fs.readFileSync(path.join(root, "ts/MediaManager.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name.text === "MediaManager");
    const selected = ["modalPopupHideTimer", "ShowModalPopup", "HideModalPopup", "HideModalPopupAsync"];
    const members = declaration.members.filter(member => selected.includes(member.name?.getText(source))).map(member => member.getText(source));
    vm.runInContext(ts.transpileModule("class MediaManager {" + members.join("\n") + "};globalThis.Manager=MediaManager;", {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    const manager = new context.Manager();
    manager.DisplayBox = () => { visible = true; };
    manager.HideBox = () => { visible = false; };
    manager.ShowModalPopup("Loading Music data...");
    manager.HideModalPopupAsync();
    assert.equal(timers.size, 1);
    manager.ShowModalPopup("Search for Needle");
    assert.equal(timers.size, 0);
    assert.equal(visible, true);
    assert.equal(message.innerHTML, "Search for Needle");
    manager.HideModalPopupAsync();
    manager.HideModalPopup();
    assert.equal(timers.size, 0);
    assert.equal(visible, false);
});

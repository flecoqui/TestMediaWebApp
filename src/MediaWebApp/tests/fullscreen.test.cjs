const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function eventTarget(values = {}) {
    const listeners = new Map();
    return Object.assign(values, {
        addEventListener(type, listener) {
            if(!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(listener);
        },
        removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
        dispatch(type, event = {}) { for(const listener of listeners.get(type) ?? []) listener(event); },
        count(type) { return listeners.get(type)?.size ?? 0; }
    });
}

function harness({ native = false, viewport = true } = {}) {
    const classes = new Set();
    const properties = new Map();
    const buttons = [];
    const container = {
        isConnected: true,
        appendChild: button => buttons.push(button),
        classList: {
            add: (...values) => values.forEach(value => classes.add(value)),
            remove: (...values) => values.forEach(value => classes.delete(value)),
            contains: value => classes.has(value)
        },
        style: {
            setProperty: (name, value) => properties.set(name, value),
            removeProperty: name => properties.delete(name)
        }
    };
    const visualViewport = eventTarget({ width: 375, height: 620, offsetLeft: 0, offsetTop: 0 });
    const window = eventTarget({ innerWidth: 375, innerHeight: 667, visualViewport: viewport ? visualViewport : null });
    const document = eventTarget({
        fullscreenEnabled: native,
        createElement: () => eventTarget({ remove() { buttons.splice(buttons.indexOf(this), 1); } }),
        getElementById: id => id === "container" ? container : {},
        querySelector: () => classes.has("media-fullscreen-active") ? container : null,
        body: { classList: { add() {}, toggle() {} } }
    });
    const context = {
        window, document, console: { error() {} }, Promise, GetCurrentString: value => value,
        isNullOrUndefined: value => value == null,
        navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 1 }
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const selected = ["initialStartPositions", "initialSeekCleanup", "initialPauseCleanup", "CancelInitialPause", "StartPausedMedia", "SeekInitialPosition", "fullscreenViewportCleanup", "urlFullscreenCleanup", "EnterUrlFullscreen", "EnterFullscreenFallback", "EnterFullscreen", "ExitFullscreen", "EnterAppWindow", "ApplyOpenParameters", "SetMediaMuted", "MuteMedia", "UnmuteMedia", "ToggleFullscreenMute", "UpdateFullscreenMute", "UpdateFullscreenState", "fullscreenEventCleanup", "RegisterFullscreenViewEvents", "UpdateDisplayModeButtons"];
    const members = declaration.members.filter(member => selected.includes(member.name?.getText(source))).map(member => member.getText(source));
    const parser = source.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === "ParseMediaStartTime");
    vm.runInContext(ts.transpileModule(parser.getText(source).replace("export ", "") + "\nclass MediaView {" + members.join("\n") + "};globalThis.View=MediaView;", {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    const view = new context.View();
    view.GetFullscreenContainerId = () => "container";
    view.GetVideoId = () => "video";
    view.GetAudioId = () => "audio";
    view.SupportsAppWindow = () => false;
    view.IsFullscreen = () => classes.has("media-fullscreen-active");
    for(const method of ["UpdateFullscreenToggle", "UpdateFullscreenMute", "UpdateDisplayModeButtons", "ShowFullscreenControls", "ClearFullscreenControlTimer"])
        view[method] = () => {};
    return { view, container, classes, properties, buttons, window, visualViewport, document, parseStart: context.ParseMediaStartTime,
        media: { GetIndex: () => 0 } };
}

test("fallback covers the visual viewport and follows rotation and toolbar offsets", () => {
    const state = harness();
    state.view.EnterFullscreen(state.media);
    assert.equal(state.properties.get("width"), "375px");
    assert.equal(state.properties.get("height"), "620px");
    Object.assign(state.visualViewport, { width: 667, height: 320, offsetLeft: 4, offsetTop: 12 });
    state.visualViewport.dispatch("resize");
    assert.equal(state.properties.get("width"), "667px");
    assert.equal(state.properties.get("height"), "320px");
    assert.equal(state.properties.get("left"), "4px");
    assert.equal(state.properties.get("top"), "12px");
    state.visualViewport.offsetTop = 0;
    state.visualViewport.dispatch("scroll");
    assert.equal(state.properties.get("top"), "0px");
    state.view.ExitFullscreen(state.media);
    assert.equal(state.properties.size, 0);
    assert.equal(state.classes.has("media-fullscreen-active"), false);
    assert.equal(state.window.count("resize"), 0);
    assert.equal(state.visualViewport.count("resize"), 0);
    assert.equal(state.visualViewport.count("scroll"), 0);
});

test("native element fullscreen is attempted on capable iOS browsers", () => {
    const state = harness({ native: true });
    let requests = 0;
    state.container.requestFullscreen = () => { requests++; return Promise.resolve(); };
    state.view.EnterFullscreen(state.media);
    assert.equal(requests, 1);
    assert.equal(state.classes.has("media-fullscreen-fallback"), false);
});

test("a rejected native request falls back to the visual viewport", async () => {
    const state = harness({ native: true });
    state.container.requestFullscreen = () => Promise.reject(new Error("Unsupported"));
    state.view.EnterFullscreen(state.media);
    await Promise.resolve();
    assert.equal(state.classes.has("media-fullscreen-fallback"), true);
    assert.equal(state.properties.get("width"), "375px");
});

test("fallback works without VisualViewport and does not duplicate listeners", () => {
    const state = harness({ viewport: false });
    state.view.EnterFullscreen(state.media);
    state.view.EnterFullscreen(state.media);
    assert.equal(state.window.count("resize"), 1);
    state.window.innerWidth = 667;
    state.window.innerHeight = 375;
    state.window.dispatch("resize");
    assert.equal(state.properties.get("width"), "667px");
    assert.equal(state.properties.get("height"), "375px");
    state.container.isConnected = false;
    state.window.dispatch("resize");
    assert.equal(state.window.count("resize"), 0);
});

test("switching from fallback to App Window removes viewport overrides", () => {
    const state = harness();
    state.container.focus = () => {};
    state.view.EnterFullscreen(state.media);
    state.view.SupportsAppWindow = () => true;
    state.view.EnterAppWindow(state.media);
    assert.equal(state.properties.size, 0);
    assert.equal(state.window.count("resize"), 0);
    assert.equal(state.classes.has("media-app-window"), true);
});

test("video and TV full-window buttons follow playback state, including resize and reload", () => {
    for(const type of ["Video", "TV", "Photo"]) {
        const state = harness();
        eventTarget(state.container);
        const video = eventTarget({ paused: true, ended: false });
        const appWindow = eventTarget({ parentElement: { hidden: false } });
        const elements = { container: state.container, video, appWindow };
        state.document.getElementById = id => elements[id] ?? null;
        state.media.GetType = () => type;
        state.view.SupportsAppWindow = () => true;
        state.view.GetAppWindowButtonId = () => "appWindow";
        for(const name of ["Fullscreen", "FullscreenToggle", "FullscreenMute", "FullscreenStop",
            "FullscreenExit", "FullscreenPrevious", "FullscreenNext", "Start"])
            state.view["Get" + name + "ButtonId"] = () => "unused";
        state.view.GetFullscreenSliderId = () => "unused";
        state.view.UpdateDisplayModeButtons = Object.getPrototypeOf(state.view).UpdateDisplayModeButtons;
        state.view.RegisterFullscreenViewEvents(state.media, type === "Photo");
        assert.equal(appWindow.parentElement.hidden, type !== "Photo", "initial state");
        for(const event of ["play", "playing"]) {
            video.paused = false;
            video.dispatch(event);
            assert.equal(appWindow.parentElement.hidden, false, event);
        }
        video.paused = true;
        video.dispatch("pause");
        assert.equal(appWindow.parentElement.hidden, type !== "Photo", "pause");
        state.window.dispatch("resize");
        assert.equal(appWindow.parentElement.hidden, type !== "Photo", "resize while paused");
        video.paused = false;
        video.dispatch("playing");
        assert.equal(appWindow.parentElement.hidden, false, "resume");
        video.ended = true;
        video.dispatch("ended");
        assert.equal(appWindow.parentElement.hidden, type !== "Photo", "ended");
        Object.assign(video, { paused: true, ended: false });
        video.dispatch("emptied");
        assert.equal(appWindow.parentElement.hidden, type !== "Photo", "stop or reload");
        state.view.SupportsAppWindow = () => false;
        video.paused = false;
        state.window.dispatch("resize");
        assert.equal(appWindow.parentElement.hidden, true, "mobile");
        state.view.fullscreenEventCleanup.get(0)();
        for(const event of ["play", "playing", "pause", "ended", "emptied"])
            assert.equal(video.count(event), 0);
    }
});

test("video and TV mute actions match between inline, full-window and native fullscreen controls", () => {
    for(const type of ["Video", "TV"]) {
        const state = harness({ native: true });
        const video = { muted: false, paused: false };
        const button = icon => ({
            innerHTML: '<strong><i class="fa-solid ' + icon + '"></i></strong>',
            style: { display: "none" }, disabled: false, attributes: {},
            setAttribute(name, value) { this.attributes[name] = value; }
        });
        const mute = button("fa-volume-xmark");
        const unmute = button("fa-volume-high");
        const expanded = button("fa-volume-high");
        const elements = { container: state.container, video, mute, unmute, expanded };
        state.document.getElementById = id => elements[id] ?? null;
        state.container.focus = () => {};
        state.container.classList.toggle = (name, active) =>
            active ? state.classes.add(name) : state.classes.delete(name);
        state.view.GetMuteButtonId = () => "mute";
        state.view.GetUnmuteButtonId = () => "unmute";
        state.view.GetFullscreenMuteButtonId = () => "expanded";
        state.view.SupportsAppWindow = () => true;
        state.view.UpdateFullscreenMute = Object.getPrototypeOf(state.view).UpdateFullscreenMute;
        state.media.GetType = () => type;
        const assertAction = muted => {
            assert.equal(video.muted, muted);
            assert.equal(expanded.attributes["aria-label"], muted ? "Unmute" : "Mute");
            const inline = muted ? unmute : mute;
            assert.equal(inline.style.display, "block");
            assert.equal(expanded.innerHTML.match(/fa-volume-[\w-]+/)[0],
                inline.innerHTML.match(/fa-volume-[\w-]+/)[0]);
        };
        state.view.MuteMedia(null, state.media, state.view);
        state.view.EnterAppWindow(state.media);
        assertAction(true);
        state.container.requestFullscreen = () => {
            state.document.fullscreenElement = state.container;
            return Promise.resolve();
        };
        state.view.EnterFullscreen(state.media);
        state.view.UpdateFullscreenState(state.media);
        assertAction(true);
        state.view.UnmuteMedia(null, state.media, state.view);
        state.view.UpdateFullscreenMute(state.media);
        assertAction(false);
        state.document.fullscreenElement = null;
        state.view.EnterAppWindow(state.media);
        assertAction(false);
    }
});

function openAsset(query, { desktop = false, ...options } = {}) {
    const state = harness(options);
    const calls = [];
    Object.assign(state.media, { HasChild: () => false, GetContentUrl: () => "movie.mp4", GetType: () => "Video" });
    state.view.GetVideoBackgroundId = () => "background";
    state.view.GetFullscreenToggleButtonId = () => "toggle";
    state.view.GetFullscreenMuteButtonId = () => "mute";
    state.view.displayButton = id => calls.push("show:" + id);
    state.view.SupportsAppWindow = () => desktop;
    state.container.focus = () => {};
    const element = eventTarget({ pause: () => calls.push("pause") });
    state.document.getElementById = id => id === "container" ? state.container : id === "video" ? element : null;
    state.view.StartMedia = () => calls.push("play");
    state.view.RetryUrlPlaybackOnGesture = () => {};
    state.view.PauseMedia = () => calls.push("pause");
    state.view.StopMedia = () => { calls.push("stop"); state.view.ExitFullscreen(state.media); };
    state.view.ApplyOpenParameters(state.media, new URLSearchParams(query));
    return { ...state, element, calls };
}

test("URL action=pause starts playback and pauses it as soon as it plays in fullscreen", () => {
    const state = openAsset("action=pause&mode=fullscreen");
    assert.deepEqual(state.calls, ["play", "show:toggle", "show:mute"]);
    state.element.dispatch("playing");
    assert.deepEqual(state.calls, ["play", "show:toggle", "show:mute", "pause"]);
    assert.equal(state.classes.has("media-fullscreen-active"), true);
});

test("URL actions play, pause and stop are independent of display mode", () => {
    for(const action of ["play", "pause", "stop"])
        assert.deepEqual(openAsset("action=" + action).calls, [action === "pause" ? "play" : action]);
    assert.deepEqual(openAsset("mode=fullscreen").calls, ["show:toggle", "show:mute"]);
    assert.deepEqual(openAsset("").calls, []);
    assert.deepEqual(openAsset("action=invalid&mode=invalid").calls, []);
});

test("URL stop can keep the stopped asset expanded", () => {
    const state = openAsset("action=stop&mode=fullscreen");
    assert.deepEqual(state.calls, ["stop", "show:toggle", "show:mute"]);
    assert.equal(state.classes.has("media-fullscreen-active"), true);
});

test("URL fullwindow requests native fullscreen on mobile", () => {
    const state = harness({ native: true });
    state.document.getElementById = id => id === "container" ? state.container : null;
    let requests = 0;
    state.container.requestFullscreen = () => { requests++; return Promise.resolve(); };
    Object.assign(state.media, { HasChild: () => false, GetContentUrl: () => "movie.mp4", GetType: () => "Video" });
    state.view.GetVideoBackgroundId = () => "background";
    state.view.GetFullscreenToggleButtonId = () => "toggle";
    state.view.GetFullscreenMuteButtonId = () => "mute";
    state.view.displayButton = () => {};
    state.view.ApplyOpenParameters(state.media, new URLSearchParams("mode=fullwindow"));
    assert.equal(requests, 1);
    assert.equal(state.classes.has("media-fullscreen-fallback"), false);
});

test("URL photo and video fullscreen retry on interaction without adding an overlay button", async () => {
    for(const type of ["Photo", "Video"]) {
        const state = harness({ native: true });
        state.media.GetType = () => type;
        state.document.getElementById = id => id === "container" ? state.container : null;
        let requests = 0;
        state.container.requestFullscreen = () => ++requests <= 2
            ? Promise.reject(new Error("User activation required")) : Promise.resolve();
        state.view.EnterUrlFullscreen(state.media);
        await Promise.resolve();
        assert.equal(state.classes.has("media-fullscreen-fallback"), true);
        assert.equal(state.buttons.length, 0);
        for(let attempt = 0; attempt < 2; attempt++) {
            state.document.dispatch("click", { type: "click" });
            await Promise.resolve();
            assert.equal(state.document.count("click"), 1);
        }
        assert.equal(requests, 3);
        state.document.fullscreenElement = state.container;
        state.document.dispatch("fullscreenchange");
        assert.equal(state.buttons.length, 0);
        assert.equal(state.classes.has("media-fullscreen-fallback"), false);
        assert.equal(state.properties.size, 0);
        assert.equal(state.document.count("fullscreenchange"), 0);
        assert.equal(state.document.count("click"), 0);
        assert.equal(state.document.count("keydown"), 0);
    }
});

test("exiting a pending URL fullscreen request removes its interaction listeners", async () => {
    const state = harness({ native: true });
    state.document.getElementById = id => id === "container" ? state.container : null;
    state.container.requestFullscreen = () => Promise.reject(new Error("User activation required"));
    state.view.EnterUrlFullscreen(state.media);
    await Promise.resolve();
    state.view.ExitFullscreen(state.media);
    assert.equal(state.buttons.length, 0);
    assert.equal(state.document.count("fullscreenchange"), 0);
    assert.equal(state.document.count("webkitfullscreenchange"), 0);
    assert.equal(state.document.count("click"), 0);
    assert.equal(state.document.count("keydown"), 0);
});

test("URL fullscreen retries on activation keys but not Escape or cancelled events", async () => {
    const state = harness({ native: true });
    state.document.getElementById = id => id === "container" ? state.container : null;
    let requests = 0;
    state.container.requestFullscreen = () => {
        requests++;
        return Promise.reject(new Error("User activation required"));
    };
    state.view.EnterUrlFullscreen(state.media);
    await Promise.resolve();
    state.document.dispatch("keydown", { type: "keydown", key: "Escape" });
    state.document.dispatch("click", { type: "click", defaultPrevented: true });
    assert.equal(requests, 1);
    for(const key of ["Enter", " "]) {
        state.document.dispatch("keydown", { type: "keydown", key });
        await Promise.resolve();
    }
    assert.equal(requests, 3);
    state.container.focus = () => {};
    state.view.SupportsAppWindow = () => true;
    state.view.EnterAppWindow(state.media);
    state.document.dispatch("click", { type: "click" });
    assert.equal(requests, 3, "choosing full-window must cancel the fullscreen retry");
});

test("unsupported photo fullscreen keeps the fallback without an unusable prompt", () => {
    const state = harness();
    state.document.getElementById = id => id === "container" ? state.container : null;
    state.view.EnterUrlFullscreen(state.media);
    assert.equal(state.classes.has("media-fullscreen-fallback"), true);
    assert.equal(state.buttons.length, 0);
});

test("mode=play is accepted for audio and radio while action takes precedence", () => {
    assert.deepEqual(openAsset("mode=play").calls, ["play"]);
    const state = openAsset("mode=play&action=pause");
    state.element.dispatch("playing");
    assert.deepEqual(state.calls, ["play", "pause"]);
});

test("URL fullscreen uses the native video API when iOS lacks element fullscreen", () => {
    const state = harness();
    let requests = 0;
    const video = { webkitEnterFullscreen: () => requests++ };
    state.document.getElementById = id => id === "container" ? state.container : video;
    state.view.EnterFullscreen(state.media);
    assert.equal(requests, 1);
    assert.equal(state.classes.has("media-fullscreen-fallback"), false);
});

test("start accepts milliseconds and hh:mm:ss.sss and rejects malformed offsets", () => {
    const { parseStart } = harness();
    for(const [text, seconds] of [["1300", 1.3], ["00:00:01.300", 1.3], ["01:02:03.456", 3723.456],
        ["0", 0], ["00:00:00.000", 0], ["100:00:00", 360000]])
        assert.equal(parseStart(text), seconds, text);
    for(const text of [null, "", "-1", "abc", "Infinity", "00:60:00.000", "00:00:60", "1:2:3", "00:00:01.3000", "1e3"])
        assert.equal(parseStart(text), null, text);
});

function pausedFile(start, type = "Video") {
    const state = harness();
    const element = eventTarget({ readyState: 0, currentTime: 0, duration: 100, paused: false,
        load() {}, pause() { this.paused = true; } });
    Object.assign(state.media, { HasChild: () => false, GetContentUrl: () => "file", GetType: () => type });
    state.view.GetVideoBackgroundId = () => "background";
    state.document.getElementById = id => id === (type === "Music" || type === "Radio" ? "media-mini-audio" : "video") ? element : null;
    state.view.StartMedia = () => {
        element.load();
        if(type === "Music" || type === "Video")
            state.view.SeekInitialPosition(state.media, element);
    };
    state.view.ApplyOpenParameters(state.media, new URLSearchParams({ action: "pause", start }));
    return { ...state, element };
}

test("start seeks initialized audio and video before the immediate pause", () => {
    for(const type of ["Music", "Video"]) {
        for(const start of ["1300", "00:00:01.300"]) {
            const state = pausedFile(start, type);
            assert.equal(state.element.currentTime, 0);
            state.element.readyState = 1;
            state.element.dispatch("loadedmetadata");
            assert.equal(state.element.currentTime, 1.3);
            assert.equal(state.element.count("loadedmetadata"), 0);
            state.element.dispatch("playing");
            assert.equal(state.element.paused, true);
            assert.equal(state.element.currentTime, 1.3);
            state.element.currentTime = 7;
            state.view.SeekInitialPosition(state.media, state.element);
            assert.equal(state.element.currentTime, 7);
        }
    }
});

test("URL pause initializes Music, Radio, Video and asynchronous TV, then pauses only once", () => {
    for(const type of ["Music", "Radio", "Video", "TV"]) {
        const state = pausedFile("1300", type);
        assert.equal(state.element.paused, false);
        state.element.dispatch("play");
        assert.equal(state.element.paused, false);
        state.element.dispatch("playing");
        assert.equal(state.element.paused, true);
        assert.equal(state.element.count("playing"), 0);
        state.element.paused = false;
        state.element.dispatch("playing");
        assert.equal(state.element.paused, false, "manual resume must not pause again");
    }
});

test("failed, ended or cancelled initialization cannot pause later playback", () => {
    for(const event of ["error", "ended", "cancel"]) {
        const state = pausedFile("0");
        if(event === "cancel")
            state.view.CancelInitialPause(state.element);
        else
            state.element.dispatch(event);
        state.element.dispatch("playing");
        assert.equal(state.element.paused, false);
        for(const name of ["playing", "error", "ended"])
            assert.equal(state.element.count(name), 0);
    }
});

test("start clamps to duration and ignores live streams and invalid values", () => {
    const state = pausedFile("999999");
    state.element.readyState = 1;
    state.element.dispatch("loadedmetadata");
    assert.equal(state.element.currentTime, 100);
    for(const [start, type] of [["bad", "Video"], ["1300", "Radio"], ["1300", "TV"]]) {
        const live = pausedFile(start, type);
        live.element.readyState = 1;
        live.element.dispatch("loadedmetadata");
        assert.equal(live.element.currentTime, 0);
        assert.equal(live.element.count("loadedmetadata"), 0);
    }
});

test("URL window keeps the asset in its normal card", () => {
    const state = openAsset("action=pause&mode=window");
    assert.deepEqual(state.calls, ["play"]);
    state.element.dispatch("playing");
    assert.deepEqual(state.calls, ["play", "pause"]);
    assert.equal(state.classes.has("media-fullscreen-active"), false);
});

test("URL fullwindow uses the app window layout on desktop", () => {
    const state = openAsset("mode=fullwindow", { desktop: true });
    assert.equal(state.classes.has("media-app-window"), true);
    assert.equal(state.classes.has("media-fullscreen-fallback"), false);
});

test("URL options never start playback for a folder or an asset without a source", () => {
    for(const folder of [true, false]) {
        const state = harness();
        state.media.HasChild = () => folder;
        state.media.GetContentUrl = () => folder ? "folder" : "";
        state.view.StartMedia = () => assert.fail("Not a playable asset");
        state.view.ApplyOpenParameters(state.media, new URLSearchParams("action=play&mode=fullscreen"));
    }
});

test("URL navigation captures options before history changes and retains them for reload", async () => {
    const source = ts.createSourceFile("Index.ts",
        fs.readFileSync(path.join(__dirname, "../ts/Index.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(item => item.name.getText(source) === "RenderViewFromPath"));
    const location = { href: "http://localhost/index.html?path=%2FVideo%2FMovie&action=pause&mode=fullscreen&start=1300",
        search: "?path=%2FVideo%2FMovie&action=pause&mode=fullscreen&start=1300" };
    let assetPath = "/Video/Movie";
    const asset = { GetPath: () => assetPath };
    const root = { GetChildWithName: () => asset };
    let current;
    let applied = 0;
    const replaceLocation = url => {
        const next = new URL(url, location.href);
        location.href = next.href;
        location.search = next.search;
    };
    const manager = {
        GetCurrentMediaObject: () => current,
        NavigateToChild: () => true,
        MakeViewControlVisible() {},
        SetCurrentMediaObject: value => { current = value; },
        ReplaceNavigationState: () => replaceLocation("/index.html?path=" + encodeURIComponent(assetPath)),
        CreateMediaView: value => {
            assert.equal(value, asset);
            return { ApplyOpenParameters(opened, parameters) {
                assert.equal(opened, asset);
                assert.equal(parameters.get("action"), "pause");
                assert.equal(parameters.get("mode"), "fullscreen");
                assert.equal(parameters.get("start"), "1300");
                applied++;
            } };
        }
    };
    const context = {
        URL, URLSearchParams, window: { location, history: { state: "/Video/Movie",
            replaceState: (state, title, url) => replaceLocation(url) } },
        mediaManager: manager, mediaId: "mainview", MediaObject: class {},
        isNullOrUndefined: value => value == null,
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        RenderVideoPageAsync: async () => { current = root; replaceLocation("/index.html?path=%2FVideo"); },
        RenderTVPageAsync: async () => { await Promise.resolve(); current = root; }
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(declaration.getText(source) + ";globalThis.render=RenderViewFromPath;", {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    await context.render("/Video/Movie", true);
    assert.equal(applied, 1);
    assert.equal(new URL(location.href).searchParams.get("action"), "pause");
    assert.equal(new URL(location.href).searchParams.get("mode"), "fullscreen");
    assert.equal(new URL(location.href).searchParams.get("start"), "1300");
    await context.render("/Video/Missing", true);
    assert.equal(applied, 1);
    for(const prefix of ["TV", "Cloud TV", "TV Channels"]) {
        current = null;
        assetPath = "/" + prefix + "/Movie";
        replaceLocation("/index.html?path=" + encodeURIComponent(assetPath) + "&action=pause&mode=fullscreen&start=1300");
        await context.render(assetPath, true);
    }
    assert.equal(applied, 4);
});
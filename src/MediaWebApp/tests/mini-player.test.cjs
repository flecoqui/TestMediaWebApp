const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function harness(userAgent = "Desktop") {
    const messages = [];
    const stored = new Map();
    const timers = new Map();
    let timerId = 0;
    let now = 0;
    const panel = { hidden: true, dataset: {}, contains: element => element === panel };
    const artwork = { src: "", hidden: true, removeAttribute() { this.src = ""; } };
    const artworkIcon = { hidden: true, className: "" };
    const listeners = new Map();
    const audio = {
        src: "", muted: false, paused: true, currentTime: 0,
        addEventListener(type, listener) {
            if(!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(listener);
        },
        removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
        dispatch(type) { for(const listener of listeners.get(type) ?? []) listener(); },
        getAttribute: name => name === "src" ? audio.src : null,
        removeAttribute() { this.src = ""; },
        pause() { this.paused = true; },
        load() {}
    };
    const document = {
        activeElement: null,
        getElementById: id => elements[id] ?? null
    };
    const button = {
        hidden: true, attributes: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        focus() { document.activeElement = this; }
    };
    const playbackButton = {
        hidden: true, attributes: {}, innerHTML: "",
        setAttribute(name, value) { this.attributes[name] = value; }
    };
    const elements = {
        "media-mini-player": panel,
        "media-mini-audio": audio,
        "media-mini-artwork": artwork,
        "media-mini-artwork-icon": artworkIcon,
        "media-mini-player-button": button,
        "media-mini-playback-button": playbackButton
    };
    for(const id of ["previous", "next", "mute", "artist", "album", "title", "station"]) {
        elements["media-mini-" + id] = {
            hidden: true, disabled: true, attributes: {},
            setAttribute(name, value) { this.attributes[name] = value; }
        };
    }
    const context = {
        exports: {}, document, Storage: class {}, navigator: { userAgent },
        localStorage: {
            getItem: key => stored.get(key) ?? null,
            setItem: (key, value) => stored.set(key, value),
            removeItem: key => stored.delete(key)
        },
        window: {
            setTimeout(callback, delay) {
                timers.set(++timerId, { callback, at: now + delay });
                return timerId;
            },
            clearTimeout: id => timers.delete(id)
        },
        require: () => ({
            isNullOrUndefined: value => value == null,
            isNullOrUndefinedOrEmpty: value => value == null || value === ""
        }),
        GetCurrentString: value => value,
        MediaModelBoxType: { Ok: 1 },
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        PlayMediaElement: element => { element.paused = false; }
    };
    vm.createContext(context);
    const globals = fs.readFileSync(path.join(__dirname, "../ts/GlobalVars.ts"), "utf8");
    vm.runInContext(ts.transpileModule(globals, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
    }).outputText, context);
    context.GlobalVars = context.exports.GlobalVars;
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const selected = ["SetMediaMuted", "UpdateMiniPlayer", "UpdateMiniPlayerMute", "miniPlayerDisplayTimer", "initialPauseCleanup", "CancelInitialPause", "StartPausedMedia", "StartMiniPlayer", "ShowMiniPlayer", "StopMiniPlayer", "GetAdjacentMiniPlayerMedia"];
    const members = declaration.members.filter(member => selected.includes(member.name?.getText(source))).map(member => member.getText(source));
    vm.runInContext(ts.transpileModule("class MediaView {" + members.join("\n") + "};globalThis.View=MediaView;", {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    function createView() {
        const view = new context.View();
        view.SeekInitialPosition = () => {};
        view.GetMediaManager = () => ({
            SetIndexActiveMediaMediaObject() {},
            ShowModalBox: (title, message) => messages.push(message)
        });
        view.UpdateMiniPlayerTimeline = () => {};
        return view;
    }
    function advance(milliseconds) {
        now += milliseconds;
        for(const [id, timer] of timers) {
            if(timer.at <= now) {
                timers.delete(id);
                timer.callback();
            }
        }
    }
    const media = type => ({
        GetType: () => type, GetIndex: () => 0, GetParent: () => null,
        GetImageUrl: () => "",
        GetArtist: () => "Artist", GetAlbum: () => "Album", GetTitle: () => "Song",
        GetName: () => "Station", GetContentUrl: () => "https://media.test/audio"
    });
    return { panel, audio, button, playbackButton, artwork, artworkIcon, elements, document, timers, stored, globals: context.GlobalVars, createView, advance, media, messages };
}

test("the menu bar play/pause button toggles audio without reopening the hidden mini player", () => {
    const state = harness();
    const view = state.createView();
    view.StartMiniPlayer(state.media("Radio"));
    assert.equal(state.playbackButton.hidden, false);
    state.advance(10000);
    assert.equal(state.panel.hidden, true);
    state.audio.pause = function() { this.paused = true; this.onpause(); };
    state.playbackButton.onclick();
    assert.equal(state.audio.paused, true);
    assert.equal(state.panel.hidden, true);
    assert.equal(state.playbackButton.hidden, false);
    assert.equal(state.playbackButton.attributes["aria-label"], "Play");
    assert.match(state.playbackButton.innerHTML, /fa-play/);
    state.playbackButton.onclick();
    assert.equal(state.audio.paused, false);
    state.audio.onplaying();
    assert.equal(state.playbackButton.attributes["aria-label"], "Pause");
    assert.match(state.playbackButton.innerHTML, /fa-pause/);
    view.StopMiniPlayer();
    assert.equal(state.playbackButton.hidden, true);
    assert.equal(state.playbackButton.onclick, null);
});

test("URL pause loads and starts the shared Music and Radio player before pausing", () => {
    for(const type of ["Music", "Radio"]) {
        const state = harness();
        const view = state.createView();
        view.StartMedia = media => view.StartMiniPlayer(media);
        view.StartPausedMedia(state.media(type));
        assert.equal(state.audio.src, state.media(type).GetContentUrl());
        assert.equal(state.panel.hidden, false);
        assert.equal(state.audio.paused, false);
        state.audio.dispatch("playing");
        assert.equal(state.audio.paused, true);
    }
});

test("stopping or switching shared audio cancels a pending URL pause", () => {
    for(const stop of [false, true]) {
        const state = harness();
        const view = state.createView();
        view.StartMedia = media => view.StartMiniPlayer(media);
        view.StartPausedMedia(state.media("Music"));
        if(stop)
            view.StopMiniPlayer();
        else
            state.createView().StartMiniPlayer(state.media("Radio"));
        state.audio.paused = false;
        state.audio.dispatch("playing");
        assert.equal(state.audio.paused, false);
    }
});

test("legacy iOS music and radio mute controls explain device volume without pausing or claiming mute", () => {
    for(const type of ["Music", "Radio"]) {
        const state = harness("Mozilla/5.0 (iPad; CPU OS 9_3_5 like Mac OS X)");
        state.createView().StartMiniPlayer(state.media(type));
        const mute = state.elements["media-mini-mute"];
        const icon = mute.innerHTML;
        mute.onclick();
        assert.equal(state.audio.muted, false);
        assert.equal(state.audio.paused, false);
        assert.equal(mute.innerHTML, icon);
        assert.equal(mute.attributes["aria-label"], "Mute");
        assert.deepEqual(state.messages, ["Use the volume buttons on your iOS device to mute sound."]);
    }
});

test("modern iOS and desktop mini-player mute still toggles audio and its label", () => {
    for(const userAgent of ["Desktop", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"]) {
        const state = harness(userAgent);
        state.createView().StartMiniPlayer(state.media("Music"));
        const mute = state.elements["media-mini-mute"];
        mute.onclick();
        assert.equal(state.audio.muted, true);
        assert.equal(mute.attributes["aria-label"], "Unmute");
        mute.onclick();
        assert.equal(state.audio.muted, false);
        assert.equal(mute.attributes["aria-label"], "Mute");
        assert.deepEqual(state.messages, []);
    }
});
test("Music and Radio navigation skips unplayable entries and preserves mute at group boundaries", () => {
    for(const type of ["Music", "Radio"]) {
        const state = harness();
        const items = ["first", "", "last"].map((url, index) => ({
            ...state.media(type),
            GetIndex: () => index,
            GetParent: () => parent,
            GetContentUrl: () => url
        }));
        const parent = {
            GetChildrenLength: () => items.length,
            GetChildWithIndex: index => items[index]
        };
        const view = state.createView();
        view.StartMiniPlayer(items[0], true);
        const previous = state.elements["media-mini-previous"];
        const next = state.elements["media-mini-next"];
        assert.equal(state.panel.dataset.mediaType, type);
        assert.equal(previous.hidden, false);
        assert.equal(previous.disabled, true);
        assert.equal(previous.onclick, null);
        assert.equal(next.hidden, false);
        assert.equal(next.disabled, false);
        assert.equal(next.attributes["aria-label"], type === "Radio" ? "Next radio" : "Next song");
        next.onclick();
        assert.equal(state.audio.src, "last");
        assert.equal(state.audio.muted, true);
        assert.equal(next.disabled, true);
        assert.equal(next.onclick, null);
        assert.equal(previous.disabled, false);
        previous.onclick();
        assert.equal(state.audio.src, "first");
        assert.equal(state.audio.muted, true);
    }
});

test("switching between radio and music updates layout type and visible metadata", () => {
    const state = harness();
    const view = state.createView();
    for(const type of ["Radio", "Music", "Radio"]) {
        view.StartMiniPlayer(state.media(type));
        assert.equal(state.panel.dataset.mediaType, type);
        assert.equal(state.elements["media-mini-station"].hidden, type !== "Radio");
        for(const name of ["artist", "album", "title"])
            assert.equal(state.elements["media-mini-" + name].hidden, type === "Radio");
    }
});

test("default artwork uses Free icons while custom artwork is preserved", () => {
    for(const [type, source, icon] of [
        ["Music", "", "music"],
        ["Music", "assets/img/Music.png", "music"],
        ["Radio", "assets/img/Radio.png", "radio"]
    ]) {
        const state = harness();
        const view = state.createView();
        const media = { ...state.media(type), GetImageUrl: () => source };
        view.StartMiniPlayer(media);
        assert.equal(state.artwork.hidden, true);
        assert.equal(state.artwork.src, "");
        assert.equal(state.artworkIcon.hidden, false);
        assert.match(state.artworkIcon.className, new RegExp("fa-solid fa-" + icon + "$"));
        view.StartMiniPlayer({ ...media, GetImageUrl: () => "https://media.test/cover.jpg" });
        assert.equal(state.artwork.hidden, false);
        assert.equal(state.artwork.src, "https://media.test/cover.jpg");
        assert.equal(state.artworkIcon.hidden, true);
    }
});

test("Music and Radio auto-hide after 10000ms without stopping playback", () => {
    for(const type of ["Music", "Radio"]) {
        const state = harness();
        state.createView().StartMiniPlayer(state.media(type));
        assert.equal(state.panel.hidden, false);
        assert.equal(state.button.hidden, false);
        assert.equal(state.button.attributes["aria-expanded"], "true");
        state.advance(9999);
        assert.equal(state.panel.hidden, false);
        state.advance(1);
        assert.equal(state.panel.hidden, true);
        assert.equal(state.button.hidden, false);
        assert.equal(state.button.attributes["aria-expanded"], "false");
        assert.equal(state.audio.paused, false);
    }
});

test("touch interaction resets the mini player timer without Pointer Events", () => {
    const state = harness();
    state.createView().StartMiniPlayer(state.media("Music"));
    state.advance(9000);
    state.panel.ontouchstart();
    state.advance(9000);
    assert.equal(state.panel.hidden, false);
    state.advance(1000);
    assert.equal(state.panel.hidden, true);
});

test("stopping unloaded audio does not seek before metadata is available", () => {
    const state = harness();
    state.audio.readyState = 0;
    Object.defineProperty(state.audio, "currentTime", {
        get: () => 0,
        set() { throw new Error("InvalidStateError"); }
    });
    const view = state.createView();
    view.StartMiniPlayer(state.media("Music"));
    assert.doesNotThrow(() => view.StopMiniPlayer());
    assert.equal(state.panel.hidden, true);
});

test("reopening and interaction restart the countdown; stopping cancels it", () => {
    const state = harness();
    const view = state.createView();
    view.StartMiniPlayer(state.media("Music"));
    state.advance(10000);
    assert.equal(state.panel.hidden, true);
    state.button.onclick();
    assert.equal(state.panel.hidden, false);
    state.advance(8000);
    state.panel.onpointerdown();
    state.advance(8000);
    assert.equal(state.panel.hidden, false);
    state.audio.paused = true;
    assert.equal(state.button.hidden, false);
    view.StopMiniPlayer();
    assert.equal(state.button.hidden, true);
    assert.equal(state.button.onclick, null);
    assert.equal(state.panel.hidden, true);
    assert.equal(state.audio.src, "");
    assert.equal(state.timers.size, 0);
    state.advance(10000);
    assert.equal(state.panel.hidden, true);
});

test("shared timers cannot hide a new player early and stopped audio cannot reopen", () => {
    const state = harness();
    state.createView().StartMiniPlayer(state.media("Music"));
    state.advance(8000);
    const nextView = state.createView();
    nextView.StartMiniPlayer(state.media("Radio"));
    assert.equal(state.timers.size, 1);
    state.advance(2000);
    assert.equal(state.panel.hidden, false);
    state.advance(8000);
    assert.equal(state.panel.hidden, true);
    nextView.StopMiniPlayer();
    nextView.ShowMiniPlayer();
    assert.equal(state.panel.hidden, true);
    assert.equal(state.button.hidden, true);
});

test("the persisted period validates input and reset restores the default", () => {
    const state = harness();
    assert.equal(state.globals.GetGlobalMiniPlayerDisplayPeriod(), 10000);
    for(const invalid of [0, 99, -1, NaN, Infinity, 100.5, 2147483648]) {
        state.globals.SetGlobalMiniPlayerDisplayPeriod(invalid);
        assert.equal(state.globals.GetGlobalMiniPlayerDisplayPeriod(), 10000);
    }
    state.globals.SetGlobalMiniPlayerDisplayPeriod(1500);
    assert.equal(state.stored.get("mediawebapp-miniplayerdisplayperiod"), "1500");
    state.createView().StartMiniPlayer(state.media("Music"));
    state.advance(1500);
    assert.equal(state.panel.hidden, true);
    state.globals.ClearData();
    assert.equal(state.globals.GetGlobalMiniPlayerDisplayPeriod(), 10000);
    assert.equal(state.stored.has("mediawebapp-miniplayerdisplayperiod"), false);
});

test("auto-hide moves focus to the menu button when focus is inside the panel", () => {
    const state = harness();
    state.createView().StartMiniPlayer(state.media("Music"));
    state.document.activeElement = state.panel;
    state.advance(10000);
    assert.equal(state.document.activeElement, state.button);
});
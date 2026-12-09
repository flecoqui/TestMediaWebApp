const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function createPlaylist(name, children = []) {
    const playlist = {
        GetName: () => name,
        GetChildrenLength: () => children.length,
        GetChildWithIndex: index => children[index] ?? null,
        GetChildWithName: value => children.find(child => child.GetName() === value) ?? null,
        AddChild(child) { children.push(child); child.SetParent?.(playlist); },
        SetChildren(value) { children.splice(0, children.length, ...value); },
        RemoveChildWithName(value) {
            const index = children.findIndex(child => child.GetName() === value);
            if(index >= 0) children.splice(index, 1);
        },
        RemoveChildWithIndex(index) { children.splice(index, 1); },
        GetChildren: () => children
    };
    return playlist;
}

function harness() {
    const stored = new Map();
    const context = {
        exports: {},
        Storage: class {},
        navigator: { language: "en-US" },
        localStorage: {
            getItem: key => stored.get(key) ?? null,
            setItem: (key, value) => stored.set(key, value),
            removeItem: key => stored.delete(key)
        },
        require: () => ({
            isNullOrUndefined: value => value == null,
            isNullOrUndefinedOrEmpty: value => value == null || value === "",
            MediaObject: { Serialize: () => "{}" }
        })
    };
    vm.createContext(context);
    const source = fs.readFileSync(path.join(__dirname, "../ts/GlobalVars.ts"), "utf8");
    vm.runInContext(ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
    }).outputText, context);
    return { GlobalVars: context.exports.GlobalVars, stored };
}

function assetLinkHarness({ legacy = false, reject = false } = {}) {
    const copied = [];
    const messages = [];
    const errors = [];
    const textareas = [];
    const clicks = [];
    const button = {
        focused: false,
        addEventListener(event, callback) { if(event === "click") clicks.push(callback); },
        focus() { this.focused = true; }
    };
    const context = vm.createContext({
        URL, console: { error: (...args) => errors.push(args) },
        navigator: legacy ? {} : { clipboard: { async writeText(text) {
            if(reject) throw new Error("Permission denied");
            copied.push(text);
        } } },
        window: { location: { href: "https://example.test/app/index.html?path=%2FOld&start=999&ScrollIndex=8#old" } },
        document: {
            getElementById: id => id === "_copyLinkButtonId4" ? button : null,
            body: { appendChild: element => textareas.push(element) },
            createElement: () => ({
                style: {}, value: "", select() {}, setSelectionRange() {},
                remove() { textareas.splice(textareas.indexOf(this), 1); }
            }),
            execCommand(command) {
                assert.equal(command, "copy");
                if(reject) return false;
                copied.push(textareas[0].value);
                return true;
            }
        }
    });
    const modules = {
        "./Common": {
            isNullOrUndefined: value => value == null,
            isNullOrUndefinedOrEmpty: value => value == null || value === "",
            GetCurrentString: value => value
        },
        "./GlobalVars": { GlobalVars: { GetGlobalSlideShowPeriod: () => 3000 } }
    };
    function load(name) {
        if(modules["./" + name]) return modules["./" + name];
        const exports = {};
        const source = fs.readFileSync(path.join(__dirname, "../ts/" + name + ".ts"), "utf8");
        const compiled = ts.transpileModule(source, {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
        }).outputText;
        const execute = vm.runInContext("(function(require, exports) {" + compiled + "\n})", context);
        execute(name => modules[name] ?? {}, exports);
        modules["./" + name] = exports;
        return exports;
    }
    const { MediaObject } = load("MediaObject");
    const { MediaView } = load("MediaView");
    const manager = {
        GetPaginationSize: () => 0, GetPaginationIndex: () => 0,
        ShowAlertPopupInformation: message => messages.push(message),
        ShowAlertPopupError: message => messages.push(message)
    };
    function asset(type) {
        const media = new MediaObject("Sample", "", "sample.mp4", "artwork.jpg");
        media.SetIndex(4);
        media.GetType = () => type;
        media.GetPath = () => "/" + type + "/Café & rock + roll?#%";
        const View = load(type + "View")[type + "View"];
        return { media, view: new View(media, manager) };
    }
    return { asset, MediaView, copied, messages, errors, textareas, button, clicks, manager };
}

test("each media panel places a wired copy-link button immediately after its favorite star", async () => {
    const state = assetLinkHarness();
    for(const type of ["Music", "Photo", "Radio", "Video", "TV"]) {
        const { media, view } = state.asset(type);
        const html = view.CreateView(media);
        assert.match(html, /id="_removeFavoriteButtonId4"[^]*?<\/button><button type="button" id="_copyLinkButtonId4"/);
        assert.match(html, /aria-label="Copy asset link"[^]*?fa-solid fa-link/);
        assert.equal((html.match(/id="_copyLinkButtonId4"/g) ?? []).length, 1);
        view.RegisterViewEvents(media);
        state.clicks.at(-1).call(state.button);
        await new Promise(resolve => setImmediate(resolve));
        const copied = state.copied.at(-1);
        const url = new URL(copied);
        assert.equal(url.origin + url.pathname, "https://example.test/app/index.html");
        assert.equal(url.searchParams.get("path"), media.GetPath());
        assert.deepEqual([...url.searchParams.keys()], ["path", "action", "mode"]);
        assert.equal(url.hash, "");
        assert.ok(copied.endsWith("&action=play&mode=fullscreen"));
        assert.equal(state.messages.at(-1), "Asset link copied.");
    }
    assert.equal(state.errors.length, 0);
});

test("copy-link uses the legacy clipboard when needed and cleans up its temporary control", async () => {
    const state = assetLinkHarness({ legacy: true });
    const { media, view } = state.asset("Photo");
    await view.CopyAssetLink(state.button, media, view);
    assert.equal(new URL(state.copied[0]).searchParams.get("path"), media.GetPath());
    assert.equal(state.textareas.length, 0);
    assert.equal(state.button.focused, true);
    assert.deepEqual(state.messages, ["Asset link copied."]);
});

test("clipboard failures report an error rather than claiming the asset link was copied", async () => {
    for(const legacy of [false, true]) {
        const state = assetLinkHarness({ legacy, reject: true });
        const { media, view } = state.asset("Video");
        await view.CopyAssetLink(state.button, media, view);
        assert.deepEqual(state.messages, ["Unable to copy asset link."]);
        assert.equal(state.errors.length, 1);
        assert.equal(state.copied.length, 0);
        assert.equal(state.textareas.length, 0);
    }
});

test("the star action adds media to the selected favorites playlist", () => {
    for(const type of ["Music", "Radio", "TV", "Video", "Photo"]) {
        const second = createPlaylist("Road Trip");
        const root = createPlaylist("Favorite", [createPlaylist("Default"), second]);
        let saved = null;
        let popupMessage = null;
        const controls = {
            add: { style: {}, disabled: false },
            remove: { style: {}, disabled: true }
        };
        const context = {
            exports: {},
            document: { getElementById: id => id === "add-4" ? controls.add : controls.remove },
            GlobalVars: {
                GetGlobalCurrentFavoritePlaylistName: () => "Road Trip",
                GetGlobalFavoritePlaylists: () => root,
                SetGlobalFavoritePlaylists: value => { saved = value; }
            },
            isNullOrUndefined: value => value == null,
            isNullOrUndefinedOrEmpty: value => value == null || value === "",
            GetCurrentString: value => value,
            Music: class {}, Radio: class {}, Playlist: class {},
            TV: class {}, Photo: class {}, Video: class {}, MediaObject: class {}
        };
        vm.createContext(context);
        const source = ts.createSourceFile("MediaView.ts",
            fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"),
            ts.ScriptTarget.Latest, true);
        const declaration = source.statements.find(statement =>
            ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
        const method = declaration.members.find(member =>
            ts.isMethodDeclaration(member) && member.name.getText(source) === "AddFavoriteMedia");
        vm.runInContext(ts.transpileModule(
            "class MediaView {" + method.getText(source) + "};globalThis.View=MediaView;",
            { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
        ).outputText, context);
        const media = { GetName: () => "Song", GetType: () => type, GetIndex: () => 4 };
        const view = {
            GetAddFavoriteButtonId: () => "add-4",
            GetRemoveFavoriteButtonId: () => "remove-4",
            GetMediaManager: () => ({
                ShowAlertPopupInformation(message) { popupMessage = message; }
            })
        };
        new context.View().AddFavoriteMedia(null, media, view);
        assert.equal(second.GetChildWithName("Song").GetName(), "Song", type);
        assert.equal(saved, root, type);
        assert.equal(root.GetChildWithName("Default").GetChildrenLength(), 0, type);
        assert.equal(controls.add.style.display, "none", type);
        assert.equal(controls.remove.style.display, "block", type);
        assert.match(popupMessage, /Road Trip/, type);
    }
});

test("alert popups are shown from a hidden state and replace prior animations", () => {
    const calls = [];
    const chain = {};
    for(const method of ["stop", "css", "delay", "fadeOut"]) {
        chain[method] = (...args) => {
            calls.push([method, ...args]);
            return chain;
        };
    }
    const classes = new Set();
    const alertbox = {
        classList: {
            remove: value => classes.delete(value),
            add: value => classes.add(value)
        }
    };
    const alertmessage = { innerHTML: "" };
    const context = {
        exports: {}, $: () => chain,
        document: {
            getElementById: id => id === "alertbox" ? alertbox : alertmessage
        },
        isNullOrUndefined: value => value == null
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaManager.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaManager.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaManager");
    const selected = declaration.members.filter(member =>
        ts.isMethodDeclaration(member) &&
        ["ShowAlertPopupInformation", "ShowAlertPopupError", "ShowAlertPopup"].includes(member.name.getText(source)))
        .map(member => member.getText(source));
    vm.runInContext(ts.transpileModule(
        "class MediaManager {" + selected.join("\n") + "};globalThis.Manager=MediaManager;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const manager = new context.Manager();
    manager.ShowAlertPopupInformation("Added");
    manager.ShowAlertPopupError("Failed");
    assert.equal(alertmessage.innerHTML, "Failed");
    assert.equal(classes.has("media-alert-error"), true);
    assert.deepEqual(calls.filter(call => call[0] === "stop"), [
        ["stop", true, true], ["stop", true, true]
    ]);
    assert.deepEqual(
        calls.filter(call => call[0] === "css")
            .map(call => [call[1].display, call[1].opacity]),
        [["block", 1], ["block", 1]]
    );
    assert.deepEqual(calls.filter(call => call[0] === "fadeOut").map(call => call[1]), [1000, 1000]);
});

test("alert popups are pinned above long media pages and overlays", () => {
    const css = fs.readFileSync(path.join(__dirname, "../html/index.css"), "utf8");
    const information = css.match(/\.media-alert-information\s*\{([^}]*)\}/s)[1];
    const error = css.match(/\.media-alert-error\s*\{([^}]*)\}/s)[1];
    for(const rule of [information, error]) {
        assert.match(rule, /position:\s*fixed/);
        assert.match(rule, /top:\s*12px/);
        assert.match(rule, /right:\s*12px/);
        assert.match(rule, /z-index:\s*13000/);
    }
});

test("favorites table uses media-specific titles, menu icons, artwork, and bounded scrolling", () => {
    const sourceText = fs.readFileSync(path.join(__dirname, "../ts/SettingView.ts"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "../html/index.css"), "utf8");
    assert.match(sourceText, /GetArtist\(\), media\.GetAlbum\(\), media\.GetTitle\(\) \|\| media\.GetName\(\)/);
    assert.match(sourceText, /Music: "music"/);
    assert.match(sourceText, /Radio: "radio"/);
    assert.match(sourceText, /Video: "file-video"/);
    assert.match(sourceText, /Photo: "images"/);
    assert.match(sourceText, /TV: "tv"/);
    assert.ok(sourceText.includes("favorite-playlist-scroll"));
    assert.ok(sourceText.includes("table-striped media-resizable-table favorite-playlist-table"));
    assert.match(css, /\.favorite-playlist-scroll\s*\{[^}]*max-height:\s*336px;[^}]*overflow-y:\s*auto;/s);
    assert.match(css, /\.favorite-json-actions/);
});

test("favorite play dispatches to the native view for photo, TV, and video", () => {
    const context = { isNullOrUndefined: value => value == null };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "EventStartMedia");
    vm.runInContext(ts.transpileModule(
        "class MediaView {" + method.getText(source) + "};globalThis.View=MediaView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    for(const type of ["Photo", "TV", "Video"]) {
        const native = { StartMedia(media) { this.started = media; } };
        const playlistView = {
            GetMediaManager: () => ({ CreateMediaView: media => media.GetType() === type ? native : null }),
            StartMedia() { throw new Error("Playlist view should not handle playback."); }
        };
        const media = { GetType: () => type };
        new context.View().EventStartMedia(null, media, playlistView);
        assert.equal(native.started, media);
    }
});

function photoSlideshowHarness() {
    const timers = new Map();
    let timerId = 0;
    const image = {};
    const container = {
        isConnected: true,
        classList: { add() {}, remove() {} },
        querySelector: () => image
    };
    let displayedContainer = container;
    class MediaView {
        GetFullscreenContainerId(index) { return "photo-" + index; }
        GetFullscreenSlideshowButtonId() { return "slideshow"; }
        GetFullscreenPreviousButtonId() { return "previous"; }
        GetFullscreenNextButtonId() { return "next"; }
        HideFullscreenControls() {}
        ShowFullscreenControls() {}
        GetMediaManager() { return { SetCurrentMediaObject() {} }; }
    }
    const mediaViewSource = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = mediaViewSource.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const adjacent = declaration.members.find(member =>
        member.name?.getText(mediaViewSource) === "GetAdjacentMedia");
    const family = declaration.members.find(member =>
        member.name?.getText(mediaViewSource) === "MediaFamily");
    const baseContext = { BaseMediaView: MediaView };
    vm.createContext(baseContext);
    vm.runInContext(ts.transpileModule(
        "class MediaView extends BaseMediaView {" + family.getText(mediaViewSource) +
        adjacent.getText(mediaViewSource) + "};globalThis.Navigation=MediaView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, baseContext);
    const context = {
        exports: {},
        document: {
            getElementById: id => id.startsWith("photo-") ? displayedContainer : null
        },
        window: {
            setTimeout(fn) { const id = ++timerId; timers.set(id, fn); return id; },
            clearTimeout(id) { timers.delete(id); }
        },
        require: name => name === "./MediaView" ? { MediaView: baseContext.Navigation } : {
            GlobalVars: { GetGlobalSlideShowPeriod: () => 100 },
            GetCurrentString: value => value,
            isNullOrUndefinedOrEmpty: value => value == null || value === ""
        }
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(
        fs.readFileSync(path.join(__dirname, "../ts/PhotoView.ts"), "utf8"),
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }
    ).outputText, context);
    return {
        view: new context.exports.PhotoView(), image, timers, container,
        replaceContainer(value) { displayedContainer = value; },
        tick() {
            const [id, callback] = timers.entries().next().value;
            timers.delete(id);
            callback();
        }
    };
}

function slideshowPlaylist(entries) {
    const children = entries.map(([type, url], index) => ({
        GetType: () => type,
        GetName: () => url,
        GetIndex: () => index,
        GetContentUrl: () => url,
        GetImageUrl: () => "",
        GetParent: () => playlist
    }));
    const playlist = createPlaylist("Slideshow", children);
    return children;
}

test("favorite photo slideshows skip other media and wrap within the playlist", () => {
    const state = photoSlideshowHarness();
    const [first, , , second] = slideshowPlaylist([
        ["Photo", "first.jpg"], ["Music", "song.mp3"], ["Radio", "radio.mp3"],
        ["Photo", "second.jpg"], ["Video", "video.mp4"], ["TV", "tv.m3u8"],
        ["Photo", ""]
    ]);
    state.view.TogglePhotoSlideshow(first);
    state.tick();
    assert.equal(state.image.src, "second.jpg");
    state.tick();
    assert.equal(state.image.src, "first.jpg");
    state.view.ShowSiblingPhoto(first, 1);
    assert.equal(state.image.src, second.GetContentUrl());
    state.view.ShowSiblingPhoto(first, -1);
    assert.equal(state.image.src, first.GetContentUrl());
});

test("a replaced playlist container cannot be updated by its old slideshow timer", () => {
    const state = photoSlideshowHarness();
    const [first] = slideshowPlaylist([["Photo", "old-first.jpg"], ["Photo", "old-second.jpg"]]);
    const [next] = slideshowPlaylist([["Photo", "new-first.jpg"], ["Photo", "new-second.jpg"]]);
    state.view.TogglePhotoSlideshow(first);
    const replacementImage = { src: next.GetContentUrl() };
    state.container.isConnected = false;
    state.replaceContainer({
        isConnected: true,
        classList: { add() {}, remove() {} },
        querySelector: () => replacementImage
    });
    const nextView = new state.view.constructor();
    nextView.TogglePhotoSlideshow(next);
    state.tick();
    assert.equal(replacementImage.src, "new-first.jpg");
    assert.equal(state.timers.size, 1);
    state.tick();
    assert.equal(replacementImage.src, "new-second.jpg");
    state.tick();
    assert.equal(replacementImage.src, "new-first.jpg");
});

test("a slideshow stops scheduling after its container is removed", () => {
    const state = photoSlideshowHarness();
    const [first] = slideshowPlaylist([["Photo", "first.jpg"]]);
    state.view.TogglePhotoSlideshow(first);
    state.container.isConnected = false;
    state.replaceContainer(null);
    state.tick();
    assert.equal(state.timers.size, 0);
});

test("a mixed playlist with one photo repeats that photo, including image-only photos", () => {
    const state = photoSlideshowHarness();
    const [first] = slideshowPlaylist([["Photo", ""], ["Music", "song.mp3"]]);
    first.GetImageUrl = () => "only.jpg";
    state.view.TogglePhotoSlideshow(first);
    state.tick();
    assert.equal(state.image.src, "only.jpg");
    state.tick();
    assert.equal(state.image.src, "only.jpg");
    state.view.StopPhotoSlideshow(first);
    assert.equal(state.timers.size, 0);
});

test("Favorites previous and next navigation stays within the active media family", () => {
    const types = ["Music", "Video", "Radio", "Photo", "TV"];
    const items = types.map((type, index) => ({
        GetType: () => type,
        GetIndex: () => index,
        GetParent: () => parent
    }));
    const parent = {
        GetChildrenLength: () => items.length,
        GetChildWithIndex: index => items[index] ?? null
    };
    const context = { isNullOrUndefinedOrEmpty: value => value == null || value === "" };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const members = declaration.members.filter(member =>
        ts.isMethodDeclaration(member) &&
        ["MediaFamily", "GetAdjacentMedia"].includes(member.name.getText(source)))
        .map(member => member.getText(source));
    vm.runInContext(ts.transpileModule(
        "class MediaView {" + members.join("\n") + "};globalThis.View=MediaView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const view = new context.View();
    assert.equal(view.GetAdjacentMedia(items[0], 1), items[2]);
    assert.equal(view.GetAdjacentMedia(items[2], -1), items[0]);
    assert.equal(view.GetAdjacentMedia(items[1], 1), items[4]);
    assert.equal(view.GetAdjacentMedia(items[4], -1), items[1]);
    assert.equal(view.GetAdjacentMedia(items[3], 1), null);
});

test("favorite assets hide card pagination and keep video navigation in fullscreen controls", () => {
    const viewSource = fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8");
    assert.match(viewSource, /if\(this\.IsFavoriteAsset\(cur\)\)\s+return false;/);
    assert.match(viewSource, /const navigation = this\.IsFavoriteAsset\(cur\)/);
    assert.match(viewSource, /previousButton\?\.addEventListener\("click", \(\) => this\.ShowSiblingVideo\(cur, -1\)\)/);
    assert.match(viewSource, /nextButton\?\.addEventListener\("click", \(\) => this\.ShowSiblingVideo\(cur, 1\)\)/);
    assert.match(viewSource, /manager\?\.MakeViewControlVisible\(next\)/);
});

test("photo next preserves app-window or fullscreen mode and updates the current photo", () => {
    const source = ts.createSourceFile("PhotoView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/PhotoView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "PhotoView");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "ShowSiblingPhoto");
    const manager = { SetCurrentMediaObject(value) { this.current = value; } };
    const items = [
        { GetIndex: () => 0, GetContentUrl: () => "photo-0", GetParent: () => parent },
        { GetIndex: () => 1, GetContentUrl: () => "photo-1", GetParent: () => parent }
    ];
    const parent = {
        GetChildrenLength: () => items.length,
        GetChildWithIndex: index => items[index]
    };
    const container = {
        classList: {
            appWindow: true,
            fullscreen: true,
            contains(name) { return name === "media-app-window" ? this.appWindow : this.fullscreen; }
        }
    };
    const context = {
        document: { getElementById: () => container },
        isNullOrUndefinedOrEmpty: value => value == null || value === ""
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(
        "class PhotoView {" + method.getText(source) + "};globalThis.View=PhotoView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const view = new context.View();
    view.fullscreenPhotoIndices = { 0: 0 };
    view.GetFullscreenContainerId = () => "container";
    view.GetAdjacentMedia = () => items[1];
    view.UpdateFullscreenPhoto = () => {};
    view.ShowFullscreenControls = () => {};
    view.GetMediaManager = () => manager;
    view.ShowSiblingPhoto(items[0], 1);
    assert.equal(manager.current, items[1]);
    assert.equal(view.fullscreenPhotoIndices[0], 1);
});

test("photo fullscreen previous and next are not wired to video navigation", () => {
    const source = fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8");
    assert.match(source,
        /if\(cur\.GetType\(\) === "Video" \|\| cur\.GetType\(\) === "TV"\) \{\s+previousButton\?\.addEventListener\("click", \(\) => this\.ShowSiblingVideo\(cur, -1\)\)/);
    assert.match(source,
        /container\.classList\.remove\("media-app-window"\);/);
});

test("video view loads and plays a favorite video URL", () => {
    const video = {
        src: "", muted: false, loadCalled: false,
        load() { this.loadCalled = true; }
    };
    const background = { style: {} };
    const context = {
        exports: {},
        document: {
            getElementById: id => id === "video-4" ? video : id === "background-4" ? background : null
            , querySelectorAll: () => [video]
        },
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        PlayMediaElement: element => { element.played = true; },
        isNullOrUndefined: value => value == null
    };
    vm.createContext(context);
    const source = ts.createSourceFile("VideoView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/VideoView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "VideoView");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "StartMedia");
    vm.runInContext(ts.transpileModule(
        "class VideoView {" + method.getText(source) + "};globalThis.View=VideoView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const media = { GetIndex: () => 4, GetContentUrl: () => "https://media.test/video.mp4", GetParent: () => null };
    const manager = {
        active: -1,
        GetIndexActiveMediaMediaObject() { return -1; },
        SetIndexActiveMediaMediaObject(value) { this.active = value; }
    };
    const view = new context.View();
    view.GetVideoId = () => "video-4";
    view.GetVideoBackgroundId = () => "background-4";
    view.GetMediaManager = () => manager;
    view.StopMiniPlayer = () => {};
    view.CancelInitialPause = () => {};
    view.SeekInitialPosition = () => {};
    view.IsFavoriteAsset = () => false;
    view.SupportsAppWindow = () => true;
    view.EnterAppWindow = () => {};
    view.EnterFullscreen = () => {};
    view.StartMedia(media);
    assert.equal(video.src, media.GetContentUrl());
    assert.equal(video.loadCalled, true);
    assert.equal(video.played, true);
    assert.equal(background.style.visibility, "visible");
    assert.equal(manager.active, 4);
});

test("TV and video playback stop every other page media element", () => {
    const source = ts.createSourceFile("VideoView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/VideoView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "VideoView");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "StartMedia");
    const otherAudio = { paused: false, pause() { this.paused = true; } };
    const previousVideo = { paused: false, pause() { this.paused = true; } };
    const current = { paused: false, src: "", muted: false, load() {}, pause() { this.paused = true; } };
    const context = {
        document: {
            querySelectorAll: () => [otherAudio, previousVideo, current],
            getElementById: id => id === "video-4" ? current : id === "background-4" ? { style: {} } : null
        },
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        PlayMediaElement: () => {}
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(
        "class VideoView {" + method.getText(source) + "};globalThis.View=VideoView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const view = new context.View();
    view.StopMiniPlayer = () => {};
    view.CancelInitialPause = () => {};
    view.SeekInitialPosition = () => {};
    view.IsFavoriteAsset = () => false;
    view.SupportsAppWindow = () => true;
    view.EnterAppWindow = () => {};
    view.EnterFullscreen = () => {};
    view.GetVideoId = () => "video-4";
    view.GetVideoBackgroundId = () => "background-4";
    view.GetMediaManager = () => ({
        GetIndexActiveMediaMediaObject: () => -1,
        SetIndexActiveMediaMediaObject() {}
    });
    view.StartMedia({
        GetIndex: () => 4,
        GetParent: () => null,
        GetContentUrl: () => "https://media.test/video.mp4"
    });
    assert.equal(otherAudio.paused, true);
    assert.equal(previousVideo.paused, true);
    assert.equal(current.paused, false);
});

test("Favorites menu renders all playlist cards from the favorites root", () => {
    const sourceFile = ts.createSourceFile("Index.ts",
        fs.readFileSync(path.join(__dirname, "../ts/Index.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = sourceFile.statements.find(statement =>
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(item =>
            item.name.getText(sourceFile) === "RenderFavoritePage"));
    const selected = {
        GetName: () => "Default",
    };
    const second = { GetName: () => "Road Trip" };
    const root = {
        GetChildWithName: name => name === "Default" ? selected : null,
        GetChildWithIndex: index => index === 0 ? selected : second
    };
    const calls = [];
    const context = {
        window: {},
        GlobalVars: {
            GetGlobalFavoritePlaylists: () => root,
            GetGlobalCurrentFavoritePlaylistName: () => "Default"
        },
        isNullOrUndefined: value => value == null,
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        mediaManager: {
            SetRoot: value => calls.push(["root", value]),
            SetCurrentMediaObject: value => calls.push(["current", value]),
            RenderMediaView: value => calls.push(["render", value])
        },
        mediaPointer: null,
        HideBurgerMenu() {},
        UpdateMenuBar() {},
        SetMediaPointer() {},
        exports: {}
    };
    vm.createContext(context);
    const text = declaration.getText(sourceFile);
    vm.runInContext(ts.transpileModule(
        text + "\nglobalThis.renderFavorite=RenderFavoritePage;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    context.renderFavorite("mainview");
    assert.equal(calls.find(call => call[0] === "root")[1], root);
    assert.equal(calls.find(call => call[0] === "current")[1], selected);
    assert.deepEqual(calls.find(call => call[0] === "render"), ["render", true]);
});

test("mixed favorite cards register controls with their own media view", () => {
    const source = fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8");
    assert.match(source,
        /const view = this\.GetMediaManager\(\)\.CreateMediaView\(co\);\s+view\.RegisterViewEvents\(co\);\s+view\.InitializeViewControls\(co\);/);
    assert.doesNotMatch(source,
        /this\.RegisterViewEvents\(co\);\s+this\.InitializeViewControls\(co\);/);
});

test("favorites export and import buttons are registered and report outcomes", () => {
    const source = fs.readFileSync(path.join(__dirname, "../ts/SettingView.ts"), "utf8");
    for(const id of ["exportplaylist", "importplaylist"]) {
        const action = id === "exportplaylist" ? "ExportCurrentPlaylist" : "ImportCurrentPlaylist";
        assert.ok(source.includes(`id='${id}'`));
        assert.ok(source.includes(`onclick='window.${action}();'`));
    }
    assert.match(source, /window\.ExportCurrentPlaylist = ExportCurrentPlaylist/);
    assert.match(source, /window\.ImportCurrentPlaylist = ImportCurrentPlaylist/);
    assert.match(source, /Playlist exported\./);
    assert.match(source, /Playlist imported\./);
    assert.match(source, /Unable to import favorites playlist\./);
});

test("export writes the selected playlist JSON and import replaces its media", () => {
    const current = createPlaylist("Road Trip");
    const root = createPlaylist("Favorite", [current]);
    const textarea = { value: "", defaultValue: "", textContent: "", focus() {}, setSelectionRange() {} };
    let saved = null;
    const messages = [];
    const context = {
        exports: {},
        document: { getElementById: id => id === "jsontext" ? textarea : null },
        GlobalVars: {
            GetGlobalFavoritePlaylists: () => root,
            GetGlobalCurrentFavoritePlaylistName: () => "Road Trip",
            SetGlobalFavoritePlaylists: value => { saved = value; }
        },
        MediaObject: {
            Serialize: value => JSON.stringify({ name: value.GetName(), children: [] }),
            Deserialize: () => createPlaylist("Imported", [ { GetName: () => "New song" } ]),
            CheckTree() {}
        },
        mediaManager: {
            ShowAlertPopupInformation: message => messages.push(["information", message]),
            ShowAlertPopupError: message => messages.push(["error", message])
        },
        GetCurrentString: value => value,
        UpdatePlaylistControls() {},
        isNullOrUndefinedOrEmpty: value => value == null || value === "",
        console
    };
    vm.createContext(context);
    const sourceFile = ts.createSourceFile("SettingView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/SettingView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const names = ["ExportCurrentPlaylist", "ImportCurrentPlaylist"];
    const declarations = sourceFile.statements.filter(statement =>
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(declaration =>
            names.includes(declaration.name.getText(sourceFile))));
    vm.runInContext(ts.transpileModule(
        declarations.map(item => item.getText(sourceFile)).join("\n"),
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText + "\nglobalThis.exportPlaylist=ExportCurrentPlaylist;globalThis.importPlaylist=ImportCurrentPlaylist;", context);
    context.exportPlaylist();
    assert.deepEqual(JSON.parse(textarea.value), { name: "Road Trip", children: [] });
    assert.deepEqual(JSON.parse(textarea.defaultValue), { name: "Road Trip", children: [] });
    assert.deepEqual(JSON.parse(textarea.textContent), { name: "Road Trip", children: [] });
    context.importPlaylist();
    assert.equal(current.GetChildrenLength(), 1);
    assert.equal(current.GetChildWithIndex(0).GetName(), "New song");
    assert.equal(saved, root);
    assert.deepEqual(messages.map(item => item[0]), ["information", "information"]);
});

function playlistEditingHarness() {
    const common = {
        isNullOrUndefined: value => value == null,
        isNullOrUndefinedOrEmpty: value => value == null || value === ""
    };
    const modelContext = { exports: {}, require: () => common };
    vm.createContext(modelContext);
    vm.runInContext(ts.transpileModule(
        fs.readFileSync(path.join(__dirname, "../ts/MediaObject.ts"), "utf8"),
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }
    ).outputText, modelContext);
    const { MediaObject } = modelContext.exports;
    const media = (name, url, type) => {
        const result = new MediaObject(name, "", url);
        result._type = type;
        return result;
    };
    const playlist = new MediaObject("Current");
    playlist.SetChildren([
        media("Same name", "first.jpg", "Photo"),
        media("Same name", "second.mp3", "Music"),
        media("Third <photo>", "third.jpg", "Photo")
    ]);
    const other = new MediaObject("Other");
    other.SetChildren([media("Other photo", "other.jpg", "Photo")]);
    const root = new MediaObject("Favorite");
    root.SetChildren([playlist, other]);
    MediaObject.CheckTree(root);
    let stored = MediaObject.Serialize(root);
    let failSave = false;
    const errors = [], focus = [], buttons = new Map();
    const scroll = { scrollTop: 170, scrollLeft: 40 };
    const table = {
        markup: "",
        closest: () => scroll,
        set innerHTML(value) {
            this.markup = value;
            scroll.scrollTop = 0;
            scroll.scrollLeft = 0;
            buttons.clear();
            for(const match of value.matchAll(/<button[^>]*id='([^']+)'([^>]*)>/g)) {
                const id = match[1];
                buttons.set(id, {
                    disabled: /\sdisabled(?:\s|$)/.test(match[2]),
                    focus() { focus.push(id); scroll.scrollTop = 900; }
                });
            }
        }
    };
    const select = {
        value: "Current", options: { length: 0, add() {} },
        focus() { focus.push("playlistselection"); }
    };
    const feedback = {}, status = {};
    const context = {
        ...common, window: {}, MediaObject,
        document: {
            createElement: () => ({}),
            getElementById: id => ({
                playlistselection: select, playlistitems: table,
                favoriteitemfeedback: feedback, favoriteitemstatus: status
            }[id] ?? buttons.get(id) ?? null)
        },
        GlobalVars: {
            GetGlobalCurrentFavoritePlaylistName: () => select.value,
            GetGlobalFavoritePlaylists: () => MediaObject.Deserialize(stored),
            SetGlobalFavoritePlaylists(value) {
                if(failSave) throw new Error("Storage unavailable");
                stored = MediaObject.Serialize(value);
            }
        },
        GetCurrentString: value => value,
        console: { error() {} },
        mediaManager: { ShowAlertPopupError: message => errors.push(message) }
    };
    const source = ts.createSourceFile("SettingView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/SettingView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const names = ["removedFavoriteItem", "ChangeFavoritePlaylistItem", "RefreshFavoritePlaylistItems",
        "RenderPlaylistItems", "GetFavoriteMediaTitle", "EscapeHtml", "UpdatePlaylistControls"];
    const statements = source.statements.filter(statement =>
        ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item =>
            names.includes(item.name.getText(source))));
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(statements.map(item => item.getText(source)).join("\n"), {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    return {
        context, table, scroll, select, feedback, status, buttons, errors, focus,
        edit: (index, action) => context.ChangeFavoritePlaylistItem(index, action),
        root: () => MediaObject.Deserialize(stored),
        urls: name => Array.from(MediaObject.Deserialize(stored).GetChildWithName(name).GetChildren(),
            item => item.GetContentUrl()),
        failSaving() { failSave = true; }
    };
}

test("favorites moves save the exact row, normalize navigation, and preserve scroll and focus", () => {
    const state = playlistEditingHarness();
    state.edit(1, "up");
    assert.deepEqual(state.urls("Current"), ["second.mp3", "first.jpg", "third.jpg"]);
    assert.deepEqual(state.urls("Other"), ["other.jpg"]);
    assert.equal(state.focus.at(-1), "favorite-item-remove-0");
    assert.equal(state.scroll.scrollTop, 170);
    assert.equal(state.scroll.scrollLeft, 40);
    assert.equal(state.buttons.get("favorite-item-up-0").disabled, true);
    assert.equal(state.buttons.get("favorite-item-down-2").disabled, true);
    assert.match(state.table.markup, /aria-label='Remove: Third &lt;photo&gt;'/);
    state.edit(0, "down");
    assert.deepEqual(state.urls("Current"), ["first.jpg", "second.mp3", "third.jpg"]);
    assert.equal(state.focus.at(-1), "favorite-item-down-1");
    const playlist = state.root().GetChildWithName("Current");
    playlist.GetChildren().forEach((item, index) => {
        assert.equal(item.GetIndex(), index);
        assert.equal(item.GetParent(), playlist);
        assert.ok(item.GetPath().startsWith(playlist.GetPath() + "/"));
    });
});

test("favorites removal affects only that entry and undo restores its position after persistence", () => {
    const state = playlistEditingHarness();
    state.edit(1, "remove");
    assert.deepEqual(state.urls("Current"), ["first.jpg", "third.jpg"]);
    assert.deepEqual(state.urls("Other"), ["other.jpg"]);
    assert.equal(state.feedback.hidden, false);
    assert.equal(state.status.textContent, "Item removed from playlist.");
    assert.equal(state.focus.at(-1), "favorite-item-remove-1");
    state.edit(0, "undo");
    assert.deepEqual(state.urls("Current"), ["first.jpg", "second.mp3", "third.jpg"]);
    assert.equal(state.feedback.hidden, true);
    state.edit(0, "undo");
    assert.equal(state.errors.length, 1);
    assert.deepEqual(state.urls("Current"), ["first.jpg", "second.mp3", "third.jpg"]);
});

test("removing the last row renders the empty state and undo restores it", () => {
    const state = playlistEditingHarness();
    state.select.value = "Other";
    state.edit(0, "remove");
    assert.deepEqual(state.urls("Other"), []);
    assert.match(state.table.markup, /colspan='4'.*No media assets/);
    assert.equal(state.focus.at(-1), "playlistselection");
    state.edit(0, "undo");
    assert.deepEqual(state.urls("Other"), ["other.jpg"]);
    assert.equal(state.buttons.get("favorite-item-up-0").disabled, true);
    assert.equal(state.buttons.get("favorite-item-down-0").disabled, true);
});

test("changing playlists clears undo so it cannot restore into another playlist", () => {
    const state = playlistEditingHarness();
    state.edit(1, "remove");
    state.select.value = "Other";
    state.context.UpdatePlaylistControls();
    assert.equal(state.feedback.hidden, true);
    state.edit(0, "undo");
    assert.deepEqual(state.urls("Other"), ["other.jpg"]);
    assert.deepEqual(state.urls("Current"), ["first.jpg", "third.jpg"]);
    assert.equal(state.errors.length, 1);
});

test("invalid favorites moves and failed saves report errors without changing persisted items", () => {
    const state = playlistEditingHarness();
    for(const [index, action] of [[0, "up"], [2, "down"], [-1, "remove"], [0, "invalid"]])
        state.edit(index, action);
    assert.equal(state.errors.length, 4);
    assert.deepEqual(state.urls("Current"), ["first.jpg", "second.mp3", "third.jpg"]);
    state.failSaving();
    state.edit(1, "remove");
    assert.equal(state.errors.length, 5);
    assert.deepEqual(state.urls("Current"), ["first.jpg", "second.mp3", "third.jpg"]);
    assert.equal(state.context.removedFavoriteItem, null);
});

test("serialization safely exports a playlist that still has a parent", () => {
    const context = {
        exports: {},
        JSON,
        isNullOrUndefined: value => value == null,
        isNullOrUndefinedOrEmpty: value => value == null || value === ""
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaObject.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaObject.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaObject");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) &&
        ts.isIdentifier(member.name) &&
        member.name.text === "Serialize" &&
        member.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.StaticKeyword));
    vm.runInContext(ts.transpileModule(
        "class MediaObject {" + method.getText(source) + "};globalThis.MediaObject=MediaObject;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const root = { _type: "Playlist", _title: "Favorite", _mediaChildList: [], _mediaParent: null };
    const playlist = { _type: "Playlist", _title: "Road Trip", _mediaChildList: [], _mediaParent: root };
    const song = { _type: "Music", _title: "Song", _mediaChildList: [], _mediaParent: playlist };
    root._mediaChildList.push(playlist);
    playlist._mediaChildList.push(song);
    const serialized = context.MediaObject.Serialize(playlist);
    assert.equal(typeof serialized, "string");
    const parsed = JSON.parse(serialized);
    assert.equal(parsed._mediaParent, null);
    assert.equal(parsed._mediaChildList[0]._mediaParent, null);
    assert.equal(parsed._mediaChildList[0]._title, "Song");
    assert.equal(playlist._mediaParent, root);
});

test("replacing playlist children normalizes parent, index, and path", () => {
    const context = {
        exports: {},
        isNullOrUndefined: value => value == null,
        isNullOrUndefinedOrEmpty: value => value == null || value === ""
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaObject.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaObject.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaObject");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "SetChildren");
    vm.runInContext(ts.transpileModule(
        "class MediaObject {" + method.getText(source) + "};globalThis.MediaObject=MediaObject;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    const parent = new context.MediaObject();
    parent._path = "/Favorite/Default";
    parent._mediaChildList = [];
    const child = {
        parent: null, index: 9, path: "",
        SetParent(value) { this.parent = value; },
        SetIndex(value) { this.index = value; },
        SetAbsolutePath(value) { this.path = value + "/Song"; }
    };
    parent.SetChildren([child]);
    assert.equal(child.parent, parent);
    assert.equal(child.index, 0);
    assert.equal(child.path, "/Favorite/Default/Song");
});

test("hydrating imported playlists repairs duplicate persisted indexes", () => {
    const children = [
        { index: 12, parent: null, path: "", SetIndex(value) { this.index = value; }, SetParent(value) { this.parent = value; }, SetAbsolutePath(value) { this.path = value + "/one"; } },
        { index: 12, parent: null, path: "", SetIndex(value) { this.index = value; }, SetParent(value) { this.parent = value; }, SetAbsolutePath(value) { this.path = value + "/two"; } },
        { index: 15, parent: null, path: "", SetIndex(value) { this.index = value; }, SetParent(value) { this.parent = value; }, SetAbsolutePath(value) { this.path = value + "/three"; } }
    ];
    const root = {
        GetPath: () => "/Favorite/Default",
        HasChild: () => true,
        GetChildrenLength: () => children.length,
        GetChildWithIndex: index => children[index]
    };
    const context = {
        exports: {},
        isNullOrUndefined: value => value == null
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaObject.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaObject.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaObject");
    const method = declaration.members.find(member =>
        ts.isMethodDeclaration(member) && member.name.getText(source) === "CheckTree");
    vm.runInContext(ts.transpileModule(
        "class MediaObject {" + method.getText(source) + "};globalThis.MediaObject=MediaObject;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }
    ).outputText, context);
    for(const child of children)
        child.HasChild = () => false;
    context.MediaObject.CheckTree(root);
    assert.deepEqual(children.map(child => child.index), [0, 1, 2]);
    assert.ok(children.every(child => child.parent === root));
    assert.deepEqual(children.map(child => child.path), [
        "/Favorite/Default/one", "/Favorite/Default/two", "/Favorite/Default/three"
    ]);
});

test("saving playlists preserves a selected playlist that is not the first child", () => {
    const { GlobalVars, stored } = harness();
    const root = createPlaylist("Favorite", [createPlaylist("Default"), createPlaylist("Road Trip")]);
    stored.set("mediawebapp-currentfavoriteplaylistname", "Road Trip");
    GlobalVars.SetGlobalFavoritePlaylists(root);
    assert.equal(GlobalVars.GetGlobalCurrentFavoritePlaylistName(), "Road Trip");
    assert.equal(stored.get("mediawebapp-currentfavoriteplaylistname"), "Road Trip");
});

test("removing the selected playlist advances the selection to an existing playlist", () => {
    const { GlobalVars, stored } = harness();
    const root = createPlaylist("Favorite", [createPlaylist("Default"), createPlaylist("Road Trip")]);
    stored.set("mediawebapp-currentfavoriteplaylistname", "Road Trip");
    GlobalVars.SetGlobalFavoritePlaylists(root);
    root.RemoveChildWithName("Road Trip");
    GlobalVars.SetGlobalFavoritePlaylists(root);
    assert.equal(GlobalVars.GetGlobalCurrentFavoritePlaylistName(), "Default");
    assert.equal(stored.get("mediawebapp-currentfavoriteplaylistname"), "Default");
});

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
        dispatch(type) { for(const listener of listeners.get(type) ?? []) listener(); },
        count(type) { return listeners.get(type)?.size ?? 0; }
    });
}

function harness({ native = false, viewport = true } = {}) {
    const classes = new Set();
    const properties = new Map();
    const container = {
        isConnected: true,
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
    const document = {
        fullscreenEnabled: native,
        getElementById: id => id === "container" ? container : {},
        querySelector: () => classes.has("media-fullscreen-active") ? container : null,
        body: { classList: { add() {}, toggle() {} } }
    };
    const context = {
        window, document, console: { error() {} }, Promise,
        navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 1 }
    };
    vm.createContext(context);
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const selected = ["fullscreenViewportCleanup", "EnterFullscreenFallback", "EnterFullscreen", "ExitFullscreen", "EnterAppWindow"];
    const members = declaration.members.filter(member => selected.includes(member.name?.getText(source))).map(member => member.getText(source));
    vm.runInContext(ts.transpileModule("class MediaView {" + members.join("\n") + "};globalThis.View=MediaView;", {
        compilerOptions: { target: ts.ScriptTarget.ES2020 }
    }).outputText, context);
    const view = new context.View();
    view.GetFullscreenContainerId = () => "container";
    view.GetVideoId = () => "video";
    view.SupportsAppWindow = () => false;
    for(const method of ["UpdateFullscreenToggle", "UpdateFullscreenMute", "UpdateDisplayModeButtons", "ShowFullscreenControls", "ClearFullscreenControlTimer"])
        view[method] = () => {};
    return { view, container, classes, properties, window, visualViewport, document, media: { GetIndex: () => 0 } };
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
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function harness(fetchResponse) {
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"),
        ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement =>
        ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const method = declaration.members.find(member => member.name?.getText(source) === "DownloadMedia");
    const links = [], requests = [], revoked = [], timers = [], errors = [], messages = [];
    class TestURL extends URL {
        static createObjectURL(blob) { assert.equal(blob, "asset blob"); return "blob:asset"; }
        static revokeObjectURL(url) { revoked.push(url); }
    }
    const context = {
        URL: TestURL,
        window: { location: new URL("https://app.example/index.html") },
        document: {
            createElement: () => {
                const link = { click() { this.clicked = true; }, remove() { this.removed = true; } };
                links.push(link);
                return link;
            },
            body: { appendChild() {} }
        },
        fetch: async url => { requests.push(url); return fetchResponse(); },
        setTimeout: (callback, delay) => timers.push({ callback, delay }),
        console: { error: (...args) => errors.push(args) },
        GetCurrentString: value => value
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(
        "class MediaView {" + method.getText(source) + "};globalThis.View=MediaView;",
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, context);
    return {
        download: url => new context.View().DownloadMedia({}, { GetContentUrl: () => url },
            { GetMediaManager: () => ({ ShowAlertPopupError: message => messages.push(message) }) }),
        links, requests, revoked, timers, errors, messages
    };
}

test("same-origin downloads preserve the decoded filename without buffering", async () => {
    const state = harness(() => { throw new Error("unexpected fetch"); });
    await state.download("/media/My%20photo.jpg?token=abc");
    assert.equal(state.links[0].href, "https://app.example/media/My%20photo.jpg?token=abc");
    assert.equal(state.links[0].download, "My photo.jpg");
    assert.equal(state.links[0].clicked, true);
    assert.equal(state.links[0].removed, true);
    assert.equal(state.requests.length, 0);
});

test("cross-origin downloads use the response blob and preserve encoded path filenames", async () => {
    const state = harness(() => ({ ok: true, blob: async () => "asset blob" }));
    const url = "https://storage.example/music/Artist%2FTrack%20One.mp3?sig=abc";
    await state.download(url);
    assert.deepEqual(state.requests, [url]);
    assert.equal(state.links[0].href, "blob:asset");
    assert.equal(state.links[0].download, "Track One.mp3");
    assert.equal(state.links[0].clicked, true);
    assert.equal(state.links[0].removed, true);
    assert.equal(state.timers[0].delay, 60000);
    state.timers[0].callback();
    assert.deepEqual(state.revoked, ["blob:asset"]);
});

test("failed cross-origin requests report an error without opening the asset", async () => {
    for(const response of [
        () => ({ ok: false, status: 403 }),
        () => { throw new TypeError("CORS blocked"); }
    ]) {
        const state = harness(response);
        await state.download("https://storage.example/video.mp4");
        assert.equal(state.links.length, 0);
        assert.equal(state.errors.length, 1);
        assert.deepEqual(state.messages, ["Unable to download asset."]);
    }
});

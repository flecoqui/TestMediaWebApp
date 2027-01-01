const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function library() {
    const stored = new Map();
    const context = {
        exports: {}, URL, Storage: class {},
        localStorage: {
            getItem: key => stored.get(key) ?? null,
            setItem: (key, value) => stored.set(key, value)
        }
    };
    const source = fs.readFileSync(path.join(__dirname, "../ts/MediaLibrary.ts"), "utf8");
    vm.runInNewContext(ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
    }).outputText, context);
    return context.exports;
}

test("library selection keeps Azure as the default and resolves local catalog URLs", () => {
    const settings = library();
    assert.equal(settings.GetMediaLibrary(), "azure");
    assert.equal(settings.GetLibraryFile("data/photosdata.json"), "data/photosdata.json");
    settings.SetMediaLibrary("local", "http://localhost:8082/");
    assert.equal(settings.GetLibraryFile("data/photosdata.json"), "http://localhost:8082/data/photosdata.json");
    assert.equal(settings.GetLibraryFile("data/music/0.json", "azure"), "data/music/0.json");
    settings.SetMediaLibrary("azure", "http://localhost:8082");
    assert.equal(settings.GetLibraryFile("data/videosdata.json"), "data/videosdata.json");
});

test("invalid server URLs do not change the selected library", () => {
    const settings = library();
    for(const value of ["file:///tmp", "http://user:password@localhost", "http://localhost/?q=1"])
        assert.throws(() => settings.SetMediaLibrary("local", value));
    assert.equal(settings.GetMediaLibrary(), "azure");
});

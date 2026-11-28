const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createMusicCatalog, createMusicSearchCatalog } = require("../music-catalog.cjs");

const root = path.join(__dirname, "..");
const common = {
    isNullOrUndefined: value => value == null,
    isNullOrUndefinedOrEmpty: value => value == null || value === "",
    GetCurrentString: value => value
};
function fixture() {
    function entry(title, children = [], url = "") {
        return { _type: "Music", _title: title, _mainContentUrl: url, _mediaChildList: children };
    }
    const catalog = entry("Music", [
        entry("Artist", [entry("Album", [
            entry("Track 1", [], "https://media.test/one.mp3"),
            entry("Track 2", [], "https://media.test/two.mp3")
        ])])
    ]);
    function link(node, parent = "", index = 0) {
        node._path = parent + "/" + node._title;
        node._index = index;
        node._mediaChildList.forEach((child, i) => link(child, node._path, i));
    }
    link(catalog);
    return catalog;
}
function harness(getFile) {
    const cache = {};
    function load(name) {
        if(cache[name]) return cache[name];
        const context = {
            exports: {}, Promise, console: { error() {} },
            require(dependency) {
                if(dependency === "./Common") return { ...common, GetFileAsync: getFile };
                if(["./MediaObject", "./MediaView"].includes(dependency)) return load(dependency.slice(2));
                return {};
            }
        };
        cache[name] = context.exports;
        vm.createContext(context);
        const source = ts.transpileModule(fs.readFileSync(path.join(root, "ts", name + ".ts"), "utf8"), {
            compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.CommonJS, downlevelIteration: true }
        }).outputText;
        vm.runInContext(source, context);
        return context.exports;
    }
    return { MediaObject: load("MediaObject").MediaObject, MediaView: load("MediaView").MediaView };
}

test("music sections load only when opened, retaining counts, parents, tracks and sibling navigation", async () => {
    const files = createMusicCatalog(fixture());
    const requests = [];
    const { MediaObject } = harness(async url => { requests.push(url); return files.get(url); });
    const catalog = MediaObject.Deserialize(files.get("data/music/0.json"));
    const artist = catalog.GetChildWithName("Artist");
    assert.equal(artist.HasChild(), true);
    assert.equal(artist.GetChildrenLength(), 1);
    assert.equal(artist.GetCatalogTrackCount(), 2);
    assert.equal(artist.GetChildWithIndex(0), null);
    assert.equal(requests.length, 0);
    await artist.LoadCatalogChildren();
    const album = artist.GetChildWithName("Album");
    assert.equal(album.GetParent(), artist);
    assert.equal(album.GetChildrenLength(), 2);
    assert.equal(album.GetChildWithIndex(0), null);
    await album.LoadCatalogChildren();
    const first = album.GetChildWithName("Track 1");
    const second = album.GetChildWithName("Track 2");
    assert.equal(first.GetParent(), album);
    assert.equal(second.GetIndex(), 1);
    assert.equal(first.GetNext(), second);
    assert.equal(second.GetPrevious(), first);
    assert.equal(first.GetContentUrl(), "https://media.test/one.mp3");
    await artist.LoadCatalogChildren();
    await album.LoadCatalogChildren();
    assert.equal(requests.length, 2, "previously loaded sections must not be downloaded again");
});

test("failed music section requests remain retryable and never fall back to the full catalog", async () => {
    const files = createMusicCatalog(fixture());
    let response = null;
    const requests = [];
    const { MediaObject } = harness(async url => { requests.push(url); return response; });
    const artist = MediaObject.Deserialize(files.get("data/music/0.json")).GetChildWithIndex(0);
    await assert.rejects(artist.LoadCatalogChildren(), /Unable to download/);
    response = "{invalid";
    await assert.rejects(artist.LoadCatalogChildren());
    response = files.get("data/music/2.json");
    await assert.rejects(artist.LoadCatalogChildren(), /does not match/);
    response = JSON.stringify({ ...JSON.parse(files.get("data/music/1.json")), _mediaChildList: [] });
    await assert.rejects(artist.LoadCatalogChildren(), /does not match/);
    response = files.get("data/music/1.json");
    await artist.LoadCatalogChildren();
    assert.equal(artist.GetChildWithIndex(0).GetName(), "Album");
    assert.deepEqual(requests, Array(5).fill("data/music/1.json"));
});

test("folder navigation waits for its section and reports failures without navigating", async () => {
    const files = createMusicCatalog(fixture());
    let finish;
    const { MediaObject, MediaView } = harness(() => new Promise(resolve => { finish = resolve; }));
    const catalog = MediaObject.Deserialize(files.get("data/music/0.json"));
    const artist = catalog.GetChildWithIndex(0);
    const calls = [];
    let currentRoot = catalog;
    const manager = {
        GetRoot: () => currentRoot,
        ShowModalPopup: () => calls.push("loading"),
        HideModalPopupAsync: async () => calls.push("hidden"),
        NavigateToChild: object => calls.push(object.GetName()),
        AddDocumentTitle() {},
        ShowAlertPopupError: message => calls.push(message)
    };
    const view = { GetMediaManager: () => manager };
    const navigate = MediaView.prototype.NavigateToChildEvent;
    const loading = navigate(null, artist, view);
    assert.deepEqual(calls, ["loading"]);
    finish(files.get("data/music/1.json"));
    await loading;
    assert.deepEqual(calls, ["loading", "hidden", "Artist"]);

    calls.length = 0;
    const album = artist.GetChildWithIndex(0);
    const failed = navigate(null, album, view);
    finish(null);
    await failed;
    assert.deepEqual(calls, ["loading", "hidden", "Unable to load music data."]);

    calls.length = 0;
    const cancelled = navigate(null, album, view);
    currentRoot = {};
    finish(files.get("data/music/2.json"));
    await cancelled;
    assert.deepEqual(calls, ["loading", "hidden"]);
});

test("the complete shipped catalog survives splitting and every section stays under 256 KiB", () => {
    const original = JSON.parse(fs.readFileSync(path.join(root, "html/data/musicsdata.json"), "utf8").replace(/^\uFEFF/, ""));
    const files = createMusicCatalog(original);
    assert.ok(files.size > 1);
    for(const contents of files.values())
        assert.ok(Buffer.byteLength(contents) <= 256 * 1024, "A catalog section exceeds the iPad download budget");
    function restore(summary) {
        const node = summary._catalogUrl ? JSON.parse(files.get(summary._catalogUrl)) : { ...summary };
        delete node._catalogUrl;
        delete node._catalogChildCount;
        delete node._catalogTrackCount;
        node._mediaChildList = node._mediaChildList.map(restore);
        return node;
    }
    const digest = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
    assert.equal(digest(restore(JSON.parse(files.get("data/music/0.json")))), digest(original));
});

test("search chunks preserve every searchable track field with far fewer bounded downloads", () => {
    const original = JSON.parse(fs.readFileSync(path.join(root, "html/data/musicsdata.json"), "utf8").replace(/^\uFEFF/, ""));
    const files = createMusicSearchCatalog(original);
    const manifest = JSON.parse(files.get("data/music-search/index.json"));
    assert.equal(manifest.version, 1);
    assert.ok(manifest.files.length < 100, "Legacy music search must need fewer than 100 chunk requests for the shipped catalog");
    const expected = [];
    function visit(node) {
        if(node._mainContentUrl)
            expected.push([node._title ?? "", node._description ?? "", node._path ?? "", node._mainContentUrl, node._mainContentImageUrl ?? ""]);
        node._mediaChildList.forEach(visit);
    }
    visit(original);
    const actual = [];
    for(const file of manifest.files) {
        const contents = files.get(file);
        assert.ok(Buffer.byteLength(contents) <= 256 * 1024, "A search chunk exceeds 256 KiB");
        const chunk = JSON.parse(contents);
        assert.ok(chunk._mediaChildList.length <= 256);
        for(const entry of chunk._mediaChildList) {
            assert.deepEqual(entry._mediaChildList, []);
            assert.equal(entry._catalogUrl, undefined, "Search chunks must not trigger folder downloads");
            actual.push([entry._title, entry._description, entry._path, entry._mainContentUrl, entry._mainContentImageUrl]);
        }
    }
    const digest = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
    assert.equal(actual.length, expected.length);
    assert.equal(digest(actual), digest(expected), "Search metadata, including original paths, must be preserved");
});

test("search chunk byte limits handle Unicode, empty catalogs and oversized entries", () => {
    const catalog = { _mediaChildList: Array.from({ length: 700 }, (_, index) => ({
        _title: "\u732b".repeat(300), _path: "/Music/" + index, _mainContentUrl: "https://media.test/" + index, _mediaChildList: []
    })) };
    const files = createMusicSearchCatalog(catalog);
    for(const contents of files.values())
        assert.ok(Buffer.byteLength(contents) <= 256 * 1024);
    assert.deepEqual(JSON.parse(createMusicSearchCatalog({ _mediaChildList: [] }).get("data/music-search/index.json")).files, []);
    assert.throws(() => createMusicSearchCatalog({ _title: "x".repeat(256 * 1024), _mainContentUrl: "x", _mediaChildList: [] }), /exceeds/);
});

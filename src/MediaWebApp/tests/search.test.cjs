const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { createSearchWordRanges } = require("../search-word-ranges.cjs");
const { createMusicCatalog, createMusicSearchCatalog } = require("../music-catalog.cjs");
const wordRangesJSON = JSON.stringify(createSearchWordRanges());

const source = fs.readFileSync(path.join(__dirname, "../ts/SearchView.ts"), "utf8");
const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
}).outputText;
const compiledModel = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../ts/MediaObject.ts"), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
}).outputText;

function asset(title, type = "Music") {
    return {
        GetName: () => title,
        GetTitle: () => title,
        GetDescription: () => "",
        GetArtist: () => "",
        GetAlbum: () => "",
        GetTrack: () => "",
        GetFolder: () => "",
        GetPath: () => "/" + type + "/" + title,
        GetContentUrl: () => "https://media.test/asset",
        GetImageUrl: () => "",
        GetChildrenLength: () => 0
    };
}

function emptyCatalog() {
    return { ...asset(""), GetContentUrl: () => "" };
}

function harness(url = "http://localhost/?path=/Search", { legacy = false, realModel = false } = {}) {
    let mediaModel;
    const element = () => ({
        value: "", checked: false, isConnected: true, innerHTML: "", textContent: "",
        listeners: {}, dataset: {}, attributes: {},
        addEventListener(name, callback) { this.listeners[name] = callback; },
        setAttribute(name, value) { this.attributes[name] = value; },
        focus() {},
        querySelectorAll() { return []; }
    });
    const input = element();
    const sensitive = element();
    const whole = element();
    const status = element();
    const tbody = element();
    const progress = { visible: false, messages: [], hides: 0, errors: [] };
    const popupMessage = element();
    const mediaOptions = ["All", "Music", "Radio", "Video", "Photo", "TV"].map(type =>
        ({ ...element(), dataset: { mediaType: type } }));
    const menu = element();
    menu.querySelectorAll = () => mediaOptions;
    const elements = {
        searchasset: input, searchassetbutton: element(), searchcasesensitive: sensitive,
        searchwholeword: whole, searchstatus: status, searchresults: tbody, modalpopupmessage: popupMessage,
        searchresultpages: element(), searchresultpage: element(), searchresultprevious: element(), searchresultnext: element(),
        searchmediatype: element(), searchmediatypename: element(), searchmediatypes: menu
    };
    const window = { location: new URL(url), UpdateMenuBar() {} };
    const history = {
        state: null, entries: [],
        replaceState(state, title, target) {
            this.state = state;
            window.location = new URL(target, window.location);
        },
        pushState(state, title, target) {
            this.entries.push(window.location.href);
            this.replaceState(state, title, target);
        }
    };
    const context = {
        exports: {}, console, URL, URLSearchParams, queueMicrotask, setTimeout, window, history,
        document: {
            getElementById: id => elements[id] ?? null,
            documentElement: { classList: { contains: name => legacy && name === "media-legacy" } }
        },
        require(name) {
            if(name === "./MediaView") return { MediaView: class {} };
            if(name === "./MediaLibrary") return { GetLibraryFile: file => file };
            if(name === "./MediaObject") {
                if(!mediaModel) {
                    if(realModel) {
                        const modelContext = { exports: {}, require: context.require };
                        vm.createContext(modelContext);
                        vm.runInContext(compiledModel, modelContext);
                        mediaModel = modelContext.exports;
                    }
                    else mediaModel = { MediaObject: class { static Deserialize(value) { return value; } } };
                }
                return mediaModel;
            }
            if(name === "./Common") return {
                GetCurrentString: value => value,
                isNullOrUndefined: value => value == null,
                isNullOrUndefinedOrEmpty: value => value == null || value === "",
                GetFileAsync: file => file === "data/search-word-ranges.json"
                    ? Promise.resolve(context.wordRangesFile) : context.load(file)
            };
            throw new Error("Unexpected import: " + name);
        },
        wordRangesFile: wordRangesJSON,
        load: async file => file === "data/musicsdata.json" ? asset(input.value) : emptyCatalog()
    };
    vm.createContext(context);
    vm.runInContext(compiled, context);
    const view = new context.exports.SearchView();
    view.GetMediaManager = () => ({
        ShowModalPopup(message) {
            progress.visible = true;
            progress.messages.push(message);
            popupMessage.textContent = "Search for " + input.value.trim();
        },
        HideModalPopup() { progress.visible = false; progress.hides++; },
        ShowAlertPopupError(message) { progress.errors.push(message); }
    });
    return { context, view, input, sensitive, whole, status, tbody, window, history, progress, popupMessage,
        mediaOptions, caption: elements.searchmediatypename, elements, MediaObject: mediaModel.MediaObject };
}

test("search shows an escaped progress message until catalog loading and results finish", async () => {
    const state = harness();
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    state.input.value = "<Artist & Album>";
    state.context.load = async file => file === "data/musicsdata.json" ? pending : emptyCatalog();
    const search = state.view.PerformSearch();
    assert.equal(state.progress.visible, true);
    assert.deepEqual(state.progress.messages, ["Search for &lt;Artist &amp; Album&gt;"]);
    finish(asset("<Artist & Album>"));
    await search;
    assert.equal(state.progress.visible, false);
    assert.equal(state.progress.hides, 1);
    assert.equal(state.view.results.length, 1);
});

test("an older search cannot hide the newer search's dialog", async () => {
    const state = harness();
    let finishOld, finishNew;
    const oldResult = new Promise(resolve => { finishOld = resolve; });
    const newResult = new Promise(resolve => { finishNew = resolve; });
    state.context.load = file => file === "data/musicsdata.json"
        ? state.input.value === "Old" ? oldResult : newResult : emptyCatalog();
    state.input.value = "Old";
    const older = state.view.PerformSearch();
    await Promise.resolve();
    state.input.value = "New";
    const newer = state.view.PerformSearch();
    finishOld(asset("Old"));
    await older;
    assert.equal(state.progress.visible, true);
    assert.equal(state.progress.hides, 0);
    finishNew(asset("New"));
    await newer;
    assert.equal(state.progress.visible, false);
    assert.equal(state.progress.hides, 1);
});

test("search errors close the dialog and empty queries do not open it", async () => {
    const state = harness();
    await state.view.PerformSearch();
    assert.deepEqual(state.progress.messages, []);
    state.input.value = "Test";
    state.context.console = { error() {} };
    state.context.RegExp = function() { throw new SyntaxError("Unsupported regular expression"); };
    await state.view.PerformSearch();
    assert.equal(state.progress.visible, false);
    assert.equal(state.progress.hides, 1);
    assert.deepEqual(state.progress.errors, ["Unable to search."]);
    assert.equal(state.status.textContent, "Unable to search.");
});

test("search loads all renamed media catalogs and finds assets of every type", async () => {
    const state = harness();
    const catalogs = new Map([
        ["data/musicsdata.json", "Music"],
        ["data/radiosdata.json", "Radio"],
        ["data/tvsdata.json", "TV"],
        ["data/videosdata.json", "Video"],
        ["data/photosdata.json", "Photo"]
    ]);
    const requests = [];
    state.input.value = "Needle";
    state.context.load = async file => {
        requests.push(file);
        const type = catalogs.get(file);
        assert.ok(type, "Unexpected media catalog request: " + file);
        return asset("Needle", type);
    };
    await state.view.PerformSearch();
    assert.deepEqual(requests.sort(), [...catalogs.keys()].sort());
    assert.deepEqual(Array.from(state.view.results, result => result.type).sort(), [...catalogs.values()].sort());
});

test("result details list media fields, format metadata tags, and omit empty values", async () => {
    const state = harness();
    const music = {
        ...asset("Needle"),
        GetDescription: () => "Live take {{Artist: Band}}{{Album: Record}}{{Track: 2}}{{Title: Needle}}",
        GetArtist: () => "Band",
        GetAlbum: () => "Record",
        GetContentUrl: () => "https://cdn.test/music/Band%2FRecord%2Fneedle.m4a?sig=secret"
    };
    const radio = { ...asset("Needle", "Radio"), GetDescription: () => "News station" };
    const photo = { ...asset("Needle", "Photo"), GetContentUrl: () => "", GetImageUrl: () => "https://cdn.test/p.jpg",
        GetDescription: () => "{{Date: 2020}}{{Title: Needle}}" };
    const catalogs = { "data/musicsdata.json": music, "data/radiosdata.json": radio, "data/photosdata.json": photo };
    state.input.value = "Needle";
    state.context.load = async file => catalogs[file] ?? emptyCatalog();
    await state.view.PerformSearch();
    const details = type => JSON.parse(JSON.stringify(state.view.results.find(result => result.type === type).details
        .map(detail => [detail.label, detail.value])));
    assert.deepEqual(details("Music"), [["Artist", "Band"], ["Album", "Record"], ["Path", "/Music/Needle"],
        ["Description", "Live take, Track: 2, Title: Needle"],
        ["URL", "https://cdn.test/music/Band%2FRecord%2Fneedle.m4a?sig=secret"]]);
    assert.deepEqual(details("Radio"), [["Path", "/Radio/Needle"], ["Description", "News station"],
        ["URL", "https://media.test/asset"]]);
    assert.deepEqual(details("Photo"), [["Path", "/Photo/Needle"], ["Description", "Date: 2020, Title: Needle"],
        ["URL", "https://cdn.test/p.jpg"]]);
    const href = type => state.view.results.find(result => result.type === type).details
        .find(detail => detail.label === "URL").href;
    const play = type => state.view.results.find(result => result.type === type).playUrl;
    assert.equal(href("Music"), "http://localhost/?path=%2FMusic%2FNeedle");
    assert.equal(play("Music"), "http://localhost/?path=%2FMusic%2FNeedle&action=play");
    assert.equal(play("Radio"), "http://localhost/?path=%2FRadio%2FNeedle&action=play");
    assert.equal(play("Photo"), "http://localhost/?path=%2FPhoto%2FNeedle&action=play&mode=fullscreen");
});

test("the play button plays the asset while the URL link only displays it", async () => {
    const state = harness();
    state.input.value = "Needle";
    const target = asset("Needle", "Video");
    state.context.load = async file => file === "data/videosdata.json" ? target : emptyCatalog();
    await state.view.PerformSearch();
    assert.equal(state.view.results[0].playUrl, "http://localhost/?path=%2FVideo%2FNeedle&action=play&mode=fullscreen");
    const control = (selector, attributes) => ({ dataset: { resultIndex: "0" }, listeners: {},
        addEventListener(name, callback) { this.listeners[name] = callback; }, selector, ...attributes });
    const button = control(".search-result-open"), link = control(".search-result-url[data-result-index]");
    state.tbody.querySelectorAll = selector => [button, link].filter(item => item.selector === selector);
    state.view.RenderResults();
    const html = state.tbody.innerHTML;
    assert.match(html, /<a class="search-result-url" href="http:\/\/localhost\/\?path=%2FVideo%2FNeedle" data-result-index="0" title="[^"]*">media\.test\/asset<\/a>/);
    assert.ok(!html.includes("href=\"https://media.test/asset\""), "Links must not open the raw media file");

    const applied = [];
    const manager = {
        SetRoot() {}, SetCurrentMediaObject(value) { this.current = value; }, RenderMediaView() {},
        CreateMediaView: current => ({ ApplyOpenParameters: (object, parameters) =>
            applied.push([object.GetPath(), parameters.toString()]) }),
        ShowAlertPopupError(message) { throw new Error(message); }
    };
    state.view.GetMediaManager = () => manager;
    const settle = () => new Promise(resolve => setImmediate(resolve));

    let prevented = false;
    link.listeners.click({ button: 0, preventDefault: () => { prevented = true; } });
    await settle();
    assert.equal(prevented, true);
    assert.equal(manager.current, target);
    assert.deepEqual(applied, []);

    link.listeners.click({ button: 0, ctrlKey: true, preventDefault: () => assert.fail("Modified clicks open a new tab") });
    button.listeners.click();
    await settle();
    assert.deepEqual(applied, [["/Video/Needle", "path=%2FVideo%2FNeedle&action=play&mode=fullscreen"]]);
});

test("result rows show a play button, a type icon, and a shortened, safe media link", () => {
    const state = harness();
    state.view.RegisterViewEvents();
    const long = "a".repeat(30) + "-" + "z".repeat(30) + ".m4a";
    const urls = [
        "https://cdn.test/music/Band%2FRecord%2F" + long + "?sig=secret",
        "https://radio.test/live.aac",
        "javascript:alert(1)",
        "<bad\">"
    ];
    state.view.results = urls.map((value, index) => ({
        name: "Item " + index, type: index === 1 ? "TV" : "Music", path: "/x/" + index, file: "data/musicsdata.json",
        details: [{ label: "URL", value, isUrl: true }]
    }));
    state.view.RenderResults();
    const html = state.tbody.innerHTML;
    assert.match(html, /<button type="button" class="media-button search-result-open" data-result-index="0" title="Open: Item 0" aria-label="Open: Item 0"><i class="fa-solid fa-play" aria-hidden="true"><\/i><\/button>/);
    assert.match(html, /class="search-type-icon" role="img" title="Music" aria-label="Music"><i class="fa-solid fa-music/);
    assert.match(html, /aria-label="Television"><i class="fa-solid fa-tv/);
    assert.match(html, />cdn\.test\/…\/a{18}…z{14}\.m4a<\/a>/);
    assert.match(html, /title="cdn\.test\/music\/Band\/Record\//);
    assert.ok(!/>[^<]*sig=secret[^<]*</.test(html), "The visible link text must not include the query string");
    assert.match(html, /href="https:\/\/radio\.test\/live\.aac" target="_blank" rel="noopener noreferrer"[^>]*>radio\.test\/live\.aac<\/a>/);
    assert.ok(!html.includes("href=\"javascript:"), "Non-HTTP schemes must not become links");
    assert.ok(!html.includes("<bad"), "URLs must be escaped");
});

test("each media filter loads only its catalog, including legacy music search chunks", async () => {
    for(const legacy of [false, true]) {
        for(const [type, file] of [
            ["Music", legacy ? "data/music/0.json" : "data/musicsdata.json"],
            ["Radio", "data/radiosdata.json"], ["Video", "data/videosdata.json"],
            ["Photo", "data/photosdata.json"], ["TV", "data/tvsdata.json"]
        ]) {
            const state = harness(undefined, { legacy, realModel: legacy && type === "Music" });
            const chunks = createMusicSearchCatalog({
                _title: "Needle", _path: "/Music/Needle", _mainContentUrl: "https://media.test/needle.mp3", _mediaChildList: []
            });
            const requests = [];
            state.view.SetMediaType(type);
            state.input.value = "Needle";
            state.context.load = async requested => {
                requests.push(requested);
                if(legacy && type === "Music")
                    return chunks.get(requested);
                assert.equal(requested, file);
                return asset("Needle", type);
            };
            await state.view.PerformSearch();
            assert.deepEqual(requests, legacy && type === "Music"
                ? ["data/music-search/index.json", "data/music-search/0.json"] : [file]);
            assert.deepEqual(Array.from(state.view.results, result => result.type), [type]);
            assert.deepEqual(state.progress.errors, []);
        }
    }
});

test("selecting a dropdown option updates its icon and selection and reruns the search", async () => {
    const state = harness();
    state.view.RegisterViewEvents();
    state.input.value = "Needle";
    const requests = [];
    state.context.load = async file => {
        requests.push(file);
        return asset("Needle", file === "data/radiosdata.json" ? "Radio" : "Music");
    };
    state.mediaOptions.find(option => option.dataset.mediaType === "Radio").listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ["data/radiosdata.json"]);
    assert.match(state.caption.innerHTML, /fa-radio.*Radio/);
    assert.deepEqual(state.mediaOptions.map(option => option.attributes["aria-checked"]), ["false", "false", "true", "false", "false", "false"]);
    requests.length = 0;
    state.mediaOptions[0].listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(new Set(requests).size, 5);
    assert.equal(state.window.location.searchParams.has("MediaType"), false);
});

test("filter URLs preserve empty and reserved search terms and reject unknown types", async () => {
    for(const query of ["", "MediaType", "MediaType=Radio", "Artist & Album"]) {
        const state = harness();
        state.view.SetMediaType("Music");
        state.input.value = query;
        state.sensitive.checked = true;
        state.whole.checked = true;
        await state.view.PerformSearch();
        const restored = harness(state.window.location.href);
        restored.view.RegisterViewEvents();
        // Rendering saves the generic Search path before the queued search restores its options.
        restored.history.replaceState("/Search", "", "?path=%2FSearch");
        assert.equal(restored.input.value, query);
        assert.equal(restored.view.mediaType, "Music");
        if(query) {
            assert.equal(restored.sensitive.checked, true);
            assert.equal(restored.whole.checked, true);
        }
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(restored.view.results.length, query ? 1 : 0);
        assert.equal(restored.window.location.searchParams.getAll("MediaType").at(-1), "Music");
    }
    const invalid = harness("http://localhost/?path=/Search&Needle&MediaType=Unknown");
    invalid.context.console = { error() {} };
    invalid.context.load = () => assert.fail("An invalid filter must not search all catalogs");
    assert.equal(invalid.view.RegisterViewEvents(), false);
    assert.deepEqual(invalid.progress.errors, ["Unable to search."]);
});

test("case and whole-word options combine without treating the query as a regex", async () => {
    const cases = [
        ["cat", "Cat", false, false, true],
        ["cat", "Cat", true, false, false],
        ["cat", "scatter", false, false, true],
        ["cat", "scatter", false, true, false],
        ["cat", "A Cat!", false, true, true],
        ["cat", "A Cat!", true, true, false],
        ["cat", "cat_name", false, true, false],
        ["ete", "eternity", false, true, false],
        ["\u00e9t\u00e9", "\u00c9T\u00c9!", false, true, true],
        ["\u00e9t\u00e9", "\u00e9t\u00e9s", false, true, false],
        ["a.b", "axb", false, false, false],
        ["a.b", "a.b", true, true, true],
        ["C++", "C++", false, true, true]
    ];
    for(const [query, title, sensitive, whole, expected] of cases) {
        const state = harness();
        state.input.value = query;
        state.sensitive.checked = sensitive;
        state.whole.checked = whole;
        state.context.load = async file => file === "data/musicsdata.json" ? asset(title) : emptyCatalog();
        await state.view.PerformSearch();
        assert.equal(state.view.results.length > 0, expected, JSON.stringify({query, title, sensitive, whole}));
    }
});

test("legacy RegExp support is sufficient for substring, case-sensitive and Unicode whole-word search", async () => {
    const state = harness();
    state.context.SyntaxError = SyntaxError;
    state.context.RegExp = function(pattern, flags) {
        if(flags?.includes("u") || pattern.includes("(?<") || pattern.includes("\\p{"))
            throw new SyntaxError("Unsupported legacy regular expression");
        return new RegExp(pattern, flags);
    };
    for(const [query, value, sensitive, whole, expected] of [
        ["cat", "Cat", false, false, true],
        ["cat", "Cat", true, false, false],
        ["cat", "scatter cat", false, true, true],
        ["cat", "cat_name", false, true, false],
        ["\u00e9t\u00e9", "\u00c9T\u00c9!", false, true, true],
        ["\u732b", "\u732b\u54aa", false, true, false],
        ["cat", "\u{10400}cat", false, true, false],
        ["cat", "cat\u{10400}", false, true, false],
        ["cat", "\u{1f600}cat!", false, true, true],
        ["cat", "\u00d7cat", false, true, true],
        ["C++", "C++", false, true, true]
    ]) {
        state.input.value = query;
        state.sensitive.checked = sensitive;
        state.whole.checked = whole;
        state.context.load = async file => file === "data/musicsdata.json" ? asset(value) : emptyCatalog();
        await state.view.PerformSearch();
        assert.equal(state.view.results.length > 0, expected, JSON.stringify({query, value, sensitive, whole}));
    }
    assert.deepEqual(state.progress.errors, []);
    assert.equal(state.progress.visible, false);
});

test("legacy music search scans search chunks and opens only the selected result's navigation path", async () => {
    const state = harness(undefined, { legacy: true, realModel: true });
    function entry(title, children = [], url = "") {
        return { _type: "Music", _title: title, _mainContentUrl: url, _mediaChildList: children };
    }
    const catalog = entry("Music", [entry("Artist", [
        entry("Album", [entry("Needle One", [], "https://media.test/one.mp3"), entry("Neighbor", [], "https://media.test/neighbor.mp3")]),
        entry("Other Album", [entry("Needle Two", [], "https://media.test/two.mp3")])
    ])]);
    function link(node, parent = "", index = 0) {
        node._path = parent + "/" + node._title;
        node._index = index;
        node._mediaChildList.forEach((child, i) => link(child, node._path, i));
    }
    link(catalog);
    const files = new Map([...createMusicCatalog(catalog), ...createMusicSearchCatalog(catalog)]);
    const requests = [];
    state.context.load = async file => {
        requests.push(file);
        if(file === "data/musicsdata.json")
            throw new Error("Legacy search must not download the full music catalog");
        return files.get(file) ?? JSON.stringify({ _title: "Empty", _mediaChildList: [] });
    };
    state.input.value = "Needle";
    await state.view.PerformSearch();
    assert.deepEqual(Array.from(state.view.results, result => result.name), ["Needle One", "Needle Two"]);
    assert.deepEqual(requests.filter(file => file.startsWith("data/music")), ["data/music-search/index.json", "data/music-search/0.json"]);
    assert.ok(state.view.results.every(result => result.file === "data/music/0.json"));
    assert.match(state.popupMessage.textContent, /\(1\/1\)$/);
    assert.equal(state.progress.visible, false);
    const searchURL = state.window.location.href;
    const manager = {
        SetRoot(root) { this.root = root; },
        SetCurrentMediaObject(value) { this.current = value; },
        RenderMediaView(save) {
            assert.equal(save, true);
            state.history.pushState(this.current.GetPath(), "", "?path=" + encodeURIComponent(this.current.GetPath()));
        },
        ShowAlertPopupError(message) { throw new Error(message); }
    };
    state.view.GetMediaManager = () => manager;
    const beforeOpen = requests.length;
    await state.view.OpenResult(state.view.results[0]);
    assert.deepEqual(requests.slice(beforeOpen), ["data/music/0.json", "data/music/1.json", "data/music/2.json"]);
    assert.equal(manager.current.GetName(), "Needle One");
    assert.equal(manager.current.GetRoot(), manager.root);
    assert.equal(manager.current.GetNext().GetName(), "Neighbor");
    assert.equal(state.history.entries.at(-1), searchURL);
});

test("legacy scanning yields and cancels without fetching another chunk or retaining stale matches", async () => {
    const state = harness(undefined, { legacy: true, realModel: true });
    const catalog = { _mediaChildList: Array.from({ length: 600 }, (_, index) => ({
        _title: "Needle " + index, _path: "/Music/" + index, _mainContentUrl: "https://media.test/" + index,
        _description: "{{Artist:Artist}}{{Album:Album}}", _mediaChildList: []
    })) };
    const files = createMusicSearchCatalog(catalog);
    const requests = [];
    state.context.load = async file => { requests.push(file); return files.get(file); };
    state.view.SetMediaType("Music");
    state.input.value = "Needle";
    let yields = 0;
    state.context.setTimeout = callback => setTimeout(() => {
        yields++;
        state.input.isConnected = false;
        callback();
    }, 0);
    await state.view.PerformSearch();
    assert.equal(yields, 1);
    assert.deepEqual(requests, ["data/music-search/index.json", "data/music-search/0.json"]);
    assert.ok(state.view.results.length > 0 && state.view.results.length < 256);
    assert.equal(state.progress.visible, false);
});

test("legacy Music search scans multiple chunks completely with cooperative yields and metadata matching", async () => {
    const state = harness(undefined, { legacy: true, realModel: true });
    const files = createMusicSearchCatalog({ _mediaChildList: Array.from({ length: 600 }, (_, index) => ({
        _title: "Track " + index, _description: index % 257 === 0 ? "{{Artist:Needle}}" : "",
        _path: "/Music/Artist/Album/" + index, _mainContentUrl: "https://media.test/" + index, _mediaChildList: []
    })) });
    const requests = [];
    let yields = 0;
    state.context.setTimeout = callback => setTimeout(() => { yields++; callback(); }, 0);
    state.context.load = async file => { requests.push(file); return files.get(file); };
    state.input.value = "Needle";
    state.whole.checked = true;
    state.view.SetMediaType("Music");
    await state.view.PerformSearch();
    assert.deepEqual(requests, ["data/music-search/index.json", "data/music-search/0.json", "data/music-search/1.json", "data/music-search/2.json"]);
    assert.deepEqual(Array.from(state.view.results, result => result.path), [0, 257, 514].map(index => "/Music/Artist/Album/" + index));
    assert.ok(state.view.results.every(result =>
        result.details.some(detail => detail.label === "Artist" && detail.value === "Needle")));
    assert.ok(yields >= 3, "The browser must get time to paint while scanning each full chunk");
    assert.match(state.popupMessage.textContent, /\(3\/3\)$/);
    assert.deepEqual(state.progress.errors, []);
    assert.equal(state.progress.visible, false);
});

test("missing and malformed legacy search indexes and chunks report an error and close progress", async () => {
    for(const [manifest, chunk] of [
        [null, null], ['{"version":2,"files":[]}', null],
        ['{"version":1,"files":["unexpected.json"]}', null],
        ['{"version":1,"files":["data/music-search/0.json"]}', null],
        ['{"version":1,"files":["data/music-search/0.json"]}', '{"_mediaChildList":[{}]}']
    ]) {
        const state = harness(undefined, { legacy: true, realModel: true });
        state.context.console = { error() {} };
        state.input.value = "Needle";
        state.view.SetMediaType("Music");
        state.context.load = async file => file.endsWith("index.json") ? manifest : chunk;
        await state.view.PerformSearch();
        assert.deepEqual(state.progress.errors, ["Unable to search."]);
        assert.equal(state.progress.visible, false);
    }
});

test("legacy result pages bound table rows while retaining every match and its original open index", () => {
    for(const legacy of [false, true]) {
        const state = harness(undefined, { legacy });
        state.view.RegisterViewEvents();
        state.view.results = Array.from({ length: 250 }, (_, index) => ({
            name: "Track " + index, type: "Music", details: [{ label: "Artist", value: "Artist" }], path: "/Music/" + index, file: "data/music/0.json"
        }));
        state.view.RenderResults();
        const indexes = () => [...state.tbody.innerHTML.matchAll(/data-result-index="(\d+)"/g)].map(match => Number(match[1]));
        assert.equal(indexes().length, legacy ? 100 : 250);
        assert.equal(state.elements.searchresultpages.hidden, !legacy);
        if(legacy) {
            assert.equal(state.elements.searchresultprevious.disabled, true);
            state.elements.searchresultnext.listeners.click();
            assert.deepEqual(indexes(), Array.from({ length: 100 }, (_, index) => index + 100));
            state.elements.searchresultnext.listeners.click();
            assert.deepEqual(indexes(), Array.from({ length: 50 }, (_, index) => index + 200));
            assert.equal(state.elements.searchresultnext.disabled, true);
            state.elements.searchresultprevious.listeners.click();
            assert.equal(indexes()[0], 100);
            assert.equal(state.elements.searchresultpage.textContent, "101-200 / 250");
        }
    }
});

test("file downloads have a finite opt-in timeout and settle on network failure, timeout or abort", async () => {
    const common = ts.createSourceFile("Common.ts", fs.readFileSync(path.join(__dirname, "../ts/Common.ts"), "utf8"), ts.ScriptTarget.Latest);
    const helpers = common.statements.filter(node => ts.isVariableStatement(node) &&
        ["GetFileAsync", "GetFileAsyncFunction"].includes(node.declarationList.declarations[0].name.getText(common)))
        .map(node => node.getText(common)).join("\n");
    const javascript = ts.transpileModule(helpers, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    let request;
    const context = { exports: {}, XMLHttpRequest: class {
        constructor() { request = this; }
        open() {}
        send() {}
    } };
    vm.createContext(context);
    vm.runInContext(javascript, context);
    for(const event of ["ontimeout", "onerror", "onabort"]) {
        const result = context.exports.GetFileAsync("data/music-search/0.json", 30000);
        assert.equal(request.timeout, 30000);
        request[event]();
        assert.equal(await result, null);
    }
    const result = context.exports.GetFileAsync("data/music-search/0.json", 30000);
    Object.assign(request, { readyState: 4, status: 200, responseText: "catalog" });
    request.onreadystatechange();
    assert.equal(await result, "catalog");
});

test("missing catalogs and invalid word-boundary data are reported instead of returning no matches", async () => {
    for(const invalidWordData of [false, true]) {
        const state = harness();
        state.context.console = { error() {} };
        state.input.value = "Test";
        if(invalidWordData) {
            state.whole.checked = true;
            state.context.wordRangesFile = '[{"start":10,"end":1}]';
        }
        else state.context.load = async () => null;
        await state.view.PerformSearch();
        assert.equal(state.status.textContent, "Unable to search.");
        assert.deepEqual(state.progress.errors, ["Unable to search."]);
        assert.equal(state.progress.visible, false);
    }
});

test("a missing search result catalog reports an error without navigating", async () => {
    const state = harness();
    state.context.console = { error() {} };
    state.context.load = async () => null;
    const before = state.window.location.href;
    await state.view.OpenResult({ file: "data/music/0.json", path: "/Music/Artist/Track", type: "Music" });
    assert.deepEqual(state.progress.errors, ["Unable to open search result."]);
    assert.equal(state.window.location.href, before);
});

test("URLs preserve search terms and all combinations of option flags", async () => {
    for(const query of ["Artist & Album + Title=1", "CaseSensitive", "WholeWord", "path", "\u00e9t\u00e9"]) {
        for(const sensitive of [false, true]) {
            for(const whole of [false, true]) {
                const state = harness();
                state.input.value = query;
                state.sensitive.checked = sensitive;
                state.whole.checked = whole;
                await state.view.PerformSearch();
                assert.equal(state.window.location.search, "?path=/Search&" + encodeURIComponent(query) +
                    (sensitive ? "&CaseSensitive" : "") + (whole ? "&WholeWord" : ""));
                assert.equal(state.history.state, "/Search");
                const restored = harness(state.window.location.href);
                restored.view.RegisterViewEvents();
                assert.equal(restored.input.value, query);
                assert.equal(restored.sensitive.checked, sensitive);
                assert.equal(restored.whole.checked, whole);
                await new Promise(resolve => setImmediate(resolve));
                assert.equal(restored.view.results.length, 1);
            }
        }
    }
});

test("opening each media type preserves the Search entry immediately before the asset", async () => {
    for(const type of ["Music", "Photo", "Video", "TV", "Radio"]) {
        const state = harness();
        state.view.SetMediaType(type);
        state.input.value = "Rock & Roll";
        state.sensitive.checked = true;
        state.whole.checked = true;
        await state.view.PerformSearch();
        const searchUrl = state.window.location.href;
        const target = asset("Rock & Roll", type);
        state.context.load = async () => target;
        const manager = {
            SetRoot() {},
            SetCurrentMediaObject(value) { this.current = value; },
            RenderMediaView(save) {
                assert.equal(save, true);
                state.history.pushState(this.current.GetPath(), "", "?path=" + encodeURIComponent(this.current.GetPath()));
            }
        };
        state.view.GetMediaManager = () => manager;
        await state.view.OpenResult({ type, path: target.GetPath(), file: "fixture.json" });
        assert.equal(state.history.entries.at(-1), searchUrl);
        assert.equal(state.window.location.searchParams.get("path"), target.GetPath());
        const restored = harness(state.history.entries.at(-1));
        restored.view.RegisterViewEvents();
        assert.equal(restored.input.value, "Rock & Roll");
        assert.equal(restored.sensitive.checked, true);
        assert.equal(restored.whole.checked, true);
        assert.equal(restored.view.mediaType, type);
        await new Promise(resolve => setImmediate(resolve));
    }
});

test("an older search cannot overwrite newer results or results on a detached page", async () => {
    const state = harness();
    let finishOld;
    const oldResult = new Promise(resolve => { finishOld = resolve; });
    state.context.load = async file => file === "data/musicsdata.json" ? oldResult : emptyCatalog();
    state.input.value = "Old";
    const older = state.view.PerformSearch();
    await Promise.resolve();
    state.input.value = "New";
    state.context.load = async file => file === "data/musicsdata.json" ? asset("New") : emptyCatalog();
    await state.view.PerformSearch();
    finishOld(asset("Old"));
    await older;
    assert.equal(state.view.results.length, 1);
    assert.equal(state.view.results[0].name, "New");
    const rendered = state.tbody.innerHTML;
    state.input.isConnected = false;
    await state.view.PerformSearch();
    assert.equal(state.tbody.innerHTML, rendered);
    assert.ok(rendered.includes("New"));
});
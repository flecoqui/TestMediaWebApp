const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function harness(language = "en") {
    class Element {
        constructor(label = null, classes = "media-button", children = []) {
            this.attributes = label === null ? {} : { "aria-label": label };
            this.classes = classes.split(" ");
            this.children = children;
        }
        getAttribute(name) { return this.attributes[name] ?? null; }
        setAttribute(name, value) { this.attributes[name] = value; }
        matches() {
            return this.classes.includes("media-button") &&
                !this.classes.includes("media-button-text") &&
                !this.classes.includes("media-button-version") &&
                this.getAttribute("aria-label") !== null;
        }
        querySelectorAll() {
            return this.children.flatMap(child =>
                [...(child.matches() ? [child] : []), ...child.querySelectorAll()]);
        }
    }
    const body = new Element(null, "");
    let notify;
    let observation;
    const context = {
        exports: {}, Element, document: { body },
        MutationObserver: class {
            constructor(callback) { notify = callback; }
            observe(target, options) { observation = { target, options }; }
        },
        require: () => ({ GlobalVars: { GetGlobalLanguage: () => language } })
    };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule(
        fs.readFileSync(path.join(__dirname, "../ts/Common.ts"), "utf8"), {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
        }).outputText, context);
    return {
        Element, body,
        start: () => context.exports.InitializeButtonTooltips(),
        insert: element => notify([{ type: "childList", target: body, addedNodes: [element] }]),
        relabel: (button, label) => {
            button.setAttribute("aria-label", label);
            notify([{ type: "attributes", target: button, addedNodes: [] }]);
        },
        observation: () => observation
    };
}

test("round controls get localized native tooltips without changing text buttons", () => {
    const state = harness("fr");
    const play = new state.Element("Play");
    const favorite = new state.Element("Add to favorites");
    const text = new state.Element("Search", "media-button media-button-text");
    state.body.children.push(play, favorite, text);
    state.start();
    assert.equal(play.getAttribute("title"), "Joue");
    assert.equal(favorite.getAttribute("title"), "Ajouter aux favoris");
    assert.equal(text.getAttribute("title"), null);
    assert.equal(state.observation().target, state.body);
    assert.equal(state.observation().options.subtree, true);
    assert.deepEqual(Array.from(state.observation().options.attributeFilter), ["aria-label"]);
});

test("lazily inserted cards, search results and fullscreen controls receive tooltips", () => {
    const state = harness();
    state.start();
    const buttons = ["Copy asset link", "Open: Song", "Full screen", "Loading"].map(label =>
        new state.Element(label));
    state.insert(new state.Element(null, "", buttons));
    for(const button of buttons)
        assert.equal(button.getAttribute("title"), button.getAttribute("aria-label"));
});

test("tooltips follow playback, mute, loop and slideshow action changes", () => {
    const state = harness();
    const button = new state.Element("Play");
    state.body.children.push(button);
    state.start();
    for(const action of ["Pause", "Unmute", "Loop one item", "Stop slide show", "Return to mini window"]) {
        state.relabel(button, action);
        assert.equal(button.getAttribute("title"), action);
    }
});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../ts/MediaScrollWindow.ts"), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.CommonJS, downlevelIteration: true }
}).outputText;

test("a scroll bookmark survives intermediate root rendering until its collection opens", () => {
    const source = ts.createSourceFile("MediaView.ts",
        fs.readFileSync(path.join(__dirname, "../ts/MediaView.ts"), "utf8"), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name.text === "MediaView");
    const names = ["pendingScrollPositions", "CaptureScrollPosition", "TakeScrollPosition"];
    const members = declaration.members.filter(member => names.includes(member.name?.getText(source))).map(member => member.getText(source));
    const context = { window: { location: new URL("http://localhost/?path=/Music/Artist/Album&ScrollPath=/Music/Artist&ScrollIndex=27&ScrollOffset=-120") }, URLSearchParams, console };
    vm.createContext(context);
    vm.runInContext(ts.transpileModule("class View {" + members.join("\n") + "};globalThis.View=View;", {
        compilerOptions: { target: ts.ScriptTarget.ES5 }
    }).outputText, context);
    context.View.CaptureScrollPosition("main");
    context.window.location = new URL("http://localhost/?path=/Music");
    assert.equal(context.View.TakeScrollPosition("main", "/Music", 600), null);
    const position = context.View.TakeScrollPosition("main", "/Music/Artist", 48);
    assert.equal(position.index, 27);
    assert.equal(position.offset, -120);
    assert.equal(context.View.TakeScrollPosition("main", "/Music/Artist", 48), null);
});

function harness({ observer = false, count = 600 } = {}) {
    const timers = new Map(), listeners = new Map(), cards = new Map(), pinned = new Set(), disposed = [], errors = [];
    let timerId = 0, scroll = 0, io;
    const window = {
        innerWidth: 1024, innerHeight: 700, location: new URL("http://localhost/?path=/Music"),
        get scrollY() { return scroll; },
        setTimeout(fn) { const id = ++timerId; timers.set(id, fn); return id; },
        clearTimeout(id) { timers.delete(id); },
        addEventListener(type, fn) { listeners.set(type, fn); },
        removeEventListener(type, fn) { if(listeners.get(type) === fn) listeners.delete(type); },
        scrollBy(x, y) { scroll = Math.max(0, Math.min(host.height - window.innerHeight, scroll + y)); }
    };
    class Element {
        classList = { add() {}, remove() {} };
        children = []; style = {}; dataset = {}; listeners = {}; hidden = false; isConnected = true;
        appendChild(child) { this.children.push(child); child.parent = this; }
        insertBefore(child, before) { this.children.splice(this.children.indexOf(before), 0, child); child.parent = this; }
        addEventListener(type, fn) { this.listeners[type] = fn; }
        removeEventListener(type) { delete this.listeners[type]; }
        get firstElementChild() { return this.children[0] ?? null; }
        focus() { context.document.activeElement = this; }
        set innerHTML(value) { assert.equal(value, ""); this.children = []; }
        get height() {
            if(this.hidden) return 0;
            if(this.style.height) return parseFloat(this.style.height);
            if(this.className === "col-12 media-scroll-footer") return 60;
            if(this.dataset.mediaIndex !== undefined) return context.cardHeight;
            if(this.className === "row") return Math.ceil(this.children.length / (window.innerWidth >= 992 ? 4 : window.innerWidth >= 768 ? 3 : 2)) * context.cardHeight;
            return this.children.reduce((sum, child) => sum + child.height, 0);
        }
        getBoundingClientRect() {
            let top = -scroll;
            if(this.parent) {
                top = this.parent.getBoundingClientRect().top;
                const index = this.parent.children.indexOf(this);
                if(this.parent.className === "row")
                    top += Math.floor(index / (window.innerWidth >= 992 ? 4 : window.innerWidth >= 768 ? 3 : 2)) * context.cardHeight;
                else
                    top += this.parent.children.slice(0, index).reduce((sum, child) => sum + child.height, 0);
            }
            return { top, bottom: top + this.height, height: this.height, width: 900 };
        }
        querySelector(selector) {
            const index = selector.match(/data-media-index="(\d+)"/)?.[1];
            return this.children.find(child => child.dataset.mediaIndex === index) ?? null;
        }
    }
    const host = new Element();
    const context = {
        exports: {}, window, URLSearchParams, console,
        document: { createElement: () => new Element(), body: { classList: { contains: () => context.fullscreen } } },
        history: {
            scrollRestoration: "auto",
            state: "/Music",
            replaceState(state, title, url) { this.state = state; window.location = new URL(url, window.location); }
        },
        $: () => ({ on() {}, off() {} }),
        fullscreen: false, cardHeight: 200
    };
    if(observer) context.IntersectionObserver = class {
        observed = new Set();
        constructor(callback) { io = this; this.callback = callback; }
        observe(element) { this.observed.add(element); }
        disconnect() { this.observed.clear(); }
    };
    vm.createContext(context);
    vm.runInContext(compiled, context);
    const callbacks = {
        create(start, end, container) {
            if(context.fail) throw new Error("Render failure");
            for(let index = start; index < end; index++) {
                const card = new Element();
                card.dataset.mediaIndex = String(index);
                container.appendChild(card);
                cards.set(index, card);
            }
        },
        dispose(start, end) { for(let index = start; index < end; index++) { disposed.push(index); cards.delete(index); } },
        pinned(start, end) { return [...pinned].some(index => index >= start && index < end); },
        artwork() {}, position() {}, error(error) { errors.push(error.message); }
    };
    const view = new context.exports.MediaScrollWindow(host, "/Music", 12, count, 0, "Load more", callbacks);
    function flush() {
        const pending = [...timers.values()];
        timers.clear();
        pending.forEach(fn => fn());
    }
    return { view, context, host, cards, pinned, disposed, errors, window, timers, listeners, flush, get io() { return io; } };
}

test("automatic scrolling without IntersectionObserver reveals batches and keeps live cards bounded", () => {
    const state = harness();
    assert.equal(state.cards.size, 12);
    state.flush();
    assert.ok(state.host.children.length > 2, "Short pages should reveal the next batch automatically");
    for(let index = 24; index < 600; index += 12) {
        state.view.ShowIndex(index);
        state.flush();
        assert.ok(state.cards.size <= 36, "Inactive cards must not accumulate");
        assert.ok(state.cards.has(index));
    }
    const last = state.host.children.at(-1);
    assert.equal(last.hidden, true);
    state.view.ShowIndex(0);
    assert.ok(state.cards.has(0));
    assert.ok(state.disposed.includes(0), "Scrolling back must recreate evicted cards");
});

test("active playback keeps the original card while other batches are evicted", () => {
    const state = harness();
    const original = state.cards.get(0);
    state.pinned.add(0);
    for(let index = 36; index < 360; index += 12) {
        state.view.ShowIndex(index);
        state.flush();
        assert.equal(state.cards.get(0), original);
        assert.ok(state.cards.size <= 48);
    }
    state.pinned.clear();
    state.view.ShowIndex(480);
    assert.equal(state.cards.has(0), false);
});

test("manual loading, observer cleanup, and fullscreen suspension use the same window", () => {
    const state = harness({ observer: true });
    assert.equal(state.context.history.scrollRestoration, "manual");
    state.host.children.at(-1).children[0].listeners.click();
    assert.ok(state.cards.has(12));
    state.context.fullscreen = true;
    const count = state.cards.size;
    state.window.scrollBy(0, 10000);
    state.io.callback();
    state.flush();
    assert.equal(state.cards.size, count);
    state.view.Dispose();
    assert.equal(state.cards.size, 0);
    assert.equal(state.io.observed.size, 0);
    assert.equal(state.listeners.size, 0);
    assert.equal(state.timers.size, 0);
    assert.equal(state.context.history.scrollRestoration, "auto");
});

test("restoring a deep scroll target preserves the asset, viewport offset and history state", () => {
    const state = harness();
    state.view.Restore({ index: 517, offset: 137 });
    assert.equal(state.cards.get(517).getBoundingClientRect().top, 137);
    assert.equal(state.window.location.searchParams.get("ScrollIndex"), "516");
    assert.equal(state.context.history.state, "/Music");
    assert.equal(state.window.location.searchParams.get("ScrollPath"), "/Music");
    state.window.innerWidth = 800;
    state.listeners.get("resize")();
    state.flush();
    assert.equal(state.cards.get(517).getBoundingClientRect().top, 137);
    assert.ok(state.view.GetPosition());
    const tail = harness();
    tail.view.Restore({ index: 527, offset: -100 });
    assert.equal(tail.cards.get(527).getBoundingClientRect().top, -100,
        "Restoring near a batch end must reveal enough content to avoid browser scroll clamping");
    tail.context.cardHeight = 260;
    tail.listeners.get("resize")();
    tail.flush();
    assert.equal(tail.cards.get(527).getBoundingClientRect().top, -100,
        "Late artwork or font layout changes must preserve the existing anchor");
});

test("failed batch rendering is reported and a manual retry does not duplicate cards", () => {
    const state = harness({ count: 25 });
    state.context.fail = true;
    state.host.children.at(-1).children[0].listeners.click();
    assert.deepEqual(state.errors, ["Render failure"]);
    assert.equal(state.cards.size, 12);
    state.context.fail = false;
    state.host.children.at(-1).children[0].listeners.click();
    assert.equal(state.cards.size, 25);
    assert.ok(state.cards.has(12), "Retry must restore the failed batch, not skip it");
    assert.equal(new Set([...state.cards.keys()]).size, 25);
    const final = harness({ count: 13 });
    final.context.fail = true;
    final.host.children.at(-1).children[0].listeners.click();
    assert.equal(final.host.children.at(-1).hidden, false, "The final batch must still allow retry");
    final.context.fail = false;
    final.host.children.at(-1).children[0].listeners.click();
    assert.ok(final.cards.has(12));
    assert.equal(final.host.children.at(-1).hidden, true);
});

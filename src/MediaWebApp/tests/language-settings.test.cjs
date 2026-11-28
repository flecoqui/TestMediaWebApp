const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

function harness(browserLanguage, storedLanguage = null) {
    const stored = new Map();
    if(storedLanguage !== null)
        stored.set("mediawebapp-language", storedLanguage);
    const context = {
        exports: {},
        Storage: class {},
        navigator: { language: browserLanguage },
        localStorage: {
            getItem: key => stored.get(key) ?? null,
            setItem: (key, value) => stored.set(key, value),
            removeItem: key => stored.delete(key)
        },
        require: () => ({
            isNullOrUndefined: value => value == null,
            isNullOrUndefinedOrEmpty: value => value == null || value === ""
        })
    };
    vm.createContext(context);
    const source = fs.readFileSync(path.join(__dirname, "../ts/GlobalVars.ts"), "utf8");
    vm.runInContext(ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
    }).outputText, context);
    return { GlobalVars: context.exports.GlobalVars, stored };
}

test("first launch uses and stores a supported browser language", () => {
    const state = harness("fr-CA");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "fr");
    assert.equal(state.stored.get("mediawebapp-language"), "fr");
});

test("first launch falls back to English for an unsupported browser language", () => {
    const state = harness("nl-NL");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "en");
    assert.equal(state.stored.get("mediawebapp-language"), "en");
});

test("first launch uses and stores Spanish for regional Spanish browser languages", () => {
    const state = harness("es-MX");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "es");
    assert.equal(state.stored.get("mediawebapp-language"), "es");
});

test("a supported stored language takes precedence over the browser language", () => {
    const state = harness("fr-FR", "de");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "de");
    assert.equal(state.stored.get("mediawebapp-language"), "de");
});

test("language changes are stored and reused", () => {
    const state = harness("en-US");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "en");
    state.GlobalVars.SetGlobalLanguage("it");
    assert.equal(state.stored.get("mediawebapp-language"), "it");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "it");
});

test("an invalid stored language is replaced with the browser fallback", () => {
    const state = harness("pt-BR", "unsupported");
    assert.equal(state.GlobalVars.GetGlobalLanguage(), "pt");
    assert.equal(state.stored.get("mediawebapp-language"), "pt");
});

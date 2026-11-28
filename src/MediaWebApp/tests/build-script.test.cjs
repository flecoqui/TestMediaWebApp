const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

function runBuild(t, failure = "") {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "media-build-test-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const scripts = path.join(root, "scripts");
    const app = path.join(root, "src/MediaWebApp");
    const bin = path.join(root, "bin");
    fs.mkdirSync(scripts);
    fs.mkdirSync(path.join(app, "ts"), { recursive: true });
    fs.mkdirSync(bin);
    fs.copyFileSync(path.join(__dirname, "../../../scripts/build.sh"), path.join(scripts, "build.sh"));
    fs.writeFileSync(path.join(app, "ts/GlobalVars.ts"), 'private static globalVersion:string = "test";\n');
    const log = path.join(root, "npm.log");
    fs.writeFileSync(path.join(bin, "npm"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.BUILD_TEST_LOG, JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
if(args.slice(0, 2).join(" ") === process.env.BUILD_TEST_FAILURE) process.exit(23);
`, { mode: 0o755 });
    const result = spawnSync("bash", [path.join(scripts, "build.sh")], {
        cwd: os.tmpdir(),
        encoding: "utf8",
        env: {
            ...process.env,
            PATH: bin + path.delimiter + process.env.PATH,
            BUILD_TEST_LOG: log,
            BUILD_TEST_FAILURE: failure
        }
    });
    assert.ifError(result.error);
    const commands = fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
    return { result, commands, app };
}

test("build uses project-local tools and does not invoke the audit endpoint", t => {
    const { result, commands, app } = runBuild(t);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(commands.map(command => command.args), [
        ["install", "--no-audit"],
        ["run", "tsc", "--", "--build", "tsconfig.json"],
        ["run", "wp", "--", "--config", "webpack.config.js"]
    ]);
    assert.ok(commands.every(command => command.cwd === app));
});

test("installation and compilation failures stop the build with their exit status", t => {
    for(const [failure, expectedCommands] of [["install --no-audit", 1], ["run tsc", 2]]) {
        const { result, commands } = runBuild(t, failure);
        assert.equal(result.status, 23, result.stderr);
        assert.equal(commands.length, expectedCommands);
    }
});

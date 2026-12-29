const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

function runScript(t, { script = "local-build.sh", failure = "", dockerFailure = "" } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "media-build-test-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const scripts = path.join(root, "scripts");
    const app = path.join(root, "src/MediaWebApp");
    const bin = path.join(root, "bin");
    fs.mkdirSync(scripts);
    fs.mkdirSync(path.join(app, "ts"), { recursive: true });
    fs.mkdirSync(bin);
    for(const name of ["local-build.sh", "local-run.sh", "docker-build.sh", "docker-run.sh", "build-docker.sh", "run-docker.sh"]) {
        fs.copyFileSync(path.join(__dirname, "../../../scripts", name), path.join(scripts, name));
    }
    fs.writeFileSync(path.join(app, "ts/GlobalVars.ts"), 'private static globalVersion:string = "test";\n');
    const log = path.join(root, "commands.log");
    fs.writeFileSync(path.join(bin, "npm"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.BUILD_TEST_LOG, JSON.stringify({ tool: "npm", args, cwd: process.cwd() }) + "\\n");
if(args.slice(0, 2).join(" ") === process.env.BUILD_TEST_FAILURE) process.exit(23);
`, { mode: 0o755 });
    for(const tool of ["docker", "http-server"]) {
        fs.writeFileSync(path.join(bin, tool), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.BUILD_TEST_LOG, JSON.stringify({ tool: ${JSON.stringify(tool)}, args, cwd: process.cwd() }) + "\\n");
if(${JSON.stringify(tool)} === "docker" && args[0] === process.env.BUILD_TEST_DOCKER_FAILURE) process.exit(29);
`, { mode: 0o755 });
    }
    const result = spawnSync("bash", [path.join(scripts, script)], {
        cwd: os.tmpdir(),
        encoding: "utf8",
        env: {
            ...process.env,
            PATH: bin + path.delimiter + process.env.PATH,
            BUILD_TEST_LOG: log,
            BUILD_TEST_FAILURE: failure,
            BUILD_TEST_DOCKER_FAILURE: dockerFailure
        }
    });
    assert.ifError(result.error);
    const commands = fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
    return { result, commands, app };
}

test("build uses project-local tools and does not invoke the audit endpoint", t => {
    const { result, commands, app } = runScript(t);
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
        const { result, commands } = runScript(t, { failure });
        assert.equal(result.status, 23, result.stderr);
        assert.equal(commands.length, expectedCommands);
    }
});

test("Docker build scripts build the application before packaging from the application directory", t => {
    for(const script of ["docker-build.sh", "build-docker.sh"]) {
        const { result, commands, app } = runScript(t, { script });
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(commands.map(command => [command.tool, ...command.args]), [
            ["docker", "info"],
            ["npm", "install", "--no-audit"],
            ["npm", "run", "tsc", "--", "--build", "tsconfig.json"],
            ["npm", "run", "wp", "--", "--config", "webpack.config.js"],
            ["docker", "build", "-t", "mediawebapp-image:v1", "."]
        ]);
        assert.ok(commands.every(command => command.cwd === app));
    }
});

test("Docker build scripts stop on application failures and propagate Docker failures", t => {
    for(const script of ["docker-build.sh", "build-docker.sh"]) {
        const failedBuild = runScript(t, { script, failure: "run tsc" });
        assert.equal(failedBuild.result.status, 23, failedBuild.result.stderr);
        assert.deepEqual(failedBuild.commands.filter(command => command.tool === "docker").map(command => command.args), [["info"]]);
        const failedDocker = runScript(t, { script, dockerFailure: "build" });
        assert.equal(failedDocker.result.status, 29, failedDocker.result.stderr);
    }
});

test("Docker build scripts check daemon availability before running npm", t => {
    for(const script of ["docker-build.sh", "build-docker.sh"]) {
        const { result, commands } = runScript(t, { script, dockerFailure: "info" });
        assert.equal(result.status, 1, result.stderr);
        assert.deepEqual(commands.map(command => [command.tool, ...command.args]), [["docker", "info"]]);
        assert.match(result.stderr, /Start Docker Desktop or the host Docker daemon/);
        assert.match(result.stderr, /Rebuild and Reopen in Container/);
        assert.match(result.stderr, /requires the host Docker socket/);
        assert.equal(fs.readFileSync(path.join(commands[0].cwd, "ts/GlobalVars.ts"), "utf8"),
            'private static globalVersion:string = "test";\n');
    }
});

test("Docker run scripts publish port 8081 and propagate Docker failures", t => {
    for(const script of ["docker-run.sh", "run-docker.sh"]) {
        const { result, commands } = runScript(t, { script });
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(commands.map(command => [command.tool, ...command.args]), [
            ["docker", "run", "-d", "-p", "8081:80", "mediawebapp-image:v1"]
        ]);
        const failedDocker = runScript(t, { script, dockerFailure: "run" });
        assert.equal(failedDocker.result.status, 29, failedDocker.result.stderr);
    }
});

test("local server resolves the build directory independently of the working directory", t => {
    const { result, commands, app } = runScript(t, { script: "local-run.sh" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(commands, [{
        tool: "http-server",
        args: ["-c-1", "./build", "-a", "0.0.0.0", "-p", "8080"],
        cwd: app
    }]);
});

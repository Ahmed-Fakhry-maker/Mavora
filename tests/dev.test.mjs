import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import { createServer } from "node:net";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  appendFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function availablePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function eventually(check, output) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {
      /* The server is restarting. */
    }
    await delay(100);
  }
  assert.fail(`Development server did not update:\n${output()}`);
}

test(
  "development rebuilds and reloads source edits on the same URL",
  { timeout: 45000 },
  async (t) => {
    // Exercise real file changes without modifying the user's working files.
    const root = await mkdtemp(join(tmpdir(), "mavora-dev-test-"));
    for (const directory of [
      "scripts",
      "src/templates",
      "src/styles",
      "src/scripts",
      "public/images/catalog",
      "src/data/reactbd.json",
      "public/fonts",
    ])
      await cp(directory, join(root, directory), { recursive: true });
    await mkdir(join(root, "public/images"), { recursive: true });
    for (const file of [
      "public/favicon.svg",
      "public/images/shop-unavailable.svg",
    ])
      await cp(file, join(root, file));

    const port = await availablePort();
    const child = spawn(process.execPath, ["scripts/dev.mjs"], {
      cwd: root,
      env: {
        ...process.env,
        COMMERCE_ENABLED: "false",
        HOST: "127.0.0.1",
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    const exited = once(child, "exit");
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === "win32")
          await promisify(execFile)("taskkill", [
            "/PID",
            String(child.pid),
            "/T",
            "/F",
          ]);
        else child.kill("SIGTERM");
      }
      await exited;
      // Windows may briefly retain handles after the watched process exits.
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    });
    const url = `http://127.0.0.1:${port}`;
    const get = (path) =>
      fetch(url + path, { signal: AbortSignal.timeout(1000) });
    await eventually(
      async () => (await get("/about/")).status === 200,
      () => output,
    );
    assert.equal(
      (await get("/about/")).headers.get("cache-control"),
      "no-store",
    );

    const template = join(root, "src/templates/components.mjs");
    const before = await readFile(template, "utf8");
    const after = before.replace(
      "</head>",
      '<meta name="dev-reload-test" content="updated"></head>',
    );
    assert.notEqual(before, after);
    await writeFile(template, after);
    await eventually(
      async () =>
        (await (await get("/about/")).text()).includes(
          'name="dev-reload-test"',
        ),
      () => output,
    );

    for (const [source, route, marker] of [
      ["src/styles/site.css", "/styles/site.css", "/* dev-reload-css */"],
      ["src/scripts/app.js", "/scripts/app.js", "/* dev-reload-js */"],
      ["public/favicon.svg", "/favicon.svg", "<!-- dev-reload-public -->"],
    ]) {
      await appendFile(join(root, source), `\n${marker}\n`);
      await eventually(
        async () => (await (await get(route)).text()).includes(marker),
        () => output,
      );
    }

    const serverFile = join(root, "scripts/serve.mjs");
    const serverSource = await readFile(serverFile, "utf8");
    await writeFile(
      serverFile,
      serverSource.replace(
        'response.setHeader("Cache-Control", "no-store");',
        'response.setHeader("Cache-Control", "no-store");\n  response.setHeader("X-Dev-Reload-Test", "updated");',
      ),
    );
    await eventually(
      async () =>
        (await get("/about/")).headers.get("x-dev-reload-test") === "updated",
      () => output,
    );

    const starts = () => output.match(/Mavora is running at/g)?.length || 0;
    const beforeEnvChange = starts();
    await writeFile(
      join(root, ".env.local"),
      "# A new development configuration file\n",
    );
    await eventually(
      async () =>
        starts() > beforeEnvChange && (await get("/about/")).status === 200,
      () => output,
    );
    assert.doesNotMatch(output, /trying \d+/);
  },
);

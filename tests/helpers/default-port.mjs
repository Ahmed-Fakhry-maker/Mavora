import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// Listen on a port, waiting while something else holds it. Returns null if it is
// still in use after `wait`.
async function listenOn(port, wait) {
  const deadline = Date.now() + wait;
  for (;;) {
    const server = createServer();
    server.listen(port, "127.0.0.1");
    try {
      await once(server, "listening");
      return server;
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
      if (Date.now() >= deadline) return null;
      await delay(100);
    }
  }
}
const closer = (server) => {
  let closed;
  return () => (closed ??= server ? new Promise((resolve) => server.close(resolve)) : Promise.resolve());
};

// Tests in several files need the default port 8765 taken, and their servers then
// use the fallback ports after it. Test files run at the same time, so these
// tests take turns: each first holds a lock, port 8764, which Mavora never uses,
// for its whole run. Then it holds 8765 until it calls the returned function or
// ends. A port still in use after waiting belongs to something long-running, such
// as an open development server, which supplies the conflict just as well.
export async function holdDefaultPort(t) {
  t.after(closer(await listenOn(8764, 60000)));
  const release = closer(await listenOn(8765, 10000));
  t.after(release);
  return release;
}

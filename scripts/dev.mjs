// Local development server: serves build/, rebuilds when source files change,
// and reloads connected pages through a tiny server-sent-events endpoint.

import { spawn, spawnSync } from 'node:child_process';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const buildDir = join(root, 'build');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT) || 8080;

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

const initial = spawnSync(process.execPath, [join(root, 'scripts/build.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (initial.status !== 0) process.exit(initial.status || 1);

const clients = new Set();
const watchers = [];
let buildProcess = null;
let buildPending = false;
let buildTimer = null;
let closing = false;

function broadcastReload() {
  for (const client of clients) client.write('data: reload\n\n');
}

function runBuild() {
  if (buildProcess) {
    buildPending = true;
    return;
  }

  buildProcess = spawn(process.execPath, [join(root, 'scripts/build.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
  buildProcess.on('exit', (code) => {
    buildProcess = null;
    if (code === 0) {
      console.log('Rebuilt.');
      broadcastReload();
    } else {
      console.error(`Build failed (exit ${code}). Waiting for changes...`);
    }
    if (buildPending) {
      buildPending = false;
      scheduleBuild();
    }
  });
}

function scheduleBuild() {
  clearTimeout(buildTimer);
  buildTimer = setTimeout(runBuild, 100);
}

function watchPath(target, options, handler) {
  try {
    const watcher = watch(target, options, handler);
    watcher.on('error', (error) => {
      console.error(`Watcher error for ${target}: ${error.message}`);
    });
    watchers.push(watcher);
  } catch (error) {
    console.error(`Could not watch ${target}: ${error.message}`);
  }
}

async function sendFile(request, response, path, status = 200) {
  let filePath = path;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
    let body = await readFile(filePath);
    if (extname(filePath) === '.html') {
      const reload = `    <script>new EventSource('/__reload').onmessage = () => location.reload();</script>\n  `;
      body = body.toString('utf8').replace('</body>', `${reload}</body>`);
    }
    response.writeHead(status, {
      'Content-Type': mimeTypes[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (status === 200 && error.code !== 'ENOENT') {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Internal server error');
      return;
    }
    if (status === 200) {
      const notFound = join(buildDir, 'not_found.html');
      try {
        const body = await readFile(notFound, 'utf8');
        response.writeHead(404, { 'Content-Type': mimeTypes['.html'] });
        response.end(request.method === 'HEAD' ? undefined : body);
      } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
      }
    }
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${host}`);
  if (url.pathname === '/__reload') {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    response.write(': connected\n\n');
    clients.add(response);
    request.on('close', () => clients.delete(response));
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Bad request');
    return;
  }

  const filePath = join(buildDir, pathname);
  if (filePath !== buildDir && !filePath.startsWith(buildDir + sep)) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  await sendFile(request, response, filePath);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Try PORT=8081 npm run dev`);
  } else {
    console.error(error.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Dev server: http://${host}:${port}/`);

  watchPath(join(root, 'src'), { recursive: true }, scheduleBuild);
  watchPath(join(root, 'scripts'), { recursive: true }, scheduleBuild);
  watchPath(root, (event, filename) => {
    if (filename === 'site.config.json') scheduleBuild();
  });
});

function shutdown() {
  if (closing) return;
  closing = true;

  clearTimeout(buildTimer);
  buildProcess?.kill();
  for (const watcher of watchers) watcher.close();
  for (const client of clients) client.end();
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

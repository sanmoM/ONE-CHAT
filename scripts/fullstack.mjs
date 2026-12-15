import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const frontendDir = path.join(rootDir, 'frontend');
const backendDir = path.join(rootDir, 'backend');

const mode = process.argv[2] === 'start' ? 'start' : 'dev';
const backendPort = process.env.BACKEND_PORT || '4000';
const frontendPort = process.env.PORT || '3000';

function ensureDependencies() {
  if (!fs.existsSync(path.join(frontendDir, 'node_modules', '.bin', 'vite'))) {
    console.log('[RelayDesk] Installing frontend dependencies...');
    execSync('npm --prefix frontend install --no-audit --no-fund', {
      cwd: rootDir,
      stdio: 'inherit',
    });
  }

  const backendCheckBin = mode === 'dev' ? 'tsx' : 'tsc';
  if (!fs.existsSync(path.join(backendDir, 'node_modules', '.bin', backendCheckBin))) {
    console.log('[RelayDesk] Installing backend dependencies...');
    execSync('npm --prefix backend install --no-audit --no-fund', {
      cwd: rootDir,
      stdio: 'inherit',
    });
  }

  if (mode === 'start') {
    if (!fs.existsSync(path.join(backendDir, 'dist', 'server.js'))) {
      console.log('[RelayDesk] Building backend...');
      execSync('npm --prefix backend run build', { cwd: rootDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(path.join(frontendDir, 'dist', 'index.html'))) {
      console.log('[RelayDesk] Building frontend...');
      execSync('npm --prefix frontend run build', { cwd: rootDir, stdio: 'inherit' });
    }
  }
}

function getListeningPidsOnPort(port) {
  try {
    const out = execSync(`ss -tlnp "sport = :${Number(port)}" 2>/dev/null || true`, {
      encoding: 'utf8',
    });
    const pids = new Set();
    const regex = /pid=(\d+)/g;
    let match;
    while ((match = regex.exec(out)) !== null) {
      const pid = Number(match[1]);
      if (Number.isInteger(pid) && pid > 1 && pid !== process.pid) {
        pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

async function freeStalePort(port) {
  const pids = getListeningPidsOnPort(port);
  if (pids.length === 0) return;

  for (const pid of pids) {
    try {
      const cmdlinePath = `/proc/${pid}/cmdline`;
      const cmdline = fs.existsSync(cmdlinePath)
        ? fs.readFileSync(cmdlinePath, 'utf8').replace(/\0/g, ' ')
        : '';
      if (
        cmdline.includes(rootDir) ||
        cmdline.includes('vite') ||
        cmdline.includes('src/server.ts') ||
        cmdline.includes('dist/server.js')
      ) {
        console.log(`[RelayDesk] Stopping stale process ${pid} on port ${port}...`);
        process.kill(pid, 'SIGTERM');
      }
    } catch {
      // Ignore permission or already-exited errors
    }
  }

  await new Promise((r) => setTimeout(r, 400));

  for (const pid of getListeningPidsOnPort(port)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Ignore
    }
  }
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port: Number(port),
        path: '/api/health',
        timeout: 1000,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForBackend(port, isBackendAlive, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isBackendAlive()) {
      return false;
    }
    if (await checkHealth(port)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const children = [];
let shuttingDown = false;

function killChild(child, signal = 'SIGTERM') {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill(signal);
  } catch {
    // Ignore already-exited child
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;

  for (const child of children) {
    killChild(child, 'SIGTERM');
  }

  setTimeout(() => {
    for (const child of children) {
      killChild(child, 'SIGKILL');
    }
    process.exit(exitCode);
  }, 1500).unref();

  const waitCheck = setInterval(() => {
    const anyAlive = children.some((c) => c.exitCode === null && c.signalCode === null);
    if (!anyAlive) {
      clearInterval(waitCheck);
      process.exit(exitCode);
    }
  }, 100);
  waitCheck.unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function main() {
  ensureDependencies();
  await freeStalePort(backendPort);
  await freeStalePort(frontendPort);

  const backendBin =
    mode === 'dev' ? path.join(backendDir, 'node_modules', '.bin', 'tsx') : process.execPath;
  const backendArgs =
    mode === 'dev' ? ['watch', 'src/server.ts'] : ['dist/server.js'];

  const backendChild = spawn(backendBin, backendArgs, {
    cwd: backendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: backendPort,
    },
  });
  children.push(backendChild);

  backendChild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[RelayDesk] Backend exited unexpectedly (code ${code ?? 'signal'}).`);
      shutdown(typeof code === 'number' && code !== 0 ? code : 1);
    }
  });

  const healthy = await waitForBackend(
    backendPort,
    () => backendChild.exitCode === null && backendChild.signalCode === null
  );
  if (!healthy && !shuttingDown) {
    console.error(`[RelayDesk] Backend failed to become healthy on port ${backendPort}.`);
    shutdown(1);
    return;
  }

  const viteBin = path.join(frontendDir, 'node_modules', '.bin', 'vite');
  const viteArgs =
    mode === 'dev'
      ? [`--port=${frontendPort}`, '--host=0.0.0.0']
      : ['preview', `--port=${frontendPort}`, '--host=0.0.0.0'];

  const frontendChild = spawn(viteBin, viteArgs, {
    cwd: frontendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_PROXY_TARGET: `http://127.0.0.1:${backendPort}`,
    },
  });
  children.push(frontendChild);

  frontendChild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[RelayDesk] Frontend exited unexpectedly (code ${code ?? 'signal'}).`);
      shutdown(typeof code === 'number' && code !== 0 ? code : 1);
    }
  });
}

main().catch((err) => {
  console.error('[RelayDesk] Launcher error:', err);
  shutdown(1);
});

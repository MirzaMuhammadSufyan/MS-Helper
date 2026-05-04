const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const os = require('os');
let psListFn = null;

let mainWindow = null;
let browserPoll = null;
let knownRunning = { chrome: false, edge: false };

const PROMPT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

async function getProcessList() {
  if (!psListFn) {
    // ps-list is ESM; use dynamic import so CommonJS main process can run on Windows.
    const mod = await import('ps-list');
    psListFn = mod.default;
  }
  return psListFn();
}

function extensionDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'extension');
  }
  return path.join(__dirname, 'extension');
}

function listExtensionFiles() {
  const dir = extensionDir();
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/** @returns {string[]} */
function chromeFamilyCandidates() {
  if (process.platform !== 'win32') {
    return ['/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/microsoft-edge'];
  }
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
}

function findChromeFamilyExe() {
  for (const p of chromeFamilyCandidates()) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function browserExeByKey(browserKey) {
  const candidates = chromeFamilyCandidates();
  if (browserKey === 'chrome') {
    return candidates.find((p) => p.toLowerCase().includes('chrome')) || null;
  }
  if (browserKey === 'edge') {
    return candidates.find((p) => p.toLowerCase().includes('msedge')) || null;
  }
  return null;
}

function extensionsInternalUrl(browserExe) {
  const base = path.basename(browserExe || '').toLowerCase();
  if (base.includes('msedge')) return 'edge://extensions';
  return 'chrome://extensions';
}

function createWindow() {
  const hiddenAtStart = process.argv.includes('--background');
  mainWindow = new BrowserWindow({
    width: 520,
    height: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
    },
    autoHideMenuBar: true,
    show: !hiddenAtStart,
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('close', (event) => {
    if (process.platform === 'win32') {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function openExtensionsPageFor(browserExe) {
  const internal = extensionsInternalUrl(browserExe);
  const child = spawn(browserExe, [internal, '--new-window'], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

function promptStatePath() {
  return path.join(app.getPath('userData'), 'prompt-state.json');
}

function readPromptState() {
  try {
    return JSON.parse(fs.readFileSync(promptStatePath(), 'utf8'));
  } catch {
    return {};
  }
}

function writePromptState(nextState) {
  try {
    fs.writeFileSync(promptStatePath(), JSON.stringify(nextState, null, 2), 'utf8');
  } catch {
    // Ignore storage failures; prompts still work in-memory.
  }
}

function shouldPrompt(browserKey) {
  const state = readPromptState();
  const lastTs = Number(state[browserKey] || 0);
  return Date.now() - lastTs > PROMPT_COOLDOWN_MS;
}

function markPrompted(browserKey) {
  const state = readPromptState();
  state[browserKey] = Date.now();
  writePromptState(state);
}

async function promptForExtensionInstall(browserKey) {
  const browserExe = browserExeByKey(browserKey);
  if (!browserExe || !fs.existsSync(browserExe)) return;
  if (!shouldPrompt(browserKey)) return;

  markPrompted(browserKey);

  const browserName = browserKey === 'edge' ? 'Edge' : 'Chrome';
  const result = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Open extension page', 'Not now'],
    defaultId: 0,
    cancelId: 1,
    title: 'MS Helper',
    message: `${browserName} is open. Add MS Helper extension now?`,
    detail:
      'The extension is bundled offline. Browser will open the extensions page so user can load it.',
    noLink: true,
  });

  if (result.response === 0) {
    openExtensionsPageFor(browserExe);
    const ext = extensionDir();
    await shell.openPath(ext);
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  }
}

async function watchBrowsers() {
  try {
    const processes = await getProcessList();
    const names = new Set(processes.map((p) => String(p.name || '').toLowerCase()));

    const chromeRunning = names.has('chrome.exe') || names.has('chrome');
    const edgeRunning = names.has('msedge.exe') || names.has('msedge');

    if (chromeRunning && !knownRunning.chrome) {
      promptForExtensionInstall('chrome');
    }
    if (edgeRunning && !knownRunning.edge) {
      promptForExtensionInstall('edge');
    }

    knownRunning.chrome = chromeRunning;
    knownRunning.edge = edgeRunning;
  } catch {
    // Ignore polling errors and retry on next interval.
  }
}

function startBrowserWatcher() {
  if (browserPoll) return;
  browserPoll = setInterval(watchBrowsers, 7000);
  watchBrowsers();
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: true,
      args: ['--background'],
    });
  }
  createWindow();
  startBrowserWatcher();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (mainWindow) mainWindow.show();
  });
});

app.on('window-all-closed', () => {
  // Keep app alive in background on Windows to detect browser startups.
  if (process.platform === 'darwin') app.quit();
});

ipcMain.handle('extension:get-info', () => {
  const dir = extensionDir();
  const ok = fs.existsSync(path.join(dir, 'manifest.json'));
  return {
    path: dir,
    ok,
    files: listExtensionFiles(),
  };
});

ipcMain.handle('extension:open-folder', async () => {
  const dir = extensionDir();
  const err = await shell.openPath(dir);
  return err || null;
});

ipcMain.handle('browser:launch-with-extension', () => {
  const exe = findChromeFamilyExe();
  if (!exe) {
    return { ok: false, error: 'Chrome or Edge not found in default install paths.' };
  }
  const ext = extensionDir();
  if (!fs.existsSync(path.join(ext, 'manifest.json'))) {
    return { ok: false, error: 'Bundled extension folder is missing manifest.json.' };
  }
  const normalized = path.normalize(ext);
  const child = spawn(exe, [`--load-extension=${normalized}`, '--new-window', 'about:blank'], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return { ok: true, browser: path.basename(exe) };
});

ipcMain.handle('browser:open-extensions-page', () => {
  const exe = findChromeFamilyExe();
  if (!exe) {
    return { ok: false, error: 'Chrome or Edge not found in default install paths.' };
  }
  openExtensionsPageFor(exe);
  return { ok: true };
});

ipcMain.handle('paths:user-data', () => ({
  home: os.homedir(),
  platform: process.platform,
}));

ipcMain.handle('app:quit', () => {
  app.exit(0);
});

const statusEl = document.getElementById('status');
const pathEl = document.getElementById('extPath');
const msgEl = document.getElementById('actionMsg');
const btnLaunch = document.getElementById('btnLaunch');
const btnExtPage = document.getElementById('btnExtPage');
const btnFolder = document.getElementById('btnFolder');
const btnQuit = document.getElementById('btnQuit');

function setMsg(text, isErr) {
  msgEl.textContent = text || '';
  msgEl.classList.toggle('err', Boolean(isErr));
}

async function refresh() {
  const info = await window.msHelper.getExtensionInfo();
  pathEl.textContent = info.path;
  if (info.ok) {
    statusEl.textContent = 'Bundled extension OK (manifest found).';
    statusEl.classList.remove('muted');
  } else {
    statusEl.textContent = 'Bundled extension missing or broken.';
    statusEl.classList.add('muted');
  }
}

btnLaunch.addEventListener('click', async () => {
  setMsg('');
  const res = await window.msHelper.launchBrowserWithExtension();
  if (res.ok) {
    setMsg(`Started ${res.browser} with the bundled extension for this session.`);
  } else {
    setMsg(res.error || 'Failed to launch browser.', true);
  }
});

btnExtPage.addEventListener('click', async () => {
  setMsg('');
  const res = await window.msHelper.openExtensionsPage();
  if (res.ok) {
    setMsg('Opened extensions page in Chrome/Edge.');
  } else {
    setMsg(res.error || 'Failed to open extensions page.', true);
  }
});

btnFolder.addEventListener('click', async () => {
  setMsg('');
  const err = await window.msHelper.openExtensionFolder();
  if (err) setMsg(err, true);
  else setMsg('Opened folder in Explorer.');
});

btnQuit.addEventListener('click', async () => {
  await window.msHelper.quitApp();
});

refresh();

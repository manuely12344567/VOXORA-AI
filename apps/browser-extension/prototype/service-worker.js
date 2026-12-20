let running = false;
let readyResolve;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'OFFSCREEN_READY') {
    readyResolve?.();
    readyResolve = undefined;
    return;
  }

  if (message.type === 'GET_STATE') {
    sendResponse({ running });
    return;
  }

  if (message.type === 'CAPTURE_INTERRUPTED') {
    running = false;
    return;
  }

  if (message.type === 'START_CAPTURE') {
    startCapture(message).then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message }),
    );
    return true;
  }

  if (message.type === 'STOP_CAPTURE') {
    stopCapture().then(() => sendResponse({ ok: true }));
    return true;
  }
});

async function startCapture({ streamId, token }) {
  if (running) return;
  if (!streamId || !token) throw new Error('Flux ou secret de jumelage manquant.');

  const existing = await chrome.offscreen.hasDocument();
  if (existing) await chrome.offscreen.closeDocument();

  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      readyResolve = undefined;
      reject(new Error('Le document audio hors écran ne répond pas.'));
    }, 5000);
    readyResolve = () => { clearTimeout(timeout); resolve(); };
  });

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification: 'Capturer explicitement l’onglet choisi et maintenir son audio audible pendant le transport local.',
  });
  await ready;

  const response = await chrome.runtime.sendMessage({ type: 'OFFSCREEN_START', streamId, token });
  if (!response?.ok) {
    await chrome.offscreen.closeDocument();
    throw new Error(response?.error || 'Impossible de démarrer la capture.');
  }
  running = true;
}

async function stopCapture() {
  if (!running && !(await chrome.offscreen.hasDocument())) return;
  try { await chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOP' }); } catch { /* document déjà fermé */ }
  if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
  running = false;
}

const tokenInput = document.querySelector('#token');
const toggle = document.querySelector('#toggle');
const status = document.querySelector('#status');

const saved = await chrome.storage.local.get('pairingToken');
tokenInput.value = saved.pairingToken || '';

async function refresh() {
  const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  toggle.textContent = state?.running ? 'Arrêter la capture' : 'Capturer l’onglet actif';
  toggle.classList.toggle('stop', !!state?.running);
  status.textContent = state?.running ? 'En cours · audio original routé vers la sortie' : 'Arrêté · audio original préservé';
}

await refresh();

toggle.addEventListener('click', async () => {
  toggle.disabled = true;
  try {
    const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (state?.running) {
      await chrome.runtime.sendMessage({ type: 'STOP_CAPTURE' });
      await refresh();
      return;
    }

    const token = tokenInput.value.trim();
    if (!token) throw new Error('Saisissez d’abord le secret de jumelage du récepteur.');
    await chrome.storage.local.set({ pairingToken: token });

    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id) throw new Error('Aucun onglet actif à capturer.');

    // Appel déclenché directement par le clic utilisateur dans le popup.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const result = await chrome.runtime.sendMessage({ type: 'START_CAPTURE', streamId, token });
    if (!result?.ok) throw new Error(result?.error || 'Échec du démarrage.');
    status.textContent = 'Connecté · vérifiez le terminal du récepteur';
    await refresh();
  } catch (error) {
    status.textContent = error.message || String(error);
  } finally {
    toggle.disabled = false;
  }
});

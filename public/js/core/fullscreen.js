function _getFullscreenElement() {
  // Standard + Safari fallback.
  return document.fullscreenElement || document['webkitFullscreenElement'] || null;
}

function isFullscreen() {
  return !!_getFullscreenElement();
}

async function _requestFullscreen(el) {
  const fn = el?.requestFullscreen || el?.['webkitRequestFullscreen'];
  if (!fn) throw new Error('Fullscreen API not supported');
  return fn.call(el);
}

async function _exitFullscreen() {
  const fn = document.exitFullscreen || document['webkitExitFullscreen'];
  if (!fn) throw new Error('Fullscreen API not supported');
  return fn.call(document);
}

async function toggleFullscreen({ target = null } = {}) {
  const root = target || document.documentElement;

  // Avoid attempting fullscreen if browser reports it's not available.
  if (document.fullscreenEnabled === false) {
    throw new Error('Fullscreen not available');
  }

  if (isFullscreen()) {
    await _exitFullscreen();
    return false;
  }

  await _requestFullscreen(root);
  return true;
}

export function wireFullscreenButton(btn, { ui = null, sfx = null, target = null } = {}) {
  if (!btn) return;

  const setLabel = () => {
    btn.textContent = isFullscreen() ? 'Exit fullscreen' : 'Fullscreen';
  };

  setLabel();

  btn.addEventListener('click', async () => {
    try {
      sfx?.click?.();
      await toggleFullscreen({ target });
      setLabel();
    } catch (err) {
      setLabel();
      const msg = (err && typeof err.message === 'string') ? err.message : 'Fullscreen failed';
      ui?.toast?.(msg, 1.8);
      // Also log for debugging.
      console.warn('[fullscreen]', err);
    }
  });
}

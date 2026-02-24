export function createUI() {
  const elHud = document.getElementById('hud');
  const elHudLives = document.getElementById('hudLives');
  const elHudHP = document.getElementById('hudHP');
  const elHudPower = document.getElementById('hudPower');
  const elHudDash = document.getElementById('hudDash');
  const elHudHint = document.getElementById('hudHint');
  const elHudTimer = document.getElementById('hudTimer');

  const elPanel = document.getElementById('panel');
  const elPanelBody = document.getElementById('panelBody');
  const elToast = document.getElementById('toast');

  let toastT = 0;
  let _lastPowerSig = null;

  function toast(msg, seconds = 2.0) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    toastT = seconds;
  }

  function hideToast() {
    elToast.classList.add('hidden');
    toastT = 0;
  }

  function update(dt) {
    if (toastT > 0) {
      toastT -= dt;
      if (toastT <= 0) hideToast();
    }
  }

  function showPanel(html) {
    elPanelBody.innerHTML = html || '';
    elPanel.classList.remove('hidden');
    elPanel.style.display = '';
    elHud.classList.add('hidden');
  }

  function setPanelWide(wide) {
    if (elPanel) elPanel.classList.toggle('panel--wide', !!wide);
  }

  function hidePanel() {
    elPanel.classList.add('hidden');
    elPanel.style.display = 'none';
    elHud.classList.remove('hidden');
  }

  function setHudVisible(visible) {
    if (visible) elHud.classList.remove('hidden');
    else elHud.classList.add('hidden');
  }

  function _setHudPower(power) {
    if (!elHudPower) return;

    let sig = '';
    if (Array.isArray(power)) {
      sig = 'arr:' + power.map(it => {
        const id = it?.id ?? it?.label ?? it?.name ?? '';
        const t = it?.time ?? '';
        const lab = it?.label ?? it?.name ?? '';
        const ic = it?.icon ?? '';
        const col = it?.col ?? '';
        return `${id}|${lab}|${t}|${ic}|${col}`;
      }).join(';');
    } else {
      sig = 'str:' + String(power ?? '—');
    }

    if (sig === _lastPowerSig) return;
    _lastPowerSig = sig;

    while (elHudPower.firstChild) elHudPower.removeChild(elHudPower.firstChild);

    if (Array.isArray(power)) {
      if (power.length === 0) {
        elHudPower.textContent = '—';
        elHudPower.classList.add('power-none');
        return;
      }

      elHudPower.classList.remove('power-none');
      for (const it of power) {
        const chip = document.createElement('span');
        chip.className = 'power-chip';
        if (it?.col) chip.style.setProperty('--col', String(it.col));

        const ic = document.createElement('span');
        ic.className = 'ic';
        ic.textContent = (it?.icon != null) ? String(it.icon) : '?';

        const txt = document.createElement('span');
        txt.className = 'txt';
        txt.textContent = String(it?.label ?? it?.name ?? '');

        const t = document.createElement('span');
        t.className = 't';
        t.textContent = (it?.time != null) ? String(it.time) : '';

        chip.appendChild(ic);
        if (txt.textContent) chip.appendChild(txt);
        if (t.textContent) chip.appendChild(t);

        if (it?.desc) chip.title = String(it.desc);

        elHudPower.appendChild(chip);
      }
      return;
    }

    elHudPower.classList.add('power-none');
    elHudPower.textContent = (power != null) ? String(power) : '—';
  }

  function setHud({ lives, hp, power, dash, hint, timer }) {
    if (lives != null) elHudLives.textContent = String(lives);
    if (hp != null && elHudHP) elHudHP.textContent = String(hp);
    if (power != null) _setHudPower(power);
    if (dash != null) elHudDash.textContent = String(dash);
    if (hint != null) elHudHint.textContent = String(hint);
    if (timer != null) elHudTimer.textContent = String(timer);
  }

  return {
    elHud,
    elPanel,
    elPanelBody,
    setPanelWide,
    toast,
    update,
    showPanel,
    hidePanel,
    setHudVisible,
    setHud,
  };
}

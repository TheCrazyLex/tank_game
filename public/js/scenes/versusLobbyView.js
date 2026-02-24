import { VS_MAPS } from '/shared/vs_maps.js';
import { VS_LOADOUTS } from '/shared/vs_loadouts.js';
import { escapeHtml } from '../core/html.js';
import { wireFullscreenButton } from '../core/fullscreen.js';

// Speed presets with labels
const SPEED_PRESETS = [
  { value: 120, label: 'Tactical' },
  { value: 150, label: 'Slow' },
  { value: 180, label: 'Moderate' },
  { value: 210, label: 'Balanced' },
  { value: 230, label: 'Fast' },
  { value: 260, label: 'Frantic' },
  { value: 300, label: 'Maximum' },
];

function speedLabel(v) {
  const preset = SPEED_PRESETS.find(p => p.value === v);
  return preset ? preset.label : `${v}`;
}

export function renderLobbyHome(scene) {
  const mapOptions = VS_MAPS.map(m => `<option value="${m.id}">${m.name}</option>`).join('');
  // Loadouts are chosen *inside* the room lobby (after create/join) so players
  // can react to opponents and so the entry screen stays simple.
  // Defaults: Lives 2, HP 3, Speed 210
  const livesOptions = Array.from({ length: 9 }, (_, i) => {
    const v = i + 1;
    return `<option value="${v}" ${v === 2 ? 'selected' : ''}>${v}</option>`;
  }).join('');
  const hpOptions = Array.from({ length: 6 }, (_, i) => {
    const v = i + 1;
    return `<option value="${v}" ${v === 3 ? 'selected' : ''}>${v}</option>`;
  }).join('');
  const speedOptions = SPEED_PRESETS.map(p => (
    `<option value="${p.value}" ${p.value === 210 ? 'selected' : ''}>${p.label}</option>`
  )).join('');

  scene.ui.showPanel(`
    <div class="vs-home-shell">
      <section class="vs-home-hero">
        <div class="vs-home-hero-main">
          <h1 class="vs-home-title">Tank Game</h1>
          <p class="vs-home-subtitle">Versus mode for fast 1v1 ricochet battles.</p>
        </div>
        <div class="vs-home-hero-actions">
          <button id="btnVsFullscreen">Fullscreen</button>
        </div>
      </section>

      <div class="vs-home-grid">
        <div class="card vs-home-card">
          <div class="card-header">
            <div>
              <div class="card-title">Host a room</div>
              <div class="card-sub">Choose the battleground and set the rules.</div>
            </div>
            <button id="btnVsCreate" class="btn-primary">Create room</button>
          </div>

          <div class="settings-grid">
            <label class="vs-home-label">Map<br/><select id="vsCreateMap">${mapOptions}</select></label>
            <label class="vs-home-label">Rotation<br/>
              <select id="vsCreateRotation">
                <option value="off">Off</option>
                <option value="cycle" selected>Cycle</option>
                <option value="random">Random</option>
              </select>
            </label>
            <label class="vs-home-label">Lives<br/>
              <select id="vsCreateLives">${livesOptions}</select>
            </label>
            <label class="vs-home-label">HP<br/>
              <select id="vsCreateHp">${hpOptions}</select>
            </label>
            <label class="vs-home-label">Speed<br/>
              <select id="vsCreateSpeed">${speedOptions}</select>
            </label>
          </div>

          <label class="checkbox-row vs-home-checkbox">
            <input type="checkbox" id="vsCreateAllowSelfKill"/>
            Allow self-kill (ricochets can hurt you)
          </label>
        </div>

        <div class="card vs-home-card">
          <div class="card-header">
            <div>
              <div class="card-title">Join a room</div>
              <div class="card-sub">Paste the code from your friend and jump in.</div>
            </div>
            <button id="btnVsJoin">Join room</button>
          </div>

          <label class="vs-home-label">Room code<br/>
            <input id="vsJoinCode" class="vs-code-input" placeholder="ABCD" maxlength="8" autocomplete="off" autocapitalize="characters"/>
          </label>

          <div class="subtle vs-home-tip">Tip: you pick your loadout inside the lobby after you join.</div>
        </div>
      </div>
    </div>
  `);

  wireFullscreenButton(document.getElementById('btnVsFullscreen'), { ui: scene.ui, sfx: scene.sfx });

  document.getElementById('btnVsCreate')?.addEventListener('click', () => {
    scene.sfx.click();
    const mapId = document.getElementById('vsCreateMap').value;
    const rotation = document.getElementById('vsCreateRotation').value;
    const allowSelfKill = !!document.getElementById('vsCreateAllowSelfKill').checked;

    const lives = parseInt(document.getElementById('vsCreateLives')?.value || '2', 10);
    const hp = parseInt(document.getElementById('vsCreateHp')?.value || '3', 10);
    const speed = parseInt(document.getElementById('vsCreateSpeed')?.value || '210', 10);

    // Loadout is chosen in the room.
    scene.net.createRoom({ mapId, loadoutId: 'classic', settings: { rotation, allowSelfKill, lives, hp, speed } });
  });

  document.getElementById('btnVsJoin')?.addEventListener('click', () => {
    scene.sfx.click();
    const codeRaw = document.getElementById('vsJoinCode').value || '';
    const code = codeRaw.trim().toUpperCase();
    if (code.length < 3) {
      scene.ui.toast('Enter a room code', 1.3);
      return;
    }
    // Loadout is chosen in the room.
    scene.net.joinRoom({ code, loadoutId: 'classic' });
  });

  // Enter key: quick-join.
  document.getElementById('vsJoinCode')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('btnVsJoin')?.click();
    }
  });
}

export function renderRoom(scene) {
  if (!scene.room) {
    renderLobbyHome(scene);
    return;
  }

  scene._stopAutoStartUiTimer();

  const youId = scene.net.clientId;
  const players = Array.isArray(scene.room.players) ? scene.room.players : [];
  const me = players.find(p => p.id === youId) || null;
  const youRole = me?.role || scene.you?.role || 'p2';
  const isHost = youRole === 'p1';
  const forcedLoadoutId = scene.room.forcedLoadoutId || null;
  const loadoutLocked = !!forcedLoadoutId;

  const score = scene.room.score || { p1: 0, p2: 0, draws: 0 };
  const rotation = scene.room.rotation || 'off';
  const allowSelfKill = !!scene.room.allowSelfKill;
  const lives = (typeof scene.room.lives === 'number') ? scene.room.lives : 2;
  const hp = (typeof scene.room.hp === 'number') ? scene.room.hp : 3;
  const speed = (typeof scene.room.speed === 'number') ? scene.room.speed : 210;
  const inMatch = !!scene.room.inMatch;
  const autoStartAt = scene.room.postMatch?.autoStartAt || null;

  const nowMs = (scene.net && typeof scene.net.serverNowMs === 'function') ? scene.net.serverNowMs() : Date.now();

  const mapId = scene.room.mapId || (VS_MAPS[0]?.id ?? '');
  const mapName = scene.room.mapName || (VS_MAPS.find(m => m.id === mapId)?.name ?? mapId);

  const mapOptions = VS_MAPS.map(m => (
    `<option value="${m.id}" ${m.id === mapId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
  )).join('');

  const livesOptions = Array.from({ length: 9 }, (_, i) => {
    const v = i + 1;
    return `<option value="${v}" ${v === lives ? 'selected' : ''}>${v}</option>`;
  }).join('');

  const hpOptions = Array.from({ length: 6 }, (_, i) => {
    const v = i + 1;
    return `<option value="${v}" ${v === hp ? 'selected' : ''}>${v}</option>`;
  }).join('');

  const speedOptions = SPEED_PRESETS.map(p => (
    `<option value="${p.value}" ${p.value === speed ? 'selected' : ''}>${p.label}</option>`
  )).join('');

  const rotationOptions = [
    ['off', 'Off'],
    ['cycle', 'Cycle'],
    ['random', 'Random'],
  ].map(([v, label]) => (
    `<option value="${v}" ${v === rotation ? 'selected' : ''}>${label}</option>`
  )).join('');

  const selectedLoadoutId = (me?.loadoutId || forcedLoadoutId || 'classic');

  const loadoutOptions = VS_LOADOUTS.map(l => (
    `<option value="${l.id}" ${selectedLoadoutId === l.id ? 'selected' : ''}>${escapeHtml(l.name)}</option>`
  )).join('');

  const loadoutCards = VS_LOADOUTS.map(l => {
    const sel = selectedLoadoutId === l.id;
    const kws = Array.isArray(l.keywords) ? l.keywords.filter(Boolean).map(String) : [];
    const kwLine = kws.length ? kws.map(escapeHtml).join(' · ') : '';
    const disabled = loadoutLocked && !isHost;
    return `<button type="button" class="loadout-card ${sel ? 'selected' : ''}" data-loadout="${l.id}" style="--accent:${l.accentColor}" ${disabled ? 'disabled' : ''}>` +
      `<div class="loadout-card-top">` +
      `<div class="loadout-ic">${escapeHtml(l.icon || '')}</div>` +
      `<div class="loadout-title">` +
      `<div class="loadout-name">${escapeHtml(l.name)}</div>` +
      `<div class="loadout-perk">${escapeHtml(l.perkText || '')}</div>` +
      `</div>` +
      `</div>` +
      `${kwLine ? `<div class="loadout-kws">${kwLine}</div>` : ''}` +
      `</button>`;
  }).join('');

  const playerRows = players.map(p => {
    const connected = (p.connected !== false);
    let status = inMatch ? '🎮 In match' : (p.ready ? '✅ Ready' : '⌛ Not ready');

    if (!connected) {
      const until = (typeof p.reconnectUntil === 'number' && Number.isFinite(p.reconnectUntil)) ? p.reconnectUntil : 0;
      const s0 = until ? Math.max(0, Math.ceil((until - nowMs) / 1000)) : 0;
      status = `⚠ Disconnected — <b class="vs-reconnect-secs" data-reconnect-until="${until}">${s0}</b>s to return`;
    }

    const who = p.role === 'p1' ? 'Host (P1)' : 'Player 2';
    const you = p.id === youId ? ' <span class="vs-you">(you)</span>' : '';
    const lo = VS_LOADOUTS.find(x => x.id === (p.loadoutId || 'classic')) || null;
    const loadoutPill = lo
      ? `<span class="pill" style="--accent:${lo.accentColor}"><span class="pill-ic">${escapeHtml(lo.icon || '')}</span>${escapeHtml(lo.name)}</span>`
      : `<span class="pill">${escapeHtml(p.loadoutId || 'classic')}</span>`;
    return `
      <div class="vs-player-row">
        <div class="vs-player-main">
          <div class="vs-player-who"><b>${who}</b>${you}</div>
          <div class="vs-player-meta">${loadoutLocked ? '<span class="pill lock">🔒 Locked</span>' : ''} ${loadoutPill}</div>
        </div>
        <div class="vs-player-status">${status}</div>
      </div>
    `;
  }).join('');

  const settingsInner = isHost ? `
    <div class="settings-grid">
      <label style="opacity:0.85">Map<br/>
        <select id="vsRoomMap">${mapOptions}</select>
      </label>
      <label style="opacity:0.85">Rotation<br/>
        <select id="vsRoomRotation">${rotationOptions}</select>
      </label>
      <label style="opacity:0.85">Lives<br/>
        <select id="vsRoomLives">${livesOptions}</select>
      </label>
      <label style="opacity:0.85">HP<br/>
        <select id="vsRoomHp">${hpOptions}</select>
      </label>
      <label style="opacity:0.85">Speed<br/>
        <select id="vsRoomSpeed">${speedOptions}</select>
      </label>
    </div>
    <label class="checkbox-row">
      <input type="checkbox" id="vsRoomAllowSelfKill" ${allowSelfKill ? 'checked' : ''}/>
      Allow self-kill (ricochets can hurt you)
    </label>
    <div class="subtle" style="margin-top:6px">Settings apply to the next round.</div>
  ` : `
    <div class="settings-lines" style="opacity:0.85">
      <div><b>Map:</b> ${escapeHtml(mapName)}</div>
      <div><b>Rotation:</b> ${escapeHtml(rotation)}</div>
      <div><b>Self-kill:</b> ${allowSelfKill ? 'ON' : 'OFF'}</div>
      <div><b>Lives:</b> ${escapeHtml(lives)}</div>
      <div><b>HP:</b> ${escapeHtml(hp)}</div>
      <div><b>Speed:</b> ${escapeHtml(speedLabel(speed))}</div>
    </div>
  `;

  const rulesLine = `Lives: <b>${escapeHtml(lives)}</b> · HP: <b>${escapeHtml(hp)}</b> · Speed: <b>${escapeHtml(speedLabel(speed))}</b> · Self-kill: <b>${allowSelfKill ? 'ON' : 'OFF'}</b>`;

  const initialAutoSecs = (autoStartAt && Number.isFinite(autoStartAt))
    ? Math.max(0, Math.ceil((autoStartAt - nowMs) / 1000))
    : 0;

  const autoStartBlock = (!inMatch && autoStartAt) ? `
    <div class="countdown-hero">
      <div class="countdown-ring">
        <div class="countdown-number" id="vsAutoStartSecs" data-autostart="${autoStartAt}">${initialAutoSecs}</div>
      </div>
      <div class="countdown-label">Next round starts in</div>
      <div class="countdown-hint">Click <b>Unready</b> to cancel</div>
    </div>
  ` : '';

  const controlBlock = inMatch ? `
    <div style="margin-top:12px">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Match in progress</div>
            <div class="card-sub">${rulesLine}</div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap">
            <button id="btnVsResume">Resume match</button>
            ${isHost ? '<button id="btnVsAbortMatch">End match</button>' : ''}
          </div>
        </div>
        <div class="subtle">Map/settings are locked while a match is running.</div>
      </div>
    </div>
  ` : `
    <div style="margin-top:12px">
      ${autoStartBlock}
      <div class="vs-grid" style="margin-top:${autoStartBlock ? '12px' : '0'}">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Your loadout</div>
              <div class="card-sub">Pick one, then ready up.</div>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap">
              ${isHost ? `<button id="btnVsLoadoutLock" class="${loadoutLocked ? 'btn-danger' : 'btn-primary'}">${loadoutLocked ? 'Unlock loadout' : 'Lock loadout'}</button>` : ''}
              <button id="btnVsReady" class="btn-ready ${(me && me.ready) ? 'is-ready' : 'is-not-ready'}">${(me && me.ready) ? 'Unready' : 'Ready up'}</button>
            </div>
          </div>
          <div class="loadout-picker" id="vsRoomLoadoutCards">
            ${loadoutCards}
          </div>
          <select id="vsRoomLoadout" class="hidden">${loadoutOptions}</select>
          <div class="subtle" style="margin-top:8px">${loadoutLocked ? 'Host locked the loadout.' : 'Changing loadout resets the rematch countdown (if active).'}</div>
        </div>

        <div class="card">
          <div class="card-header" style="margin-bottom:8px">
            <div>
              <div class="card-title">${isHost ? 'Host settings' : 'Match settings'}</div>
              <div class="card-sub">${isHost ? 'Applies to the next round.' : 'Set by the host.'}</div>
            </div>
          </div>
          ${settingsInner}
        </div>
      </div>
    </div>
  `;

  scene.ui.showPanel(`
    <div class="small">
      <div class="vs-topbar">
        <div>
          <div class="vs-title">Room ${escapeHtml(scene.room.code)}</div>
          <div class="vs-subtitle">
            Score: <b>${score.p1}</b> – <b>${score.p2}</b>
            <span style="opacity:0.7">(draws: ${score.draws})</span>
          </div>
        </div>
        <div class="right">
          <button id="btnVsFullscreen">Fullscreen</button>
          <button id="btnVsCopy">Copy code</button>
          <button id="btnVsCopyLink">Copy link</button>
          <button id="btnVsLeave">Leave</button>
        </div>
      </div>

      ${controlBlock}

      <div class="card" style="margin-top:12px">
        <div class="card-header" style="margin-bottom:8px">
          <div>
            <div class="card-title">Players</div>
            <div class="card-sub">${inMatch ? 'Match is running.' : 'Pick a loadout, then ready up.'}</div>
          </div>
        </div>
        ${playerRows || '<div style="opacity:0.75">Waiting for players…</div>'}
      </div>

      <div class="subtle" style="margin-top:12px">
        Tip: turn on map rotation for quick rematches with variety.
      </div>
    </div>
  `);

  // Live countdown (client-side) so we don't need server spam.
  scene._wireAutoStartCountdown(autoStartAt);
  scene._wireReconnectCountdowns();

  wireFullscreenButton(document.getElementById('btnVsFullscreen'), { ui: scene.ui, sfx: scene.sfx });

  document.getElementById('btnVsLeave')?.addEventListener('click', () => {
    scene.sfx.click();
    scene.net.leaveRoom();
  });

  document.getElementById('btnVsResume')?.addEventListener('click', () => {
    scene.sfx.click();
    if (!scene.net.match) {
      scene.ui.toast('Requesting match snapshot…', 1.4);
      scene.net.requestMatchSnapshot();
      return;
    }

    // Use the latest cached state so the resume jump is immediate.
    const matchStart = { ...scene.net.match };
    if (scene.net.lastState) matchStart.state = scene.net.lastState;
    scene.sceneManager.go('versusMatch', { matchStart, resume: true });
  });

  document.getElementById('btnVsAbortMatch')?.addEventListener('click', () => {
    scene.sfx.click();
    scene.net.abortMatch();
  });

  document.getElementById('btnVsReady')?.addEventListener('click', () => {
    scene.sfx.click();
    const cur = !!(me && me.ready);
    scene.net.setReady(!cur);
  });

  document.getElementById('btnVsCopy')?.addEventListener('click', async () => {
    scene.sfx.click();
    try {
      await navigator.clipboard.writeText(scene.room.code);
      scene.ui.toast('Copied', 1.2);
    } catch {
      // Clipboard API can fail without HTTPS or without user gesture perms.
      // Fall back to a prompt so the user can still copy.
      try { window.prompt('Copy room code:', scene.room.code); } catch { }
      scene.ui.toast('Clipboard blocked — shown in prompt', 2.0);
    }
  });

  document.getElementById('btnVsCopyLink')?.addEventListener('click', async () => {
    scene.sfx.click();
    const link = scene._inviteLinkFor(scene.room.code);
    try {
      await navigator.clipboard.writeText(link);
      scene.ui.toast('Copied link', 1.2);
    } catch {
      try { window.prompt('Copy room link:', link); } catch { }
      scene.ui.toast('Clipboard blocked — shown in prompt', 2.0);
    }
  });

  const loadoutSel = document.getElementById('vsRoomLoadout');
  if (loadoutSel) {
    loadoutSel.addEventListener('change', () => {
      scene.sfx.click();
      scene.net.setLoadout(loadoutSel.value);
    });
  }

  const loadoutCardsEl = document.getElementById('vsRoomLoadoutCards');
  if (loadoutCardsEl) {
    const buttons = [...loadoutCardsEl.querySelectorAll('.loadout-card')];
    const setSelected = (id) => {
      buttons.forEach(b => {
        const sel = b.dataset.loadout === id;
        b.classList.toggle('selected', sel);
        b.setAttribute('aria-pressed', sel ? 'true' : 'false');
      });
    };

    // Initialize ARIA + selection
    setSelected(loadoutSel?.value || '');

    // Keep disabled state in sync (lock is server-authoritative).
    buttons.forEach(btn => {
      if (loadoutLocked && !isHost) btn.setAttribute('disabled', '');
      else btn.removeAttribute('disabled');
    });

    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.loadout;
        if (!id) return;
        scene.sfx.click();
        if (loadoutLocked && !isHost) {
          scene.ui.toast('Loadout is locked by the host.', 1.2);
          return;
        }
        if (loadoutSel) loadoutSel.value = id;
        setSelected(id);

        if (loadoutLocked && isHost) {
          scene.net.setForcedLoadout(id);
        } else {
          scene.net.setLoadout(id);
        }
      });
    });
  }

  if (isHost) {
    document.getElementById('btnVsLoadoutLock')?.addEventListener('click', () => {
      const cur = !!scene.room?.forcedLoadoutId;
      if (cur) {
        scene.sfx.lockOff?.();
        scene.net.setForcedLoadout(null);
        scene.ui.toast('Loadout unlocked', 1.2);
      } else {
        const id = loadoutSel?.value || selectedLoadoutId || 'classic';
        scene.sfx.lockOn?.();
        scene.net.setForcedLoadout(id);
        scene.ui.toast('Loadout locked', 1.2);
      }
    });
  }

  if (isHost) {
    const mapSel = document.getElementById('vsRoomMap');
    const rotSel = document.getElementById('vsRoomRotation');
    const livesSel = document.getElementById('vsRoomLives');
    const hpSel = document.getElementById('vsRoomHp');
    const speedSel = document.getElementById('vsRoomSpeed');
    const selfChk = document.getElementById('vsRoomAllowSelfKill');

    const apply = () => {
      if (!mapSel || !rotSel || !selfChk || !livesSel || !hpSel || !speedSel) return;
      scene.net.setRoomSettings({
        mapId: mapSel.value,
        rotation: rotSel.value,
        lives: parseInt(livesSel.value || '2', 10),
        hp: parseInt(hpSel.value || '3', 10),
        speed: parseInt(speedSel.value || '210', 10),
        allowSelfKill: !!selfChk.checked,
      });
    };

    mapSel?.addEventListener('change', () => { scene.sfx.click(); apply(); });
    rotSel?.addEventListener('change', () => { scene.sfx.click(); apply(); });
    livesSel?.addEventListener('change', () => { scene.sfx.click(); apply(); });
    hpSel?.addEventListener('change', () => { scene.sfx.click(); apply(); });
    speedSel?.addEventListener('change', () => { scene.sfx.click(); apply(); });
    selfChk?.addEventListener('change', () => { scene.sfx.click(); apply(); });
  }
}

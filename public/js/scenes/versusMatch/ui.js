import { ITEM_DEFS } from '/shared/items.js';
import { escapeHtml } from '../../core/html.js';
import { sendNeutralInput } from './net.js';
import { wireFullscreenButton } from '../../core/fullscreen.js';

export function powerHudForTank(scene, t) {
  if (!t) return [];
  const chips = [];

  // Shield: blocks next hit while active (expires by time or when used).
  if ((t.shield || 0) > 0 && (t.shieldT || 0) > 0) {
    const def = ITEM_DEFS.shield;
    chips.push({
      id: 'shield',
      icon: def?.icon || 'S',
      label: 'Shield',
      time: `${Math.max(0, t.shieldT).toFixed(1)}s`,
      col: def?.col || '#8ad2ff',
      desc: def?.desc || 'Blocks the next hit.',
    });
  }

  if ((t.overclockT || 0) > 0) {
    const def = ITEM_DEFS.overclock;
    chips.push({
      id: 'overclock',
      icon: def?.icon || 'O',
      label: 'Overclock',
      time: `${Math.max(0, t.overclockT).toFixed(1)}s`,
      col: def?.col || '#ffd27a',
      desc: def?.desc || 'Faster reload for a short time.',
    });
  }

  if ((t.dashBoostT || 0) > 0) {
    const def = ITEM_DEFS.dash;
    chips.push({
      id: 'dash',
      icon: def?.icon || 'E',
      label: 'Dash+',
      time: `${Math.max(0, t.dashBoostT).toFixed(1)}s`,
      col: def?.col || '#c7b7ff',
      desc: def?.desc || 'Dash recharges faster for a short time.',
    });
  }

  return chips;
}

export function openPauseMenu(scene) {
  if (scene.pauseOpen) return;
  scene.pauseOpen = true;
  scene._sentNeutralOnPause = false;
  sendNeutralInput(scene);

  const youId = scene.net?.clientId;
  const isHost = (youId != null) && (String(youId) === String(scene.p1Id));
  const room = escapeHtml(scene.matchStart?.roomCode || scene.net?.room?.code || '');

  // NOTE: This is a *local* pause/menu. Online matches keep running.
  // Keep it super minimal so it doesn't feel like "menu soup".
  scene.ui.showPanel(`
    <div class="small">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:10px">
        <div>
          <div style="font-size:18px"><b>Menu</b></div>
          <div style="opacity:0.7; font-size:12px">Room <b>${room}</b> · Match continues</div>
        </div>
        <div style="opacity:0.6; font-size:12px">Shift = Dash · Esc = Resume</div>
      </div>

      <div style="margin-top:12px; display:flex; gap:10px; flex-wrap:wrap; justify-content:center">
        <button id="btnVsPauseResume">Resume</button>
        <button id="btnVsPauseLobby">Lobby</button>
        <button id="btnVsPauseFullscreen">Fullscreen</button>
        <button id="btnVsPauseLeave">Leave Room</button>
      </div>

      ${isHost ? `
        <div style="margin-top:12px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.12)">
          <div style="opacity:0.7; font-size:12px; margin-bottom:6px">Host controls</div>
          <div style="display:flex; justify-content:center">
            <button id="btnVsPauseEnd">End match</button>
          </div>
        </div>
      ` : ''}
    </div>
  `);

  document.getElementById('btnVsPauseResume')?.addEventListener('click', () => {
    scene.sfx.click();
    closePauseMenu(scene);
  });
  document.getElementById('btnVsPauseLobby')?.addEventListener('click', () => {
    scene.sfx.click();
    closePauseMenu(scene);
    scene.sceneManager.go('versusLobby');
  });

  document.getElementById('btnVsPauseEnd')?.addEventListener('click', () => {
    scene.sfx.click();
    scene.net.abortMatch();
    closePauseMenu(scene);
    scene.sceneManager.go('versusLobby');
  });
  document.getElementById('btnVsPauseLeave')?.addEventListener('click', () => {
    scene.sfx.click();
    scene.net.leaveRoom();
    scene.sceneManager.go('versusLobby');
  });

  wireFullscreenButton(document.getElementById('btnVsPauseFullscreen'), { ui: scene.ui, sfx: scene.sfx });
}

export function closePauseMenu(scene) {
  scene.pauseOpen = false;
  scene._sentNeutralOnPause = false;
  if (!scene.outcome) scene.ui.hidePanel();
}

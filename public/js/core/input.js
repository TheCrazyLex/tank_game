export class InputManager {
  constructor(canvas, { onUserGesture } = {}) {
    this.canvas = canvas;
    this.onUserGesture = onUserGesture || (() => {});

    this.keysDown = new Set();
    this.keysPressed = new Set();

    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.mouseMiddle = false;
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;
    this.mouseMiddlePressed = false;

    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      const key = (e.key || '').toLowerCase();
      if (!key) return;
      if (!this.keysDown.has(key)) {
        this.keysPressed.add(key);
      }
      this.keysDown.add(key);

      // Avoid scrolling the page with space/arrows in some browsers
      if (key === ' ' || key === 'arrowup' || key === 'arrowdown' || key === 'arrowleft' || key === 'arrowright') {
        e.preventDefault();
      }
    }, { passive: false });

    window.addEventListener('keyup', (e) => {
      const key = (e.key || '').toLowerCase();
      if (!key) return;
      this.keysDown.delete(key);
    });

    const updateMouse = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseX = e.clientX - rect.left;
      this.mouseY = e.clientY - rect.top;
    };

    window.addEventListener('mousemove', updateMouse);

    window.addEventListener('mousedown', (e) => {
      this.onUserGesture();
      updateMouse(e);
      if (e.button === 0) {
        if (!this.mouseLeft) this.mouseLeftPressed = true;
        this.mouseLeft = true;
      }
      if (e.button === 2) {
        if (!this.mouseRight) this.mouseRightPressed = true;
        this.mouseRight = true;
      }
      if (e.button === 1) {
        if (!this.mouseMiddle) this.mouseMiddlePressed = true;
        this.mouseMiddle = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      updateMouse(e);
      if (e.button === 0) this.mouseLeft = false;
      if (e.button === 2) this.mouseRight = false;
      if (e.button === 1) this.mouseMiddle = false;
    });

    window.addEventListener('contextmenu', (e) => {
      // Right click is a gameplay input, so disable menu.
      e.preventDefault();
    });

    // If the tab loses focus, drop held inputs.
    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.keysPressed.clear();
      this.mouseLeft = false;
      this.mouseRight = false;
      this.mouseMiddle = false;
      this.mouseLeftPressed = false;
      this.mouseRightPressed = false;
      this.mouseMiddlePressed = false;
    });
  }

  isDown(key) {
    return this.keysDown.has(String(key).toLowerCase());
  }

  // Aliases for alternate call sites.
  isKeyDown(key) {
    return this.isDown(key);
  }

  wasPressed(key) {
    return this.keysPressed.has(String(key).toLowerCase());
  }

  wasKeyPressed(key) {
    return this.wasPressed(key);
  }

  endFixedUpdate() {
    this.keysPressed.clear();
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;
    this.mouseMiddlePressed = false;
  }
}

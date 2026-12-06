/**
 * Safety & Popup Guards, InputManager & GameConsole Capture Hooks
 */

// Block unwanted popup windows and blob navigation
const origWindowOpen = window.open;
window.open = function (url, ...args) {
  if (typeof url === 'string' && url.startsWith('blob:')) {
    return null;
  }
  return origWindowOpen.call(this, url, ...args);
};

if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype) {
  const origToBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
    if (typeof callback === 'function') {
      const wrapped = function (blob) {
        callback(blob);
      };
      return origToBlob.call(this, wrapped, ...args);
    }
    return origToBlob.call(this, callback, ...args);
  };
}

// Strict identification of Suroi's genuine InputManager instance
export function isRealInputManager(inst) {
  if (!inst || typeof inst !== 'object') return false;
  // Strictly reject WebGL contexts, PIXI renderers, DOM elements, and canvases
  if (inst.gl || inst._renderer || inst.canvas || inst.webGLVersion || inst.tagName || inst.nodeType) {
    return false;
  }
  // Positively identify genuine Suroi InputManager
  return (
    typeof inst.handleInputEvent === 'function' ||
    ('gameMousePosition' in inst && 'shootOnReleaseAngle' in inst) ||
    (inst.binds && inst.actions && inst.movement)
  );
}

// Capture Suroi InputManager instance for zero-latency auto-movement
export let suroiInputManager = (typeof window !== 'undefined' && isRealInputManager(window.__SUROI_INPUT_MANAGER__))
  ? window.__SUROI_INPUT_MANAGER__
  : null;

export function captureInputManager(inst) {
  if (isRealInputManager(inst)) {
    suroiInputManager = inst;
    if (typeof window !== 'undefined') {
      window.__SUROI_INPUT_MANAGER__ = inst;
      window.InputManager = inst;
    }
  }
}

export function getInputManager() {
  if (suroiInputManager && isRealInputManager(suroiInputManager)) {
    return suroiInputManager;
  }
  const winIm = (typeof window !== 'undefined' && (window.__SUROI_INPUT_MANAGER__ || window.InputManager)) || null;
  if (winIm && isRealInputManager(winIm)) {
    suroiInputManager = winIm;
    return winIm;
  }
  return null;
}

// Intercept InputManager instantiation via handleInputEvent.bind(this) without Object.prototype pollution
try {
  const origBind = Function.prototype.bind;
  Function.prototype.bind = function (thisArg, ...args) {
    if (thisArg && isRealInputManager(thisArg)) {
      captureInputManager(thisArg);
    }
    return origBind.apply(this, [thisArg, ...args]);
  };
} catch (_) {}

// Hook GameConsole capture
let origGameConsole = window.GameConsole;
Object.defineProperty(window, 'GameConsole', {
  set(gc) {
    origGameConsole = gc;
    window.__SUROI_GAMECONSOLE__ = gc;
  },
  get() {
    return origGameConsole;
  },
  configurable: true
});

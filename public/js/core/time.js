export const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

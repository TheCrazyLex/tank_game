// Global type declarations for TypeScript checkJs mode
// This file reduces noise without modifying source code

// Custom window properties used by the app
interface Window {
  TANK_GAME_APP?: unknown;
  RR_APP?: unknown;
  TANK_GAME_SERVER_ORIGIN?: string;
  RR_SERVER_ORIGIN?: string;
  webkitAudioContext?: typeof AudioContext;
}

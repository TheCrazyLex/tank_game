// Shared item definitions used by server and client.

export const ITEM_DEFS = {
  repair: {
    id: 'repair',
    name: 'Repair Kit',
    desc: 'Restore to full HP.',
    icon: '+',
    col: '#6df0a8',
    kind: 'instant',
  },

  shield: {
    id: 'shield',
    name: 'Aegis Shield',
    desc: 'Blocks the next hit (briefly).',
    icon: 'S',
    col: '#8ad2ff',
    kind: 'buff',
    duration: 12.0,
  },

  overclock: {
    id: 'overclock',
    name: 'Overclock',
    desc: 'Faster reload for a short time.',
    icon: 'O',
    col: '#ffd27a',
    kind: 'buff',
    duration: 6.0,
  },

  dash: {
    id: 'dash',
    name: 'Dash Capacitor',
    desc: 'Massively faster dash recharge + longer dash (more i-frames).',
    icon: 'E',
    col: '#c7b7ff',
    kind: 'buff',
    duration: 10.0,
  },

  speed: {
    id: 'speed',
    name: 'Nitro Boost',
    desc: 'Move faster for a short time.',
    icon: 'N',
    col: '#ffff66',
    kind: 'buff',
    duration: 8.0,
    multiplier: 1.3,
  },
};

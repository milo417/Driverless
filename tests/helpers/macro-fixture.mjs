export function macroFixture() {
  const label = text => ({ zh: text, en: text });
  return {
    adapterId: 'fixture',
    model: 'Synthetic macro mouse',
    protocolVersion: 'fixture',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    macros: {
      slots: [
        {
          id: 1,
          byteLength: 12,
          editable: true,
          references: 2,
          events: [
            { type: 'key', usage: 4, pressed: true },
            { type: 'delay', milliseconds: 100 },
            { type: 'key', usage: 4, pressed: false },
            { type: 'modifier', mask: 1, pressed: true },
            { type: 'mouse', buttons: 0 },
            { type: 'wheel', delta: -1 }
          ]
        },
        { id: 2, byteLength: 0, editable: true, references: 0, events: [] },
        { id: 3, byteLength: 30, editable: false }
      ],
      maxBytes: 4090,
      maxEvents: 2045,
      keyboardUsages: [
        { usage: 4, label: label('A') },
        { usage: 6, label: label('C') }
      ],
      modifierMasks: [1, 2, 4, 8, 16, 32, 64, 128],
      mouseButtons: [0, 1, 2, 4, 8, 16],
      delay: { min: 0, max: 4294967295 },
      repeat: { min: 1, max: 255 },
      storageCost: {
        key: 2,
        modifier: 2,
        mouse: 2,
        wheel: 2,
        delay: [
          { max: 255, bytes: 2 },
          { max: 65535, bytes: 3 },
          { max: 16777215, bytes: 4 },
          { max: 4294967295, bytes: 5 }
        ]
      }
    },
    buttonActions: {
      actions: [
        { id: 'mouse.left', label: label('Left click'), category: 'mouse' },
        { id: 'macro.binding', label: label('Macro'), category: 'macro' }
      ],
      macro: { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] },
      buttons: [
        { id: 1, current: 'mouse.left', options: ['mouse.left'] },
        {
          id: 4,
          current: 'macro.binding',
          macro: { slot: 1, mode: 'repeat', repeat: 3 },
          options: ['mouse.left', 'macro.binding']
        }
      ]
    }
  };
}

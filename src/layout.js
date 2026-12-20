// The MK1300 V2's key layout: a full-size ANSI board, 104 keys, in key units (1 = one key).
// Written for ICTUS from the standard full-size layout. When the design mockup was built
// (2026-12-19) all 104 positions were checked against the vendor app's device file; no vendor
// data is copied here.
// Each key: legend, alt (second legend, if any), KeyboardEvent.code (null for Fn, which the PC never sees), x, y, w, h, and
// index, the keyboard's own key number: grid position, row × 21 + column, as in the vendor device
// file (matched row by row 2026-12-19; per-key colours are addressed by it).
(function () {
  'use strict';

  // A run of keys laid side by side from x. Each item: [legend, code, width = 1, height = 1].
  function run(x, y, items) {
    const keys = [];
    for (const [label, code, w = 1, h = 1] of items) {
      keys.push({ label, code, x, y, w, h });
      x += w;
    }
    return keys;
  }

  const fRow = (n) => [`F${n}`, `F${n}`];
  const letters = (s) => [...s].map((c) => [c, `Key${c}`]);
  const digits = '1234567890'.split('').map((d) => [d, `Digit${d}`]);

  const keys = [
    // function row
    ...run(0, 0, [['Esc', 'Escape']]),
    ...run(2, 0, [1, 2, 3, 4].map(fRow)),
    ...run(6.5, 0, [5, 6, 7, 8].map(fRow)),
    ...run(11, 0, [9, 10, 11, 12].map(fRow)),
    ...run(15.5, 0, [['PrtSc', 'PrintScreen'], ['ScrLk', 'ScrollLock'], ['Pause', 'Pause']]),

    // number row
    ...run(0, 1.25, [['`', 'Backquote'], ...digits, ['-', 'Minus'], ['=', 'Equal'], ['Backspace', 'Backspace', 2]]),
    ...run(15.5, 1.25, [['Ins', 'Insert'], ['Home', 'Home'], ['PgUp', 'PageUp']]),
    ...run(19, 1.25, [['Num', 'NumLock'], ['/', 'NumpadDivide'], ['*', 'NumpadMultiply'], ['-', 'NumpadSubtract']]),

    // top letter row
    ...run(0, 2.25, [['Tab', 'Tab', 1.5], ...letters('QWERTYUIOP'), ['[', 'BracketLeft'], [']', 'BracketRight'], ['\\', 'Backslash', 1.5]]),
    ...run(15.5, 2.25, [['Del', 'Delete'], ['End', 'End'], ['PgDn', 'PageDown']]),
    ...run(19, 2.25, [['7', 'Numpad7'], ['8', 'Numpad8'], ['9', 'Numpad9'], ['+', 'NumpadAdd', 1, 2]]),

    // home row
    ...run(0, 3.25, [['Caps', 'CapsLock', 1.75], ...letters('ASDFGHJKL'), [';', 'Semicolon'], ["'", 'Quote'], ['Enter', 'Enter', 2.25]]),
    ...run(19, 3.25, [['4', 'Numpad4'], ['5', 'Numpad5'], ['6', 'Numpad6']]),

    // bottom letter row
    ...run(0, 4.25, [['Shift', 'ShiftLeft', 2.25], ...letters('ZXCVBNM'), [',', 'Comma'], ['.', 'Period'], ['/', 'Slash'], ['Shift', 'ShiftRight', 2.75]]),
    ...run(16.5, 4.25, [['↑', 'ArrowUp']]),
    ...run(19, 4.25, [['1', 'Numpad1'], ['2', 'Numpad2'], ['3', 'Numpad3'], ['Enter', 'NumpadEnter', 1, 2]]),

    // space row: the MK1300 V2 has a 1.5-wide right Alt, Fn, Menu and a 1.5-wide right Ctrl
    ...run(0, 5.25, [['Ctrl', 'ControlLeft', 1.25], ['Win', 'MetaLeft', 1.25], ['Alt', 'AltLeft', 1.25], ['', 'Space', 6.25],
      ['Alt', 'AltRight', 1.5], ['Fn', null], ['Menu', 'ContextMenu'], ['Ctrl', 'ControlRight', 1.5]]),
    ...run(15.5, 5.25, [['←', 'ArrowLeft'], ['↓', 'ArrowDown'], ['→', 'ArrowRight']]),
    ...run(19, 5.25, [['0', 'Numpad0', 2], ['.', 'NumpadDecimal']]),
  ];

  // Grid numbers in the order the keys are listed above.
  const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const GRID = [
    ...span(0, 15), ...span(21, 41), ...span(42, 62),
    ...span(63, 74), 76, 80, 81, 82,
    84, ...span(86, 95), 97, 99, ...span(101, 104),
    105, 106, 107, 111, ...span(115, 121), 123, 124,
  ];
  keys.forEach((k, i) => { k.index = GRID[i]; });

  // Second legends, as on standard ANSI keycaps: the shifted symbol of the number and punctuation
  // keys, and the navigation key under each number of the numpad.
  const ALT = {
    Backquote: '~', Digit1: '!', Digit2: '@', Digit3: '#', Digit4: '$', Digit5: '%', Digit6: '^',
    Digit7: '&', Digit8: '*', Digit9: '(', Digit0: ')', Minus: '_', Equal: '+', BracketLeft: '{',
    BracketRight: '}', Backslash: '|', Semicolon: ':', Quote: '"', Comma: '<', Period: '>', Slash: '?',
    Numpad7: 'Home', Numpad8: '↑', Numpad9: 'PgUp', Numpad4: '←', Numpad6: '→', Numpad1: 'End',
    Numpad2: '↓', Numpad3: 'PgDn', Numpad0: 'Ins', NumpadDecimal: 'Del',
  };
  for (const k of keys) if (ALT[k.code]) k.alt = ALT[k.code];

  const layout = { name: 'MK1300 V2', width: 23, height: 6.25, keys };

  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  (ns.layouts = ns.layouts || {}).mk1300v2 = layout;
  if (typeof module !== 'undefined') module.exports = layout;
})();

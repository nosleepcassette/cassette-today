// Reload after editing. Settings chosen on the deck take precedence.
// theme: mono / amber / green / trans / lesbian
// effects: 0 clean, 1 subtle, 2 CRT, 3 VHS, 4 chaos
// type: plex / vga / vt323
window.NSC = {
  theme: 'amber', effects: 3, type: 'vga',
  keys: {theme:'t', effects:'e', type:'f', tapes:'v', rack:'m'},
  // Set to false to remove automatic tracking glitches. Manual changes still trigger a splice.
  drift: true,
  intervalSeconds: 11,
  reels: true,
  mushrooms: true
};

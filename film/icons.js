// Keep the landscape demo's original line art (49263d9) with the film.
const symbols = {
  mountain: '<path d="m2 19 8-14 5 8 2-4 5 10Z"/><path d="m7 10 3 2 2-2"/>',
  waves:
    '<path d="M2 6q2.5-2.8 5 0t5 0 5 0 5 0M2 12q2.5-2.8 5 0t5 0 5 0 5 0M2 18q2.5-2.8 5 0t5 0 5 0 5 0"/>',
  dune: '<circle cx="7" cy="7" r="2.8"/><path d="M2 18c7 0 9-8 15-8 2 0 4 1 5 2M11 15c4 0 5 4 11 4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0Z"/>',
  folders: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  heart: '<path d="M12 21S2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-10 13-10 13Z"/>',
  share:
    '<path d="M8 8H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-2M12 14V2m-4 4 4-4 4 4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
export const icon = (key) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  symbols[key] +
  '</svg>';

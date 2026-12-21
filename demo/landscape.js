// Original illustrations shared by the album and the synthetic UI tests.
export function landscape(url) {
  const pid = Number(url.match(/\/(?:avatar|thumb|full)\/(\d+)/)?.[1] ?? 0);
  const k = pid % 16;
  const palettes = [
    '514399 9c94ee ffb9b3 534883 202158',
    '16a7cc 96edd9 fff5b9 578475 0c4755',
    '183778 4277af fed0c3 2a417d 0a204c',
    '97bad6 e3eff6 fceacb 91abc5 325474',
    'd5466f fb987e ffe2b5 9f4165 390c3d',
    '246b89 a2e3c9 ffda9f 456e74 0c2a49',
    '482b88 bf80bc ffdc7e 602e77 270d4c',
    '0d8fac 60d5d4 ffe4b0 007395 09365c',
    '050c2c 6269b8 eebfd1 283261 111a41',
    '59bbaa cef0ae fff3b0 528e79 0d4346',
    'd06883 fba589 f8ebc6 7c4a89 352e5d',
    '5899d5 9fd0ef fff3d2 83a551 35663c',
    '7473c6 adbcec fae2d9 6055a1 362857',
    '37667f a3c4cc ffeada 668497 163148',
    '5399bf e1e3c2 ffc474 9c774b 393948',
    '271958 944586 fca694 4a235c 171030',
  ];
  const [sky, mid, low, ridge, front] = palettes[k].split(' ').map((c) => '#' + c);
  let seed = pid + 11;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const x = 135 + Math.round(rand() * 430),
    y = 200 + Math.round(rand() * 190);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="960" viewBox="0 0 720 960"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset=".39" stop-color="${mid}"/><stop offset=".6" stop-color="${low}"/><stop offset="1" stop-color="${ridge}"/></linearGradient><linearGradient id="w" x2="0" y2="1"><stop stop-color="${mid}"/><stop offset="1" stop-color="${front}"/></linearGradient></defs><rect width="720" height="960" fill="url(#s)"/>`;
  if (/avatar/.test(url))
    return (
      svg +
      `<circle cx="360" cy="403" r="128" fill="#fffc"/><ellipse cx="360" cy="750" rx="246" ry="191" fill="#fffc"/></svg>`
    );
  if (k % 3 === 2)
    for (let i = 0; i < 70; i++)
      svg += `<circle cx="${Math.floor(rand() * 720)}" cy="${Math.floor(rand() * 310)}" r="${(i % 3) + 0.6}" fill="#fffa"/>`;
  svg += `<circle cx="${x}" cy="${y}" r="${50 + Math.round(rand() * 80)}" fill="#fffade"/>`;
  for (let i = 0; i < 9; i++)
    svg += `<ellipse cx="${Math.floor(rand() * 720)}" cy="${Math.floor(rand() * 440)}" rx="${Math.round(rand() * 150) + 24}" ry="${Math.round(rand() * 8) + 1}" fill="#ffffff38"/>`;
  for (let j = 0; j < 5; j++) {
    const h = 385 + j * 55 + rand() * 125;
    let d = 'M-10 960';
    for (let i = -1; i < 30; i++) {
      d +=
        ' L' +
        i * 28 +
        ' ' +
        Math.round(
          h + 55 * Math.sin(i * 0.22 + (seed % 7) + j * 2) + rand() * 25 + 35 * Math.sin(i * 0.44 + j)
        );
    }
    svg += `<path d="${d} L780 960Z" opacity="${0.3 + j * 0.14}" fill="${j > 2 ? front : ridge}"/>`;
  }
  if (k % 3 !== 0) {
    svg += '<rect y="664" width="720" height="300" fill="url(#w)"/>';
    for (let i = 0; i < 65; i++)
      svg += `<path d="M${Math.floor(i % 2 ? rand() * 720 : x + rand() * 115 - 63)} ${665 + Math.floor(i * 4)}h${Math.floor(rand() * 85) + 4}" stroke="${i % 2 ? '#fffe' : '#ffebc0'}" stroke-width="${(i % 4) + 1}" opacity="${i % 2 ? 0.22 : 0.71}"/>`;
    const b = 230 + k * 12;
    svg += `<g transform="translate(${b} 755)"><path d="M-42 0h88l-14 11h-56z" fill="${front}"/><path d="M0 -7v-99L-35 -7Z M6 -88v81h32Z" fill="#fff6e5"/></g>`;
  } else {
    for (let i = 0; i < 22; i++)
      svg += `<path d="M0 0l20-96 20 96Z" fill="${front}" transform="translate(${Math.floor(rand() * 720)} ${810 + Math.floor(rand() * 120)}) scale(${(rand() * 2 + 0.4).toFixed(2)})"/>`;
  }
  for (let i = 0; i < 4; i++)
    svg += `<path d="M${Math.floor(rand() * 560 + 50)} ${Math.floor(240 + rand() * 220)}q9 -2 16 7q3 -9 15 -13" fill="none" stroke="${front}" opacity=".78" stroke-width="3" stroke-linecap="round"/>`;
  return svg + '</svg>';
}

// desktop/lib/icon.cjs — draws Fast Stop's green dot icon in memory (no asset files).
const { nativeImage } = require('electron');

function dot(size) {
  const buf = Buffer.alloc(size * size * 4); // BGRA
  const c = (size - 1) / 2;
  const r = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x - c, y - c) <= r) {
        const i = (y * size + x) * 4;
        buf[i] = 0x99; // B  (#34d399)
        buf[i + 1] = 0xd3; // G
        buf[i + 2] = 0x34; // R
        buf[i + 3] = 0xff; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

module.exports = { trayIcon: () => dot(16), appIcon: () => dot(64) };

/** 24-bit bottom-up BMP from top-down RGBA pixels (alpha dropped: strip tiles are opaque). */
export function rgbaToBmp(rgba: Uint8Array, width: number, height: number): Buffer {
  const row = (width * 3 + 3) & ~3;
  const size = 54 + row * height;
  const out = Buffer.alloc(size);
  out.write('BM', 0, 'latin1');
  out.writeUInt32LE(size, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const dst = 54 + (height - 1 - y) * row;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      out[dst + x * 3] = rgba[s + 2]!;
      out[dst + x * 3 + 1] = rgba[s + 1]!;
      out[dst + x * 3 + 2] = rgba[s]!;
    }
  }
  return out;
}

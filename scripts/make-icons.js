// Renders the VaultEar logo to PNG app icons with no image dependencies.
// Run after changing the logo: node scripts/make-icons.js
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x0d, 0x0f, 0x12];
const ACCENT = [0x4f, 0xd1, 0xa5];

// Shapes in the same 64x64 space as static/icon.svg.
const inRoundRect = (x, y, rx, ry, w, h, r) => {
	const cx = Math.max(rx + r, Math.min(x, rx + w - r));
	const cy = Math.max(ry + r, Math.min(y, ry + h - r));
	return Math.hypot(x - cx, y - cy) <= r && x >= rx && x <= rx + w && y >= ry && y <= ry + h;
};
const distSeg = (x, y, ax, ay, bx, by) => {
	const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
	return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
};
function shackle(x, y) {
	// Upper half-circle centre (32,22) radius 12, then a leg down the right side to y=30.
	const dx = x - 32, dy = y - 22;
	const arc = dy <= 0 ? Math.abs(Math.hypot(dx, dy) - 12) : Math.min(Math.hypot(x - 20, y - 22), Math.hypot(x - 44, y - 22));
	return Math.min(arc, distSeg(x, y, 44, 22, 44, 30)) <= 2.5;
}

/** Colour at a point of the logo, or null for transparent. */
function logo(x, y, rounded) {
	if (rounded ? !inRoundRect(x, y, 0, 0, 64, 64, 14) : x < 0 || y < 0 || x > 64 || y > 64) return null;
	if (Math.hypot(x - 32, y - 40) <= 4) return BG;
	if (inRoundRect(x, y, 14, 28, 36, 24, 6)) return ACCENT;
	if (shackle(x, y)) return ACCENT;
	return BG;
}

/** scale < 1 shrinks the artwork inside a full-bleed background (Android maskable safe zone). */
function render(size, { rounded = false, scale = 1 } = {}) {
	const px = Buffer.alloc(size * size * 4);
	const SS = 4;
	for (let j = 0; j < size; j++) {
		for (let i = 0; i < size; i++) {
			let r = 0, g = 0, b = 0, a = 0;
			for (let sy = 0; sy < SS; sy++) {
				for (let sx = 0; sx < SS; sx++) {
					let x = ((i + (sx + 0.5) / SS) / size) * 64;
					let y = ((j + (sy + 0.5) / SS) / size) * 64;
					x = 32 + (x - 32) / scale;
					y = 32 + (y - 32) / scale;
					const inside = x >= 0 && y >= 0 && x <= 64 && y <= 64;
					const c = inside ? logo(x, y, rounded) : scale < 1 ? BG : null;
					if (c) {
						r += c[0]; g += c[1]; b += c[2]; a += 255;
					}
				}
			}
			const n = SS * SS, o = (j * size + i) * 4, cov = a / 255;
			px[o] = cov ? r / cov : 0;
			px[o + 1] = cov ? g / cov : 0;
			px[o + 2] = cov ? b / cov : 0;
			px[o + 3] = a / n;
		}
	}
	return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c;
});
const crc32 = (buf) => {
	let c = -1;
	for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
	return (c ^ -1) >>> 0;
};
function chunk(type, data) {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const td = Buffer.concat([Buffer.from(type), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(td));
	return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(size, 0);
	ihdr.writeUInt32BE(size, 4);
	ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
	const raw = Buffer.alloc((size * 4 + 1) * size);
	for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		chunk('IDAT', deflateSync(raw, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const out = [
	['static/icon-192.png', render(192, { rounded: true })],
	['static/icon-512.png', render(512, { rounded: true })],
	['static/icon-maskable-512.png', render(512, { scale: 0.72 })],
	['static/apple-touch-icon.png', render(180)] // iOS rounds the corners itself
];
for (const [file, buf] of out) {
	writeFileSync(file, buf);
	console.log(`${file}  ${buf.length} bytes`);
}

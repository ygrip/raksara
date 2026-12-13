import * as T from 'three';

const { sin, cos, PI: pi } = Math;

type Point = [number, number, number];
export type Feather = {
	base: Point;
	bend: Point;
	tip: Point;
	normal: Point;
	width: number;
	color: number;
	soft?: boolean;
	rootTint?: T.Color;
	barred?: boolean;
	tipColor?: number;
};

// A single mipmapped texture supplies the fine barbs. At launcher size the
// grain averages out instead of flickering as Aksa turns.
export function plumageMaterial() {
	const canvas = document.createElement('canvas');
	canvas.width = 64;
	canvas.height = 128;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#eeeeee';
	ctx.fillRect(0, 0, 64, 128);
	for (const side of [-1, 1]) {
		for (let i = -6; i < 32; i++) {
			const y = i * 4 + side * Math.sin(i * 1.3);
			const sweep = 9 + 11 * Math.sin(i * 0.084);
			ctx.beginPath();
			ctx.moveTo(32, y);
			ctx.quadraticCurveTo(32 + side * 15.5, y + sweep * 0.3, 32 + side * 33, y + sweep);
			ctx.strokeStyle = 'rgba(20,20,20,.24)';
			ctx.lineWidth = 1;
			ctx.stroke();
		}
	}
	const map = new T.CanvasTexture(canvas);
	map.colorSpace = T.SRGBColorSpace;
	return new T.MeshStandardMaterial({ map, vertexColors: true, side: T.DoubleSide, roughness: 0.58, metalness: 0.09 });
}

// Pack all feathers that move together into a single indexed mesh. Each has
// its own curved shaft, cambered vanes, off-centre ridge and split outer edge.
export function plumage(parent: T.Object3D, material: T.Material, feathers: Feather[]) {
	const points: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
	const lanes = [-1, -0.78, -0.38, 0, 0.38, 0.78, 1];
	const buff = new T.Color(0xf3cc8b);
	const gilt = new T.Color(0xffce77);
	const tangent = new T.Vector3(), across = new T.Vector3(), outward = new T.Vector3();
	const center = new T.Vector3(), vertex = new T.Vector3(), paint = new T.Color();
	const v0 = new T.Vector3(), v1 = new T.Vector3(), v2 = new T.Vector3();
	const normal = new T.Vector3(), base = new T.Color(), tipColor = new T.Color();
	const shaft = new T.QuadraticBezierCurve3(v0, v1, v2);
	for (const [index, feather] of feathers.entries()) {
		v0.set(...feather.base);
		v1.set(...feather.bend);
		v2.set(...feather.tip);
		normal.set(...feather.normal);
		base.set(feather.color);
		tipColor.set(feather.tipColor ?? feather.color);
		let rows = 12;
		if (feather.soft) rows = 7;
		const split = Math.min(rows - 2, 6 + index % 4);
		for (let row = 0; row <= rows; row++) {
			const t = row / rows;
			let relief = 1;
			if (feather.rootTint) relief = T.MathUtils.smoothstep(t, 0.09, 0.94);
			shaft.getPoint(t, center);
			shaft.getTangent(t, tangent);
			across.crossVectors(normal, tangent).normalize();
			outward.crossVectors(tangent, across);
			let profile = Math.sqrt(1 - t * t) * (1 - 0.44 * t ** 3);
			if (feather.soft) profile = Math.sqrt(1 - t ** 3) * (0.62 + 0.48 * Math.sin(Math.PI * t));
			const radius = feather.width * 0.5 * Math.max(0.012, profile);
			for (const [column, u] of lanes.entries()) {
				const edge = Math.abs(u);
				let span = u * (1 + 0.1 * u);
				if (!feather.soft && ((row === split && u > 0) || (row === split + 3 && u < 0))) {
					span *= 1 - 0.24 * edge ** 5;
				}
				vertex.copy(center).addScaledVector(across, span * radius);
				vertex.addScaledVector(outward, relief * radius * (0.235 * (1 - u * u) + 0.055 * (1 - edge) ** 12));
				points.push(vertex.x, vertex.y, vertex.z);
				uv.push(0.5 + u * 0.5, 1 - t);
				paint.copy(base).lerp(tipColor, t * t * (3 - 2 * t));
				const sweep = t - 0.1 * edge + 0.022 * Math.sin(index * 2.1);
				if (feather.barred) {
					const bar = Math.cos(29 * sweep);
					paint.multiplyScalar(1 - 0.62 * Math.max(0, bar));
					paint.lerp(buff, 0.24 * Math.max(0, -bar) ** 3);
				} else {
					const fleck = Math.max(0, 1 - 13 * Math.abs(t + 0.13 * edge - 0.82));
					paint.lerp(buff, 0.46 * fleck * (1 - edge));
				}
				paint.multiplyScalar((0.46 + 0.81 * Math.sin(t * 2.5)) * (1 - 0.52 * edge ** 3));
				if (u === 0) paint.lerp(gilt, 0.22 * Math.sin(t * Math.PI));
				if (edge === 1) paint.lerp(gilt, 0.24 * t ** 2);
				if (feather.rootTint) paint.lerp(feather.rootTint, 1 - relief);
				colors.push(paint.r, paint.g, paint.b);
				if (!row || !column) continue;
				const end = points.length / 3 - 1;
				const above = end - lanes.length;
				indices.push(above - 1, end - 1, above, above, end - 1, end);
			}
		}
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
	geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
	geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	parent.add(new T.Mesh(geometry, material));
}

function breastDepth(px: number, py: number) {
	return Math.max(
		0.19 + 0.647 * Math.sqrt(Math.max(0.02, 1 - (px / 0.824) ** 2 - ((py + 0.47) / 0.925) ** 2)),
		0.776 * Math.sqrt(Math.max(0, 1 - (px / 0.91) ** 2 - ((py + 0.37) / 1.08) ** 2))
	);
}

export function breast(body: T.Group, vanes: T.Material) {
	const chest: Feather[] = [];
	for (let row = 0; row < 6; row++) {
		for (let i = -5; i <= 5; i++) {
			const x = (i + 0.35 * (row % 2)) * (0.148 - 0.0019 * row * row);
			const y = -0.18 - row * 0.173 + 0.19 * Math.abs(x);
			const end = y - 0.364 - 0.034 * cos(3 * i + row);
			chest.push({
				base: [x, y, breastDepth(x, y) - 0.06],
				bend: [x, y - 0.2, breastDepth(x, y - 0.2) + 0.048],
				tip: [x * 0.9, end, breastDepth(x * 0.9, end) + 0.032],
				normal: [x, y + 0.4, 1], width: 0.209, soft: true,
				color: 0x4e2d26, tipColor: [0x915335, 0x724030, 0xb07546][Math.abs(i + row) % 3]
			});
		}
	}
	plumage(body, vanes, chest);
}

// Measure the sweep from the face (+Z), not the top of the skull.
// Each lane crosses the crown or temple, then turns down into the nape.
export function headPlumage(parent: T.Group, vanes: T.Material, radii: number[]) {
	const [rx, ry, rz] = radii;
	const down: Feather[] = [];
	const lapis = new T.Color(0x12384e);
	function direction(t: number, lane: number): Point {
		return [sin(lane) * sin(t), cos(lane) * sin(t), cos(t)];
	}
	function point(t: number, lane: number, size: number): Point {
		const [x, y, z] = direction(t, lane);
		return [rx * x * size, ry * y * size, rz * z * size];
	}
	for (let row = 0; row < 5; row++) {
		for (let i = -10; i <= 10; i++) {
			const lane = (i + 0.45 * (row % 2)) * 0.215;
			const start = 0.59 + 0.32 * row + 0.31 * Math.abs(sin(lane)) + 0.034 * sin(i * 4);
			const end = start + 0.62 + 0.042 * cos(i * 3.7 + row);
			const sweep = 0.16 * sin(lane);
			const mid = (start + end) / 2;
			let tipColor = 0x385466;
			if (row >= 3 || Math.abs(lane) > 1.4) tipColor = 0x624434;
			const lift = T.MathUtils.smoothstep(row, 0, 2);
			const plume: Feather = {
				base: point(start, lane, 0.974),
				bend: point(mid, lane + sweep / 2, 1.101 + 0.049 * lift),
				tip: point(end, lane + sweep, 1.046 + 0.033 * lift),
				normal: direction(mid, lane + sweep / 2),
				width: 0.31 * sin(mid) + 0.035, soft: true,
				color: [0x223648, 0x293d4a, 0x1a3041][(i + 12 + row) % 3], tipColor
			};
			if (row === 0) plume.rootTint = lapis;
			down.push(plume);
		}
	}
	// Over the occiput the lanes turn down, rather than converging on
	// a single point behind the crest.
	for (let row = 0; row < 4; row++) {
		for (let i = -4; i <= 4; i++) {
			const a = i * 0.192 + 0.085 * (row % 2);
			const start = 0.65 - 0.27 * row;
			const end = start - 0.62 + 0.03 * sin(i * 3.1 + row);
			function nape(t: number, size: number): Point {
				return [rx * sin(a) * cos(t) * size, ry * sin(t) * size, -rz * cos(a) * cos(t) * size];
			}
			down.push({
				base: nape(start, 0.971), bend: nape((start + end) / 2, 1.142), tip: nape(end, 1.063),
				normal: [sin(a), sin(start - 0.31), -cos(a)], width: 0.302, soft: true,
				color: 0x233745, tipColor: [0x354f5f, 0x38414a, 0x594236, 0x65422e][row]
			});
		}
	}
	plumage(parent, vanes, down);
}

export function contourDown(parent: T.Group, vanes: T.Material, radii: number[], center: number) {
	const [rx, ry, rz] = radii;
	const down: Feather[] = [];
	const rows = [0.68, 1.06, 1.43, 1.81, 2.17];
	for (const [row, latitude] of rows.entries()) {
		const count = Math.round(10 + 17 * sin(latitude));
		for (let i = 0; i < count; i++) {
			const a = (i + (row % 2) * 0.5) * 2 * pi / count;
			const front = cos(a);
			if (front > 0.54) continue;
			const end = latitude + 0.66 + 0.064 * sin(i * 4.3 + row);
			const middle = (latitude + end) / 2;
			const sweep = 0.19 * sin(a) + 0.035 * cos(i * 4.2);
			function point(t: number, angle: number, size: number): [number, number, number] {
				return [rx * sin(t) * sin(angle) * size, center + ry * cos(t) * size, rz * sin(t) * cos(angle) * size];
			}
			const color = [0x603b2b, 0x854c30, 0x58372a][(i + row) % 3];
			const tipColor = 0x382429;
			down.push({
				base: point(latitude, a, 0.968),
				bend: point(middle, a + sweep * 0.5, 1.175),
				tip: point(end, a + sweep, 1.088),
				normal: [sin(a) * sin(middle), cos(middle), front * sin(middle)],
				width: 0.225 + 0.153 * sin(latitude), color, tipColor, soft: true
			});
		}
	}
	plumage(parent, vanes, down);
}

export function foldedWing(folded: T.Group, vanes: T.Material) {
	// Wrap long primaries, median coverts and short shoulder plumes around
	// the same oval. Each successive tier overlaps the roots of the last.
	const layers: Feather[] = [];
	for (let row = 0; row < 3; row++) {
		const reach = [1.42, 0.98, 0.62][row];
		for (let i = 0; i < 7; i++) {
			const a = 0.621 + i * 0.285 + 0.085 * (row % 2);
			const sweep = 0.29 - row * 0.084;
			const height = reach - 0.168 * cos(a) + 0.052 * sin(2 * i);
			let color = [0x6a4135, 0x995338, 0xcc874c][row];
			if ((i + row) % 3 === 0) color = [0x4a3331, 0x6f4034, 0xaa6a44][row];
			layers.push({
				base: [0.79 * sin(a), -0.235 + row * 0.143, 0.72 * cos(a)],
				bend: [(1.424 + row * 0.019) * sin(a), -0.38, 1.14 * cos(a)],
				tip: [(0.815 + row * 0.136) * sin(a + sweep), -height, 0.866 * cos(a + sweep) - 0.048],
				normal: [sin(a), 0, cos(a)], width: 0.504 - 0.021 * row, color, soft: row > 0,
				tipColor: [0x142231, 0x452d27, 0x885234][row], barred: row < 2
			});
		}
	}
	for (let i = 0; i < 8; i++) {
		const a = 0.67 + i * 0.243;
		layers.push({
			base: [0.68 * sin(a), 0.165, 0.68 * cos(a)],
			bend: [1.18 * sin(a), -0.11, 0.88 * cos(a)],
			tip: [1.161 * sin(a + 0.102), -0.424 - 0.033 * sin(4 * i), 0.94 * cos(a + 0.102)],
			normal: [sin(a), 0.26, cos(a)], width: 0.327, soft: true,
			color: 0x533427, tipColor: [0xc88b4e, 0x905534, 0xaa7241][i % 3]
		});
	}
	plumage(folded, vanes, layers);
}

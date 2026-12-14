import * as T from './gl';
import { breast, contourDown, foldedWing, headPlumage, plumage, plumageMaterial, type Feather } from './plumage';

type Wing = {
	shoulder: T.Group;
	elbow: T.Group;
	wrist: T.Group;
	primary: T.Group[];
	secondary: T.Group[];
	folded: T.Group;
};
export function buildLaras(scene: T.Scene) {
	const pi = Math.PI,
		{ sin, cos } = Math;
	function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
		const node = new T.Group();
		node.position.set(x, y, z);
		parent.add(node);
		return node;
	}
	function material(color: T.ColorRepresentation, roughness = 0.34, metalness = 0.12) {
		return new T.MeshStandardMaterial({ color, roughness, metalness, side: T.DoubleSide });
	}
	const bronze = material(0xd9984c, 0.32, 0.46),
		gold = material(0xffd580, 0.24, 0.4),
		milk = material(0xffebc7, 0.48, 0),
		dark = material(0x132131, 0.22),
		ink = material(0x061326, 0.18),
		horn = material(0x482d28),
		beak = material(0xffa12d, 0.32),
		white = new T.MeshBasicMaterial({ color: 0xffffff });
	const enamel = new T.MeshPhysicalMaterial({
			roughness: 0.24,
			clearcoat: 1,
			clearcoatRoughness: 0.16,
			metalness: 0.23,
		}),
		shadow = material(0x224455, 0.28),
		rim = material(0xffdbb1, 0.26),
		iris = material(0xffbb35, 0.22),
		lapis = material(0x12384e, 0.31, 0.32),
		amber = material(0xffac12, 0.2, 0.15);
	amber.emissive.setHex(0x733100);
	// Broad studio reflections make the edges read as glass, including on dark accents.
	const studio = document.createElement('canvas');
	studio.width = 256;
	studio.height = 128;
	const ctx = studio.getContext('2d')!;
	ctx.fillStyle = '#11172b';
	ctx.fillRect(0, 0, 256, 128);
	ctx.fillStyle = '#fff7df';
	ctx.fillRect(15, 25, 62, 13);
	ctx.fillRect(154, 22, 23, 36);
	ctx.fillStyle = '#bce8ff';
	ctx.fillRect(210, 45, 4, 46);
	ctx.fillRect(78, 48, 5, 48);
	const reflection = new T.CanvasTexture(studio);
	reflection.mapping = T.EquirectangularReflectionMapping;
	reflection.colorSpace = T.SRGBColorSpace;
	enamel.envMap = reflection;
	enamel.envMapIntensity = 1.48;
	shadow.envMap = reflection;
	shadow.envMapIntensity = 0.74;
	const ball = new T.SphereGeometry(1, 24, 16),
		small = new T.SphereGeometry(1, 12, 8);
	function mesh(
		parent: T.Object3D,
		geometry: T.BufferGeometry,
		mat: T.Material,
		x: number,
		y: number,
		z: number,
	) {
		const obj = new T.Mesh(geometry, mat);
		parent.add(obj);
		obj.position.set(x, y, z);
		return obj;
	}
	function oval(
		parent: T.Object3D,
		mat: T.Material,
		x: number,
		y: number,
		z: number,
		a: number,
		b: number,
		d: number,
	) {
		let geo = small;
		if (Math.max(a, b, d) > 0.35) geo = ball;
		const obj = mesh(parent, geo, mat, x, y, z);
		obj.scale.set(a, b, d);
		return obj;
	}
	function curve(parent: T.Object3D, mat: T.Material, points: number[][], r = 0.017) {
		const path = new T.CatmullRomCurve3(points.map((v) => new T.Vector3(...v)));
		return mesh(parent, new T.TubeGeometry(path, Math.max(8, points.length * 2), r, 5, false), mat, 0, 0, 0);
	}
	function cut(
		parent: T.Object3D,
		mat: T.Material,
		outline: number[][],
		x: number,
		y: number,
		z: number,
		depth = 0.05,
		bevel = 0.024,
	) {
		const path = new T.Shape();
		path.moveTo(outline[0][0], outline[0][1]);
		for (const p of outline.slice(1)) {
			if (p.length === 4) path.quadraticCurveTo(p[0], p[1], p[2], p[3]);
			else path.lineTo(p[0], p[1]);
		}
		path.closePath();
		return mesh(
			parent,
			new T.ExtrudeGeometry(path, {
				depth,
				bevelSize: bevel,
				bevelThickness: bevel,
				bevelSegments: 1,
				curveSegments: 6,
			}),
			mat,
			x,
			y,
			z,
		);
	}
	function jewel(parent: T.Object3D, x: number, y: number, z: number, s: number) {
		const g = group(parent, x, y, z);
		g.scale.setScalar(s);
		cut(
			g,
			gold,
			[
				[0, 0.2],
				[0.026, 0.032, 0.146, 0],
				[0.027, -0.025, 0, -0.2],
				[-0.03, -0.03, -0.146, 0],
				[-0.03, 0.025, 0, 0.2],
			],
			0,
			0,
			0,
			0.015,
			0.008,
		);
		oval(g, white, 0, 0.015, 0.045, 0.024, 0.04, 0.01);
	}
	function bloom(parent: T.Object3D, x: number, y: number, z: number, size: number) {
		const g = group(parent, x, y, z);
		g.scale.setScalar(size);
		for (let i = 0; i < 4; i++) {
			const petal = group(g);
			petal.rotation.z = (i * pi) / 2 + pi / 4;
			curve(
				petal,
				gold,
				[
					[0, 0.03, 0],
					[-0.072, 0.14, 0],
					[0, 0.268, -0.035],
					[0.072, 0.14, 0],
					[0, 0.03, 0],
				],
				0.011,
			);
			oval(petal, rim, 0, 0.151, 0, 0.025, 0.057, 0.015);
		}
		oval(g, bronze, 0, 0, 0.015, 0.057, 0.057, 0.025);
		oval(g, milk, 0, 0, 0.043, 0.028, 0.028, 0.013);
	}
	// Thin clear outer shells catch the light independently of the coloured core.
	const glaze = new T.MeshPhysicalMaterial({
		color: 0xecfaff,
		roughness: 0.095,
		clearcoat: 1,
		clearcoatRoughness: 0.06,
		envMap: reflection,
		envMapIntensity: 2.2,
		transparent: true,
		opacity: 0.072,
		depthWrite: false,
	});
	const glass = new T.MeshPhysicalMaterial({
		color: 0x78c2d4,
		metalness: 0.08,
		roughness: 0.13,
		clearcoat: 1,
		clearcoatRoughness: 0.05,
		envMap: reflection,
		envMapIntensity: 1.6,
		transparent: true,
		opacity: 0.48,
		depthWrite: false,
		side: T.DoubleSide,
	});
	const pale = new T.MeshStandardMaterial({
		color: 0xe6ffff,
		emissive: 0x476574,
		transparent: true,
		opacity: 0.74,
		roughness: 0.1,
		depthWrite: false,
	});
	function edgeGlow(mat: T.MeshPhysicalMaterial) {
		mat.onBeforeCompile = (shader) => {
			shader.fragmentShader = shader.fragmentShader.replace(
				'#include <opaque_fragment>',
				`
    float edge = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.2);
    outgoingLight += vec3(.62,.89,1.) * edge;
    diffuseColor.a = min(1.0,diffuseColor.a + edge * .56);
    #include <opaque_fragment>`,
			);
		};
	}
	edgeGlow(glaze);
	edgeGlow(glass);
	function hoop(
		parent: T.Object3D,
		mat: T.Material,
		radius: number,
		wire: number,
		x: number,
		y: number,
		z: number,
	) {
		return mesh(parent, new T.TorusGeometry(radius, wire, 6, 36), mat, x, y, z);
	}
	function backOf(parent: T.Object3D) {
		const g = group(parent);
		g.rotation.y = pi;
		return g;
	}
	function surface(
		parent: T.Object3D,
		mat: T.Material,
		points: number[][],
		radii: number[],
		centerY: number,
		r = 0.016,
	) {
		const [a, b, d] = radii;
		const lifted = points.map(([x, y]) => [
			x,
			y,
			0.012 + d * Math.sqrt(Math.max(0, 1 - (x / a) ** 2 - ((y - centerY) / b) ** 2)),
		]);
		curve(parent, mat, lifted, r);
	}
	const vanes = plumageMaterial();
	const root = group(scene),
		body = group(root),
		head = group(body, 0, 0.34, 0),
		mask = group(head, 0, 0.42, 0);
	oval(body, material(0x493027, 0.55), 0, -0.37, 0, 0.91, 1.08, 0.77);
	oval(body, shadow, 0, -0.47, 0.19, 0.824, 0.925, 0.647);
	// Keep the brass scroll raised over a curved, feathered breast.
	breast(body, vanes);
	bloom(body, 0, -0.65, 0.906, 1.12);
	jewel(body, 0, -1.06, 0.782, 0.51);
	for (const side of [-1, 1]) {
		const flourish = group(body);
		flourish.scale.x = side;
		flourish.position.z = 0.071;
		curve(
			flourish,
			gold,
			[
				[0.04, -1.18, 0.607],
				[0.38, -1, 0.639],
				[0.59, -0.68, 0.637],
				[0.49, -0.51, 0.703],
				[0.35, -0.59, 0.773],
				[0.403, -0.706, 0.765],
				[0.463, -0.673, 0.737],
			],
			0.014,
		);
		curve(
			flourish,
			rim,
			[
				[0.35, -1.015, 0.653],
				[0.436, -0.825, 0.706],
				[0.316, -0.797, 0.771],
				[0.35, -0.91, 0.735],
			],
			0.012,
		);
		curve(
			flourish,
			gold,
			[
				[0, -0.42, 0.84],
				[0.42, -0.35, 0.763],
				[0.68, -0.19, 0.565],
			],
			0.023,
		);
	}
	const tail: Feather[] = [];
	for (let i = -2; i <= 2; i++) {
		const depth = Math.abs(i) * 0.085;
		tail.push({
			base: [i * 0.086, -0.98, -0.33], bend: [i * 0.16, -1.54, -0.44 - depth],
			tip: [i * 0.19, -1.9 + depth * 1.6, -0.74 - depth],
			normal: [0, 0, 1], width: 0.36, color: 0x704333, tipColor: 0x172638, barred: true
		});
	}
	const tailFan = group(body);
	plumage(tailFan, vanes, tail);
	const feet: T.Group[] = [];
	for (const s of [-1, 1]) {
		const foot = group(body, s * 0.36, -1.24, 0.23);
		feet.push(foot);
		oval(foot, bronze, 0, -0.12, 0.12, 0.175, 0.15, 0.17);
		for (let k = -1; k <= 1; k++) {
			const toe = group(foot, k * 0.108, -0.166, 0.225);
			toe.rotation.y = k * 0.22;
			oval(toe, beak, 0, 0, 0.036, 0.069, 0.079, 0.124);
			curve(
				toe,
				horn,
				[
					[0, 0.006, 0.14],
					[0, -0.034, 0.185],
					[0, -0.098, 0.182],
				],
				0.028,
			);
			oval(toe, horn, 0, -0.104, 0.178, 0.016, 0.035, 0.015);
		}
	}
	oval(mask, lapis, 0, 0, 0, 1.108, 0.92, 0.9);
	oval(mask, glaze, 0, 0, 0, 1.12, 0.932, 0.915);
	const skull = [1.115, 0.925, 0.911];
	headPlumage(mask, vanes, skull);
	contourDown(body, vanes, [0.915, 1.085, 0.779], -0.37);
	const crest = group(backOf(mask), 0, 0.065, 1.04);
	bloom(crest, 0, 0, 0, 0.87);
	hoop(crest, bronze, 0.252, 0.011, 0, 0, 0);
	oval(body, glaze, 0, -0.37, 0, 0.901, 1.056, 0.769);
	// A single swept tuft per side, with shorter buff inner coverts.
	function crown(half: T.Group) {
		const fan: Feather[] = [];
		for (let i = 0; i < 7; i++) {
			const spread = Math.abs(i - 2);
			fan.push({
				base: [0.44 + i * 0.034, 0.32, 0.51 + i * 0.018],
				bend: [0.81 + i * 0.027, 0.69 - i * 0.025, 0.46 + i * 0.055],
				tip: [1.04 + i * 0.025, 1.19 - spread * 0.107, -0.14 + i * 0.099],
				normal: [0.3, 0.3, 1], width: 0.31 - i * 0.023,
				color: [0x142539, 0x345369, 0x1f3948, 0x754731, 0xe4b474, 0x384457, 0x182939][i],
				tipColor: 0x122432
			});
		}
		plumage(half, vanes, fan);
	}
	function facialRuff(half: T.Group) {
		// Inlaid sunburst tracing the cheek, not the animated eyelid.
		for (let i = 0; i < 11; i++) {
			const t = 0.52 - i * 0.225;
			const x = 0.43 + 0.398 * cos(t);
			const y = -0.03 + 0.435 * sin(t);
			const z = 0.98 * Math.sqrt(1 - (x / 1.137) ** 2 - (y / 0.966) ** 2);
			let finish = bronze;
			if (i % 2) finish = rim;
			const barb = oval(half, finish, x, y, z, 0.114, 0.023, 0.025);
			barb.rotation.order = 'ZYX';
			barb.rotation.z = t;
			barb.rotation.y = Math.atan2(x * cos(t) + y * sin(t), z);
		}
	}
	function breastPlumes(side: number) {
		const bib = group(body);
		bib.scale.x = side;
		const feathers: Feather[] = [];
		// Staggered scallops leave the breast's Kawung medallion uncovered.
		for (let row = 0; row < 3; row++) {
			for (let i = 0; i < 4; i++) {
				const x = 0.087 + i * 0.165 + (row % 2) * 0.044;
				const y = 0.032 + x * 0.108 - row * 0.116;
				const z = 0.84 * Math.sqrt(1 - (x / 0.92) ** 2);
				const shade = [0x1b3848, 0xbd7445, 0x583729][row];
				feathers.push({
					base: [x, y, z - 0.01], bend: [x + 0.04, y - 0.2, z + 0.165 - row * 0.024],
					tip: [x * 0.95, y - 0.32 + 0.044 * sin(i * 2 + row), z + 0.086 - row * 0.04],
					normal: [x, -0.1, z], width: 0.224, color: shade, tipColor: 0x805031, soft: true
				});
			}
		}
		plumage(bib, vanes, feathers);
	}
	const eyes: T.Group[] = [];
	const brows: T.Group[] = [];
	for (const s of [-1, 1]) {
		const half = group(mask);
		half.scale.x = s;
		crown(half);
		facialRuff(half);
		breastPlumes(s);
		const eye = group(half, 0.421, -0.041, 0.882);
		eye.scale.x = 0.89;
		eye.rotation.y = 0.29;
		eyes.push(eye);
		oval(eye, dark, 0, 0, 0, 0.35, 0.361, 0.101);
		oval(eye, amber, 0, -0.008, 0.027, 0.304, 0.31, 0.101);
		hoop(eye, bronze, 0.309, 0.014, 0, 0, 0.054);
		oval(eye, ink, -0.022, 0.035, 0.074, 0.184, 0.212, 0.086);
		oval(eye, glaze, 0, 0, 0.006, 0.339, 0.345, 0.158);
		oval(eye, white, -s * 0.069, 0.102, 0.161, 0.036, 0.038, 0.009);
		oval(eye, white, -s * 0.015, 0.069, 0.167, 0.013, 0.013, 0.006);
		curve(
			eye,
			rim,
			[
				[0.089, -0.261, 0.095],
				[0.162, -0.215, 0.114],
				[0.22, -0.155, 0.112],
			],
			0.012,
		);
		const brow = group(half, 0.024, -0.059, 1.055);
		brow.rotation.y = 0.2;
		cut(brow, ink, [[0, 0], [0.18, 0.5, 0.91, 0.54], [0.66, 0.32, 0.36, 0.201], [0.15, 0.12, 0, 0]], 0, 0, 0, 0.038, 0.014);
		cut(brow, lapis, [[0.048, 0.074], [0.23, 0.51, 0.96, 0.633], [0.72, 0.41, 0.048, 0.074]], 0, 0, 0.042, 0.022, 0.009);
		curve(brow, gold, [[0, 0.015, 0.066], [0.235, 0.182, 0.103], [0.59, 0.34, 0.089], [0.867, 0.514, 0.062]], 0.026);
		curve(brow, milk, [[0.021, -0.005, 0.069], [0.23, 0.143, 0.102], [0.53, 0.276, 0.087]], 0.015);
		const ridge: Feather[] = [];
		for (let i = 0; i < 6; i++) {
			const x = 0.063 + 0.099 * i;
			ridge.push({
				base: [x, 0.077 + 0.56 * x, 0.069],
				bend: [x + 0.13, 0.31 + 0.42 * x, 0.118],
				tip: [x + 0.384, 0.464 + 0.344 * x, 0.074],
				normal: [0, 0, 1], width: 0.121,
				color: 0x152438, tipColor: [0x59727f, 0x314659, 0xa87344][i % 3]
			});
		}
		plumage(brow, vanes, ridge);
		// Wrap the outer ridge against the temple instead of leaving it
		// suspended in front of the eyes in three-quarter and profile views.
		for (const piece of brow.children) {
			if (!(piece instanceof T.Mesh)) continue;
			const positions = piece.geometry.attributes.position;
			for (let i = 0; i < positions.count; i++) {
				const outer = Math.max(0, positions.getX(i) - 0.46);
				positions.setZ(i, positions.getZ(i) - 1.56 * outer ** 2);
			}
			piece.geometry.computeVertexNormals();
		}
		brows.push(brow);
		surface(
			half,
			gold,
			[
				[0.018, 0.361],
				[0.168, 0.488],
				[0.391, 0.586],
				[0.614, 0.58],
				[0.816, 0.44],
			],
			skull,
			0,
			0.021,
		);
		surface(
			half,
			rim,
			[
				[0.092, 0.522],
				[0.252, 0.631],
				[0.429, 0.655],
			],
			skull,
			0,
			0.012,
		);
	}
	const discOutline = [
		[0, 0.303],
		[0.293, 0.663, 0.699, 0.441],
		[1.04, 0.27, 0.909, -0.128],
		[0.807, -0.456, 0.34, -0.624],
		[0.102, -0.727, 0, -0.751],
		[-0.102, -0.727, -0.34, -0.624],
		[-0.807, -0.456, -0.909, -0.128],
		[-1.04, 0.27, -0.699, 0.441],
		[-0.293, 0.663, 0, 0.303],
	];
	function faceLayer(mat: T.Material, scale: number, offset: number) {
		const path = new T.Shape();
		path.moveTo(discOutline[0][0], discOutline[0][1]);
		for (const point of discOutline.slice(1)) path.quadraticCurveTo(point[0], point[1], point[2], point[3]);
		const outline = path.getSpacedPoints(128);
		const geometry = new T.PlaneGeometry(1, 1, 128, 22);
		const vertices = geometry.attributes.position;
		for (let i = 0; i < vertices.count; i++) {
			const edge = outline[i % 129],
				f = Math.floor(i / 129) / 22;
			const x = edge.x * scale * f,
				y = edge.y * scale * f;
			const bulge = 0.939 * Math.sqrt(Math.max(0.015, 1 - (x / 1.137) ** 2 - (y / 0.966) ** 2));
			vertices.setXYZ(i, x, y, offset + bulge);
		}
		geometry.computeVertexNormals();
		mesh(mask, geometry, mat, 0, 0, 0);
	}
	faceLayer(gold, 1.045, 0);
	faceLayer(milk, 1, 0.035);
	jewel(mask, 0, 0.574, 0.729, 0.53);
	// Rounded cere and progressively tapered hook, with the lower mandible behind it.
	oval(mask, horn, 0, -0.304, 0.94, 0.061, 0.05, 0.045);
	const billPath = new T.CatmullRomCurve3([
		new T.Vector3(0, -0.185, 0.932),
		new T.Vector3(0, -0.208, 1.015),
		new T.Vector3(0, -0.255, 1.077),
		new T.Vector3(0, -0.568, 1.052),
	]);
	const billGeo = new T.TubeGeometry(billPath, 24, 1, 24, false);
	const billPos = billGeo.attributes.position;
	for (let i = 0; i < billPos.count; i++) {
		const f = Math.floor(i / 25) / 24,
			p = billPath.getPointAt(f);
		const w = 0.128 * (1 - f ** 1.65) + 0.003;
		billPos.setXYZ(
			i,
			p.x + (billPos.getX(i) - p.x) * w,
			p.y + (billPos.getY(i) - p.y) * w * 0.66,
			p.z + (billPos.getZ(i) - p.z) * w * 0.61,
		);
	}
	billGeo.computeVertexNormals();
	mesh(mask, billGeo, lapis, 0, 0, 0);
	curve(mask, bronze, [[0, -0.164, 1.085], [0, -0.25, 1.153], [0, -0.52, 1.066]], 0.012);
	for (const s of [-1, 1]) oval(mask, bronze, s * 0.054, -0.166, 1.044, 0.013, 0.009, 0.016);
	curve(
		mask,
		gold,
		[
			[0, -0.141, 0.991],
			[0, -0.158, 1.037],
			[0, -0.212, 1.086],
			[0, -0.265, 1.105],
		],
		0.007,
	);
	const wings: Wing[] = [];
	function buildWing(s: number) {
		const side = group(body);
		side.scale.x = s;
		const shoulder = group(side, 0.682, 0.024, 0.005),
			elbow = group(shoulder, 0.454, 0.017, -0.02),
			wrist = group(elbow, 0.61, 0, 0.01);
		const primary = [],
			secondary = [];
		function flightFeather(
			joint: T.Object3D,
			x: number,
			y: number,
			z: number,
			length: number,
			width: number,
			index: number,
		) {
			const mount = group(joint, x, y, z);
			const color = [0xb77643, 0x965730, 0x78442f, 0xaa6741][index % 4];
			plumage(mount, vanes, [{
				base: [0, 0, 0], bend: [length * 0.6, width * 0.17, 0.105],
				tip: [length, -width * 0.15, -0.024], normal: [0, 0, 1], width: width * 1.2, color, tipColor: 0x142336, barred: true
			}]);
			return mount;
		}
		for (let i = 0; i < 8; i++)
			primary.push(flightFeather(wrist, -i * 0.039, -i * 0.039, -i * 0.029, 1.42 - i * 0.065, 0.31, i));
		for (let i = 0; i < 6; i++)
			secondary.push(flightFeather(elbow, 0.07 * i, -0.032 * i, -0.12 + i * 0.023, 1.12 - i * 0.04, 0.36, i));
		oval(elbow, enamel, 0.31, 0, 0.075, 0.49, 0.234, 0.17);
		curve(
			elbow,
			gold,
			[
				[0.03, 0.137, 0.187],
				[0.456, 0.177, 0.183],
				[0.756, 0.055, 0.137],
			],
			0.022,
		);
		for (let i = 0; i < 3; i++) {
			const cover = oval(elbow, shadow, 0.25 + i * 0.185, -0.145, 0.153, 0.19, 0.125, 0.09);
			cover.rotation.z = -0.45;
			curve(
				elbow,
				gold,
				[
					[0.137 + i * 0.185, -0.139, 0.241],
					[0.242 + i * 0.185, -0.22, 0.229],
					[0.365 + i * 0.185, -0.202, 0.23],
				],
				0.012,
			);
		}
		oval(shoulder, material(0x815032, 0.54), 0.175, 0, 0.114, 0.42, 0.318, 0.249);
		bloom(shoulder, 0.193, -0.016, 0.399, 0.91);
		curve(
			shoulder,
			gold,
			[
				[0.026, -0.3, 0.216],
				[0.301, -0.289, 0.241],
				[0.554, -0.106, 0.226],
				[0.571, 0.107, 0.21],
			],
			0.021,
		);
		const shoulderBack = backOf(shoulder);
		bloom(shoulderBack, -0.172, 0.012, 0.164, 0.77);
		curve(
			shoulderBack,
			gold,
			[
				[-0.45, -0.12, 0.095],
				[-0.24, -0.241, 0.092],
				[-0.04, -0.204, 0.102],
				[0.127, -0.09, 0.09],
			],
			0.016,
		);
		const folded = group(side);
		foldedWing(folded, vanes);
		wings.push({ shoulder, elbow, wrist, primary, secondary, folded });
	}
	buildWing(-1);
	buildWing(1);
	// The spine is closer to the viewer. The text faces up and toward Aksa.
	const book = group(body, 0, -0.94, 1.39);
	book.rotation.x = 0.92;
	const opening = 0.613;
	const covers: T.Group[] = [];
	for (const s of [-1, 1]) {
		const half = group(book);
		covers.push(half);
		half.scale.x = s;
		half.rotation.y = s * opening;
		mesh(half, new T.BoxGeometry(0.904, 0.8, 0.055), shadow, 0.45, 0, 0.034);
		mesh(half, new T.BoxGeometry(0.864, 0.743, 0.105), milk, 0.433, 0, -0.049);
		curve(
			half,
			gold,
			[
				[0.063, -0.351, 0.069],
				[0.063, 0.351, 0.069],
			],
			0.011,
		);
		for (const sign of [-1, 1])
			curve(
				half,
				gold,
				[
					[0.067, sign * 0.351, 0.069],
					[0.851, sign * 0.351, 0.069],
				],
				0.01,
			);
		curve(
			half,
			gold,
			[
				[0.851, -0.351, 0.069],
				[0.851, 0.351, 0.069],
			],
			0.009,
		);
		bloom(half, 0.46, 0, 0.087, 0.83);
		for (let i = 0; i < 7; i++)
			mesh(half, new T.BoxGeometry(0.52, 0.011, 0.004), bronze, 0.423, 0.228 - i * 0.076, -0.104);
	}
	oval(book, bronze, 0, 0, 0.054, 0.056, 0.416, 0.054);
	const sheet = new T.PlaneGeometry(0.85, 0.719, 28, 8);
	const paper = material(0xfffae4, 0.79, 0);
	const leaf = mesh(book, sheet, paper, 0, 0, 0);
	function page(u: number) {
		const a = sheet.attributes.position;
		for (let i = 0; i < a.count; i++) {
			const f = sheet.attributes.uv.getX(i),
				y = sheet.attributes.uv.getY(i) - 0.5;
			const turn = opening + (pi - 2 * opening) * u + sin(pi * u) * (0.39 * f - 0.19 * y);
			a.setXYZ(
				i,
				0.85 * f * cos(turn),
				y * 0.719 + 0.051 * f * sin(pi * u),
				-0.117 - 0.85 * f * sin(turn) - 0.13 * sin(pi * f) * sin(pi * u),
			);
		}
		a.needsUpdate = true;
		sheet.computeVertexNormals();
	}
	const key = new T.DirectionalLight(0xfff5e4, 2.18);
	key.position.set(-4, 6, 5);
	scene.add(key);
	const fill = new T.HemisphereLight(0xfffbf2, 0xbcb4d6, 1.51);
	scene.add(fill);
	const back = new T.DirectionalLight(0xdafaff, 2.9);
	back.position.set(4, 3, -3);
	scene.add(back);
	const floor = oval(
		scene,
		new T.MeshBasicMaterial({ color: 0x161019, transparent: true, opacity: 0.15 }),
		0,
		-1.83,
		-1,
		1,
		0.069,
		0.08,
	);
	const companions: Record<string, T.Group> = {};
	function makeForm(name: string) {
		const obj = group(scene);
		obj.visible = false;
		companions[name] = obj;
		return obj;
	}
	function hoops(obj: T.Group, r: number) {
		const band = hoop(obj, gold, r, 0.024, 0, 0, 0);
		band.rotation.x = 1.19;
		band.rotation.y = 0.26;
		const orbit = hoop(obj, pale, r + 0.068, 0.011, 0, 0, 0);
		orbit.rotation.x = 1.27;
		orbit.rotation.y = 0.24;
	}
	function cameo(obj: T.Group, x: number, y: number, z: number, size: number) {
		const coin = group(obj, x, y, z);
		coin.scale.setScalar(size);
		oval(coin, shadow, 0, 0, 0, 0.41, 0.41, 0.067);
		hoop(coin, gold, 0.4, 0.02, 0, 0, 0.019);
		bloom(coin, 0, 0, 0.069, 1.18);
	}
	const orb = makeForm('Orb');
	oval(orb, glass, 0, 0, 0, 1.175, 1.175, 1.175);
	oval(orb, glaze, 0, 0, 0, 1.201, 1.201, 1.201);
	oval(orb, iris, 0, 0, 0, 0.434, 0.434, 0.434);
	hoops(orb, 1.19);
	for (const obj of [orb, backOf(orb)]) {
		jewel(obj, 0, 0, 1.182, 1.66);
		hoop(obj, bronze, 0.556, 0.014, 0, 0, 1.058);
	}
	const ribbon = makeForm('Bookmark');
	cut(
		ribbon,
		glass,
		[
			[-0.713, -1.48],
			[0, -1.012],
			[0.713, -1.48],
			[0.713, 1.237],
			[0.713, 1.43, 0.533, 1.43],
			[-0.533, 1.43],
			[-0.713, 1.43, -0.713, 1.237],
		],
		0,
		0,
		-0.088,
		0.176,
		0.051,
	);
	for (const obj of [ribbon, backOf(ribbon)]) {
		const border = [
			[-0.653, -1.362],
			[0, -0.927],
			[0.653, -1.362],
			[0.653, 1.235],
			[0.568, 1.354],
			[-0.568, 1.354],
			[-0.653, 1.235],
			[-0.653, -1.362],
		];
		for (let i = 1; i < border.length; i++)
			curve(
				obj,
				gold,
				[
					[...border[i - 1], 0.147],
					[...border[i], 0.147],
				],
				0.018,
			);
		cameo(obj, 0, 0.695, 0.148, 1.11);
		jewel(obj, 0, -0.525, 0.161, 0.81);
		for (const s of [-1, 1]) {
			const side = group(obj);
			side.scale.x = s;
			curve(
				side,
				gold,
				[
					[0.01, 0.213, 0.15],
					[0.375, 0.299, 0.15],
					[0.51, 0.015, 0.15],
					[0.286, -0.199, 0.15],
					[0.184, -0.05, 0.15],
					[0.299, 0.007, 0.15],
				],
				0.02,
			);
			bloom(side, 0.361, -0.647, 0.15, 0.783);
		}
	}
	// A single water-cut crystal with two curved veins and a suspended seed.
	const drop = makeForm('Droplet');
	const profile = new T.SplineCurve(
		[
			[0, -1.285],
			[0.455, -1.182],
			[0.807, -0.875],
			[0.958, -0.407],
			[0.867, 0.074],
			[0.547, 0.582],
			[0.226, 1.04],
			[0.018, 1.542],
		].map((p) => new T.Vector2(...p)),
	);
	const dropGeo = new T.LatheGeometry(profile.getPoints(72), 64);
	mesh(drop, dropGeo, glass, 0, 0, 0);
	oval(drop, enamel, 0, -0.402, 0, 0.485, 0.515, 0.484);
	jewel(drop, 0, -0.39, 0.493, 1.39);
	for (const s of [-1, 1]) {
		const spiral = group(drop);
		spiral.rotation.y = (s * pi) / 2;
		const trail = profile
			.getPoints(64)
			.slice(3, 56)
			.map(({ x, y }, i) => {
				const a = (i / 52 - 0.5) * 2.28;
				return [(x + 0.02) * sin(a), y, (x + 0.02) * cos(a)];
			});
		curve(spiral, gold, trail, 0.018);
		curve(
			spiral,
			pale,
			trail.slice(9, 35).map(([x, y, z]) => [x + 0.046, y - 0.024, z]),
			0.011,
		);
	}
	curve(
		drop,
		pale,
		[
			[-0.584, 0.397, 0.377],
			[-0.719, 0.136, 0.409],
			[-0.764, -0.165, 0.543],
			[-0.72, -0.417, 0.643],
		],
		0.034,
	);
	// Compass needle with an enamel tip and a pierced, gilt glass bezel.
	const guide = makeForm('Guide');
	oval(guide, glass, 0, 0, 0, 1.248, 1.248, 0.402);
	hoop(guide, gold, 1.201, 0.046, 0, 0, 0);
	hoop(guide, rim, 1.135, 0.012, 0, 0, 0.161);
	for (let i = 0; i < 32; i++) {
		const tick = group(guide);
		tick.rotation.z = (i * pi) / 16;
		let length = 0.045;
		if (i % 4 === 0) length = 0.115;
		oval(tick, gold, 0, 1.061 - length / 2, 0.233, 0.017, length / 2, 0.022);
	}
	const compass = group(guide);
	compass.rotation.z = -pi * 0.25;
	for (const s of [-1, 1]) {
		const blade = group(compass);
		if (s < 0) blade.rotation.z = pi;
		let color: T.Material = enamel;
		if (s < 0) color = gold;
		cut(
			blade,
			color,
			[
				[-0.196, 0.059],
				[0, 0.943],
				[0.196, 0.059],
				[0, -0.029],
			],
			0,
			0,
			0.295,
			0.095,
			0.027,
		);
		curve(
			blade,
			pale,
			[
				[0, 0.146, 0.422],
				[0, 0.836, 0.422],
			],
			0.014,
		);
	}
	oval(guide, bronze, 0, 0, 0.416, 0.176, 0.176, 0.061);
	oval(guide, milk, 0, 0, 0.465, 0.108, 0.108, 0.041);
	bloom(backOf(guide), 0, 0, 0.415, 1.11);
	// The conversation tail belongs to the same silhouette as the lens.
	const bubble = makeForm('Bubble');
	const chat = [
		[-0.692, 1.005],
		[0.692, 1.005],
		[1.374, 1.005, 1.374, 0.309],
		[1.374, -0.142],
		[1.374, -0.819, 0.692, -0.819],
		[-0.216, -0.819],
		[-0.482, -1.092, -0.908, -1.18],
		[-0.76, -0.982, -0.745, -0.817],
		[-1.374, -0.768, -1.374, -0.142],
		[-1.374, 0.309],
		[-1.374, 1.005, -0.692, 1.005],
	];
	cut(bubble, glass, chat, 0, 0, -0.176, 0.352, 0.118);
	const border = new T.Shape();
	border.moveTo(chat[0][0], chat[0][1]);
	for (const p of chat.slice(1)) {
		if (p.length === 4) border.quadraticCurveTo(p[0], p[1], p[2], p[3]);
		else border.lineTo(p[0], p[1]);
	}
	curve(
		bubble,
		gold,
		border.getPoints(16).map((p) => [p.x, p.y, 0.301]),
		0.018,
	);
	curve(
		bubble,
		pale,
		[
			[-1.237, 0.394, 0.304],
			[-1.116, 0.705, 0.304],
			[-0.811, 0.856, 0.304],
			[-0.458, 0.867, 0.304],
		],
		0.025,
	);
	for (const x of [-0.517, 0, 0.517]) {
		oval(bubble, enamel, x, 0.076, 0.307, 0.168, 0.168, 0.105);
		hoop(bubble, gold, 0.17, 0.014, x, 0.076, 0.31);
	}
	jewel(bubble, 0, 0.608, 0.31, 0.656);

	return {
		root,
		body,
		head,
		eyes,
		brows,
		feet,
		tailFan,
		wings,
		book,
		openBook(amount: number) {
			book.visible = amount > 0;
			book.scale.setScalar(amount);
			for (const half of covers) half.rotation.y = half.scale.x * (opening + (1 - amount) * 0.94);
			leaf.visible = amount >= 0.99;
		},
		page,
		companions,
		floor,
		reflection,
		vanes,
		enamel,
		shadow,
		glass,
		rim,
		iris,
		fill,
	};
}

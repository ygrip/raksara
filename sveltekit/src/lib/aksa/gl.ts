// Lightweight WebGL2/WebGL1 renderer tailored for Aksa's procedural 3D rig.
// Mirrors the exact Three.js API surface used by rig.ts, laras.ts, and plumage.ts
// with physically-based Cook-Torrance + clearcoat + equirectangular IBL + Fresnel rim shading.

export const DoubleSide = 2;
export const FrontSide = 0;
export const SRGBColorSpace = 'srgb';
export const EquirectangularReflectionMapping = 303;

export type ColorRepresentation = number | string | Color;
export type EulerOrder = 'XYZ' | 'YXZ' | 'XZY' | 'ZYX';

const PI = Math.PI;
const TAU = PI * 2;

export const MathUtils = {
	smoothstep(x: number, min: number, max: number): number {
		if (x <= min) return 0;
		if (x >= max) return 1;
		const t = (x - min) / (max - min);
		return t * t * (3 - 2 * t);
	},
};

function srgbToLinear(c: number): number {
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

let colorCtx: CanvasRenderingContext2D | null = null;
function parseCssColor(css: string): [number, number, number] {
	const s = css.trim();
	if (!s) return [0, 0, 0];
	if (s.startsWith('#')) {
		let hex = s.slice(1);
		if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
		const n = parseInt(hex.slice(0, 6), 16);
		if (!Number.isNaN(n)) {
			return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
		}
	}
	const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
	if (rgbMatch) {
		return [
			Math.min(255, Number(rgbMatch[1])) / 255,
			Math.min(255, Number(rgbMatch[2])) / 255,
			Math.min(255, Number(rgbMatch[3])) / 255,
		];
	}
	if (typeof document !== 'undefined') {
		if (!colorCtx) {
			const c = document.createElement('canvas');
			c.width = 1;
			c.height = 1;
			colorCtx = c.getContext('2d', { willReadFrequently: true });
		}
		if (colorCtx) {
			colorCtx.clearRect(0, 0, 1, 1);
			colorCtx.fillStyle = '#000';
			colorCtx.fillStyle = s;
			colorCtx.fillRect(0, 0, 1, 1);
			const d = colorCtx.getImageData(0, 0, 1, 1).data;
			return [d[0] / 255, d[1] / 255, d[2] / 255];
		}
	}
	return [0, 0, 0];
}

export class Color {
	r = 1;
	g = 1;
	b = 1;

	constructor(value?: ColorRepresentation) {
		if (value !== undefined) this.set(value);
	}

	set(value: ColorRepresentation): this {
		if (value instanceof Color) return this.copy(value);
		if (typeof value === 'number') return this.setHex(value);
		if (typeof value === 'string') {
			const [sr, sg, sb] = parseCssColor(value);
			this.r = srgbToLinear(sr);
			this.g = srgbToLinear(sg);
			this.b = srgbToLinear(sb);
		}
		return this;
	}

	setHex(hex: number): this {
		const h = Math.floor(hex);
		this.r = srgbToLinear(((h >> 16) & 255) / 255);
		this.g = srgbToLinear(((h >> 8) & 255) / 255);
		this.b = srgbToLinear((h & 255) / 255);
		return this;
	}

	copy(c: Color): this {
		this.r = c.r;
		this.g = c.g;
		this.b = c.b;
		return this;
	}

	lerp(c: Color, alpha: number): this {
		this.r += (c.r - this.r) * alpha;
		this.g += (c.g - this.g) * alpha;
		this.b += (c.b - this.b) * alpha;
		return this;
	}

	multiplyScalar(s: number): this {
		this.r *= s;
		this.g *= s;
		this.b *= s;
		return this;
	}
}

export class Vector2 {
	x: number;
	y: number;

	constructor(x = 0, y = 0) {
		this.x = x;
		this.y = y;
	}

	set(x: number, y: number): this {
		this.x = x;
		this.y = y;
		return this;
	}

	clone(): Vector2 {
		return new Vector2(this.x, this.y);
	}

	distanceTo(v: Vector2): number {
		return Math.hypot(this.x - v.x, this.y - v.y);
	}
}

export class Vector3 {
	x: number;
	y: number;
	z: number;

	constructor(x = 0, y = 0, z = 0) {
		this.x = x;
		this.y = y;
		this.z = z;
	}

	set(x: number, y: number, z: number): this {
		this.x = x;
		this.y = y;
		this.z = z;
		return this;
	}

	setScalar(s: number): this {
		this.x = s;
		this.y = s;
		this.z = s;
		return this;
	}

	copy(v: Vector3): this {
		this.x = v.x;
		this.y = v.y;
		this.z = v.z;
		return this;
	}

	clone(): Vector3 {
		return new Vector3(this.x, this.y, this.z);
	}

	addScaledVector(v: Vector3, s: number): this {
		this.x += v.x * s;
		this.y += v.y * s;
		this.z += v.z * s;
		return this;
	}

	subVectors(a: Vector3, b: Vector3): this {
		this.x = a.x - b.x;
		this.y = a.y - b.y;
		this.z = a.z - b.z;
		return this;
	}

	crossVectors(a: Vector3, b: Vector3): this {
		const ax = a.x, ay = a.y, az = a.z;
		const bx = b.x, by = b.y, bz = b.z;
		this.x = ay * bz - az * by;
		this.y = az * bx - ax * bz;
		this.z = ax * by - ay * bx;
		return this;
	}

	dot(v: Vector3): number {
		return this.x * v.x + this.y * v.y + this.z * v.z;
	}

	length(): number {
		return Math.hypot(this.x, this.y, this.z);
	}

	distanceTo(v: Vector3): number {
		return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
	}

	distanceToSquared(v: Vector3): number {
		const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
		return dx * dx + dy * dy + dz * dz;
	}

	normalize(): this {
		const len = this.length();
		if (len > 0) {
			this.x /= len;
			this.y /= len;
			this.z /= len;
		}
		return this;
	}
}

export class Euler {
	x = 0;
	y = 0;
	z = 0;
	order: EulerOrder = 'XYZ';

	set(x: number, y: number, z: number, order?: EulerOrder): this {
		this.x = x;
		this.y = y;
		this.z = z;
		if (order) this.order = order;
		return this;
	}
}

// 4x4 column-major matrix helpers
type Mat4 = Float32Array;

function composeMatrix(out: Mat4, pos: Vector3, rot: Euler, scale: Vector3): void {
	const cx = Math.cos(rot.x), sx = Math.sin(rot.x);
	const cy = Math.cos(rot.y), sy = Math.sin(rot.y);
	const cz = Math.cos(rot.z), sz = Math.sin(rot.z);

	let r00: number, r01: number, r02: number;
	let r10: number, r11: number, r12: number;
	let r20: number, r21: number, r22: number;

	const order = rot.order;
	if (order === 'XYZ') {
		const ae = cx * cz, af = cx * sz, be = sx * cz, bf = sx * sz;
		r00 = cy * cz; r01 = -cy * sz; r02 = sy;
		r10 = af + be * sy; r11 = ae - bf * sy; r12 = -sx * cy;
		r20 = bf - ae * sy; r21 = be + af * sy; r22 = cx * cy;
	} else if (order === 'YXZ') {
		const ce = cy * cz, cf = cy * sz, de = sy * cz, df = sy * sz;
		r00 = ce + df * sx; r01 = de * sx - cf; r02 = cx * sy;
		r10 = cx * sz; r11 = cx * cz; r12 = -sx;
		r20 = cf * sx - de; r21 = df + ce * sx; r22 = cx * cy;
	} else if (order === 'XZY') {
		const ac = cx * cy, ad = cx * sy, bc = sx * cy, bd = sx * sy;
		r00 = cy * cz; r01 = -sz; r02 = sy * cz;
		r10 = bd + ac * sz; r11 = cx * cz; r12 = ad * sz - bc;
		r20 = bc * sz - ad; r21 = sx * cz; r22 = ac + bd * sz;
	} else {
		// ZYX
		const ae = cx * cz, af = cx * sz, be = sx * cz, bf = sx * sz;
		r00 = cy * cz; r01 = be * sy - af; r02 = ae * sy + bf;
		r10 = cy * sz; r11 = bf * sy + ae; r12 = af * sy - be;
		r20 = -sy; r21 = sx * cy; r22 = cx * cy;
	}

	out[0] = r00 * scale.x; out[1] = r10 * scale.x; out[2] = r20 * scale.x; out[3] = 0;
	out[4] = r01 * scale.y; out[5] = r11 * scale.y; out[6] = r21 * scale.y; out[7] = 0;
	out[8] = r02 * scale.z; out[9] = r12 * scale.z; out[10] = r22 * scale.z; out[11] = 0;
	out[12] = pos.x; out[13] = pos.y; out[14] = pos.z; out[15] = 1;
}

function multiplyMatrices(out: Mat4, a: Mat4, b: Mat4): void {
	const a00 = a[0], a01 = a[4], a02 = a[8], a03 = a[12];
	const a10 = a[1], a11 = a[5], a12 = a[9], a13 = a[13];
	const a20 = a[2], a21 = a[6], a22 = a[10], a23 = a[14];
	const a30 = a[3], a31 = a[7], a32 = a[11], a33 = a[15];

	const b00 = b[0], b01 = b[4], b02 = b[8], b03 = b[12];
	const b10 = b[1], b11 = b[5], b12 = b[9], b13 = b[13];
	const b20 = b[2], b21 = b[6], b22 = b[10], b23 = b[14];
	const b30 = b[3], b31 = b[7], b32 = b[11], b33 = b[15];

	out[0] = a00 * b00 + a01 * b10 + a02 * b20 + a03 * b30;
	out[1] = a10 * b00 + a11 * b10 + a12 * b20 + a13 * b30;
	out[2] = a20 * b00 + a21 * b10 + a22 * b20 + a23 * b30;
	out[3] = a30 * b00 + a31 * b10 + a32 * b20 + a33 * b30;

	out[4] = a00 * b01 + a01 * b11 + a02 * b21 + a03 * b31;
	out[5] = a10 * b01 + a11 * b11 + a12 * b21 + a13 * b31;
	out[6] = a20 * b01 + a21 * b11 + a22 * b21 + a23 * b31;
	out[7] = a30 * b01 + a31 * b11 + a32 * b21 + a33 * b31;

	out[8] = a00 * b02 + a01 * b12 + a02 * b22 + a03 * b32;
	out[9] = a10 * b02 + a11 * b12 + a12 * b22 + a13 * b32;
	out[10] = a20 * b02 + a21 * b12 + a22 * b22 + a23 * b32;
	out[11] = a30 * b02 + a31 * b12 + a32 * b22 + a33 * b32;

	out[12] = a00 * b03 + a01 * b13 + a02 * b23 + a03 * b33;
	out[13] = a10 * b03 + a11 * b13 + a12 * b23 + a13 * b33;
	out[14] = a20 * b03 + a21 * b13 + a22 * b23 + a23 * b33;
	out[15] = a30 * b03 + a31 * b13 + a32 * b23 + a33 * b33;
}

function normalMatrixFromMat4(out: Float32Array, m: Mat4): number {
	const a00 = m[0], a01 = m[4], a02 = m[8];
	const a10 = m[1], a11 = m[5], a12 = m[9];
	const a20 = m[2], a21 = m[6], a22 = m[10];

	const c00 = a11 * a22 - a12 * a21;
	const c01 = -(a10 * a22 - a12 * a20);
	const c02 = a10 * a21 - a11 * a20;

	const c10 = -(a01 * a22 - a02 * a21);
	const c11 = a00 * a22 - a02 * a20;
	const c12 = -(a00 * a21 - a01 * a20);

	const c20 = a01 * a12 - a02 * a11;
	const c21 = -(a00 * a12 - a02 * a10);
	const c22 = a00 * a11 - a01 * a10;

	const det = a00 * c00 + a01 * c01 + a02 * c02;
	const invDet = Math.abs(det) > 1e-12 ? 1 / det : 0;

	// Transpose of inverse = cofactor / det (column-major)
	out[0] = c00 * invDet; out[1] = c10 * invDet; out[2] = c20 * invDet;
	out[3] = c01 * invDet; out[4] = c11 * invDet; out[5] = c21 * invDet;
	out[6] = c02 * invDet; out[7] = c12 * invDet; out[8] = c22 * invDet;
	return det;
}

// ============================================================================
// Scene graph
// ============================================================================

export class Object3D {
	position = new Vector3();
	rotation = new Euler();
	scale = new Vector3(1, 1, 1);
	visible = true;
	children: Object3D[] = [];
	parent: Object3D | null = null;
	readonly _local = new Float32Array(16);
	readonly _world = new Float32Array(16);

	add(child: Object3D): this {
		if (child.parent) {
			const i = child.parent.children.indexOf(child);
			if (i >= 0) child.parent.children.splice(i, 1);
		}
		child.parent = this;
		this.children.push(child);
		return this;
	}

	traverse(callback: (node: Object3D) => void): void {
		callback(this);
		for (const child of this.children) child.traverse(callback);
	}

	_updateWorld(parentWorld: Mat4 | null): void {
		composeMatrix(this._local, this.position, this.rotation, this.scale);
		if (parentWorld) multiplyMatrices(this._world, parentWorld, this._local);
		else this._world.set(this._local);
		for (const child of this.children) {
			if (child.visible) child._updateWorld(this._world);
		}
	}
}

export class Group extends Object3D {}
export class Scene extends Object3D {}

export class DirectionalLight extends Object3D {
	color: Color;
	intensity: number;
	constructor(color: ColorRepresentation = 0xffffff, intensity = 1) {
		super();
		this.color = new Color(color);
		this.intensity = intensity;
	}
}

export class HemisphereLight extends Object3D {
	color: Color;
	groundColor: Color;
	intensity: number;
	constructor(skyColor: ColorRepresentation = 0xffffff, groundColor: ColorRepresentation = 0xffffff, intensity = 1) {
		super();
		this.color = new Color(skyColor);
		this.groundColor = new Color(groundColor);
		this.intensity = intensity;
	}
}

export class OrthographicCamera extends Object3D {
	left: number;
	right: number;
	top: number;
	bottom: number;
	near: number;
	far: number;
	readonly _proj = new Float32Array(16);
	readonly _view = new Float32Array(16);
	private _target = new Vector3();

	constructor(left = -1, right = 1, top = 1, bottom = -1, near = 0.1, far = 2000) {
		super();
		this.left = left;
		this.right = right;
		this.top = top;
		this.bottom = bottom;
		this.near = near;
		this.far = far;
		this.updateProjectionMatrix();
	}

	lookAt(x: number, y: number, z: number): void {
		this._target.set(x, y, z);
		this._updateViewMatrix();
	}

	_updateViewMatrix(): void {
		const eye = this.position;
		const t = this._target;
		const zx = eye.x - t.x, zy = eye.y - t.y, zz = eye.z - t.z;
		const zLen = Math.hypot(zx, zy, zz) || 1;
		const z0 = zx / zLen, z1 = zy / zLen, z2 = zz / zLen;
		// up = (0, 1, 0)
		let x0 = z2, x1 = 0, x2 = -z0;
		const xLen = Math.hypot(x0, x1, x2) || 1;
		x0 /= xLen; x1 /= xLen; x2 /= xLen;
		const y0 = z1 * x2 - z2 * x1;
		const y1 = z2 * x0 - z0 * x2;
		const y2 = z0 * x1 - z1 * x0;

		const v = this._view;
		v[0] = x0; v[1] = y0; v[2] = z0; v[3] = 0;
		v[4] = x1; v[5] = y1; v[6] = z1; v[7] = 0;
		v[8] = x2; v[9] = y2; v[10] = z2; v[11] = 0;
		v[12] = -(x0 * eye.x + x1 * eye.y + x2 * eye.z);
		v[13] = -(y0 * eye.x + y1 * eye.y + y2 * eye.z);
		v[14] = -(z0 * eye.x + z1 * eye.y + z2 * eye.z);
		v[15] = 1;
	}

	updateProjectionMatrix(): void {
		const dx = (this.right - this.left) / 2;
		const dy = (this.top - this.bottom) / 2;
		const dz = (this.far - this.near) / 2;
		const cx = (this.right + this.left) / 2;
		const cy = (this.top + this.bottom) / 2;
		const cz = (this.far + this.near) / 2;
		const p = this._proj;
		p.fill(0);
		p[0] = 1 / dx;
		p[5] = 1 / dy;
		p[10] = -1 / dz;
		p[12] = -cx / dx;
		p[13] = -cy / dy;
		p[14] = -cz / dz;
		p[15] = 1;
	}
}

// ============================================================================
// Textures & Materials
// ============================================================================

export class CanvasTexture {
	image: HTMLCanvasElement;
	colorSpace = '';
	mapping = 0;
	_glTex: WebGLTexture | null = null;
	_gl: WebGLRenderingContext | null = null;

	constructor(canvas: HTMLCanvasElement) {
		this.image = canvas;
	}

	dispose(): void {
		if (this._gl && this._glTex) {
			this._gl.deleteTexture(this._glTex);
		}
		this._glTex = null;
		this._gl = null;
	}
}

export interface MaterialOptions {
	color?: ColorRepresentation;
	roughness?: number;
	metalness?: number;
	clearcoat?: number;
	clearcoatRoughness?: number;
	envMap?: CanvasTexture | null;
	envMapIntensity?: number;
	map?: CanvasTexture | null;
	vertexColors?: boolean;
	emissive?: ColorRepresentation;
	transparent?: boolean;
	opacity?: number;
	depthWrite?: boolean;
	side?: number;
}

export class Material {
	color: Color;
	emissive: Color;
	roughness: number;
	metalness: number;
	clearcoat: number;
	clearcoatRoughness: number;
	envMap: CanvasTexture | null;
	envMapIntensity: number;
	map: CanvasTexture | null;
	vertexColors: boolean;
	transparent: boolean;
	opacity: number;
	depthWrite: boolean;
	side: number;
	_unlit = false;
	_edgeGlow = false;
	private _onBeforeCompile?: (shader: { fragmentShader: string }) => void;

	constructor(opts: MaterialOptions = {}) {
		this.color = new Color(opts.color ?? 0xffffff);
		this.emissive = new Color(opts.emissive ?? 0x000000);
		this.roughness = opts.roughness ?? 1;
		this.metalness = opts.metalness ?? 0;
		this.clearcoat = opts.clearcoat ?? 0;
		this.clearcoatRoughness = opts.clearcoatRoughness ?? 0;
		this.envMap = opts.envMap ?? null;
		this.envMapIntensity = opts.envMapIntensity ?? 1;
		this.map = opts.map ?? null;
		this.vertexColors = opts.vertexColors ?? false;
		this.transparent = opts.transparent ?? false;
		this.opacity = opts.opacity ?? 1;
		this.depthWrite = opts.depthWrite ?? true;
		this.side = opts.side ?? FrontSide;
	}

	get onBeforeCompile() {
		return this._onBeforeCompile;
	}

	set onBeforeCompile(fn: ((shader: { fragmentShader: string }) => void) | undefined) {
		this._onBeforeCompile = fn;
		if (fn) {
			const probe = { fragmentShader: '#include <opaque_fragment>' };
			fn(probe);
			this._edgeGlow = probe.fragmentShader.includes('edge');
		}
	}

	dispose(): void {}
}

export class MeshBasicMaterial extends Material {
	constructor(opts: MaterialOptions = {}) {
		super(opts);
		this._unlit = true;
	}
}

export class MeshStandardMaterial extends Material {
	constructor(opts: MaterialOptions = {}) {
		super(opts);
	}
}

export class MeshPhysicalMaterial extends Material {
	constructor(opts: MaterialOptions = {}) {
		super(opts);
	}
}

// ============================================================================
// Geometry & Attributes
// ============================================================================

export class Float32BufferAttribute {
	array: Float32Array;
	itemSize: number;
	count: number;
	needsUpdate = true;

	constructor(array: number[] | Float32Array, itemSize: number) {
		this.array = array instanceof Float32Array ? array : new Float32Array(array);
		this.itemSize = itemSize;
		this.count = this.array.length / itemSize;
	}

	getX(i: number): number {
		return this.array[i * this.itemSize];
	}
	getY(i: number): number {
		return this.array[i * this.itemSize + 1];
	}
	getZ(i: number): number {
		return this.array[i * this.itemSize + 2];
	}
	setX(i: number, v: number): this {
		this.array[i * this.itemSize] = v;
		return this;
	}
	setY(i: number, v: number): this {
		this.array[i * this.itemSize + 1] = v;
		return this;
	}
	setZ(i: number, v: number): this {
		this.array[i * this.itemSize + 2] = v;
		return this;
	}
	setXYZ(i: number, x: number, y: number, z: number): this {
		const o = i * this.itemSize;
		this.array[o] = x;
		this.array[o + 1] = y;
		this.array[o + 2] = z;
		return this;
	}
}

interface GpuBuffers {
	gl: WebGLRenderingContext;
	pos: WebGLBuffer | null;
	norm: WebGLBuffer | null;
	uv: WebGLBuffer | null;
	col: WebGLBuffer | null;
	idx: WebGLBuffer | null;
	idxType: number;
	drawCount: number;
	indexed: boolean;
}

export class BufferGeometry {
	attributes: Record<string, Float32BufferAttribute> = {};
	index: Uint16Array | Uint32Array | null = null;
	_gpu: GpuBuffers | null = null;

	setAttribute(name: string, attr: Float32BufferAttribute): this {
		this.attributes[name] = attr;
		return this;
	}

	setIndex(indices: number[] | Uint16Array | Uint32Array): this {
		if (indices instanceof Uint16Array || indices instanceof Uint32Array) {
			this.index = indices;
		} else {
			let max = 0;
			for (let i = 0; i < indices.length; i++) if (indices[i] > max) max = indices[i];
			this.index = max > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
		}
		return this;
	}

	computeVertexNormals(): void {
		const pos = this.attributes.position;
		if (!pos) return;
		let norm = this.attributes.normal;
		if (!norm || norm.count !== pos.count) {
			norm = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
			this.attributes.normal = norm;
		}
		const nArr = norm.array;
		nArr.fill(0);
		const pArr = pos.array;

		const accumulate = (ia: number, ib: number, ic: number) => {
			const ax = pArr[ia * 3], ay = pArr[ia * 3 + 1], az = pArr[ia * 3 + 2];
			const bx = pArr[ib * 3], by = pArr[ib * 3 + 1], bz = pArr[ib * 3 + 2];
			const cx = pArr[ic * 3], cy = pArr[ic * 3 + 1], cz = pArr[ic * 3 + 2];
			const cbx = cx - bx, cby = cy - by, cbz = cz - bz;
			const abx = ax - bx, aby = ay - by, abz = az - bz;
			const nx = cby * abz - cbz * aby;
			const ny = cbz * abx - cbx * abz;
			const nz = cbx * aby - cby * abx;
			nArr[ia * 3] += nx; nArr[ia * 3 + 1] += ny; nArr[ia * 3 + 2] += nz;
			nArr[ib * 3] += nx; nArr[ib * 3 + 1] += ny; nArr[ib * 3 + 2] += nz;
			nArr[ic * 3] += nx; nArr[ic * 3 + 1] += ny; nArr[ic * 3 + 2] += nz;
		};

		if (this.index) {
			const idx = this.index;
			for (let i = 0; i < idx.length; i += 3) accumulate(idx[i], idx[i + 1], idx[i + 2]);
		} else {
			for (let i = 0; i < pos.count; i += 3) accumulate(i, i + 1, i + 2);
		}

		for (let i = 0; i < nArr.length; i += 3) {
			const len = Math.hypot(nArr[i], nArr[i + 1], nArr[i + 2]);
			if (len > 0) {
				nArr[i] /= len;
				nArr[i + 1] /= len;
				nArr[i + 2] /= len;
			}
		}
		norm.needsUpdate = true;
	}

	dispose(): void {
		if (!this._gpu) return;
		const { gl, pos, norm, uv, col, idx } = this._gpu;
		if (pos) gl.deleteBuffer(pos);
		if (norm) gl.deleteBuffer(norm);
		if (uv) gl.deleteBuffer(uv);
		if (col) gl.deleteBuffer(col);
		if (idx) gl.deleteBuffer(idx);
		this._gpu = null;
	}
}

export class Mesh<G extends BufferGeometry = BufferGeometry, M extends Material = Material> extends Object3D {
	geometry: G;
	material: M;

	constructor(geometry: G, material: M) {
		super();
		this.geometry = geometry;
		this.material = material;
	}
}

// ============================================================================
// Curves & Procedural Geometries
// ============================================================================

export class QuadraticBezierCurve3 {
	v0: Vector3;
	v1: Vector3;
	v2: Vector3;

	constructor(v0: Vector3, v1: Vector3, v2: Vector3) {
		this.v0 = v0;
		this.v1 = v1;
		this.v2 = v2;
	}

	getPoint(t: number, target = new Vector3()): Vector3 {
		const mt = 1 - t;
		const a = mt * mt, b = 2 * mt * t, c = t * t;
		return target.set(
			a * this.v0.x + b * this.v1.x + c * this.v2.x,
			a * this.v0.y + b * this.v1.y + c * this.v2.y,
			a * this.v0.z + b * this.v1.z + c * this.v2.z,
		);
	}

	getTangent(t: number, target = new Vector3()): Vector3 {
		const a = 2 * (1 - t), b = 2 * t;
		return target
			.set(
				a * (this.v1.x - this.v0.x) + b * (this.v2.x - this.v1.x),
				a * (this.v1.y - this.v0.y) + b * (this.v2.y - this.v1.y),
				a * (this.v1.z - this.v0.z) + b * (this.v2.z - this.v1.z),
			)
			.normalize();
	}
}

function catmullRom1D(t: number, p0: number, p1: number, p2: number, p3: number): number {
	const v0 = (p2 - p0) * 0.5;
	const v1 = (p3 - p1) * 0.5;
	const t2 = t * t;
	const t3 = t * t2;
	return (2 * p1 - 2 * p2 + v0 + v1) * t3 + (-3 * p1 + 3 * p2 - 2 * v0 - v1) * t2 + v0 * t + p1;
}

export class SplineCurve {
	points: Vector2[];
	constructor(points: Vector2[]) {
		this.points = points;
	}

	getPoint(t: number): Vector2 {
		const pts = this.points;
		const p = (pts.length - 1) * t;
		const intPt = Math.floor(p);
		const w = p - intPt;
		const p0 = pts[intPt === 0 ? 0 : intPt - 1];
		const p1 = pts[intPt];
		const p2 = pts[intPt > pts.length - 2 ? pts.length - 1 : intPt + 1];
		const p3 = pts[intPt > pts.length - 3 ? pts.length - 1 : intPt + 2];
		return new Vector2(catmullRom1D(w, p0.x, p1.x, p2.x, p3.x), catmullRom1D(w, p0.y, p1.y, p2.y, p3.y));
	}

	getPoints(divisions = 5): Vector2[] {
		const out: Vector2[] = [];
		for (let d = 0; d <= divisions; d++) out.push(this.getPoint(d / divisions));
		return out;
	}
}

function cubicPolyEval(x0: number, x1: number, x2: number, x3: number, dt0: number, dt1: number, dt2: number, u: number): number {
	let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
	let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
	t1 *= dt1;
	t2 *= dt1;
	const c0 = x1;
	const c1 = t1;
	const c2 = -3 * x1 + 3 * x2 - t2 - 2 * t1;
	const c3 = 2 * x1 - 2 * x2 + t2 + t1;
	const u2 = u * u;
	return c0 + c1 * u + c2 * u2 + c3 * u2 * u;
}

export class CatmullRomCurve3 {
	points: Vector3[];
	private _arcLengths: number[] | null = null;

	constructor(points: Vector3[]) {
		this.points = points;
	}

	getPoint(t: number, target = new Vector3()): Vector3 {
		const pts = this.points;
		const l = pts.length;
		if (l === 1) return target.copy(pts[0]);
		const p = (l - 1) * t;
		let intPt = Math.floor(p);
		let weight = p - intPt;
		if (weight === 0 && intPt === l - 1) {
			intPt = l - 2;
			weight = 1;
		}
		let p0: Vector3;
		if (intPt > 0) p0 = pts[intPt - 1];
		else p0 = new Vector3().subVectors(pts[0], pts[1]).addScaledVector(pts[0], 1);
		const p1 = pts[intPt];
		const p2 = pts[intPt + 1];
		let p3: Vector3;
		if (intPt + 2 < l) p3 = pts[intPt + 2];
		else p3 = new Vector3().subVectors(pts[l - 1], pts[l - 2]).addScaledVector(pts[l - 1], 1);

		// Centripetal Catmull-Rom (pow = 0.5 -> distSq ** 0.25) matching Three.js default
		let dt0 = Math.pow(p0.distanceToSquared(p1), 0.25);
		let dt1 = Math.pow(p1.distanceToSquared(p2), 0.25);
		let dt2 = Math.pow(p2.distanceToSquared(p3), 0.25);
		if (dt1 < 1e-4) dt1 = 1;
		if (dt0 < 1e-4) dt0 = dt1;
		if (dt2 < 1e-4) dt2 = dt1;

		return target.set(
			cubicPolyEval(p0.x, p1.x, p2.x, p3.x, dt0, dt1, dt2, weight),
			cubicPolyEval(p0.y, p1.y, p2.y, p3.y, dt0, dt1, dt2, weight),
			cubicPolyEval(p0.z, p1.z, p2.z, p3.z, dt0, dt1, dt2, weight),
		);
	}

	private _getArcLengths(): number[] {
		if (this._arcLengths) return this._arcLengths;
		const divisions = 200;
		const cache = [0];
		let last = this.getPoint(0);
		let sum = 0;
		for (let i = 1; i <= divisions; i++) {
			const cur = this.getPoint(i / divisions);
			sum += cur.distanceTo(last);
			cache.push(sum);
			last = cur;
		}
		this._arcLengths = cache;
		return cache;
	}

	private _uToT(u: number): number {
		const lengths = this._getArcLengths();
		const n = lengths.length;
		const target = u * lengths[n - 1];
		let low = 0, high = n - 1;
		while (low <= high) {
			const mid = (low + high) >> 1;
			if (lengths[mid] < target) low = mid + 1;
			else if (lengths[mid] > target) high = mid - 1;
			else {
				high = mid;
				break;
			}
		}
		const i = Math.max(0, Math.min(n - 2, high));
		const before = lengths[i], after = lengths[i + 1];
		const frac = after > before ? (target - before) / (after - before) : 0;
		return (i + frac) / (n - 1);
	}

	getPointAt(u: number, target = new Vector3()): Vector3 {
		return this.getPoint(this._uToT(u), target);
	}

	getTangentAt(u: number, target = new Vector3()): Vector3 {
		const t = this._uToT(u);
		const delta = 0.0001;
		const t1 = Math.max(0, t - delta);
		const t2 = Math.min(1, t + delta);
		const pt1 = this.getPoint(t1);
		const pt2 = this.getPoint(t2);
		return target.subVectors(pt2, pt1).normalize();
	}

	computeFrenetFrames(segments: number): { tangents: Vector3[]; normals: Vector3[]; binormals: Vector3[] } {
		const tangents: Vector3[] = [];
		const normals: Vector3[] = [];
		const binormals: Vector3[] = [];
		for (let i = 0; i <= segments; i++) {
			tangents.push(this.getTangentAt(i / segments));
		}
		// Initial normal perpendicular to tangents[0]
		const n0 = new Vector3();
		const t0 = tangents[0];
		const ax = Math.abs(t0.x), ay = Math.abs(t0.y), az = Math.abs(t0.z);
		if (ax <= ay && ax <= az) n0.set(1, 0, 0);
		else if (ay <= ax && ay <= az) n0.set(0, 1, 0);
		else n0.set(0, 0, 1);
		const vec = new Vector3().crossVectors(t0, n0).normalize();
		normals.push(new Vector3().crossVectors(t0, vec).normalize());
		binormals.push(new Vector3().crossVectors(t0, normals[0]).normalize());

		const axis = new Vector3();
		for (let i = 1; i <= segments; i++) {
			const prevN = normals[i - 1].clone();
			axis.crossVectors(tangents[i - 1], tangents[i]);
			const sinLen = axis.length();
			if (sinLen > 1e-5) {
				axis.normalize();
				const theta = Math.acos(Math.max(-1, Math.min(1, tangents[i - 1].dot(tangents[i]))));
				// Rodrigues rotation of prevN around axis by theta
				const c = Math.cos(theta), s = Math.sin(theta);
				const kDotV = axis.dot(prevN);
				const kCrossV = new Vector3().crossVectors(axis, prevN);
				prevN.set(
					prevN.x * c + kCrossV.x * s + axis.x * kDotV * (1 - c),
					prevN.y * c + kCrossV.y * s + axis.y * kDotV * (1 - c),
					prevN.z * c + kCrossV.z * s + axis.z * kDotV * (1 - c),
				).normalize();
			}
			normals.push(prevN);
			binormals.push(new Vector3().crossVectors(tangents[i], prevN).normalize());
		}
		return { tangents, normals, binormals };
	}
}

export class SphereGeometry extends BufferGeometry {
	constructor(radius = 1, widthSegments = 24, heightSegments = 16) {
		super();
		const ws = Math.max(3, Math.floor(widthSegments));
		const hs = Math.max(2, Math.floor(heightSegments));
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];

		for (let iy = 0; iy <= hs; iy++) {
			const v = iy / hs;
			const theta = v * PI;
			const sinT = Math.sin(theta), cosT = Math.cos(theta);
			for (let ix = 0; ix <= ws; ix++) {
				const u = ix / ws;
				const phi = u * TAU;
				const nx = -Math.cos(phi) * sinT;
				const ny = cosT;
				const nz = Math.sin(phi) * sinT;
				positions.push(nx * radius, ny * radius, nz * radius);
				normals.push(nx, ny, nz);
				uvs.push(u, 1 - v);
			}
		}

		const stride = ws + 1;
		for (let iy = 0; iy < hs; iy++) {
			for (let ix = 0; ix < ws; ix++) {
				const a = iy * stride + ix + 1;
				const b = iy * stride + ix;
				const c = (iy + 1) * stride + ix;
				const d = (iy + 1) * stride + ix + 1;
				if (iy !== 0) indices.push(a, b, d);
				if (iy !== hs - 1) indices.push(b, c, d);
			}
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

export class BoxGeometry extends BufferGeometry {
	constructor(w = 1, h = 1, d = 1) {
		super();
		const hw = w / 2, hh = h / 2, hd = d / 2;
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];
		const faces: [number[][], number[]][] = [
			[[[hw, hh, hd], [hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd]], [1, 0, 0]],
			[[[-hw, hh, -hd], [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd]], [-1, 0, 0]],
			[[[-hw, hh, -hd], [-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd]], [0, 1, 0]],
			[[[-hw, -hh, hd], [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd]], [0, -1, 0]],
			[[[-hw, hh, hd], [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd]], [0, 0, 1]],
			[[[hw, hh, -hd], [hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd]], [0, 0, -1]],
		];
		let base = 0;
		for (const [verts, n] of faces) {
			for (const v of verts) {
				positions.push(v[0], v[1], v[2]);
				normals.push(n[0], n[1], n[2]);
			}
			uvs.push(0, 1, 0, 0, 1, 0, 1, 1);
			indices.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
			base += 4;
		}
		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

export class PlaneGeometry extends BufferGeometry {
	constructor(width = 1, height = 1, widthSegments = 1, heightSegments = 1) {
		super();
		const ws = Math.floor(widthSegments);
		const hs = Math.floor(heightSegments);
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];

		for (let iy = 0; iy <= hs; iy++) {
			const y = (0.5 - iy / hs) * height;
			for (let ix = 0; ix <= ws; ix++) {
				const x = (ix / ws - 0.5) * width;
				positions.push(x, y, 0);
				normals.push(0, 0, 1);
				uvs.push(ix / ws, 1 - iy / hs);
			}
		}

		const stride = ws + 1;
		for (let iy = 0; iy < hs; iy++) {
			for (let ix = 0; ix < ws; ix++) {
				const a = ix + stride * iy;
				const b = ix + stride * (iy + 1);
				const c = ix + 1 + stride * (iy + 1);
				const d = ix + 1 + stride * iy;
				indices.push(a, b, d, b, c, d);
			}
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

export class TorusGeometry extends BufferGeometry {
	constructor(radius = 1, tube = 0.4, radialSegments = 6, tubularSegments = 36) {
		super();
		const rs = Math.floor(radialSegments);
		const ts = Math.floor(tubularSegments);
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];

		for (let j = 0; j <= rs; j++) {
			const v = (j / rs) * TAU;
			const cosV = Math.cos(v), sinV = Math.sin(v);
			for (let i = 0; i <= ts; i++) {
				const u = (i / ts) * TAU;
				const cosU = Math.cos(u), sinU = Math.sin(u);
				positions.push((radius + tube * cosV) * cosU, (radius + tube * cosV) * sinU, tube * sinV);
				normals.push(cosV * cosU, cosV * sinU, sinV);
				uvs.push(i / ts, j / rs);
			}
		}

		const stride = ts + 1;
		for (let j = 1; j <= rs; j++) {
			for (let i = 1; i <= ts; i++) {
				const a = stride * j + i - 1;
				const b = stride * (j - 1) + i - 1;
				const c = stride * (j - 1) + i;
				const d = stride * j + i;
				indices.push(a, b, d, b, c, d);
			}
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

export class TubeGeometry extends BufferGeometry {
	constructor(path: CatmullRomCurve3, tubularSegments = 24, radius = 1, radialSegments = 8, _closed = false) {
		super();
		const frames = path.computeFrenetFrames(tubularSegments);
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];
		const P = new Vector3();

		for (let i = 0; i <= tubularSegments; i++) {
			path.getPointAt(i / tubularSegments, P);
			const N = frames.normals[i];
			const B = frames.binormals[i];
			for (let j = 0; j <= radialSegments; j++) {
				const v = (j / radialSegments) * TAU;
				const sin = Math.sin(v);
				const cos = -Math.cos(v);
				const nx = cos * N.x + sin * B.x;
				const ny = cos * N.y + sin * B.y;
				const nz = cos * N.z + sin * B.z;
				const len = Math.hypot(nx, ny, nz) || 1;
				const unx = nx / len, uny = ny / len, unz = nz / len;
				normals.push(unx, uny, unz);
				positions.push(P.x + radius * unx, P.y + radius * uny, P.z + radius * unz);
				uvs.push(i / tubularSegments, j / radialSegments);
			}
		}

		const stride = radialSegments + 1;
		for (let i = 1; i <= tubularSegments; i++) {
			for (let j = 1; j <= radialSegments; j++) {
				const a = stride * (i - 1) + (j - 1);
				const b = stride * i + (j - 1);
				const c = stride * i + j;
				const d = stride * (i - 1) + j;
				indices.push(a, b, d, b, c, d);
			}
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

export class LatheGeometry extends BufferGeometry {
	constructor(points: Vector2[], segments = 12) {
		super();
		const segs = Math.max(3, Math.floor(segments));
		const n = points.length;
		const positions: number[] = [];
		const normals: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];

		// Compute 2D profile normals first for crisp, seam-free smooth revolution normals
		const profNX: number[] = [];
		const profNY: number[] = [];
		for (let j = 0; j < n; j++) {
			const prev = points[Math.max(0, j - 1)];
			const next = points[Math.min(n - 1, j + 1)];
			const dx = next.x - prev.x;
			const dy = next.y - prev.y;
			const len = Math.hypot(dx, dy) || 1;
			// Outward normal for bottom-to-top profile in +X: (dy, -dx)
			profNX.push(dy / len);
			profNY.push(-dx / len);
		}

		for (let i = 0; i <= segs; i++) {
			const phi = (i / segs) * TAU;
			const sinP = Math.sin(phi), cosP = Math.cos(phi);
			for (let j = 0; j < n; j++) {
				const pt = points[j];
				positions.push(pt.x * sinP, pt.y, pt.x * cosP);
				normals.push(profNX[j] * sinP, profNY[j], profNX[j] * cosP);
				uvs.push(i / segs, j / (n - 1));
			}
		}

		for (let i = 0; i < segs; i++) {
			for (let j = 0; j < n - 1; j++) {
				const base = j + i * n;
				const a = base;
				const b = base + n;
				const c = base + n + 1;
				const d = base + 1;
				indices.push(a, b, d, c, d, b);
			}
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.setIndex(indices);
	}
}

// 2D Shape + Ear-Clipping ExtrudeGeometry
type CurveSeg =
	| { kind: 'line'; x0: number; y0: number; x1: number; y1: number }
	| { kind: 'quad'; x0: number; y0: number; cx: number; cy: number; x1: number; y1: number };

export class Shape {
	private curves: CurveSeg[] = [];
	private curX = 0;
	private curY = 0;
	private startX = 0;
	private startY = 0;

	moveTo(x: number, y: number): this {
		this.curX = x;
		this.curY = y;
		this.startX = x;
		this.startY = y;
		return this;
	}

	lineTo(x: number, y: number): this {
		this.curves.push({ kind: 'line', x0: this.curX, y0: this.curY, x1: x, y1: y });
		this.curX = x;
		this.curY = y;
		return this;
	}

	quadraticCurveTo(cx: number, cy: number, x: number, y: number): this {
		this.curves.push({ kind: 'quad', x0: this.curX, y0: this.curY, cx, cy, x1: x, y1: y });
		this.curX = x;
		this.curY = y;
		return this;
	}

	closePath(): this {
		if (Math.hypot(this.curX - this.startX, this.curY - this.startY) > 1e-6) {
			this.lineTo(this.startX, this.startY);
		}
		return this;
	}

	getPoints(divisions = 12): Vector2[] {
		const pts: Vector2[] = [];
		for (const seg of this.curves) {
			const steps = seg.kind === 'line' ? 1 : divisions;
			for (let i = 0; i <= steps; i++) {
				const t = i / steps;
				let x: number, y: number;
				if (seg.kind === 'line') {
					x = seg.x0 + (seg.x1 - seg.x0) * t;
					y = seg.y0 + (seg.y1 - seg.y0) * t;
				} else {
					const mt = 1 - t;
					x = mt * mt * seg.x0 + 2 * mt * t * seg.cx + t * t * seg.x1;
					y = mt * mt * seg.y0 + 2 * mt * t * seg.cy + t * t * seg.y1;
				}
				const last = pts[pts.length - 1];
				if (!last || Math.hypot(last.x - x, last.y - y) > 1e-7) pts.push(new Vector2(x, y));
			}
		}
		return pts;
	}

	getSpacedPoints(divisions = 40): Vector2[] {
		const dense = this.getPoints(24);
		if (dense.length === 0) return [];
		const cum = [0];
		let total = 0;
		for (let i = 1; i < dense.length; i++) {
			total += dense[i].distanceTo(dense[i - 1]);
			cum.push(total);
		}
		const out: Vector2[] = [];
		for (let d = 0; d <= divisions; d++) {
			const target = (d / divisions) * total;
			let lo = 0, hi = cum.length - 1;
			while (lo < hi - 1) {
				const mid = (lo + hi) >> 1;
				if (cum[mid] <= target) lo = mid;
				else hi = mid;
			}
			const span = cum[hi] - cum[lo];
			const f = span > 0 ? (target - cum[lo]) / span : 0;
			out.push(new Vector2(dense[lo].x + (dense[hi].x - dense[lo].x) * f, dense[lo].y + (dense[hi].y - dense[lo].y) * f));
		}
		return out;
	}
}

function signedArea2D(pts: Vector2[]): number {
	let a = 0;
	const n = pts.length;
	for (let i = 0; i < n; i++) {
		const p = pts[i], q = pts[(i + 1) % n];
		a += p.x * q.y - q.x * p.y;
	}
	return a * 0.5;
}

function pointInTri(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
	const v0x = cx - ax, v0y = cy - ay;
	const v1x = bx - ax, v1y = by - ay;
	const v2x = px - ax, v2y = py - ay;
	const dot00 = v0x * v0x + v0y * v0y;
	const dot01 = v0x * v1x + v0y * v1y;
	const dot02 = v0x * v2x + v0y * v2y;
	const dot11 = v1x * v1x + v1y * v1y;
	const dot12 = v1x * v2x + v1y * v2y;
	const denom = dot00 * dot11 - dot01 * dot01;
	if (Math.abs(denom) < 1e-12) return false;
	const inv = 1 / denom;
	const u = (dot11 * dot02 - dot01 * dot12) * inv;
	const v = (dot00 * dot12 - dot01 * dot02) * inv;
	return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
}

function triangulateCCW(pts: Vector2[]): [number, number, number][] {
	const tris: [number, number, number][] = [];
	const idx: number[] = [];
	for (let i = 0; i < pts.length; i++) idx.push(i);
	let guard = idx.length * idx.length;
	while (idx.length > 3 && guard-- > 0) {
		let clipped = false;
		const m = idx.length;
		for (let i = 0; i < m; i++) {
			const ia = idx[(i - 1 + m) % m];
			const ib = idx[i];
			const ic = idx[(i + 1) % m];
			const a = pts[ia], b = pts[ib], c = pts[ic];
			const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
			if (cross <= 1e-9) continue;
			let inside = false;
			for (let j = 0; j < m; j++) {
				const k = idx[j];
				if (k === ia || k === ib || k === ic) continue;
				if (pointInTri(pts[k].x, pts[k].y, a.x, a.y, b.x, b.y, c.x, c.y)) {
					inside = true;
					break;
				}
			}
			if (!inside) {
				tris.push([ia, ib, ic]);
				idx.splice(i, 1);
				clipped = true;
				break;
			}
		}
		if (!clipped) break;
	}
	if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
	return tris;
}

// Matches Three.js ExtrudeGeometry getBevelVec for CCW contour (outward expansion)
function bevelVecCCW(prev: Vector2, cur: Vector2, next: Vector2): Vector2 {
	const dx1 = cur.x - prev.x, dy1 = cur.y - prev.y;
	const l1 = Math.hypot(dx1, dy1) || 1;
	// Outward normal of CCW edge (prev -> cur) is (dy1, -dx1)
	const n1x = dy1 / l1, n1y = -dx1 / l1;

	const dx2 = next.x - cur.x, dy2 = next.y - cur.y;
	const l2 = Math.hypot(dx2, dy2) || 1;
	const n2x = dy2 / l2, n2y = -dx2 / l2;

	let bx = n1x + n2x;
	let by = n1y + n2y;
	const bLen = Math.hypot(bx, by);
	if (bLen < 1e-5) return new Vector2(n1x, n1y);
	bx /= bLen;
	by /= bLen;
	const dot = bx * n1x + by * n1y;
	const scale = Math.min(2.2, 1 / Math.max(0.25, dot));
	return new Vector2(bx * scale, by * scale);
}

export interface ExtrudeOptions {
	depth?: number;
	bevelSize?: number;
	bevelThickness?: number;
	bevelSegments?: number;
	curveSegments?: number;
}

export class ExtrudeGeometry extends BufferGeometry {
	constructor(shape: Shape, opts: ExtrudeOptions = {}) {
		super();
		const depth = opts.depth ?? 1;
		const bevelSize = opts.bevelSize ?? 0;
		const bevelThickness = opts.bevelThickness ?? 0;
		const curveSegments = opts.curveSegments ?? 6;

		let contour = shape.getPoints(curveSegments);
		if (contour.length > 1 && contour[0].distanceTo(contour[contour.length - 1]) < 1e-5) {
			contour.pop();
		}
		if (signedArea2D(contour) < 0) contour = contour.reverse();
		const n = contour.length;

		const expanded: Vector2[] = [];
		for (let i = 0; i < n; i++) {
			const bv = bevelVecCCW(contour[(i - 1 + n) % n], contour[i], contour[(i + 1) % n]);
			expanded.push(new Vector2(contour[i].x + bv.x * bevelSize, contour[i].y + bv.y * bevelSize));
		}

		const positions: number[] = [];
		const uvs: number[] = [];
		const pushTri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
			positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
			uvs.push(a[0], a[1], b[0], b[1], c[0], c[1]);
		};
		const pushQuad = (
			a: [number, number, number],
			b: [number, number, number],
			c: [number, number, number],
			d: [number, number, number],
		) => {
			pushTri(a, b, c);
			pushTri(a, c, d);
		};

		const zBackCap = -bevelThickness;
		const zBackWall = 0;
		const zFrontWall = depth;
		const zFrontCap = depth + bevelThickness;

		const tris = triangulateCCW(contour);
		// Front cap (+Z)
		for (const [ia, ib, ic] of tris) {
			const a = contour[ia], b = contour[ib], c = contour[ic];
			pushTri([a.x, a.y, zFrontCap], [b.x, b.y, zFrontCap], [c.x, c.y, zFrontCap]);
		}
		// Back cap (-Z)
		for (const [ia, ib, ic] of tris) {
			const a = contour[ia], b = contour[ib], c = contour[ic];
			pushTri([a.x, a.y, zBackCap], [c.x, c.y, zBackCap], [b.x, b.y, zBackCap]);
		}

		// Side walls & bevels (CCW outer perimeter: p_i -> p_{i+1})
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n;
			const ci = contour[i], cj = contour[j];
			const ei = expanded[i], ej = expanded[j];

			if (bevelSize > 0 || bevelThickness > 0) {
				// Front bevel: expanded@depth -> contour@(depth+bevel)
				pushQuad(
					[ei.x, ei.y, zFrontWall],
					[ej.x, ej.y, zFrontWall],
					[cj.x, cj.y, zFrontCap],
					[ci.x, ci.y, zFrontCap],
				);
				// Back bevel: contour@(-bevel) -> expanded@0
				pushQuad(
					[ci.x, ci.y, zBackCap],
					[cj.x, cj.y, zBackCap],
					[ej.x, ej.y, zBackWall],
					[ei.x, ei.y, zBackWall],
				);
			}
			// Main side wall: expanded@0 -> expanded@depth
			pushQuad(
				[ei.x, ei.y, zBackWall],
				[ej.x, ej.y, zBackWall],
				[ej.x, ej.y, zFrontWall],
				[ei.x, ei.y, zFrontWall],
			);
		}

		this.setAttribute('position', new Float32BufferAttribute(positions, 3));
		this.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
		this.computeVertexNormals();
	}
}

// ============================================================================
// WebGL2 / WebGL1 PBR Shader & Renderer
// ============================================================================

const VS_GL2 = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform mat3 uNormalMat;
uniform float uUseVertexColor;

out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec2 vUv;
out vec3 vColor;

void main() {
	vec4 wp = uModel * vec4(aPos, 1.0);
	vWorldPos = wp.xyz;
	vWorldNorm = normalize(uNormalMat * aNorm);
	vUv = aUv;
	vColor = mix(vec3(1.0), aColor, uUseVertexColor);
	gl_Position = uProj * uView * wp;
}`;

const FS_GL2 = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec2 vUv;
in vec3 vColor;

uniform vec3 uCamPos;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uRoughness;
uniform float uMetalness;
uniform float uClearcoat;
uniform float uClearcoatRoughness;
uniform float uOpacity;
uniform float uEnvIntensity;
uniform float uUseMap;
uniform float uUseEnv;
uniform float uUnlit;
uniform float uEdgeGlow;
uniform float uDoubleSide;

uniform sampler2D uMap;
uniform sampler2D uEnvMap;

uniform vec3 uDirDir[2];
uniform vec3 uDirCol[2];
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;

out vec4 fragColor;

const float PI = 3.14159265359;
const float INV_PI = 0.31830988618;

vec3 srgbToLinear(vec3 c) {
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
	vec3 cl = clamp(c, 0.0, 1.0);
	return mix(cl * 12.92, 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), cl));
}

vec2 equirectUv(vec3 d) {
	float u = atan(d.z, d.x) / (2.0 * PI) + 0.5;
	float v = asin(clamp(d.y, -1.0, 1.0)) * INV_PI + 0.5;
	return vec2(u, v);
}

vec3 sampleEnv(vec3 dir, float rough) {
	// Smooth roughness-filtered equirectangular lookup via mipmaps
	float lod = rough * 5.2;
	vec3 s = textureLod(uEnvMap, equirectUv(dir), lod).rgb;
	return srgbToLinear(s);
}

vec3 F_Schlick(vec3 f0, float cosTheta) {
	float f = exp2((-5.55473 * cosTheta - 6.98316) * cosTheta);
	return f0 + (1.0 - f0) * f;
}

vec3 F_SchlickRoughness(vec3 f0, float cosTheta, float rough) {
	return f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

float D_GGX(float ndh, float a2) {
	float d = ndh * ndh * (a2 - 1.0) + 1.0;
	return a2 * INV_PI / max(d * d, 1e-6);
}

float V_GGX(float ndl, float ndv, float a2) {
	float gv = ndl * sqrt(ndv * ndv * (1.0 - a2) + a2);
	float gl = ndv * sqrt(ndl * ndl * (1.0 - a2) + a2);
	return 0.5 / max(gv + gl, 1e-5);
}

vec3 brdfGGX(vec3 N, vec3 V, vec3 L, vec3 f0, float rough) {
	vec3 H = normalize(L + V);
	float ndl = max(dot(N, L), 0.0);
	float ndv = max(dot(N, V), 1e-4);
	float ndh = max(dot(N, H), 0.0);
	float vdh = max(dot(V, H), 0.0);
	float a = max(rough * rough, 0.002);
	float a2 = a * a;
	return F_Schlick(f0, vdh) * (D_GGX(ndh, a2) * V_GGX(ndl, ndv, a2));
}

void main() {
	vec3 base = uColor * vColor;
	float alpha = uOpacity;
	if (uUseMap > 0.5) {
		vec4 tex = texture(uMap, vUv);
		base *= srgbToLinear(tex.rgb);
		alpha *= tex.a;
	}

	if (uUnlit > 0.5) {
		fragColor = vec4(linearToSrgb(base), alpha);
		return;
	}

	vec3 N = normalize(vWorldNorm);
	if (uDoubleSide > 0.5 && !gl_FrontFacing) N = -N;
	// Orthographic view direction (parallel to camera forward axis)
	vec3 V = normalize(uCamPos);

	float rough = clamp(uRoughness, 0.04, 1.0);
	float metal = clamp(uMetalness, 0.0, 1.0);
	vec3 diffuseCol = base * (1.0 - metal);
	vec3 f0 = mix(vec3(0.04), base, metal);

	vec3 directDiff = vec3(0.0);
	vec3 directSpec = vec3(0.0);
	vec3 ccSpec = vec3(0.0);
	float ccRough = clamp(uClearcoatRoughness, 0.04, 1.0);

	for (int i = 0; i < 2; i++) {
		vec3 L = uDirDir[i];
		float ndl = max(dot(N, L), 0.0);
		if (ndl <= 0.0) continue;
		vec3 irr = ndl * uDirCol[i];
		directDiff += irr * (diffuseCol * INV_PI);
		directSpec += irr * brdfGGX(N, V, L, f0, rough);
		if (uClearcoat > 0.0) {
			ccSpec += irr * brdfGGX(N, V, L, vec3(0.04), ccRough);
		}
	}

	// Hemisphere indirect diffuse (matches Three.js physical units)
	float hemiW = 0.5 * N.y + 0.5;
	vec3 hemiIrr = mix(uHemiGround, uHemiSky, hemiW);
	vec3 indirectDiff = hemiIrr * (diffuseCol * INV_PI);
	vec3 indirectSpec = vec3(0.0);
	vec3 ccIndirect = vec3(0.0);

	float ndv = max(dot(N, V), 1e-4);
	if (uUseEnv > 0.5) {
		vec3 R = normalize(mix(reflect(-V, N), N, rough * rough));
		vec3 envRad = sampleEnv(R, rough) * uEnvIntensity;
		vec3 envIrr = sampleEnv(N, 1.0) * uEnvIntensity;
		vec3 F = F_SchlickRoughness(f0, ndv, rough);
		indirectDiff += envIrr * diffuseCol * (1.0 - F);
		// Subtle multi-scatter + GGX IBL approximation matching Three.js PMREM energy
		float specScale = 1.0 - rough * 0.42;
		indirectSpec += envRad * F * specScale;
		if (uClearcoat > 0.0) {
			vec3 Rcc = normalize(mix(reflect(-V, N), N, ccRough * ccRough));
			vec3 envCC = sampleEnv(Rcc, ccRough) * uEnvIntensity;
			ccIndirect = envCC * F_SchlickRoughness(vec3(0.04), ndv, ccRough);
		}
	}

	vec3 outgoing = directDiff + indirectDiff + directSpec + indirectSpec + uEmissive;

	if (uClearcoat > 0.0) {
		float fcc = F_Schlick(vec3(0.04), ndv).r;
		float coat = uClearcoat;
		outgoing = outgoing * (1.0 - coat * fcc) + (ccSpec + ccIndirect) * coat;
	}

	if (uEdgeGlow > 0.5) {
		float edge = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 2.2);
		outgoing += vec3(0.62, 0.89, 1.0) * edge;
		alpha = min(1.0, alpha + edge * 0.56);
	}

	fragColor = vec4(linearToSrgb(outgoing), alpha);
}`;

// WebGL1 fallback (same shading math, using texture2D bias instead of textureLod)
const VS_GL1 = `
precision highp float;
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec2 aUv;
attribute vec3 aColor;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProj;
uniform mat3 uNormalMat;
uniform float uUseVertexColor;

varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec2 vUv;
varying vec3 vColor;

void main() {
	vec4 wp = uModel * vec4(aPos, 1.0);
	vWorldPos = wp.xyz;
	vWorldNorm = normalize(uNormalMat * aNorm);
	vUv = aUv;
	vColor = mix(vec3(1.0), aColor, uUseVertexColor);
	gl_Position = uProj * uView * wp;
}`;

const FS_GL1 = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec2 vUv;
varying vec3 vColor;

uniform vec3 uCamPos;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uRoughness;
uniform float uMetalness;
uniform float uClearcoat;
uniform float uClearcoatRoughness;
uniform float uOpacity;
uniform float uEnvIntensity;
uniform float uUseMap;
uniform float uUseEnv;
uniform float uUnlit;
uniform float uEdgeGlow;
uniform float uDoubleSide;

uniform sampler2D uMap;
uniform sampler2D uEnvMap;

uniform vec3 uDirDir[2];
uniform vec3 uDirCol[2];
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;

const float PI = 3.14159265359;
const float INV_PI = 0.31830988618;

vec3 srgbToLinear(vec3 c) {
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
	vec3 cl = clamp(c, 0.0, 1.0);
	return mix(cl * 12.92, 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), cl));
}
vec2 equirectUv(vec3 d) {
	return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) * INV_PI + 0.5);
}
vec3 sampleEnv(vec3 dir, float rough) {
	return srgbToLinear(texture2D(uEnvMap, equirectUv(dir), rough * 5.2).rgb);
}
vec3 F_Schlick(vec3 f0, float cosTheta) {
	float f = exp2((-5.55473 * cosTheta - 6.98316) * cosTheta);
	return f0 + (1.0 - f0) * f;
}
vec3 F_SchlickRoughness(vec3 f0, float cosTheta, float rough) {
	return f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}
float D_GGX(float ndh, float a2) {
	float d = ndh * ndh * (a2 - 1.0) + 1.0;
	return a2 * INV_PI / max(d * d, 1e-6);
}
float V_GGX(float ndl, float ndv, float a2) {
	float gv = ndl * sqrt(ndv * ndv * (1.0 - a2) + a2);
	float gl = ndv * sqrt(ndl * ndl * (1.0 - a2) + a2);
	return 0.5 / max(gv + gl, 1e-5);
}
vec3 brdfGGX(vec3 N, vec3 V, vec3 L, vec3 f0, float rough) {
	vec3 H = normalize(L + V);
	float ndl = max(dot(N, L), 0.0);
	float ndv = max(dot(N, V), 1e-4);
	float ndh = max(dot(N, H), 0.0);
	float vdh = max(dot(V, H), 0.0);
	float a = max(rough * rough, 0.002);
	float a2 = a * a;
	return F_Schlick(f0, vdh) * (D_GGX(ndh, a2) * V_GGX(ndl, ndv, a2));
}

void main() {
	vec3 base = uColor * vColor;
	float alpha = uOpacity;
	if (uUseMap > 0.5) {
		vec4 tex = texture2D(uMap, vUv);
		base *= srgbToLinear(tex.rgb);
		alpha *= tex.a;
	}
	if (uUnlit > 0.5) {
		gl_FragColor = vec4(linearToSrgb(base), alpha);
		return;
	}
	vec3 N = normalize(vWorldNorm);
	if (uDoubleSide > 0.5 && !gl_FrontFacing) N = -N;
	vec3 V = normalize(uCamPos);
	float rough = clamp(uRoughness, 0.04, 1.0);
	float metal = clamp(uMetalness, 0.0, 1.0);
	vec3 diffuseCol = base * (1.0 - metal);
	vec3 f0 = mix(vec3(0.04), base, metal);
	vec3 directDiff = vec3(0.0), directSpec = vec3(0.0), ccSpec = vec3(0.0);
	float ccRough = clamp(uClearcoatRoughness, 0.04, 1.0);
	for (int i = 0; i < 2; i++) {
		vec3 L = uDirDir[i];
		float ndl = max(dot(N, L), 0.0);
		if (ndl <= 0.0) continue;
		vec3 irr = ndl * uDirCol[i];
		directDiff += irr * (diffuseCol * INV_PI);
		directSpec += irr * brdfGGX(N, V, L, f0, rough);
		if (uClearcoat > 0.0) ccSpec += irr * brdfGGX(N, V, L, vec3(0.04), ccRough);
	}
	float hemiW = 0.5 * N.y + 0.5;
	vec3 indirectDiff = mix(uHemiGround, uHemiSky, hemiW) * (diffuseCol * INV_PI);
	vec3 indirectSpec = vec3(0.0), ccIndirect = vec3(0.0);
	float ndv = max(dot(N, V), 1e-4);
	if (uUseEnv > 0.5) {
		vec3 R = normalize(mix(reflect(-V, N), N, rough * rough));
		vec3 envRad = sampleEnv(R, rough) * uEnvIntensity;
		vec3 envIrr = sampleEnv(N, 1.0) * uEnvIntensity;
		vec3 F = F_SchlickRoughness(f0, ndv, rough);
		indirectDiff += envIrr * diffuseCol * (1.0 - F);
		indirectSpec += envRad * F * (1.0 - rough * 0.42);
		if (uClearcoat > 0.0) {
			vec3 Rcc = normalize(mix(reflect(-V, N), N, ccRough * ccRough));
			ccIndirect = sampleEnv(Rcc, ccRough) * uEnvIntensity * F_SchlickRoughness(vec3(0.04), ndv, ccRough);
		}
	}
	vec3 outgoing = directDiff + indirectDiff + directSpec + indirectSpec + uEmissive;
	if (uClearcoat > 0.0) {
		float fcc = F_Schlick(vec3(0.04), ndv).r;
		outgoing = outgoing * (1.0 - uClearcoat * fcc) + (ccSpec + ccIndirect) * uClearcoat;
	}
	if (uEdgeGlow > 0.5) {
		float edge = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 2.2);
		outgoing += vec3(0.62, 0.89, 1.0) * edge;
		alpha = min(1.0, alpha + edge * 0.56);
	}
	gl_FragColor = vec4(linearToSrgb(outgoing), alpha);
}`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
	const sh = gl.createShader(type)!;
	gl.shaderSource(sh, src);
	gl.compileShader(sh);
	if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
		const info = gl.getShaderInfoLog(sh) || 'Shader compile error';
		gl.deleteShader(sh);
		throw new Error(info);
	}
	return sh;
}

export interface WebGLRendererOptions {
	canvas: HTMLCanvasElement;
	alpha?: boolean;
	antialias?: boolean;
	powerPreference?: WebGLPowerPreference;
}

export class WebGLRenderer {
	private canvas: HTMLCanvasElement;
	private gl: WebGLRenderingContext;
	private isGL2: boolean;
	private program: WebGLProgram;
	private locs: Record<string, WebGLUniformLocation | null> = {};
	private attribs: { pos: number; norm: number; uv: number; col: number };
	private pixelRatio = 1;
	private dummyTex: WebGLTexture;
	private normalMat = new Float32Array(9);

	constructor(opts: WebGLRendererOptions) {
		this.canvas = opts.canvas;
		const attrs: WebGLContextAttributes = {
			alpha: opts.alpha ?? true,
			antialias: opts.antialias ?? true,
			powerPreference: opts.powerPreference ?? 'default',
			depth: true,
			premultipliedAlpha: true,
		};
		const gl2 = this.canvas.getContext('webgl2', attrs);
		const gl = gl2 ?? this.canvas.getContext('webgl', attrs);
		if (!gl) throw new Error('WebGL not supported');
		this.gl = gl;
		this.isGL2 = Boolean(gl2);
		if (!this.isGL2) gl.getExtension('OES_element_index_uint');

		const vs = compileShader(gl, gl.VERTEX_SHADER, this.isGL2 ? VS_GL2 : VS_GL1);
		const fs = compileShader(gl, gl.FRAGMENT_SHADER, this.isGL2 ? FS_GL2 : FS_GL1);
		const prog = gl.createProgram()!;
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		if (!this.isGL2) {
			gl.bindAttribLocation(prog, 0, 'aPos');
			gl.bindAttribLocation(prog, 1, 'aNorm');
			gl.bindAttribLocation(prog, 2, 'aUv');
			gl.bindAttribLocation(prog, 3, 'aColor');
		}
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			throw new Error(gl.getProgramInfoLog(prog) || 'Program link error');
		}
		this.program = prog;
		this.attribs = { pos: 0, norm: 1, uv: 2, col: 3 };

		for (const name of [
			'uModel', 'uView', 'uProj', 'uNormalMat', 'uUseVertexColor',
			'uCamPos', 'uColor', 'uEmissive', 'uRoughness', 'uMetalness',
			'uClearcoat', 'uClearcoatRoughness', 'uOpacity', 'uEnvIntensity',
			'uUseMap', 'uUseEnv', 'uUnlit', 'uEdgeGlow', 'uDoubleSide',
			'uMap', 'uEnvMap', 'uDirDir[0]', 'uDirDir[1]', 'uDirCol[0]', 'uDirCol[1]',
			'uHemiSky', 'uHemiGround',
		]) {
			this.locs[name] = gl.getUniformLocation(prog, name);
		}

		const tex = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		this.dummyTex = tex;

		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.clearColor(0, 0, 0, 0);
	}

	getContext(): WebGLRenderingContext {
		return this.gl;
	}

	setPixelRatio(ratio: number): void {
		this.pixelRatio = ratio;
	}

	setSize(width: number, height: number, updateStyle = true): void {
		const w = Math.max(1, Math.floor(width * this.pixelRatio));
		const h = Math.max(1, Math.floor(height * this.pixelRatio));
		if (this.canvas.width !== w) this.canvas.width = w;
		if (this.canvas.height !== h) this.canvas.height = h;
		if (updateStyle) {
			this.canvas.style.width = `${width}px`;
			this.canvas.style.height = `${height}px`;
		}
		this.gl.viewport(0, 0, w, h);
	}

	private uploadTexture(tex: CanvasTexture): WebGLTexture {
		if (tex._glTex) return tex._glTex;
		const gl = this.gl;
		const t = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, t);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tex.image);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		const isPow2 = (n: number) => (n & (n - 1)) === 0;
		if (this.isGL2 || (isPow2(tex.image.width) && isPow2(tex.image.height))) {
			gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		} else {
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		}
		tex._glTex = t;
		tex._gl = gl;
		return t;
	}

	private uploadGeometry(geo: BufferGeometry): GpuBuffers {
		const gl = this.gl;
		const pos = geo.attributes.position;
		const norm = geo.attributes.normal;
		const uv = geo.attributes.uv;
		const col = geo.attributes.color;

		let gpu = geo._gpu;
		if (!gpu) {
			gpu = {
				gl,
				pos: gl.createBuffer(),
				norm: norm ? gl.createBuffer() : null,
				uv: uv ? gl.createBuffer() : null,
				col: col ? gl.createBuffer() : null,
				idx: geo.index ? gl.createBuffer() : null,
				idxType: geo.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
				drawCount: geo.index ? geo.index.length : pos.count,
				indexed: Boolean(geo.index),
			};
			if (gpu.idx && geo.index) {
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.idx);
				gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.index, gl.STATIC_DRAW);
			}
			geo._gpu = gpu;
		}

		if (pos && pos.needsUpdate) {
			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.pos);
			gl.bufferData(gl.ARRAY_BUFFER, pos.array, gl.DYNAMIC_DRAW);
			pos.needsUpdate = false;
		}
		if (norm && norm.needsUpdate) {
			if (!gpu.norm) gpu.norm = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.norm);
			gl.bufferData(gl.ARRAY_BUFFER, norm.array, gl.DYNAMIC_DRAW);
			norm.needsUpdate = false;
		}
		if (uv && uv.needsUpdate) {
			if (!gpu.uv) gpu.uv = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.uv);
			gl.bufferData(gl.ARRAY_BUFFER, uv.array, gl.STATIC_DRAW);
			uv.needsUpdate = false;
		}
		if (col && col.needsUpdate) {
			if (!gpu.col) gpu.col = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.col);
			gl.bufferData(gl.ARRAY_BUFFER, col.array, gl.STATIC_DRAW);
			col.needsUpdate = false;
		}
		return gpu;
	}

	render(scene: Scene, camera: OrthographicCamera): void {
		const gl = this.gl;
		if (gl.isContextLost()) return;

		scene._updateWorld(null);
		camera._updateViewMatrix();

		const dirLights: DirectionalLight[] = [];
		let hemiLight: HemisphereLight | null = null;
		const opaque: Mesh[] = [];
		const transparent: Mesh[] = [];

		const collect = (node: Object3D) => {
			if (!node.visible) return;
			if (node instanceof DirectionalLight) dirLights.push(node);
			else if (node instanceof HemisphereLight) hemiLight = node;
			else if (node instanceof Mesh) {
				if (node.material.transparent) transparent.push(node);
				else opaque.push(node);
			}
			for (const c of node.children) collect(c);
		};
		collect(scene);

		gl.depthMask(true);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.useProgram(this.program);

		gl.uniformMatrix4fv(this.locs.uView, false, camera._view);
		gl.uniformMatrix4fv(this.locs.uProj, false, camera._proj);
		gl.uniform3f(this.locs.uCamPos, camera.position.x, camera.position.y, camera.position.z);

		for (let i = 0; i < 2; i++) {
			const dl = dirLights[i];
			if (dl) {
				const len = dl.position.length() || 1;
				gl.uniform3f(this.locs[`uDirDir[${i}]`], dl.position.x / len, dl.position.y / len, dl.position.z / len);
				gl.uniform3f(
					this.locs[`uDirCol[${i}]`],
					dl.color.r * dl.intensity,
					dl.color.g * dl.intensity,
					dl.color.b * dl.intensity,
				);
			} else {
				gl.uniform3f(this.locs[`uDirDir[${i}]`], 0, 1, 0);
				gl.uniform3f(this.locs[`uDirCol[${i}]`], 0, 0, 0);
			}
		}

		if (hemiLight) {
			const hl = hemiLight as HemisphereLight;
			gl.uniform3f(this.locs.uHemiSky, hl.color.r * hl.intensity, hl.color.g * hl.intensity, hl.color.b * hl.intensity);
			gl.uniform3f(
				this.locs.uHemiGround,
				hl.groundColor.r * hl.intensity,
				hl.groundColor.g * hl.intensity,
				hl.groundColor.b * hl.intensity,
			);
		} else {
			gl.uniform3f(this.locs.uHemiSky, 0, 0, 0);
			gl.uniform3f(this.locs.uHemiGround, 0, 0, 0);
		}

		gl.uniform1i(this.locs.uMap, 0);
		gl.uniform1i(this.locs.uEnvMap, 1);

		const drawMesh = (m: Mesh) => {
			const mat = m.material;
			const gpu = this.uploadGeometry(m.geometry);
			const det = normalMatrixFromMat4(this.normalMat, m._world);
			gl.frontFace(det < 0 ? gl.CW : gl.CCW);

			if (mat.side === DoubleSide) {
				gl.disable(gl.CULL_FACE);
			} else {
				gl.enable(gl.CULL_FACE);
				gl.cullFace(gl.BACK);
			}

			gl.depthMask(mat.depthWrite);
			gl.uniformMatrix4fv(this.locs.uModel, false, m._world);
			gl.uniformMatrix3fv(this.locs.uNormalMat, false, this.normalMat);
			gl.uniform3f(this.locs.uColor, mat.color.r, mat.color.g, mat.color.b);
			gl.uniform3f(this.locs.uEmissive, mat.emissive.r, mat.emissive.g, mat.emissive.b);
			gl.uniform1f(this.locs.uRoughness, mat.roughness);
			gl.uniform1f(this.locs.uMetalness, mat.metalness);
			gl.uniform1f(this.locs.uClearcoat, mat.clearcoat);
			gl.uniform1f(this.locs.uClearcoatRoughness, mat.clearcoatRoughness);
			gl.uniform1f(this.locs.uOpacity, mat.opacity);
			gl.uniform1f(this.locs.uEnvIntensity, mat.envMapIntensity);
			gl.uniform1f(this.locs.uUnlit, mat._unlit ? 1 : 0);
			gl.uniform1f(this.locs.uEdgeGlow, mat._edgeGlow ? 1 : 0);
			gl.uniform1f(this.locs.uDoubleSide, mat.side === DoubleSide ? 1 : 0);

			gl.activeTexture(gl.TEXTURE0);
			if (mat.map) {
				gl.bindTexture(gl.TEXTURE_2D, this.uploadTexture(mat.map));
				gl.uniform1f(this.locs.uUseMap, 1);
			} else {
				gl.bindTexture(gl.TEXTURE_2D, this.dummyTex);
				gl.uniform1f(this.locs.uUseMap, 0);
			}

			gl.activeTexture(gl.TEXTURE1);
			if (mat.envMap) {
				gl.bindTexture(gl.TEXTURE_2D, this.uploadTexture(mat.envMap));
				gl.uniform1f(this.locs.uUseEnv, 1);
			} else {
				gl.bindTexture(gl.TEXTURE_2D, this.dummyTex);
				gl.uniform1f(this.locs.uUseEnv, 0);
			}

			gl.bindBuffer(gl.ARRAY_BUFFER, gpu.pos);
			gl.enableVertexAttribArray(this.attribs.pos);
			gl.vertexAttribPointer(this.attribs.pos, 3, gl.FLOAT, false, 0, 0);

			if (gpu.norm) {
				gl.bindBuffer(gl.ARRAY_BUFFER, gpu.norm);
				gl.enableVertexAttribArray(this.attribs.norm);
				gl.vertexAttribPointer(this.attribs.norm, 3, gl.FLOAT, false, 0, 0);
			} else {
				gl.disableVertexAttribArray(this.attribs.norm);
				gl.vertexAttrib3f(this.attribs.norm, 0, 0, 1);
			}

			if (gpu.uv) {
				gl.bindBuffer(gl.ARRAY_BUFFER, gpu.uv);
				gl.enableVertexAttribArray(this.attribs.uv);
				gl.vertexAttribPointer(this.attribs.uv, 2, gl.FLOAT, false, 0, 0);
			} else {
				gl.disableVertexAttribArray(this.attribs.uv);
				gl.vertexAttrib2f(this.attribs.uv, 0, 0);
			}

			if (gpu.col && mat.vertexColors) {
				gl.bindBuffer(gl.ARRAY_BUFFER, gpu.col);
				gl.enableVertexAttribArray(this.attribs.col);
				gl.vertexAttribPointer(this.attribs.col, 3, gl.FLOAT, false, 0, 0);
				gl.uniform1f(this.locs.uUseVertexColor, 1);
			} else {
				gl.disableVertexAttribArray(this.attribs.col);
				gl.vertexAttrib3f(this.attribs.col, 1, 1, 1);
				gl.uniform1f(this.locs.uUseVertexColor, 0);
			}

			if (gpu.indexed && gpu.idx) {
				gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.idx);
				gl.drawElements(gl.TRIANGLES, gpu.drawCount, gpu.idxType, 0);
			} else {
				gl.drawArrays(gl.TRIANGLES, 0, gpu.drawCount);
			}
		};

		// Opaque pass
		gl.disable(gl.BLEND);
		for (const m of opaque) drawMesh(m);

		// Transparent pass (preserve scene graph order, matching Three.js when depth-sorted ties occur)
		if (transparent.length > 0) {
			gl.enable(gl.BLEND);
			gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			for (const m of transparent) drawMesh(m);
		}
		gl.depthMask(true);
	}

	dispose(): void {
		const gl = this.gl;
		if (!gl.isContextLost()) {
			gl.deleteTexture(this.dummyTex);
			gl.deleteProgram(this.program);
		}
	}

	forceContextLoss(): void {
		const ext = this.gl.getExtension('WEBGL_lose_context');
		ext?.loseContext();
	}
}

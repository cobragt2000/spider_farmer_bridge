// The part of three.js (r128, shipped beside the bundle as three.min.js) the PPFD
// scene uses, and its lazy loader.
//
// three.min.js is loaded once: one module-level promise is shared by
// all cards; an already-present window.THREE is used as is.
import { THREE_URL } from "../../core/variant";

export interface Vec3 { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown }
export interface Disposable { dispose(): void }
export interface Texture extends Disposable {
  needsUpdate?: boolean; magFilter?: number; minFilter?: number; generateMipmaps?: boolean; anisotropy?: number;
}
export interface Material extends Disposable { map?: Texture | null }
export interface Geometry extends Disposable {
  setAttribute(name: string, attr: unknown): unknown;
  setIndex(index: number[]): unknown;
  computeVertexNormals(): void;
  setFromPoints(points: Vec3[]): Geometry;
}
export interface Object3D {
  position: Vec3;
  scale: Vec3;
  rotation: { x: number; y: number; z: number };
  add(...objects: Object3D[]): unknown;
  traverse(fn: (o: Object3D) => void): void;
  geometry?: Geometry;
  material?: Material | Material[];
  isSprite?: boolean;
  renderOrder?: number;
  visible?: boolean;
}
export interface LineObject extends Object3D { computeLineDistances(): unknown }
export interface SceneObject extends Object3D { background: unknown; remove(o: Object3D): unknown }
export interface CameraObject extends Object3D {
  aspect: number;
  fov: number;
  near: number;
  far: number;
  updateProjectionMatrix(): void;
  lookAt(x: number, y: number, z: number): void;
}
export interface Renderer extends Disposable {
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setPixelRatio(ratio: number): void;
  setClearColor?(color: number, alpha?: number): void;
  render(scene: SceneObject, camera: CameraObject): void;
}

export interface MaterialOptions {
  color?: number; side?: number; transparent?: boolean; opacity?: number;
  roughness?: number; metalness?: number; vertexColors?: boolean;
  dashSize?: number; gapSize?: number; map?: Texture; depthTest?: boolean; depthWrite?: boolean;
  blending?: number; sizeAttenuation?: boolean; flatShading?: boolean;
}

type Ctor<A extends unknown[], R> = new (...args: A) => R;

export interface ThreeLib {
  Scene: Ctor<[], SceneObject>;
  Color: Ctor<[number], unknown>;
  PerspectiveCamera: Ctor<[number, number, number, number], CameraObject>;
  WebGLRenderer: Ctor<[{ canvas: HTMLCanvasElement; antialias?: boolean; alpha?: boolean; powerPreference?: string }], Renderer>;
  AmbientLight: Ctor<[number, number], Object3D>;
  HemisphereLight: Ctor<[number, number, number], Object3D>;
  DirectionalLight: Ctor<[number, number], Object3D>;
  PointLight: Ctor<[number, number, number, number?], Object3D>;
  Group: Ctor<[], Object3D>;
  Vector3: Ctor<[number, number, number], Vec3>;
  BufferGeometry: Ctor<[], Geometry>;
  ConeGeometry: Ctor<[number, number, number], Geometry>;
  Float32BufferAttribute: Ctor<[number[], number], unknown>;
  LineBasicMaterial: Ctor<[MaterialOptions], Material>;
  LineDashedMaterial: Ctor<[MaterialOptions], Material>;
  MeshStandardMaterial: Ctor<[MaterialOptions], Material>;
  MeshBasicMaterial: Ctor<[MaterialOptions], Material>;
  SpriteMaterial: Ctor<[MaterialOptions], Material>;
  Mesh: Ctor<[Geometry, Material], Object3D>;
  Line: Ctor<[Geometry, Material], LineObject>;
  LineSegments: Ctor<[Geometry, Material], Object3D>;
  Sprite: Ctor<[Material], Object3D>;
  CanvasTexture: Ctor<[HTMLCanvasElement], Texture>;
  DataTexture: Ctor<[Uint8Array, number, number, number], Texture>;
  FrontSide: number;
  BackSide: number;
  DoubleSide: number;
  NormalBlending: number;
  AdditiveBlending: number;
  LinearFilter: number;
  RGBAFormat: number;
}

type ThreeWindow = Window & { THREE?: ThreeLib };

/** window.THREE when three.js is already loaded. */
export function presentThree(): ThreeLib | undefined {
  return (window as unknown as ThreeWindow).THREE;
}

/**
 * URL of three.min.js beside this bundle: the module's own URL (import.meta.url),
 * else the bundle's <script src>, else
 * the integration's static path.
 */
export function threeSrc(moduleUrl: string | undefined = import.meta.url): string {
  try {
    if (moduleUrl && /^https?:/i.test(moduleUrl)) return new URL("three.min.js", moduleUrl).href;
  } catch { /* not a URL */ }
  try {
    const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]"));
    const self = scripts.find((s) => /spider-farmer-card-dev\.js/.test(s.src))
      || scripts.find((s) => /spider-farmer-card\.js/.test(s.src));
    if (self && self.src) return self.src.replace(/[^/]*$/, "three.min.js");
  } catch { /* fall back to the integration's served path */ }
  return THREE_URL;
}

let loading: Promise<ThreeLib> | null = null;

/** Load three.js once for all cards (resolves at once when window.THREE exists). */
export function loadThree(): Promise<ThreeLib> {
  const have = presentThree();
  if (have) return Promise.resolve(have);
  if (!loading) {
    loading = new Promise<ThreeLib>((resolve, reject) => {
      const sc = document.createElement("script");
      sc.src = threeSrc();
      sc.onload = () => {
        const T = presentThree();
        if (T) resolve(T);
        else { loading = null; reject(new Error("three.min.js loaded without window.THREE")); }
      };
      sc.onerror = () => {
        loading = null; // a later card may retry
        reject(new Error(`could not load ${sc.src}`));
      };
      document.head.appendChild(sc);
    });
  }
  return loading;
}

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_SCALE, LIGHTING_PRESETS } from './cityPresets';
import { createHouseInterior, HouseInteriorHandle } from './houseInterior';
import { CityAmbientAudio, createLivingCity } from './livingCity';

interface CityViewportProps {
  onModelLoaded: () => void;
  onLoadProgress: (percent: number) => void;
  onLoadError: (message: string) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3Forward = new THREE.Vector3();
const _vec3Right = new THREE.Vector3();
const _steerSpinQuat = new THREE.Quaternion();
const _unitZ = new THREE.Vector3(0, 0, 1);

// Expanded spatial grid covering both the city (-186..186) and Main House on the East edge (+160..+205)
const GRID_MIN = -220;
const GRID_RES = 2.0;
const GRID_DIM = 240; // covers -220 to +260

const HOUSE_SCALE = 0.72;
const HOUSE_POS_X = 182;
const HOUSE_POS_Y = 0.22;
const HOUSE_POS_Z = -9;

const INTERIOR_SCALE = 0.63;
const INTERIOR_POS_X = 183.3;
const INTERIOR_POS_Y = 5.08;
const INTERIOR_POS_Z = -13.68;
const INTERIOR_ROT_Y = Math.PI / 2;

const CAR_SCALE = 1.05;
const CAR_PARK_X = 156.0;
const CAR_PARK_Y = 0.22;
const CAR_PARK_Z = -11.5;
const CAR_WHEEL_RADIUS = 0.366;

const TOM_HEIGHT = 1.5;
const JERRY_HEIGHT = 0.44;
const _camTarget = new THREE.Vector3();

export function CityViewport({
  onModelLoaded,
  onLoadProgress,
  onLoadError,
}: CityViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const callbacksRef = useRef({
    onModelLoaded,
    onLoadProgress,
    onLoadError,
  });
  callbacksRef.current = {
    onModelLoaded,
    onLoadProgress,
    onLoadError,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const lightCfg = LIGHTING_PRESETS.daylight;
    renderer.toneMappingExposure = lightCfg.exposure;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(lightCfg.skyColor);
    scene.fog = new THREE.FogExp2(lightCfg.skyColor, lightCfg.fogDensity);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(62, width / height, 0.12, 1600);
    camera.rotation.order = 'YXZ';

    // Spawn on the front sidewalk of the Main House framing Tom alongside his parked Speedster & House
    const walkPos = new THREE.Vector3(158.8, 0.28, -2.5);
    let walkVelY = 0;
    let walkGrounded = true;
    let walkYaw = -THREE.MathUtils.degToRad(32);
    let walkPitch = 0.02;
    let smoothedFootY = 0.28;
    let walkBobPhase = 0;
    let tomHeading = walkYaw;
    let walkCamDist = 3.7;
    let tomLeanPitch = 0;
    let tomSwayRoll = 0;
    let tomSwayYaw = 0;

    const tomGroup = new THREE.Group();
    tomGroup.position.copy(walkPos);
    const tomTiltGroup = new THREE.Group();
    tomGroup.add(tomTiltGroup);

    // Companion character Jerry (always roams playfully near Tom)
    const jerryPos = new THREE.Vector3(walkPos.x + 1.05, walkPos.y, walkPos.z - 0.65);
    let smoothedJerryY = walkPos.y;
    let jerryHeading = walkYaw;
    let jerryBobPhase = 0;
    let jerryLeanPitch = 0;
    let jerrySwayRoll = 0;
    const jerryGroup = new THREE.Group();
    jerryGroup.position.copy(jerryPos);
    const jerryTiltGroup = new THREE.Group();
    jerryGroup.add(jerryTiltGroup);

    // Player car state (1935 Auburn 851 Speedster)
    let controlMode: 'walk' | 'drive' = 'walk';
    let driveCameraMode: 'chase' | 'cockpit' = 'chase';
    const carPos = new THREE.Vector3(CAR_PARK_X, CAR_PARK_Y, CAR_PARK_Z);
    let carHeading = 0;
    let carSpeed = 0;
    let carSteer = 0;
    let wheelRoll = 0;
    let carBodyPitch = 0;
    let carBodyRoll = 0;
    let driveLookYaw = 0;
    let driveLookPitch = 0.04;
    const chaseCamPos = new THREE.Vector3(CAR_PARK_X, 2.6, CAR_PARK_Z - 6.6);

    const carGroup = new THREE.Group();
    carGroup.position.copy(carPos);
    let carTiltGroup: THREE.Group | null = null;
    let wheelLF: THREE.Object3D | null = null;
    let wheelRF: THREE.Object3D | null = null;
    let wheelLR: THREE.Object3D | null = null;
    let wheelRR: THREE.Object3D | null = null;
    let steerWheelNode: THREE.Object3D | null = null;
    let steerWheelBaseQuat: THREE.Quaternion | null = null;

    camera.position.set(
      walkPos.x + Math.sin(walkYaw) * 3.7,
      smoothedFootY + 1.55,
      walkPos.z + Math.cos(walkYaw) * 3.7,
    );
    _camTarget.set(walkPos.x, smoothedFootY + 0.86, walkPos.z);
    camera.lookAt(_camTarget);

    const hemiLight = new THREE.HemisphereLight(
      lightCfg.hemiSky,
      lightCfg.hemiGround,
      lightCfg.hemiIntensity,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      lightCfg.keyColor,
      lightCfg.keyIntensity,
    );
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 520;
    const shadowRadius = 90;
    keyLight.shadow.camera.left = -shadowRadius;
    keyLight.shadow.camera.right = shadowRadius;
    keyLight.shadow.camera.top = shadowRadius;
    keyLight.shadow.camera.bottom = -shadowRadius;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.04;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const fillLight = new THREE.DirectionalLight(
      lightCfg.fillColor,
      lightCfg.fillIntensity,
    );
    fillLight.position.set(-220, 120, -180);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(
      lightCfg.rimColor,
      lightCfg.rimIntensity,
    );
    rimLight.position.set(60, 90, -260);
    scene.add(rimLight);

    const updateSunTransform = (anchorX: number, anchorZ: number) => {
      const az = THREE.MathUtils.degToRad(42);
      const el = THREE.MathUtils.degToRad(lightCfg.keyElevationDeg);
      const radius = 210;
      keyLight.target.position.set(anchorX, 0, anchorZ);
      keyLight.position.set(
        anchorX + Math.cos(el) * Math.cos(az) * radius,
        Math.sin(el) * radius,
        anchorZ + Math.cos(el) * Math.sin(az) * radius,
      );
    };
    updateSunTransform(walkPos.x, walkPos.z);

    // Seamless surrounding ground horizon
    const groundGeo = new THREE.CircleGeometry(1500, 72);
    const groundMat = new THREE.MeshStandardMaterial({
      color: lightCfg.groundColor,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.15,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.08;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const livingCity = createLivingCity(scene, isSoftwareGl);
    const ambientAudio = new CityAmbientAudio();

    const heightGrid = new Float32Array(GRID_DIM * GRID_DIM).fill(-1);
    let gridReady = false;
    let houseInterior: HouseInteriorHandle | null = null;

    const H_MIN_X = 171;
    const H_MAX_X = 195;
    const H_MIN_Z = -24;
    const H_MAX_Z = 8;
    const H_RES = 0.5;
    const H_NX = Math.ceil((H_MAX_X - H_MIN_X) / H_RES);
    const H_NZ = Math.ceil((H_MAX_Z - H_MIN_Z) / H_RES);
    const houseCells: number[][] = Array.from({ length: H_NX * H_NZ }, () => []);
    let houseTriData = new Float32Array(0);
    let houseTriCount = 0;

    function isInHouseLot(x: number, z: number): boolean {
      return x >= H_MIN_X && x <= H_MAX_X && z >= H_MIN_Z && z <= H_MAX_Z;
    }

    function openHouseFrontDoor(houseRoot: THREE.Object3D) {
      houseRoot.updateMatrixWorld(true);
      const vA = new THREE.Vector3();
      const vB = new THREE.Vector3();
      const vC = new THREE.Vector3();

      houseRoot.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const posAttr = mesh.geometry.getAttribute('position');
        const index = mesh.geometry.index;
        if (!posAttr || !index) return;

        const mat = mesh.matrixWorld;
        const triCount = Math.floor(index.count / 3);
        const kept: number[] = [];
        kept.length = 0;
        let removed = 0;

        for (let t = 0; t < triCount; t++) {
          const i0 = index.getX(t * 3);
          const i1 = index.getX(t * 3 + 1);
          const i2 = index.getX(t * 3 + 2);
          vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mat);
          vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mat);
          vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mat);

          const minX = Math.min(vA.x, vB.x, vC.x);
          const maxX = Math.max(vA.x, vB.x, vC.x);
          const minY = Math.min(vA.y, vB.y, vC.y);
          const maxY = Math.max(vA.y, vB.y, vC.y);
          const minZ = Math.min(vA.z, vB.z, vC.z);
          const maxZ = Math.max(vA.z, vB.z, vC.z);

          const isNorthDoorLeaf =
            minX >= 177.88 &&
            maxX <= 179.34 &&
            minZ >= -19.38 &&
            maxZ <= -19.16 &&
            minY >= 5.55 &&
            maxY <= 7.48;

          if (isNorthDoorLeaf) {
            removed++;
            continue;
          }
          kept.push(i0, i1, i2);
        }

        if (removed > 0) {
          mesh.geometry.setIndex(kept);
        }
      });
    }

    function buildHouseWalkGrid(roots: THREE.Object3D[]) {
      const vA = new THREE.Vector3();
      const vB = new THREE.Vector3();
      const vC = new THREE.Vector3();
      const e1 = new THREE.Vector3();
      const e2 = new THREE.Vector3();
      const norm = new THREE.Vector3();
      const data: number[] = [];

      for (const houseRoot of roots) {
        houseRoot.updateMatrixWorld(true);
        houseRoot.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const mesh = obj as THREE.Mesh;
          const posAttr = mesh.geometry.getAttribute('position');
          if (!posAttr) return;
          const index = mesh.geometry.index;
          const mat = mesh.matrixWorld;
          const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);

          for (let t = 0; t < triCount; t++) {
            const i0 = index ? index.getX(t * 3) : t * 3;
            const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
            const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

            vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mat);
            vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mat);
            vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mat);

            const minX = Math.min(vA.x, vB.x, vC.x);
            const maxX = Math.max(vA.x, vB.x, vC.x);
            const minY = Math.min(vA.y, vB.y, vC.y);
            const maxY = Math.max(vA.y, vB.y, vC.y);
            const minZ = Math.min(vA.z, vB.z, vC.z);
            const maxZ = Math.max(vA.z, vB.z, vC.z);

            if (maxX < H_MIN_X || minX > H_MAX_X || maxZ < H_MIN_Z || minZ > H_MAX_Z) {
              continue;
            }

            e1.subVectors(vB, vA);
            e2.subVectors(vC, vA);
            norm.crossVectors(e1, e2);
            const nlen = norm.length() || 1;
            const absNy = Math.abs(norm.y) / nlen;

            const triIdx = houseTriCount++;
            data.push(
              vA.x, vA.y, vA.z,
              vB.x, vB.y, vB.z,
              vC.x, vC.y, vC.z,
              minX, maxX, minY, maxY, minZ, maxZ, absNy,
            );

            const gx0 = Math.max(0, Math.floor((minX - H_MIN_X) / H_RES));
            const gx1 = Math.min(H_NX - 1, Math.floor((maxX - H_MIN_X) / H_RES));
            const gz0 = Math.max(0, Math.floor((minZ - H_MIN_Z) / H_RES));
            const gz1 = Math.min(H_NZ - 1, Math.floor((maxZ - H_MIN_Z) / H_RES));
            for (let gz = gz0; gz <= gz1; gz++) {
              for (let gx = gx0; gx <= gx1; gx++) {
                houseCells[gz * H_NX + gx].push(triIdx);
              }
            }
          }
        });
      }

      houseTriData = new Float32Array(data);
    }

    function rasterizeToCollisionGrid(root: THREE.Object3D, maxTriMinY = Infinity) {
      root.updateMatrixWorld(true);
      const vA = new THREE.Vector3();
      const vB = new THREE.Vector3();
      const vC = new THREE.Vector3();

      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const posAttr = mesh.geometry.getAttribute('position');
        if (!posAttr) return;
        const index = mesh.geometry.index;
        const mat = mesh.matrixWorld;

        const triCount = index ? index.count / 3 : posAttr.count / 3;
        for (let t = 0; t < triCount; t++) {
          const i0 = index ? index.getX(t * 3) : t * 3;
          const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

          vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mat);
          vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mat);
          vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mat);

          const triMinY = Math.min(vA.y, vB.y, vC.y);
          if (triMinY > maxTriMinY) continue;

          const triMaxY = Math.max(vA.y, vB.y, vC.y);
          const minX = Math.min(vA.x, vB.x, vC.x);
          const maxX = Math.max(vA.x, vB.x, vC.x);
          const minZ = Math.min(vA.z, vB.z, vC.z);
          const maxZ = Math.max(vA.z, vB.z, vC.z);

          const gx0 = Math.max(0, Math.floor((minX - GRID_MIN) / GRID_RES));
          const gx1 = Math.min(
            GRID_DIM - 1,
            Math.floor((maxX - GRID_MIN) / GRID_RES),
          );
          const gz0 = Math.max(0, Math.floor((minZ - GRID_MIN) / GRID_RES));
          const gz1 = Math.min(
            GRID_DIM - 1,
            Math.floor((maxZ - GRID_MIN) / GRID_RES),
          );

          for (let gz = gz0; gz <= gz1; gz++) {
            for (let gx = gx0; gx <= gx1; gx++) {
              const idx = gz * GRID_DIM + gx;
              if (triMaxY > heightGrid[idx]) {
                heightGrid[idx] = triMaxY;
              }
            }
          }
        }
      });
    }

    function sampleHeightAt(x: number, z: number): number {
      if (!gridReady) return 0.28;
      const gx = Math.floor((x - GRID_MIN) / GRID_RES);
      const gz = Math.floor((z - GRID_MIN) / GRID_RES);
      if (gx < 0 || gx >= GRID_DIM || gz < 0 || gz >= GRID_DIM) return 0;
      const h = heightGrid[gz * GRID_DIM + gx];
      return h < 0 ? 0 : h;
    }

    function sampleHouseFloorPoint(x: number, z: number, refFeetY: number): number {
      let bestY = 0.22;
      const maxReachY = refFeetY + 0.72;

      if (houseInterior) {
        for (const fl of houseInterior.floorSurfaces) {
          if (
            x >= fl.minX &&
            x <= fl.maxX &&
            z >= fl.minZ &&
            z <= fl.maxZ &&
            fl.maxY <= maxReachY &&
            fl.maxY > bestY
          ) {
            bestY = fl.maxY;
          }
        }
      }

      const gx = Math.floor((x - H_MIN_X) / H_RES);
      const gz = Math.floor((z - H_MIN_Z) / H_RES);
      if (gx < 0 || gx >= H_NX || gz < 0 || gz >= H_NZ) return bestY;

      const list = houseCells[gz * H_NX + gx];
      for (let i = 0; i < list.length; i++) {
        const base = list[i] * 16;
        const absNy = houseTriData[base + 15];
        if (absNy < 0.3) continue;
        if (
          x < houseTriData[base + 9] ||
          x > houseTriData[base + 10] ||
          z < houseTriData[base + 13] ||
          z > houseTriData[base + 14]
        ) {
          continue;
        }
        const ax = houseTriData[base];
        const ay = houseTriData[base + 1];
        const az = houseTriData[base + 2];
        const bx = houseTriData[base + 3];
        const by = houseTriData[base + 4];
        const bz = houseTriData[base + 5];
        const cx = houseTriData[base + 6];
        const cy = houseTriData[base + 7];
        const cz = houseTriData[base + 8];

        const v0x = cx - ax;
        const v0z = cz - az;
        const v1x = bx - ax;
        const v1z = bz - az;
        const v2x = x - ax;
        const v2z = z - az;
        const d00 = v0x * v0x + v0z * v0z;
        const d01 = v0x * v1x + v0z * v1z;
        const d11 = v1x * v1x + v1z * v1z;
        const d20 = v2x * v0x + v2z * v0z;
        const d21 = v2x * v1x + v2z * v1z;
        const denom = d00 * d11 - d01 * d01;
        if (Math.abs(denom) < 1e-8) continue;
        const u = (d11 * d20 - d01 * d21) / denom;
        const v = (d00 * d21 - d01 * d20) / denom;
        if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) {
          const hitY = ay + u * (cy - ay) + v * (by - ay);
          if (hitY <= maxReachY && hitY > bestY) {
            bestY = hitY;
          }
        }
      }

      return bestY;
    }

    function sampleHouseFloorY(x: number, z: number, refFeetY: number): number {
      const f = 0.14;
      let y = sampleHouseFloorPoint(x, z, refFeetY);
      const y1 = sampleHouseFloorPoint(x + f, z, refFeetY);
      if (y1 > y) y = y1;
      const y2 = sampleHouseFloorPoint(x - f, z, refFeetY);
      if (y2 > y) y = y2;
      const y3 = sampleHouseFloorPoint(x, z + f, refFeetY);
      if (y3 > y) y = y3;
      const y4 = sampleHouseFloorPoint(x, z - f, refFeetY);
      if (y4 > y) y = y4;
      return y;
    }

    function sampleWalkSurfaceY(x: number, z: number, refFeetY: number): number {
      if (isInHouseLot(x, z) && houseTriCount > 0) {
        return sampleHouseFloorY(x, z, refFeetY);
      }
      const raw = sampleHeightAt(x, z);
      return raw <= refFeetY + 0.95 ? raw : refFeetY;
    }

    function isHouseWallBlocked(x: number, z: number, feetY: number): boolean {
      const r = 0.24;
      const inFlatRoom =
        feetY >= 4.95 &&
        x >= 177.05 &&
        x <= 188.35 &&
        z >= -18.35 &&
        z <= -2.05;
      const bandMinY = inFlatRoom ? feetY + 0.26 : feetY + 0.8;
      const bandMaxY = feetY + 1.56;

      if (houseInterior) {
        for (const box of houseInterior.obstacleBoxes) {
          if (
            box.maxY > feetY + 0.28 &&
            box.minY < bandMaxY &&
            x + r > box.minX &&
            x - r < box.maxX &&
            z + r > box.minZ &&
            z - r < box.maxZ
          ) {
            return true;
          }
        }
      }

      const gx0 = Math.max(0, Math.floor((x - r - H_MIN_X) / H_RES));
      const gx1 = Math.min(H_NX - 1, Math.floor((x + r - H_MIN_X) / H_RES));
      const gz0 = Math.max(0, Math.floor((z - r - H_MIN_Z) / H_RES));
      const gz1 = Math.min(H_NZ - 1, Math.floor((z + r - H_MIN_Z) / H_RES));

      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const list = houseCells[gz * H_NX + gx];
          for (let i = 0; i < list.length; i++) {
            const base = list[i] * 16;
            const absNy = houseTriData[base + 15];
            if (absNy > 0.62) continue;
            const minY = houseTriData[base + 11];
            const maxY = houseTriData[base + 12];
            if (maxY < bandMinY || minY > bandMaxY) continue;
            if (
              x + r >= houseTriData[base + 9] &&
              x - r <= houseTriData[base + 10] &&
              z + r >= houseTriData[base + 13] &&
              z - r <= houseTriData[base + 14]
            ) {
              return true;
            }
          }
        }
      }
      return false;
    }

    function isInsideCarFootprint(x: number, z: number, pad = 0.45): boolean {
      const dx = x - carPos.x;
      const dz = z - carPos.z;
      const sinH = Math.sin(carHeading);
      const cosH = Math.cos(carHeading);
      const lx = dx * cosH - dz * sinH;
      const lz = dx * sinH + dz * cosH;
      return Math.abs(lx) < 0.92 + pad && Math.abs(lz) < 2.35 + pad;
    }

    function canWalkAt(x: number, z: number, playerFeetY: number): boolean {
      if (x < -194 || x > 224 || z < -194 || z > 194) return false;
      if (isInsideCarFootprint(x, z, 0.35)) return false;
      if (!gridReady) return true;

      if (isInHouseLot(x, z) && houseTriCount > 0) {
        const nextFloorY = sampleHouseFloorY(x, z, playerFeetY);
        if (nextFloorY > playerFeetY + 0.72) return false;
        return !isHouseWallBlocked(x, z, Math.max(playerFeetY, nextFloorY));
      }

      const bodyRadius = 0.55;
      const maxStepUp = playerFeetY + 0.95;
      return (
        sampleHeightAt(x, z) <= maxStepUp &&
        sampleHeightAt(x + bodyRadius, z) <= maxStepUp &&
        sampleHeightAt(x - bodyRadius, z) <= maxStepUp &&
        sampleHeightAt(x, z + bodyRadius) <= maxStepUp &&
        sampleHeightAt(x, z - bodyRadius) <= maxStepUp
      );
    }

    function canCarBeAt(
      x: number,
      z: number,
      heading: number,
      carGroundY: number,
    ): boolean {
      if (x < -192 || x > 220 || z < -192 || z > 192) return false;
      if (!gridReady) return true;
      const maxStepUp = carGroundY + 0.95;
      const sinH = Math.sin(heading);
      const cosH = Math.cos(heading);
      const halfW = 0.88;
      const halfL = 2.25;

      const checkCorner = (lx: number, lz: number) => {
        const wx = x + lx * cosH + lz * sinH;
        const wz = z - lx * sinH + lz * cosH;
        return sampleHeightAt(wx, wz) <= maxStepUp;
      };

      return (
        sampleHeightAt(x, z) <= maxStepUp &&
        checkCorner(halfW, halfL) &&
        checkCorner(-halfW, halfL) &&
        checkCorner(halfW, -halfL) &&
        checkCorner(-halfW, -halfL)
      );
    }

    const manager = new THREE.LoadingManager();
    manager.onProgress = (_url, loaded, total) => {
      if (total > 0) {
        callbacksRef.current.onLoadProgress(
          Math.min(99, Math.round((loaded / total) * 100)),
        );
      }
    };

    const gltfLoader = new GLTFLoader(manager);
    let loadedCityRoot: THREE.Object3D | null = null;
    let loadedHouseRoot: THREE.Object3D | null = null;
    let loadedCarRoot: THREE.Object3D | null = null;
    let loadedInteriorRoot: THREE.Object3D | null = null;
    let loadedTomRoot: THREE.Object3D | null = null;
    let loadedJerryRoot: THREE.Object3D | null = null;
    let disposed = false;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const loadGltfAsync = (url: string) =>
      new Promise<THREE.Group>((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          reject,
        );
      });

    Promise.all([
      loadGltfAsync('/models/source/city_merged.gltf'),
      loadGltfAsync('/models/house/source/Untitled.glb'),
      loadGltfAsync('/models/car/source/auburn_speedster.gltf'),
      loadGltfAsync('/models/interior/interior_20.glb'),
      loadGltfAsync('/models/character/Tom2.glb'),
      loadGltfAsync('/models/character/jerry.glb'),
    ])
      .then(([cityModel, houseModel, carModel, interiorModel, tomModel, jerryModel]) => {
        if (disposed) return;

        // 1. Center & scale City
        const rawCityBox = new THREE.Box3().setFromObject(cityModel);
        const rawCityCenter = rawCityBox.getCenter(new THREE.Vector3());
        cityModel.position.set(
          -rawCityCenter.x * CITY_SCALE,
          -rawCityBox.min.y * CITY_SCALE,
          -rawCityCenter.z * CITY_SCALE,
        );
        cityModel.scale.setScalar(CITY_SCALE);

        cityModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.roughness = 0.85;
                std.metalness = 0.04;
                std.envMapIntensity = lightCfg.envIntensity;
                std.side = THREE.DoubleSide;
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateMat);
            } else if (mesh.material) {
              calibrateMat(mesh.material);
            }
          }
        });

        // 2. Place Jason's House as the Main House on the East side of the city
        houseModel.position.set(HOUSE_POS_X, HOUSE_POS_Y, HOUSE_POS_Z);
        houseModel.scale.setScalar(HOUSE_SCALE);

        houseModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateHouseMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.roughness = 0.84;
                std.metalness = 0.04;
                std.envMapIntensity = lightCfg.envIntensity;
                std.emissiveIntensity = 0.35;
                std.side = THREE.DoubleSide;
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                if (std.emissiveMap) {
                  std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                  std.emissiveMap.anisotropy = maxAniso;
                  std.emissiveMap.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateHouseMat);
            } else if (mesh.material) {
              calibrateHouseMat(mesh.material);
            }
          }
        });

        // 3. Configure Player's 1935 Auburn 851 Speedster
        carModel.scale.setScalar(CAR_SCALE);
        carModel.updateMatrixWorld(true);
        const carRawBox = new THREE.Box3().setFromObject(carModel);
        carModel.position.y -= carRawBox.min.y;

        carModel.traverse((child) => {
          const nodeName = child.name || '';
          if (/COCKPIT_LR|RIM_BLUR|DAMAGE_GLASS/i.test(nodeName)) {
            child.visible = false;
            return;
          }

          if (nodeName === 'WHEEL_LF') {
            child.rotation.order = 'ZYX';
            wheelLF = child;
          } else if (nodeName === 'WHEEL_RF') {
            child.rotation.order = 'ZYX';
            wheelRF = child;
          } else if (nodeName === 'WHEEL_LR') {
            child.rotation.order = 'ZYX';
            wheelLR = child;
          } else if (nodeName === 'WHEEL_RR') {
            child.rotation.order = 'ZYX';
            wheelRR = child;
          } else if (nodeName === 'STEER_HR') {
            steerWheelNode = child;
            steerWheelBaseQuat = child.quaternion.clone();
          }

          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateCarMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.envMapIntensity = Math.max(std.envMapIntensity ?? 1.0, 1.25);
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                if (std.emissiveMap) {
                  std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                  std.emissiveMap.anisotropy = maxAniso;
                  std.emissiveMap.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateCarMat);
            } else if (mesh.material) {
              calibrateCarMat(mesh.material);
            }
          }
        });

        carTiltGroup = new THREE.Group();
        carTiltGroup.add(carModel);
        carGroup.add(carTiltGroup);

        // 4. Position & calibrate custom room interior (interior_20.glb) inside Jason's House
        interiorModel.position.set(
          INTERIOR_POS_X,
          INTERIOR_POS_Y,
          INTERIOR_POS_Z,
        );
        interiorModel.rotation.y = INTERIOR_ROT_Y;
        interiorModel.scale.setScalar(INTERIOR_SCALE);

        interiorModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateInteriorMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.side = THREE.DoubleSide;
                std.envMapIntensity = Math.max(std.envMapIntensity ?? 0.5, 0.55);
                if (std.emissiveIntensity > 0.65) {
                  std.emissiveIntensity = 0.65;
                }
                if (std.transparent && std.map) {
                  std.alphaTest = 0.35;
                  std.transparent = false;
                  std.depthWrite = true;
                  std.roughness = Math.max(std.roughness, 0.38);
                }
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                if (std.emissiveMap) {
                  std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
                  std.emissiveMap.anisotropy = maxAniso;
                  std.emissiveMap.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateInteriorMat);
            } else if (mesh.material) {
              calibrateInteriorMat(mesh.material);
            }
          }
        });

        // 5. Configure Main Character Tom (Tom2.glb)
        tomModel.updateMatrixWorld(true);
        const tomRawBox = new THREE.Box3().setFromObject(tomModel);
        const tomRawH = Math.max(0.1, tomRawBox.max.y - tomRawBox.min.y);
        const tomScale = TOM_HEIGHT / tomRawH;
        tomModel.scale.setScalar(tomScale);
        tomModel.rotation.y = Math.PI; // Rotate +Z face toward -Z forward direction
        tomModel.position.y = -tomRawBox.min.y * tomScale;

        tomModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateTomMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.side = THREE.DoubleSide;
                const isEye = /瞳孔|眼球/.test(std.name || '');
                std.roughness = isEye ? 0.24 : Math.max(std.roughness, 0.74);
                std.metalness = 0.02;
                std.envMapIntensity = isEye ? 0.9 : 0.45;
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateTomMat);
            } else if (mesh.material) {
              calibrateTomMat(mesh.material);
            }
          }
        });

        tomTiltGroup.add(tomModel);
        tomTiltGroup.rotation.y = tomHeading;

        // 6. Configure Companion Character Jerry (jerry.glb)
        jerryModel.updateMatrixWorld(true);
        const jerryRawBox = new THREE.Box3().setFromObject(jerryModel);
        const jerryRawH = Math.max(0.1, jerryRawBox.max.y - jerryRawBox.min.y);
        const jerryScale = JERRY_HEIGHT / jerryRawH;
        jerryModel.scale.setScalar(jerryScale);
        jerryModel.rotation.y = Math.PI; // Rotate +Z face toward -Z forward direction
        jerryModel.position.y = -jerryRawBox.min.y * jerryScale;

        jerryModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = true;

            const calibrateJerryMat = (m: THREE.Material) => {
              if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = m as THREE.MeshStandardMaterial;
                std.side = THREE.DoubleSide;
                std.roughness = Math.max(std.roughness, 0.72);
                std.metalness = 0.02;
                std.envMapIntensity = 0.5;
                if (std.map) {
                  std.map.colorSpace = THREE.SRGBColorSpace;
                  std.map.anisotropy = maxAniso;
                  std.map.needsUpdate = true;
                }
                std.needsUpdate = true;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(calibrateJerryMat);
            } else if (mesh.material) {
              calibrateJerryMat(mesh.material);
            }
          }
        });

        jerryTiltGroup.add(jerryModel);
        jerryTiltGroup.rotation.y = jerryHeading;

        // Open North front doorway & build perimeter shell + interior room
        openHouseFrontDoor(houseModel);
        houseInterior = createHouseInterior(isSoftwareGl);
        scene.add(houseInterior.group);

        loadedCityRoot = cityModel;
        loadedHouseRoot = houseModel;
        loadedCarRoot = carModel;
        loadedInteriorRoot = interiorModel;
        loadedTomRoot = tomModel;
        loadedJerryRoot = jerryModel;
        scene.add(cityModel);
        scene.add(houseModel);
        scene.add(carGroup);
        scene.add(interiorModel);
        scene.add(tomGroup);
        scene.add(jerryGroup);

        // Rasterize city + ground-level house pilings for vehicles, plus multi-layer house + interior nav for walking
        rasterizeToCollisionGrid(cityModel);
        rasterizeToCollisionGrid(houseModel, 3.2);
        buildHouseWalkGrid([houseModel, interiorModel]);
        gridReady = true;

        const carStartGround = Math.min(
          0.6,
          sampleHeightAt(carPos.x, carPos.z),
        );
        carPos.y = Math.max(0.22, carStartGround);
        carGroup.position.copy(carPos);

        const startGround = Math.min(0.66, sampleHeightAt(walkPos.x, walkPos.z));
        walkPos.y = Math.max(0.28, startGround);
        smoothedFootY = walkPos.y;
        tomGroup.position.set(walkPos.x, smoothedFootY, walkPos.z);
        jerryPos.y = sampleWalkSurfaceY(jerryPos.x, jerryPos.z, walkPos.y);
        smoothedJerryY = jerryPos.y;
        jerryGroup.position.copy(jerryPos);
        camera.position.set(
          walkPos.x + Math.sin(walkYaw) * walkCamDist,
          smoothedFootY + 1.55,
          walkPos.z + Math.cos(walkYaw) * walkCamDist,
        );
        _camTarget.set(walkPos.x, smoothedFootY + 0.86, walkPos.z);
        camera.lookAt(_camTarget);

        if (!isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        callbacksRef.current.onModelLoaded();
      })
      .catch((err) => {
        if (disposed) return;
        console.error('Failed to load 3D assets:', err);
        callbacksRef.current.onLoadError('Unable to load the 3D city models.');
      });

    const keysPressed = new Set<string>();
    let frameId = 0;
    let lastTime = performance.now();
    let elapsedTotal = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync
          ? gl.getSyncParameter(sync, gl.SYNC_STATUS)
          : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function toggleCarControl() {
      if (!loadedCarRoot) return;
      if (controlMode === 'walk') {
        const dist = Math.hypot(walkPos.x - carPos.x, walkPos.z - carPos.z);
        if (dist <= 6.5) {
          controlMode = 'drive';
          tomGroup.visible = false;
          driveLookYaw = 0;
          driveLookPitch = 0.04;
          const sinH = Math.sin(carHeading);
          const cosH = Math.cos(carHeading);
          chaseCamPos.set(
            carPos.x - sinH * 6.8,
            carPos.y + 2.55,
            carPos.z - cosH * 6.8,
          );
        }
      } else {
        const sinH = Math.sin(carHeading);
        const cosH = Math.cos(carHeading);
        // Prefer stepping out on driver's left (+X local), fallback to passenger side (-X local)
        const leftExitX = carPos.x + 1.85 * cosH;
        const leftExitZ = carPos.z - 1.85 * sinH;
        const rightExitX = carPos.x - 1.85 * cosH;
        const rightExitZ = carPos.z + 1.85 * sinH;

        const baseGround = sampleHeightAt(carPos.x, carPos.z);
        const canLeft =
          sampleHeightAt(leftExitX, leftExitZ) <= baseGround + 0.95;
        const exitX = canLeft ? leftExitX : rightExitX;
        const exitZ = canLeft ? leftExitZ : rightExitZ;

        walkPos.set(
          exitX,
          Math.max(0.22, Math.min(baseGround + 0.4, sampleHeightAt(exitX, exitZ))),
          exitZ,
        );
        smoothedFootY = walkPos.y;
        walkVelY = 0;
        walkGrounded = true;
        walkYaw = carHeading + Math.PI;
        tomHeading = walkYaw;
        walkPitch = 0.02;
        walkCamDist = 3.7;
        tomGroup.position.copy(walkPos);
        tomGroup.visible = true;
        controlMode = 'walk';
        ambientAudio.setDrivingState(false, 0);
      }
    }

    function stepScene(dt: number) {
      const clampedDt = Math.min(dt, 0.1);
      elapsedTotal += clampedDt;

      if (controlMode === 'drive') {
        // --- Driving Mode ---
        let throttle = 0;
        let steerInput = 0;
        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) throttle += 1;
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) throttle -= 1;
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) steerInput += 1;
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) steerInput -= 1;
        const handbrake = keysPressed.has('Space');

        const prevSpeed = carSpeed;
        const maxFwd = 26.0;
        const maxRev = -8.5;

        if (handbrake) {
          carSpeed = THREE.MathUtils.damp(carSpeed, 0, 7.5, clampedDt);
        } else if (throttle > 0) {
          const accel = carSpeed < 0 ? 22.0 : 12.5;
          carSpeed = Math.min(maxFwd, carSpeed + accel * clampedDt);
        } else if (throttle < 0) {
          const decel = carSpeed > 0 ? 24.0 : 9.0;
          carSpeed = Math.max(maxRev, carSpeed - decel * clampedDt);
        } else {
          carSpeed = THREE.MathUtils.damp(carSpeed, 0, 1.8, clampedDt);
          if (Math.abs(carSpeed) < 0.04) carSpeed = 0;
        }

        const speedAbs = Math.abs(carSpeed);
        const speedNorm = Math.min(1, speedAbs / maxFwd);
        const maxSteerAngle = THREE.MathUtils.lerp(0.52, 0.24, speedNorm * 0.85);
        const targetSteer = steerInput * maxSteerAngle;
        carSteer = THREE.MathUtils.damp(carSteer, targetSteer, 8.5, clampedDt);

        if (speedAbs > 0.08) {
          const wheelbase = 3.04;
          const angularVel = (carSpeed / wheelbase) * Math.tan(carSteer);
          carHeading += angularVel * clampedDt;
        }

        const sinH = Math.sin(carHeading);
        const cosH = Math.cos(carHeading);
        const moveDist = carSpeed * clampedDt;

        if (Math.abs(moveDist) > 0.00001) {
          const nextX = carPos.x + sinH * moveDist;
          const nextZ = carPos.z + cosH * moveDist;
          if (canCarBeAt(nextX, nextZ, carHeading, carPos.y)) {
            carPos.x = nextX;
            carPos.z = nextZ;
          } else if (canCarBeAt(nextX, carPos.z, carHeading, carPos.y)) {
            carPos.x = nextX;
            carSpeed *= 0.65;
          } else if (canCarBeAt(carPos.x, nextZ, carHeading, carPos.y)) {
            carPos.z = nextZ;
            carSpeed *= 0.65;
          } else {
            carSpeed *= -0.15;
          }
        }

        const rawGround = sampleHeightAt(carPos.x, carPos.z);
        const targetGroundY =
          rawGround <= carPos.y + 0.95 ? Math.max(0.22, rawGround) : carPos.y;
        carPos.y = THREE.MathUtils.damp(carPos.y, targetGroundY, 14, clampedDt);

        carGroup.position.copy(carPos);
        carGroup.rotation.y = carHeading;

        // Subtle suspension squat/dive & cornering body roll
        if (carTiltGroup) {
          const accelLong = (carSpeed - prevSpeed) / Math.max(0.001, clampedDt);
          const targetPitch = THREE.MathUtils.clamp(-accelLong * 0.0014, -0.028, 0.028);
          const targetRoll = THREE.MathUtils.clamp(
            carSteer * (carSpeed / maxFwd) * 0.08,
            -0.036,
            0.036,
          );
          carBodyPitch = THREE.MathUtils.damp(carBodyPitch, targetPitch, 9, clampedDt);
          carBodyRoll = THREE.MathUtils.damp(carBodyRoll, targetRoll, 9, clampedDt);
          carTiltGroup.rotation.x = carBodyPitch;
          carTiltGroup.rotation.z = carBodyRoll;
        }

        // Wheel rolling & steering animation
        wheelRoll += moveDist / CAR_WHEEL_RADIUS;
        if (wheelLF) {
          wheelLF.rotation.x = wheelRoll;
          wheelLF.rotation.z = -carSteer;
        }
        if (wheelRF) {
          wheelRF.rotation.x = wheelRoll;
          wheelRF.rotation.z = -carSteer;
        }
        if (wheelLR) wheelLR.rotation.x = wheelRoll;
        if (wheelRR) wheelRR.rotation.x = wheelRoll;

        if (steerWheelNode && steerWheelBaseQuat) {
          _steerSpinQuat.setFromAxisAngle(_unitZ, carSteer * 2.4);
          steerWheelNode.quaternion
            .copy(steerWheelBaseQuat)
            .multiply(_steerSpinQuat);
        }

        if (!isDraggingLook && document.pointerLockElement !== renderer.domElement) {
          driveLookYaw = THREE.MathUtils.damp(driveLookYaw, 0, 2.8, clampedDt);
        }

        if (driveCameraMode === 'cockpit') {
          // Open-top driver seat (+X left-hand drive, behind steering wheel)
          const lx = 0.34;
          const ly = 1.18;
          const lz = -0.22;
          camera.position.set(
            carPos.x + lx * cosH + lz * sinH,
            carPos.y + ly,
            carPos.z - lx * sinH + lz * cosH,
          );
          camera.rotation.set(
            driveLookPitch,
            carHeading + Math.PI + driveLookYaw,
            0,
            'YXZ',
          );
        } else {
          // Smooth 3rd-person chase camera
          const orbitHeading = carHeading + driveLookYaw;
          const camSin = Math.sin(orbitHeading);
          const camCos = Math.cos(orbitHeading);
          const chaseDist = 6.6 + speedNorm * 1.1;
          const desiredX = carPos.x - camSin * chaseDist;
          const desiredZ = carPos.z - camCos * chaseDist;
          const groundUnderCam = sampleHeightAt(desiredX, desiredZ);
          const desiredY =
            Math.max(carPos.y + 2.45, groundUnderCam + 0.7) -
            Math.sin(driveLookPitch) * 1.8;

          chaseCamPos.x = THREE.MathUtils.damp(
            chaseCamPos.x,
            desiredX,
            8.0,
            clampedDt,
          );
          chaseCamPos.y = THREE.MathUtils.damp(
            chaseCamPos.y,
            desiredY,
            7.0,
            clampedDt,
          );
          chaseCamPos.z = THREE.MathUtils.damp(
            chaseCamPos.z,
            desiredZ,
            8.0,
            clampedDt,
          );

          camera.position.copy(chaseCamPos);
          _vec3A.set(
            carPos.x + sinH * 1.8,
            carPos.y + 1.15,
            carPos.z + cosH * 1.8,
          );
          camera.lookAt(_vec3A);
        }

        updateJerryCompanion(
          clampedDt,
          carPos.x,
          carPos.y,
          carPos.z,
          carHeading + Math.PI,
          Math.abs(carSpeed),
        );
        ambientAudio.setDrivingState(true, speedNorm);
        updateSunTransform(carPos.x, carPos.z);
        livingCity.update(clampedDt, elapsedTotal, carPos);
        return;
      }

      function canJerryStep(x: number, z: number, feetY: number): boolean {
        if (!gridReady) return true;
        if (isInHouseLot(x, z) && houseTriCount > 0) {
          const nextY = sampleHouseFloorY(x, z, feetY);
          if (nextY > feetY + 0.72) return false;
          return !isHouseWallBlocked(x, z, Math.max(feetY, nextY));
        }
        return sampleHeightAt(x, z) <= feetY + 0.95;
      }

      function updateJerryCompanion(
        dt: number,
        anchorX: number,
        anchorY: number,
        anchorZ: number,
        anchorHeading: number,
        anchorSpeed: number,
      ) {
        if (!loadedJerryRoot) return;
        const distAnchor = Math.hypot(anchorX - jerryPos.x, anchorZ - jerryPos.z);
        if (
          distAnchor > 7.8 ||
          (Math.abs(jerryPos.y - anchorY) > 1.4 && distAnchor > 3.2)
        ) {
          const fallbackX = anchorX - Math.sin(anchorHeading + 0.75) * 1.1;
          const fallbackZ = anchorZ - Math.cos(anchorHeading + 0.75) * 1.1;
          if (canJerryStep(fallbackX, fallbackZ, anchorY)) {
            jerryPos.set(fallbackX, anchorY, fallbackZ);
          } else {
            jerryPos.set(anchorX, anchorY, anchorZ);
          }
          smoothedJerryY = jerryPos.y;
        }

        // Bias roam orbit slightly ahead/beside Tom so Jerry stays playfully visible in frame
        const isDriveAnchor = controlMode === 'drive';
        const roamAngle = isDriveAnchor
          ? anchorHeading - Math.PI * 0.58
          : anchorHeading + Math.sin(elapsedTotal * 0.65) * 1.15 + 0.55;
        const roamDist = isDriveAnchor
          ? 2.1
          : 1.18 + Math.sin(elapsedTotal * 1.25) * 0.34;
        let targetX = anchorX - Math.sin(roamAngle) * roamDist;
        let targetZ = anchorZ - Math.cos(roamAngle) * roamDist;

        if (!canJerryStep(targetX, targetZ, anchorY)) {
          targetX = anchorX;
          targetZ = anchorZ;
        }

        const dx = targetX - jerryPos.x;
        const dz = targetZ - jerryPos.z;
        const distTarget = Math.hypot(dx, dz);
        let jerryMoving = false;

        if (distTarget > 0.24) {
          const jerryMoveSpeed = isDriveAnchor
            ? Math.max(8.5, anchorSpeed + 2.5)
            : distTarget > 1.7
              ? 7.8
              : 4.1;
          const step = Math.min(distTarget, jerryMoveSpeed * dt);
          const dirX = dx / distTarget;
          const dirZ = dz / distTarget;

          let moved = false;
          const nextX = jerryPos.x + dirX * step;
          if (canJerryStep(nextX, jerryPos.z, jerryPos.y)) {
            jerryPos.x = nextX;
            moved = true;
          }
          const nextZ = jerryPos.z + dirZ * step;
          if (canJerryStep(jerryPos.x, nextZ, jerryPos.y)) {
            jerryPos.z = nextZ;
            moved = true;
          }

          if (!moved && distAnchor > 0.5) {
            // Slide straight toward anchor if side-target hit a tight corner
            const ax = (anchorX - jerryPos.x) / distAnchor;
            const az = (anchorZ - jerryPos.z) / distAnchor;
            const s2 = Math.min(distAnchor, jerryMoveSpeed * dt);
            if (canJerryStep(jerryPos.x + ax * s2, jerryPos.z, jerryPos.y)) {
              jerryPos.x += ax * s2;
              moved = true;
            }
            if (canJerryStep(jerryPos.x, jerryPos.z + az * s2, jerryPos.y)) {
              jerryPos.z += az * s2;
              moved = true;
            }
          }

          if (moved) {
            jerryMoving = true;
            const targetHead = Math.atan2(-dirX, -dirZ);
            const hDiff =
              ((targetHead - jerryHeading + Math.PI * 3) % (Math.PI * 2)) -
              Math.PI;
            jerryHeading += hDiff * (1 - Math.exp(-14 * dt));
          }
        } else if (distAnchor > 0.25) {
          // Turn to look cheekily at Tom when paused beside him
          const lookHead = Math.atan2(-(anchorX - jerryPos.x), -(anchorZ - jerryPos.z));
          const hDiff =
            ((lookHead - jerryHeading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          jerryHeading += hDiff * (1 - Math.exp(-6 * dt));
        }

        const jFloorY = sampleWalkSurfaceY(jerryPos.x, jerryPos.z, jerryPos.y);
        jerryPos.y = jFloorY;
        smoothedJerryY =
          Math.abs(smoothedJerryY - jerryPos.y) > 0.002
            ? THREE.MathUtils.damp(smoothedJerryY, jerryPos.y, 18, dt)
            : jerryPos.y;

        let jHop = 0;
        let jTargetLean = 0;
        let jTargetRoll = 0;
        if (jerryMoving && !prefersReducedMotion) {
          jerryBobPhase += dt * 16.5;
          jHop = Math.abs(Math.sin(jerryBobPhase)) * 0.062;
          jTargetLean = -0.14;
          jTargetRoll = Math.sin(jerryBobPhase) * 0.075;
        } else {
          jerryBobPhase = 0;
        }

        jerryLeanPitch = THREE.MathUtils.damp(jerryLeanPitch, jTargetLean, 12, dt);
        jerrySwayRoll = THREE.MathUtils.damp(jerrySwayRoll, jTargetRoll, 14, dt);
        const jBreathe = prefersReducedMotion
          ? 0
          : Math.sin(elapsedTotal * 3.6 + 1.1) * 0.02;

        jerryGroup.position.set(jerryPos.x, smoothedJerryY + jHop, jerryPos.z);
        jerryTiltGroup.rotation.set(jerryLeanPitch, jerryHeading, jerrySwayRoll, 'YXZ');
        jerryTiltGroup.scale.set(
          1 - jBreathe * 0.35,
          1 + jBreathe,
          1 - jBreathe * 0.35,
        );
      }

      // --- Walking Mode (car gently coasts to stop if exited while moving) ---
      if (Math.abs(carSpeed) > 0.02) {
        carSpeed = THREE.MathUtils.damp(carSpeed, 0, 3.2, clampedDt);
        const sinH = Math.sin(carHeading);
        const cosH = Math.cos(carHeading);
        const coastDist = carSpeed * clampedDt;
        const nextX = carPos.x + sinH * coastDist;
        const nextZ = carPos.z + cosH * coastDist;
        if (canCarBeAt(nextX, nextZ, carHeading, carPos.y)) {
          carPos.x = nextX;
          carPos.z = nextZ;
        } else {
          carSpeed = 0;
        }
        carGroup.position.copy(carPos);
        wheelRoll += coastDist / CAR_WHEEL_RADIUS;
        if (wheelLF) wheelLF.rotation.x = wheelRoll;
        if (wheelRF) wheelRF.rotation.x = wheelRoll;
        if (wheelLR) wheelLR.rotation.x = wheelRoll;
        if (wheelRR) wheelRR.rotation.x = wheelRoll;
      } else {
        carSpeed = 0;
      }

      const sinY = Math.sin(walkYaw);
      const cosY = Math.cos(walkYaw);
      _vec3Forward.set(-sinY, 0, -cosY);
      _vec3Right.set(cosY, 0, -sinY);

      let moveF = 0;
      let moveR = 0;
      if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) moveF += 1;
      if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) moveF -= 1;
      if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) moveR += 1;
      if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) moveR -= 1;

      const isSprinting =
        keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight');
      const speed = isSprinting ? 10.5 : 4.8;

      let isMoving = false;
      let moveDirX = 0;
      let moveDirZ = 0;
      if (moveF !== 0 || moveR !== 0) {
        _vec3A
          .set(0, 0, 0)
          .addScaledVector(_vec3Forward, moveF)
          .addScaledVector(_vec3Right, moveR);
        if (_vec3A.lengthSq() > 0.0001) {
          _vec3A.normalize();
          moveDirX = _vec3A.x;
          moveDirZ = _vec3A.z;
          _vec3A.multiplyScalar(speed * clampedDt);

          const nextX = walkPos.x + _vec3A.x;
          if (canWalkAt(nextX, walkPos.z, walkPos.y)) {
            walkPos.x = nextX;
          }
          const nextZ = walkPos.z + _vec3A.z;
          if (canWalkAt(walkPos.x, nextZ, walkPos.y)) {
            walkPos.z = nextZ;
          }

          isMoving = true;
        }
      }

      const groundY = sampleWalkSurfaceY(walkPos.x, walkPos.z, walkPos.y);

      if (walkGrounded && walkPos.y >= groundY && walkPos.y - groundY <= 0.36) {
        walkPos.y = groundY;
      } else if (!walkGrounded || walkPos.y > groundY + 0.01) {
        walkVelY -= 16.0 * clampedDt;
        walkPos.y += walkVelY * clampedDt;
        if (walkPos.y <= groundY) {
          walkPos.y = groundY;
          walkVelY = 0;
          walkGrounded = true;
        }
      } else {
        walkPos.y = groundY;
      }

      smoothedFootY =
        Math.abs(smoothedFootY - walkPos.y) > 0.002
          ? THREE.MathUtils.damp(smoothedFootY, walkPos.y, 18, clampedDt)
          : walkPos.y;

      // Update Tom's body heading, stride hop, lean & gentle breathing
      if (isMoving) {
        const targetHeading = Math.atan2(-moveDirX, -moveDirZ);
        const angleDiff =
          ((targetHeading - tomHeading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        tomHeading += angleDiff * (1 - Math.exp(-12 * clampedDt));
      }

      let strideHop = 0;
      let targetLean = 0;
      let targetRoll = 0;
      let targetYawSway = 0;
      if (isMoving && walkGrounded && !prefersReducedMotion) {
        walkBobPhase += clampedDt * (isSprinting ? 14.0 : 9.5);
        strideHop = Math.abs(Math.sin(walkBobPhase)) * (isSprinting ? 0.095 : 0.058);
        targetLean = isSprinting ? -0.14 : -0.075;
        targetRoll = Math.sin(walkBobPhase) * (isSprinting ? 0.065 : 0.042);
        targetYawSway = Math.cos(walkBobPhase) * (isSprinting ? 0.08 : 0.05);
      } else {
        walkBobPhase = 0;
      }

      tomLeanPitch = THREE.MathUtils.damp(tomLeanPitch, targetLean, 10, clampedDt);
      tomSwayRoll = THREE.MathUtils.damp(tomSwayRoll, targetRoll, 12, clampedDt);
      tomSwayYaw = THREE.MathUtils.damp(tomSwayYaw, targetYawSway, 12, clampedDt);

      const breathe = prefersReducedMotion
        ? 0
        : Math.sin(elapsedTotal * 2.4) * 0.012;
      tomGroup.position.set(walkPos.x, smoothedFootY + strideHop, walkPos.z);
      tomTiltGroup.rotation.set(tomLeanPitch, tomHeading + tomSwayYaw, tomSwayRoll, 'YXZ');
      tomTiltGroup.scale.set(1 - breathe * 0.35, 1 + breathe, 1 - breathe * 0.35);

      // 3rd-person full-body camera with smart indoor & wall spring-arm clearance
      const inHouseLot = isInHouseLot(walkPos.x, walkPos.z);
      const baseCamDist = inHouseLot && smoothedFootY > 4.6 ? 2.35 : 3.75;
      const elev = THREE.MathUtils.clamp(0.22 - walkPitch, -0.14, 0.78);
      const cosE = Math.cos(elev);
      const backX = Math.sin(walkYaw) * cosE;
      const backY = Math.sin(elev);
      const backZ = Math.cos(walkYaw) * cosE;

      const targetY = smoothedFootY + 0.88;
      let safeDist = baseCamDist;
      const armSteps = 6;
      for (let i = 1; i <= armSteps; i++) {
        const testDist = (baseCamDist * i) / armSteps;
        const sx = walkPos.x + backX * testDist;
        const sy = targetY + backY * testDist;
        const sz = walkPos.z + backZ * testDist;
        if (isInHouseLot(sx, sz) && houseTriCount > 0) {
          if (isHouseWallBlocked(sx, sz, Math.max(smoothedFootY, sy - 0.95))) {
            safeDist = Math.max(0.85, testDist - 0.32);
            break;
          }
        } else if (sampleHeightAt(sx, sz) > sy - 0.25) {
          safeDist = Math.max(0.95, testDist - 0.32);
          break;
        }
      }

      walkCamDist = THREE.MathUtils.damp(walkCamDist, safeDist, 16, clampedDt);
      const camX = walkPos.x + backX * walkCamDist;
      const camZ = walkPos.z + backZ * walkCamDist;
      const camFloor = sampleWalkSurfaceY(camX, camZ, smoothedFootY);
      let camY = Math.max(camFloor + 0.28, targetY + backY * walkCamDist);
      if (inHouseLot && smoothedFootY >= 4.95) {
        camY = Math.min(camY, 8.32);
      }

      camera.position.set(camX, camY, camZ);
      _camTarget.set(walkPos.x, targetY, walkPos.z);
      camera.lookAt(_camTarget);

      updateJerryCompanion(
        clampedDt,
        walkPos.x,
        smoothedFootY,
        walkPos.z,
        tomHeading,
        isMoving ? speed : 0,
      );

      ambientAudio.setDrivingState(false, 0);
      updateSunTransform(walkPos.x, walkPos.z);
      livingCity.update(clampedDt, elapsedTotal, walkPos);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      stepScene(dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    let isDraggingLook = false;
    let lastLookX = 0;
    let lastLookY = 0;
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      ambientAudio.start();
      if (e.button !== 0) return;
      downX = e.clientX;
      downY = e.clientY;
      isDraggingLook = true;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (document.pointerLockElement === renderer.domElement) {
        const sens = 0.0022;
        if (controlMode === 'drive') {
          driveLookYaw -= e.movementX * sens;
          driveLookPitch = THREE.MathUtils.clamp(
            driveLookPitch - e.movementY * sens,
            -0.65,
            0.85,
          );
        } else {
          walkYaw -= e.movementX * sens;
          walkPitch = THREE.MathUtils.clamp(
            walkPitch - e.movementY * sens,
            -0.56,
            0.36,
          );
        }
      } else if (isDraggingLook) {
        const dx = e.clientX - lastLookX;
        const dy = e.clientY - lastLookY;
        lastLookX = e.clientX;
        lastLookY = e.clientY;
        const sens = 0.0034;
        if (controlMode === 'drive') {
          driveLookYaw += dx * sens;
          driveLookPitch = THREE.MathUtils.clamp(
            driveLookPitch + dy * sens,
            -0.65,
            0.85,
          );
        } else {
          walkYaw += dx * sens;
          walkPitch = THREE.MathUtils.clamp(walkPitch + dy * sens, -0.56, 0.36);
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      isDraggingLook = false;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (
        dist < 4 &&
        e.button === 0 &&
        document.pointerLockElement !== renderer.domElement
      ) {
        try {
          const p = renderer.domElement.requestPointerLock?.() as unknown as
            | Promise<void>
            | undefined;
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        } catch {
          // Drag-to-look remains active if pointer lock is restricted
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    const handleKeyDown = (e: KeyboardEvent) => {
      ambientAudio.start();
      if (e.code === 'KeyE' || e.code === 'KeyF') {
        if (!e.repeat) {
          toggleCarControl();
        }
        return;
      }
      if (e.code === 'KeyV' && controlMode === 'drive' && !e.repeat) {
        driveCameraMode = driveCameraMode === 'chase' ? 'cockpit' : 'chase';
        driveLookYaw = 0;
        driveLookPitch = 0.04;
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (controlMode === 'walk' && walkGrounded) {
          walkVelY = 5.4;
          walkGrounded = false;
        } else if (controlMode === 'drive') {
          keysPressed.add('Space');
        }
        return;
      }
      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'ShiftLeft',
          'ShiftRight',
        ].includes(e.code)
      ) {
        keysPressed.add(e.code);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
      );
    };
    window.addEventListener('resize', handleResize);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored,
    );

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost,
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('resize', handleResize);

      ambientAudio.dispose();
      livingCity.dispose();
      houseInterior?.dispose();

      const disposeRoot = (root: THREE.Object3D | null) => {
        if (!root) return;
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.geometry.dispose();
            const disposeMat = (mat: THREE.Material) => {
              const std = mat as THREE.MeshStandardMaterial;
              std.map?.dispose();
              std.normalMap?.dispose();
              std.roughnessMap?.dispose();
              std.metalnessMap?.dispose();
              std.aoMap?.dispose();
              std.emissiveMap?.dispose();
              mat.dispose();
            };
            if (Array.isArray(m.material)) {
              m.material.forEach(disposeMat);
            } else if (m.material) {
              disposeMat(m.material);
            }
          }
        });
      };
      disposeRoot(loadedCityRoot);
      disposeRoot(loadedHouseRoot);
      disposeRoot(loadedCarRoot);
      disposeRoot(loadedInteriorRoot);
      disposeRoot(loadedTomRoot);
      disposeRoot(loadedJerryRoot);
      groundGeo.dispose();
      groundMat.dispose();
      envTexture.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={mountRef} className="h-full w-full cursor-crosshair" />
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#12161d] text-sm text-slate-300">
          WebGL context paused
        </div>
      )}
    </div>
  );
}

import * as THREE from 'three';

export interface InteriorColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface HouseInteriorHandle {
  group: THREE.Group;
  floorSurfaces: InteriorColliderBox[];
  obstacleBoxes: InteriorColliderBox[];
  dispose: () => void;
}

// World-space interior room bounds matching Jason's House (pos=(182,0.22,-9), scale=0.72)
const ROOM_MIN_X = 176.82;
const ROOM_MAX_X = 188.58;
const ROOM_MIN_Z = -19.05;
const ROOM_MAX_Z = -1.85;
const ROOM_FLOOR_Y = 5.08;
// Above interior_20.glb's 8.79m roof/ceiling while safely below Jason's 10.08m exterior roof
const ROOM_CEIL_Y = 8.95;

// Front doorway opening on North wall (connects to North veranda at y=5.62)
const DOOR_MIN_X = 177.9;
const DOOR_MAX_X = 179.32;
const DOOR_Z = -19.22;

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8b6343';
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const tone = (row % 3) * 8 - 8;
    ctx.fillStyle = `rgb(${139 + tone}, ${98 + tone}, ${65 + Math.floor(tone * 0.6)})`;
    ctx.fillRect(0, y + 1, 256, plankH - 2);
    ctx.fillStyle = 'rgba(55, 34, 18, 0.35)';
    ctx.fillRect(0, y, 256, 2);
    const seamX = ((row * 97 + 40) % 216) + 20;
    ctx.fillRect(seamX, y, 2, plankH);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHouseInterior(isSoftwareGl: boolean): HouseInteriorHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const floorSurfaces: InteriorColliderBox[] = [];
  const obstacleBoxes: InteriorColliderBox[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const woodTex = createWoodTexture();
  texs.push(woodTex);

  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.68,
      metalness: 0.04,
      envMapIntensity: 0.45,
    }),
  );
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#efe7da',
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#6b492f',
      roughness: 0.62,
      metalness: 0.05,
      envMapIntensity: 0.4,
    }),
  );
  const ceilingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f5efe6',
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.2,
    }),
  );

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    yCenter: number,
    z: number,
    mat: THREE.Material,
    collide = false,
  ) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(x, yCenter, z);
    mesh.receiveShadow = true;
    mesh.castShadow = !isSoftwareGl;
    group.add(mesh);
    if (collide) {
      obstacleBoxes.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        minY: yCenter - h / 2,
        maxY: yCenter + h / 2,
      });
    }
    return mesh;
  };

  const roomW = ROOM_MAX_X - ROOM_MIN_X;
  const roomD = ROOM_MAX_Z - ROOM_MIN_Z;
  const roomCX = (ROOM_MIN_X + ROOM_MAX_X) / 2;
  const roomCZ = (ROOM_MIN_Z + ROOM_MAX_Z) / 2;
  const wallH = ROOM_CEIL_Y - ROOM_FLOOR_Y;
  const wallCY = ROOM_FLOOR_Y + wallH / 2;

  // Base hardwood subfloor placed 2cm below interior_20.glb's floor (y=5.08) so there is zero z-fighting
  // while cleanly bridging the doorway threshold and East/South perimeter gallery.
  addBox(roomW, 0.08, roomD, roomCX, ROOM_FLOOR_Y - 0.06, roomCZ, floorMat);
  floorSurfaces.push({
    minX: ROOM_MIN_X,
    maxX: ROOM_MAX_X,
    minZ: ROOM_MIN_Z,
    maxZ: ROOM_MAX_Z,
    minY: ROOM_FLOOR_Y - 0.1,
    maxY: ROOM_FLOOR_Y + 0.02,
  });

  // Outer enclosure ceiling cap above interior_20.glb
  addBox(roomW, 0.12, roomD, roomCX, ROOM_CEIL_Y + 0.06, roomCZ, ceilingMat);

  // Outer room perimeter walls (with clean cutout for the North veranda doorway)
  addBox(roomW, wallH, 0.12, roomCX, wallCY, ROOM_MAX_Z, wallMat, true);
  addBox(0.12, wallH, roomD, ROOM_MIN_X, wallCY, roomCZ, wallMat, true);
  addBox(0.12, wallH, roomD, ROOM_MAX_X, wallCY, roomCZ, wallMat, true);

  const leftSegW = DOOR_MIN_X - ROOM_MIN_X;
  if (leftSegW > 0.05) {
    addBox(
      leftSegW,
      wallH,
      0.14,
      ROOM_MIN_X + leftSegW / 2,
      wallCY,
      ROOM_MIN_Z,
      wallMat,
      true,
    );
  }
  const rightSegW = ROOM_MAX_X - DOOR_MAX_X;
  if (rightSegW > 0.05) {
    addBox(
      rightSegW,
      wallH,
      0.14,
      DOOR_MAX_X + rightSegW / 2,
      wallCY,
      ROOM_MIN_Z,
      wallMat,
      true,
    );
  }
  const headerH = ROOM_CEIL_Y - 7.45;
  addBox(
    DOOR_MAX_X - DOOR_MIN_X + 0.12,
    headerH,
    0.16,
    (DOOR_MIN_X + DOOR_MAX_X) / 2,
    7.45 + headerH / 2,
    ROOM_MIN_Z,
    wallMat,
    false,
  );

  // Door frame & swung-open wooden door leaf
  const doorW = DOOR_MAX_X - DOOR_MIN_X;
  addBox(0.08, 1.9, 0.3, DOOR_MIN_X, ROOM_FLOOR_Y + 0.95, DOOR_Z, trimMat);
  addBox(0.08, 1.9, 0.3, DOOR_MAX_X, ROOM_FLOOR_Y + 0.95, DOOR_Z, trimMat);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(DOOR_MIN_X + 0.05, ROOM_FLOOR_Y + 0.54, DOOR_Z + 0.1);
  doorPivot.rotation.y = THREE.MathUtils.degToRad(82);
  const doorMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(doorW - 0.14, 1.82, 0.06)),
    trimMat,
  );
  doorMesh.position.set((doorW - 0.14) / 2, 0.91, 0);
  doorMesh.castShadow = !isSoftwareGl;
  doorMesh.receiveShadow = true;
  doorPivot.add(doorMesh);
  group.add(doorPivot);

  // Threshold wooden steps bridging North veranda (y=5.62) down to room floor (y=5.08)
  const stepWidth = doorW + 0.36;
  const stepCX = (DOOR_MIN_X + DOOR_MAX_X) / 2;
  addBox(stepWidth, 0.56, 0.48, stepCX, ROOM_FLOOR_Y + 0.27, -19.18, trimMat);
  floorSurfaces.push({
    minX: DOOR_MIN_X - 0.15,
    maxX: DOOR_MAX_X + 0.15,
    minZ: -19.45,
    maxZ: -18.92,
    minY: 5.5,
    maxY: 5.64,
  });
  addBox(stepWidth, 0.28, 0.44, stepCX, ROOM_FLOOR_Y + 0.14, -18.72, trimMat);
  floorSurfaces.push({
    minX: DOOR_MIN_X - 0.15,
    maxX: DOOR_MAX_X + 0.15,
    minZ: -18.95,
    maxZ: -18.48,
    minY: 5.25,
    maxY: 5.38,
  });

  // Warm interior architectural lights positioned under interior_20.glb's 8.61m ceiling
  const lightPositions: [number, number, number][] = [
    [179.4, 8.15, -16.2],
    [183.4, 8.15, -12.6],
    [186.6, 8.15, -7.5],
  ];
  for (const [lx, ly, lz] of lightPositions) {
    const pt = new THREE.PointLight('#ffdfba', 6.5, 18, 1.45);
    pt.position.set(lx, ly, lz);
    group.add(pt);
  }

  function dispose() {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
  }

  return {
    group,
    floorSurfaces,
    obstacleBoxes,
    dispose,
  };
}

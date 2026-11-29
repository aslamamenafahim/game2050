import * as THREE from 'three';

export interface LivingCityUpdate {
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3) => void;
  dispose: () => void;
}

interface Waypoint {
  x: number;
  z: number;
}

interface CarAgent {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  route: Waypoint[];
  segmentIndex: number;
  progress: number;
  baseSpeed: number;
  currentSpeed: number;
  heading: number;
}

interface PedestrianAgent {
  group: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  route: Waypoint[];
  segmentIndex: number;
  progress: number;
  speed: number;
  phase: number;
}

interface BirdAgent {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  angularSpeed: number;
  angle: number;
  flapSpeed: number;
  flapPhase: number;
}

interface CloudAgent {
  group: THREE.Group;
  speed: number;
  limit: number;
}

const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();

const CAR_PALETTE = [
  '#d9483b',
  '#2f6690',
  '#e09f3e',
  '#eae6df',
  '#4a7c59',
  '#383f47',
  '#c96444',
  '#5c768d',
];

const JACKET_PALETTE = [
  '#264653',
  '#e76f51',
  '#e9c46a',
  '#2a9d8f',
  '#6d597a',
  '#b56576',
  '#457b9d',
  '#d8d4cc',
];

const PANTS_PALETTE = ['#1f2937', '#334155', '#3f3f46', '#44403c', '#1e293b'];
const SKIN_PALETTE = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];

function createSkyDome(): { mesh: THREE.Mesh; texture: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#4f86c6');
  grad.addColorStop(0.38, '#87bae8');
  grad.addColorStop(0.54, '#d9e7f3');
  grad.addColorStop(1.0, '#d9e7f3');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(1250, 32, 20);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, texture };
}

function createCarGroup(
  paintColor: string,
  isSoftwareGl: boolean,
  sharedGeos: THREE.BufferGeometry[],
  sharedMats: THREE.Material[],
): { group: THREE.Group; wheels: THREE.Mesh[] } {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: paintColor,
    roughness: 0.35,
    metalness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#1b2638',
    roughness: 0.14,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#22262c',
    roughness: 0.85,
    metalness: 0.1,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: '#181a1f',
    roughness: 0.92,
    metalness: 0.05,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.3,
    metalness: 0.75,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fff9e6',
    emissive: '#ffe8a3',
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: '#ef4444',
    emissiveIntensity: 0.8,
    roughness: 0.25,
  });
  sharedMats.push(bodyMat, glassMat, trimMat, tireMat, hubMat, headMat, tailMat);

  const lowerGeo = new THREE.BoxGeometry(1.78, 0.56, 4.15);
  sharedGeos.push(lowerGeo);
  const lower = new THREE.Mesh(lowerGeo, bodyMat);
  lower.position.y = 0.58;
  lower.castShadow = !isSoftwareGl;
  lower.receiveShadow = true;
  group.add(lower);

  const cabinGeo = new THREE.BoxGeometry(1.48, 0.48, 2.15);
  sharedGeos.push(cabinGeo);
  const cabin = new THREE.Mesh(cabinGeo, bodyMat);
  cabin.position.set(0, 1.08, -0.15);
  cabin.castShadow = !isSoftwareGl;
  group.add(cabin);

  const glassGeo = new THREE.BoxGeometry(1.52, 0.38, 1.98);
  sharedGeos.push(glassGeo);
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(0, 1.06, -0.15);
  group.add(glass);

  const bumperGeo = new THREE.BoxGeometry(1.82, 0.2, 0.16);
  sharedGeos.push(bumperGeo);
  const frontBumper = new THREE.Mesh(bumperGeo, trimMat);
  frontBumper.position.set(0, 0.36, 2.08);
  const rearBumper = new THREE.Mesh(bumperGeo, trimMat);
  rearBumper.position.set(0, 0.36, -2.08);
  group.add(frontBumper, rearBumper);

  const lampGeo = new THREE.BoxGeometry(0.32, 0.14, 0.06);
  sharedGeos.push(lampGeo);
  const hlL = new THREE.Mesh(lampGeo, headMat);
  hlL.position.set(-0.56, 0.62, 2.08);
  const hlR = new THREE.Mesh(lampGeo, headMat);
  hlR.position.set(0.56, 0.62, 2.08);
  const tlL = new THREE.Mesh(lampGeo, tailMat);
  tlL.position.set(-0.56, 0.62, -2.08);
  const tlR = new THREE.Mesh(lampGeo, tailMat);
  tlR.position.set(0.56, 0.62, -2.08);
  group.add(hlL, hlR, tlL, tlR);

  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.26, 10);
  hubGeo.rotateZ(Math.PI / 2);
  sharedGeos.push(wheelGeo, hubGeo);

  const wheelCoords: [number, number][] = [
    [-0.86, 1.25],
    [0.86, 1.25],
    [-0.86, -1.25],
    [0.86, -1.25],
  ];
  const wheels: THREE.Mesh[] = [];
  for (const [wx, wz] of wheelCoords) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.position.set(wx, 0.34, wz);
    wheel.castShadow = !isSoftwareGl;
    const hub = new THREE.Mesh(hubGeo, hubMat);
    wheel.add(hub);
    group.add(wheel);
    wheels.push(wheel);
  }

  return { group, wheels };
}

function createPedestrianGroup(
  jacketColor: string,
  pantsColor: string,
  skinColor: string,
  isSoftwareGl: boolean,
  sharedGeos: THREE.BufferGeometry[],
  sharedMats: THREE.Material[],
): {
  group: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
} {
  const group = new THREE.Group();

  const jacketMat = new THREE.MeshStandardMaterial({
    color: jacketColor,
    roughness: 0.85,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsColor,
    roughness: 0.9,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.78,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: '#221c18',
    roughness: 0.9,
  });
  sharedMats.push(jacketMat, pantsMat, skinMat, hairMat);

  const legGeo = new THREE.BoxGeometry(0.16, 0.78, 0.18);
  legGeo.translate(0, -0.39, 0);
  sharedGeos.push(legGeo);

  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.11, 0.78, 0);
  leftLeg.castShadow = !isSoftwareGl;

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.11, 0.78, 0);
  rightLeg.castShadow = !isSoftwareGl;
  group.add(leftLeg, rightLeg);

  const torsoGeo = new THREE.BoxGeometry(0.42, 0.58, 0.24);
  sharedGeos.push(torsoGeo);
  const torso = new THREE.Mesh(torsoGeo, jacketMat);
  torso.position.y = 1.08;
  torso.castShadow = !isSoftwareGl;
  group.add(torso);

  const armGeo = new THREE.BoxGeometry(0.13, 0.52, 0.14);
  armGeo.translate(0, -0.24, 0);
  sharedGeos.push(armGeo);

  const leftArm = new THREE.Mesh(armGeo, jacketMat);
  leftArm.position.set(-0.29, 1.32, 0);
  leftArm.castShadow = !isSoftwareGl;

  const rightArm = new THREE.Mesh(armGeo, jacketMat);
  rightArm.position.set(0.29, 1.32, 0);
  rightArm.castShadow = !isSoftwareGl;
  group.add(leftArm, rightArm);

  const headGeo = new THREE.BoxGeometry(0.24, 0.26, 0.24);
  const hairGeo = new THREE.BoxGeometry(0.26, 0.1, 0.26);
  sharedGeos.push(headGeo, hairGeo);

  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 1.52;
  head.castShadow = !isSoftwareGl;

  const hair = new THREE.Mesh(hairGeo, hairMat);
  hair.position.y = 1.64;
  group.add(head, hair);

  return { group, leftArm, rightArm, leftLeg, rightLeg };
}

function createBirdGroup(
  sharedGeos: THREE.BufferGeometry[],
  sharedMats: THREE.Material[],
): {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
} {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.75,
    flatShading: true,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  sharedMats.push(bodyMat, wingMat);

  const bodyGeo = new THREE.ConeGeometry(0.11, 0.55, 5);
  bodyGeo.rotateX(Math.PI / 2);
  sharedGeos.push(bodyGeo);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  group.add(body);

  const wingGeo = new THREE.BoxGeometry(0.55, 0.03, 0.2);
  wingGeo.translate(0.27, 0, 0);
  sharedGeos.push(wingGeo);

  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.set(0.05, 0.02, 0);

  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.scale.x = -1;
  leftWing.position.set(-0.05, 0.02, 0);

  group.add(leftWing, rightWing);
  return { group, leftWing, rightWing };
}

function createCloudGroup(
  scale: number,
  sharedGeos: THREE.BufferGeometry[],
  sharedMats: THREE.Material[],
): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });
  sharedMats.push(mat);

  const puffOffsets: [number, number, number, number][] = [
    [0, 0, 0, 5.5],
    [4.8, -0.6, 1.2, 4.2],
    [-4.5, -0.8, -0.8, 4.0],
    [2.0, 1.4, -1.5, 3.6],
    [-2.2, 0.9, 1.8, 3.3],
  ];

  for (const [px, py, pz, r] of puffOffsets) {
    const geo = new THREE.IcosahedronGeometry(r, 1);
    sharedGeos.push(geo);
    const puff = new THREE.Mesh(geo, mat);
    puff.position.set(px, py, pz);
    puff.scale.set(1.25, 0.68, 1.0);
    group.add(puff);
  }
  group.scale.setScalar(scale);
  return group;
}

export class CityAmbientAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private chirpTimer = 0;
  private started = false;

  public start() {
    if (this.started) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.055, ctx.currentTime + 2.0);
      master.connect(ctx.destination);
      this.masterGain = master;

      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.025 * white) / 1.025;
        lastOut = data[i];
        data[i] *= 2.4;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 340;

      noise.connect(lowpass);
      lowpass.connect(master);
      noise.start();

      // Classic Auburn straight-8 engine oscillator (silent until driving)
      const engOsc = ctx.createOscillator();
      engOsc.type = 'sawtooth';
      engOsc.frequency.value = 52;

      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 210;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      engOsc.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(ctx.destination);
      engOsc.start();
      this.engineOsc = engOsc;
      this.engineGain = engGain;

      const scheduleChirp = () => {
        if (!this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const baseFreq = 2200 + Math.random() * 1400;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.32, now + 0.08);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + 0.16);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.08, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.2);

        this.chirpTimer = window.setTimeout(
          scheduleChirp,
          2800 + Math.random() * 5500,
        );
      };

      this.chirpTimer = window.setTimeout(scheduleChirp, 1400);
      this.started = true;
    } catch {
      // Ignore if browser blocks audio
    }
  }

  public setDrivingState(isDriving: boolean, speedRatio: number) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    const targetGain = isDriving ? 0.038 + speedRatio * 0.03 : 0;
    const targetFreq = 48 + speedRatio * 96;
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
    this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.08);
  }

  public dispose() {
    clearTimeout(this.chirpTimer);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export function createLivingCity(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
): LivingCityUpdate {
  const root = new THREE.Group();
  root.name = 'living-city-layer';
  scene.add(root);

  const sharedGeos: THREE.BufferGeometry[] = [];
  const sharedMats: THREE.Material[] = [];

  // 1. Gradient Sky Dome
  const { mesh: skyDome, texture: skyTexture } = createSkyDome();
  root.add(skyDome);
  sharedGeos.push(skyDome.geometry);
  sharedMats.push(skyDome.material as THREE.Material);

  // 2. Connecting Street & Sidewalk in front of the Main House (East Edge x = 147..161)
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: '#464b52',
    roughness: 0.92,
    metalness: 0.02,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: '#b8b3a8',
    roughness: 0.9,
    metalness: 0.02,
  });
  const laneStripeMat = new THREE.MeshStandardMaterial({
    color: '#e6d39c',
    roughness: 0.85,
  });
  sharedMats.push(asphaltMat, sidewalkMat, laneStripeMat);

  const roadGeo = new THREE.BoxGeometry(10.5, 0.22, 152);
  const roadMesh = new THREE.Mesh(roadGeo, asphaltMat);
  roadMesh.position.set(152.2, 0.11, -7);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);
  sharedGeos.push(roadGeo);

  const stripeGeo = new THREE.BoxGeometry(0.24, 0.02, 3.2);
  sharedGeos.push(stripeGeo);
  for (let sz = -74; sz <= 62; sz += 8) {
    const stripe = new THREE.Mesh(stripeGeo, laneStripeMat);
    stripe.position.set(152.2, 0.225, sz);
    root.add(stripe);
  }

  const walkGeo = new THREE.BoxGeometry(4.2, 0.28, 152);
  const walkMesh = new THREE.Mesh(walkGeo, sidewalkMat);
  walkMesh.position.set(159.2, 0.14, -7);
  walkMesh.receiveShadow = true;
  root.add(walkMesh);
  sharedGeos.push(walkGeo);

  // 3. Drifting Low-Poly Clouds
  const clouds: CloudAgent[] = [];
  for (let i = 0; i < 12; i++) {
    const cloud = createCloudGroup(
      1.1 + (i % 3) * 0.45,
      sharedGeos,
      sharedMats,
    );
    cloud.position.set(
      -340 + i * 62 + (Math.random() - 0.5) * 28,
      115 + (i % 4) * 14,
      -280 + ((i * 97) % 560),
    );
    root.add(cloud);
    clouds.push({
      group: cloud,
      speed: 2.2 + (i % 4) * 0.65,
      limit: 420,
    });
  }

  // 4. Verified Avenue Loops for Cars (kept clear of parked Auburn Speedster at x=155.8, z=-16.5)
  const carRoutes: Waypoint[][] = [
    [
      { x: 62, z: -6 },
      { x: 149.6, z: -6 },
      { x: 149.6, z: 55 },
      { x: 62, z: 55 },
    ],
    [
      { x: 54, z: -69 },
      { x: 153.2, z: -69 },
      { x: 153.2, z: 61 },
      { x: 54, z: 61 },
    ],
    [
      { x: -76, z: -6 },
      { x: -4, z: -6 },
      { x: -4, z: 55 },
      { x: -76, z: 55 },
    ],
    [
      { x: -12, z: -12 },
      { x: -82, z: -12 },
      { x: -82, z: 61 },
      { x: -12, z: 61 },
    ],
    [
      { x: -12, z: -69 },
      { x: 54, z: -69 },
      { x: 54, z: -12 },
      { x: -12, z: -12 },
    ],
    [
      { x: -82, z: -75 },
      { x: 62, z: -75 },
      { x: 62, z: 61 },
      { x: -82, z: 61 },
    ],
  ];

  const cars: CarAgent[] = [];
  const totalCars = 18;
  for (let i = 0; i < totalCars; i++) {
    const route = carRoutes[i % carRoutes.length];
    const startSeg = i % route.length;
    const startProg = ((i * 0.37) % 0.85) + 0.05;
    const color = CAR_PALETTE[i % CAR_PALETTE.length];
    const { group, wheels } = createCarGroup(
      color,
      isSoftwareGl,
      sharedGeos,
      sharedMats,
    );

    const p0 = route[startSeg];
    const p1 = route[(startSeg + 1) % route.length];
    group.position.set(
      THREE.MathUtils.lerp(p0.x, p1.x, startProg),
      0.44,
      THREE.MathUtils.lerp(p0.z, p1.z, startProg),
    );
    const heading = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    group.rotation.y = heading;

    root.add(group);
    cars.push({
      group,
      wheels,
      route,
      segmentIndex: startSeg,
      progress: startProg,
      baseSpeed: 8.5 + (i % 4) * 1.4,
      currentSpeed: 8.5,
      heading,
    });
  }

  // 5. Walking Pedestrians along sidewalks
  const pedRoutes: Waypoint[][] = [
    [
      { x: 159.5, z: -72 },
      { x: 159.5, z: 58 },
    ],
    [
      { x: 147.2, z: 55 },
      { x: 147.2, z: -68 },
    ],
    [
      { x: -135, z: -17 },
      { x: 142, z: -17 },
    ],
    [
      { x: 142, z: -1 },
      { x: -130, z: -1 },
    ],
    [
      { x: -19, z: -135 },
      { x: -19, z: 135 },
    ],
    [
      { x: 3, z: 130 },
      { x: 3, z: -130 },
    ],
    [
      { x: 3, z: -1 },
      { x: 47, z: -1 },
      { x: 47, z: 49 },
      { x: 3, z: 49 },
    ],
    [
      { x: -120, z: 49 },
      { x: 142, z: 49 },
    ],
  ];

  const pedestrians: PedestrianAgent[] = [];
  const totalPeds = 22;
  for (let i = 0; i < totalPeds; i++) {
    const route = pedRoutes[i % pedRoutes.length];
    const segIdx = i % route.length;
    const prog = (i * 0.41) % 0.9;
    const ped = createPedestrianGroup(
      JACKET_PALETTE[i % JACKET_PALETTE.length],
      PANTS_PALETTE[i % PANTS_PALETTE.length],
      SKIN_PALETTE[i % SKIN_PALETTE.length],
      isSoftwareGl,
      sharedGeos,
      sharedMats,
    );

    const p0 = route[segIdx];
    const p1 = route[(segIdx + 1) % route.length];
    const groundH = p0.x > 146 ? 0.28 : 0.46;
    ped.group.position.set(
      THREE.MathUtils.lerp(p0.x, p1.x, prog),
      groundH,
      THREE.MathUtils.lerp(p0.z, p1.z, prog),
    );
    ped.group.rotation.y = Math.atan2(p1.x - p0.x, p1.z - p0.z);

    root.add(ped.group);
    pedestrians.push({
      ...ped,
      route,
      segmentIndex: segIdx,
      progress: prog,
      speed: 1.35 + (i % 4) * 0.18,
      phase: i * 1.3,
    });
  }

  // 6. Soaring Birds Overhead
  const birds: BirdAgent[] = [];
  for (let i = 0; i < 14; i++) {
    const bird = createBirdGroup(sharedGeos, sharedMats);
    root.add(bird.group);
    birds.push({
      ...bird,
      centerX: i >= 11 ? 165 : ((i % 3) - 1) * 55,
      centerZ: i >= 11 ? -12 : (Math.floor(i / 3) - 1.5) * 48,
      radiusX: 28 + (i % 4) * 12,
      radiusZ: 22 + ((i + 1) % 3) * 14,
      baseY: 18 + (i % 5) * 4.5,
      angularSpeed: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 3) * 0.05),
      angle: i * 0.85,
      flapSpeed: 6.5 + (i % 3) * 1.2,
      flapPhase: i * 1.1,
    });
  }

  function update(dt: number, elapsed: number, playerPos: THREE.Vector3) {
    const clampedDt = Math.min(dt, 0.08);

    skyDome.position.set(playerPos.x, 0, playerPos.z);

    for (const cloud of clouds) {
      cloud.group.position.x += cloud.speed * clampedDt;
      if (cloud.group.position.x > cloud.limit) {
        cloud.group.position.x = -cloud.limit;
      }
    }

    for (const car of cars) {
      const p0 = car.route[car.segmentIndex];
      const p1 = car.route[(car.segmentIndex + 1) % car.route.length];
      const roadY = p0.x > 146 && p1.x > 146 ? 0.22 : 0.44;
      _posA.set(p0.x, roadY, p0.z);
      _posB.set(p1.x, roadY, p1.z);
      const segLen = Math.max(0.01, _posA.distanceTo(_posB));

      _dir.subVectors(_posB, _posA).normalize();
      _toPlayer.subVectors(playerPos, car.group.position);
      _toPlayer.y = 0;
      const distToPlayer = _toPlayer.length();
      const aheadDot =
        distToPlayer > 0.01 ? _toPlayer.dot(_dir) / distToPlayer : 0;

      const shouldYield = distToPlayer < 10.5 && aheadDot > 0.55;
      const targetSpeed = shouldYield ? 0 : car.baseSpeed;
      car.currentSpeed = THREE.MathUtils.damp(
        car.currentSpeed,
        targetSpeed,
        shouldYield ? 8.0 : 3.5,
        clampedDt,
      );

      const moveDist = car.currentSpeed * clampedDt;
      car.progress += moveDist / segLen;

      while (car.progress >= 1.0) {
        car.progress -= 1.0;
        car.segmentIndex = (car.segmentIndex + 1) % car.route.length;
      }

      const c0 = car.route[car.segmentIndex];
      const c1 = car.route[(car.segmentIndex + 1) % car.route.length];
      const curX = THREE.MathUtils.lerp(c0.x, c1.x, car.progress);
      const curZ = THREE.MathUtils.lerp(c0.z, c1.z, car.progress);
      const curRoadY = curX > 146 ? 0.22 : 0.44;
      car.group.position.set(curX, curRoadY, curZ);

      const desiredHeading = Math.atan2(c1.x - c0.x, c1.z - c0.z);
      let diff = desiredHeading - car.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      car.heading += diff * Math.min(1, clampedDt * 8.0);
      car.group.rotation.y = car.heading;

      const wheelSpin = moveDist / 0.34;
      for (const w of car.wheels) {
        w.rotation.x += wheelSpin;
      }
    }

    for (const ped of pedestrians) {
      const p0 = ped.route[ped.segmentIndex];
      const p1 = ped.route[(ped.segmentIndex + 1) % ped.route.length];
      _posA.set(p0.x, 0.46, p0.z);
      _posB.set(p1.x, 0.46, p1.z);
      const segLen = Math.max(0.01, _posA.distanceTo(_posB));

      ped.progress += (ped.speed * clampedDt) / segLen;
      while (ped.progress >= 1.0) {
        ped.progress -= 1.0;
        ped.segmentIndex = (ped.segmentIndex + 1) % ped.route.length;
      }

      const c0 = ped.route[ped.segmentIndex];
      const c1 = ped.route[(ped.segmentIndex + 1) % ped.route.length];
      ped.phase += clampedDt * ped.speed * 4.4;
      const swing = Math.sin(ped.phase) * 0.52;
      const bounce = Math.abs(Math.cos(ped.phase)) * 0.04;

      const px = THREE.MathUtils.lerp(c0.x, c1.x, ped.progress);
      const pz = THREE.MathUtils.lerp(c0.z, c1.z, ped.progress);
      const groundH = px > 146 ? 0.28 : 0.46;

      ped.group.position.set(px, groundH + bounce, pz);
      ped.group.rotation.y = Math.atan2(c1.x - c0.x, c1.z - c0.z);

      ped.leftLeg.rotation.x = swing;
      ped.rightLeg.rotation.x = -swing;
      ped.leftArm.rotation.x = -swing * 0.75;
      ped.rightArm.rotation.x = swing * 0.75;
    }

    for (const bird of birds) {
      bird.angle += bird.angularSpeed * clampedDt;
      const bx = bird.centerX + Math.cos(bird.angle) * bird.radiusX;
      const bz = bird.centerZ + Math.sin(bird.angle) * bird.radiusZ;
      const by = bird.baseY + Math.sin(elapsed * 0.7 + bird.flapPhase) * 1.4;

      const vx = -Math.sin(bird.angle) * bird.radiusX * bird.angularSpeed;
      const vz = Math.cos(bird.angle) * bird.radiusZ * bird.angularSpeed;

      bird.group.position.set(bx, by, bz);
      bird.group.rotation.y = Math.atan2(vx, vz);
      bird.group.rotation.z = bird.angularSpeed > 0 ? -0.18 : 0.18;

      const flap = Math.sin(elapsed * bird.flapSpeed + bird.flapPhase) * 0.55;
      bird.leftWing.rotation.z = -flap;
      bird.rightWing.rotation.z = flap;
    }
  }

  function dispose() {
    scene.remove(root);
    skyTexture.dispose();
    for (const g of sharedGeos) g.dispose();
    for (const m of sharedMats) m.dispose();
  }

  return { update, dispose };
}

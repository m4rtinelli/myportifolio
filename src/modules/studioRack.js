import * as THREE from "three";

/**
 * O rack embaixo do computador, com a interface Apollo de 8 canais e os cabos
 * que passam por baixo da mesa até ela.
 *
 * Feito em código, no espírito PSX do quarto: poucos polígonos, sombreado
 * por face e texturas pequenas ampliadas sem suavizar. A frente da Apollo é
 * uma foto da de verdade, reduzida a 720 x 66.
 *
 * Todas as medidas são em metros, no mundo. A frente do rack olha para +x.
 */

const FLOOR_Y = 0.385;
const DESK_TOP = 1.35;

const RACK = { front: -11.62, depth: 0.58, width: 0.92, height: 0.66, z: -0.45 };
const POST = 0.045;
const PANEL_WIDTH = RACK.width - POST;
/* A foto da frente da Apollo, em pixels. A altura de 1U sai da proporção
   dela, para o painel não esticar. */
const PHOTO = { url: "/fotos/studio/apollo.jpg", width: 720, height: 66 };
const UNIT = (PANEL_WIDTH * PHOTO.height) / PHOTO.width;
const APOLLO_Y = FLOOR_Y + RACK.height - POST - UNIT * 1.6;
const APOLLO_DEPTH = 0.36;
const APOLLO_BACK = RACK.front - APOLLO_DEPTH;

/* De onde sai cada cabo. Os instrumentos ficam na mesa lateral, encostada
   na parede do fundo: [x, z] da traseira de cada um. */
const INSTRUMENTS = [
  { x: -10.8, z: -2.95 }, // EMX
  { x: -9.95, z: -2.95 }, // ESX
  { x: -9.2, z: -3.26 }, // 303
  { x: -8.75, z: -2.78 }, // acidlab
  { x: -8.0, z: -2.78 }, // MPC
];
const MONITORS = [
  { x: -12.2, z: -0.95 },
  { x: -12.2, z: 1.83 },
];
const SIDE_DESK_BACK = -3.57;

const CABLE_COLOR = 0x141416;

/* ---------- texturas ---------- */

function pixelTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

const PANEL = { width: 208, height: 22 };

/* Os LEDs dos oito medidores, na posição em que aparecem na foto. Vão só no
   mapa de emissão: a foto é da Apollo desligada, e assim ela acende. */
const METER = { left: 291, top: 14, stepX: 12.4, stepY: 4.3, rows: 10 };
const METER_LEVELS = [5, 7, 4, 6, 3, 5, 9, 7];

function drawMeters(context, width, height) {
  context.fillRect(0, 0, width, height);
  METER_LEVELS.forEach((level, channel) => {
    for (let led = 0; led < level; led += 1) {
      context.fillStyle = led > 8 ? "#ff3b30" : led > 6 ? "#ffc933" : "#3fe070";
      context.fillRect(
        Math.round(METER.left + channel * METER.stepX),
        Math.round(METER.top + (METER.rows - 1 - led) * METER.stepY),
        7,
        2
      );
    }
  });
}

function drawVents(context, width, height) {
  context.fillStyle = "#26282b";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#0c0d0e";
  for (let x = 14; x < width - 14; x += 6) context.fillRect(x, 5, 3, height - 10);
  context.fillStyle = "#8b8e93";
  [3, width - 6].forEach((x) => {
    context.fillRect(x, 3, 3, 3);
    context.fillRect(x, height - 6, 3, 3);
  });
}

/* ---------- peças ---------- */

const flat = (color, options) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, ...options });

function box(width, height, depth, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function buildFrame() {
  const group = new THREE.Group();
  const metal = flat(0x2c2e31);
  const x = RACK.front - RACK.depth / 2;
  const half = (RACK.width - POST) / 2;

  // Só a estrutura: aberto dos lados, para os cabos aparecerem.
  [-1, 1].forEach((side) => {
    [RACK.front - POST / 2, RACK.front - RACK.depth + POST / 2].forEach((postX) => {
      group.add(
        box(POST, RACK.height, POST, metal, postX, FLOOR_Y + RACK.height / 2, RACK.z + side * half)
      );
    });
  });
  [POST / 2 + 0.03, RACK.height - POST / 2].forEach((y) => {
    group.add(box(RACK.depth, POST, RACK.width, metal, x, FLOOR_Y + y, RACK.z));
  });

  return group;
}

/* Uma gaveta do rack: `front` só na face da frente (+x). */
function buildUnit(front, y, depth, color = 0x232528) {
  const body = flat(color);
  const x = RACK.front - depth / 2 + 0.012;
  return box(depth, UNIT, PANEL_WIDTH, [front, body, body, body, body, body], x, y, RACK.z);
}

/* Os dois botões grandes saltam do painel: a tampa leva o próprio pedaço da
   foto. Centro e raio em pixels dela. */
const KNOBS = [
  { x: 149, y: 33, radius: 19 },
  { x: 544, y: 33, radius: 19 },
];

function buildKnob({ x, y, radius }, face, side) {
  const scale = PANEL_WIDTH / PHOTO.width;
  const length = 0.03;
  const knob = new THREE.Group();

  const cap = new THREE.CircleGeometry(radius * scale, 10);
  const { position, uv } = cap.attributes;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(
      i,
      (x + position.getX(i) / scale) / PHOTO.width,
      1 - (y - position.getY(i) / scale) / PHOTO.height
    );
  }

  const top = new THREE.Mesh(cap, face);
  top.position.z = length;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * scale, radius * scale, length, 10, 1, true),
    side
  );
  body.rotation.x = Math.PI / 2;
  body.position.z = length / 2;
  knob.add(top, body);

  // De frente para +x; a esquerda da foto é +z.
  knob.rotation.y = Math.PI / 2;
  knob.position.set(
    RACK.front + 0.012,
    APOLLO_Y + (PHOTO.height / 2 - y) * scale,
    RACK.z + (PHOTO.width / 2 - x) * scale
  );
  return knob;
}

function buildApollo() {
  const group = new THREE.Group();

  const photo = new THREE.TextureLoader().load(PHOTO.url);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.magFilter = THREE.NearestFilter;
  photo.anisotropy = 4;

  const front = new THREE.MeshStandardMaterial({
    map: photo,
    // A luz do quarto e quente e deixa o prata creme; isto o devolve ao cinza.
    color: 0xb3bcc9,
    roughness: 0.6,
    emissive: 0xffffff,
    emissiveMap: pixelTexture(PHOTO.width, PHOTO.height, drawMeters),
  });
  group.add(buildUnit(front, APOLLO_Y, APOLLO_DEPTH, 0x8d9094));

  const side = flat(0x2a2b2d);
  KNOBS.forEach((knob) => group.add(buildKnob(knob, front, side)));

  return group;
}

function buildCable(points, radius = 0.013) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    "centripetal"
  );
  return new THREE.Mesh(
    new THREE.TubeGeometry(curve, points.length * 5, radius, 5),
    flat(CABLE_COLOR, { roughness: 0.9 })
  );
}

/* A ponta de cada cabo na traseira da Apollo: o plugue e onde ele encaixa. */
function plugAt(group, index, total) {
  const z = RACK.z + 0.32 - (0.64 * index) / (total - 1);
  group.add(box(0.07, 0.034, 0.034, flat(0x9a9da2, { roughness: 0.4 }), APOLLO_BACK - 0.02, APOLLO_Y, z));
  return z;
}

function buildCables() {
  const group = new THREE.Group();
  const total = INSTRUMENTS.length + MONITORS.length + 1;

  /* Instrumentos: saem por trás, dobram a borda da mesa e seguem por baixo
     dela, em barriga, até o canto e o rack. */
  INSTRUMENTS.forEach(({ x, z }, i) => {
    const plugZ = plugAt(group, total - 1 - i, total);
    const lane = i * 0.035;
    const middle = (x - 11.7) / 2;
    group.add(
      buildCable(
        [
          [x, DESK_TOP + 0.05, z + 0.02],
          [x, DESK_TOP + 0.02, z - 0.12],
          [x, DESK_TOP + 0.02, SIDE_DESK_BACK + 0.03],
          [x - 0.03, DESK_TOP - 0.06, SIDE_DESK_BACK - 0.05],
          [x - 0.08, 1.14, SIDE_DESK_BACK + 0.02],
          [x - 0.3, 1.13, -3.2 + lane],
          [middle, 0.98 - i * 0.05, -2.85 + lane],
          [-11.75 + lane, 1.12, -2.65 + lane],
          [-12.0 + lane, 0.92 - i * 0.055, RACK.z - 1.25],
          [-12.2 + lane, 0.74 - i * 0.05, RACK.z - 0.8],
          [APOLLO_BACK - 0.24, APOLLO_Y - 0.08, plugZ - 0.1],
          [APOLLO_BACK - 0.05, APOLLO_Y, plugZ],
        ]
      )
    );
  });

  const collar = flat(0x101011);
  const throughDesk = (x, z) => group.add(box(0.09, 0.02, 0.09, collar, x, DESK_TOP + 0.005, z));

  /* Monitores: descem por um furo na mesa e fazem barriga até o rack. */
  MONITORS.forEach(({ x, z }, i) => {
    const plugZ = plugAt(group, i === 0 ? 2 : 0, total);
    const holeX = -12.5;
    throughDesk(holeX, z);
    group.add(
      buildCable(
        [
          [x, 1.56, z],
          [x - 0.16, 1.5, z],
          [holeX, DESK_TOP + 0.03, z],
          [holeX, 1.15, z],
          [holeX + 0.05, 0.62, z + (RACK.z - z) * 0.35],
          [holeX + 0.12, 0.56, z + (RACK.z - z) * 0.65],
          [APOLLO_BACK - 0.22, APOLLO_Y - 0.1, plugZ],
          [APOLLO_BACK - 0.05, APOLLO_Y, plugZ],
        ]
      )
    );
  });

  // O cabo do computador, mais fino.
  const plugZ = plugAt(group, 1, total);
  throughDesk(-12.35, 0.62);
  group.add(
    buildCable(
      [
        [-11.8, 1.66, 0.8],
        [-12.05, 1.55, 0.72],
        [-12.35, DESK_TOP + 0.03, 0.62],
        [-12.35, 1.15, 0.62],
        [APOLLO_BACK - 0.2, APOLLO_Y + 0.02, plugZ],
        [APOLLO_BACK - 0.05, APOLLO_Y, plugZ],
      ],
      0.009
    )
  );

  return group;
}

/*
 * Blocos invisíveis do chão ao tampo. As mesas flutuam e o raio da colisão
 * passa por baixo do tampo: sem isto dá para andar por dentro delas e do
 * rack. O raycast ignora `visible`.
 */
function blockDesks(root) {
  ["FRONT_DESK", "SIDE_DESK"].forEach((name) => {
    const desk = root.getObjectByName(name);
    if (!desk) {
      console.warn(`[rack] "${name}" nao existe no .glb; mesa sem colisao`);
      return;
    }

    const bounds = new THREE.Box3().setFromObject(desk);
    bounds.min.y = FLOOR_Y;
    const size = bounds.getSize(new THREE.Vector3());
    const blocker = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z));
    blocker.name = `${name}_blocker`;
    blocker.visible = false;
    bounds.getCenter(blocker.position);
    desk.parent.attach(blocker);
  });
}

/**
 * Monta o rack e os cabos no quarto.
 *
 * @param {THREE.Object3D} root – a cena do glTF, já escalada
 */
export function addStudioRack(root) {
  const group = new THREE.Group();
  group.name = "studio_rack";

  const vents = new THREE.MeshStandardMaterial({
    map: pixelTexture(PANEL.width, PANEL.height, drawVents),
    roughness: 0.8,
  });
  group.add(
    buildFrame(),
    buildApollo(),
    buildUnit(vents, APOLLO_Y - UNIT * 1.05, 0.03),
    buildCables()
  );

  // Fora do raycast da mira e da colisão, que roda a cada frame.
  group.traverse((object) => {
    object.raycast = () => {};
  });

  // `attach` mantém os metros do mundo apesar da escala 0.3 do modelo.
  root.updateMatrixWorld(true);
  root.attach(group);
  blockDesks(root);
}

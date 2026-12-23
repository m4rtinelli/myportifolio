import * as THREE from "three";

/**
 * A estante de concreto com a discografia.
 *
 * Substitui a estante de madeira do .glb. É montada em código a partir do
 * albums.js, a mesma lista do modal: cada lançamento aparece uma vez só, e
 * publicar um disco novo lá põe ele aqui também, sem reabrir o Blender.
 *
 * `format` decide o objeto: quem tem '12"' vira vinil e fica em cima; o
 * resto vira CD nas duas prateleiras de baixo.
 *
 * Todas as medidas são em metros, no mundo.
 */

/* O grupo do .glb que esta estante substitui. */
const OLD_SHELF = "ESTANTE_2_EMPT";

/* O mesmo material das paredes do quarto. */
const WALL_MATERIAL = "walls";

const WALL_X = 4.35; // face da parede em que ela encosta
const FLOOR_Y = 0.385;
const CENTER_Z = -0.25; // o centro da estante antiga

const WIDTH = 3;
const DEPTH = 0.34;
const SLAB = 0.07; // espessura das placas

/* Topo de cada placa, de baixo para cima. A última é onde ficam os vinis,
   na altura dos olhos (a câmera anda a ~2.08). */
const CD_SHELVES = [0.88, 1.25];
const TOP = 1.62;

/* A cena é um pouco maior que o real: os discos do modelo têm 0.487. */
const RECORD_SIZE = 0.487;
const CD_SIZE = 0.21;

const RECORD_THICKNESS = 0.01;
const CD_THICKNESS = 0.016;

const LEAN = 0.2; // inclinação para trás, em radianos

/* Distância do fundo de cada fileira até a parede. Os CDs vêm para a frente,
   senão a placa de cima os esconde de quem está em pé. */
const RECORD_INSET = 0.02;
const CD_INSET = 0.13;

/* A faixa limpa da foto da parede, em uv (a do glTF conta de cima para
   baixo), e quanto dela cada metro de concreto usa. */
const CLEAN = { left: 0.02, right: 0.93, top: 0.07, bottom: 0.55 };
const U_PER_METER = 0.3;
const V_PER_METER = 0.45; // = U_PER_METER vezes a proporção da foto

export const isRecord = (album) => /12"/.test(album.format ?? "");

/*
 * Caixa com uv em metros. A uv padrão estica a textura inteira em cada
 * face, e uma placa de 3 x 0.07 viraria um borrão.
 *
 * A textura da parede é uma foto com calçada e uma pessoa passando, então a
 * uv fica presa na faixa limpa do concreto: o lado comprido de cada face
 * corre na horizontal da foto e `index` sorteia de onde cada peça sai, para
 * não repetirem o mesmo pedaço.
 */
function concreteBox(width, height, depth, index) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const { position, normal, uv } = geometry.attributes;

  const room = CLEAN.right - CLEAN.left - Math.max(width, height, depth) * U_PER_METER;
  const u0 = CLEAN.left + Math.max(0, room) * ((index * 0.37) % 1);
  const v0 = CLEAN.top + (CLEAN.bottom - CLEAN.top - DEPTH * V_PER_METER) * ((index * 0.61) % 1);

  for (let i = 0; i < uv.count; i += 1) {
    const x = [position.getX(i) + width / 2, width];
    const y = [position.getY(i) + height / 2, height];
    const z = [position.getZ(i) + depth / 2, depth];

    let face = [x, y];
    if (Math.abs(normal.getY(i)) > 0.5) face = [x, z];
    else if (Math.abs(normal.getX(i)) > 0.5) face = [y, z];

    const [short, long] = face.sort((a, b) => a[1] - b[1]);
    uv.setXY(i, u0 + long[0] * U_PER_METER, v0 + short[0] * V_PER_METER);
  }

  return geometry;
}

export class DiscographyShelf {
  /** @param {object[]} albums – a lista do albums.js */
  constructor(albums) {
    this.albums = albums;
    this.group = new THREE.Group();
    this.group.name = "discography_shelf";
    this.loader = new THREE.TextureLoader();
  }

  /**
   * Tira a estante antiga e põe esta no lugar.
   *
   * Entra no mesmo pai da antiga para continuar valendo como colisor e sumir
   * junto com o quarto. `attach` mantém os metros do mundo apesar da escala
   * 0.3 do modelo.
   *
   * @param {THREE.Object3D} root – a cena do glTF, já escalada
   */
  replaceIn(root) {
    const old = root.getObjectByName(OLD_SHELF);
    if (!old) {
      console.warn(`[shelf] "${OLD_SHELF}" nao existe no .glb; estante nova nao montada`);
      return false;
    }

    this._buildConcrete(this._concreteFrom(root));
    this._buildReleases();
    this._buildHitbox();

    root.updateMatrixWorld(true);
    const parent = old.parent;
    old.removeFromParent();
    parent.attach(this.group);
    return true;
  }

  _concreteFrom(root) {
    let source = null;
    root.traverse((object) => {
      if (!source && object.isMesh && object.material?.name === WALL_MATERIAL) {
        source = object.material;
      }
    });

    if (!source?.map) {
      console.warn(`[shelf] material "${WALL_MATERIAL}" nao achado; concreto liso`);
      return new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9 });
    }

    // Clones: material e textura são compartilhados com as paredes.
    const material = source.clone();
    material.map = source.map.clone();
    material.map.channel = 0; // a parede usa a segunda uv; as caixas só têm uma
    material.map.needsUpdate = true;
    // Um tom abaixo da parede, para a estante não sumir contra ela.
    material.color.set(0xb8b4ac);
    material.roughness = 0.9;
    return material;
  }

  _buildConcrete(material) {
    const x = WALL_X - DEPTH / 2;
    let count = 0;

    const add = (depth, height, width, y, z) => {
      count += 1;
      const mesh = new THREE.Mesh(
        concreteBox(depth, height, width, count),
        material
      );
      mesh.position.set(x, y, z);
      this.group.add(mesh);
    };

    [...CD_SHELVES, TOP].forEach((top) =>
      add(DEPTH, SLAB, WIDTH, top - SLAB / 2, CENTER_Z)
    );

    // Pés: as duas pontas e um no meio, recuados 1 cm para a quina das
    // placas aparecer e as faces não brigarem no mesmo plano.
    const height = TOP - SLAB - FLOOR_Y;
    const reach = WIDTH / 2 - SLAB / 2 - 0.01;
    [-reach, 0, reach].forEach((offset) =>
      add(DEPTH - 0.02, height, SLAB, FLOOR_Y + height / 2, CENTER_Z + offset)
    );
  }

  _buildReleases() {
    const records = this.albums.filter(isRecord);
    const cds = this.albums.filter((album) => !isRecord(album));

    this._placeRow(records, {
      y: TOP,
      size: RECORD_SIZE,
      thickness: RECORD_THICKNESS,
      inset: RECORD_INSET,
      from: -WIDTH / 2,
      to: WIDTH / 2,
    });

    // Os CDs preenchem quatro nichos: de cima para baixo, da esquerda para a
    // direita, na ordem da lista.
    const inner = WIDTH / 2 - SLAB;
    const bays = [...CD_SHELVES]
      .reverse()
      .flatMap((y) => [
        [y, -inner, -SLAB / 2],
        [y, SLAB / 2, inner],
      ]);

    let start = 0;
    bays.forEach(([y, from, to], index) => {
      const amount = Math.ceil((cds.length - start) / (bays.length - index));
      this._placeRow(cds.slice(start, start + amount), {
        y,
        size: CD_SIZE,
        thickness: CD_THICKNESS,
        inset: CD_INSET,
        from,
        to,
      });
      start += amount;
    });
  }

  /* Uma fileira centrada entre `from` e `to`. Se a lista crescer além do que
     cabe, as peças encolhem em vez de se atravessarem. */
  _placeRow(albums, { y, size, thickness, inset, from, to }) {
    if (!albums.length) return;

    const pitch = (to - from) / albums.length;
    const side = Math.min(size, pitch * 0.9);

    albums.forEach((album, index) => {
      const item = this._buildItem(album, side, thickness);

      // Inclinada para trás, com a quina de cima a `inset` da parede.
      const back = WALL_X - inset - Math.sin(LEAN) * side;
      item.position.set(
        back - (thickness / 2) * Math.cos(LEAN) + (Math.sin(LEAN) * side) / 2,
        y + (Math.cos(LEAN) * side + Math.sin(LEAN) * thickness) / 2,
        CENTER_Z + from + pitch * (index + 0.5)
      );
      item.rotation.z = -LEAN;
      this.group.add(item);
    });
  }

  _buildItem(album, side, thickness) {
    const edge = new THREE.MeshStandardMaterial({
      color: isRecord(album) ? 0xd8d4ca : 0x1a1a1a,
      roughness: 0.6,
    });
    const front = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.62 });

    const { image, trim } = album.sleeve ?? { image: album.cover, trim: 0 };
    this.loader.load(encodeURI(image), (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      texture.repeat.setScalar(1 - trim * 2);
      texture.offset.setScalar(trim);
      front.map = texture;
      front.color.set(0xffffff);
      front.needsUpdate = true;
    });

    // Ordem das faces da caixa: +x, -x, +y, -y, +z, -z. O quarto fica em -x.
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(thickness, side, side), [
      edge,
      front,
      edge,
      edge,
      edge,
      edge,
    ]);
    mesh.name = `release_${album.title}`;
    return mesh;
  }

  /*
   * Um bloco invisível do tamanho da estante. O raycast da mira e o da
   * colisão ignoram `visible`, então ele é o alvo do "Press F" (mirar entre
   * dois CDs também vale) e impede de atravessar os vãos.
   */
  _buildHitbox() {
    const height = TOP + RECORD_SIZE - FLOOR_Y;
    const hitbox = new THREE.Mesh(new THREE.BoxGeometry(DEPTH, height, WIDTH));
    hitbox.name = "discography_hitbox";
    hitbox.visible = false;
    hitbox.position.set(WALL_X - DEPTH / 2, FLOOR_Y + height / 2, CENTER_Z);
    this.group.add(hitbox);
  }
}

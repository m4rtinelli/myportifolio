import * as THREE from "three";

/**
 * Acerta a textura dos monitores de áudio da mesa do estúdio.
 *
 * A textura é uma foto de frente da caixa sobre fundo claro. No .glb o
 * recorte está torto (o fundo aparece nas bordas), a foto fica 18% mais
 * larga que a caixa de verdade e a traseira mostra um pedaço do alto-falante.
 * Refazer a uv aqui evita reabrir o Blender e reexportar o modelo.
 */

const MONITORS = ["caiax_de_som", "caixa_de_som"];

/* Recortes em pixels da foto de 1000 x 1000. */
const PHOTO_SIZE = 1000;
const FRONT = { left: 318, right: 684, top: 149, bottom: 864 };
/* Um trecho liso do gabinete, para as faces que a foto não mostra. */
const CABINET = { left: 322, right: 354, top: 346, bottom: 410 };

/* No espaço local da caixa (um cubo de -1 a 1): a frente é -x, z cresce para
   a esquerda de quem olha e y cresce para baixo. */
function mapFaces(geometry) {
  const { position, normal, uv } = geometry.attributes;

  for (let i = 0; i < uv.count; i += 1) {
    const isFront = normal.getX(i) < -0.5;
    const isSide = Math.abs(normal.getZ(i)) > 0.5;
    const isLid = Math.abs(normal.getY(i)) > 0.5;

    const across = isSide ? position.getX(i) : -position.getZ(i);
    const down = isLid ? position.getX(i) : position.getY(i);

    const crop = isFront ? FRONT : CABINET;
    uv.setXY(
      i,
      THREE.MathUtils.mapLinear(across, -1, 1, crop.left, crop.right) / PHOTO_SIZE,
      THREE.MathUtils.mapLinear(down, -1, 1, crop.top, crop.bottom) / PHOTO_SIZE
    );
  }

  uv.needsUpdate = true;
}

/** @param {THREE.Object3D} root – a cena do glTF já carregada */
export function fixStudioMonitors(root) {
  MONITORS.forEach((name) => {
    const monitor = root.getObjectByName(name);
    if (!monitor?.isMesh) {
      console.warn(`[monitors] "${name}" nao achado no .glb; uv original mantida`);
      return;
    }

    mapFaces(monitor.geometry);

    // A largura passa a seguir a foto; altura, fundo e centro não mudam.
    const ratio = (FRONT.right - FRONT.left) / (FRONT.bottom - FRONT.top);
    monitor.scale.z = Math.sign(monitor.scale.z) * Math.abs(monitor.scale.y) * ratio;
  });
}

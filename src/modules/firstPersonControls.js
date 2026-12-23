import * as THREE from "three";

/* Teclas de movimento: [frente, direita]. */
const MOVE_KEYS = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
};
const JUMP_KEY = "Space";

const MAX_PITCH = 1.48; // ~85 graus: olhar para cima sem virar de ponta-cabeça
const MAX_DELTA = 0.1; // ao voltar para a aba, o tempo parado não vira um salto
const BODY_RADIUS = 0.3; // distância mínima até a parede
const STEP_HEIGHT = 0.35; // até aqui se sobe andando; acima disso, só pulando

/* Quanto a velocidade se aproxima da desejada, por segundo. No ar é baixo:
   dá para corrigir o pulo, mas o embalo continua. */
const GROUND_GRIP = 12;
const AIR_GRIP = 2.5;
const STEP_EASE = 5; // subida suave em degraus e objetos baixos

export class FirstPersonCameraControl {
  constructor(camera, domElement, rayCastObjects) {
    this.camera = camera;
    this.domElement = domElement;
    this._isEnabled = false;
    this._rayCastObjects = rayCastObjects;
    this._waistOffset = -1; // altura do raio, a partir dos olhos
    this._rayCaster = new THREE.Raycaster();
    this._euler = new THREE.Euler(0, 0, 0, "YZX");
    this._prevMouseX = 0;
    this._prevMouseY = 0;

    /* As teclas que estão apertadas agora. A direção sai sempre daqui, então
       soltar uma não apaga as outras. */
    this._keys = new Set();
    this._jumpQueued = false;
    this._velocity = new THREE.Vector3();
    this._grounded = false;
    this._lastGround = null;

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._wish = new THREE.Vector3();
    this._direction = new THREE.Vector3();
    this._normal = new THREE.Vector3();
    this._down = new THREE.Vector3(0, -1, 0);

    this.applyGravity = true;
    this.applyCollision = true;
    this.lookflag = 1;
    this.lookSpeed = 0.008;
    this.moveSpeed = 3.0; // unidades por segundo
    this.jumpHeight = 0.45; // metros
    this.playerHeight = 1.7;
    this.g = 9.8; // gravidade realista em m/s^2
    this.bindmousedown = this.onMouseDown.bind(this);
    this.bindmouseup = this.onMouseUp.bind(this);
    this.bindmousemove = this.onMouseMove.bind(this);
    this.bindonKeyDown = this.onKeyDown.bind(this);
    this.bindonKeyUp = this.onKeyUp.bind(this);
    this.bindrelease = this.releaseKeys.bind(this);
  }

  set colliders(colliders) {
    this._rayCastObjects = colliders;
  }

  set enabled(isEnabled) {
    if (this._isEnabled != isEnabled) {
      this._isEnabled = isEnabled;
      this._euler.setFromQuaternion(this.camera.quaternion);
      if (isEnabled) this.addEvents();
      else this.removeEvents();
    }
  }

  get enabled() {
    return this._isEnabled;
  }

  addEvents() {
    this.domElement.addEventListener("mousedown", this.bindmousedown, false);
    // Na janela: soltar o botão fora do canvas também encerra o arrasto.
    window.addEventListener("mouseup", this.bindmouseup, false);
    window.addEventListener("blur", this.bindrelease, false);
    document.body.addEventListener("keydown", this.bindonKeyDown, false);
    document.body.addEventListener("keyup", this.bindonKeyUp, false);
  }

  removeEvents() {
    this.domElement.removeEventListener("mousedown", this.bindmousedown);
    window.removeEventListener("mouseup", this.bindmouseup);
    window.removeEventListener("blur", this.bindrelease);
    document.body.removeEventListener("keydown", this.bindonKeyDown);
    document.body.removeEventListener("keyup", this.bindonKeyUp);
    this.onMouseUp();

    // Com um menu aberto o keyup não chega aqui: sem isto o jogador sairia
    // andando sozinho ao fechar. O último chão vale só para a sala atual.
    this.releaseKeys();
    this._velocity.x = 0;
    this._velocity.z = 0;
    this._lastGround = null;
  }

  releaseKeys() {
    this._keys.clear();
    this._jumpQueued = false;
  }

  onMouseDown(event) {
    this.domElement.addEventListener("mousemove", this.bindmousemove, false);
    this._prevMouseX = event.screenX;
    this._prevMouseY = event.screenY;
  }

  onMouseMove(event) {
    let movementX = this._prevMouseX ? event.screenX - this._prevMouseX : 0;
    let movementY = this._prevMouseY ? event.screenY - this._prevMouseY : 0;
    this._euler.y -= movementX * this.lookSpeed;
    this._setPitch(this._euler.x - movementY * this.lookflag * this.lookSpeed);
    this._prevMouseX = event.screenX;
    this._prevMouseY = event.screenY;
  }

  onMouseUp() {
    this.domElement.removeEventListener("mousemove", this.bindmousemove);
  }

  onKeyDown(event) {
    // Ctrl+R, Cmd+W e companhia continuam sendo do navegador.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!MOVE_KEYS[event.code] && event.code !== JUMP_KEY) return;

    event.preventDefault();
    this._keys.add(event.code);
    // Guarda o toque: um tapa rápido pode começar e acabar entre dois frames.
    if (event.code === JUMP_KEY && !event.repeat) this._jumpQueued = true;
  }

  onKeyUp(event) {
    // Sem isto o espaço também clicaria no último botão usado (play, mudo).
    if (event.code === JUMP_KEY) event.preventDefault();
    this._keys.delete(event.code);
  }

  rotateX(value) {
    this._euler.y -= value * this.lookSpeed;
    this.camera.quaternion.setFromEuler(this._euler);
  }

  rotateY(value) {
    this._setPitch(this._euler.x - value * this.lookflag * 0.5 * this.lookSpeed);
  }

  _setPitch(pitch) {
    this._euler.x = THREE.MathUtils.clamp(pitch, -MAX_PITCH, MAX_PITCH);
    this.camera.quaternion.setFromEuler(this._euler);
  }

  update(deltaTime) {
    const delta = Math.min(deltaTime, MAX_DELTA);
    this._updateVertical(delta);
    this._updateHorizontal(delta);
  }

  /* ---------- pulo e gravidade ---------- */

  _updateVertical(delta) {
    if (!this.applyGravity || !this._rayCastObjects) return;

    const wantsJump = this._jumpQueued || this._keys.has(JUMP_KEY);
    this._jumpQueued = false;

    if (this._grounded && wantsJump) {
      this._velocity.y = Math.sqrt(2 * this.g * this.jumpHeight);
      this._grounded = false;
    }

    const { position } = this.camera;
    const nextY = position.y + this._velocity.y * delta - (this.g * delta * delta) / 2;
    const ground = this._cast(this._down);
    const standingY = ground ? ground.point.y + this.playerHeight : -Infinity;

    if (this._velocity.y <= 0 && nextY <= standingY) {
      // Pousou: encosta no chão, ou sobe aos poucos se o apoio for mais alto.
      const rise = standingY - position.y;
      position.y = rise <= 0 ? standingY : position.y + rise * (1 - Math.exp(-STEP_EASE * delta));
      this._velocity.y = 0;
      this._grounded = true;
      this._lastGround = (this._lastGround ?? new THREE.Vector3()).copy(position);
      return;
    }

    position.y = nextY;
    this._velocity.y -= this.g * delta;
    this._grounded = false;

    // Se escapar por alguma fresta do modelo, volta para o último chão.
    if (!ground && this._lastGround && position.y < this._lastGround.y - 10) {
      position.copy(this._lastGround);
      this._velocity.set(0, 0, 0);
    }
  }

  /* ---------- andar ---------- */

  _updateHorizontal(delta) {
    let forward = 0;
    let right = 0;
    this._keys.forEach((code) => {
      const move = MOVE_KEYS[code];
      if (!move) return;
      forward += move[0];
      right += move[1];
    });

    // A câmera não rola, então o eixo x dela é sempre horizontal.
    this._right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this._forward.crossVectors(this.camera.up, this._right);

    this._wish
      .set(0, 0, 0)
      .addScaledVector(this._forward, Math.sign(forward))
      .addScaledVector(this._right, Math.sign(right));
    // Na diagonal os dois eixos somados dariam 41% a mais de velocidade.
    if (this._wish.lengthSq() > 0) this._wish.setLength(this.moveSpeed);

    /* No ar e sem tecla nenhuma o embalo segue, como num pulo de verdade. */
    const steering = this._wish.lengthSq() > 0;
    const grip = this._grounded ? GROUND_GRIP : steering ? AIR_GRIP : 0;
    const blend = 1 - Math.exp(-grip * delta);
    this._velocity.x += (this._wish.x - this._velocity.x) * blend;
    this._velocity.z += (this._wish.z - this._velocity.z) * blend;

    if (Math.hypot(this._velocity.x, this._velocity.z) < 0.01) {
      this._velocity.x = 0;
      this._velocity.z = 0;
      return;
    }

    if (this.applyCollision && this._rayCastObjects) this._slideAlongWalls(delta);

    this.camera.position.x += this._velocity.x * delta;
    this.camera.position.z += this._velocity.z * delta;
  }

  /*
   * Tira da velocidade só a parte que entra na parede, e o resto desliza ao
   * longo dela. Duas voltas bastam para um canto; se a terceira ainda bater,
   * para.
   */
  _slideAlongWalls(delta) {
    for (let pass = 0; pass < 3; pass += 1) {
      const speed = Math.hypot(this._velocity.x, this._velocity.z);
      if (speed < 0.001) return;

      this._direction.set(this._velocity.x / speed, 0, this._velocity.z / speed);
      const hit = this._castBody(this._direction);
      if (!hit || hit.distance > 1) return;

      this._normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      this._normal.y = 0;
      // Face quase deitada: não há por onde deslizar, conta como de frente.
      if (this._normal.length() < 0.2) this._normal.copy(this._direction).negate();
      this._normal.normalize();
      // Os materiais são de dupla face; a normal pode vir do lado de lá.
      if (this._normal.dot(this._direction) > 0) this._normal.negate();

      const facing = -this._normal.dot(this._direction);
      const gap = hit.distance * facing;
      if (gap - speed * facing * delta > BODY_RADIUS) return;

      if (pass === 2) {
        this._velocity.x = 0;
        this._velocity.z = 0;
        return;
      }

      this._velocity.x += this._normal.x * speed * facing;
      this._velocity.z += this._normal.z * speed * facing;
    }
  }

  _cast(direction) {
    return this._castFrom(this._waistOffset, direction);
  }

  /* O que estiver mais perto na altura da cintura ou do joelho. */
  _castBody(direction) {
    const waist = this._cast(direction);
    const knee = this._castFrom(STEP_HEIGHT - this.playerHeight, direction);
    if (!waist || !knee) return waist ?? knee;
    return knee.distance < waist.distance ? knee : waist;
  }

  _castFrom(height, direction) {
    this._rayCaster.ray.origin.copy(this.camera.position);
    this._rayCaster.ray.origin.y += height;
    this._rayCaster.ray.direction.copy(direction);
    return this._rayCaster.intersectObject(this._rayCastObjects, true)[0] ?? null;
  }
}

// 3D 袋棍球(lacrosse3d)——curling3d fork:輪流射門對決(07-13 佇列⑨,最後一項!)
// 你射門(瞄準+蓄力+AI 守門員撲救)⇄ 換邊你控守門員擋阿福射門;進球多者勝。
// 照 3d-game-kit:判定=畫面(袋棍球即時物理)、量值可調(每人 3/5/7 球)、V 五檔視角、字幕+人聲、溫柔規則(無衝撞)。
import * as THREE from "three";
import { animateIdleHead, animateCrowdCheer, EAR_SAFE_PHI } from "./idle-life.js"; // idle 生動已抽成 3d-figure-kit 共用資產

export const DIFFICULTY_LABELS = { kids: "幼兒", child: "兒童", easy: "入門", normal: "標準", hard: "職業" };
// goalie=AI 守門速度;aim=AI 射門準度;react=AI 守門反應延遲(秒)
export const DIFFICULTY_PRESETS = {
  kids:   { goalie: 1.0, aim: 0.3,  react: 0.6 },
  child:  { goalie: 1.5, aim: 0.45, react: 0.48 },
  easy:   { goalie: 1.9, aim: 0.58, react: 0.38 },
  normal: { goalie: 2.8, aim: 0.72, react: 0.24 },
  hard:   { goalie: 3.8, aim: 0.86, react: 0.14 },
};
export const GAME_MODES = {
  solo:   { id: "solo",   label: "單人練習" },
  vsai:   { id: "vsai",   label: "對戰 AI" },
  duel2p: { id: "duel2p", label: "雙人同機" },
};

// 球場幾何:z 軸向前(-z=球門)
const RINK_HALF_W = 2.6;
const RINK_LEN = 15;
const GOAL_Z = -12.6;      // 球門線
const GOAL_W = 2.0;        // 門寬
const SHOOT_Z = -4.6;      // 射門起點(藍線)
const PUCK_R = 0.09;
const GOALIE_R = 0.34;     // 守門員擋球半徑
const FRICTION = 0.5;      // 草地減速(m/s²)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);

export class HockeyGame {
  constructor({ canvas }) {
    this.canvas = canvas;
    this.onEvent = null;
    this.onHud = null;
    this.modeId = "vsai";
    this.difficulty = "easy";
    this.totalShots = 5;
    this.phase = "menu"; // menu | aiming | charging | shooting | defAim | defending | settle | done
    this.message = "";
    this.aimX = 0;
    this.aimAngle = 0;
    this.power = 0;
    this.powerDir = 1;
    this.cameraShake = 0;
    this.camView = 0;
    try {
      const saved = Number(localStorage.getItem("lacrosse3d-camview"));
      if ([0, 1, 2, 3, 4].includes(saved)) this.camView = saved;
    } catch { /* ignore */ }
    this._setupScene();
    this._buildRink();
    this._buildActors();
    this._buildCrowd();
    this._hudTimer = 0;
    this.time = 0;
  }

  get preset() { return DIFFICULTY_PRESETS[this.difficulty]; }
  emit(type, payload = {}) { if (this.onEvent) this.onEvent({ type, ...payload }); }
  // 進攻方:home 先射,逐球輪流
  attackerIsHome() { return this.shotIdx % 2 === 0; }
  humanAttacking() { return this.modeId !== "vsai" || this.attackerIsHome(); }

  _setupScene() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101a2e);
    this.camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 100);
    this._camPos = new THREE.Vector3(0, 2.2, SHOOT_Z + 4.2);
    this._camLook = new THREE.Vector3(0, 0.4, GOAL_Z);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xeaf4ff, 2.0);
    sun.position.set(-6, 12, 4);
    this.scene.add(sun);
  }

  _buildRink() {
    const g = new THREE.Group();
    // 草地
    const ice = new THREE.Mesh(
      new THREE.PlaneGeometry(RINK_HALF_W * 2 + 0.4, RINK_LEN + 4),
      new THREE.MeshStandardMaterial({ color: 0x4c9a4f, roughness: 0.9, metalness: 0 }),
    );
    ice.rotation.x = -Math.PI / 2;
    ice.position.z = -RINK_LEN / 2 + 2;
    g.add(ice);
    // 側板(白色圍欄+淺藍上緣)
    for (const s of [-1, 1]) {
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.5, RINK_LEN + 4),
        new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.6 }),
      );
      board.position.set(s * (RINK_HALF_W + 0.15), 0.25, -RINK_LEN / 2 + 2);
      g.add(board);
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.06, RINK_LEN + 4),
        new THREE.MeshStandardMaterial({ color: 0xe8842f, roughness: 0.5 }),
      );
      trim.position.set(s * (RINK_HALF_W + 0.15), 0.53, -RINK_LEN / 2 + 2);
      g.add(trim);
    }
    // 紅線(中線)+藍線(射門起點)+球門線
    for (const [z, c, w] of [[SHOOT_Z + 2.4, 0xd23b3b, 0.1], [SHOOT_Z, 0x2f6fd6, 0.08], [GOAL_Z, 0xd23b3b, 0.06]]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(RINK_HALF_W * 2, w), new THREE.MeshBasicMaterial({ color: c }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.006, z);
      g.add(line);
    }
    // 守門員弧線(藍淺弧)
    const crease = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 24, 0, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x9fc8ee, transparent: true, opacity: 0.5 }),
    );
    crease.rotation.x = -Math.PI / 2;
    crease.rotation.z = Math.PI;
    crease.position.set(0, 0.005, GOAL_Z + 0.02);
    g.add(crease);
    // 球門:門柱+橫樑+網
    const post = new THREE.MeshStandardMaterial({ color: 0xd23b3b, roughness: 0.4 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 10), post);
      p.position.set(s * GOAL_W / 2, 1.25, GOAL_Z);
      g.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, GOAL_W + 0.1, 10), post);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 2.5, GOAL_Z); // 加高:打飛球要能過守門員頭頂(07-14 拍板)
    g.add(bar);
    const net = new THREE.Mesh(
      new THREE.BoxGeometry(GOAL_W, 2.4, 0.7),
      new THREE.MeshStandardMaterial({ color: 0xdfe8f2, roughness: 0.9, transparent: true, opacity: 0.45 }),
    );
    net.position.set(0, 1.2, GOAL_Z - 0.36);
    g.add(net);
    // 周圍地板+背板
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(16, RINK_LEN + 12),
      new THREE.MeshStandardMaterial({ color: 0x1c2740, roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.03, -RINK_LEN / 2 + 2);
    g.add(floor);
    // 觀眾臉部鐵則:兩側看台(在五視角鏡頭之外),臉朝球場
    for (const s of [-1, 1]) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 1.4, RINK_LEN + 6),
        new THREE.MeshStandardMaterial({ color: 0x18203a, roughness: 1 }),
      );
      stand.position.set(s * 8.8, 0.7, -RINK_LEN / 2 + 2);
      g.add(stand);
    }
    const N = 80;
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshStandardMaterial({ roughness: 0.9 }), N);
    const torsos = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.3, 0.16), new THREE.MeshStandardMaterial({ roughness: 1 }), N);
    const eyesW = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 6, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), N * 2);
    const pupils = new THREE.InstancedMesh(new THREE.SphereGeometry(0.016, 5, 5), new THREE.MeshStandardMaterial({ color: 0x1a1a1a }), N * 2);
    const mouths = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshStandardMaterial({ color: 0x8a2e2e }), N);
    const dummy = new THREE.Object3D();
    const palette = [0xe86a5a, 0x5aa1e8, 0xe8c95a, 0x7fd48a, 0xc98ae0, 0xf2f2f2];
    const skins = [0xf2c89a, 0xe6b183, 0xd9a06f];
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const put = (inst, idx, x, y, z, sx = 1, sy = 1, sz = 1) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    };
    for (let i = 0; i < N; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const f = -side;
      const x = side * rand(8.4, 9.3);
      const y = rand(1.55, 1.85);
      const z = rand(-RINK_LEN - 1, 2.5);
      put(heads, i, x, y, z);
      heads.setColorAt(i, new THREE.Color(pick(skins)));
      put(torsos, i, x, y - 0.3, z);
      torsos.setColorAt(i, new THREE.Color(pick(palette)));
      put(eyesW, i * 2, x + f * 0.115, y + 0.035, z - 0.062);
      put(eyesW, i * 2 + 1, x + f * 0.115, y + 0.035, z + 0.062);
      put(pupils, i * 2, x + f * 0.145, y + 0.035, z - 0.062);
      put(pupils, i * 2 + 1, x + f * 0.145, y + 0.035, z + 0.062);
      if (i % 2 === 0) put(mouths, i, x + f * 0.13, y - 0.055, z, 0.5, 0.45, 1.8);
      else put(mouths, i, x + f * 0.135, y - 0.05, z, 0.8, 1.0, 0.8);
    }
    g.add(heads, torsos, eyesW, pupils, mouths);
    this.scene.add(g);
  }

  // 袋棍球員(矩形身體+長腿v2鐵則;head 2.12/胸1.42/腿pivot1.0)+球桿在外層 group
  _makeSkater(jersey, { helmet = 0x2a2f3a } = {}) {
    const g = new THREE.Group();
    const jer = new THREE.MeshStandardMaterial({ color: jersey, roughness: 0.85 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x28303c, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf2d8b0, roughness: 0.7, emissive: 0x8a7355, emissiveIntensity: 0.4 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x25201a });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mkLimb = ({ upperMat, lowerMat, upperLen, lowerLen, upperR, lowerR, end }) => {
      const pivot = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(upperR, upperLen, 4, 8), upperMat);
      upper.position.y = -upperLen / 2;
      pivot.add(upper);
      const joint = new THREE.Group();
      joint.position.y = -upperLen;
      pivot.add(joint);
      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(lowerR, lowerLen, 4, 8), lowerMat);
      lower.position.y = -lowerLen / 2;
      joint.add(lower);
      if (end === "skate") {
        const boot = new THREE.Mesh(new THREE.BoxGeometry(lowerR * 2.1, lowerR * 1.4, lowerR * 3.4), new THREE.MeshStandardMaterial({ color: 0x1f2630, roughness: 0.7 }));
        boot.position.set(0, -lowerLen - lowerR * 0.5, lowerR * 0.8);
        joint.add(boot);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(lowerR * 0.4, lowerR * 0.35, lowerR * 3.8), new THREE.MeshStandardMaterial({ color: 0xcfd8e2, roughness: 0.3, metalness: 0.6 }));
        blade.position.set(0, -lowerLen - lowerR * 1.35, lowerR * 0.8);
        joint.add(blade);
      } else {
        const r = lowerR;
        const hand = new THREE.Group();
        hand.position.y = -lowerLen - r * 0.2;
        const palm = new THREE.Mesh(new THREE.BoxGeometry(r * 2.2, r * 1.7, r * 1.0), skin);
        palm.position.y = -r * 0.85;
        hand.add(palm);
        for (let i = 0; i < 4; i += 1) {
          const finger = new THREE.Mesh(new THREE.BoxGeometry(r * 0.44, r * 1.25, r * 0.55), skin);
          finger.position.set((i - 1.5) * r * 0.54, -r * 2.1, 0);
          finger.rotation.x = 0.14;
          hand.add(finger);
        }
        const thumb = new THREE.Mesh(new THREE.BoxGeometry(r * 0.5, r * 1.0, r * 0.55), skin);
        thumb.position.set(r * 1.3, -r * 0.95, r * 0.1);
        thumb.rotation.z = -0.55;
        hand.add(thumb);
        joint.add(hand);
      }
      return { pivot, joint };
    };
    // 矩形身體(07-13 鐵則)+長腿 v2(07-14)
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.76, 0.32), jer);
    chest.position.y = 1.42;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.2, 12), skin);
    neck.position.y = 1.88;
    const waist = new THREE.Group();
    waist.position.y = 1.16;
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.3, 0.27), jer);
    belly.position.y = -0.05;
    const hip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.27), pantsMat);
    hip.position.y = -0.26;
    waist.add(belly, hip);
    // head 本身即 headGroup(樞紐=頭中心 y2.12,各元件 y 以頭中心為 0)——idle 轉頭轉整顆頭連臉
    const head = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.25, 18, 18), skin);
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), skin);
    earL.scale.set(0.45, 1, 0.8);
    earL.position.set(-0.245, -0.01, 0);
    const earR = earL.clone();
    earR.position.x = 0.245;
    // 袋棍球頭盔(安全第一)——耳前無髮鐵律:兩件式。①頭頂瓜皮殼(theta 0→0.32π,帽緣高於眉/眼/耳)
    // ②後腦半球用 EAR_SAFE_PHI(phi 1.06π~1.94π,前緣一律留耳後 z<0);兩鬢與耳前露出臉頰+耳朵。
    const helmMat = new THREE.MeshStandardMaterial({ color: helmet, roughness: 0.5 });
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.272, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.32), helmMat);
    helm.position.y = 0.01;
    const helmBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.258, 16, 12, EAR_SAFE_PHI.start, EAR_SAFE_PHI.end - EAR_SAFE_PHI.start, Math.PI * 0.14, Math.PI * 0.5),
      helmMat,
    );
    helmBack.position.y = 0.05;
    const eL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 10), white); eL.position.set(-0.09, 0.06, 0.21);
    const eR = eL.clone(); eR.position.x = 0.09;
    const pL = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), dark); pL.position.set(-0.09, 0.06, 0.25);
    const pR = pL.clone(); pR.position.x = 0.09;
    // 眉毛(五官補齊:眼/瞳/眉/嘴/耳)——在眉 y0.14 高於眼 y0.06,不被帽緣蓋
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.02), dark);
    browL.position.set(-0.09, 0.14, 0.22); browL.rotation.z = 0.16;
    const browR = browL.clone(); browR.position.x = 0.09; browR.rotation.z = -0.16;
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 14, Math.PI), dark);
    mouth.position.set(0, -0.08, 0.21);
    mouth.rotation.z = Math.PI;
    head.add(skull, earL, earR, helm, helmBack, eL, eR, pL, pR, browL, browR, mouth);
    head.position.y = 2.12;
    const armL = mkLimb({ upperMat: jer, lowerMat: skin, upperLen: 0.3, lowerLen: 0.28, upperR: 0.07, lowerR: 0.058, end: "hand" });
    armL.pivot.position.set(-0.4, 1.72, 0);
    armL.joint.rotation.x = -0.35;
    const armR = mkLimb({ upperMat: jer, lowerMat: skin, upperLen: 0.3, lowerLen: 0.28, upperR: 0.07, lowerR: 0.058, end: "hand" });
    armR.pivot.position.set(0.4, 1.72, 0);
    armR.joint.rotation.x = -0.35;
    const legL = mkLimb({ upperMat: pantsMat, lowerMat: pantsMat, upperLen: 0.44, lowerLen: 0.42, upperR: 0.09, lowerR: 0.072, end: "skate" });
    legL.pivot.position.set(-0.15, 1.0, 0);
    const legR = mkLimb({ upperMat: pantsMat, lowerMat: pantsMat, upperLen: 0.44, lowerLen: 0.42, upperR: 0.09, lowerR: 0.072, end: "skate" });
    legR.pivot.position.set(0.15, 1.0, 0);
    g.add(legL.pivot, legR.pivot, chest, neck, waist, armL.pivot, armR.pivot, head);
    // 球桿(外層 group=動畫不干擾,fencing 前例)
    const stick = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8), new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.6 }));
    shaft.rotation.x = 0.5;
    shaft.position.set(0.42, 0.9, 0.5);
    // 袋棍頭框:白色橢圓框+米色網面(lacrosse crosse)
    const headFrame = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 18), new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5 }));
    headFrame.scale.set(1, 1.35, 1);
    headFrame.rotation.x = Math.PI / 2 - 0.5;
    headFrame.position.set(0.42, 0.16, 1.22);
    const netMesh = new THREE.Mesh(new THREE.CircleGeometry(0.115, 14), new THREE.MeshStandardMaterial({ color: 0xe9dfc8, roughness: 0.9, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    netMesh.scale.set(1, 1.35, 1);
    netMesh.rotation.x = Math.PI / 2 - 0.5;
    netMesh.position.copy(headFrame.position);
    stick.add(shaft, headFrame, netMesh);
    g.add(stick);
    g.userData = { armL: armL.pivot, armR: armR.pivot, legL: legL.pivot, legR: legR.pivot, head, headGroup: head, mouth, smile: mouth, stick };
    return g;
  }

  _buildActors() {
    // 射手(藍=你),面向 -z(球門)
    this.shooter = this._makeSkater(0x2a5ac8);
    this.shooter.rotation.y = Math.PI;
    this.shooter.scale.setScalar(0.85);
    this.shooter.userData.glancePhase = 0; this.shooter.userData.glancePeriod = 5.4; // idle 轉頭錯開
    this.scene.add(this.shooter);
    // 守門員(紅=阿福;換邊時=你),面向 +z
    this.goalieFig = this._makeSkater(0xc83a3a, { helmet: 0xd23b3b });
    this.goalieFig.scale.setScalar(0.9);
    this.goalieFig.userData.glancePhase = 2.9; this.goalieFig.userData.glancePeriod = 6.3; // 與射手不同相位/週期
    this.scene.add(this.goalieFig);
    // 袋棍球
    this.puckMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PUCK_R * 1.4, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xff7f2a, roughness: 0.55 }),
    );
    this.puckMesh.position.y = PUCK_R * 1.4;
    this.scene.add(this.puckMesh);
    // 瞄準線
    this.aimLine = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const seg = new THREE.Mesh(
        new THREE.PlaneGeometry(0.05, 0.5),
        new THREE.MeshBasicMaterial({ color: 0xffe070, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
      );
      seg.rotation.x = -Math.PI / 2;
      seg.position.set(0, 0.01, -(0.7 + i * 0.9));
      this.aimLine.add(seg);
    }
    this.scene.add(this.aimLine);
    this.puck = null;
    this.goalieX = 0;
  }

  // 前排觀眾人偶(輕量 bust:torso + headGroup + 雙臂),供 animateCrowdCheer 舉手歡呼+左右看。
  // 五官齊 + 耳前無髮鐵律(髮兩件式:瓜皮帽 + 後腦 EAR_SAFE_PHI 半球,耳前露臉頰+耳朵)。
  _makeSpectator(coat, skinHex, hairHex) {
    const group = new THREE.Group();
    const rig = new THREE.Group();
    group.add(rig);
    const coatMat = new THREE.MeshStandardMaterial({ color: coat, roughness: 0.9 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: hairHex, roughness: 0.85 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x25201a });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    // 身體(小 bust,底 y0,上緣 y0.4)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, 0.18), coatMat);
    torso.position.y = 0.2;
    rig.add(torso);
    // 頭+臉群組(樞紐=頭中心 y0.6)
    const headGroup = new THREE.Group();
    headGroup.position.y = 0.6;
    rig.add(headGroup);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 14), skinMat);
    headGroup.add(skull);
    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), skinMat);
    earL.scale.set(0.45, 1, 0.8); earL.position.set(-0.147, -0.006, 0);
    const earR = earL.clone(); earR.position.x = 0.147;
    headGroup.add(earL, earR);
    // 髮兩件式(耳前無髮):瓜皮帽 theta 0→0.32π + 後腦 EAR_SAFE_PHI 半球
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.163, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), hairMat);
    hairCap.position.y = 0.006;
    const hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.156, 14, 10, EAR_SAFE_PHI.start, EAR_SAFE_PHI.end - EAR_SAFE_PHI.start, Math.PI * 0.14, Math.PI * 0.5),
      hairMat,
    );
    hairBack.position.y = 0.03;
    headGroup.add(hairCap, hairBack);
    const eL = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 10), white); eL.position.set(-0.054, 0.036, 0.126);
    const eR = eL.clone(); eR.position.x = 0.054;
    const pL = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), dark); pL.position.set(-0.054, 0.036, 0.15);
    const pR = pL.clone(); pR.position.x = 0.054;
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.014, 0.014), dark);
    browL.position.set(-0.054, 0.084, 0.13); browL.rotation.z = 0.16;
    const browR = browL.clone(); browR.position.x = 0.054; browR.rotation.z = -0.16;
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 8, 12, Math.PI), dark);
    smile.position.set(0, -0.048, 0.126); smile.rotation.z = Math.PI;
    headGroup.add(eL, eR, pL, pR, browL, browR, smile);
    // 雙臂(pivot=肩、joint=肘;animateCrowdCheer 靠這兩個 group 舉手)
    const mkArm = (x) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.34, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.16, 4, 6), coatMat);
      upper.position.y = -0.08; pivot.add(upper);
      const joint = new THREE.Group();
      joint.position.y = -0.16; pivot.add(joint);
      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.14, 4, 6), skinMat);
      lower.position.y = -0.07; joint.add(lower);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), skinMat);
      hand.position.y = -0.15; joint.add(hand);
      rig.add(pivot);
      return { pivot, joint };
    };
    const leftArm = mkArm(-0.17);
    const rightArm = mkArm(0.17);
    return { group, rig, torso, headGroup, smile, leftArm, rightArm };
  }

  // 前排個別觀眾(舉手人浪)——原 InstancedMesh 看台留作靜態背景,這排疊在前緣、面向球場。
  // 相位=座號×0.9 + 對側偏移(決定性,禁用 Math.random)→ 此起彼落不整齊劃一。
  _buildCrowd() {
    this.crowdFigures = [];
    const g = new THREE.Group();
    const coats = [0xd98a3d, 0x3d78d9, 0xc94f8f, 0x4fae6a, 0xb0552f, 0x8a5ac0];
    const hairs = [0x2b2119, 0x4a3526, 0x6b4a2f, 0x1c1c1c, 0x8a5a2b];
    const skins = [0xf2c89a, 0xe6b183, 0xd9a06f];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i += 1) {
        const idx = i + (side > 0 ? 3 : 0);
        const sp = this._makeSpectator(coats[idx % coats.length], skins[idx % skins.length], hairs[(i * 2 + (side > 0 ? 1 : 0)) % hairs.length]);
        sp.group.position.set(side * 7.9, 1.2, -11 + i * 2.6);
        sp.group.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2; // 面向球場中線(x=0)
        g.add(sp.group);
        this.crowdFigures.push({ fig: sp, phase: i * 0.9 + (side > 0 ? 1.7 : 0), rigY: sp.rig.position.y });
      }
    }
    this.scene.add(g);
  }

  applyPresentation({ modeId, difficulty, frames }) {
    if (GAME_MODES[modeId]) this.modeId = modeId;
    if (DIFFICULTY_PRESETS[difficulty]) this.difficulty = difficulty;
    this.totalShots = [3, 5, 7].includes(frames) ? frames : 5; // 量值通則:每人球數可選
  }

  startMatch() {
    this.players = this.modeId === "solo"
      ? [{ name: "你(藍)" }, { name: "守門機器人" }]
      : this.modeId === "vsai"
        ? [{ name: "你(藍)" }, { name: "阿福(紅)" }]
        : [{ name: "P1(藍)" }, { name: "P2(紅)" }];
    this.score = [0, 0];
    this.shotIdx = 0;
    this._beginShot();
    this.emit("match-start", {});
  }

  _beginShot() {
    this.goalieAction = null; // 每球開始重置撲救(07-14:預承諾制)
    this._diveT = 0;
    this.phase = this.humanAttacking() ? "aiming" : "defAim";
    this.aimX = 0;
    this.aimAngle = 0;
    this.power = 0;
    this.goalieX = 0;
    this.puck = null;
    const atkHome = this.attackerIsHome();
    const atkName = this.players[atkHome ? 0 : 1].name;
    const shotNo = Math.floor(this.shotIdx / 2) + 1;
    if (this.phase === "aiming") {
      this.message = `${atkName} 第 ${shotNo} 球——A/D 移位、W/S 調角度,按住蓄力放開射門!`;
    } else {
      this.message = `${atkName} 準備射門——用 A/D(或拖曳)移動守門員擋住它!`;
      this._aiAimT = rand(1.2, 2.0);
    }
    this.countdownT = 5.2; // 開踢倒數 5 秒(07-14 拍板)
    this._lastCount = 6;
    this._wantCharge = false;
    this.emit("turn", { name: atkName, attacking: this.humanAttacking() });
    this._pushHud();
  }

  // ── 操作 ──
  moveAim(dx) {
    if (this.phase === "aiming" || this.phase === "charging") {
      this.aimX = clamp(this.aimX + dx, -RINK_HALF_W + 0.3, RINK_HALF_W - 0.3);
    } else if (this.phase === "defending" || this.phase === "defAim") {
      if (this.goalieAction) return; // 已承諾撲救方向
      this.goalieX = clamp(this.goalieX - dx * 1.6, -(GOAL_W / 2 + 0.35), GOAL_W / 2 + 0.35); // 門後視角鏡像:螢幕左=世界+x(07-14 修正)
    }
  }
  turnAim(da) {
    if (this.phase !== "aiming" && this.phase !== "charging") return;
    this.aimAngle = clamp(this.aimAngle + da, -0.35, 0.35);
  }
  beginCharge() {
    if (this.phase === "aiming" && this.countdownT > 0) { this._wantCharge = true; return; } // 倒數中按住=排隊,歸零自動蓄力(07-14 修正)
    if (this.phase !== "aiming") return;
    this.phase = "charging";
    this.power = 0;
    this.powerDir = 1;
  }
  endCharge() {
    if (this.phase !== "charging") { this._wantCharge = false; return; }
    this._shoot(this.power, true);
  }
  // 挑射(過頂):球飛過守門員頭上,只有「向上飛撲」能擋(07-14 拍板)
  lobShot() {
    if ((this.phase !== "aiming" && this.phase !== "charging") || this.countdownT > 0) return;
    this._shoot(0.6, true, true);
    this.emit("lob", {});
  }

  // 守門四鍵承諾式撲救:left|right|up|spread(按了就撲,一球一次)
  dive(action) {
    // 07-14 修正:倒數結束後即可「預先承諾」撲救方向(defAim 也能按=真 PK 提前撲);倒數中不收
    if ((this.phase !== "defending" && this.phase !== "defAim") || this.countdownT > 0 || this.goalieAction) return;
    this.goalieAction = action;
    this._diveT = 0.55;
    this.emit("dive", { action });
  }

  cancelCharge() {
    this._wantCharge = false;
    if (this.phase !== "charging") return;
    this.phase = "aiming";
    this.power = 0;
  }

  _shoot(power, human, lob = false) {
    const speed = lob ? 10.5 : 7 + 9 * clamp(power, 0, 1);
    this.puck = {
      x: this.aimX, z: SHOOT_Z + 0.3,
      vx: Math.sin(this.aimAngle) * speed,
      vz: -Math.cos(this.aimAngle) * speed,
      power: clamp(power, 0, 1),
      lob, t: 0, judged: false,
      done: false,
    };
    if (human) { // 玩家進攻=AI 門將,重置給 AI react 用;玩家守門的預承諾要保留(07-14 修正)
      this.goalieAction = null;
      this._diveT = 0;
    }
    this.phase = human ? "shooting" : "defending";
    this._slapT = 0.3; // 揮桿動畫
    this._goalieReact = this.preset.react; // AI 守門反應延遲
    this.emit("shot", { power });
  }

  // AI 射門:瞄準死角(準度依難度)
  _aiShoot() {
    const acc = this.preset.aim;
    if (Math.random() < 0.28) { // AI 也會挑射過頂(07-14;可瞄左/中/右)
      const tx = [0, -(GOAL_W / 2 - 0.5), GOAL_W / 2 - 0.5][Math.floor(Math.random() * 3)];
      this.aimAngle = clamp(Math.atan2(tx, -GOAL_Z) + rand(-0.04, 0.04), -0.42, 0.42);
      this._shoot(0.6, false, true);
      return;
    }
    const corner = (Math.random() < 0.5 ? -1 : 1) * (GOAL_W / 2 - 0.18);
    const err = (1 - acc) * rand(-0.9, 0.9);
    const targetX = clamp(corner + err, -RINK_HALF_W + 0.3, RINK_HALF_W - 0.3);
    this.aimX = rand(-0.6, 0.6);
    const dz = GOAL_Z - (SHOOT_Z + 0.3);
    this.aimAngle = clamp(Math.atan2(targetX - this.aimX, -dz), -0.35, 0.35);
    this._shoot(rand(0.55, 0.95), false);
  }

  cycleCamView() {
    this.camView = (this.camView + 1) % 5;
    try { localStorage.setItem("lacrosse3d-camview", String(this.camView)); } catch { /* ignore */ }
    this.emit("status", { text: ["視角:射手後方。", "視角:球門後。", "視角:高空俯瞰。", "視角:左看台。", "視角:右看台。"][this.camView] });
  }

  // ── 主迴圈 ──
  update(dt) {
    if (this.phase === "menu" || this.phase === "done") return;
    if (this.phase === "charging") {
      this.power += this.powerDir * dt * 1.5;
      if (this.power >= 1) { this.power = 1; this.powerDir = -1; }
      if (this.power <= 0) { this.power = 0; this.powerDir = 1; }
    }
    if (this.countdownT > 0) { // 倒數 3-2-1(07-14)
      this.countdownT -= dt;
      const n = Math.ceil(this.countdownT);
      if (n !== this._lastCount && n >= 0) {
        this._lastCount = n;
        this.emit("count", { n: Math.max(0, n) });
      }
      if (this.countdownT <= 0 && this._wantCharge && this.phase === "aiming") { // 排隊的蓄力自動開始
        this._wantCharge = false;
        this.beginCharge();
      }
      this._pushHud();
    }
    if (this.phase === "defAim" && this.countdownT <= 0) {
      this._aiAimT -= dt;
      if (this._aiAimT <= 0) this._aiShoot();
    }
    if ((this.phase === "shooting" || this.phase === "defending") && this.puck && !this.puck.done) {
      this._stepPuck(dt);
    }
    if (this.phase === "settle") {
      this._settleTimer -= dt;
      if (this._settleTimer <= 0) this._advanceShot();
    }
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    this._hudTimer -= dt;
    if (this.phase === "charging" || this._hudTimer <= 0) { this._hudTimer = 0.12; this._pushHud(); }
  }

  _stepPuck(dt) {
    const p = this.puck;
    p.t = (p.t || 0) + dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    const sp = Math.hypot(p.vx, p.vz);
    const dec = FRICTION * dt;
    if (sp > dec) { p.vx -= (p.vx / sp) * dec; p.vz -= (p.vz / sp) * dec; }
    else { p.vx = 0; p.vz = 0; }
    // 側板反彈
    if (Math.abs(p.x) > RINK_HALF_W - PUCK_R) {
      p.x = Math.sign(p.x) * (RINK_HALF_W - PUCK_R);
      p.vx *= -0.75;
      this.emit("board", {});
    }
    // AI 守門(玩家進攻時):反應延遲後「一次性承諾」撲救(07-14 五鍵系統)
    if (this.phase === "shooting") {
      this._goalieReact -= dt;
      if (this._goalieReact <= 0 && !this.goalieAction) {
        const acc = clamp(this.preset.goalie / 4.4, 0.3, 0.95);
        if (p.lob) {
          const t2 = p.vz < -0.1 ? (GOAL_Z - p.z) / p.vz : 0;
          const px = p.x + p.vx * Math.max(0, t2);
          const upZone = px < -0.5 ? "upleft" : px > 0.5 ? "upright" : "up";
          this.goalieAction = Math.random() < acc ? upZone : ["up", "upleft", "upright", "left", "right"][Math.floor(Math.random() * 5)];
        } else {
          const t = p.vz < -0.1 ? (GOAL_Z - p.z) / p.vz : 0;
          const predX = p.x + p.vx * Math.max(0, t);
          const zone = predX < -0.55 ? "left" : predX > 0.55 ? "right" : "spread";
          this.goalieAction = Math.random() < acc ? zone : ["left", "right", "spread"][Math.floor(Math.random() * 3)];
        }
        this._diveT = 0.55;
      }
    }
    // 撲救判定(07-14 區域制:承諾方向對了才擋得住;打飛球只有上撲能擋)
    if (p.vz < 0 && !p.judged && Math.abs(p.z - (GOAL_Z + 0.35)) < 0.3) {
      p.judged = true;
      const act = this.goalieAction;
      let saved = false;
      if (p.lob) { // 挑射三區:左上撲/上撲/右上撲 各擋一區(07-14 六式)
        if (act === "up") saved = Math.abs(p.x) <= 0.62;
        else if (act === "upleft") saved = p.x < -0.15 && p.x > -(GOAL_W / 2 + 0.3);
        else if (act === "upright") saved = p.x > 0.15 && p.x < GOAL_W / 2 + 0.3;
        else saved = false;
      }
      else if (act === "left") saved = p.x < -0.12 && p.x > -(GOAL_W / 2 + 0.3);
      else if (act === "right") saved = p.x > 0.12 && p.x < GOAL_W / 2 + 0.3;
      else if (act === "spread") saved = Math.abs(p.x) < 0.6;
      else if (act === "up") saved = false;
      else saved = Math.abs(p.x - this.goalieX) < GOALIE_R * 0.6;
      if (saved) {
        p.vz = Math.abs(p.vz) * 0.35;
        p.vx += (p.x - this.goalieX) * 3;
        this.cameraShake = Math.max(this.cameraShake, 0.1);
        this._saveT = 0.4;
        this._saveDir = Math.sign(p.x - this.goalieX) || 1;
        this.emit("save", { byHuman: this.phase === "defending" });
      }
    }
    // 進球判定
    if (p.z < GOAL_Z && Math.abs(p.x) < GOAL_W / 2 - PUCK_R * 0.5) {
      p.done = true;
      const atk = this.attackerIsHome() ? 0 : 1;
      this.score[atk] += 1;
      this.cameraShake = Math.max(this.cameraShake, 0.2);
      this.emit("goal", { byHuman: this.phase === "shooting" && this.humanAttacking(), scorer: this.players[atk].name, score: [...this.score] });
      this._endShot();
      return;
    }
    // 出底線(門外)/停住=沒進
    if (p.z < GOAL_Z - 0.2 || (sp < 0.15 && p.z > GOAL_Z)) {
      p.done = true;
      this.emit("miss", { saved: false, byHuman: this.phase === "defending" });
      this._endShot();
      return;
    }
    // 反彈回頭滾過藍線=結束
    if (p.z > SHOOT_Z + 1.5) {
      p.done = true;
      this.emit("miss", { saved: true, byHuman: this.phase === "defending" });
      this._endShot();
    }
  }

  _endShot() {
    this.phase = "settle";
    this._settleTimer = 1.6;
    this._pushHud();
  }

  _advanceShot() {
    this.shotIdx += 1;
    if (this.shotIdx >= this.totalShots * 2) {
      this._finish();
      return;
    }
    if (this.shotIdx === this.totalShots * 2 - 1) this.emit("last-shot", {});
    this._beginShot();
  }

  _finish() {
    this.phase = "done";
    const [a, b] = this.score;
    let title, text;
    if (a === b) {
      title = `平手 ${a}:${b}!`;
      text = "勢均力敵——好射手也遇上了好門將!再來一場分高下!";
    } else {
      const youWin = a > b;
      title = this.modeId === "duel2p" ? (youWin ? "P1 獲勝!🏒" : "P2 獲勝!🏒") : (youWin ? "你贏了!🏒" : `${this.players[1].name} 贏了!`);
      text = `終場 ${a} 比 ${b}——${youWin || this.modeId === "duel2p" ? "漂亮的射門與撲救!" : "分數很接近,再來一場翻盤!"}`;
    }
    this.emit("match-end", { title, text, totals: this.score });
    this._pushHud();
  }

  _pushHud() {
    if (!this.onHud) return;
    this.onHud({
      phase: this.phase,
      modeLabel: GAME_MODES[this.modeId].label,
      message: this.message,
      power: this.power,
      charging: this.phase === "charging",
      defending: this.phase === "defending" || this.phase === "defAim",
      committed: !!this.goalieAction,
      countdown: Math.max(0, Math.ceil(this.countdownT || 0)),
      score: this.score ?? [0, 0],
      players: this.players ?? [],
      shotsTaken: this.shotIdx ?? 0,
      shotsTotal: (this.totalShots ?? 5) * 2,
      current: this.attackerIsHome ? (this.attackerIsHome() ? 0 : 1) : 0,
    });
  }

  render(dt) {
    this.time = (this.time || 0) + dt;
    // idle 生動:兩位主角偶爾平滑轉頭+微笑(相位/週期錯開);觀眾舉手歡呼+左右看(人浪)
    const su = this.shooter.userData, gu = this.goalieFig.userData;
    animateIdleHead(su.headGroup, su.smile, this.time, { phase: su.glancePhase, period: su.glancePeriod });
    animateIdleHead(gu.headGroup, gu.smile, this.time, { phase: gu.glancePhase, period: gu.glancePeriod });
    animateCrowdCheer(this.crowdFigures, this.time);
    const aiming = this.phase === "aiming" || this.phase === "charging";
    // 袋棍球
    if (this.puck) {
      const p0 = this.puck;
      let arcH = 0;
      if (p0.lob) { // 打飛球:高拋物線過守門員頭頂(07-14 拍板)
        const dur = Math.abs((GOAL_Z - (SHOOT_Z + 0.3)) / (p0.vz || -1));
        const prog = clamp(p0.t / Math.max(0.01, dur), 0, 1.2);
        const ph = (prog - 0.62) / 0.62;
        arcH = Math.max(0, 2.15 * (1 - ph * ph));
      }
      this.puckMesh.visible = true;
      this.puckMesh.position.set(p0.x, 0.025 + arcH, p0.z);
    } else {
      this.puckMesh.visible = aiming || this.phase === "defAim";
      this.puckMesh.position.set(this.phase === "defAim" ? this.aimX : this.aimX, 0.025, SHOOT_Z + 0.3);
    }
    // 射手(進攻方):站在球後
    const shooterHome = this.attackerIsHome();
    this.shooter.visible = this.phase !== "menu";
    const sx = this.puck && !this.puck.done ? undefined : this.aimX;
    if (sx !== undefined) this.shooter.position.set(sx + 0.35, 0, SHOOT_Z + 0.85);
    this.shooter.traverse((o) => {
      if (o.isMesh && o.material && o.material.color && [0x2a5ac8, 0xc83a3a].includes(o.material.color.getHex())) {
        o.material.color.setHex(shooterHome ? 0x2a5ac8 : 0xc83a3a); // 射手球衣=進攻方顏色
      }
    });
    // 揮桿動畫
    const ud = this.shooter.userData;
    if (this._slapT > 0) {
      this._slapT -= dt;
      const k = Math.sin(clamp(1 - this._slapT / 0.3, 0, 1) * Math.PI);
      ud.stick.rotation.x = -k * 0.9;
      ud.armR.rotation.x = -0.35 - k * 1.2;
    } else if (this.phase === "charging") {
      ud.stick.rotation.x = 0.5 + this.power * 0.5; // 蓄力後拉
      ud.armR.rotation.x = -0.35 + this.power * 0.5;
    } else {
      ud.stick.rotation.x *= Math.max(0, 1 - dt * 8);
      ud.armR.rotation.x += (-0.35 - ud.armR.rotation.x) * Math.min(1, dt * 8);
    }
    // 守門員
    this.goalieFig.position.set(this.goalieX, 0, GOAL_Z + 0.35);
    const gud = this.goalieFig.userData;
    if (this._diveT > 0 && this.goalieAction) { // 四式撲救動畫(07-14 五鍵系統)
      this._diveT -= dt;
      const k = Math.sin(clamp(1 - this._diveT / 0.55, 0, 1) * Math.PI);
      const act = this.goalieAction;
      if (act === "left" || act === "right") {
        const dir = act === "left" ? -1 : 1;
        this.goalieFig.position.x = this.goalieX + dir * k * 1.0;
        this.goalieFig.rotation.z = -dir * k * 1.1;
      } else if (act === "upleft" || act === "upright") { // 斜上飛撲(07-14 六式)
        const dir = act === "upleft" ? -1 : 1;
        this.goalieFig.position.x = this.goalieX + dir * k * 0.95;
        this.goalieFig.position.y = k * 0.8;
        this.goalieFig.rotation.z = -dir * k * 0.75;
        gud.armL.rotation.x = -2.7 * k;
        gud.armR.rotation.x = -2.7 * k;
      } else if (act === "up") {
        this.goalieFig.position.y = k * 0.85;
        gud.armL.rotation.x = -2.9 * k;
        gud.armR.rotation.x = -2.9 * k;
      } else {
        gud.armL.rotation.z = k * 1.35;
        gud.armR.rotation.z = -k * 1.35;
      }
      if (this._diveT <= 0) this._diveT = 0.001;
      if (this.puck && this.puck.done) this._diveT = 0;
    } else if (this._saveT > 0) {
      this._saveT -= dt;
      const k = Math.sin(clamp(1 - this._saveT / 0.4, 0, 1) * Math.PI);
      gud.armL.rotation.z = k * 1.2;
      gud.armR.rotation.z = -k * 1.2;
    } else {
      gud.armL.rotation.z *= Math.max(0, 1 - dt * 6);
      gud.armR.rotation.z *= Math.max(0, 1 - dt * 6);
      // 守門蹲姿(能蹲鐵則)
      this.goalieFig.position.y = -0.12;
      gud.armL.rotation.x = -0.7;
      gud.armR.rotation.x = -0.7;
    }
    // 守門員球衣=防守方顏色
    this.goalieFig.traverse((o) => {
      if (o.isMesh && o.material && o.material.color && [0x2a5ac8, 0xc83a3a].includes(o.material.color.getHex())) {
        o.material.color.setHex(shooterHome ? 0xc83a3a : 0x2a5ac8);
      }
    });
    // 瞄準線
    this.aimLine.visible = aiming;
    if (aiming) {
      this.aimLine.position.set(this.aimX, 0, SHOOT_Z + 0.3);
      this.aimLine.rotation.y = -this.aimAngle;
      const len = this.phase === "charging" ? 0.6 + this.power * 0.6 : 0.8;
      this.aimLine.scale.set(1, 1, len);
    }
    // 鏡頭五檔
    let tPos, tLook;
    const pz = this.puck && !this.puck.done ? this.puck.z : SHOOT_Z;
    if (this.camView === 1) {
      tPos = new THREE.Vector3(0, 1.6, GOAL_Z - 2.6);
      tLook = new THREE.Vector3(0, 0.4, SHOOT_Z);
    } else if (this.camView === 2) {
      tPos = new THREE.Vector3(0, 12, (SHOOT_Z + GOAL_Z) / 2);
      tLook = new THREE.Vector3(0, 0, (SHOOT_Z + GOAL_Z) / 2 - 0.1);
    } else if (this.camView === 3) {
      tPos = new THREE.Vector3(-6.5, 2.6, (SHOOT_Z + GOAL_Z) / 2);
      tLook = new THREE.Vector3(0, 0.3, (SHOOT_Z + GOAL_Z) / 2);
    } else if (this.camView === 4) {
      tPos = new THREE.Vector3(6.5, 2.6, (SHOOT_Z + GOAL_Z) / 2);
      tLook = new THREE.Vector3(0, 0.3, (SHOOT_Z + GOAL_Z) / 2);
    } else if (this.phase === "defending" || this.phase === "defAim") {
      // 防守視角:站在球門後看進攻
      tPos = new THREE.Vector3(this.goalieX * 0.4, 1.7, GOAL_Z - 2.2);
      tLook = new THREE.Vector3(0, 0.3, SHOOT_Z);
    } else {
      const followZ = this.phase === "shooting" ? clamp(pz + 3.2, GOAL_Z + 3, SHOOT_Z + 4.2) : SHOOT_Z + 4.2;
      tPos = new THREE.Vector3(this.aimX * 0.4, 2.2, followZ);
      tLook = new THREE.Vector3(0, 0.3, GOAL_Z);
    }
    const k = 1 - Math.exp(-dt * 3.4);
    this._camPos.lerp(tPos, k);
    this._camLook.lerp(tLook, k);
    const sh = this.cameraShake;
    this.camera.position.set(this._camPos.x + rand(-sh, sh) * 0.3, this._camPos.y + rand(-sh, sh) * 0.2, this._camPos.z);
    this.camera.lookAt(this._camLook);
    this.renderer.render(this.scene, this.camera);
  }

  startLoop() {
    if (this._running) return;
    this._running = true;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      this.update(dt);
      this.render(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

// Simple Mini Golf clone using Phaser 3 + Matter.js
// Drop this as game.js next to index.html

const LEVELS = [
  // Level 1: simple straight
  {
    name: "Start",
    par: 2,
    ball: { x: 150, y: 360 },
    hole: { x: 700, y: 360, radius: 22 },
    walls: [
      // outer border (x,y,w,h)
      { x: 400, y: 0, w: 800, h: 32 }, // top
      { x: 400, y: 720, w: 800, h: 32 }, // bottom
      { x: 0, y: 360, w: 32, h: 720 }, // left
      { x: 800, y: 360, w: 32, h: 720 } // right
    ],
    obstacles: [
      // ramp example (rectangle rotated)
      { type: "rect", x: 400, y: 360, w: 180, h: 16, angle: 12 }
    ]
  },

  // Level 2: angled ramp + island
  {
    name: "Curve & Ramp",
    par: 3,
    ball: { x: 120, y: 120 },
    hole: { x: 680, y: 520, radius: 22 },
    walls: [
      { x: 400, y: 0, w: 800, h: 32 },
      { x: 400, y: 720, w: 800, h: 32 },
      { x: 0, y: 360, w: 32, h: 720 },
      { x: 800, y: 360, w: 32, h: 720 }
    ],
    obstacles: [
      { type: "rect", x: 260, y: 240, w: 200, h: 16, angle: -20 },
      { type: "circle", x: 430, y: 350, r: 36 }, // pillar
      { type: "rect", x: 520, y: 420, w: 140, h: 16, angle: 15 }
    ]
  }
];

const WIDTH = 800, HEIGHT = 720;

let config = {
  type: Phaser.AUTO,
  width: WIDTH,
  height: HEIGHT,
  parent: "game-container",
  backgroundColor: "#0b1220",
  physics: {
    default: "matter",
    matter: {
      gravity: { y: 0 }, // flat plane
      enableSleep: true
    }
  },
  scene: { preload, create, update }
};

const game = new Phaser.Game(config);

function preload() {
  // Minimal placeholder assets drawn with graphics at runtime.
  // If you want images, load them here:
  // this.load.image('ball', 'assets/ball.png');
  // this.load.image('hole', 'assets/hole.png');
}

function create() {
  this.currentLevelIndex = 0;
  this.strokes = 0;
  this.isAiming = false;
  this.aimStart = null;
  this.maxPower = 0.035; // tune
  this.predictionPoints = [];

  // HUD elements
  this.levelTextEl = document.getElementById("level");
  this.parEl = document.getElementById("par");
  this.strokesEl = document.getElementById("strokes");
  this.msgEl = document.getElementById("msg");
  document.getElementById("restartBtn").onclick = () => restartLevel.call(this);
  document.getElementById("nextBtn").onclick = () => nextLevel.call(this);

  // graphics layer for drawing obstacles/trajectory
  this.gfx = this.add.graphics();
  loadLevel.call(this, this.currentLevelIndex);

  // input handling
  this.input.on("pointerdown", (p) => {
    if (this.ballIsMoving) return;
    // only start aiming if pointer near ball
    const dist = Phaser.Math.Distance.Between(p.x, p.y, this.ball.x, this.ball.y);
    if (dist < 80) {
      this.isAiming = true;
      this.aimStart = { x: p.x, y: p.y };
    }
  });

  this.input.on("pointermove", (p) => {
    if (!this.isAiming) return;
    // compute aim vector from ball to pointer
    const vx = this.ball.x - p.x;
    const vy = this.ball.y - p.y;
    const length = Math.sqrt(vx*vx + vy*vy);
    const power = Math.min(length / 300, 1); // normalized 0..1
    this.aimVector = { x: vx/length, y: vy/length, power };
    // update prediction
    this.predictionPoints = predictTrajectory(this.ball, this.aimVector, this.maxPower, this.matter.world, 24);
  });

  this.input.on("pointerup", (p) => {
    if (!this.isAiming) return;
    this.isAiming = false;
    // apply impulse
    if (this.aimVector && this.aimVector.power > 0.02) {
      const force = this.maxPower * this.aimVector.power;
      const fx = this.aimVector.x * force;
      const fy = this.aimVector.y * force;
      this.matter.body.setVelocity(this.ball.body, { x: 0, y: 0 }); // clear vel
      this.matter.body.applyForce(this.ball.body, { x: this.ball.x, y: this.ball.y }, { x: fx, y: fy });
      this.strokes += 1;
      updateHUD.call(this);
    }
    this.aimVector = null;
    this.predictionPoints = [];
  });
}

function update(time, delta) {
  // draw static level elements
  this.gfx.clear();

  // draw ground
  this.gfx.fillStyle(0x16324a, 1);
  this.gfx.fillRect(32, 32, WIDTH - 64, HEIGHT - 64);

  // draw hole
  this.gfx.fillStyle(0x111111, 1);
  this.gfx.fillCircle(this.hole.x, this.hole.y, this.hole.radius + 6);
  this.gfx.fillStyle(0x1da1f2, 1);
  this.gfx.fillCircle(this.hole.x, this.hole.y, this.hole.radius);

  // draw obstacles and walls (already matter shapes; redraw for appearance)
  for (let o of this.levelObjects) {
    if (o.type === "wall" || o.type === "rect") {
      this.gfx.fillStyle(0x7e7e7e, 1);
      this.gfx.fillRect(o.x - o.w/2, o.y - o.h/2, o.w, o.h);
    } else if (o.type === "circle") {
      this.gfx.fillStyle(0x7e7e7e, 1);
      this.gfx.fillCircle(o.x, o.y, o.r);
    }
  }

  // draw ball
  this.gfx.fillStyle(0xffffff, 1);
  this.gfx.fillCircle(this.ball.x, this.ball.y, this.ballRadius);

  // draw aim preview (power arc)
  if (this.isAiming && this.aimVector) {
    const len = this.aimVector.power * 120;
    this.gfx.lineStyle(2, 0xffff66, 1);
    this.gfx.beginPath();
    this.gfx.moveTo(this.ball.x, this.ball.y);
    this.gfx.lineTo(this.ball.x + this.aimVector.x * -len, this.ball.y + this.aimVector.y * -len);
    this.gfx.strokePath();

    // draw power indicator
    this.gfx.fillStyle(0xffff66, 1);
    this.gfx.fillCircle(this.ball.x + this.aimVector.x * -len, this.ball.y + this.aimVector.y * -len, 6);
  }

  // draw trajectory prediction
  if (this.predictionPoints && this.predictionPoints.length) {
    this.gfx.lineStyle(2, 0x88c0ff, 0.9);
    for (let i = 0; i < this.predictionPoints.length - 1; i++) {
      const a = this.predictionPoints[i], b = this.predictionPoints[i+1];
      this.gfx.strokeLineShape(new Phaser.Geom.Line(a.x, a.y, b.x, b.y));
    }
  }

  // check if ball in hole (distance)
  const d = Phaser.Math.Distance.Between(this.ball.x, this.ball.y, this.hole.x, this.hole.y);
  if (!this.levelComplete && d < this.hole.radius) {
    // simple "sink" when velocity low or always sink when overlaps
    const vel = Math.hypot(this.ball.body.velocity.x, this.ball.body.velocity.y);
    if (vel < 1.5 || true) {
      this.levelComplete = true;
      showMessage.call(this, `Hole! Strokes: ${this.strokes} (Par ${this.level.par})`);
    }
  }

  // set a flag whether ball is moving (small threshold)
  this.ballIsMoving = Math.hypot(this.ball.body.velocity.x, this.ball.body.velocity.y) > 0.08;
}

// ---------- level load / utilities ----------
function loadLevel(index) {
  const level = LEVELS[index];
  this.level = level;
  this.levelObjects = [];
  this.strokes = 0;
  this.levelComplete = false;
  updateHUD.call(this);

  // clear world
  this.matter.world.engine.world.bodies.slice().forEach(b => {
    // remove everything
    if (b.label !== "BallBody") this.matter.world.remove(b);
  });

  // create walls and obstacles
  // walls array: {x,y,w,h}
  for (let w of level.walls) {
    const body = this.matter.add.rectangle(w.x, w.y, w.w, w.h, { isStatic: true, restitution: 0.6, friction: 0.6 });
    this.levelObjects.push(Object.assign({ type: "wall", body }, w));
  }

  for (let ob of level.obstacles) {
    if (ob.type === "rect") {
      const b = this.matter.add.rectangle(ob.x, ob.y, ob.w, ob.h, { isStatic: true, angle: Phaser.Math.DegToRad(ob.angle || 0), restitution:0.5, friction:0.6 });
      this.levelObjects.push(Object.assign({ type: "rect", body: b }, ob));
    } else if (ob.type === "circle") {
      const b = this.matter.add.circle(ob.x, ob.y, ob.r, { isStatic: true, restitution:0.5, friction:0.6 });
      this.levelObjects.push(Object.assign({ type: "circle", body: b }, ob));
    }
  }

  // create ball
  this.ballRadius = 14;
  if (this.ball) {
    this.ball.destroy();
  }
  this.ball = this.matter.add.circle(level.ball.x, level.ball.y, this.ballRadius, {
    restitution: 0.6,
    friction: 0.002,
    frictionAir: 0.02,
    label: "BallBody"
  });
  // convenience wrapper for accessing x,y
  this.ball.get = () => ({x:this.ball.position.x, y:this.ball.position.y});

  // store references for easy drawing
  this.ballGameObject = { x: level.ball.x, y: level.ball.y };
  // Phaser matter returns body object; wrap for position reads
  Object.defineProperty(this.ball, 'x', { get: () => this.ball.position.x });
  Object.defineProperty(this.ball, 'y', { get: () => this.ball.position.y });

  // hole
  this.hole = { x: level.hole.x, y: level.hole.y, radius: level.hole.radius };
  // update UI
  this.levelTextEl.textContent = index + 1;
  this.parEl.textContent = level.par;
  this.strokesEl.textContent = this.strokes;
}

function restartLevel() {
  loadLevel.call(this, this.currentLevelIndex);
  hideMessage.call(this);
}

function nextLevel() {
  if (this.currentLevelIndex < LEVELS.length - 1) {
    this.currentLevelIndex++;
    loadLevel.call(this, this.currentLevelIndex);
    hideMessage.call(this);
  } else {
    showMessage.call(this, "No more levels. You're done!");
  }
}

function updateHUD() {
  this.strokesEl.textContent = this.strokes;
  this.parEl.textContent = this.level.par;
  this.levelTextEl.textContent = (this.currentLevelIndex + 1);
}

// simple on-screen message
function showMessage(text) {
  this.msgEl.style.display = "block";
  this.msgEl.textContent = text;
}
function hideMessage() {
  this.msgEl.style.display = "none";
}

// ---------------------- Trajectory prediction ----------------------
// We'll do a simple forward integration using the same physics properties as the ball
// NOTE: This is an approximation (ignores collisions with static shapes). For a perfect
// prediction you'd run a hidden physics sim including collisions — heavier but possible.
function predictTrajectory(ballBody, aimVector, maxPower, matterWorld, steps=30) {
  if (!aimVector) return [];
  const points = [];
  // start from ball position
  let x = ballBody.position.x;
  let y = ballBody.position.y;
  // estimate velocity produced by force impulse: approximated as force * scale
  // (Phaser/Matter applyForce uses small numbers; we mimic a short impulse and then air friction)
  const forceScale = 1.0; // adjust heuristically
  let vx = aimVector.x * (-maxPower * aimVector.power * 60 * forceScale);
  let vy = aimVector.y * (-maxPower * aimVector.power * 60 * forceScale);

  const frictionAir = ballBody.frictionAir || 0.02;
  const dt = 1/60;
  const damp = (1 - frictionAir);

  for (let i = 0; i < steps; i++) {
    // simple euler integrate
    x += vx * dt * 60;
    y += vy * dt * 60;
    points.push({ x, y });
    // damp velocity
    vx *= Math.pow(damp, 1);
    vy *= Math.pow(damp, 1);
    // stop if velocity is almost zero
    if (Math.hypot(vx, vy) < 0.2) break;
  }
  return points;
}

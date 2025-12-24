const CANVAS_W = 1920;
const CANVAS_H = 1288;
const HERO_X = 850; // anchor for hero left position
const TREE_START_OFFSET = 100; // extra off-screen start
const BASE_SPEED = 1450;
const SPEED_STEP = 45;
const SUCCESS_WINDOW = { min: -140, max: 220 };
const MAX_LIVES = 10;
const MIN_SUCCESS_DELAY_MS = 80;
const GESTURE_DEBOUNCE_MS = 500;
const FIST_THRESHOLD = 0.15;

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const messageEl = document.getElementById("message");
const comboEl = document.getElementById("combo");
const livesEl = document.getElementById("lives");
const overlayEl = document.getElementById("overlay");
const finalScoreEl = document.getElementById("finalScore");
const finalBestEl = document.getElementById("finalBest");
const restartBtn = document.getElementById("restartBtn");
const flashEl = document.getElementById("flash");
const cameraToggle = document.getElementById("cameraToggle");
const cameraStatus = document.getElementById("cameraStatus");
const videoElement = document.getElementById("videoInput");
const canvasElement = document.getElementById("outputCanvas");
const canvasCtx = canvasElement.getContext("2d");

const assets = {
  background: "images/Background_1920x1288px.png",
  heroIdle: "images/DB_Hero_Star_Start_1024x1142px.png",
  heroStar: "images/DB_Hero_Star_End_1024x1142px.png",
  tree: "images/DB_Tree_Empty_1200x1142px.png",
  treeStar: "images/DB_Tree_with_Star_1200x1142px.png",
  girl: "images/DB_Girl_Empty_1200x1142px.png",
};

const sprites = {};

const game = {
  phase: "loading", // loading | running | resolving | gameover
  score: 0,
  best: 0,
  round: 0,
  combo: 0,
  lives: MAX_LIVES,
  roundType: "tree", // 'tree' or 'girl'
  successPending: false,
  allowInput: false,
  tree: {
    x: 0,
    speed: BASE_SPEED,
    spriteKey: "tree",
  },
  hero: { spriteKey: "heroIdle" },
  pendingReset: null,
};

let hands = null;
let camera = null;
let isCameraActive = false;
let lastGestureTime = 0;
let previousGesture = "open";


function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function loadAssets() {
  const entries = Object.entries(assets);
  const results = await Promise.all(entries.map(([, src]) => loadImage(src)));
  entries.forEach(([key], idx) => {
    sprites[key] = results[idx];
  });
}

function heroY(img) {
  return CANVAS_H - img.height;
}

function objectY(img) {
  return CANVAS_H - img.height;
}

function resetRound() {
  if (game.pendingReset) {
    clearTimeout(game.pendingReset);
    game.pendingReset = null;
  }
  game.round += 1;
  game.hero.spriteKey = "heroIdle";
  game.tree.speed = BASE_SPEED + game.round * SPEED_STEP;

  const isGirlRound = Math.random() < 0.33;
  if (isGirlRound) {
    game.roundType = "girl";
    game.tree.spriteKey = "girl";
    const startX = -sprites.girl.width - TREE_START_OFFSET;
    game.tree.x = startX;
    setMessage("НЕ ТРОГАЙ ДЕВУШКУ!");
  } else {
    game.roundType = "tree";
    game.tree.spriteKey = "tree";
    const startX = -sprites.tree.width - TREE_START_OFFSET;
    game.tree.x = startX;
    setMessage("Нажми ПРОБЕЛ рядом с героем");
  }

  game.phase = "running";
  game.allowInput = true;
}

function resolveAttempt(success) {
  game.phase = "resolving";
  game.allowInput = false;

  if (game.roundType === "girl") {
    if (success) {
      // Punish for pressing on the girl
      game.combo = 0;
      game.lives = Math.max(0, game.lives - 1);
      setMessage("Ой! Девушку трогать не нужно");
      triggerMissFlash();
      if (game.lives <= 0) {
        setMessage("Игра окончена. Нажми Enter, чтобы начать заново");
        game.phase = "gameover";
        showOverlay();
      } else {
        resetRound();
      }
    }
    updateScore();
    return;
  }

  if (success) {
    game.combo += 1;
    game.score += game.combo;
    game.best = Math.max(game.best, game.score);
    game.hero.spriteKey = "heroStar";
    game.tree.spriteKey = "treeStar";
    setMessage("Отлично! Звезда на ёлке ✨");
    game.successPending = true;
    game.phase = "running";
    const remaining = CANVAS_W + TREE_START_OFFSET - game.tree.x;
    const delay = Math.max(
      MIN_SUCCESS_DELAY_MS,
      (remaining / game.tree.speed) * 500 // half of the previous travel time (ms)
    );
    if (game.pendingReset) clearTimeout(game.pendingReset);
    game.pendingReset = setTimeout(() => {
      game.successPending = false;
      resetRound();
      updateScore();
    }, delay);
  } else {
    game.combo = 0;
    game.lives = Math.max(0, game.lives - 1);
    game.hero.spriteKey = "heroIdle";
    game.tree.spriteKey = "tree";
    if (game.lives <= 0) {
      setMessage("Игра окончена. Нажми Enter, чтобы начать заново");
      game.phase = "gameover";
      game.allowInput = false;
      showOverlay();
    } else {
      setMessage("Мимо! Попробуй снова");
      triggerMissFlash();
      resetRound();
    }
  }

  updateScore();
}

function handleInput() {
  if (game.phase !== "running" || !game.allowInput) return;
  game.allowInput = false;

  if (game.roundType === "girl") {
    resolveAttempt(true);
    return;
  }

  const heroImg = sprites[game.hero.spriteKey];
  const heroAnchor = HERO_X + heroImg.width * 0.55;
  const treeImg = sprites[game.tree.spriteKey];
  const treeCenter = game.tree.x + treeImg.width * 0.5;
  const delta = treeCenter - heroAnchor;
  const success = delta >= SUCCESS_WINDOW.min && delta <= SUCCESS_WINDOW.max;
  resolveAttempt(success);
}

function update(dt) {
  if (game.phase !== "running") return;
  game.tree.x += game.tree.speed * dt;
  if (game.tree.x > CANVAS_W + TREE_START_OFFSET) {
    if (game.roundType === "girl") {
      resetRound();
    } else if (!game.successPending) {
      resolveAttempt(false);
    }
  }
}

function draw() {
  ctx.drawImage(sprites.background, 0, 0);

  const treeImg = sprites[game.tree.spriteKey];
  ctx.drawImage(treeImg, Math.round(game.tree.x), objectY(treeImg));

  const heroImg = sprites[game.hero.spriteKey];
  ctx.drawImage(heroImg, Math.round(HERO_X), heroY(heroImg));
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

function setMessage(text) {
  messageEl.textContent = text;
}

function updateScore() {
  scoreEl.textContent = game.score;
  bestEl.textContent = game.best;
  comboEl.textContent = game.combo;
  livesEl.textContent = game.lives;
}

function detectGesture(landmarks) {
  const fingerTips = [8, 12, 16, 20];
  const fingerPips = [6, 10, 14, 18];
  const fingerMcps = [5, 9, 13, 17];

  let foldedFingers = 0;

  for (let i = 0; i < fingerTips.length; i++) {
    const tip = landmarks[fingerTips[i]];
    const pip = landmarks[fingerPips[i]];
    const mcp = landmarks[fingerMcps[i]];

    const tipY = tip.y;
    const pipY = pip.y;

    if (tipY > pipY) {
      foldedFingers++;
    }
  }

  const thumbTip = landmarks[4];
  const thumbMcp = landmarks[2];

  const thumbDistance = Math.sqrt(
    Math.pow(thumbTip.x - thumbMcp.x, 2) +
    Math.pow(thumbTip.y - thumbMcp.y, 2)
  );

  if (thumbDistance < 0.1) {
    foldedFingers++;
  }

  const gesture = foldedFingers >= 4 ? "fist" : "open";
  console.log(`Жест: ${gesture}, Сжато пальцев: ${foldedFingers}`);
  return gesture;
}

function onResults(results) {
  canvasCtx.save();
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

  if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
    for (const landmarks of results.multiHandLandmarks) {
      drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, { color: "#00FF00", lineWidth: 2 });
      drawLandmarks(canvasCtx, landmarks, { color: "#FF0000", lineWidth: 1, radius: 3 });

      const currentGesture = detectGesture(landmarks);
      const now = performance.now();

      if (previousGesture === "open" && currentGesture === "fist") {
        console.log("Переход: ладонь -> кулак, срабатывание!");
        if (now - lastGestureTime >= GESTURE_DEBOUNCE_MS) {
          handleInput();
          lastGestureTime = now;
        }
      }

      previousGesture = currentGesture;

      const gestureText = currentGesture === "fist" ? "Кулак ✊" : "Ладонь 🖐️";
      cameraStatus.textContent = `📷 Камера: активна (${gestureText})`;
      cameraStatus.style.color = "#4ade80";
    }
  } else {
    cameraStatus.textContent = "⚠️ Рука не обнаружена";
    cameraStatus.style.color = "#fbbf24";
    previousGesture = "open";
  }

  canvasCtx.restore();
}

function initMediaPipe() {
  canvasElement.width = 240;
  canvasElement.height = 180;

  hands = new Hands({ locateFile: (file) => {
    return `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`;
  }});

  hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.5
  });

  hands.onResults(onResults);
}

function startCamera() {
  try {
    camera = new Camera(videoElement, {
      onFrame: async () => {
        if (isCameraActive) {
          await hands.send({ image: videoElement });
        }
      },
      width: 240,
      height: 180
    });

    camera.start();
    isCameraActive = true;
    cameraStatus.textContent = "📷 Камера: активна";
    cameraStatus.style.color = "#4ade80";
  } catch (err) {
    console.error("Ошибка запуска камеры:", err);
    cameraStatus.textContent = "❌ Ошибка доступа к камере";
    cameraStatus.style.color = "#f87171";
    cameraToggle.checked = false;
    isCameraActive = false;
  }
}

function stopCamera() {
  if (camera) {
    camera.stop();
    camera = null;
  }
  isCameraActive = false;
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  cameraStatus.textContent = "📷 Камера: не активна";
  cameraStatus.style.color = "#f8f8f8";
  previousGesture = "open";
}

function toggleCamera() {
  if (cameraToggle.checked) {
    startCamera();
  } else {
    stopCamera();
  }
}

function onKeyDown(e) {
  if (e.code === "Space") {
    e.preventDefault();
    handleInput();
  } else if (e.code === "Enter" && game.phase === "gameover") {
    e.preventDefault();
    restartGame();
  }
}

function restartGame() {
  game.score = 0;
  game.combo = 0;
  game.lives = MAX_LIVES;
  game.round = 0;
  setMessage("Нажми ПРОБЕЛ, чтобы поставить звезду");
  hideOverlay();
  resetRound();
  updateScore();
}

function showOverlay() {
  finalScoreEl.textContent = game.score;
  finalBestEl.textContent = game.best;
  overlayEl.classList.add("is-visible");
}

function hideOverlay() {
  overlayEl.classList.remove("is-visible");
}

function triggerMissFlash() {
  flashEl.classList.add("is-active");
  setTimeout(() => flashEl.classList.remove("is-active"), 150);
}

async function init() {
  try {
    await loadAssets();
    initMediaPipe();
    game.phase = "ready";
    updateScore();
    resetRound();
    lastTime = performance.now();
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    setMessage("Ошибка загрузки ассетов");
  }
}

window.addEventListener("keydown", onKeyDown);
restartBtn.addEventListener("click", restartGame);
cameraToggle.addEventListener("change", toggleCamera);
init();


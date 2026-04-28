document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.querySelector("#game-canvas");
  const scoreEl = document.querySelector("#score");
  const bestEl = document.querySelector("#best");
  const overlayEl = document.querySelector("#overlay");
  const overlayTitleEl = document.querySelector("#overlay-title");
  const overlayTextEl = document.querySelector("#overlay-text");
  const startButtonEl = document.querySelector("#start-button");
  const themeToggleEl = document.querySelector("#theme-toggle");

  if (!canvas) {
    console.error("Не найден элемент #game-canvas. Игра не может быть запущена.");
    return;
  }
  if (!overlayEl) {
    console.error("Не найден элемент #overlay. Игра не может быть запущена.");
    return;
  }
  if (!startButtonEl) {
    console.error("Не найдена кнопка #start-button. Игра не может быть запущена.");
    return;
  }
  if (!scoreEl || !bestEl || !overlayTitleEl || !overlayTextEl) {
    console.error("Не найдены обязательные элементы интерфейса (#score, #best, заголовок/текст overlay).");
    return;
  }

  const THEME_STORAGE_KEY = "snake2d_theme";

  function getStoredTheme() {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "light" || raw === "dark" ? raw : null;
  }

  function getPreferredTheme() {
    if (getStoredTheme()) return getStoredTheme();
    const prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    return prefersLight ? "light" : "dark";
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    if (theme === "light") {
      root.setAttribute("data-theme", "light");
    } else {
      root.removeAttribute("data-theme");
    }
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    updateThemeToggleLabel(theme);
    readCanvasThemeVars();
    drawBoard();
  }

  function updateThemeToggleLabel(theme) {
    if (!themeToggleEl) return;
    const next = theme === "light" ? "dark" : "light";
    themeToggleEl.textContent = next === "light" ? "Светлая тема" : "Тёмная тема";
    themeToggleEl.setAttribute("aria-label", `Переключить на ${next === "light" ? "светлую" : "тёмную"} тему`);
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("Не удалось получить 2D-контекст canvas.");
    return;
  }

  const GRID_SIZE = 24;
  const CELL_PX = 24;
  const INITIAL_STEP_MS = 260;
  const MIN_STEP_MS = 70;
  const SPEEDUP_PER_FOOD = 2;

  const state = {
    snake: [],
    direction: { x: 1, y: 0 },
    nextDirection: { x: 1, y: 0 },
    food: { x: 0, y: 0 },
    foodHue: 8,
    score: 0,
    best: Number(localStorage.getItem("snake2d_best") || 0),
    gameOver: false,
    paused: false,
    started: false,
    stepMs: INITIAL_STEP_MS,
    accumulator: 0,
  };

  let prevTime = performance.now();
  let animationStarted = false;

  const canvasTheme = {
    boardBg0: "#081126",
    boardBg1: "#02050c",
    grid: "rgba(120, 150, 255, 0.12)",
  };

  function readCssVar(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  }

  function readCanvasThemeVars() {
    canvasTheme.boardBg0 = readCssVar("--board-bg-0", canvasTheme.boardBg0);
    canvasTheme.boardBg1 = readCssVar("--board-bg-1", canvasTheme.boardBg1);
    canvasTheme.grid = readCssVar("--board-grid", canvasTheme.grid);
  }

  function setOverlay(title, text) {
    overlayTitleEl.textContent = title;
    overlayTextEl.textContent = text;
    overlayEl.classList.remove("hidden");
  }

  function hideOverlay() {
    overlayEl.classList.add("hidden");
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displaySize = Math.min(window.innerWidth, window.innerHeight) * 0.92;
    const boardPx = Math.floor(displaySize / GRID_SIZE) * GRID_SIZE;
    const cssSize = Math.max(boardPx, GRID_SIZE * 16);

    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
    canvas.width = cssSize * dpr;
    canvas.height = cssSize * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function randomFreeCell() {
    while (true) {
      const x = Math.floor(Math.random() * GRID_SIZE);
      const y = Math.floor(Math.random() * GRID_SIZE);
      const occupied = state.snake.some((part) => part.x === x && part.y === y);
      if (!occupied) return { x, y };
    }
  }

  function randomFoodHue() {
    return Math.floor(Math.random() * 360);
  }

  function canTurnTo(next) {
    return !(next.x === -state.direction.x && next.y === -state.direction.y);
  }

  function queueDirection(next) {
    if (canTurnTo(next)) {
      state.nextDirection = next;
    }
  }

  function resetState() {
    const center = Math.floor(GRID_SIZE / 2);
    state.snake = [
      { x: center + 1, y: center },
      { x: center, y: center },
      { x: center - 1, y: center },
    ];
    state.direction = { x: 1, y: 0 };
    state.nextDirection = { x: 1, y: 0 };
    state.food = randomFreeCell();
    state.foodHue = randomFoodHue();
    state.score = 0;
    state.gameOver = false;
    state.paused = false;
    state.stepMs = INITIAL_STEP_MS;
    state.accumulator = 0;
    scoreEl.textContent = "0";
    hideOverlay();
  }

  function triggerGameOver() {
    state.gameOver = true;
    setOverlay("Игра окончена", `Счёт: ${state.score}. Нажми R для новой игры`);
    startButtonEl.textContent = "Start";
    startButtonEl.style.display = "inline-block";
  }

  function stepGame() {
    if (state.gameOver || state.paused || !state.started) return;

    state.direction = state.nextDirection;
    const head = state.snake[0];
    const newHead = {
      x: head.x + state.direction.x,
      y: head.y + state.direction.y,
    };

    if (newHead.x < 0 || newHead.x >= GRID_SIZE || newHead.y < 0 || newHead.y >= GRID_SIZE) {
      triggerGameOver();
      return;
    }

    const hitsSelf = state.snake.some((part) => part.x === newHead.x && part.y === newHead.y);
    if (hitsSelf) {
      triggerGameOver();
      return;
    }

    state.snake.unshift(newHead);
    const ateFood = newHead.x === state.food.x && newHead.y === state.food.y;
    if (ateFood) {
      state.score += 1;
      scoreEl.textContent = String(state.score);
      if (state.score > state.best) {
        state.best = state.score;
        localStorage.setItem("snake2d_best", String(state.best));
        bestEl.textContent = String(state.best);
      }
      state.food = randomFreeCell();
      state.foodHue = randomFoodHue();
      state.stepMs = Math.max(MIN_STEP_MS, INITIAL_STEP_MS - state.score * SPEEDUP_PER_FOOD);
    } else {
      state.snake.pop();
    }
  }

  function drawBoard() {
    const size = parseInt(canvas.style.width, 10) || GRID_SIZE * CELL_PX;
    const boardPx = size;
    const cell = boardPx / GRID_SIZE;

    ctx.clearRect(0, 0, boardPx, boardPx);

    const bgGrad = ctx.createLinearGradient(0, 0, boardPx, boardPx);
    bgGrad.addColorStop(0, canvasTheme.boardBg0);
    bgGrad.addColorStop(1, canvasTheme.boardBg1);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, boardPx, boardPx);

    ctx.strokeStyle = canvasTheme.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_SIZE; i += 1) {
      const p = Math.round(i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, boardPx);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(boardPx, p);
      ctx.stroke();
    }

    const pulse = 0.18 + Math.sin(performance.now() * 0.01) * 0.06;
    const t = performance.now();
    const foodX = state.food.x * cell;
    const foodY = state.food.y * cell;
    const foodGlow = ctx.createRadialGradient(
      foodX + cell * 0.5,
      foodY + cell * 0.5,
      cell * 0.1,
      foodX + cell * 0.5,
      foodY + cell * 0.5,
      cell * 0.75
    );
    foodGlow.addColorStop(0, `hsla(${state.foodHue + 35}, 100%, 82%, ${0.95 + pulse * 0.35})`);
    foodGlow.addColorStop(0.35, `hsla(${state.foodHue}, 90%, 64%, ${0.92 + pulse * 0.2})`);
    foodGlow.addColorStop(1, `hsla(${state.foodHue - 18}, 70%, 28%, 0.82)`);
    ctx.fillStyle = foodGlow;
    ctx.beginPath();
    ctx.arc(foodX + cell * 0.5, foodY + cell * 0.5, cell * 0.38, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.68)";
    ctx.beginPath();
    ctx.arc(foodX + cell * 0.38, foodY + cell * 0.35, cell * 0.1, 0, Math.PI * 2);
    ctx.fill();

    function fillRoundedCell(x, y, size, radius) {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, size, size, radius);
      } else {
        ctx.rect(x, y, size, size);
      }
      ctx.fill();
    }

    state.snake.forEach((segment, index) => {
      const x = segment.x * cell;
      const y = segment.y * cell;
      const pad = 1.8;
      const size = cell - pad * 2;
      const radius = Math.max(4, cell * 0.26);
      const isTail = index === state.snake.length - 1 && state.snake.length > 1;

      if (index === 0) {
        const headGrad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        headGrad.addColorStop(0, "#b9ffd2");
        headGrad.addColorStop(0.45, "#65f1a5");
        headGrad.addColorStop(1, "#21a963");
        ctx.fillStyle = headGrad;
        fillRoundedCell(x + pad, y + pad, size, radius);

        const eyeSize = Math.max(2, cell * 0.09);
        const eyeOffset = cell * 0.22;
        const eyeY = y + cell * 0.34;
        ctx.fillStyle = "#022b16";
        ctx.fillRect(x + eyeOffset, eyeY, eyeSize, eyeSize);
        ctx.fillRect(x + cell - eyeOffset - eyeSize, eyeY, eyeSize, eyeSize);
      } else {
        const bodyGrad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        bodyGrad.addColorStop(0, "#55e89a");
        bodyGrad.addColorStop(1, "#1f8f55");
        ctx.fillStyle = bodyGrad;
        if (isTail) {
          const prev = state.snake[index - 1];
          const dx = prev.x - segment.x;
          const dy = prev.y - segment.y;
          const cx = x + cell * 0.5;
          const cy = y + cell * 0.5;
          const left = x + pad;
          const right = x + cell - pad;
          const top = y + pad;
          const bottom = y + cell - pad;
          const baseHalf = size * 0.52;
          const tipPull = size * 0.32;

          let tipX = cx;
          let tipY = cy;
          let base1X = cx - baseHalf;
          let base1Y = cy - baseHalf;
          let base2X = cx - baseHalf;
          let base2Y = cy + baseHalf;

          if (dx === 1) {
            tipX = left + tipPull;
            tipY = cy;
            base1X = right;
            base1Y = cy - baseHalf;
            base2X = right;
            base2Y = cy + baseHalf;
          } else if (dx === -1) {
            tipX = right - tipPull;
            tipY = cy;
            base1X = left;
            base1Y = cy - baseHalf;
            base2X = left;
            base2Y = cy + baseHalf;
          } else if (dy === 1) {
            tipX = cx;
            tipY = top + tipPull;
            base1X = cx - baseHalf;
            base1Y = bottom;
            base2X = cx + baseHalf;
            base2Y = bottom;
          } else if (dy === -1) {
            tipX = cx;
            tipY = bottom - tipPull;
            base1X = cx - baseHalf;
            base1Y = top;
            base2X = cx + baseHalf;
            base2Y = top;
          }

          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(base1X, base1Y);
          ctx.lineTo(base2X, base2Y);
          ctx.closePath();
          ctx.fill();
        } else {
          fillRoundedCell(x + pad, y + pad, size, radius);
        }

        ctx.strokeStyle = `rgba(200, 255, 220, ${0.16 + Math.sin((t + index * 45) * 0.01) * 0.07})`;
        ctx.lineWidth = Math.max(1, cell * 0.05);
        for (let s = 1; s <= 2; s += 1) {
          const yy = y + (cell / 3) * s;
          ctx.beginPath();
          ctx.moveTo(x + pad + 1, yy);
          ctx.lineTo(x + cell - pad - 1, yy);
          ctx.stroke();
        }
      }
    });
  }

  function animate(now) {
    const delta = now - prevTime;
    prevTime = now;
    requestAnimationFrame(animate);

    state.accumulator += delta;
    while (state.accumulator >= state.stepMs) {
      stepGame();
      state.accumulator -= state.stepMs;
    }

    drawBoard();
  }

  function startAnimationLoop() {
    if (animationStarted) return;
    animationStarted = true;
    prevTime = performance.now();
    requestAnimationFrame(animate);
  }

  function startGame() {
    state.started = true;
    state.paused = false;
    resetState();
    startButtonEl.style.display = "none";
    startAnimationLoop();
  }

  startButtonEl.addEventListener("click", startGame);

  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    const shouldPrevent =
      key === "arrowup" ||
      key === "arrowdown" ||
      key === "arrowleft" ||
      key === "arrowright" ||
      event.code === "Space";

    if (shouldPrevent) {
      event.preventDefault();
    }

    if (event.code === "KeyR") {
      if (!state.started || state.gameOver) {
        startGame();
      } else {
        resetState();
      }
      return;
    }

    if (event.code === "Space") {
      if (!state.started) {
        startGame();
        return;
      }
      if (!state.gameOver) {
        state.paused = !state.paused;
        if (state.paused) {
          setOverlay("Пауза", "Нажми Пробел, чтобы продолжить");
          startButtonEl.style.display = "none";
        } else {
          hideOverlay();
        }
      }
      return;
    }

    if (key === "arrowup" || key === "w") queueDirection({ x: 0, y: -1 });
    if (key === "arrowdown" || key === "s") queueDirection({ x: 0, y: 1 });
    if (key === "arrowleft" || key === "a") queueDirection({ x: -1, y: 0 });
    if (key === "arrowright" || key === "d") queueDirection({ x: 1, y: 0 });
  });

  window.addEventListener("resize", () => {
    resizeCanvas();
    drawBoard();
  });

  bestEl.textContent = String(state.best);
  resizeCanvas();
  applyTheme(getPreferredTheme());

  if (themeToggleEl) {
    themeToggleEl.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      applyTheme(current === "light" ? "dark" : "light");
    });
  }

  setOverlay("2D Змейка", "Нажми Start, чтобы начать игру");
  readCanvasThemeVars();
  drawBoard();
});

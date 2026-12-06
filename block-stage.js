/**
 * block-stage.js
 * Procedural Swiss/Braun solid-block geometric pictogram renderer.
 * Rasterizes vector shapes on an offscreen <canvas> (default 120x72 logical grid)
 * and maps vertical pixel pairs to Unicode half-blocks (█, ▀, ▄).
 */
(function (global) {
  'use strict';

  var DEFAULT_COLS = 120;
  var DEFAULT_ROWS = 72; // 36 character rows (2 vertical pixels per cell)
  var TARGET_FPS = 24;
  var FRAME_INTERVAL_MS = 1000 / TARGET_FPS;

  function drawCapsule(ctx, x0, y0, x1, y1, radius) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = radius * 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  function drawCircle(ctx, cx, cy, radius) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTaperTorso(ctx, cx, yTop, yBot, wTop, wBot, shoulderRadius) {
    ctx.beginPath();
    ctx.moveTo(cx - wTop / 2, yTop + shoulderRadius * 0.4);
    ctx.lineTo(cx + wTop / 2, yTop + shoulderRadius * 0.4);
    ctx.lineTo(cx + wBot / 2, yBot);
    ctx.lineTo(cx - wBot / 2, yBot);
    ctx.closePath();
    ctx.fill();

    // Rounded shoulder caps
    drawCapsule(
      ctx,
      cx - wTop / 2 + shoulderRadius,
      yTop + shoulderRadius,
      cx + wTop / 2 - shoulderRadius,
      yTop + shoulderRadius,
      shoulderRadius
    );
  }

  /**
   * Renders the Swiss/Braun geometric pictogram & architectural frame at time t (seconds).
   */
  function drawScene(ctx, w, h, t) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';

    // Subtle, understated architectural cadence when animating (0 at t=0)
    var breath = Math.sin(t * 1.4) * 0.45;
    var armSway = Math.sin(t * 1.4) * 0.6;

    var cx = w * 0.5;
    var scale = h / 72;

    // 1. Head (~10px diameter at 72px height -> ~6.5 heads tall total)
    var headR = 4.6 * scale;
    var headY = 9.0 * scale + breath * 0.35;
    drawCircle(ctx, cx, headY, headR);

    // 2. Torso (clear neck gap, slight V-taper)
    var torsoTop = 16.5 * scale + breath * 0.4;
    var torsoBot = 38.5 * scale + breath * 0.2;
    drawTaperTorso(ctx, cx, torsoTop, torsoBot, 13.0 * scale, 8.6 * scale, 2.2 * scale);

    // 3. Arms (clean negative-space separation from torso)
    var armYTop = 18.8 * scale + breath * 0.4;
    var armYBot = 37.5 * scale + breath * 0.25;
    drawCapsule(ctx, cx - 9.8 * scale, armYTop, cx - (10.6 + armSway * 0.25) * scale, armYBot, 2.0 * scale);
    drawCapsule(ctx, cx + 9.8 * scale, armYTop, cx + (10.6 + armSway * 0.25) * scale, armYBot, 2.0 * scale);

    // 4. Legs (clean central negative-space channel, grounded on baseline)
    var legYTop = 38.5 * scale;
    var legYBot = 63.0 * scale;
    drawCapsule(ctx, cx - 3.3 * scale, legYTop, cx - 3.5 * scale, legYBot, 2.05 * scale);
    drawCapsule(ctx, cx + 3.3 * scale, legYTop, cx + 3.5 * scale, legYBot, 2.05 * scale);

    // 5. Strict architectural baseline & Swiss proportion ticks
    var baseY = Math.round(67 * scale);
    var lineW = Math.round(64 * scale);
    ctx.fillRect(Math.round(cx - lineW / 2), baseY, lineW, Math.max(1, Math.round(1.5 * scale)));

    // Minimalist Braun-style scale ticks flanking the baseline
    var tickLeft = Math.round(cx - lineW / 2);
    var tickRight = Math.round(cx + lineW / 2) - 1;
    ctx.fillRect(tickLeft, baseY - 3, 1, 3);
    ctx.fillRect(tickRight, baseY - 3, 1, 3);

    // Subtle moving datum marker along the baseline (only visible when t > 0)
    var markerSpan = lineW - 8;
    var markerX = Math.round(cx - markerSpan / 2 + ((Math.sin(t * 0.9) + 1) * 0.5) * markerSpan);
    ctx.fillRect(markerX - 1, baseY - 2, 3, 2);
  }

  function rasterizeHalfBlocks(ctx, cols, pixelRows) {
    var img = ctx.getImageData(0, 0, cols, pixelRows).data;
    var lines = [];

    for (var y = 0; y < pixelRows; y += 2) {
      var row = '';
      for (var x = 0; x < cols; x++) {
        var upperAlpha = img[(y * cols + x) * 4 + 3];
        var lowerAlpha = y + 1 < pixelRows ? img[((y + 1) * cols + x) * 4 + 3] : 0;
        var u = upperAlpha > 110;
        var l = lowerAlpha > 110;

        if (u && l) {
          row += '\u2588'; // █
        } else if (u) {
          row += '\u2580'; // ▀
        } else if (l) {
          row += '\u2584'; // ▄
        } else {
          row += ' ';
        }
      }
      lines.push(row);
    }

    return lines.join('\n');
  }

  function createBlockStage(element, options) {
    if (!element) {
      throw new Error('createBlockStage requires a target DOM element.');
    }

    var opts = options || {};
    var cols = Math.max(16, opts.cols || DEFAULT_COLS);
    var rows = Math.max(16, opts.rows || DEFAULT_ROWS);
    if (rows % 2 !== 0) rows += 1;

    var canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });

    var motionQuery = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    var rafId = null;
    var destroyed = false;
    var manualPaused = false;
    var elapsed = 0;
    var lastFrameTime = 0;
    var lastRafTime = 0;

    element.setAttribute('role', 'img');
    if (!element.getAttribute('aria-label')) {
      element.setAttribute('aria-label', 'Swiss/Braun geometric block-art pictogram');
    }

    function isReducedMotion() {
      return Boolean(motionQuery && motionQuery.matches);
    }

    function notifyState() {
      if (typeof opts.onStateChange === 'function') {
        opts.onStateChange({
          running: rafId !== null,
          reducedMotion: isReducedMotion(),
          hidden: document.hidden,
          manualPaused: manualPaused
        });
      }
    }

    function renderFrame(timeSeconds) {
      drawScene(ctx, cols, rows, timeSeconds);
      element.textContent = rasterizeHalfBlocks(ctx, cols, rows);
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      notifyState();
    }

    function tick(now) {
      if (destroyed || document.hidden || isReducedMotion() || manualPaused) {
        stopLoop();
        return;
      }

      if (!lastRafTime) {
        lastRafTime = now;
      }

      var dt = Math.min(0.1, (now - lastRafTime) / 1000);
      lastRafTime = now;
      elapsed += dt;

      if (now - lastFrameTime >= FRAME_INTERVAL_MS) {
        lastFrameTime = now;
        renderFrame(elapsed);
      }

      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (destroyed || rafId !== null || document.hidden || isReducedMotion() || manualPaused) {
        notifyState();
        return;
      }
      lastRafTime = 0;
      lastFrameTime = 0;
      rafId = requestAnimationFrame(tick);
      notifyState();
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    }

    function handleMotionChange() {
      if (isReducedMotion()) {
        stopLoop();
        renderFrame(0);
      } else {
        startLoop();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (motionQuery && typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', handleMotionChange);
    }

    // Initial synchronous frame prevents layout shift
    renderFrame(0);
    if (!isReducedMotion() && !document.hidden && opts.autoplay !== false) {
      startLoop();
    } else {
      notifyState();
    }

    return {
      start: function () {
        manualPaused = false;
        startLoop();
      },
      pause: function () {
        manualPaused = true;
        stopLoop();
      },
      toggle: function () {
        if (manualPaused || rafId === null) {
          manualPaused = false;
          startLoop();
        } else {
          manualPaused = true;
          stopLoop();
        }
      },
      renderStatic: function () {
        renderFrame(0);
      },
      destroy: function () {
        destroyed = true;
        stopLoop();
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        if (motionQuery && typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', handleMotionChange);
        }
      }
    };
  }

  function autoMount() {
    var nodes = document.querySelectorAll('[data-block-stage]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!node.__blockStage) {
        node.__blockStage = createBlockStage(node);
      }
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', autoMount);
    } else {
      autoMount();
    }
  }

  global.BlockStage = {
    create: createBlockStage
  };
})(typeof window !== 'undefined' ? window : globalThis);

(function () {
  'use strict';

  function createPlasmaOrb(canvas) {
    if (!canvas) return null;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let targetEnergy = 0.25;
    let currentEnergy = 0.25;
    let targetMood = 0.0; // 0: reference plasma, 1: active, 2: paused amber, 3: done mint
    let currentMood = 0.0;
    let phase = 0.0;
    let lastTs = performance.now();
    let pulseBoost = 0.0;
    let rafId = 0;

    function lerp(a, b, t) {
      return a + (b - a) * t;
    }

    function mixColor(c1, c2, t) {
      return [
        Math.round(lerp(c1[0], c2[0], t)),
        Math.round(lerp(c1[1], c2[1], t)),
        Math.round(lerp(c1[2], c2[2], t)),
      ];
    }

    function rgba(c, a) {
      return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
    }

    function getPalette() {
      const basePeach = [255, 186, 172];
      const baseCyan = [115, 202, 255];
      const baseMag = [245, 118, 226];

      const pauseAmber = [255, 198, 118];
      const pauseCoral = [255, 136, 98];

      const doneMint = [120, 245, 200];
      const doneCyan = [125, 220, 255];

      const isPaused = Math.max(0, Math.min(1, 1 - Math.abs(currentMood - 2.0)));
      const isDone = Math.max(0, Math.min(1, currentMood - 2.0));

      let peach = mixColor(basePeach, pauseAmber, isPaused);
      peach = mixColor(peach, doneMint, isDone);

      let cyan = mixColor(baseCyan, pauseCoral, isPaused);
      cyan = mixColor(cyan, doneCyan, isDone);

      let mag = mixColor(baseMag, pauseAmber, isPaused);
      mag = mixColor(mag, doneMint, isDone);

      return { peach, cyan, mag };
    }

    function drawFrame() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 320;
      const cssH = canvas.clientHeight || 320;
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const cx = w * 0.5;
      const cy = h * 0.5;
      const R = Math.min(w, h) * 0.36;
      const t = phase;
      const energy = currentEnergy;
      const { peach, cyan, mag } = getPalette();

      ctx.clearRect(0, 0, w, h);

      // 1. Soft atmospheric outer bloom (strongest top-left and bottom-left, like reference)
      ctx.save();
      const outer1 = ctx.createRadialGradient(
        cx - R * 0.22,
        cy - R * 0.18,
        R * 0.55,
        cx - R * 0.15,
        cy - R * 0.1,
        R * 1.48
      );
      outer1.addColorStop(0, rgba(peach, 0.28 + 0.12 * energy + pulseBoost * 0.15));
      outer1.addColorStop(0.55, rgba(peach, 0.08));
      outer1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = outer1;
      ctx.fillRect(0, 0, w, h);

      const outer2 = ctx.createRadialGradient(
        cx - R * 0.2,
        cy + R * 0.28,
        R * 0.45,
        cx - R * 0.12,
        cy + R * 0.22,
        R * 1.42
      );
      outer2.addColorStop(0, rgba(cyan, 0.26 + 0.12 * energy));
      outer2.addColorStop(0.5, rgba(mag, 0.12));
      outer2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = outer2;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // 2. Sphere interior (clipped to exact circle)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();

      // Deep obsidian glass base (upper-right stays cleanly dark like reference)
      const baseGrad = ctx.createRadialGradient(
        cx + R * 0.25,
        cy - R * 0.22,
        R * 0.1,
        cx,
        cy,
        R * 1.15
      );
      baseGrad.addColorStop(0, '#040306');
      baseGrad.addColorStop(0.7, '#09070d');
      baseGrad.addColorStop(1, '#160f1d');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

      // Luminous additive plasma layers
      ctx.globalCompositeOperation = 'screen';

      // Organic drift coordinates
      const driftX = Math.cos(t * 0.65) * R * (0.045 + 0.06 * energy);
      const driftY = Math.sin(t * 0.55) * R * (0.045 + 0.06 * energy);
      const loopRot = -0.46 + Math.sin(t * 0.45) * (0.14 + 0.22 * energy);

      // 2a. Sculptural glowing caustic loop in lower-left (dark hollow center like reference)
      const lx = cx - R * 0.23 + driftX;
      const ly = cy + R * 0.24 + driftY;
      const rx = R * (0.37 + 0.03 * Math.sin(t * 0.9));
      const ry = R * (0.49 + 0.03 * Math.cos(t * 0.75));

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(loopRot);

      // Wide diffused blue-magenta plasma aura around loop
      ctx.filter = `blur(${Math.round(R * 0.13)}px)`;
      const loopGrad = ctx.createLinearGradient(-rx, -ry, rx, ry);
      loopGrad.addColorStop(0, rgba(cyan, 0.92));
      loopGrad.addColorStop(0.55, rgba(mag, 0.9));
      loopGrad.addColorStop(1, rgba(peach, 0.75));
      ctx.strokeStyle = loopGrad;
      ctx.lineWidth = R * (0.24 + 0.05 * energy);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Medium crisp cyan-pink luminous ribbon
      ctx.filter = `blur(${Math.round(R * 0.055)}px)`;
      const coreLoopGrad = ctx.createLinearGradient(-rx, -ry * 0.6, rx, ry);
      coreLoopGrad.addColorStop(0, rgba(cyan, 1.0));
      coreLoopGrad.addColorStop(0.48, 'rgba(255,255,255,0.95)');
      coreLoopGrad.addColorStop(0.75, rgba(mag, 0.95));
      coreLoopGrad.addColorStop(1, rgba(cyan, 0.8));
      ctx.strokeStyle = coreLoopGrad;
      ctx.lineWidth = R * 0.11;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.98, ry * 0.98, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 2b. Sweeping silky peach-white beam from top-left curving through center
      ctx.save();
      ctx.filter = `blur(${Math.round(R * 0.095)}px)`;
      const beamGrad = ctx.createLinearGradient(cx - R * 0.85, cy - R * 0.75, cx + R * 0.55, cy + R * 0.35);
      beamGrad.addColorStop(0, 'rgba(255,245,240,0.95)');
      beamGrad.addColorStop(0.35, rgba(peach, 0.88));
      beamGrad.addColorStop(0.75, rgba(mag, 0.45));
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = R * (0.22 + 0.05 * energy);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - R * 0.78, cy - R * 0.58);
      ctx.quadraticCurveTo(
        cx - R * 0.18 + Math.sin(t * 0.7) * R * 0.08,
        cy - R * 0.04 + Math.cos(t * 0.6) * R * 0.08,
        cx + R * 0.42,
        cy + R * 0.24
      );
      ctx.stroke();
      ctx.restore();

      // 2c. White-hot caustic nexus where the peach beam meets the cyan loop
      const nx = cx - R * 0.05 + driftX * 0.6;
      const ny = cy - R * 0.02 + driftY * 0.6;
      const nexus = ctx.createRadialGradient(nx, ny, 0, nx, ny, R * (0.34 + 0.06 * energy + pulseBoost * 0.1));
      nexus.addColorStop(0, `rgba(255,250,255,${(0.82 + 0.15 * pulseBoost).toFixed(2)})`);
      nexus.addColorStop(0.32, rgba(peach, 0.55));
      nexus.addColorStop(0.65, rgba(cyan, 0.24));
      nexus.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = nexus;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

      // 2d. Inner Fresnel glass glow hugging the perimeter
      const innerRim = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
      innerRim.addColorStop(0, 'rgba(0,0,0,0)');
      innerRim.addColorStop(0.75, rgba(peach, 0.16));
      innerRim.addColorStop(0.92, rgba(mag, 0.34 + pulseBoost * 0.2));
      innerRim.addColorStop(1, 'rgba(255,242,248,0.85)');
      ctx.fillStyle = innerRim;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      // 2e. Top-left bright specular crescent on glass dome
      const spec = ctx.createRadialGradient(
        cx - R * 0.62,
        cy - R * 0.58,
        0,
        cx - R * 0.55,
        cy - R * 0.52,
        R * 0.52
      );
      spec.addColorStop(0, 'rgba(255,244,240,0.85)');
      spec.addColorStop(0.4, rgba(peach, 0.35));
      spec.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spec;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

      ctx.restore();

      // 3. Razor-crisp luminous outer rim stroke (bright left/bottom, delicate right)
      ctx.save();
      const rimGrad = ctx.createLinearGradient(cx - R, cy - R * 0.6, cx + R, cy + R * 0.4);
      rimGrad.addColorStop(0, 'rgba(255, 240, 236, 0.96)');
      rimGrad.addColorStop(0.32, rgba(cyan, 0.88));
      rimGrad.addColorStop(0.65, rgba(mag, 0.82));
      rimGrad.addColorStop(1, 'rgba(255, 210, 215, 0.34)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = Math.max(1.8, 2.2 * dpr);
      ctx.beginPath();
      ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    function tick(now) {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      currentEnergy += (targetEnergy - currentEnergy) * Math.min(1, dt * 3.2);
      currentMood += (targetMood - currentMood) * Math.min(1, dt * 2.8);
      pulseBoost = Math.max(0, pulseBoost - dt * 1.6);

      phase += dt * (0.55 + currentEnergy * 1.55);
      drawFrame();
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);

    return {
      setMode(nextMode) {
        if (nextMode === 'active') {
          targetEnergy = 1.05;
          targetMood = 1.0;
        } else if (nextMode === 'paused') {
          targetEnergy = 0.34;
          targetMood = 2.0;
        } else if (nextMode === 'done') {
          targetEnergy = 0.42;
          targetMood = 3.0;
          pulseBoost = 0.85;
        } else {
          targetEnergy = 0.25;
          targetMood = 0.0;
        }
      },
      pulse(amount = 0.5) {
        pulseBoost = Math.min(1.0, pulseBoost + amount);
      },
      destroy() {
        cancelAnimationFrame(rafId);
      },
    };
  }

  window.YTPortOrb = { createPlasmaOrb };
})();

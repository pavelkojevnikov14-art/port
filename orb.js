(function () {
  'use strict';

  function createPlasmaOrb(canvas) {
    if (!canvas) return null;

    let targetEnergy = 0.25;
    let currentEnergy = 0.25;
    let targetMood = 0.0; // 0: reference plasma, 1: active flow, 2: paused amber, 3: done pearl-mint
    let currentMood = 0.0;
    let phase = 0.0;
    let lastTs = performance.now();
    let pulseBoost = 0.0;
    let rafId = 0;

    const gl =
      canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: false }) ||
      canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });

    let drawFrame = null;

    if (gl) {
      const vertSrc = `
        attribute vec2 aPos;
        varying vec2 vUv;
        void main() {
          vUv = aPos * 0.5 + 0.5;
          gl_Position = vec4(aPos, 0.0, 1.0);
        }
      `;

      const fragSrc = `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        uniform float uEnergy;
        uniform float uPulse;
        uniform float uMood;
        uniform vec2 uRes;

        mat2 rot2(float a) {
          float c = cos(a), s = sin(a);
          return mat2(c, -s, s, c);
        }

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = m * p * 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float minDim = min(uRes.x, uRes.y);
          p *= uRes / minDim;

          float r = length(p);
          float sphereR = 0.70;
          float nr = r / sphereR;
          float angle = atan(p.y, p.x);

          // Reference color palette: silky peach-rose, ice cyan, neon magenta-pink
          vec3 peach   = vec3(1.00, 0.72, 0.66);
          vec3 cyan    = vec3(0.45, 0.78, 1.00);
          vec3 magenta = vec3(0.95, 0.45, 0.88);
          vec3 violet  = vec3(0.70, 0.54, 1.00);

          // Mood shifts
          float isPaused = smoothstep(1.5, 2.0, uMood) * (1.0 - smoothstep(2.0, 2.5, uMood));
          float isDone   = smoothstep(2.5, 3.0, uMood);

          vec3 cPeach = mix(peach, vec3(1.00, 0.78, 0.46), isPaused);
          cPeach = mix(cPeach, vec3(0.60, 0.96, 0.82), isDone);

          vec3 cCyan = mix(cyan, vec3(1.00, 0.64, 0.44), isPaused);
          cCyan = mix(cCyan, vec3(0.46, 0.88, 1.00), isDone);

          vec3 cMag = mix(magenta, vec3(0.98, 0.48, 0.36), isPaused);
          cMag = mix(cMag, vec3(0.55, 0.98, 0.76), isDone);

          // Soft atmospheric outer glow (strongest on left/bottom-left like reference)
          float outerDist = max(nr - 0.96, 0.0);
          float leftBias = 0.55 + 0.45 * smoothstep(0.6, -0.7, p.x * 0.8 + p.y * 0.35);
          float outerHalo = exp(-outerDist * 4.4) * 0.44 * leftBias;
          float tightHalo = exp(-outerDist * 14.0) * 0.38;

          vec3 haloCol = mix(cPeach, cCyan, smoothstep(0.4, -0.5, p.y));
          haloCol = mix(haloCol, violet, smoothstep(0.2, -0.8, p.x) * 0.45);

          vec3 color = haloCol * (outerHalo + tightHalo) * (0.75 + 0.35 * uEnergy + uPulse * 0.35);
          float alpha = clamp((outerHalo + tightHalo) * 1.15, 0.0, 1.0);

          if (nr < 1.02) {
            float sphereMask = smoothstep(1.012, 0.978, nr);
            float z = sqrt(max(0.0, 1.0 - min(nr * nr, 1.0)));

            // Subtle spherical refraction coordinates
            vec2 sp = p / sphereR;
            float t = uTime;

            // Gentle organic warp — calm when idle, fluidly swirling during export/transfer
            float flowAmt = 0.14 + 0.22 * uEnergy;
            vec2 warp = vec2(
              fbm(sp * 1.7 + vec2(t * 0.22, -t * 0.17)) - 0.5,
              fbm(sp * 1.7 + vec2(-t * 0.19, t * 0.25) + vec2(3.7, 1.9)) - 0.5
            ) * flowAmt;

            // Slight rotation of the internal plasma sculpture as it flows
            vec2 rp = rot2(sin(t * 0.28) * 0.22 + t * 0.16 * uEnergy) * (sp + warp);

            // 1) Sculptural glowing caustic loop in lower-left quadrant (dark hollow center like reference)
            vec2 loopCenter = vec2(-0.24, -0.22) + vec2(cos(t * 0.35), sin(t * 0.31)) * (0.05 + 0.06 * uEnergy);
            vec2 lp = rot2(-0.42 + sin(t * 0.24) * 0.12) * (rp - loopCenter);
            // Elliptical ring distance
            vec2 el = lp / vec2(0.40, 0.50);
            float loopDist = abs(length(el) - 0.88);
            // Organic pinch & thickness variation
            float loopWave = 0.05 * sin(atan(lp.y, lp.x) * 2.0 + t * 0.65);
            float dLoop = max(0.0, loopDist + loopWave);

            float outerRing = exp(-dLoop * 8.5);
            float coreRing  = exp(-dLoop * 18.0);

            // Color split around the loop: cyan on outer-left/top, magenta-pink on lower-right
            float loopAngle = atan(lp.y, lp.x);
            float cyanWeight = smoothstep(-0.6, 0.8, cos(loopAngle - 2.35 + t * 0.2));
            float magWeight  = smoothstep(-0.5, 0.9, cos(loopAngle + 0.65 - t * 0.18));

            // 2) Sweeping peach-rose ribbon from top-left curving diagonally through center
            vec2 bp = rot2(0.58 + sin(t * 0.2) * 0.08) * (rp - vec2(-0.12, 0.12));
            float beamCurve = bp.y - 0.22 * sin(bp.x * 2.4 + t * 0.35);
            float beamMask = exp(-abs(beamCurve) * 6.2) * smoothstep(0.95, -0.25, bp.x);
            float beamCore = exp(-abs(beamCurve) * 14.0) * smoothstep(0.75, -0.35, bp.x);

            // 3) Secondary soft smoky reflection in lower-right
            vec2 sp2 = rp - vec2(0.32, -0.18);
            float softWisp = exp(-dot(sp2, sp2) * 7.5) * (0.28 + 0.2 * sin(t * 0.5));

            // Deep obsidian glass interior (keeps top-right cleanly dark like reference)
            vec3 interior = vec3(0.012, 0.010, 0.016);

            // Compose silky internal light
            interior += cCyan * outerRing * (0.55 + 0.65 * cyanWeight) * (0.95 + 0.35 * uEnergy);
            interior += cMag  * outerRing * (0.45 + 0.70 * magWeight)  * (0.90 + 0.35 * uEnergy);
            interior += cPeach * beamMask * (0.88 + 0.35 * uEnergy);
            interior += mix(cPeach, cMag, 0.45) * softWisp;

            // Luminous white-hot filament where the peach ribbon & plasma loop intersect
            float nexus = clamp(coreRing * 0.72 + beamCore * 0.65 + (outerRing * beamMask) * 1.4, 0.0, 1.35);
            interior += vec3(1.0, 0.96, 1.0) * pow(nexus, 1.45) * (0.78 + 0.28 * uEnergy + uPulse * 0.45);

            // Crisp Fresnel glass rim — signature razor-smooth glowing outline
            float fresnel = pow(1.0 - z, 3.8);
            float crispRim = smoothstep(0.915, 0.986, nr) * smoothstep(1.012, 0.982, nr);

            // Rim color transitions around circumference: peach top-left, cyan/white left, lavender-pink bottom, subtle rose right
            vec3 rimCol = mix(cPeach, cCyan, smoothstep(0.35, -0.35, sin(angle - 0.5)));
            rimCol = mix(rimCol, cMag, smoothstep(0.1, 0.9, -sin(angle)));
            rimCol = mix(rimCol, vec3(1.0, 0.96, 0.98), 0.42);

            float rimIntensity = 0.52 + 0.58 * smoothstep(0.65, -0.65, cos(angle + 0.55));
            interior += rimCol * (fresnel * 0.75 + crispRim * 1.35) * rimIntensity * (0.92 + 0.22 * uEnergy + uPulse * 0.35);

            // Subtle glass dome top-left specular crescent
            float topLeftGlow = exp(-pow(nr - 0.88, 2.0) * 32.0) * smoothstep(-0.1, 0.85, -sp.x * 0.75 + sp.y * 0.65);
            interior += vec3(1.0, 0.92, 0.90) * topLeftGlow * 0.55;

            // Soft vignette on deep dark interior to preserve contrast
            color = mix(color, interior, sphereMask);
            alpha = max(alpha, sphereMask);
          }

          gl_FragColor = vec4(color, alpha);
        }
      `;

      function compile(type, src) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      }

      const vs = compile(gl.VERTEX_SHADER, vertSrc);
      const fs = compile(gl.FRAGMENT_SHADER, fragSrc);

      if (vs && fs) {
        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);

        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          gl.useProgram(prog);
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW
          );
          const loc = gl.getAttribLocation(prog, 'aPos');
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

          const uTime = gl.getUniformLocation(prog, 'uTime');
          const uEnergy = gl.getUniformLocation(prog, 'uEnergy');
          const uPulse = gl.getUniformLocation(prog, 'uPulse');
          const uMood = gl.getUniformLocation(prog, 'uMood');
          const uRes = gl.getUniformLocation(prog, 'uRes');

          drawFrame = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.round(canvas.clientWidth * dpr) || 400;
            const h = Math.round(canvas.clientHeight * dpr) || 400;
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
            }
            gl.viewport(0, 0, w, h);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform1f(uTime, phase);
            gl.uniform1f(uEnergy, currentEnergy);
            gl.uniform1f(uPulse, pulseBoost);
            gl.uniform1f(uMood, currentMood);
            gl.uniform2f(uRes, w, h);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          };
        }
      }
    }

    if (!drawFrame) {
      const ctx = canvas.getContext('2d');
      drawFrame = () => {
        if (!ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(canvas.clientWidth * dpr) || 360;
        const h = Math.round(canvas.clientHeight * dpr) || 360;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(w, h) * 0.35;

        ctx.clearRect(0, 0, w, h);
        const halo = ctx.createRadialGradient(cx - r * 0.15, cy + r * 0.1, r * 0.7, cx, cy, r * 1.4);
        halo.addColorStop(0, 'rgba(255, 184, 168, 0.26)');
        halo.addColorStop(0.5, 'rgba(130, 170, 255, 0.14)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = '#040406';
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

        ctx.globalCompositeOperation = 'screen';
        ctx.strokeStyle = 'rgba(115, 200, 255, 0.85)';
        ctx.lineWidth = r * 0.18;
        ctx.beginPath();
        ctx.ellipse(
          cx - r * 0.22 + Math.cos(phase * 0.5) * r * 0.05,
          cy + r * 0.22 + Math.sin(phase * 0.4) * r * 0.05,
          r * 0.34,
          r * 0.44,
          -0.45,
          0,
          Math.PI * 2
        );
        ctx.stroke();

        ctx.strokeStyle = 'rgba(242, 115, 224, 0.7)';
        ctx.lineWidth = r * 0.12;
        ctx.beginPath();
        ctx.ellipse(
          cx - r * 0.18,
          cy + r * 0.26,
          r * 0.3,
          r * 0.4,
          -0.45,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 232, 245, 0.82)';
        ctx.lineWidth = 2.2 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      };
    }

    function tick(now) {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      currentEnergy += (targetEnergy - currentEnergy) * Math.min(1, dt * 3.2);
      currentMood += (targetMood - currentMood) * Math.min(1, dt * 2.8);
      pulseBoost = Math.max(0, pulseBoost - dt * 1.6);

      phase += dt * (0.48 + currentEnergy * 1.45);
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

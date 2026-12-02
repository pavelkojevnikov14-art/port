(function () {
  'use strict';

  function createPlasmaOrb(canvas) {
    if (!canvas) return null;

    let mode = 'idle'; // 'idle' | 'active' | 'paused' | 'done'
    let targetEnergy = 0.28;
    let currentEnergy = 0.28;
    let targetMood = 0.0; // 0: iridescent, 1: active, 2: paused amber, 3: done emerald
    let currentMood = 0.0;
    let phase = 0;
    let lastTs = performance.now();
    let pulseBoost = 0;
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
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = rot * p * 2.02;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float minDim = min(uRes.x, uRes.y);
          p *= uRes / minDim;

          float r = length(p);
          float sphereR = 0.72;
          float nr = r / sphereR;

          // Soft ambient outer bloom
          float outerGlow = exp(-max(nr - 0.96, 0.0) * 5.2) * 0.42;

          // Base palette colors inspired by luminous plasma glass
          vec3 colPeach = vec3(1.00, 0.72, 0.60);
          vec3 colCyan  = vec3(0.42, 0.74, 1.00);
          vec3 colRose  = vec3(0.95, 0.46, 0.88);
          vec3 colGold  = vec3(1.00, 0.78, 0.38);
          vec3 colMint  = vec3(0.36, 0.94, 0.68);

          // Mood blending
          float isPaused = smoothstep(1.5, 2.0, uMood) * (1.0 - smoothstep(2.0, 2.5, uMood));
          float isDone = smoothstep(2.5, 3.0, uMood);

          vec3 c1 = mix(colPeach, colGold, isPaused);
          c1 = mix(c1, colMint, isDone);
          vec3 c2 = mix(colCyan, colPeach, isPaused);
          c2 = mix(c2, vec3(0.55, 0.86, 1.0), isDone);
          vec3 c3 = mix(colRose, vec3(0.98, 0.52, 0.35), isPaused);
          c3 = mix(c3, vec3(0.55, 0.98, 0.82), isDone);

          vec3 color = vec3(0.0);
          float alpha = 0.0;

          // Outer ambient halo tint
          float angle = atan(p.y, p.x);
          vec3 haloTint = mix(c1, c2, 0.5 + 0.5 * sin(angle + uTime * 0.35));
          haloTint = mix(haloTint, c3, 0.5 + 0.5 * cos(angle * 1.3 - uTime * 0.25));
          color += haloTint * outerGlow * (0.55 + 0.35 * uEnergy + uPulse * 0.35);
          alpha = clamp(outerGlow * 0.95, 0.0, 1.0);

          if (nr < 1.02) {
            float sphereMask = smoothstep(1.01, 0.975, nr);
            float z = sqrt(max(0.0, 1.0 - min(nr * nr, 1.0)));
            vec3 normal = normalize(vec3(p / sphereR, z));

            // Spherical refraction-like coordinates
            vec2 sp = (p / sphereR) * (0.85 + 0.35 * (1.0 - z));
            float t = uTime;

            // Flowing domain-warped ribbons
            vec2 q = vec2(
              fbm(sp * 1.9 + vec2(t * 0.24, -t * 0.19)),
              fbm(sp * 1.9 + vec2(-t * 0.21, t * 0.26) + vec2(4.2, 1.7))
            );
            vec2 w = vec2(
              fbm(sp * 2.4 + 2.4 * q + vec2(1.7, 9.2) + t * 0.18),
              fbm(sp * 2.4 + 2.4 * q + vec2(8.3, 2.8) - t * 0.15)
            );

            float ribbonA = exp(-pow(abs(sin((sp.x * 1.4 + sp.y * 1.1 + w.x * 2.6) * 2.1)), 1.6) * 3.8);
            float ribbonB = exp(-pow(abs(cos((sp.x * -1.2 + sp.y * 1.5 + w.y * 2.5) * 1.9)), 1.6) * 4.0);
            float ribbonC = exp(-pow(abs(sin((length(sp) * 1.8 - w.x * 1.8 + w.y * 1.6) * 2.3)), 1.5) * 4.5);

            // Dark glassy void inside
            vec3 interior = vec3(0.015, 0.014, 0.024);
            interior += c1 * ribbonA * (0.75 + 0.45 * uEnergy);
            interior += c2 * ribbonB * (0.85 + 0.50 * uEnergy);
            interior += c3 * ribbonC * (0.65 + 0.40 * uEnergy);

            // Bright white specular filament where ribbons overlap
            float hot = pow(clamp(ribbonA * ribbonB * 1.55 + ribbonB * ribbonC * 1.2, 0.0, 1.0), 1.6);
            interior += vec3(1.0, 0.98, 1.0) * hot * (0.85 + 0.4 * uEnergy + uPulse * 0.5);

            // Fresnel glass rim glow
            float fresnel = pow(1.0 - z, 3.2);
            float rimLine = smoothstep(0.84, 0.985, nr) * smoothstep(1.015, 0.975, nr);
            vec3 rimColor = mix(c1, c2, 0.5 + 0.5 * sin(angle * 1.0 + 1.1 + t * 0.2));
            rimColor = mix(rimColor, c3, 0.5 + 0.5 * cos(angle * 1.2 - 0.8));
            rimColor = mix(rimColor, vec3(1.0), 0.45);

            interior += rimColor * (fresnel * 0.92 + rimLine * 1.15) * (0.85 + 0.25 * uEnergy + uPulse * 0.35);

            // Top-left subtle glass reflection arc
            float specArc = pow(max(0.0, dot(normal, normalize(vec3(-0.55, 0.62, 0.56)))), 14.0);
            interior += vec3(1.0, 0.93, 0.90) * specArc * 0.55;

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
            const w = Math.round(canvas.clientWidth * dpr) || 360;
            const h = Math.round(canvas.clientHeight * dpr) || 360;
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

    // Canvas 2D fallback if WebGL is unavailable
    if (!drawFrame) {
      const ctx = canvas.getContext('2d');
      drawFrame = () => {
        if (!ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.round(canvas.clientWidth * dpr) || 320;
        const h = Math.round(canvas.clientHeight * dpr) || 320;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(w, h) * 0.36;

        ctx.clearRect(0, 0, w, h);

        // Outer ambient halo
        const halo = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r * 1.35);
        halo.addColorStop(0, 'rgba(242, 155, 155, 0.25)');
        halo.addColorStop(0.55, 'rgba(130, 145, 255, 0.14)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
        ctx.fill();

        // Sphere clip
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = '#050508';
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

        const blobs = [
          { x: Math.cos(phase * 0.8) * r * 0.35, y: Math.sin(phase * 0.6) * r * 0.35, c: 'rgba(255, 184, 153, 0.72)' },
          { x: Math.sin(phase * 0.9) * r * 0.38, y: Math.cos(phase * 0.7) * r * 0.32, c: 'rgba(107, 189, 255, 0.75)' },
          { x: Math.cos(phase * 0.5 + 2.1) * r * 0.3, y: Math.sin(phase * 0.85 + 1.2) * r * 0.4, c: 'rgba(242, 117, 224, 0.65)' },
        ];
        ctx.globalCompositeOperation = 'screen';
        for (const b of blobs) {
          const g = ctx.createRadialGradient(cx + b.x, cy + b.y, 0, cx + b.x, cy + b.y, r * 0.75);
          g.addColorStop(0, b.c);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx + b.x, cy + b.y, r * 0.75, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Glass rim
        ctx.strokeStyle = 'rgba(255, 232, 245, 0.75)';
        ctx.lineWidth = 2.2 * dpr;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      };
    }

    function tick(now) {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      currentEnergy += (targetEnergy - currentEnergy) * Math.min(1, dt * 3.5);
      currentMood += (targetMood - currentMood) * Math.min(1, dt * 3.0);
      pulseBoost = Math.max(0, pulseBoost - dt * 1.8);

      phase += dt * (0.55 + currentEnergy * 1.35);
      drawFrame();
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);

    return {
      setMode(nextMode) {
        mode = nextMode;
        if (nextMode === 'active') {
          targetEnergy = 1.05;
          targetMood = 1.0;
        } else if (nextMode === 'paused') {
          targetEnergy = 0.36;
          targetMood = 2.0;
        } else if (nextMode === 'done') {
          targetEnergy = 0.45;
          targetMood = 3.0;
          pulseBoost = 0.9;
        } else {
          targetEnergy = 0.28;
          targetMood = 0.0;
        }
      },
      pulse(amount = 0.55) {
        pulseBoost = Math.min(1.0, pulseBoost + amount);
      },
      destroy() {
        cancelAnimationFrame(rafId);
      },
    };
  }

  window.YTPortOrb = { createPlasmaOrb };
})();

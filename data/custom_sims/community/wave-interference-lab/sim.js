(() => {
  const canvas = document.getElementById('waveCanvas');
  const ctx = canvas.getContext('2d');

  // Offscreen low-res buffer for smooth real-time 2D wave rendering
  const fieldW = 260;
  const fieldH = 180;
  const offscreen = document.createElement('canvas');
  offscreen.width = fieldW;
  offscreen.height = fieldH;
  const offCtx = offscreen.getContext('2d');
  const imgData = offCtx.createImageData(fieldW, fieldH);

  const state = {
    wavelengthNm: 532,
    slitSepUm: 3.0,
    phaseDeg: 0,
    speed: 1.0,
    mode: 'double',
    showGraph: true,
    running: true,
    t: 0,
    probeY: null,
  };

  const els = {
    wavelength: document.getElementById('wavelength'),
    slitSep: document.getElementById('slitSep'),
    phaseDiff: document.getElementById('phaseDiff'),
    speed: document.getElementById('speed'),
    showGraph: document.getElementById('showGraph'),
    valWavelength: document.getElementById('valWavelength'),
    valSlitSep: document.getElementById('valSlitSep'),
    valPhase: document.getElementById('valPhase'),
    valSpeed: document.getElementById('valSpeed'),
    mLambda: document.getElementById('mLambda'),
    mSlitD: document.getElementById('mSlitD'),
    mDeltaY: document.getElementById('mDeltaY'),
    mTheta1: document.getElementById('mTheta1'),
    btnPlayPause: document.getElementById('btnPlayPause'),
    btnReset: document.getElementById('btnReset'),
    probeReadout: document.getElementById('probeReadout'),
  };

  function wavelengthToRgb(nm) {
    let r = 0, g = 0, b = 0;
    if (nm >= 380 && nm < 440) {
      r = -(nm - 440) / (440 - 380);
      b = 1;
    } else if (nm >= 440 && nm < 490) {
      g = (nm - 440) / (490 - 440);
      b = 1;
    } else if (nm >= 490 && nm < 510) {
      g = 1;
      b = -(nm - 510) / (510 - 490);
    } else if (nm >= 510 && nm < 580) {
      r = (nm - 510) / (580 - 510);
      g = 1;
    } else if (nm >= 580 && nm < 645) {
      r = 1;
      g = -(nm - 645) / (645 - 580);
    } else if (nm >= 645 && nm <= 750) {
      r = 1;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function updateMetrics() {
    const lambdaUm = state.wavelengthNm / 1000;
    const dUm = state.slitSepUm;
    const L_mm = 10000; // 10 m virtual screen scale for mm readout
    const deltaY = (lambdaUm * L_mm) / dUm / 1000;
    const ratio = Math.min(0.999, lambdaUm / dUm);
    const theta1 = (Math.asin(ratio) * 180) / Math.PI;

    els.valWavelength.textContent = `${state.wavelengthNm} nm`;
    els.valSlitSep.textContent = `${state.slitSepUm.toFixed(1)} μm`;
    els.valPhase.textContent = `${state.phaseDeg}°`;
    els.valSpeed.textContent = `${state.speed.toFixed(1)}×`;

    els.mLambda.textContent = `${state.wavelengthNm} nm`;
    els.mSlitD.textContent = `${state.slitSepUm.toFixed(1)} μm`;
    els.mDeltaY.textContent = `${deltaY.toFixed(2)} mm`;
    els.mTheta1.textContent = lambdaUm <= dUm ? `${theta1.toFixed(1)}°` : 'No 1st max';
  }

  function renderFrame() {
    const [cr, cg, cb] = wavelengthToRgb(state.wavelengthNm);
    // Map physical wavelength & slit separation cleanly onto the tank grid
    const pxPerUm = 12;
    const lambdaPx = (state.wavelengthNm / 1000) * pxPerUm * 2.2;
    const k = (2 * Math.PI) / lambdaPx;
    const slitHalfPx = (state.slitSepUm * pxPerUm) / 2;
    const barrierX = 34;
    const midY = fieldH / 2;
    const s1y = state.mode === 'double' ? midY - slitHalfPx : midY;
    const s2y = midY + slitHalfPx;
    const phaseRad = (state.phaseDeg * Math.PI) / 180;

    const data = imgData.data;

    for (let y = 0; y < fieldH; y++) {
      for (let x = 0; x < fieldW; x++) {
        const idx = (y * fieldW + x) * 4;
        if (x < barrierX) {
          // Incident plane wave
          const amp = Math.sin(k * x - state.t);
          const norm = 0.5 + 0.45 * amp;
          data[idx] = Math.round(cr * norm);
          data[idx + 1] = Math.round(cg * norm);
          data[idx + 2] = Math.round(cb * norm);
          data[idx + 3] = 255;
        } else if (x === barrierX || x === barrierX + 1) {
          const nearS1 = Math.abs(y - s1y) < 3.2;
          const nearS2 = state.mode === 'double' && Math.abs(y - s2y) < 3.2;
          if (nearS1 || nearS2) {
            data[idx] = cr;
            data[idx + 1] = cg;
            data[idx + 2] = cb;
          } else {
            data[idx] = 48;
            data[idx + 1] = 62;
            data[idx + 2] = 92;
          }
          data[idx + 3] = 255;
        } else {
          const dx = x - barrierX;
          const r1 = Math.hypot(dx, y - s1y);
          const atten1 = 1 / Math.sqrt(1 + r1 * 0.045);
          let wave = atten1 * Math.sin(k * r1 - state.t);

          if (state.mode === 'double') {
            const r2 = Math.hypot(dx, y - s2y);
            const atten2 = 1 / Math.sqrt(1 + r2 * 0.045);
            wave = 0.55 * (wave + atten2 * Math.sin(k * r2 - state.t + phaseRad));
          }

          const intensity = Math.max(0, Math.min(1, 0.5 + 0.52 * wave));
          data[idx] = Math.round(cr * intensity);
          data[idx + 1] = Math.round(cg * intensity);
          data[idx + 2] = Math.round(cb * intensity);
          data[idx + 3] = 255;
        }
      }
    }

    offCtx.putImageData(imgData, 0, 0);

    const W = canvas.width;
    const H = canvas.height;
    const tankW = state.showGraph ? Math.round(W * 0.78) : W - 26;

    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(offscreen, 0, 0, tankW, H);

    // Draw detector intensity bar + curve on the right
    const screenX = tankW;
    const barW = 18;
    const graphX = screenX + barW + 6;
    const graphW = W - graphX - 10;

    ctx.fillStyle = '#070b14';
    ctx.fillRect(screenX, 0, W - screenX, H);

    const screenDistPx = fieldW - barrierX;
    const intensities = new Float32Array(H);

    for (let py = 0; py < H; py++) {
      const fy = (py / H) * fieldH;
      const r1 = Math.hypot(screenDistPx, fy - s1y);
      let I = 1.0;
      if (state.mode === 'double') {
        const r2 = Math.hypot(screenDistPx, fy - s2y);
        const dPhi = k * (r2 - r1) + phaseRad;
        I = Math.cos(dPhi / 2) ** 2;
      }
      intensities[py] = I;
      ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${(0.08 + 0.92 * I).toFixed(3)})`;
      ctx.fillRect(screenX + 2, py, barW - 4, 1);
    }

    if (state.showGraph && graphW > 20) {
      // Axis
      ctx.strokeStyle = '#253556';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(graphX, 12);
      ctx.lineTo(graphX, H - 12);
      ctx.stroke();

      // Intensity curve
      ctx.strokeStyle = `rgb(${cr}, ${cg}, ${cb})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let py = 0; py < H; py++) {
        const gx = graphX + intensities[py] * (graphW - 6);
        if (py === 0) ctx.moveTo(gx, py);
        else ctx.lineTo(gx, py);
      }
      ctx.stroke();

      ctx.fillStyle = '#93a4c7';
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText('I(y)', graphX + 6, 18);
    }

    // Draw slit markers & cursor probe rays
    const scaleX = tankW / fieldW;
    const scaleY = H / fieldH;
    const bx = barrierX * scaleX;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bx, s1y * scaleY, 3.2, 0, Math.PI * 2);
    if (state.mode === 'double') {
      ctx.arc(bx, s2y * scaleY, 3.2, 0, Math.PI * 2);
    }
    ctx.fill();

    if (state.probeY !== null) {
      const py = state.probeY;
      const fy = (py / H) * fieldH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, s1y * scaleY);
      ctx.lineTo(screenX, py);
      if (state.mode === 'double') {
        ctx.moveTo(bx, s2y * scaleY);
        ctx.lineTo(screenX, py);
      }
      ctx.stroke();
      ctx.restore();

      const r1 = Math.hypot(screenDistPx, fy - s1y);
      if (state.mode === 'double') {
        const r2 = Math.hypot(screenDistPx, fy - s2y);
        const pathDiffLambda = Math.abs(r2 - r1) / lambdaPx;
        const nearestInt = Math.round(pathDiffLambda);
        const type = Math.abs(pathDiffLambda - nearestInt) < 0.15
          ? 'Constructive (Bright)'
          : Math.abs((pathDiffLambda % 1) - 0.5) < 0.15
            ? 'Destructive (Dark)'
            : 'Intermediate';
        els.probeReadout.textContent = `Path diff Δr = ${pathDiffLambda.toFixed(2)} λ · ${type}`;
      } else {
        els.probeReadout.textContent = `Single source · Uniform illumination`;
      }
    }
  }

  function tick() {
    if (state.running) {
      state.t += 0.14 * state.speed;
    }
    renderFrame();
    requestAnimationFrame(tick);
  }

  // Event listeners
  els.wavelength.addEventListener('input', (e) => {
    state.wavelengthNm = Number(e.target.value);
    updateMetrics();
  });
  els.slitSep.addEventListener('input', (e) => {
    state.slitSepUm = Number(e.target.value);
    updateMetrics();
  });
  els.phaseDiff.addEventListener('input', (e) => {
    state.phaseDeg = Number(e.target.value);
    updateMetrics();
  });
  els.speed.addEventListener('input', (e) => {
    state.speed = Number(e.target.value);
    updateMetrics();
  });
  els.showGraph.addEventListener('change', (e) => {
    state.showGraph = e.target.checked;
  });

  document.querySelectorAll('.seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
    });
  });

  const PRESETS = {
    red: { wavelengthNm: 650, slitSepUm: 3.0, phaseDeg: 0 },
    green: { wavelengthNm: 532, slitSepUm: 3.0, phaseDeg: 0 },
    violet: { wavelengthNm: 420, slitSepUm: 3.0, phaseDeg: 0 },
    wide: { wavelengthNm: 532, slitSepUm: 6.2, phaseDeg: 0 },
  };
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const p = PRESETS[chip.dataset.preset];
      if (!p) return;
      state.wavelengthNm = p.wavelengthNm;
      state.slitSepUm = p.slitSepUm;
      state.phaseDeg = p.phaseDeg;
      els.wavelength.value = p.wavelengthNm;
      els.slitSep.value = p.slitSepUm;
      els.phaseDiff.value = p.phaseDeg;
      updateMetrics();
    });
  });

  els.btnPlayPause.addEventListener('click', () => {
    state.running = !state.running;
    els.btnPlayPause.textContent = state.running ? 'Pause' : 'Play';
  });

  els.btnReset.addEventListener('click', () => {
    state.wavelengthNm = 532;
    state.slitSepUm = 3.0;
    state.phaseDeg = 0;
    state.speed = 1.0;
    state.t = 0;
    state.running = true;
    els.wavelength.value = 532;
    els.slitSep.value = 3.0;
    els.phaseDiff.value = 0;
    els.speed.value = 1.0;
    els.btnPlayPause.textContent = 'Pause';
    updateMetrics();
  });

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    state.probeY = ((e.clientY - rect.top) / rect.height) * canvas.height;
  });
  canvas.addEventListener('mouseleave', () => {
    state.probeY = null;
    els.probeReadout.textContent = 'Hover detector screen to measure path difference Δr';
  });

  updateMetrics();
  requestAnimationFrame(tick);
})();

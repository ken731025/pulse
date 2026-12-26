import type { ProceduralTheme } from '../types/chart';

/**
 * 內建示範曲與純音訊曲目專用的即時音頻反應背景動畫 (Procedural BGA)
 * 結合 Web Audio AnalyserNode FFT 頻譜與節拍律動，打造 90s BM98 賽博舞台感
 */
export class ProceduralBga {
  private freqData = new Uint8Array(128);

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    theme: ProceduralTheme,
    songTimeMs: number,
    bpm: number,
    analyser: AnalyserNode | null
  ): void {
    let bass = 0.25;
    let mid = 0.2;

    if (analyser) {
      if (this.freqData.length !== analyser.frequencyBinCount) {
        this.freqData = new Uint8Array(analyser.frequencyBinCount);
      }
      analyser.getByteFrequencyData(this.freqData);
      let bSum = 0;
      for (let i = 0; i < 10; i++) bSum += this.freqData[i];
      bass = bSum / (10 * 255);

      let mSum = 0;
      for (let i = 10; i < 40; i++) mSum += this.freqData[i];
      mid = mSum / (30 * 255);
    }

    const beatPos = Math.max(0, songTimeMs) / (60_000 / (bpm || 128));
    const beatPulse = Math.pow(1 - (beatPos % 1), 3);
    const pulse = Math.max(beatPulse * 0.75, bass);

    if (theme === 'neon-rave') {
      this.drawNeonRave(ctx, width, height, beatPos, pulse, mid);
    } else if (theme === 'cyber-drift') {
      this.drawCyberDrift(ctx, width, height, beatPos, pulse);
    } else {
      this.drawMidnightGroove(ctx, width, height, beatPos, pulse);
    }
  }

  private drawNeonRave(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    beatPos: number,
    pulse: number,
    mid: number
  ): void {
    const horizonY = h * 0.54;

    // 霓虹夜空漸層
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#040615');
    sky.addColorStop(0.6, '#130c2e');
    sky.addColorStop(1, '#3b0764');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // 復古脈動霓虹太陽
    const sunR = Math.min(w, h) * (0.17 + pulse * 0.035);
    const cx = w / 2;
    const cy = horizonY - sunR * 0.35;
    const sunGrad = ctx.createLinearGradient(cx, cy - sunR, cx, cy + sunR);
    sunGrad.addColorStop(0, '#fde047');
    sunGrad.addColorStop(0.55, '#fb7185');
    sunGrad.addColorStop(1, '#c026d3');

    ctx.save();
    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, sunR * 1.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 太陽掃描切線
    ctx.fillStyle = '#1d0b36';
    for (let i = 0; i < 6; i++) {
      const ly = cy + sunR * (0.1 + i * 0.14);
      ctx.fillRect(cx - sunR - 2, ly, sunR * 2 + 4, 2 + i * 1.1);
    }

    // 地面深紫漸層
    const floor = ctx.createLinearGradient(0, horizonY, 0, h);
    floor.addColorStop(0, '#1e0b3a');
    floor.addColorStop(1, '#050814');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // 透視移動賽博格線
    ctx.strokeStyle = `rgba(34, 211, 238, ${0.35 + pulse * 0.35})`;
    ctx.lineWidth = 1.4;
    const gridLines = 14;
    for (let i = -gridLines; i <= gridLines; i++) {
      const topX = cx + i * (w * 0.045);
      const botX = cx + i * (w * 0.16);
      ctx.beginPath();
      ctx.moveTo(topX, horizonY);
      ctx.lineTo(botX, h);
      ctx.stroke();
    }

    const scroll = (beatPos * 0.5) % 1;
    for (let j = 0; j < 10; j++) {
      const t = (j + scroll) / 10;
      const y = horizonY + Math.pow(t, 2.2) * (h - horizonY);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 地平線頻譜柱
    const barCount = 36;
    const barW = (w * 0.78) / barCount;
    const startX = w * 0.11;
    for (let i = 0; i < barCount; i++) {
      const bin = Math.min(this.freqData.length - 1, Math.floor((i / barCount) * 48));
      const amp = (this.freqData[bin] / 255) || (Math.abs(Math.sin(beatPos * 2 + i * 0.4)) * (0.3 + mid));
      const bh = amp * h * 0.24;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(34, 211, 238, 0.72)' : 'rgba(244, 63, 94, 0.72)';
      ctx.fillRect(startX + i * barW + 2, horizonY - bh, Math.max(3, barW - 4), bh);
    }

    // 舞台雷射光束
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const sway = Math.sin(beatPos * 0.8 + i * 1.6) * 0.42;
      const originX = i < 2 ? w * 0.12 : w * 0.88;
      const targetX = cx + sway * w * 0.65;
      const beamGrad = ctx.createLinearGradient(originX, 0, targetX, h);
      beamGrad.addColorStop(0, i % 2 === 0 ? `rgba(34, 211, 238, ${0.18 + pulse * 0.2})` : `rgba(244, 63, 94, ${0.18 + pulse * 0.2})`);
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(originX - 8, 0);
      ctx.lineTo(originX + 8, 0);
      ctx.lineTo(targetX + 60, h);
      ctx.lineTo(targetX - 60, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCyberDrift(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    beatPos: number,
    pulse: number
  ): void {
    ctx.fillStyle = '#040610';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.hypot(w, h) * 0.58;

    // 霓虹八角超空間隧道
    const rings = 12;
    const offset = (beatPos * 0.75) % 1;
    for (let i = 0; i < rings; i++) {
      const progress = (i + offset) / rings;
      const r = Math.pow(progress, 2.1) * maxR;
      const rot = beatPos * 0.15 + progress * 0.9;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle =
        i % 2 === 0
          ? `rgba(244, 63, 94, ${progress * (0.45 + pulse * 0.45)})`
          : `rgba(56, 189, 248, ${progress * (0.45 + pulse * 0.45)})`;
      ctx.lineWidth = 1.2 + progress * 3;
      ctx.beginPath();
      for (let s = 0; s <= 8; s++) {
        const a = (s / 8) * Math.PI * 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 中央圓形頻譜示波環（移除 shadowBlur 改雙層描邊）
    const baseR = Math.min(w, h) * (0.16 + pulse * 0.04);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const pts = 48;
    for (let i = 0; i <= pts; i++) {
      const angle = (i / pts) * Math.PI * 2;
      const bin = i % 32;
      const amp = (this.freqData[bin] / 255) || (0.25 + 0.25 * Math.sin(beatPos * 3 + i));
      const r = baseR + amp * 48;
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private drawMidnightGroove(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    beatPos: number,
    pulse: number
  ): void {
    const bg = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, Math.max(w, h) * 0.7);
    bg.addColorStop(0, '#271247');
    bg.addColorStop(0.55, '#0f0c24');
    bg.addColorStop(1, '#05060f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;

    // 巨大霓虹黑膠唱片光輪
    const discR = Math.min(w, h) * (0.26 + pulse * 0.025);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(beatPos * 0.65);

    ctx.beginPath();
    ctx.arc(0, 0, discR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(192, 132, 252, ${0.65 + pulse * 0.35})`;
    ctx.stroke();

    for (let r = 0.4; r <= 0.88; r += 0.12) {
      ctx.beginPath();
      ctx.arc(0, 0, discR * r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 唱片標籤
    ctx.beginPath();
    ctx.arc(0, 0, discR * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#a855f7';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -discR * 0.9);
    ctx.lineTo(0, -discR * 0.34);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    // 律動正弦波形絲帶
    for (let wave = 0; wave < 3; wave++) {
      ctx.beginPath();
      ctx.strokeStyle =
        wave === 0
          ? 'rgba(56, 189, 248, 0.65)'
          : wave === 1
          ? 'rgba(232, 121, 249, 0.55)'
          : 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = 2.4;
      for (let x = 0; x <= w; x += 12) {
        const norm = x / w;
        const y =
          cy +
          Math.sin(norm * Math.PI * (3 + wave) + beatPos * (1.8 + wave * 0.4)) *
            (28 + pulse * 55) +
          (wave - 1) * 32;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
}

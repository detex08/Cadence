(() => {
  'use strict';

  const DEFAULT_COLORS = {
    mesh1: '#38efd2',
    mesh2: '#9d6bff',
    mesh3: '#3b82f6',
    mesh4: '#ec4899',
    accent: '#4df0c9',
    accentRgb: '77, 240, 201',
    bgBase: '#0b0c12',
  };

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;

    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h * 360, s, l];
  }

  function hslToRgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, h) * 255),
      Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    ];
  }

  function toHex(rgb) {
    return (
      '#' +
      rgb
        .map((n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function hueDist(h1, h2) {
    const d = Math.abs(h1 - h2);
    return Math.min(d, 360 - d);
  }

  /**
   * Sample 4 distinct dominant/vibrant colors from album art onto an offscreen canvas.
   */
  async function extractColors(imageSrc) {
    if (!imageSrc) return { ...DEFAULT_COLORS };

    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.crossOrigin = 'anonymous';
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = imageSrc;
      });

      const size = 48;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, size, size);

      const { data } = ctx.getImageData(0, 0, size, size);
      const buckets = new Map();

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const qr = Math.round(r / 24) * 24;
        const qg = Math.round(g / 24) * 24;
        const qb = Math.round(b / 24) * 24;
        const key = `${qr},${qg},${qb}`;
        const entry = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 };
        entry.r += r;
        entry.g += g;
        entry.b += b;
        entry.count += 1;
        buckets.set(key, entry);
      }

      if (buckets.size === 0) return { ...DEFAULT_COLORS };

      const scored = Array.from(buckets.values()).map((c) => {
        const r = Math.round(c.r / c.count);
        const g = Math.round(c.g / c.count);
        const b = Math.round(c.b / c.count);
        const [h, s, l] = rgbToHsl(r, g, b);
        const midWeight = Math.max(0.15, 1 - Math.abs(l - 0.52) * 1.4);
        const score = (s * 1.9 + 0.14) * midWeight * Math.log2(c.count + 2);
        return { r, g, b, h, s, l, count: c.count, score };
      });

      scored.sort((a, b) => b.score - a.score);

      // Pick 4 well-separated vibrant colors
      const chosen = [scored[0]];
      for (const cand of scored.slice(1)) {
        if (chosen.length >= 4) break;
        const distinct = chosen.every((c) => hueDist(c.h, cand.h) > 28);
        if (distinct && cand.l > 0.14 && cand.l < 0.88) {
          chosen.push(cand);
        }
      }

      // Fill remaining slots with harmonious hue rotations if cover is monochrome
      while (chosen.length < 4) {
        const base = chosen[0];
        const shift = chosen.length * 42;
        const rgb = hslToRgb(
          base.h + shift,
          Math.max(0.45, base.s),
          Math.max(0.42, Math.min(0.66, base.l || 0.5))
        );
        const [h, s, l] = rgbToHsl(...rgb);
        chosen.push({ r: rgb[0], g: rgb[1], b: rgb[2], h, s, l });
      }

      const boost = (c) =>
        hslToRgb(
          c.h,
          Math.max(0.5, Math.min(0.92, c.s * 1.15)),
          Math.max(0.42, Math.min(0.68, c.l))
        );

      const m1 = boost(chosen[0]);
      const m2 = boost(chosen[1]);
      const m3 = boost(chosen[2]);
      const m4 = boost(chosen[3]);

      const dominant = [...scored].sort((a, b) => b.count - a.count)[0];
      const bgBase = toHex(hslToRgb(dominant.h, Math.min(0.5, dominant.s * 0.6), 0.06));

      return {
        mesh1: toHex(m1),
        mesh2: toHex(m2),
        mesh3: toHex(m3),
        mesh4: toHex(m4),
        accent: toHex(m1),
        accentRgb: m1.join(', '),
        bgBase,
      };
    } catch {
      return { ...DEFAULT_COLORS };
    }
  }

  window.CadenceColorExtractor = {
    DEFAULT_COLORS,
    extractColors,
  };
})();

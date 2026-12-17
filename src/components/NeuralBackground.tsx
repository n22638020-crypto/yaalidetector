import React, { useEffect, useRef } from 'react';

interface StarNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  colorIndex: number;
}

export const NeuralBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastDraw = 0;
    let nodes: StarNode[] = [];

    const palette = ['#00E5FF', '#38BDF8', '#22D3EE', '#7CE7FF'];

    const buildNodes = (w: number, h: number): StarNode[] => {
      const count = Math.min(44, Math.max(26, Math.round((w * h) / 36000)));
      return Array.from({ length: count }, (_, idx) => {
        const biasedLeft = idx % 5 === 0;
        const biasedRight = idx % 6 === 1;
        const x = biasedLeft
          ? Math.random() * w * 0.28
          : biasedRight
          ? w * (0.68 + Math.random() * 0.32)
          : Math.random() * w;
        const y =
          biasedLeft || biasedRight
            ? h * (0.45 + Math.random() * 0.55)
            : Math.random() * h;

        return {
          x,
          y,
          vx: (Math.random() - 0.5) * 0.32,
          vy: (Math.random() - 0.5) * 0.26,
          r: 0.9 + Math.random() * 1.5,
          phase: Math.random() * Math.PI * 2,
          colorIndex: idx % palette.length,
        };
      });
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = buildNodes(width, height);
    };

    const drawWaveRibbon = (
      t: number,
      originX: number,
      originY: number,
      spanX: number,
      direction: 1 | -1,
      strandCount: number
    ) => {
      const beadCoords: Array<{ x: number; y: number }> = [];

      for (let s = 0; s < strandCount; s++) {
        const strandOffset = s * 10;
        const alpha = 0.07 + (s / strandCount) * 0.14;
        ctx.beginPath();
        const steps = 30;
        for (let i = 0; i <= steps; i++) {
          const p = i / steps;
          const x = originX + direction * p * spanX;
          const wave1 = Math.sin(p * 4.4 + t * 0.75 + s * 0.32) * (24 + s * 2.1);
          const wave2 = Math.cos(p * 2.8 - t * 0.52 + s * 0.22) * 14;
          const y = originY + p * -115 + wave1 + wave2 + strandOffset * 0.45;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle =
          s % 3 === 0
            ? `rgba(0, 229, 255, ${alpha})`
            : `rgba(56, 189, 248, ${alpha * 0.85})`;
        ctx.lineWidth = s % 4 === 0 ? 1.15 : 0.75;
        ctx.stroke();

        if (s % 2 === 0) {
          for (let b = 0; b < 4; b++) {
            const p = ((b / 4) + t * 0.045 + s * 0.07) % 1;
            const x = originX + direction * p * spanX;
            const wave1 = Math.sin(p * 4.4 + t * 0.75 + s * 0.32) * (24 + s * 2.1);
            const wave2 = Math.cos(p * 2.8 - t * 0.52 + s * 0.22) * 14;
            const y = originY + p * -115 + wave1 + wave2 + strandOffset * 0.45;
            beadCoords.push({ x, y });
          }
        }
      }

      // Single batched draw for all luminous particle beads on this wave ribbon
      ctx.beginPath();
      for (let i = 0; i < beadCoords.length; i++) {
        const { x, y } = beadCoords[i];
        ctx.moveTo(x + 1.6, y);
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(92, 249, 255, 0.72)';
      ctx.fill();
    };

    const drawFrame = (now: number) => {
      const t = now * 0.001;
      ctx.clearRect(0, 0, width, height);

      // Left & Right bioluminescent neural wave ribbons matching Figma
      drawWaveRibbon(t, -20, height - 35, Math.min(560, width * 0.45), 1, 8);
      drawWaveRibbon(t + 1.6, width + 20, height - 40, Math.min(580, width * 0.46), -1, 8);

      // Update positions & batch-draw stars by palette color
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!prefersReducedMotion) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < -10) n.x = width + 10;
          if (n.x > width + 10) n.x = -10;
          if (n.y < -10) n.y = height + 10;
          if (n.y > height + 10) n.y = -10;
        }
      }

      for (let c = 0; c < palette.length; c++) {
        ctx.beginPath();
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.colorIndex !== c) continue;
          ctx.moveTo(n.x + n.r, n.y);
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        }
        ctx.fillStyle = palette[c];
        ctx.globalAlpha = 0.58 + 0.16 * Math.sin(t * 1.3 + c);
        ctx.fill();
      }

      // Batch nearby synaptic connections into a single path stroke
      const maxDistSq = 125 * 125;
      ctx.beginPath();
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          if (dx * dx + dy * dy < maxDistSq) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
      }
      ctx.globalAlpha = 0.14;
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = '#22D3EE';
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      if (now - lastDraw >= 50) {
        lastDraw = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    resize();
    if (prefersReducedMotion) {
      drawFrame(0);
    } else {
      drawFrame(performance.now());
      rafId = window.requestAnimationFrame(tick);
    }

    const handleVisibility = () => {
      if (prefersReducedMotion) return;
      if (document.hidden) {
        window.cancelAnimationFrame(rafId);
      } else {
        window.cancelAnimationFrame(rafId);
        lastDraw = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      aria-hidden="true"
    >
      {/* Deep navy radial ambient glows */}
      <div
        className="absolute -top-40 left-1/4 w-[760px] h-[560px] rounded-full opacity-35"
        style={{
          background:
            'radial-gradient(circle, rgba(0, 194, 255, 0.22) 0%, rgba(4, 18, 42, 0) 70%)',
        }}
      />
      <div
        className="absolute bottom-[-120px] -left-24 w-[620px] h-[480px] rounded-full opacity-40"
        style={{
          background:
            'radial-gradient(circle, rgba(6, 229, 255, 0.26) 0%, rgba(2, 8, 19, 0) 70%)',
        }}
      />
      <div
        className="absolute bottom-[-110px] -right-24 w-[640px] h-[480px] rounded-full opacity-35"
        style={{
          background:
            'radial-gradient(circle, rgba(14, 165, 233, 0.22) 0%, rgba(2, 8, 19, 0) 70%)',
        }}
      />

      {/* Animated Neural Particle Wave & Constellation Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full"
        style={{ transform: 'translateZ(0)' }}
      />

      {/* Top-right Figma circuit trace & translucent geometric pixel blocks */}
      <svg
        className="absolute top-0 right-0 w-[520px] h-[170px] opacity-70 hidden md:block"
        viewBox="0 0 520 170"
        fill="none"
      >
        <path
          d="M40 118 L345 118 L382 80 L520 80"
          stroke="rgba(34, 211, 238, 0.32)"
          strokeWidth="1.2"
        />
        <path
          d="M40 118 L345 118 L382 80 L520 80"
          stroke="#00E5FF"
          strokeWidth="1.5"
          strokeDasharray="48 480"
          className="animate-tl-circuit"
        />
        <circle cx="382" cy="80" r="3" fill="#00E5FF" />
        <circle
          cx="382"
          cy="80"
          r="7"
          stroke="#00E5FF"
          strokeOpacity="0.45"
          className="animate-tl-pulse-node"
        />
        <rect x="462" y="24" width="14" height="14" rx="2" fill="rgba(14, 165, 233, 0.14)" />
        <rect x="438" y="132" width="16" height="16" rx="2" fill="rgba(0, 229, 255, 0.1)" />
      </svg>
    </div>
  );
};

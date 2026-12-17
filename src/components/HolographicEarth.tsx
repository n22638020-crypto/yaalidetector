import React, { useEffect, useMemo, useRef } from 'react';
import {
  GLOBAL_VERIFICATION_HUBS,
  NETWORK_ARCS,
  generateEarthNodes,
  projectSpherePoint,
} from '../utils/earthMath';

interface HolographicEarthProps {
  className?: string;
}

export const HolographicEarth: React.FC<HolographicEarthProps> = ({
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const surfaceNodes = useMemo(() => generateEarthNodes(820), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = 300;
    const height = 270;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width / 2;
    const cy = height / 2;
    const radius = 84;
    const tiltXRad = 0.31; // ~18 deg forward tilt matching Figma Earth perspective

    const outerGlow = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, 132);
    outerGlow.addColorStop(0, 'rgba(0, 229, 255, 0.20)');
    outerGlow.addColorStop(0.58, 'rgba(14, 165, 233, 0.16)');
    outerGlow.addColorStop(0.82, 'rgba(2, 132, 199, 0.06)');
    outerGlow.addColorStop(1, 'rgba(2, 8, 19, 0)');

    const sphereGrad = ctx.createRadialGradient(
      cx - radius * 0.28,
      cy - radius * 0.28,
      radius * 0.1,
      cx,
      cy,
      radius
    );
    sphereGrad.addColorStop(0, 'rgba(8, 52, 108, 0.52)');
    sphereGrad.addColorStop(0.68, 'rgba(4, 24, 58, 0.68)');
    sphereGrad.addColorStop(0.92, 'rgba(0, 186, 255, 0.34)');
    sphereGrad.addColorStop(1, 'rgba(92, 249, 255, 0.55)');

    let rafId = 0;
    let lastDraw = 0;

    const drawOrbitRing = (
      rotAngle: number,
      rx: number,
      ry: number,
      tiltDeg: number,
      frontHalf: boolean,
      packetCount: number,
      t: number,
      speed: number
    ) => {
      const tilt = (tiltDeg * Math.PI) / 180;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      ctx.save();
      ctx.beginPath();
      const startAngle = frontHalf ? 0 : Math.PI;
      const endAngle = frontHalf ? Math.PI : Math.PI * 2;
      const steps = 36;
      for (let i = 0; i <= steps; i++) {
        const a = startAngle + ((endAngle - startAngle) * i) / steps;
        const px = Math.cos(a) * rx;
        const py = Math.sin(a) * ry;
        const x = cx + px * cosT - py * sinT;
        const y = cy + px * sinT + py * cosT;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = frontHalf
        ? 'rgba(0, 229, 255, 0.52)'
        : 'rgba(56, 189, 248, 0.18)';
      ctx.lineWidth = frontHalf ? 1.15 : 0.85;
      ctx.stroke();

      // Orbiting data packets along ring
      for (let p = 0; p < packetCount; p++) {
        const a = (rotAngle * speed + (p * Math.PI * 2) / packetCount) % (Math.PI * 2);
        const isFront = Math.sin(a) >= 0;
        if (isFront !== frontHalf) continue;
        const px = Math.cos(a) * rx;
        const py = Math.sin(a) * ry;
        const x = cx + px * cosT - py * sinT;
        const y = cy + px * sinT + py * cosT;

        const glow = 0.55 + 0.35 * Math.sin(t * 2.5 + p);
        ctx.beginPath();
        ctx.arc(x, y, frontHalf ? 4.2 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(0, 229, 255, ${frontHalf ? 0.25 : 0.1})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, frontHalf ? 2.1 : 1.4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(186, 252, 255, ${frontHalf ? glow : 0.35})`;
        ctx.fill();
      }
      ctx.restore();
    };

    const drawGraticule = (rotLon: number) => {
      const latitudes = [-50, -25, 0, 25, 50];
      const longitudes = [0, 45, 90, 135, 180, 225, 270, 315];

      ctx.beginPath();
      for (const lat of latitudes) {
        const step = 10;
        let started = false;
        for (let lon = -180; lon <= 180; lon += step) {
          const pt = projectSpherePoint(lat, lon, rotLon, tiltXRad, radius, cx, cy);
          if (pt.z3d > -radius * 0.05) {
            if (!started) {
              ctx.moveTo(pt.sx, pt.sy);
              started = true;
            } else {
              ctx.lineTo(pt.sx, pt.sy);
            }
          } else {
            started = false;
          }
        }
      }

      for (const lon of longitudes) {
        const step = 10;
        let started = false;
        for (let lat = -80; lat <= 80; lat += step) {
          const pt = projectSpherePoint(lat, lon, rotLon, tiltXRad, radius, cx, cy);
          if (pt.z3d > -radius * 0.05) {
            if (!started) {
              ctx.moveTo(pt.sx, pt.sy);
              started = true;
            } else {
              ctx.lineTo(pt.sx, pt.sy);
            }
          } else {
            started = false;
          }
        }
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 0.65;
      ctx.stroke();
    };

    const drawFrame = (now: number) => {
      const t = now * 0.001;
      const rotLon = prefersReducedMotion ? -0.65 : t * 0.24 - 0.65;

      ctx.clearRect(0, 0, width, height);

      // 1. Wide atmospheric cyan-blue glow aura fading cleanly into card background
      ctx.fillStyle = outerGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, 132, 0, Math.PI * 2);
      ctx.fill();

      // 2. Back halves of tilted 3D orbital rings (behind Earth sphere)
      drawOrbitRing(t, 118, 34, -22, false, 2, t, 0.55);
      drawOrbitRing(t + 1.4, 110, 28, 18, false, 2, t, -0.45);

      // 3. Translucent holographic Earth body + Fresnel rim halo
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(56, 232, 255, 0.58)';
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // 4. Subtle wireframe latitude/longitude arcs
      drawGraticule(rotLon);

      // 5. Project all surface dots & split into back vs front hemisphere batches
      const backOcean: Array<{ x: number; y: number }> = [];
      const frontOcean: Array<{ x: number; y: number }> = [];
      const backLand: Array<{ x: number; y: number }> = [];
      const frontLandBright: Array<{ x: number; y: number }> = [];
      const frontHubs: Array<{ x: number; y: number; phase: number }> = [];

      for (let i = 0; i < surfaceNodes.length; i++) {
        const node = surfaceNodes[i];
        const pt = projectSpherePoint(
          node.lat,
          node.lon,
          rotLon,
          tiltXRad,
          radius - 1.5,
          cx,
          cy
        );

        if (pt.z3d < 0) {
          if (node.isLand) backLand.push({ x: pt.sx, y: pt.sy });
          else backOcean.push({ x: pt.sx, y: pt.sy });
        } else {
          if (node.isLand) {
            frontLandBright.push({ x: pt.sx, y: pt.sy });
            if (node.isHub) {
              frontHubs.push({ x: pt.sx, y: pt.sy, phase: node.phase });
            }
          } else {
            frontOcean.push({ x: pt.sx, y: pt.sy });
          }
        }
      }

      // Draw back ocean & back land (dim translucent depth)
      ctx.beginPath();
      for (const p of backOcean) {
        ctx.moveTo(p.x + 0.8, p.y);
        ctx.arc(p.x, p.y, 0.8, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
      ctx.fill();

      ctx.beginPath();
      for (const p of backLand) {
        ctx.moveTo(p.x + 1.0, p.y);
        ctx.arc(p.x, p.y, 1.0, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.fill();

      // Draw front ocean lattice
      ctx.beginPath();
      for (const p of frontOcean) {
        ctx.moveTo(p.x + 0.9, p.y);
        ctx.arc(p.x, p.y, 0.9, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(124, 231, 255, 0.24)';
      ctx.fill();

      // Subtle constellation mesh connecting nearby front continent hubs
      ctx.beginPath();
      for (let i = 0; i < frontHubs.length; i++) {
        for (let j = i + 1; j < frontHubs.length; j++) {
          const dx = frontHubs[i].x - frontHubs[j].x;
          const dy = frontHubs[i].y - frontHubs[j].y;
          if (dx * dx + dy * dy < 38 * 38) {
            ctx.moveTo(frontHubs[i].x, frontHubs[i].y);
            ctx.lineTo(frontHubs[j].x, frontHubs[j].y);
          }
        }
      }
      ctx.strokeStyle = 'rgba(92, 249, 255, 0.24)';
      ctx.lineWidth = 0.65;
      ctx.stroke();

      // Draw glowing front continent dots
      ctx.beginPath();
      for (const p of frontLandBright) {
        ctx.moveTo(p.x + 1.45, p.y);
        ctx.arc(p.x, p.y, 1.45, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(110, 250, 255, 0.92)';
      ctx.fill();

      // Bright pulsing hub highlights on continents
      ctx.beginPath();
      for (const h of frontHubs) {
        ctx.moveTo(h.x + 2.2, h.y);
        ctx.arc(h.x, h.y, 2.2, 0, Math.PI * 2);
      }
      ctx.fillStyle = 'rgba(224, 252, 255, 0.92)';
      ctx.fill();

      // 6. Elevated great-circle verification data arcs across the rotating globe
      for (let aIdx = 0; aIdx < NETWORK_ARCS.length; aIdx++) {
        const [fromIdx, toIdx] = NETWORK_ARCS[aIdx];
        const from = GLOBAL_VERIFICATION_HUBS[fromIdx];
        const to = GLOBAL_VERIFICATION_HUBS[toIdx];

        const pA = projectSpherePoint(from.lat, from.lon, rotLon, tiltXRad, radius, cx, cy);
        const pB = projectSpherePoint(to.lat, to.lon, rotLon, tiltXRad, radius, cx, cy);
        if (pA.z3d < -10 && pB.z3d < -10) continue;

        const midLat = (from.lat + to.lat) * 0.5;
        let dLon = to.lon - from.lon;
        if (dLon > 180) dLon -= 360;
        if (dLon < -180) dLon += 360;
        const midLon = from.lon + dLon * 0.5;
        const pMid = projectSpherePoint(
          midLat,
          midLon,
          rotLon,
          tiltXRad,
          radius,
          cx,
          cy,
          1.18
        );

        const arcAlpha = Math.max(0.15, Math.min(0.68, (pA.frontFactor + pB.frontFactor) * 0.55));
        ctx.beginPath();
        ctx.moveTo(pA.sx, pA.sy);
        ctx.quadraticCurveTo(pMid.sx, pMid.sy, pB.sx, pB.sy);
        ctx.strokeStyle = `rgba(0, 229, 255, ${arcAlpha})`;
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Moving verification signal dot along arc
        const u = prefersReducedMotion ? 0.5 : ((t * 0.42 + aIdx * 0.27) % 1);
        const inv = 1 - u;
        const pulseX = inv * inv * pA.sx + 2 * inv * u * pMid.sx + u * u * pB.sx;
        const pulseY = inv * inv * pA.sy + 2 * inv * u * pMid.sy + u * u * pB.sy;
        if (pMid.z3d > -15) {
          ctx.beginPath();
          ctx.arc(pulseX, pulseY, 2.0, 0, Math.PI * 2);
          ctx.fillStyle = '#E0FCFF';
          ctx.fill();
        }
      }

      // 7. Front halves of tilted 3D orbital rings (in front of Earth sphere)
      drawOrbitRing(t, 118, 34, -22, true, 2, t, 0.55);
      drawOrbitRing(t + 1.4, 110, 28, 18, true, 2, t, -0.45);
    };

    const tick = (now: number) => {
      if (now - lastDraw >= 40) {
        lastDraw = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(tick);
    };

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

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [surfaceNodes]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="holographic-earth"
      aria-label="Animated holographic Earth media verification network"
      role="img"
      className={`pointer-events-none select-none w-full h-full ${className}`}
      style={{ transform: 'translateZ(0)' }}
    />
  );
};

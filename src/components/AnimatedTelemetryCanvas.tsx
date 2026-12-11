import React, { useEffect, useRef } from 'react';

interface AnimatedTelemetryCanvasProps {
  className?: string;
  density?: 'hero' | 'compact';
  interactive?: boolean;
}

interface TelemetryParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
  hue: 'cyan' | 'blue' | 'white';
}

interface SignalPulse {
  x: number;
  y: number;
  horizontal: boolean;
  dir: 1 | -1;
  speed: number;
  length: number;
  alpha: number;
  color: string;
}

export const AnimatedTelemetryCanvas: React.FC<AnimatedTelemetryCanvasProps> = ({
  className = '',
  density = 'hero',
  interactive = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let isVisible = true;
    const pointer = { x: -9999, y: -9999, active: false };

    const isMobile = window.innerWidth < 768;
    const particleCount =
      density === 'hero' ? (isMobile ? 40 : 68) : isMobile ? 22 : 36;
    const pulseCount = density === 'hero' ? (isMobile ? 10 : 16) : 8;
    const linkDistance = density === 'hero' ? (isMobile ? 92 : 120) : 90;

    const particles: TelemetryParticle[] = [];
    const pulses: SignalPulse[] = [];

    const createParticle = (w: number, h: number): TelemetryParticle => {
      const rPick = Math.random();
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.38,
        vy: (Math.random() - 0.5) * 0.34,
        radius: 0.9 + Math.random() * 1.7,
        alpha: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        hue: rPick < 0.48 ? 'cyan' : rPick < 0.85 ? 'blue' : 'white',
      };
    };

    const createPulse = (w: number, h: number): SignalPulse => {
      const horizontal = Math.random() > 0.35;
      const gridStep = 56;
      return {
        x: horizontal
          ? Math.random() * w
          : Math.round((Math.random() * w) / gridStep) * gridStep,
        y: horizontal
          ? Math.round((Math.random() * h) / gridStep) * gridStep
          : Math.random() * h,
        horizontal,
        dir: Math.random() > 0.5 ? 1 : -1,
        speed: 1.3 + Math.random() * 2.1,
        length: 36 + Math.random() * 68,
        alpha: 0.22 + Math.random() * 0.38,
        color: Math.random() > 0.45 ? '0, 200, 255' : '22, 119, 255',
      };
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (particles.length === 0) {
        for (let i = 0; i < particleCount; i++) {
          particles.push(createParticle(width, height));
        }
        for (let i = 0; i < pulseCount; i++) {
          pulses.push(createPulse(width, height));
        }
      }
    };

    resize();

    const ensureLoopRunning = () => {
      if (!animId && isVisible && !document.hidden) {
        animId = window.requestAnimationFrame(tick);
      }
    };

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = Boolean(entries[0]?.isIntersecting);
              if (isVisible) {
                ensureLoopRunning();
              } else if (animId) {
                window.cancelAnimationFrame(animId);
                animId = 0;
              }
            },
            { threshold: 0.01 }
          )
        : null;
    io?.observe(canvas);

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animId) {
          window.cancelAnimationFrame(animId);
          animId = 0;
        }
      } else {
        ensureLoopRunning();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactive) return;
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        pointer.x = e.clientX - rect.left;
        pointer.y = e.clientY - rect.top;
        pointer.active = true;
      } else {
        pointer.active = false;
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    if (interactive) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerleave', handlePointerLeave);
    }

    let time = 0;

    const tick = () => {
      animId = 0;
      if (!isVisible || document.hidden || width <= 0 || height <= 0) return;
      animId = window.requestAnimationFrame(tick);

      time += 0.016;
      ctx.clearRect(0, 0, width, height);

      // 1. Orthogonal PCB Trace Signal Packets
      for (let i = 0; i < pulses.length; i++) {
        const p = pulses[i];
        if (p.horizontal) {
          p.x += p.speed * p.dir;
          if (p.x > width + p.length) p.x = -p.length;
          if (p.x < -p.length) p.x = width + p.length;

          const grad = ctx.createLinearGradient(
            p.x,
            p.y,
            p.x - p.length * p.dir,
            p.y
          );
          grad.addColorStop(0, `rgba(${p.color}, ${p.alpha})`);
          grad.addColorStop(1, `rgba(${p.color}, 0)`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.length * p.dir, p.y);
          ctx.stroke();

          ctx.fillStyle = `rgba(${p.color}, ${Math.min(0.9, p.alpha + 0.35)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          p.y += p.speed * p.dir;
          if (p.y > height + p.length) p.y = -p.length;
          if (p.y < -p.length) p.y = height + p.length;

          const grad = ctx.createLinearGradient(
            p.x,
            p.y,
            p.x,
            p.y - p.length * p.dir
          );
          grad.addColorStop(0, `rgba(${p.color}, ${p.alpha})`);
          grad.addColorStop(1, `rgba(${p.color}, 0)`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x, p.y - p.length * p.dir);
          ctx.stroke();

          ctx.fillStyle = `rgba(${p.color}, ${Math.min(0.9, p.alpha + 0.35)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Constellation Nodes & Pointer Magnetic Field
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        pt.x += pt.vx;
        pt.y += pt.vy;

        if (pt.x < 0) pt.x = width;
        else if (pt.x > width) pt.x = 0;
        if (pt.y < 0) pt.y = height;
        else if (pt.y > height) pt.y = 0;

        if (pointer.active) {
          const dx = pointer.x - pt.x;
          const dy = pointer.y - pt.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 20 && distSq < 22500) {
            const dist = Math.sqrt(distSq);
            const pull = ((150 - dist) / 150) * 0.015;
            pt.x += dx * pull;
            pt.y += dy * pull;
          }
        }

        const twinkle = 0.65 + 0.35 * Math.sin(time * 2.2 + pt.phase);
        const rgb =
          pt.hue === 'cyan'
            ? '0, 200, 255'
            : pt.hue === 'blue'
            ? '56, 152, 255'
            : '226, 238, 255';
        ctx.fillStyle = `rgba(${rgb}, ${(pt.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Mesh Links Between Nearby Nodes + Cursor Constellation
      ctx.lineWidth = 0.75;
      const linkDistSq = linkDistance * linkDistance;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < linkDistSq) {
            const opacity = (1 - Math.sqrt(dSq) / linkDistance) * 0.16;
            ctx.strokeStyle = `rgba(56, 189, 248, ${opacity.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        if (pointer.active) {
          const dx = pointer.x - a.x;
          const dy = pointer.y - a.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < 25600) {
            const opacity = (1 - Math.sqrt(dSq) / 160) * 0.32;
            ctx.strokeStyle = `rgba(0, 207, 255, ${opacity.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
        }
      }
    };

    ensureLoopRunning();

    return () => {
      if (animId) window.cancelAnimationFrame(animId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      ro?.disconnect();
      io?.disconnect();
      if (interactive) {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerleave', handlePointerLeave);
      }
    };
  }, [density, interactive]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
    />
  );
};

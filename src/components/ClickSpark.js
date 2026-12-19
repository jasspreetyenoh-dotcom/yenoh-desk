"use client";

import { useEffect, useRef } from "react";

// The little mustard crayon sparks that burst from every click, as on yenoh.in.
// One canvas over the page that ignores the mouse; it only draws while a burst is running.
// Off for people who ask their device for less motion.
export default function ClickSpark({ color = "#F6C000", size = 4.5, radius = 12, count = 6, duration = 380 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let sparks = [];
    let frame = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const draw = () => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      const now = performance.now();
      sparks = sparks.filter((p) => {
        const t = (now - p.at) / duration;
        if (t >= 1) return false;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.88;
        p.vy *= 0.88;
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = color;
        ctx.lineWidth = size * (1 - t);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 2.8, p.y - p.vy * 2.8);
        ctx.stroke();
        return true;
      });
      ctx.globalAlpha = 1;
      frame = sparks.length ? requestAnimationFrame(draw) : 0;
    };

    const onDown = (e) => {
      if (e.button !== 0 || e.target.closest?.("input, textarea, select, video")) return;
      const at = performance.now();
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const speed = (radius / 10) * (0.6 + Math.random() * 0.8) * 2.2;
        sparks.push({ x: e.clientX, y: e.clientY, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, at });
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointerdown", onDown, { passive: true });
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onDown);
      cancelAnimationFrame(frame);
    };
  }, [color, size, radius, count, duration]);

  return <canvas ref={canvasRef} className="spark-canvas" aria-hidden="true" />;
}

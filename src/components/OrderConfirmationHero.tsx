import React, { useMemo } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  PackageCheck,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { OrderReceipt } from '../types/store';

interface OrderSubmittingStageProps {
  pendingOrderId: string;
  stages: string[];
  activeStageIdx: number;
}

export const OrderSubmittingStage: React.FC<OrderSubmittingStageProps> = ({
  pendingOrderId,
  stages,
  activeStageIdx,
}) => {
  const progressRatio = Math.min(1, Math.max(0.2, (activeStageIdx + 1) / Math.max(1, stages.length)));

  return (
    <div className="animate-fade-in absolute inset-0 z-20 bg-[#050B18]/96 backdrop-blur-md text-white flex flex-col items-center justify-center p-6 text-center overflow-hidden">
      {/* Blueprint Grid & Moving Radar Scanline */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-lab-grid-dark opacity-70" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 h-24 bg-gradient-to-b from-transparent via-[#00CFFF]/14 to-transparent animate-scan-sweep"
      />

      <div className="relative z-10 w-full max-w-xs space-y-6">
        {/* Precision Telemetry Lock Reticle */}
        <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
          <span
            aria-hidden="true"
            className="animate-confirm-shockwave absolute inset-0 rounded-full border border-[#00CFFF]/60"
          />
          <span
            aria-hidden="true"
            className="animate-spin-slow absolute inset-0 rounded-full border-2 border-dashed border-[#38BDF8]/75"
          />
          <span
            aria-hidden="true"
            className="animate-spin-reverse-slow absolute inset-2.5 rounded-full border-2 border-[#2DD4BF]/70 border-t-transparent"
          />
          <div className="w-12 h-12 rounded-2xl bg-[#0B2350] border border-[#00CFFF]/45 shadow-[0_0_24px_rgba(0,207,255,0.35)] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6 text-[#00CFFF]" />
          </div>
        </div>

        <div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[#2DD4BF]">
            Encrypting &amp; Locking #{pendingOrderId}
          </p>
          <h3 className="font-hero text-xl font-extrabold text-white mt-1 tracking-tight">
            Verifying Hardware Dispatch
          </h3>
          <div className="mt-3 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full w-full origin-left rounded-full bg-gradient-to-r from-[#087BFF] via-[#00CFFF] to-[#2DD4BF] transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </div>
        </div>

        <div className="space-y-2.5 text-left bg-white/[0.05] border border-white/15 rounded-2xl p-4 shadow-inner">
          {stages.map((stageLabel, idx) => {
            const done = idx < activeStageIdx;
            const current = idx === activeStageIdx;
            return (
              <div
                key={stageLabel}
                className={`flex items-center gap-3 text-xs transition-all duration-300 ${
                  done || current ? 'opacity-100 translate-x-0' : 'opacity-40 translate-x-1'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                    done
                      ? 'bg-[#0F766E] border-[#2DD4BF] text-white'
                      : current
                      ? 'bg-[#0866F5] border-[#00CFFF] text-white shadow-[0_0_12px_rgba(0,207,255,0.6)]'
                      : 'bg-white/10 border-white/20 text-slate-400'
                  }`}
                >
                  {done ? (
                    <Check className="w-3 h-3 animate-icon-pop" strokeWidth={2.5} />
                  ) : (
                    <Cpu className={`w-2.5 h-2.5 ${current ? 'animate-spin' : ''}`} />
                  )}
                </span>
                <span className={current ? 'font-bold text-white' : done ? 'text-[#2DD4BF] font-medium' : 'text-slate-300'}>
                  {stageLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface OrderConfirmedHeroProps {
  receipt: OrderReceipt;
  copiedId: boolean;
  onCopyOrderId: (id: string) => void;
}

interface BurstSpec {
  id: number;
  tx: string;
  ty: string;
  rot: string;
  delay: string;
  color: string;
  shape: 'dot' | 'diamond' | 'bar';
}

const BURST_PARTICLES: BurstSpec[] = [
  { id: 1, tx: '-74px', ty: '-48px', rot: '-35deg', delay: '0.16s', color: '#00CFFF', shape: 'diamond' },
  { id: 2, tx: '76px', ty: '-52px', rot: '42deg', delay: '0.18s', color: '#2DD4BF', shape: 'diamond' },
  { id: 3, tx: '-88px', ty: '8px', rot: '-70deg', delay: '0.20s', color: '#38BDF8', shape: 'bar' },
  { id: 4, tx: '90px', ty: '12px', rot: '68deg', delay: '0.22s', color: '#FBBF24', shape: 'bar' },
  { id: 5, tx: '-56px', ty: '-76px', rot: '18deg', delay: '0.14s', color: '#60A5FA', shape: 'dot' },
  { id: 6, tx: '54px', ty: '-74px', rot: '-24deg', delay: '0.17s', color: '#34D399', shape: 'dot' },
  { id: 7, tx: '-64px', ty: '56px', rot: '50deg', delay: '0.24s', color: '#00CFFF', shape: 'diamond' },
  { id: 8, tx: '66px', ty: '54px', rot: '-46deg', delay: '0.25s', color: '#38BDF8', shape: 'diamond' },
  { id: 9, tx: '0px', ty: '-86px', rot: '0deg', delay: '0.12s', color: '#2DD4BF', shape: 'bar' },
  { id: 10, tx: '-32px', ty: '-64px', rot: '-18deg', delay: '0.26s', color: '#FDE047', shape: 'dot' },
  { id: 11, tx: '34px', ty: '-62px', rot: '22deg', delay: '0.27s', color: '#60A5FA', shape: 'dot' },
  { id: 12, tx: '-98px', ty: '-22px', rot: '-55deg', delay: '0.21s', color: '#2DD4BF', shape: 'dot' },
  { id: 13, tx: '98px', ty: '-20px', rot: '55deg', delay: '0.23s', color: '#00CFFF', shape: 'dot' },
  { id: 14, tx: '-40px', ty: '68px', rot: '35deg', delay: '0.28s', color: '#34D399', shape: 'bar' },
  { id: 15, tx: '42px', ty: '66px', rot: '-35deg', delay: '0.29s', color: '#FBBF24', shape: 'dot' },
  { id: 16, tx: '0px', ty: '74px', rot: '90deg', delay: '0.22s', color: '#38BDF8', shape: 'bar' },
];

export const OrderConfirmedHero: React.FC<OrderConfirmedHeroProps> = ({
  receipt,
  copiedId,
  onCopyOrderId,
}) => {
  const itemUnitsCount = useMemo(
    () => receipt.items.reduce((sum, item) => sum + item.quantity, 0),
    [receipt.items]
  );

  return (
    <div
      key={receipt.orderId}
      className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#050B18] via-[#071A3D] to-[#0B2A5B] text-white p-5 sm:p-6 border border-[#1E4484] shadow-[0_22px_50px_-18px_rgba(5,11,24,0.7)]"
    >
      {/* Blueprint Telemetry Backdrop + Keylight Aura + Sweeping Holographic Foil */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-lab-grid-dark opacity-65" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-56 rounded-full bg-[radial-gradient(circle,rgba(0,207,255,0.22)_0%,rgba(8,123,255,0.08)_45%,transparent_72%)] blur-xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-32 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-holo-sweep"
      />

      {/* Animated PCB Trace Accent */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 90"
        className="pointer-events-none absolute top-0 right-0 w-64 h-16 opacity-35"
        fill="none"
      >
        <path
          d="M420 18 H280 L256 42 H140 L118 64 H20"
          stroke="#00CFFF"
          strokeWidth="1.5"
          className="animate-circuit-flow"
        />
        <circle cx="140" cy="42" r="3" fill="#2DD4BF" className="animate-pcb-node" />
        <circle cx="280" cy="18" r="3" fill="#00CFFF" className="animate-pcb-node" />
      </svg>

      {/* Top Action Row: Order ID & Copy ID */}
      <div className="relative z-10 flex items-center justify-between gap-2 mb-4">
        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#2DD4BF] inline-flex items-center gap-1.5">
          <span>Order #{receipt.orderId}</span>
        </span>
        <button
          type="button"
          onClick={() => onCopyOrderId(receipt.orderId)}
          className="motion-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-semibold text-white transition-colors"
        >
          {copiedId ? (
            <Check className="w-3 h-3 text-[#2DD4BF] animate-icon-pop" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          <span>{copiedId ? 'Copied ID' : 'Copy ID'}</span>
        </button>
      </div>

      {/* Centerpiece Seal + Geometric Particle Burst */}
      <div className="relative z-10 flex flex-col items-center text-center pt-1 pb-2">
        <div className="relative w-24 h-24 flex items-center justify-center mb-3.5">
          {/* Expanding Shockwave Sonar Rings */}
          <span
            aria-hidden="true"
            className="animate-confirm-shockwave pointer-events-none absolute -inset-2 rounded-full border-2 border-[#2DD4BF]/70"
          />
          <span
            aria-hidden="true"
            className="animate-confirm-shockwave pointer-events-none absolute -inset-2 rounded-full border border-[#00CFFF]/60"
            style={{ animationDelay: '0.28s' }}
          />
          <span
            aria-hidden="true"
            className="animate-ring-expand pointer-events-none absolute inset-0 rounded-full border border-[#2DD4BF]/45"
          />

          {/* Outer Precision Rotating Calibration Reticle */}
          <span
            aria-hidden="true"
            className="animate-spin-slow pointer-events-none absolute -inset-1.5 rounded-full border border-dashed border-[#00CFFF]/45"
          />

          {/* Radial Geometric Particle Explosion */}
          {BURST_PARTICLES.map((p) => (
            <span
              key={p.id}
              aria-hidden="true"
              style={
                {
                  '--tx': p.tx,
                  '--ty': p.ty,
                  '--rot': p.rot,
                  animationDelay: p.delay,
                  backgroundColor: p.color,
                } as React.CSSProperties
              }
              className={`animate-confirm-burst pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${
                p.shape === 'bar'
                  ? 'w-3 h-1 rounded-full'
                  : p.shape === 'diamond'
                  ? 'w-2 h-2 rounded-[2px]'
                  : 'w-1.5 h-1.5 rounded-full'
              }`}
            />
          ))}

          {/* Glowing Seal Disc + Animated Stroke Draw SVG */}
          <div className="animate-confirm-seal-pop relative w-20 h-20 rounded-full bg-gradient-to-br from-[#0F766E]/40 via-[#087BFF]/30 to-[#0B2350] border border-[#2DD4BF]/55 shadow-[0_0_34px_rgba(45,212,191,0.35)] flex items-center justify-center">
            <svg viewBox="0 0 64 64" className="w-16 h-16" fill="none" aria-hidden="true">
              <circle
                cx="32"
                cy="32"
                r="26"
                stroke="#0F766E"
                strokeOpacity="0.4"
                strokeWidth="3"
              />
              <circle
                cx="32"
                cy="32"
                r="26"
                stroke="#2DD4BF"
                strokeWidth="3"
                strokeLinecap="round"
                className="animate-confirm-circle-draw"
              />
              <path
                d="M20.5 32.5L28.5 40.5L44 24.5"
                stroke="#FFFFFF"
                strokeWidth="3.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="animate-confirm-check-draw"
              />
            </svg>
          </div>
        </div>

        <h3 className="animate-confirm-text-rise font-hero text-xl sm:text-2xl font-extrabold text-white tracking-tight">
          Order Confirmed &amp; Queued
        </h3>
        <p
          className="animate-confirm-text-rise text-xs text-blue-100/90 mt-1 font-mono tabular-nums"
          style={{ animationDelay: '180ms' }}
        >
          ৳{receipt.total.toLocaleString('en-IN')} · {itemUnitsCount}{' '}
          {itemUnitsCount === 1 ? 'unit' : 'units'} · {receipt.paymentMethod} · {receipt.createdAt}
        </p>
      </div>

      {/* Connected Animated Dispatch Pipeline */}
      <div
        className="animate-confirm-text-rise relative z-10 mt-4 pt-4 border-t border-white/15"
        style={{ animationDelay: '260ms' }}
      >
        <div className="relative grid grid-cols-4 gap-2 text-center">
          {/* Flowing Circuit Rail Behind Stage Nodes */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-4 left-[12.5%] right-[12.5%] h-[2px] bg-white/15 overflow-hidden rounded-full"
          >
            <div className="h-full w-1/3 bg-gradient-to-r from-[#2DD4BF] via-[#00CFFF] to-transparent animate-dispatch-beam" />
          </div>

          {[
            { icon: ClipboardCheck, label: 'Placed', state: 'done' as const },
            { icon: PackageCheck, label: 'Lab QC', state: 'active' as const },
            { icon: Truck, label: 'Courier', state: 'next' as const },
            { icon: CheckCircle2, label: 'Delivered', state: 'next' as const },
          ].map((stage, idx) => {
            const Icon = stage.icon;
            return (
              <div
                key={stage.label}
                style={{ '--stagger-delay': `${280 + idx * 75}ms` } as React.CSSProperties}
                className="animate-stagger-up relative flex flex-col items-center gap-1.5"
              >
                <div
                  className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center border transition-all ${
                    stage.state === 'done'
                      ? 'bg-[#0F766E] border-[#2DD4BF] text-white shadow-[0_0_16px_rgba(45,212,191,0.45)]'
                      : stage.state === 'active'
                      ? 'bg-[#087BFF] border-[#00CFFF] text-white shadow-[0_0_16px_rgba(0,207,255,0.45)]'
                      : 'bg-[#0B2350] border-white/20 text-slate-400'
                  }`}
                >
                  {stage.state === 'active' && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full border border-[#00CFFF] animate-radar-ping"
                    />
                  )}
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      stage.state === 'done'
                        ? 'text-white'
                        : stage.state === 'active'
                        ? 'text-[#00CFFF]'
                        : 'text-slate-400'
                    }`}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] tracking-wide ${
                    stage.state === 'done'
                      ? 'text-[#2DD4BF] font-bold'
                      : stage.state === 'active'
                      ? 'text-white font-bold'
                      : 'text-slate-400'
                  }`}
                >
                  {stage.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

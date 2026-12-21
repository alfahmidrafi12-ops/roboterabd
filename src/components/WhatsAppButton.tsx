import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  PackageCheck,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { playTapSound } from '../lib/sound';

const WHATSAPP_PHONE = '8801624987366';
const WHATSAPP_DISPLAY = '+880 1624-987366';

export const WHATSAPP_URL = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(
  'Hello Robotera BD, I need support with robotics and electronics orders.'
)}`;

const QUICK_TOPICS = [
  {
    id: 'order',
    title: 'Order & Courier Status',
    subtitle: 'Track Steadfast / Pathao dispatch or edit order',
    icon: PackageCheck,
    text: 'Hello Robotera BD, I would like an update on my order and courier dispatch status.',
  },
  {
    id: 'tech',
    title: 'Kit & Component Advice',
    subtitle: 'Check compatibility for ESP32, LiPo, motors & sensors',
    icon: Cpu,
    text: 'Hello Robotera BD, I need engineering help picking compatible components for my project.',
  },
  {
    id: 'bulk',
    title: 'University Lab / Bulk Quote',
    subtitle: 'Wholesale pricing for clubs, labs & competitions',
    icon: Users,
    text: 'Hello Robotera BD, I would like a bulk / university robotics club quotation.',
  },
  {
    id: 'warranty',
    title: '7-Day Lab Warranty Help',
    subtitle: 'ESD test replacement or technical troubleshooting',
    icon: ShieldCheck,
    text: 'Hello Robotera BD, I need assistance with component testing or warranty support.',
  },
];

const WhatsAppGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12.03 2C6.51 2 2.02 6.48 2.02 12c0 1.76.46 3.48 1.34 5L2 22l5.13-1.34A9.96 9.96 0 0 0 12.03 22c5.52 0 10-4.48 10-10S17.55 2 12.03 2Zm5.82 14.18c-.25.7-1.44 1.34-2 1.42-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.02-1.3-4.99-4.35-5.14-4.55-.15-.2-1.23-1.64-1.23-3.13s.78-2.22 1.06-2.52c.28-.3.61-.38.81-.38.2 0 .41 0 .59.01.19.01.44-.07.69.53.25.6.86 2.09.94 2.24.08.15.13.33.02.53-.1.2-.15.33-.31.51-.15.18-.32.4-.46.54-.15.15-.31.32-.13.62.18.3.79 1.3 1.7 2.11 1.17 1.04 2.15 1.36 2.46 1.51.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.67-.15.28.1 1.75.83 2.05.98.3.15.5.22.58.35.08.13.08.73-.17 1.43Z" />
  </svg>
);

interface WhatsAppButtonProps {
  isOpen?: boolean;
  onToggle?: () => void;
  onClose?: () => void;
}

export const WhatsAppButton: React.FC<WhatsAppButtonProps> = ({
  isOpen: controlledOpen,
  onToggle,
  onClose,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const [customMessage, setCustomMessage] = useState('');
  const [copiedNumber, setCopiedNumber] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const closePanel = () => {
    if (onClose) {
      onClose();
    } else {
      setInternalOpen(false);
    }
  };

  const togglePanel = () => {
    if (onToggle) {
      onToggle();
    } else {
      setInternalOpen((prev) => !prev);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-whatsapp-trigger="true"]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) {
        if (onClose) {
          onClose();
        } else {
          setInternalOpen(false);
        }
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (onClose) {
          onClose();
        } else {
          setInternalOpen(false);
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const handleCopyPhone = () => {
    playTapSound();
    navigator.clipboard?.writeText(WHATSAPP_DISPLAY).catch(() => {});
    setCopiedNumber(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedNumber(false), 1800);
  };

  const handleSendCustom = (e: React.FormEvent) => {
    e.preventDefault();
    playTapSound();
    const text =
      customMessage.trim() ||
      'Hello Robotera BD, I need support with robotics and electronics orders.';
    const targetUrl = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(text)}`;
    const link = document.createElement('a');
    link.href = targetUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setCustomMessage('');
    closePanel();
  };

  return (
    <div
      ref={rootRef}
      className="fixed bottom-[calc(4.15rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 md:right-5 z-40 flex flex-col items-end gap-2 font-sans pointer-events-none"
    >
      {open && (
        <div
          role="dialog"
          aria-label="Robotera BD WhatsApp Support"
          className="pointer-events-auto animate-whatsapp-panel-in w-[min(calc(100vw-1.5rem),22.5rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl bg-white text-[#0F172A] border border-[#25D366]/35 shadow-[0_24px_56px_-12px_rgba(18,140,126,0.34)]"
        >
          {/* Authentic WhatsApp Green Header */}
          <div className="relative overflow-hidden px-4 py-3.5 bg-gradient-to-r from-[#00A884] via-[#128C7E] to-[#075E54] text-white flex items-center justify-between gap-3">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 -right-8 w-28 h-28 rounded-full bg-[#25D366]/25 blur-xl"
            />
            <div className="relative z-10 flex items-center gap-2.5 min-w-0">
              <span className="relative w-10 h-10 rounded-xl bg-[#25D366] border border-white/35 shadow-[0_6px_14px_-4px_rgba(37,211,102,0.65)] flex items-center justify-center text-white shrink-0">
                <WhatsAppGlyph className="w-5 h-5 animate-whatsapp-wiggle" />
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#EA580C] ring-2 ring-[#00A884]"
                />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white leading-tight truncate">
                  Robotera BD Support
                </p>
                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-emerald-50 font-mono tabular-nums">
                  <span className="truncate">{WHATSAPP_DISPLAY}</span>
                  <button
                    type="button"
                    onClick={handleCopyPhone}
                    aria-label="Copy WhatsApp support number"
                    className="motion-press inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[10px] font-sans font-semibold text-white transition-colors shrink-0"
                  >
                    {copiedNumber ? (
                      <>
                        <Check className="w-2.5 h-2.5 text-[#86EFAC] animate-icon-pop" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-2.5 h-2.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={closePanel}
              aria-label="Close WhatsApp support menu"
              className="motion-press relative z-10 p-2 rounded-xl text-white/85 hover:text-white bg-white/10 hover:bg-white/20 transition-all shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Support Hours Strip */}
          <div className="px-4 py-2 bg-[#ECFDF3] border-b border-[#25D366]/20 flex items-center justify-between text-[11px] text-[#075E54]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Clock className="w-3 h-3 text-[#1EBE57] shrink-0" />
              <span>Support Hours: 10 AM – 10 PM</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[#128C7E] font-semibold">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#25D366] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#25D366]" />
              </span>
              <span>Online</span>
            </span>
          </div>

          {/* Quick Inquiry Options + Custom Message Input */}
          <div className="p-3.5 space-y-2.5 bg-white">
            <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#475569]">
              Select a support topic
            </p>
            <div className="space-y-1.5">
              {QUICK_TOPICS.map((topic, idx) => {
                const Icon = topic.icon;
                const href = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(
                  topic.text
                )}`;
                return (
                  <a
                    key={topic.id}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      playTapSound();
                      closePanel();
                    }}
                    style={{ '--stagger-delay': `${idx * 40}ms` } as React.CSSProperties}
                    className="animate-form-stagger group flex items-center gap-3 p-2.5 rounded-xl bg-[#F8FAFC] hover:bg-[#ECFDF3] border border-slate-200/80 hover:border-[#25D366]/70 transition-all duration-200 hover:translate-x-0.5"
                  >
                    <span className="w-8 h-8 rounded-lg bg-white border border-emerald-200/80 group-hover:bg-[#25D366] group-hover:border-[#25D366] group-hover:text-white group-hover:scale-105 flex items-center justify-center text-[#128C7E] shrink-0 transition-all duration-200">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-semibold text-[#0F172A] group-hover:text-[#075E54] truncate">
                        {topic.title}
                      </span>
                      <span className="block text-[11px] text-[#475569] leading-snug line-clamp-1">
                        {topic.subtitle}
                      </span>
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#1EBE57] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                  </a>
                );
              })}
            </div>

            {/* Direct Message Input */}
            <form onSubmit={handleSendCustom} className="pt-1 flex items-center gap-1.5">
              <input
                type="text"
                maxLength={240}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Type your question or Order ID..."
                aria-label="Write a message for Robotera BD WhatsApp Support"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-base sm:text-xs text-[#0F172A] placeholder:text-slate-400 focus:bg-white focus:border-[#25D366] focus:outline-none transition-colors"
              />
              <button
                type="submit"
                aria-label="Send message on WhatsApp"
                className="motion-press h-10 px-3.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE57] text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 shadow-[0_6px_14px_-4px_rgba(37,211,102,0.5)] transition-all shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>

            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                playTapSound();
                closePanel();
              }}
              className="cta-sheen w-full h-10 rounded-xl bg-gradient-to-r from-[#25D366] via-[#20BD5A] to-[#128C7E] hover:brightness-105 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-all shadow-[0_8px_18px_-6px_rgba(37,211,102,0.55)]"
            >
              <WhatsAppGlyph className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">Start WhatsApp Chat</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>
      )}

      {/* Refined WhatsApp Support Floating Button (Desktop Only; Mobile uses Bottom Nav WhatsApp Tab) */}
      <div className="hidden md:flex relative items-center justify-center pointer-events-auto">
        {!open && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full md:rounded-2xl border border-[#25D366]/35 animate-whatsapp-halo"
          />
        )}

        <button
          type="button"
          onClick={() => {
            playTapSound();
            togglePanel();
          }}
          aria-expanded={open}
          aria-label="Open Robotera BD WhatsApp Support (+880 1624-987366)"
          className={`motion-press group relative overflow-hidden inline-flex items-center justify-center md:justify-start md:gap-2.5 w-11 h-11 md:w-auto md:h-12 md:pl-3 md:pr-4 rounded-full md:rounded-2xl bg-gradient-to-br from-[#25D366] via-[#20BD5A] to-[#128C7E] hover:brightness-105 md:hover:-translate-y-0.5 border border-white/30 md:border-[#4ADE80]/45 ring-1 ring-white/80 md:ring-0 text-white transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] focus-visible:ring-offset-2 ${
            !open ? 'animate-whatsapp-bob animate-whatsapp-glow' : 'shadow-[0_10px_22px_-6px_rgba(18,140,126,0.45)]'
          }`}
        >
          {/* Subtle Gloss Reflection */}
          {!open && (
            <span
              aria-hidden="true"
              className="animate-whatsapp-sheen pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/25 to-transparent"
            />
          )}

          {/* Mobile Compact Icon */}
          <span className="md:hidden relative z-10 flex items-center justify-center">
            {open ? (
              <X className="w-5 h-5 text-white animate-spring-pop" />
            ) : (
              <WhatsAppGlyph className="w-5 h-5 text-white animate-whatsapp-wiggle drop-shadow-[0_1px_2px_rgba(7,94,84,0.35)]" />
            )}
          </span>

          {/* Desktop Icon + Text + Chevron */}
          <span className="hidden md:flex relative z-10 w-7 h-7 rounded-xl bg-white/20 border border-white/35 items-center justify-center shrink-0">
            {open ? (
              <X className="w-4 h-4 text-white animate-spring-pop" />
            ) : (
              <WhatsAppGlyph className="w-4 h-4 text-white animate-whatsapp-wiggle transition-transform duration-200 group-hover:scale-110" />
            )}
          </span>

          <span className="hidden md:inline relative z-10 text-[13px] font-bold tracking-tight whitespace-nowrap drop-shadow-[0_1px_2px_rgba(7,94,84,0.28)]">
            WhatsApp Support
          </span>

          <ChevronUp
            className={`hidden md:block relative z-10 w-3.5 h-3.5 text-white/95 transition-transform duration-200 shrink-0 ${
              open ? 'rotate-180' : 'group-hover:-translate-y-0.5'
            }`}
          />
        </button>

        {/* Live Dark Orange Notification Dot */}
        {!open && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3 w-3"
          >
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F97316] opacity-85" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-[#C2410C] ring-2 ring-white shadow-xs" />
          </span>
        )}
      </div>
    </div>
  );
};

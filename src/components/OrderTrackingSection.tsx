import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  PackageCheck,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { subscribeOrderTracking } from '../lib/firebase';
import {
  buildOrderReceiptPdf,
  storedOrderToReceipt,
  triggerPdfDownload,
} from '../lib/receiptPdf';
import { playErrorSound, playSuccessSound, playTapSound } from '../lib/sound';
import { OrderStatus, OrderTrackingInfo, Product, StoredOrder } from '../types/store';

interface OrderTrackingSectionProps {
  recentOrderIds: string[];
  userOrders?: StoredOrder[];
  products?: Product[];
  isSignedIn?: boolean;
  autoTrackOrderId?: string | null;
  onBackToStore?: () => void;
}

const STEPS: {
  status: Exclude<OrderStatus, 'Cancelled'>;
  label: string;
  shortLabel: string;
  pct: number;
}[] = [
  {
    status: 'Pending',
    label: 'Placed',
    shortLabel: 'Placed',
    pct: 9,
  },
  {
    status: 'Confirmed',
    label: 'Confirmed',
    shortLabel: 'Confirmed',
    pct: 37,
  },
  {
    status: 'Shipped',
    label: 'Shipped',
    shortLabel: 'Shipped',
    pct: 69,
  },
  {
    status: 'Delivered',
    label: 'Delivered',
    shortLabel: 'Delivered',
    pct: 92,
  },
];

const STATUS_BADGE_STYLE: Record<OrderStatus, string> = {
  Pending: 'bg-amber-50 border-amber-200 text-amber-800',
  Confirmed: 'bg-blue-50 border-blue-200 text-[#0866F5]',
  Shipped: 'bg-teal-50 border-teal-200 text-[#0F766E]',
  Delivered: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  Cancelled: 'bg-red-50 border-red-200 text-red-700',
};

function parseTimestampDate(ts: unknown): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts === 'object') {
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate();
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000);
    }
  }
  return null;
}

function formatFirestoreTimestamp(ts: unknown): string {
  const date = parseTimestampDate(ts);
  if (!date) return 'Just now';
  return date.toLocaleString('en-BD', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatEstimatedEta(createdAt: unknown, district: string, status: OrderStatus): string {
  if (status === 'Delivered') return 'Delivered';
  if (status === 'Cancelled') return 'Cancelled';

  const base = parseTimestampDate(createdAt) ?? new Date();
  const isDhaka = district === 'Dhaka Metro';
  const minDays = 2;
  const maxDays = isDhaka ? 3 : 4;

  const etaStart = new Date(base.getTime() + minDays * 86400000);
  const etaEnd = new Date(base.getTime() + maxDays * 86400000);

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-BD', {
      month: 'short',
      day: 'numeric',
    });

  return `${fmt(etaStart)} – ${fmt(etaEnd)}`;
}

const DeliveryCarSvg: React.FC<{
  status: OrderStatus;
  moving: boolean;
}> = ({ status, moving }) => {
  const isShipped = status === 'Shipped';
  const isDelivered = status === 'Delivered';
  const isCancelled = status === 'Cancelled';

  const beaconColor = isCancelled
    ? '#F87171'
    : isDelivered
    ? '#34D399'
    : isShipped
    ? '#00C8FF'
    : '#38BDF8';

  return (
    <div className="relative select-none">
      {isShipped && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-6 top-1/2 -translate-y-1/2 flex flex-col gap-1"
        >
          <span className="animate-speed-streak block w-5 h-[2px] rounded-full bg-gradient-to-r from-transparent to-[#00C8FF]" />
          <span
            className="animate-speed-streak block w-4 h-[1.5px] rounded-full bg-gradient-to-r from-transparent to-[#38BDF8]"
            style={{ animationDelay: '0.25s' }}
          />
        </div>
      )}

      {(isShipped || status === 'Confirmed') && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[84%] bottom-2 w-12 h-6 bg-gradient-to-r from-[#FDE68A]/50 via-[#FEF3C7]/20 to-transparent blur-[2px] [clip-path:polygon(0_35%,100%_0%,100%_100%,0_75%)]"
        />
      )}

      <svg
        viewBox="0 0 96 46"
        className={`w-[74px] h-[36px] sm:w-[88px] sm:h-[42px] drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)] ${
          moving ? 'animate-car-drive' : ''
        }`}
        fill="none"
        aria-hidden="true"
      >
        <ellipse cx="47" cy="42" rx="36" ry="3" fill="rgba(0,0,0,0.45)" />
        <rect x="40" y="3" width="9" height="4" rx="2" fill={beaconColor} />
        {!isCancelled && (
          <circle cx="44.5" cy="5" r="5" fill={beaconColor} opacity="0.22" />
        )}

        <path
          d="M8 10C8 7.79086 9.79086 6 12 6H56C58.2091 6 60 7.79086 60 10V33H8V10Z"
          fill="#F8FAFC"
          stroke="#CBD5E1"
          strokeWidth="1.5"
        />
        <path d="M8 22H60V28H8V22Z" fill="#1677FF" />
        <path d="M8 20H60V21.5H8V20Z" fill="#00C8FF" />
        <rect x="14" y="10.5" width="22" height="6" rx="1.5" fill="#071A3D" />
        <circle cx="17.5" cy="13.5" r="1.4" fill="#00C8FF" />
        <rect x="21" y="12.6" width="12" height="1.8" rx="0.9" fill="#E2E8F0" />

        <path
          d="M59 13H72.5C75.5 13 78.2 14.7 79.6 17.3L84.4 25.5C85.1 26.7 85.5 28.1 85.5 29.5V33H59V13Z"
          fill="#0B224D"
          stroke="#38BDF8"
          strokeWidth="1.4"
        />
        <path
          d="M63 15.8H71.8C73.6 15.8 75.2 16.8 76.1 18.4L79.3 24H63V15.8Z"
          fill="#38BDF8"
          fillOpacity="0.82"
        />
        <path
          d="M64.5 17.2H68.5L65.5 22.8H64.5V17.2Z"
          fill="#FFFFFF"
          fillOpacity="0.45"
        />

        <rect x="6" y="31.5" width="81" height="4.5" rx="2.2" fill="#0F172A" />
        <rect x="6.5" y="27" width="2.8" height="4" rx="1" fill="#EF4444" />
        <rect
          x="83.5"
          y="27"
          width="3.2"
          height="3.8"
          rx="1.2"
          fill={isShipped || status === 'Confirmed' ? '#FDE68A' : '#94A3B8'}
        />

        <g transform="translate(24, 36)">
          <g className={moving ? 'animate-wheel-spin' : ''}>
            <circle cx="0" cy="0" r="6.8" fill="#0F172A" stroke="#475569" strokeWidth="1.5" />
            <circle cx="0" cy="0" r="3.4" fill="#E2E8F0" />
            <path d="M-2.5 0H2.5M0 -2.5V2.5" stroke="#071A3D" strokeWidth="1.3" strokeLinecap="round" />
          </g>
        </g>

        <g transform="translate(71, 36)">
          <g className={moving ? 'animate-wheel-spin' : ''}>
            <circle cx="0" cy="0" r="6.8" fill="#0F172A" stroke="#475569" strokeWidth="1.5" />
            <circle cx="0" cy="0" r="3.4" fill="#E2E8F0" />
            <path d="M-2.5 0H2.5M0 -2.5V2.5" stroke="#071A3D" strokeWidth="1.3" strokeLinecap="round" />
          </g>
        </g>
      </svg>
    </div>
  );
};

export const OrderTrackingSection: React.FC<OrderTrackingSectionProps> = ({
  recentOrderIds,
  userOrders = [],
  products = [],
  isSignedIn = false,
  autoTrackOrderId,
  onBackToStore,
}) => {
  const [queryId, setQueryId] = useState('');
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [trackingResult, setTrackingResult] = useState<OrderTrackingInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [carDisplayPct, setCarDisplayPct] = useState(9);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const prevSnapshotRef = useRef<{ status?: OrderStatus; courierNote?: string } | null>(null);
  const prevNotFoundIdRef = useRef<string | null>(null);

  const handleDownloadManifestPdf = async (order: StoredOrder) => {
    playTapSound();
    setDownloadingPdf(true);
    try {
      const receiptModel = storedOrderToReceipt(order, products);
      const { blob, filename } = await buildOrderReceiptPdf(receiptModel);
      triggerPdfDownload(blob, filename);
    } catch (pdfErr) {
      console.error('Failed to generate order PDF receipt:', pdfErr);
      playErrorSound();
    } finally {
      setDownloadingPdf(false);
    }
  };

  const startLiveTracking = (idToTrack: string, pushUrl = true) => {
    const clean = idToTrack.trim().replace(/^#/, '');
    if (!clean) return;
    setQueryId(clean);
    setErrorMsg('');
    setLoading(true);
    prevSnapshotRef.current = null;
    prevNotFoundIdRef.current = null;
    setActiveTrackId(clean);

    if (pushUrl && typeof window !== 'undefined') {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#track=${encodeURIComponent(clean)}`
      );
    }
  };

  useEffect(() => {
    if (autoTrackOrderId) {
      startLiveTracking(autoTrackOrderId, false);
    }
  }, [autoTrackOrderId]);

  const quickTrackOrders = useMemo(() => {
    const seen = new Set<string>();
    const list: {
      orderId: string;
      status?: OrderStatus;
      total?: number;
      district?: string;
      itemCount?: number;
      fromAccount: boolean;
    }[] = [];

    for (const o of userOrders.slice(0, 6)) {
      if (!o.orderId || seen.has(o.orderId)) continue;
      seen.add(o.orderId);
      list.push({
        orderId: o.orderId,
        status: o.status,
        total: o.total,
        district: o.district,
        itemCount: o.items?.reduce((sum, item) => sum + item.quantity, 0),
        fromAccount: true,
      });
    }

    for (const id of recentOrderIds) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push({ orderId: id, fromAccount: false });
    }

    return list;
  }, [userOrders, recentOrderIds]);

  useEffect(() => {
    if (!activeTrackId && !autoTrackOrderId && quickTrackOrders.length > 0) {
      startLiveTracking(quickTrackOrders[0].orderId, false);
    }
  }, [activeTrackId, autoTrackOrderId, quickTrackOrders]);

  useEffect(() => {
    if (!activeTrackId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');

    const unsubscribe = subscribeOrderTracking(
      activeTrackId,
      (data) => {
        setLoading(false);
        setTrackingResult(data);

        if (!data && prevNotFoundIdRef.current !== activeTrackId) {
          prevNotFoundIdRef.current = activeTrackId;
          playErrorSound();
        }

        if (data) {
          const prev = prevSnapshotRef.current;
          if (
            prev &&
            (prev.status !== data.status || prev.courierNote !== data.courierNote)
          ) {
            playSuccessSound();
          }
          prevSnapshotRef.current = {
            status: data.status,
            courierNote: data.courierNote,
          };
        }
      },
      () => {
        setLoading(false);
        playErrorSound();
        setErrorMsg('Unable to load order.');
        setTrackingResult(null);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [activeTrackId]);

  const activeStepIndex = trackingResult
    ? STEPS.findIndex((s) => s.status === trackingResult.status)
    : -1;

  const targetCarPct = useMemo(() => {
    if (!trackingResult) return 9;
    if (trackingResult.status === 'Cancelled') return 14;
    const step = STEPS.find((s) => s.status === trackingResult.status);
    return step ? step.pct : 9;
  }, [trackingResult]);

  useEffect(() => {
    if (!trackingResult) {
      setCarDisplayPct(9);
      return;
    }
    setCarDisplayPct((prev) => (prev > targetCarPct ? Math.max(6, targetCarPct - 18) : prev));
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setCarDisplayPct(targetCarPct);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [trackingResult?.orderId, targetCarPct]);

  const ownedOrderDetail = useMemo(() => {
    if (!trackingResult) return null;
    return (
      userOrders.find(
        (o) => o.orderId.toUpperCase() === trackingResult.orderId.toUpperCase()
      ) ?? null
    );
  }, [userOrders, trackingResult]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    playTapSound();
    startLiveTracking(queryId, true);
  };

  const handleCopyTrackingLink = (orderId: string) => {
    if (typeof window === 'undefined') return;
    playTapSound();
    const shareUrl = `${window.location.origin}${window.location.pathname}#track=${encodeURIComponent(orderId)}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const whatsappTrackUrl = `https://wa.me/8801624987366?text=${encodeURIComponent(
    trackingResult
      ? `Hello Robotera BD, I am checking status for Order #${trackingResult.orderId}.`
      : activeTrackId
      ? `Hello Robotera BD, I need help tracking Order #${activeTrackId}.`
      : 'Hello Robotera BD, I need help tracking my order.'
  )}`;

  const isCarMoving =
    trackingResult?.status === 'Shipped' || trackingResult?.status === 'Confirmed';

  const etaWindowLabel = trackingResult
    ? formatEstimatedEta(trackingResult.createdAt, trackingResult.district, trackingResult.status)
    : '';

  return (
    <section
      id="order-tracking"
      className="bg-[#F5F8FC] min-[1500px]:bg-transparent min-h-[calc(100dvh-14rem)]"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F5F8FC] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-3 sm:px-6 lg:px-10 py-4 sm:py-10 lg:py-12 space-y-4 sm:space-y-6">
        {onBackToStore && (
          <div className="animate-fade-in flex items-center">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                onBackToStore();
              }}
              className="motion-press group inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-[#071A3D] border border-slate-200/90 hover:border-[#071A3D] text-xs sm:text-sm font-semibold text-[#071A3D] hover:text-white transition-all"
            >
              <ArrowLeft className="w-4 h-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
              <span>Back to Store</span>
            </button>
          </div>
        )}

        <div className="animate-pop-in bg-white rounded-2xl border border-slate-300/85 p-4 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-9 items-start">
          {/* Left Lookup Form & Orders */}
          <div className="lg:col-span-5 space-y-5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#071A3B] tracking-tight">
              Track Order
            </h1>

            <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#475569] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={queryId}
                  onChange={(e) => setQueryId(e.target.value)}
                  placeholder="Order ID (e.g. RBD-4821-9034)"
                  aria-label="Order ID"
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-300 bg-[#EDF2F8] text-base sm:text-sm font-mono text-[#0F172A] placeholder:text-[#475569] focus:outline-none focus:ring-2 focus:ring-[#0866F5] focus:bg-white transition-colors"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="cta-sheen active:scale-[0.98] h-11 px-6 rounded-lg bg-[#0866F5] hover:bg-[#0654CC] border border-[#0866F5] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0"
              >
                <span>{loading ? 'Loading...' : 'Track'}</span>
              </button>
            </form>

            {quickTrackOrders.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#475569]">
                  {isSignedIn && userOrders.length > 0 ? 'Your Orders' : 'Recent Orders'}
                </p>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                  {quickTrackOrders.map((item, idx) => {
                    const isSelected =
                      activeTrackId?.toUpperCase() === item.orderId.toUpperCase();
                    return (
                      <button
                        key={item.orderId}
                        type="button"
                        onClick={() => {
                          playTapSound();
                          startLiveTracking(item.orderId, true);
                        }}
                        style={{ animationDelay: `${idx * 45}ms` }}
                        className={`animate-cart-enter motion-press motion-row w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#071A3B] border-[#071A3B] text-white'
                            : 'bg-[#EDF2F8] hover:bg-white border-slate-300/85 hover:border-[#0866F5] text-[#071A3B]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Package
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isSelected ? 'text-[#38BDF8]' : 'text-[#0866F5]'
                              }`}
                            />
                            <span className="font-mono text-xs font-bold truncate">
                              #{item.orderId}
                            </span>
                          </div>
                          {(item.district || item.total !== undefined) && (
                            <p
                              className={`text-[11px] mt-0.5 truncate tabular-nums ${
                                isSelected ? 'text-slate-300' : 'text-[#475569]'
                              }`}
                            >
                              {item.district ?? ''}
                              {item.total !== undefined
                                ? ` · ৳${item.total.toLocaleString('en-IN')}`
                                : ''}
                            </p>
                          )}
                        </div>
                        {item.status && (
                          <span
                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                              isSelected
                                ? 'bg-white/15 border-white/25 text-white'
                                : STATUS_BADGE_STYLE[item.status]
                            }`}
                          >
                            {item.status}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right Status Panel */}
          <div className="lg:col-span-7 bg-[#EDF2F8] rounded-2xl border border-slate-300/85 p-4 sm:p-6">
            {errorMsg ? (
              <div className="animate-pop-in py-10 text-center text-sm text-red-600">{errorMsg}</div>
            ) : loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#0866F5]" />
                <p className="font-mono text-sm font-bold text-[#071A3B]">#{activeTrackId}</p>
              </div>
            ) : activeTrackId && !trackingResult ? (
              <div className="animate-pop-in py-14 text-center">
                <Package className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                <p className="font-display text-base font-bold text-[#071A3B]">
                  Order #{activeTrackId} not found
                </p>
              </div>
            ) : trackingResult ? (
              <div className="animate-pop-in space-y-5">
                {/* Order Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-300/75">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-xs font-bold text-[#0866F5]">
                        #{trackingResult.orderId}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopyTrackingLink(trackingResult.orderId)}
                        className="motion-press inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded bg-white border border-slate-300 text-[11px] font-semibold text-[#334155] hover:text-[#0866F5] hover:border-[#0866F5]/60 transition-all"
                      >
                        {copiedLink ? (
                          <Check className="w-3 h-3 text-emerald-600 animate-icon-pop" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                      </button>
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#071A3B] mt-1.5">
                      {trackingResult.status}
                    </h2>
                  </div>

                  <div className="text-left sm:text-right text-xs text-[#334155] space-y-0.5">
                    <p className="inline-flex sm:justify-end items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#0866F5] shrink-0" />
                      <strong className="text-[#071A3B]">{trackingResult.district}</strong>
                    </p>
                    <p className="font-mono tabular-nums font-semibold">
                      ৳{trackingResult.total.toLocaleString('en-IN')} · {trackingResult.paymentMethod}
                    </p>
                  </div>
                </div>

                {/* Delivery Route Visual */}
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#061530] via-[#09204A] to-[#0A295E] border border-[#1677FF]/35 text-white p-4 sm:p-5 shadow-[0_18px_40px_-18px_rgba(7,26,61,0.55)]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-lab-grid-dark opacity-45"
                  />

                  <div className="relative z-10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <p className="font-display text-xs sm:text-sm font-bold text-white truncate">
                        Dhaka → {trackingResult.district}
                      </p>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 font-mono text-[11px] text-slate-200">
                        <CalendarClock className="w-3.5 h-3.5 text-[#00C8FF]" />
                        <span>{etaWindowLabel}</span>
                      </span>
                    </div>

                    <div className="relative pt-10 pb-7 px-3 sm:px-4">
                      <div
                        className="absolute top-1 z-20 -translate-x-1/2 transition-[left] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        style={{ left: `${carDisplayPct}%` }}
                      >
                        <DeliveryCarSvg
                          status={trackingResult.status}
                          moving={isCarMoving}
                        />
                      </div>

                      <div className="relative h-3.5 rounded-full bg-[#040B18] border border-white/15 overflow-hidden shadow-inner">
                        {trackingResult.status !== 'Cancelled' && (
                          <div
                            className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#1677FF] via-[#0EA5E9] to-[#00C8FF] transition-[width] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
                            style={{ width: `${carDisplayPct}%` }}
                          />
                        )}

                        <div
                          aria-hidden="true"
                          className={`absolute inset-y-0 left-0 right-[-32px] flex items-center opacity-50 ${
                            isCarMoving ? 'animate-road-scroll' : ''
                          }`}
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(to right, rgba(255,255,255,0.7) 0px, rgba(255,255,255,0.7) 14px, transparent 14px, transparent 32px)',
                            height: '2px',
                            top: '50%',
                            marginTop: '-1px',
                          }}
                        />
                      </div>

                      {STEPS.map((step, idx) => {
                        const reached =
                          trackingResult.status !== 'Cancelled' && idx <= activeStepIndex;
                        return (
                          <div
                            key={step.status}
                            className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center"
                            style={{ left: `${step.pct}%` }}
                          >
                            <span
                              className={`w-3 h-3 rounded-full border-2 -mt-4 mb-1.5 transition-colors ${
                                reached
                                  ? `bg-[#00C8FF] border-white shadow-[0_0_10px_rgba(0,200,255,0.85)] ${
                                      idx === activeStepIndex ? 'animate-telemetry-led' : ''
                                    }`
                                  : 'bg-[#09204A] border-slate-500'
                              }`}
                            />
                            <span
                              className={`text-[9.5px] sm:text-[10px] font-mono font-semibold whitespace-nowrap ${
                                reached ? 'text-white' : 'text-slate-400'
                              }`}
                            >
                              {step.shortLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {trackingResult.status === 'Cancelled' ? (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-4 flex items-center gap-3 text-xs text-red-800">
                    <XCircle className="w-5 h-5 text-red-600 shrink-0" />
                    <div>
                      <p className="font-semibold">Cancelled</p>
                      {trackingResult.courierNote && (
                        <p className="mt-0.5 text-red-700">{trackingResult.courierNote}</p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {STEPS.map((step, idx) => {
                      const completed = idx <= activeStepIndex;
                      const isCurrent = idx === activeStepIndex;
                      const StepIcon =
                        idx === 0
                          ? ClipboardCheck
                          : idx === 1
                          ? PackageCheck
                          : idx === 2
                          ? Truck
                          : CheckCircle2;

                      return (
                        <div
                          key={step.status}
                          className={`rounded-xl p-3 border flex items-center gap-2.5 transition-colors duration-300 ${
                            isCurrent
                              ? 'bg-[#071A3B] border-[#071A3B] text-white'
                              : completed
                              ? 'bg-white border-[#0866F5]/45 text-[#071A3B]'
                              : 'bg-white/65 border-slate-300/75 text-slate-400'
                          }`}
                        >
                          <StepIcon
                            className={`w-4 h-4 shrink-0 ${
                              isCurrent
                                ? 'text-[#38BDF8]'
                                : completed
                                ? 'text-[#0866F5]'
                                : 'text-slate-300'
                            }`}
                          />
                          <p className="font-display text-xs font-bold">{step.label}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Concise Timestamps */}
                <div className="rounded-xl bg-white border border-slate-300/80 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0866F5]" />
                    Placed:{' '}
                    <strong className="text-[#071A3B]">
                      {formatFirestoreTimestamp(trackingResult.createdAt)}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-[#0F766E]" />
                    Updated:{' '}
                    <strong className="text-[#071A3B]">
                      {formatFirestoreTimestamp(trackingResult.updatedAt)}
                    </strong>
                  </span>
                  {trackingResult.courierNote && (
                    <span className="w-full pt-2 border-t border-slate-200/80 font-semibold text-[#0866F5]">
                      {trackingResult.courierNote}
                    </span>
                  )}
                </div>

                {/* Signed-In Owner Order Items */}
                {ownedOrderDetail && (
                  <div className="rounded-xl bg-white border border-slate-300/80 p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                      <span className="font-display font-bold text-[#071A3B]">Items</span>
                      <button
                        type="button"
                        onClick={() => handleDownloadManifestPdf(ownedOrderDetail)}
                        disabled={downloadingPdf}
                        className="motion-press cta-sheen inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#071A3B] hover:bg-[#0D2B5E] disabled:opacity-60 text-white text-[11px] font-semibold transition-colors"
                      >
                        {downloadingPdf ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00CFFF]" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-[#00CFFF]" />
                        )}
                        <span>{downloadingPdf ? 'Generating...' : 'Receipt PDF'}</span>
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {ownedOrderDetail.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="py-1.5 px-1 flex items-center justify-between gap-3"
                        >
                          <span className="text-[#334155] truncate">
                            <strong className="font-mono text-[#071A3B]">
                              {item.quantity}×
                            </strong>{' '}
                            {item.name}
                            {item.variant ? ` (${item.variant})` : ''}
                          </span>
                          <span className="font-mono font-semibold text-[#071A3B] shrink-0 tabular-nums">
                            ৳{(item.price * item.quantity).toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <a
                    href={whatsappTrackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => playTapSound()}
                    className="motion-press inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold transition-all"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center">
                  <Package className="w-6 h-6 text-[#64748B]" />
                </div>
                <p className="text-sm font-medium text-[#475569]">Enter Order ID to track</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

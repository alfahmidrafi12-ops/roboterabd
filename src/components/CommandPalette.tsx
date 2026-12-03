import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BatteryCharging,
  CornerDownLeft,
  Cpu,
  FileSpreadsheet,
  GraduationCap,
  Heart,
  Layers,
  PackageSearch,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  User as UserIcon,
  Wrench,
  X,
} from 'lucide-react';
import { isWatermarkedUrl } from '../data/brandMedia';
import {
  MCU_COMPATIBILITY_PLATFORMS,
  matchesSmartHardwareSearch,
} from '../lib/makerTools';
import { playTapSound } from '../lib/sound';
import {
  AddToCartResult,
  CategoryId,
  CategoryItem,
  McuCompatibilityId,
  Product,
} from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';

export type MakerPaletteTab = 'bom' | 'power' | 'bundle' | 'fab' | 'campus';

interface CommandPaletteProps {
  isOpen: boolean;
  products: Product[];
  categories: CategoryItem[];
  cartCount: number;
  wishlistCount: number;
  onClose: () => void;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity: number) => AddToCartResult | void;
  onSelectCategory: (categoryId: CategoryId) => void;
  onSelectMcuCompatibility: (mcuId: McuCompatibilityId) => void;
  onOpenMakerTool: (tab: MakerPaletteTab) => void;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenTracking: () => void;
  onOpenAuth: () => void;
}

interface PaletteCommandItem {
  key: string;
  group: 'Products' | 'Maker Hub Tools' | 'MCU Compatibility' | 'Departments' | 'Store Actions';
  title: string;
  subtitle: string;
  badge?: string;
  product?: Product;
  icon: React.ReactNode;
  onExecute: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  products,
  categories,
  cartCount,
  wishlistCount,
  onClose,
  onSelectProduct,
  onAddToCart,
  onSelectCategory,
  onSelectMcuCompatibility,
  onOpenMakerTool,
  onOpenCart,
  onOpenWishlist,
  onOpenTracking,
  onOpenAuth,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  const items = useMemo<PaletteCommandItem[]>(() => {
    const trimmed = query.trim();
    const list: PaletteCommandItem[] = [];

    const makerTools: Array<{
      tab: MakerPaletteTab;
      title: string;
      subtitle: string;
      keywords: string;
      icon: React.ReactNode;
    }> = [
      {
        tab: 'bom',
        title: 'BOM / CSV Bulk Order Importer',
        subtitle: 'Paste SKUs or upload CSV with 5+ pcs bulk pricing',
        keywords: 'bom csv bulk paste import',
        icon: <FileSpreadsheet className="w-4 h-4 text-[#087BFF]" />,
      },
      {
        tab: 'power',
        title: 'Power, LiPo & Resistor Lab Calculator',
        subtitle: 'Size 2S–4S LiPo packs, 5V buck rails & LED/divider resistors',
        keywords: 'power lipo battery calculator buck resistor ohm divider',
        icon: <BatteryCharging className="w-4 h-4 text-[#087BFF]" />,
      },
      {
        tab: 'bundle',
        title: 'Custom Robotics Kit Builder (-8%)',
        subtitle: 'Pair MCU + sensor + motor + power for automatic 8% kit savings',
        keywords: 'kit bundle discount builder 8%',
        icon: <Layers className="w-4 h-4 text-[#087BFF]" />,
      },
      {
        tab: 'fab',
        title: '3D Print (FDM) & Custom PCB Quote',
        subtitle: 'Instant BDT pricing estimate for STL & 2/4-layer Gerber boards',
        keywords: '3d print pcb gerber stl fabrication quote',
        icon: <Wrench className="w-4 h-4 text-[#087BFF]" />,
      },
      {
        tab: 'campus',
        title: 'Campus Competition Bot Builds',
        subtitle: 'BUET SLAM rover, IUT RoboSoccer, KUET 6-DOF arm presets',
        keywords: 'campus buet iut kuet bracu preset competition rover arm',
        icon: <GraduationCap className="w-4 h-4 text-[#087BFF]" />,
      },
    ];

    if (trimmed) {
      const matchedProducts = products
        .filter((p) => matchesSmartHardwareSearch(p, trimmed))
        .slice(0, 7);

      for (const product of matchedProducts) {
        const hasImg = Boolean(product.imageUrl && !isWatermarkedUrl(product.imageUrl));
        list.push({
          key: `prod-${product.id}`,
          group: 'Products',
          title: product.name,
          subtitle: `${product.sku} · ${product.categoryLabel} · ${
            product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'
          }`,
          badge: `৳${product.price.toLocaleString('en-IN')}`,
          product,
          icon: hasImg ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              referrerPolicy="no-referrer"
              className="w-7 h-7 object-contain rounded bg-white"
            />
          ) : (
            <HardwareArtwork kind={product.artwork} className="w-6 h-6" />
          ),
          onExecute: () => {
            onClose();
            onSelectProduct(product);
          },
        });
      }

      const ql = trimmed.toLowerCase();
      for (const tool of makerTools) {
        if (`${tool.title} ${tool.subtitle} ${tool.keywords}`.toLowerCase().includes(ql)) {
          list.push({
            key: `tool-${tool.tab}`,
            group: 'Maker Hub Tools',
            title: tool.title,
            subtitle: tool.subtitle,
            icon: tool.icon,
            onExecute: () => {
              onClose();
              onOpenMakerTool(tool.tab);
            },
          });
        }
      }

      for (const plat of MCU_COMPATIBILITY_PLATFORMS) {
        if (`${plat.label} ${plat.voltageHint}`.toLowerCase().includes(ql)) {
          list.push({
            key: `mcu-${plat.id}`,
            group: 'MCU Compatibility',
            title: `Filter: Works w/ ${plat.label}`,
            subtitle: plat.voltageHint,
            icon: <Cpu className="w-4 h-4 text-[#087BFF]" />,
            onExecute: () => {
              onClose();
              onSelectMcuCompatibility(plat.id);
            },
          });
        }
      }

      for (const cat of categories.filter((c) => c.active !== false)) {
        if (`${cat.name} ${cat.id}`.toLowerCase().includes(ql)) {
          list.push({
            key: `cat-${cat.id}`,
            group: 'Departments',
            title: cat.name,
            subtitle: cat.countLabel,
            icon: <PackageSearch className="w-4 h-4 text-[#087BFF]" />,
            onExecute: () => {
              onClose();
              onSelectCategory(cat.id);
            },
          });
        }
      }
    } else {
      for (const tool of makerTools) {
        list.push({
          key: `tool-${tool.tab}`,
          group: 'Maker Hub Tools',
          title: tool.title,
          subtitle: tool.subtitle,
          icon: tool.icon,
          onExecute: () => {
            onClose();
            onOpenMakerTool(tool.tab);
          },
        });
      }

      for (const plat of MCU_COMPATIBILITY_PLATFORMS) {
        list.push({
          key: `mcu-${plat.id}`,
          group: 'MCU Compatibility',
          title: `Works w/ ${plat.label}`,
          subtitle: plat.voltageHint,
          icon: <Cpu className="w-4 h-4 text-[#087BFF]" />,
          onExecute: () => {
            onClose();
            onSelectMcuCompatibility(plat.id);
          },
        });
      }

      list.push(
        {
          key: 'act-cart',
          group: 'Store Actions',
          title: 'Open Shopping Cart & Wiring Check',
          subtitle: `${cartCount} ${cartCount === 1 ? 'item' : 'items'} ready in bench cart`,
          icon: <ShoppingCart className="w-4 h-4 text-[#087BFF]" />,
          onExecute: () => {
            onClose();
            onOpenCart();
          },
        },
        {
          key: 'act-wishlist',
          group: 'Store Actions',
          title: 'Open Saved Wishlist & Restock Alerts',
          subtitle: `${wishlistCount} saved components`,
          icon: <Heart className="w-4 h-4 text-[#087BFF]" />,
          onExecute: () => {
            onClose();
            onOpenWishlist();
          },
        },
        {
          key: 'act-track',
          group: 'Store Actions',
          title: 'Track Courier & Order Status',
          subtitle: 'Steadfast / Pathao / RedX parcel tracking',
          icon: <Truck className="w-4 h-4 text-[#087BFF]" />,
          onExecute: () => {
            onClose();
            onOpenTracking();
          },
        },
        {
          key: 'act-auth',
          group: 'Store Actions',
          title: 'Account, Orders & Gift Cards',
          subtitle: 'Sign in or check Robotera reward balance',
          icon: <UserIcon className="w-4 h-4 text-[#087BFF]" />,
          onExecute: () => {
            onClose();
            onOpenAuth();
          },
        }
      );
    }

    return list;
  }, [
    query,
    products,
    categories,
    cartCount,
    wishlistCount,
    onClose,
    onSelectProduct,
    onSelectCategory,
    onSelectMcuCompatibility,
    onOpenMakerTool,
    onOpenCart,
    onOpenWishlist,
    onOpenTracking,
    onOpenAuth,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, items.length]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector(`[data-palette-idx="${activeIndex}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, isOpen]);

  if (!isOpen) return null;

  const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev + 1) % items.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      }
    } else if (e.key === 'Enter' && safeIndex >= 0 && items[safeIndex]) {
      e.preventDefault();
      playTapSound();
      items[safeIndex].onExecute();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] sm:pt-[12vh] px-3 sm:px-6"
      role="dialog"
      aria-modal="true"
      aria-label="Robotera Engineering Command Hub"
    >
      <div
        className="animate-fade-in fixed inset-0 bg-[#050B18]/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        onKeyDown={handleKeyDown}
        className="animate-pop-in relative z-10 w-full max-w-2xl bg-white rounded-2xl border border-slate-200/90 shadow-[0_32px_80px_-20px_rgba(5,11,24,0.6)] overflow-hidden flex flex-col max-h-[76dvh]"
      >
        {/* Top Command Input Bar */}
        <div className="px-4 sm:px-5 h-14 border-b border-slate-200/90 flex items-center gap-3 bg-[#F8FAFC]">
          <Search className="w-4 h-4 text-[#087BFF] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to part, SKU, MCU filter (ESP32, LiDAR, Servo) or Maker Hub tool..."
            aria-label="Search commands, hardware SKUs, or tools"
            className="flex-1 bg-transparent text-sm text-[#071A3D] placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 text-slate-400 hover:text-[#071A3D] rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[10px] font-bold text-[#64748B] hover:text-[#071A3D]"
          >
            ESC
          </button>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="font-hero text-sm font-bold text-[#071A3D]">
                No hardware or engineering tool matched &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                Try SKU codes (RBD-MCU-104), interfaces (UART, 3.3V, XT60), or Banglish terms (chaka, tar).
              </p>
            </div>
          ) : (
            items.map((item, idx) => {
              const showGroupHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = idx === safeIndex;

              return (
                <React.Fragment key={item.key}>
                  {showGroupHeader && (
                    <div className="px-3 pt-2.5 pb-1 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#64748B]">
                      {item.group}
                    </div>
                  )}
                  <div
                    data-palette-idx={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      playTapSound();
                      item.onExecute();
                    }}
                    className={`group flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#EFF6FF] ring-1 ring-[#087BFF]/35'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#F3F7FC] border border-slate-200/80 flex items-center justify-center shrink-0 overflow-hidden">
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-[13px] font-bold text-[#071A3D] truncate">
                          {item.title}
                        </p>
                        <p className="text-[11px] font-mono text-[#64748B] truncate">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge && (
                        <span className="font-mono text-xs font-extrabold text-[#071A3D] tabular-nums">
                          {item.badge}
                        </span>
                      )}
                      {item.product && item.product.stock > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToCart(item.product!, 1);
                          }}
                          title="Add 1 to Cart"
                          className="h-7 px-2.5 rounded-lg bg-[#071A3D] hover:bg-[#087BFF] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Cart</span>
                        </button>
                      )}
                      <ArrowRight
                        className={`w-3.5 h-3.5 transition-transform ${
                          isSelected
                            ? 'text-[#087BFF] translate-x-0.5'
                            : 'text-slate-300'
                        }`}
                      />
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Shortcut Key Legend */}
        <div className="px-4 py-2.5 border-t border-slate-200/90 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-mono text-[#64748B]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3 text-[#087BFF]" />
              <span>Open / Run</span>
            </span>
            <span className="hidden sm:inline">↑↓ Navigate</span>
          </div>
          <span>Robotera Engineering Command Hub</span>
        </div>
      </div>
    </div>
  );
};

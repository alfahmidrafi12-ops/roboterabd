import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BatteryCharging,
  Box,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  ShoppingCart,
  Trash2,
  Upload,
  Wrench,
  Zap,
} from 'lucide-react';
import { submitFabQuote } from '../lib/firebase';
import { t } from '../lib/i18n';
import {
  BomMatchedRow,
  CAMPUS_BOT_BUILDS,
  getBulkDiscountPercent,
  getBulkUnitPrice,
  parseBomTextOrCsv,
} from '../lib/makerTools';
import { isSafeHttpUrl } from '../lib/security';
import { playTapSound } from '../lib/sound';
import {
  AddToCartResult,
  FabQuoteType,
  Product,
  StoreLanguage,
} from '../types/store';

export type MakerTab = 'bom' | 'power' | 'bundle' | 'fab' | 'campus';

interface MakerHubSectionProps {
  products: Product[];
  user: User | null;
  language?: StoreLanguage;
  requestedTab?: { tab: MakerTab; seq: number } | null;
  onAddToCart: (
    product: Product,
    quantity: number,
    variant?: string,
    silentToast?: boolean
  ) => AddToCartResult | void;
  onSelectProduct: (product: Product) => void;
  onNotify?: (message: string) => void;
}

const SAMPLE_BOM = `RBD-MCU-104, 1
RBD-SEN-205, 4
RBD-MTR-302, 4
RBD-PWR-501, 1
RBD-PWR-512, 1`;

export const MakerHubSection: React.FC<MakerHubSectionProps> = ({
  products,
  user,
  language = 'en',
  requestedTab = null,
  onAddToCart,
  onSelectProduct,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<MakerTab>('bom');

  useEffect(() => {
    if (requestedTab?.tab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);

  // --- TAB 1: BOM / CSV BULK ORDER ---
  const [bomText, setBomText] = useState<string>(SAMPLE_BOM);
  const [qtyOverrides, setQtyOverrides] = useState<Record<number, number>>({});

  const bomRows: BomMatchedRow[] = useMemo(
    () => parseBomTextOrCsv(bomText, products),
    [bomText, products]
  );

  const matchedRows = useMemo(
    () =>
      bomRows
        .map((row, index) => ({
          ...row,
          index,
          finalQty: qtyOverrides[index] ?? row.requestedQty,
        }))
        .filter((r) => r.product !== null && r.product.stock > 0),
    [bomRows, qtyOverrides]
  );

  const bomTotalBdt = useMemo(
    () =>
      matchedRows.reduce((sum, r) => {
        if (!r.product) return sum;
        return sum + getBulkUnitPrice(r.product.price, r.finalQty) * r.finalQty;
      }, 0),
    [matchedRows]
  );

  const handleBomCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBomText(reader.result);
        setQtyOverrides({});
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAddBomMatched = () => {
    let addedCount = 0;
    for (const row of matchedRows) {
      if (!row.product) continue;
      onAddToCart(row.product, row.finalQty, row.product.variants?.[0], true);
      addedCount += row.finalQty;
    }
    onNotify?.(
      addedCount > 0
        ? `Added ${addedCount} BOM items (${matchedRows.length} SKUs) to cart.`
        : 'No stocked matches to add.'
    );
  };

  // --- TAB 2: POWER & BATTERY CALCULATOR ---
  const [calcMcu, setCalcMcu] = useState<'esp32' | 'mega' | 'pi5'>('esp32');
  const [dcMotorCount, setDcMotorCount] = useState<number>(2);
  const [servoCount, setServoCount] = useState<number>(4);
  const [busVoltage, setBusVoltage] = useState<7.4 | 11.1 | 14.8>(11.1);
  const [runtimeMins, setRuntimeMins] = useState<number>(45);

  const powerCalc = useMemo(() => {
    const mcuWatts = calcMcu === 'pi5' ? 12 : calcMcu === 'mega' ? 0.5 : 0.9;
    const logicAmps = mcuWatts / 5;
    const motorContAmps = dcMotorCount * 1.4;
    const motorPeakAmps = dcMotorCount * 4.5;
    const servoContAmps = servoCount * 0.45;
    const servoPeakAmps = servoCount * 1.6;

    const total5vRailAmps = logicAmps + servoPeakAmps;
    const avgCurrentAtBus =
      mcuWatts / (busVoltage * 0.88) + motorContAmps + (servoContAmps * 5) / (busVoltage * 0.88);
    const peakSurgeAmps =
      mcuWatts / (busVoltage * 0.88) + motorPeakAmps + (servoPeakAmps * 5) / (busVoltage * 0.88);

    const requiredMah = Math.ceil((avgCurrentAtBus * 1000 * (runtimeMins / 60)) / 0.8);
    const recommendedMah = Math.max(1500, Math.ceil(requiredMah / 250) * 250);
    const minCRating = Math.max(15, Math.ceil((peakSurgeAmps / (recommendedMah / 1000)) / 5) * 5);

    const lipoProduct = products.find((p) => p.sku === 'RBD-PWR-501') || products.find((p) => p.category === 'power');
    const buckProduct = products.find((p) => p.sku === 'RBD-PWR-512');
    const bmsProduct = products.find((p) => p.sku === 'RBD-PWR-508');

    return {
      total5vRailAmps: Number(total5vRailAmps.toFixed(1)),
      motorPeakAmps: Number(motorPeakAmps.toFixed(1)),
      avgCurrentAtBus: Number(avgCurrentAtBus.toFixed(1)),
      peakSurgeAmps: Number(peakSurgeAmps.toFixed(1)),
      recommendedMah,
      minCRating,
      lipoProduct,
      buckProduct,
      bmsProduct,
    };
  }, [calcMcu, dcMotorCount, servoCount, busVoltage, runtimeMins, products]);

  // --- MICRO LAB HELPER: LED & VOLTAGE DIVIDER CALCULATOR ---
  const [benchCalcMode, setBenchCalcMode] = useState<'led' | 'divider'>('led');
  const [ledVs, setLedVs] = useState<number>(5);
  const [ledVf, setLedVf] = useState<number>(2.1);
  const [ledIfMa, setLedIfMa] = useState<number>(15);
  const [divVin, setDivVin] = useState<number>(5);
  const [divR1K, setDivR1K] = useState<number>(1);
  const [divR2K, setDivR2K] = useState<number>(2);

  const ledCalc = useMemo(() => {
    const dropV = Math.max(0.1, ledVs - ledVf);
    const amps = Math.max(0.001, ledIfMa / 1000);
    const exactOhms = dropV / amps;
    const stdE12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560, 680, 820, 1000, 1200, 1500, 2200];
    const nearestStd = stdE12.reduce((best, curr) =>
      Math.abs(curr - exactOhms) < Math.abs(best - exactOhms) ? curr : best
    );
    const powerMw = Math.round(dropV * amps * 1000);
    return { exactOhms: Math.round(exactOhms), nearestStd, powerMw };
  }, [ledVs, ledVf, ledIfMa]);

  const divVout = useMemo(() => {
    const total = Math.max(0.01, divR1K + divR2K);
    return Number(((divVin * divR2K) / total).toFixed(2));
  }, [divVin, divR1K, divR2K]);

  // --- TAB 3: CUSTOM BUNDLE BUILDER ---
  const stockedByCat = useMemo(() => {
    const inStock = products.filter((p) => p.stock > 0);
    return {
      mcus: inStock.filter((p) => p.category === 'microcontrollers'),
      sensors: inStock.filter((p) => p.category === 'sensors'),
      motors: inStock.filter((p) => p.category === 'motors' || p.category === 'robotics-kits'),
      power: inStock.filter((p) => p.category === 'power' || p.category === 'tools' || p.category === 'components'),
    };
  }, [products]);

  const [bundleSelections, setBundleSelections] = useState<{
    mcuId: string;
    sensorId: string;
    motorId: string;
    powerId: string;
  }>(() => ({
    mcuId: 'esp32-s3-devkit',
    sensorId: 'hcsr04-ultrasonic',
    motorId: 'bts7960-43a-driver',
    powerId: '3s-2200mah-lipo',
  }));

  const selectedBundleProducts = useMemo(() => {
    const ids = [
      bundleSelections.mcuId,
      bundleSelections.sensorId,
      bundleSelections.motorId,
      bundleSelections.powerId,
    ].filter(Boolean);
    return ids
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p && p.stock > 0));
  }, [bundleSelections, products]);

  const bundleRetailTotal = useMemo(
    () => selectedBundleProducts.reduce((s, p) => s + p.price, 0),
    [selectedBundleProducts]
  );
  const qualifiesForKitBonus = selectedBundleProducts.length >= 4;
  const bundleSavingsBdt = qualifiesForKitBonus ? Math.round(bundleRetailTotal * 0.08) : 0;

  const handleAddCustomBundle = () => {
    if (selectedBundleProducts.length === 0) return;
    for (const p of selectedBundleProducts) {
      onAddToCart(p, 1, p.variants?.[0], true);
    }
    onNotify?.(
      qualifiesForKitBonus
        ? `Added 4-part Robotics Kit to cart (8% Complete Kit savings auto-applied in cart).`
        : `Added ${selectedBundleProducts.length} selected kit parts to cart.`
    );
  };

  // --- TAB 4: 3D PRINT & CUSTOM PCB QUOTE ---
  const [fabType, setFabType] = useState<FabQuoteType>('3d-print');
  const [printMaterial, setPrintMaterial] = useState<'PLA+' | 'PETG' | 'ABS'>('PLA+');
  const [printWeightG, setPrintWeightG] = useState<number>(65);
  const [printInfill, setPrintInfill] = useState<number>(25);
  const [pcbLayers, setPcbLayers] = useState<'2-Layer FR4' | '4-Layer FR4'>('2-Layer FR4');
  const [pcbWidthMm, setPcbWidthMm] = useState<number>(80);
  const [pcbHeightMm, setPcbHeightMm] = useState<number>(60);
  const [pcbQty, setPcbQty] = useState<number>(5);

  const [quoteName, setQuoteName] = useState<string>(user?.displayName || '');
  const [quotePhone, setQuotePhone] = useState<string>('');
  const [quoteEmail, setQuoteEmail] = useState<string>(user?.email || '');
  const [quoteInstitution, setQuoteInstitution] = useState<string>('');
  const [quoteFileLink, setQuoteFileLink] = useState<string>('');
  const [quoteNotes, setQuoteNotes] = useState<string>('');
  const [quoteSubmitting, setQuoteSubmitting] = useState<boolean>(false);
  const [submittedQuoteId, setSubmittedQuoteId] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const estimatedFabBdt = useMemo(() => {
    if (fabType === '3d-print') {
      const ratePerGram = printMaterial === 'PLA+' ? 12 : printMaterial === 'PETG' ? 15 : 18;
      const infillMult = printInfill >= 60 ? 1.18 : 1;
      return Math.max(150, Math.round(printWeightG * ratePerGram * infillMult + 100));
    }
    const areaCm2 = (pcbWidthMm / 10) * (pcbHeightMm / 10);
    const layerMult = pcbLayers.startsWith('4') ? 2.1 : 1;
    return Math.max(850, Math.round((450 + areaCm2 * 14 * layerMult) * (pcbQty / 5)));
  }, [fabType, printMaterial, printWeightG, printInfill, pcbLayers, pcbWidthMm, pcbHeightMm, pcbQty]);

  const handleSubmitFabQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteError(null);
    if (quoteName.trim().length < 2) {
      setQuoteError('Please enter your full name.');
      return;
    }
    if (quotePhone.trim().length < 8) {
      setQuoteError('Please enter a valid Bangladesh contact number.');
      return;
    }
    const trimmedFileLink = quoteFileLink.trim();
    if (trimmedFileLink && !isSafeHttpUrl(trimmedFileLink)) {
      setQuoteError('File link must start with https:// or http:// (Google Drive, GitHub, GrabCAD, etc.).');
      return;
    }

    setQuoteSubmitting(true);
    try {
      const specSummary =
        fabType === '3d-print'
          ? `3D Print · ${printMaterial} · ~${printWeightG}g · ${printInfill}% Infill`
          : `PCB · ${pcbLayers} · ${pcbWidthMm}x${pcbHeightMm}mm · ${pcbQty} pcs`;

      const id = await submitFabQuote({
        quoteType: fabType,
        customerName: quoteName,
        phone: quotePhone,
        email: quoteEmail || undefined,
        institution: quoteInstitution || undefined,
        specSummary,
        estimatedBdt: estimatedFabBdt,
        materialOrLayers: fabType === '3d-print' ? printMaterial : pcbLayers,
        fileLink: trimmedFileLink || undefined,
        notes: quoteNotes || undefined,
      });
      setSubmittedQuoteId(id);
      onNotify?.(`Fabrication quote #${id} submitted.`);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Unable to submit quote right now.');
    } finally {
      setQuoteSubmitting(false);
    }
  };

  // --- TAB 5: CAMPUS BUILDS ---
  const handleAddCampusPreset = (presetId: string) => {
    const preset = CAMPUS_BOT_BUILDS.find((b) => b.id === presetId);
    if (!preset) return;
    let added = 0;
    for (const part of preset.skus) {
      const found = products.find((p) => p.sku === part.sku && p.stock > 0);
      if (found) {
        onAddToCart(found, part.qty, found.variants?.[0], true);
        added += part.qty;
      }
    }
    onNotify?.(`Added ${added} parts for ${preset.title} to your cart.`);
  };

  const tabs: Array<{ id: MakerTab; label: string; icon: React.ReactNode }> = [
    { id: 'bom', label: 'Quick BOM / CSV', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'power', label: 'Power & LiPo Calc', icon: <BatteryCharging className="w-4 h-4" /> },
    { id: 'bundle', label: 'Kit Builder (-8%)', icon: <Layers className="w-4 h-4" /> },
    { id: 'fab', label: '3D Print / PCB Quote', icon: <Wrench className="w-4 h-4" /> },
    { id: 'campus', label: 'Campus Bot Builds', icon: <GraduationCap className="w-4 h-4" /> },
  ];

  return (
    <section
      id="maker-hub"
      className="hidden md:block cv-section scroll-mt-[108px] bg-[#F3F7FC] min-[1500px]:bg-transparent min-[1500px]:pointer-events-none"
    >
      <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-gradient-to-b from-[#F5F8FC] via-white to-[#F5F8FC] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-4 sm:px-6 lg:px-10 py-12 sm:py-16 border-t border-slate-200/80">
        {/* Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200/80 mb-6">
          <div>
            <div className="inline-flex items-center gap-2 mb-1.5">
              <span className="h-[2px] w-5 bg-[#087BFF]" aria-hidden="true" />
              <p className="font-mono text-[11px] font-bold tracking-[0.16em] uppercase text-[#087BFF]">
                {t(language, 'section.makerHubKicker')}
              </p>
            </div>
            <h2 className="font-hero text-2xl sm:text-[32px] font-extrabold tracking-[-0.025em] text-[#071A3D] leading-tight">
              {t(language, 'section.makerHubTitle')}
            </h2>
            <p className="text-xs sm:text-sm text-[#475569] mt-1.5 max-w-2xl leading-relaxed">
              {t(language, 'section.makerHubSub')}
            </p>
          </div>
        </div>

        {/* Workspace Tab Bar */}
        <div className="inline-flex flex-wrap gap-1.5 mb-6 p-1.5 rounded-2xl bg-[#F3F7FC] border border-slate-200/90">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playTapSound();
                  setActiveTab(tab.id);
                }}
                className={`motion-press inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#071A3D] text-white shadow-[0_6px_14px_-6px_rgba(7,26,61,0.45)]'
                    : 'bg-transparent text-[#475569] hover:text-[#071A3D] hover:bg-white/80'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Workspace Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_12px_32px_-16px_rgba(7,26,61,0.1)]">
          {/* 1. BOM / CSV BULK ORDER */}
          {activeTab === 'bom' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#071A3D]">
                    Paste BOM List (SKU or Part Name, Qty)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setBomText(SAMPLE_BOM);
                      setQtyOverrides({});
                    }}
                    className="text-xs font-semibold text-[#0866F5] hover:underline cursor-pointer"
                  >
                    Reset Sample
                  </button>
                </div>
                <textarea
                  value={bomText}
                  onChange={(e) => {
                    setBomText(e.target.value);
                    setQtyOverrides({});
                  }}
                  rows={8}
                  placeholder="RBD-MCU-104, 2&#10;ESP32-S3, 2&#10;MG996R x 6"
                  className="w-full font-mono text-xs bg-slate-50 border border-slate-300 rounded p-3 focus:outline-none focus:border-[#0866F5]"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#071A3D] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#0866F5]" />
                    <span>Upload .CSV / .TXT</span>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      onChange={handleBomCsvUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setBomText('')}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-bold text-[#071A3D]">
                      Matched Catalog Components ({matchedRows.length}/{bomRows.length})
                    </h3>
                    <span className="text-xs font-mono text-emerald-700 font-semibold">
                      5+ pcs auto-applies Bulk Tier Pricing
                    </span>
                  </div>

                  <div className="border border-slate-200 rounded overflow-hidden max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600 uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Input / Match</th>
                          <th className="px-3 py-2">SKU</th>
                          <th className="px-3 py-2 text-center">Qty</th>
                          <th className="px-3 py-2 text-right">Line Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bomRows.map((row, idx) => {
                          const qty = qtyOverrides[idx] ?? row.requestedQty;
                          const prod = row.product;
                          const unit = prod ? getBulkUnitPrice(prod.price, qty) : 0;
                          const pct = getBulkDiscountPercent(qty);
                          return (
                            <tr key={`${row.rawLine}-${idx}`} className="hover:bg-slate-50">
                              <td className="px-3 py-2">
                                {prod ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectProduct(prod)}
                                    className="font-semibold text-[#071A3D] hover:text-[#0866F5] text-left cursor-pointer"
                                  >
                                    {prod.name}
                                  </button>
                                ) : (
                                  <span className="text-rose-600 font-medium">
                                    Unmatched: {row.rawLine}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-500">
                                {prod ? prod.sku : '—'}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {prod ? (
                                  <input
                                    type="number"
                                    min={1}
                                    max={Math.max(1, prod.stock)}
                                    value={qty}
                                    onChange={(e) => {
                                      const v = Math.max(1, parseInt(e.target.value, 10) || 1);
                                      setQtyOverrides((prev) => ({ ...prev, [idx]: v }));
                                    }}
                                    className="w-14 text-center font-mono border border-slate-300 rounded py-0.5 text-xs"
                                  />
                                ) : (
                                  qty
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-[#071A3D] tabular-nums">
                                {prod ? (
                                  <div>
                                    ৳{(unit * qty).toLocaleString('en-IN')}
                                    {pct > 0 && (
                                      <span className="ml-1 text-[10px] text-emerald-700">(-{pct}%)</span>
                                    )}
                                  </div>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-500">Estimated BOM Total: </span>
                    <span className="text-lg font-extrabold font-mono text-[#071A3D] tabular-nums">
                      ৳{bomTotalBdt.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={matchedRows.length === 0}
                    onClick={handleAddBomMatched}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#071A3D] hover:bg-[#0866F5] disabled:bg-slate-300 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    <span>Add All Matched to Cart</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. POWER & BATTERY CALCULATOR */}
          {activeTab === 'power' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                    Main Controller
                  </label>
                  <select
                    value={calcMcu}
                    onChange={(e) => setCalcMcu(e.target.value as 'esp32' | 'mega' | 'pi5')}
                    className="w-full border border-slate-300 rounded px-3 py-2 text-sm bg-white"
                  >
                    <option value="esp32">ESP32-S3 / Wi-Fi MCU (~0.9W)</option>
                    <option value="mega">Arduino Mega / Uno (~0.5W)</option>
                    <option value="pi5">Raspberry Pi 5 8GB (~12W)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                    Battery Pack Voltage
                  </label>
                  <select
                    value={busVoltage}
                    onChange={(e) => setBusVoltage(Number(e.target.value) as 7.4 | 11.1 | 14.8)}
                    className="w-full border border-slate-300 rounded px-3 py-2 text-sm bg-white"
                  >
                    <option value={7.4}>2S LiPo (7.4V Nominal)</option>
                    <option value={11.1}>3S LiPo (11.1V Nominal)</option>
                    <option value={14.8}>4S LiPo (14.8V Nominal)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                    DC / Stepper Motors: <span className="font-mono text-[#0866F5]">{dcMotorCount}</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    value={dcMotorCount}
                    onChange={(e) => setDcMotorCount(Number(e.target.value))}
                    className="w-full accent-[#0866F5]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                    Metal Servos (MG996R): <span className="font-mono text-[#0866F5]">{servoCount}</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    value={servoCount}
                    onChange={(e) => setServoCount(Number(e.target.value))}
                    className="w-full accent-[#0866F5]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                    Target Runtime: <span className="font-mono text-[#0866F5]">{runtimeMins} mins</span>
                  </label>
                  <input
                    type="range"
                    min={15}
                    max={120}
                    step={5}
                    value={runtimeMins}
                    onChange={(e) => setRuntimeMins(Number(e.target.value))}
                    className="w-full accent-[#0866F5]"
                  />
                </div>
              </div>

              <div className="lg:col-span-6 space-y-4">
                {/* Live Interactive Power Rail SVG Block Diagram */}
                <div className="rounded-2xl bg-[#071A3D] text-white border border-[#1B3E78] p-4 shadow-[0_14px_30px_-14px_rgba(7,26,61,0.5)]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#00CFFF] flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5" />
                      <span>Live Power Rail Topology</span>
                    </span>
                    <span className="font-mono text-[10.5px] text-blue-200 tabular-nums">
                      {busVoltage}V Bus · {powerCalc.avgCurrentAtBus}A Avg / {powerCalc.peakSurgeAmps}A Peak
                    </span>
                  </div>

                  <svg viewBox="0 0 560 156" className="w-full h-auto" role="img" aria-label="Robot power rail block diagram">
                    {/* LiPo Source Node */}
                    <rect x="8" y="42" width="118" height="72" rx="10" fill="#0B2350" stroke="#00CFFF" strokeWidth="1.5" />
                    <text x="67" y="68" textAnchor="middle" fill="#93C5FD" fontSize="10" fontFamily="monospace" fontWeight="700">LIPO PACK</text>
                    <text x="67" y="86" textAnchor="middle" fill="#FFFFFF" fontSize="13" fontFamily="monospace" fontWeight="800">{busVoltage}V</text>
                    <text x="67" y="102" textAnchor="middle" fill="#00CFFF" fontSize="10" fontFamily="monospace">{powerCalc.recommendedMah}mAh {powerCalc.minCRating}C</text>

                    {/* Main Split Bus Trace */}
                    <path d="M126 78 H180 V36 H214 M180 78 V120 H214" fill="none" stroke="#00CFFF" strokeWidth="2.2" strokeDasharray="5 3" className="animate-circuit-flow" />

                    {/* Top Branch: 5V Buck -> MCU + Servos */}
                    <rect x="214" y="12" width="144" height="48" rx="9" fill="#0F2D63" stroke="#38BDF8" strokeWidth="1.2" />
                    <text x="286" y="32" textAnchor="middle" fill="#38BDF8" fontSize="10" fontFamily="monospace" fontWeight="700">5V BUCK STAGE</text>
                    <text x="286" y="49" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontFamily="monospace">{powerCalc.total5vRailAmps}A Logic+Servo</text>

                    <path d="M358 36 H392" fill="none" stroke="#38BDF8" strokeWidth="2" />

                    <rect x="392" y="12" width="160" height="48" rx="9" fill="#0B2350" stroke="#64748B" strokeWidth="1.2" />
                    <text x="472" y="32" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      {calcMcu === 'pi5' ? 'RPI 5 HOST' : calcMcu === 'mega' ? 'MEGA 2560' : 'ESP32-S3'}
                    </text>
                    <text x="472" y="49" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontFamily="monospace">
                      + {servoCount} {servoCount === 1 ? 'Servo' : 'Servos'}
                    </text>

                    {/* Bottom Branch: Motor Driver -> DC Motors */}
                    <rect x="214" y="96" width="144" height="48" rx="9" fill="#0F2D63" stroke="#FB923C" strokeWidth="1.2" />
                    <text x="286" y="116" textAnchor="middle" fill="#FDBA74" fontSize="10" fontFamily="monospace" fontWeight="700">H-BRIDGE RAIL</text>
                    <text x="286" y="133" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontFamily="monospace">{powerCalc.motorPeakAmps}A Surge</text>

                    <path d="M358 120 H392" fill="none" stroke="#FB923C" strokeWidth="2" />

                    <rect x="392" y="96" width="160" height="48" rx="9" fill="#0B2350" stroke="#64748B" strokeWidth="1.2" />
                    <text x="472" y="116" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                      DRIVE MOTORS
                    </text>
                    <text x="472" y="133" textAnchor="middle" fill="#FDBA74" fontSize="10" fontFamily="monospace">
                      {dcMotorCount} {dcMotorCount === 1 ? 'Channel' : 'Channels'} Active
                    </text>
                  </svg>
                </div>

                <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
                  <div>
                    <h3 className="font-hero text-sm font-bold text-[#071A3D] mb-3">
                      Engineering Power Budget & Battery Sizing
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-3">
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <p className="text-[10px] uppercase text-slate-500 font-semibold">Continuous Load</p>
                        <p className="text-lg font-extrabold font-mono text-[#071A3D] tabular-nums">
                          {powerCalc.avgCurrentAtBus} A
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <p className="text-[10px] uppercase text-slate-500 font-semibold">Peak Stall Surge</p>
                        <p className="text-lg font-extrabold font-mono text-amber-600 tabular-nums">
                          {powerCalc.peakSurgeAmps} A
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5 col-span-2 sm:col-span-1">
                        <p className="text-[10px] uppercase text-slate-500 font-semibold">Recommended LiPo</p>
                        <p className="text-lg font-extrabold font-mono text-[#087BFF] tabular-nums">
                          {powerCalc.recommendedMah}mAh {powerCalc.minCRating}C
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-[#475569]">
                      5V Regulated Buck Requirement: <strong className="font-mono text-[#071A3D]">{powerCalc.total5vRailAmps}A peak</strong>{' '}
                      (20% thermal headroom). Separate servo/motor rails from MCU GPIO pins.
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap gap-2">
                    {[powerCalc.lipoProduct, powerCalc.buckProduct, powerCalc.bmsProduct]
                      .filter((p): p is Product => Boolean(p && p.stock > 0))
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onAddToCart(p, 1)}
                          className="motion-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-[#087BFF] text-xs font-semibold text-[#071A3D] cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#087BFF]" />
                          <span>{p.name.split('—')[0].slice(0, 26)} (৳{p.price})</span>
                        </button>
                      ))}
                  </div>
                </div>

                {/* Quick LED & Logic Voltage Divider Resistor Bench Helper */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-hero text-xs font-bold uppercase tracking-wider text-[#071A3D]">
                      Lab Bench Resistor Helper
                    </span>
                    <div className="inline-flex rounded-lg bg-[#F3F7FC] p-0.5 border border-slate-200 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setBenchCalcMode('led')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          benchCalcMode === 'led' ? 'bg-[#071A3D] text-white' : 'text-[#475569]'
                        }`}
                      >
                        LED Series Ω
                      </button>
                      <button
                        type="button"
                        onClick={() => setBenchCalcMode('divider')}
                        className={`px-2.5 py-1 rounded-md transition-colors ${
                          benchCalcMode === 'divider' ? 'bg-[#071A3D] text-white' : 'text-[#475569]'
                        }`}
                      >
                        Voltage Divider
                      </button>
                    </div>
                  </div>

                  {benchCalcMode === 'led' ? (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 items-end">
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">Supply (V)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={1}
                          max={36}
                          value={ledVs}
                          onChange={(e) => setLedVs(Math.max(1, Number(e.target.value) || 5))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">LED Vf (V)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={1}
                          max={5}
                          value={ledVf}
                          onChange={(e) => setLedVf(Math.max(1, Number(e.target.value) || 2))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">Current (mA)</label>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={ledIfMa}
                          onChange={(e) => setLedIfMa(Math.max(1, Number(e.target.value) || 15))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1 rounded-xl bg-[#EFF6FF] border border-[#087BFF]/25 px-3 py-1.5 text-center">
                        <span className="block text-[10px] font-mono text-[#087BFF] font-bold">USE {ledCalc.nearestStd}Ω</span>
                        <span className="block text-[10px] font-mono text-[#475569] tabular-nums">
                          {ledCalc.exactOhms}Ω · {ledCalc.powerMw}mW
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 items-end">
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">Vin (V)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={50}
                          value={divVin}
                          onChange={(e) => setDivVin(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">R1 (kΩ)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={0.1}
                          max={1000}
                          value={divR1K}
                          onChange={(e) => setDivR1K(Math.max(0.1, Number(e.target.value) || 1))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">R2 (kΩ)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={0.1}
                          max={1000}
                          value={divR2K}
                          onChange={(e) => setDivR2K(Math.max(0.1, Number(e.target.value) || 2))}
                          className="w-full h-8 px-2 rounded-lg border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div className={`col-span-3 sm:col-span-1 rounded-xl border px-3 py-1.5 text-center ${
                        divVout > 3.45 ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'
                      }`}>
                        <span className="block text-[10px] font-mono font-bold text-[#071A3D] tabular-nums">
                          Vout = {divVout}V
                        </span>
                        <span className="block text-[10px] font-mono text-[#475569]">
                          {divVout <= 3.45 ? 'ESP32 Safe' : '>3.3V Pin!'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 3. CUSTOM BUNDLE BUILDER */}
          {activeTab === 'bundle' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { key: 'mcuId' as const, label: '1. Select Controller', list: stockedByCat.mcus },
                  { key: 'sensorId' as const, label: '2. Select Primary Sensor', list: stockedByCat.sensors },
                  { key: 'motorId' as const, label: '3. Select Drive / Actuator', list: stockedByCat.motors },
                  { key: 'powerId' as const, label: '4. Select Power / Debug', list: stockedByCat.power },
                ].map((slot) => (
                  <div key={slot.key}>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                      {slot.label}
                    </label>
                    <select
                      value={bundleSelections[slot.key]}
                      onChange={(e) =>
                        setBundleSelections((prev) => ({ ...prev, [slot.key]: e.target.value }))
                      }
                      className="w-full border border-slate-300 rounded px-3 py-2 text-xs sm:text-sm bg-white"
                    >
                      <option value="">-- Skip this slot --</option>
                      {slot.list.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — ৳{p.price.toLocaleString('en-IN')}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-md p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-bold text-[#071A3D] flex items-center gap-1.5">
                      <Box className="w-4 h-4 text-[#0866F5]" />
                      Your Custom Kit Summary
                    </h3>
                    {qualifiesForKitBonus && (
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                        8% KIT BONUS ACTIVE
                      </span>
                    )}
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 my-3">
                    {selectedBundleProducts.map((p) => (
                      <li key={p.id} className="flex justify-between gap-2">
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono font-semibold shrink-0">
                          ৳{p.price.toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-3 border-t border-slate-200">
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-xs text-slate-600">
                      {qualifiesForKitBonus ? 'Bundle Total (8% off):' : 'Select all 4 slots for 8% off:'}
                    </span>
                    <div className="text-right font-mono tabular-nums">
                      {bundleSavingsBdt > 0 && (
                        <span className="text-xs text-slate-400 line-through mr-2">
                          ৳{bundleRetailTotal.toLocaleString('en-IN')}
                        </span>
                      )}
                      <span className="text-lg font-extrabold text-[#071A3D]">
                        ৳{(bundleRetailTotal - bundleSavingsBdt).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={selectedBundleProducts.length === 0}
                    onClick={handleAddCustomBundle}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-[#071A3D] hover:bg-[#0866F5] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    <span>Add Custom Kit to Cart</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4. 3D PRINTING & CUSTOM PCB QUOTE */}
          {activeTab === 'fab' && (
            <form onSubmit={handleSubmitFabQuote} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 space-y-4">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setFabType('3d-print')}
                    className={`flex-1 py-2 rounded border text-xs font-bold cursor-pointer ${
                      fabType === '3d-print'
                        ? 'bg-[#071A3D] text-white border-[#071A3D]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    3D Print Service (FDM)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFabType('pcb')}
                    className={`flex-1 py-2 rounded border text-xs font-bold cursor-pointer ${
                      fabType === 'pcb'
                        ? 'bg-[#071A3D] text-white border-[#071A3D]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Custom PCB Fabrication
                  </button>
                </div>

                {fabType === '3d-print' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Material</label>
                      <select
                        value={printMaterial}
                        onChange={(e) => setPrintMaterial(e.target.value as 'PLA+' | 'PETG' | 'ABS')}
                        className="w-full border border-slate-300 rounded px-2.5 py-2 text-xs bg-white"
                      >
                        <option value="PLA+">PLA+ (৳12/g)</option>
                        <option value="PETG">PETG (৳15/g)</option>
                        <option value="ABS">ABS+ (৳18/g)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Est. Weight (g)</label>
                      <input
                        type="number"
                        min={5}
                        max={2000}
                        value={printWeightG}
                        onChange={(e) => setPrintWeightG(Math.max(5, Number(e.target.value) || 5))}
                        className="w-full border border-slate-300 rounded px-2.5 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Infill (%)</label>
                      <input
                        type="number"
                        min={10}
                        max={100}
                        step={5}
                        value={printInfill}
                        onChange={(e) => setPrintInfill(Math.max(10, Math.min(100, Number(e.target.value) || 20)))}
                        className="w-full border border-slate-300 rounded px-2.5 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Layers</label>
                      <select
                        value={pcbLayers}
                        onChange={(e) => setPcbLayers(e.target.value as '2-Layer FR4' | '4-Layer FR4')}
                        className="w-full border border-slate-300 rounded px-2 py-2 text-xs bg-white"
                      >
                        <option value="2-Layer FR4">2-Layer</option>
                        <option value="4-Layer FR4">4-Layer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Width (mm)</label>
                      <input
                        type="number"
                        min={10}
                        max={400}
                        value={pcbWidthMm}
                        onChange={(e) => setPcbWidthMm(Math.max(10, Number(e.target.value) || 10))}
                        className="w-full border border-slate-300 rounded px-2 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Height (mm)</label>
                      <input
                        type="number"
                        min={10}
                        max={400}
                        value={pcbHeightMm}
                        onChange={(e) => setPcbHeightMm(Math.max(10, Number(e.target.value) || 10))}
                        className="w-full border border-slate-300 rounded px-2 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Qty (pcs)</label>
                      <select
                        value={pcbQty}
                        onChange={(e) => setPcbQty(Number(e.target.value))}
                        className="w-full border border-slate-300 rounded px-2 py-2 text-xs font-mono bg-white"
                      >
                        <option value={5}>5 pcs</option>
                        <option value={10}>10 pcs</option>
                        <option value={20}>20 pcs</option>
                        <option value={50}>50 pcs</option>
                      </select>
                    </div>
                  </div>
                )}

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded flex items-center justify-between">
                  <div>
                    <p className="text-[11px] uppercase font-semibold text-slate-500">
                      Instant Engineering Estimate
                    </p>
                    <p className="text-xs text-slate-600">Includes Dhaka bench DFM check</p>
                  </div>
                  <p className="text-xl font-extrabold font-mono text-[#0866F5] tabular-nums">
                    ৳{estimatedFabBdt.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={quoteName}
                    onChange={(e) => setQuoteName(e.target.value)}
                    placeholder="Full Name *"
                    className="border border-slate-300 rounded px-3 py-2 text-xs"
                  />
                  <input
                    type="tel"
                    required
                    value={quotePhone}
                    onChange={(e) => setQuotePhone(e.target.value)}
                    placeholder="Phone (01XXXXXXXXX) *"
                    className="border border-slate-300 rounded px-3 py-2 text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={quoteInstitution}
                    onChange={(e) => setQuoteInstitution(e.target.value)}
                    placeholder="University / Robotics Team (Optional)"
                    className="border border-slate-300 rounded px-3 py-2 text-xs"
                  />
                  <input
                    type="email"
                    value={quoteEmail}
                    onChange={(e) => setQuoteEmail(e.target.value)}
                    placeholder="Email (Optional)"
                    className="border border-slate-300 rounded px-3 py-2 text-xs"
                  />
                </div>
                <input
                  type="url"
                  value={quoteFileLink}
                  onChange={(e) => setQuoteFileLink(e.target.value)}
                  placeholder="Google Drive / GitHub link to STL or Gerber ZIP"
                  className="w-full border border-slate-300 rounded px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={quoteNotes}
                  onChange={(e) => setQuoteNotes(e.target.value)}
                  placeholder="Color, tolerances, solder mask color, or deadline notes..."
                  className="w-full border border-slate-300 rounded px-3 py-2 text-xs"
                />

                {quoteError && <p className="text-xs text-rose-600 font-medium">{quoteError}</p>}
                {submittedQuoteId && (
                  <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Quote request submitted (#{submittedQuoteId}). Our fab engineer will confirm via phone.
                  </p>
                )}

                <button
                  type="submit"
                  disabled={quoteSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-[#071A3D] hover:bg-[#0866F5] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  {quoteSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
                  <span>Submit {fabType === '3d-print' ? '3D Print' : 'PCB'} Quote Request</span>
                </button>
              </div>
            </form>
          )}

          {/* 5. CAMPUS & COMPETITION BUILDS */}
          {activeTab === 'campus' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {CAMPUS_BOT_BUILDS.map((build) => {
                const resolvedParts = build.skus.map((item) => ({
                  ...item,
                  product: products.find((p) => p.sku === item.sku),
                }));
                const total = resolvedParts.reduce(
                  (s, item) =>
                    s +
                    (item.product && item.product.stock > 0
                      ? getBulkUnitPrice(item.product.price, item.qty) * item.qty
                      : 0),
                  0
                );

                return (
                  <div
                    key={build.id}
                    className="border border-slate-200 rounded-md p-4 bg-slate-50/70 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#0866F5]">
                          {build.university}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {build.competition}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-[#071A3D] flex items-center gap-2">
                        <Cpu className="w-4 h-4 text-[#0866F5] shrink-0" />
                        <span>{build.title}</span>
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 mb-3">{build.summary}</p>

                      <div className="space-y-1.5 border-t border-slate-200 pt-2.5 text-xs">
                        {resolvedParts.map((part) => (
                          <div key={part.sku} className="flex items-center justify-between gap-2">
                            <div className="truncate">
                              <span className="font-mono text-[11px] text-slate-500 mr-1.5">
                                {part.qty}x
                              </span>
                              {part.product ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectProduct(part.product!)}
                                  className="font-medium text-[#071A3D] hover:text-[#0866F5] cursor-pointer"
                                >
                                  {part.role}
                                </button>
                              ) : (
                                <span className="text-slate-500">{part.role}</span>
                              )}
                            </div>
                            <span className="font-mono text-slate-700 shrink-0 tabular-nums">
                              {part.product
                                ? `৳${(getBulkUnitPrice(part.product.price, part.qty) * part.qty).toLocaleString('en-IN')}`
                                : 'N/A'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Complete Build Parts</span>
                        <span className="text-base font-extrabold font-mono text-[#071A3D] tabular-nums">
                          ৳{total.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddCampusPreset(build.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#071A3D] hover:bg-[#0866F5] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>Add Bot Parts to Cart</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

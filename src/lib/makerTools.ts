import {
  BdDeliveryZone,
  BulkPricingTier,
  CampusBuildPreset,
  CartItem,
  CourierPartner,
  McuCompatibilityId,
  PinoutPin,
  Product,
  ProductDatasheetInfo,
} from '../types/store';

// =============================================================================
// 1. BULK / UNIVERSITY TIER PRICING
// =============================================================================
export const BULK_PRICING_TIERS: BulkPricingTier[] = [
  { minQty: 1, maxQty: 4, discountPercent: 0, label: 'Standard Unit' },
  { minQty: 5, maxQty: 9, discountPercent: 5, label: 'Lab Pack (5–9 pcs)' },
  { minQty: 10, maxQty: 24, discountPercent: 10, label: 'Club / Dept (10–24 pcs)' },
  { minQty: 25, maxQty: null, discountPercent: 15, label: 'University Bulk (25+ pcs)' },
];

export function getBulkDiscountPercent(quantity: number): number {
  if (quantity >= 25) return 15;
  if (quantity >= 10) return 10;
  if (quantity >= 5) return 5;
  return 0;
}

export function getBulkUnitPrice(basePrice: number, quantity: number): number {
  const pct = getBulkDiscountPercent(quantity);
  if (pct <= 0) return basePrice;
  return Math.max(1, Math.round(basePrice * (1 - pct / 100)));
}

export function getCartItemBulkDiscount(item: CartItem): number {
  const pct = getBulkDiscountPercent(item.quantity);
  if (pct <= 0) return 0;
  const lineRaw = item.product.price * item.quantity;
  const discountedLine = getBulkUnitPrice(item.product.price, item.quantity) * item.quantity;
  return Math.max(0, lineRaw - discountedLine);
}

export function calculateCartBulkDiscount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + getCartItemBulkDiscount(item), 0);
}

// =============================================================================
// 2. BANGLADESH COURIER & DELIVERY ETA CALCULATOR
// =============================================================================
export const COURIER_PARTNERS: Array<{
  id: CourierPartner;
  label: string;
  speedBonusDays: number;
  note: string;
}> = [
  {
    id: 'Steadfast',
    label: 'Steadfast Courier',
    speedBonusDays: 0,
    note: 'Cash on Delivery & campus gate pickup nationwide',
  },
  {
    id: 'Pathao',
    label: 'Pathao Parcel',
    speedBonusDays: 0,
    note: 'Priority express hubs across Dhaka Metro & divisional cities',
  },
  {
    id: 'RedX',
    label: 'RedX Express',
    speedBonusDays: 0,
    note: 'Tracked parcel hubs with LiPo-safe ground transport',
  },
];

export const BD_DELIVERY_ZONES: BdDeliveryZone[] = [
  { id: 'dhaka-metro', name: 'Dhaka Metro', fee: 80, etaDaysMin: 1, etaDaysMax: 1, areaType: 'Dhaka Metro' },
  { id: 'savar', name: 'Savar / Ashulia (Suburb)', fee: 110, etaDaysMin: 1, etaDaysMax: 2, areaType: 'Dhaka Suburbs' },
  { id: 'gazipur', name: 'Gazipur / IUT / DUET (Suburb)', fee: 110, etaDaysMin: 1, etaDaysMax: 2, areaType: 'Dhaka Suburbs' },
  { id: 'narayanganj', name: 'Narayanganj (Suburb)', fee: 110, etaDaysMin: 1, etaDaysMax: 2, areaType: 'Dhaka Suburbs' },
  { id: 'keraniganj', name: 'Keraniganj (Suburb)', fee: 110, etaDaysMin: 1, etaDaysMax: 2, areaType: 'Dhaka Suburbs' },
  { id: 'chattogram', name: 'Chattogram (CUET / IIUC)', fee: 150, etaDaysMin: 2, etaDaysMax: 3, areaType: 'Nationwide' },
  { id: 'sylhet', name: 'Sylhet (SUST)', fee: 150, etaDaysMin: 2, etaDaysMax: 3, areaType: 'Nationwide' },
  { id: 'rajshahi', name: 'Rajshahi (RUET)', fee: 150, etaDaysMin: 2, etaDaysMax: 3, areaType: 'Nationwide' },
  { id: 'khulna', name: 'Khulna (KUET)', fee: 150, etaDaysMin: 2, etaDaysMax: 3, areaType: 'Nationwide' },
  { id: 'rangpur', name: 'Rangpur', fee: 150, etaDaysMin: 2, etaDaysMax: 4, areaType: 'Nationwide' },
  { id: 'barishal', name: 'Barishal', fee: 150, etaDaysMin: 2, etaDaysMax: 4, areaType: 'Nationwide' },
  { id: 'mymensingh', name: 'Mymensingh', fee: 150, etaDaysMin: 2, etaDaysMax: 3, areaType: 'Nationwide' },
  { id: 'cumilla', name: 'Cumilla / Bogura / Jashore', fee: 150, etaDaysMin: 2, etaDaysMax: 4, areaType: 'Nationwide' },
];

export function resolveDeliveryZone(districtOrZone: string): BdDeliveryZone {
  const normalized = (districtOrZone || '').trim().toLowerCase();
  const exact = BD_DELIVERY_ZONES.find(
    (z) => z.name.toLowerCase() === normalized || z.id.toLowerCase() === normalized
  );
  if (exact) return exact;
  if (normalized.includes('dhaka') && !normalized.includes('suburb') && !normalized.includes('savar')) {
    return BD_DELIVERY_ZONES[0];
  }
  if (
    normalized.includes('savar') ||
    normalized.includes('gazipur') ||
    normalized.includes('narayanganj') ||
    normalized.includes('keraniganj') ||
    normalized.includes('suburb')
  ) {
    return (
      BD_DELIVERY_ZONES.find((z) => normalized.includes(z.id)) ||
      BD_DELIVERY_ZONES[1]
    );
  }
  const byCity = BD_DELIVERY_ZONES.find((z) => normalized.includes(z.id));
  if (byCity) return byCity;
  return {
    id: 'nationwide',
    name: districtOrZone || 'Outside Dhaka',
    fee: 150,
    etaDaysMin: 2,
    etaDaysMax: 4,
    areaType: 'Nationwide',
  };
}

function getDhakaNow(): Date {
  try {
    const str = new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' });
    return new Date(str);
  } catch {
    return new Date();
  }
}

export function getZoneDeliveryQuote(
  districtOrZone: string,
  courier: CourierPartner = 'Steadfast'
): {
  zone: BdDeliveryZone;
  courier: CourierPartner;
  fee: number;
  etaWindowLabel: string;
  dispatchNote: string;
} {
  const zone = resolveDeliveryZone(districtOrZone);
  const now = getDhakaNow();
  const hour = now.getHours();
  // Orders before 4:00 PM Dhaka time dispatch same business day
  const dispatchDelayDays = hour >= 16 ? 1 : 0;

  const minDate = new Date(now);
  minDate.setDate(now.getDate() + zone.etaDaysMin + dispatchDelayDays);
  const maxDate = new Date(now);
  maxDate.setDate(now.getDate() + zone.etaDaysMax + dispatchDelayDays);

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  const etaWindowLabel =
    zone.etaDaysMin === zone.etaDaysMax
      ? `${fmt(minDate)} (${zone.etaDaysMin + dispatchDelayDays === 1 ? 'Next Day' : `${zone.etaDaysMin + dispatchDelayDays} Days`})`
      : `${fmt(minDate)} – ${fmt(maxDate)}`;

  const dispatchNote =
    hour >= 16
      ? 'Past 4 PM cutoff — dispatches next morning from Dhaka Hub'
      : 'Order before 4:00 PM BST for same-day Dhaka Lab dispatch';

  return {
    zone,
    courier,
    fee: zone.fee,
    etaWindowLabel,
    dispatchNote,
  };
}

// =============================================================================
// 3. SMART SEARCH WITH BANGLISH / TRANSLITERATION & FUZZY TYPOS
// =============================================================================
const BANGLISH_SYNONYMS: Array<[string, string[]]> = [
  ['tar', ['wire', 'jumper', 'cable', 'dupont', 'silicone']],
  ['chaka', ['wheel', 'mecanum', 'rover', 'chassis', '4wd', 'omni']],
  ['bat', ['lipo', 'battery', 'bms', '3s', '4s', 'cell']],
  ['btry', ['lipo', 'battery', 'bms', '3s', '4s']],
  ['batery', ['lipo', 'battery', 'bms', '3s', '4s']],
  ['ব্যাটারি', ['lipo', 'battery', 'bms', 'power']],
  ['চাকা', ['wheel', 'mecanum', 'rover', 'chassis']],
  ['তার', ['wire', 'cable', 'logic', 'connector']],
  ['মোটর', ['motor', 'servo', 'stepper', 'brushless', 'driver']],
  ['সার্ভো', ['servo', 'mg996r', 'arm']],
  ['সেন্সর', ['sensor', 'lidar', 'ultrasonic', 'imu']],
  ['arudino', ['arduino', 'mega', 'uno', 'avr']],
  ['arduno', ['arduino', 'mega', 'uno']],
  ['audino', ['arduino', 'mega']],
  ['esp', ['esp32', 'wifi', 'ble', 's3']],
  ['raspi', ['raspberry', 'pi', 'sbc']],
  ['rasberry', ['raspberry', 'pi']],
  ['sonar', ['ultrasonic', 'hcsr04', 'distance']],
  ['lipo', ['battery', '3s', '2200mah', 'bms', 'xt60']],
  ['hat', ['arm', '6dof', 'gripper', 'servo']],
  ['iron', ['soldering', 'ts101', 'usb-c']],
  ['tatal', ['soldering', 'ts101']],
  ['regulator', ['buck', 'xl4015', 'step-down', '5v']],
  ['screen', ['oled', 'display', 'i2c', 'ssd1306']],
  ['display', ['oled', '0.96', 'i2c']],
];

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

export function matchesSmartHardwareSearch(product: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    product.name,
    product.sku,
    product.id,
    product.category,
    product.categoryLabel,
    product.shortDesc,
    product.tag ?? '',
    ...product.specs.map((s) => `${s.label} ${s.value}`),
    ...(product.variants ?? []),
  ]
    .join(' ')
    .toLowerCase();

  if (haystack.includes(q)) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  const haystackWords = haystack.split(/[^a-z0-9.\-]+/).filter((w) => w.length >= 2);

  return tokens.every((token) => {
    if (haystack.includes(token)) return true;

    // Banglish / typo alias expansion
    for (const [alias, expansions] of BANGLISH_SYNONYMS) {
      if (token === alias || (token.length >= 3 && alias.startsWith(token))) {
        if (expansions.some((exp) => haystack.includes(exp))) return true;
      }
    }

    // Typo tolerance for words >= 4 chars (max edit distance 1 for len <=5, 2 for len >=6)
    if (token.length >= 4) {
      const maxDist = token.length >= 6 ? 2 : 1;
      for (const word of haystackWords) {
        if (Math.abs(word.length - token.length) > maxDist) continue;
        if (levenshtein(token, word) <= maxDist) return true;
      }
    }
    return false;
  });
}

// =============================================================================
// 4. INTERACTIVE DATASHEET & PINOUT VIEWER
// =============================================================================
const CURATED_DATASHEETS: Record<string, ProductDatasheetInfo> = {
  'esp32-s3-devkit': {
    summary: 'Dual-core Xtensa LX7 @ 240 MHz with native USB-OTG, Wi-Fi 4, Bluetooth 5 LE, and 8MB Octal PSRAM.',
    supplyVoltage: '5V via USB-C / 5V pin or regulated 3.3V',
    logicLevel: '3.3V CMOS (NOT 5V tolerant)',
    typicalCurrent: '85 mA active Wi-Fi · 240 mA TX peak',
    safetyWarning: 'Never apply 5V directly to GPIO pins. Use a logic level shifter for 5V sensors like HC-SR04.',
    pins: [
      { pin: '3V3', name: '3.3V Out', functionName: 'Regulated Supply', voltage: '3.3V / 500mA max', note: 'Powers external I2C/SPI 3.3V sensors' },
      { pin: '5V / VIN', name: 'VBUS Input', functionName: 'USB / External 5V', voltage: '4.75V – 5.25V', note: 'Feeds onboard 3.3V LDO regulator' },
      { pin: 'GPIO 8', name: 'I2C SDA', functionName: 'Default I2C Data', voltage: '3.3V Logic', note: 'Use 4.7k pull-up if long wires' },
      { pin: 'GPIO 9', name: 'I2C SCL', functionName: 'Default I2C Clock', voltage: '3.3V Logic', note: '400 kHz Fast I2C ready' },
      { pin: 'GPIO 11–13', name: 'SPI Bus', functionName: 'MOSI / SCK / MISO', voltage: '3.3V Logic', note: 'High-speed SD, TFT, LoRa SPI' },
      { pin: 'GPIO 43/44', name: 'UART0', functionName: 'TXD0 / RXD0', voltage: '3.3V Logic', note: 'USB-UART bridge / debug console' },
    ],
  },
  'arduino-mega-2560': {
    summary: 'ATmega2560 8-bit AVR MCU featuring 54 digital I/O, 16 analog inputs, 15 PWM outputs, and 4 hardware UARTs.',
    supplyVoltage: '7–12V via DC Jack / VIN, or 5V USB',
    logicLevel: '5.0V TTL',
    typicalCurrent: '50 mA idle (20 mA max per I/O pin)',
    safetyWarning: 'Total current across all GPIO pins must not exceed 200 mA. Power servos via external buck converter.',
    pins: [
      { pin: 'VIN', name: 'Barrel / VIN', functionName: 'Unregulated Input', voltage: '7V – 12V DC', note: 'Avoid >12V to prevent LDO overheating' },
      { pin: '5V', name: '5V Bus', functionName: 'Regulated 5V Rail', voltage: '5.0V / 800mA', note: 'Do not drive motors directly from 5V pin' },
      { pin: 'Pin 20 / 21', name: 'SDA / SCL', functionName: 'Hardware I2C', voltage: '5V Logic', note: 'Onboard 10k pull-ups installed' },
      { pin: 'Pin 14–19', name: 'TX1–3 / RX1–3', functionName: 'Hardware Serial 1–3', voltage: '5V Logic', note: 'Ideal for GPS, LiDAR, Bluetooth' },
      { pin: 'Pin 50–53', name: 'MISO/MOSI/SCK/SS', functionName: 'Hardware SPI', voltage: '5V Logic', note: 'Also duplicated on 6-pin ICSP header' },
    ],
  },
  'rplidar-a1m8': {
    summary: '360° 2D Laser Triangulation Scanner delivering up to 8000 samples/sec for ROS2 & SLAM autonomous navigation.',
    supplyVoltage: '5.0V DC regulated (±0.2V)',
    logicLevel: '3.3V UART (115200 baud)',
    typicalCurrent: '350 mA scanning (500 mA motor startup surge)',
    safetyWarning: 'Motor startup draws ~500mA peak. Do not power from Raspberry Pi GPIO 5V rail under heavy USB load.',
    pins: [
      { pin: '5V', name: 'VCC_5V', functionName: 'Scanner & Motor Power', voltage: '5.0V / 500mA+', note: 'Use clean 5V buck rail' },
      { pin: 'GND', name: 'Ground', functionName: 'Common Reference', voltage: '0V', note: 'Share GND with MCU/Pi' },
      { pin: 'TX', name: 'UART TX', functionName: 'Scan Data Output', voltage: '3.3V Logic', note: 'Connect to host RX' },
      { pin: 'RX', name: 'UART RX', functionName: 'Command Input', voltage: '3.3V Logic', note: 'Connect to host TX' },
      { pin: 'MOTOCTL', name: 'PWM Motor Enable', functionName: 'Speed Control', voltage: '3.3V–5V PWM', note: '25 kHz PWM adjusts scan Hz' },
    ],
  },
  'bts7960-43a-driver': {
    summary: 'Dual BTN7960B H-Bridge Motor Driver supporting up to 43A peak current and 25 kHz PWM for battle/soccer bots.',
    supplyVoltage: '6.0V – 27.0V DC Motor Rail (B+ / B-)',
    logicLevel: '3.3V & 5V TTL compatible (VCC = 5V)',
    typicalCurrent: 'Logic 15 mA · Motor Load up to 43A peak',
    safetyWarning: 'Always wire a 40A–50A blade fuse on B+ and verify polarity — reverse polarity permanently damages H-bridge.',
    pins: [
      { pin: 'B+ / B-', name: 'Battery In', functionName: 'High-Current LiPo Rail', voltage: '6V – 27V DC', note: 'Use 12AWG silicone wire for >25A' },
      { pin: 'M+ / M-', name: 'Motor Out', functionName: 'H-Bridge Output', voltage: 'PWM B+ Rail', note: 'Solder 0.1uF noise caps on motor leads' },
      { pin: 'VCC / GND', name: 'Logic Power', functionName: '74HC244 Buffer Supply', voltage: '5.0V DC', note: 'Tie GND cleanly to MCU GND' },
      { pin: 'RPWM / LPWM', name: 'Forward / Rev PWM', functionName: 'Speed Control', voltage: '3.3V – 5V PWM', note: 'Drive one LOW while pulsing the other' },
      { pin: 'R_EN / L_EN', name: 'Half-Bridge Enable', functionName: 'Active High Enable', voltage: '3.3V – 5V', note: 'Tie together to single GPIO to enable' },
    ],
  },
  '3s-2200mah-lipo': {
    summary: '11.1V nominal (12.6V full) 3S1P Lithium-Polymer pack rated 35C continuous (77A) with factory XT60 plug.',
    supplyVoltage: '9.9V min cutoff – 12.6V full charge',
    logicLevel: 'Analog Power Rail (Use Buck Converter for 5V)',
    typicalCurrent: '77A continuous / 132A burst',
    safetyWarning: 'Never discharge below 3.3V/cell (9.9V total) and never charge unattended without a 3S balance charger.',
    pins: [
      { pin: 'XT60 Red (+)', name: 'Main Positive', functionName: 'High-Current Discharge', voltage: '+11.1V nom', note: 'Add inline fuse for competition bots' },
      { pin: 'XT60 Black (-)', name: 'Main Negative', functionName: 'Common Ground', voltage: '0V', note: 'Common system GND reference' },
      { pin: 'JST-XH 4P', name: 'Balance Lead', functionName: 'B-, C1, C2, B+ Cell Taps', voltage: '0V / 3.7 / 7.4 / 11.1V', note: 'For balance charger or LiPo buzzer' },
    ],
  },
};

export function getProductPinoutAndDatasheet(product: Product): ProductDatasheetInfo {
  if (CURATED_DATASHEETS[product.id]) {
    return CURATED_DATASHEETS[product.id];
  }

  const specsText = product.specs.map((s) => `${s.label}: ${s.value}`).join(' · ');
  const voltageSpec =
    product.specs.find((s) => /volt|supply|input|power/i.test(s.label))?.value || '5V / 3.3V DC';
  const isPower = product.category === 'power';
  const isMotor = product.category === 'motors' || product.category === 'robotics-kits';
  const isSensor = product.category === 'sensors' || product.category === 'components';

  const genericPins: PinoutPin[] = isPower
    ? [
        { pin: 'IN+ / IN-', name: 'Input Rail', functionName: 'DC Supply In', voltage: voltageSpec, note: 'Check polarity before energizing' },
        { pin: 'OUT+ / OUT-', name: 'Regulated Out', functionName: 'Load Output', voltage: '5V / Adj DC', note: 'Verify Vout with multimeter before MCU' },
        { pin: 'GND', name: 'Common Ground', functionName: 'Reference', voltage: '0V', note: 'Star-ground MCU and power grounds' },
      ]
    : isMotor
    ? [
        { pin: 'V+ / GND', name: 'Actuator Rail', functionName: 'Motor Power', voltage: voltageSpec, note: 'Use external Buck/LiPo rail' },
        { pin: 'PWM / SIG', name: 'Control Signal', functionName: 'Step / Angle / Duty', voltage: '3.3V – 5V Logic', note: 'Connect to hardware PWM GPIO' },
        { pin: 'DIR / EN', name: 'Direction / Enable', functionName: 'Digital Control', voltage: '3.3V – 5V Logic', note: 'Common GND required with MCU' },
      ]
    : isSensor
    ? [
        { pin: 'VCC', name: 'Power Supply', functionName: 'Module Supply', voltage: voltageSpec, note: 'Decouple with 100nF near sensor' },
        { pin: 'GND', name: 'Ground', functionName: 'Reference', voltage: '0V', note: 'Tie to MCU GND' },
        { pin: 'SDA / TRIG', name: 'Signal A', functionName: 'I2C Data / Trigger', voltage: '3.3V – 5V', note: 'Check logic compatibility' },
        { pin: 'SCL / ECHO', name: 'Signal B', functionName: 'I2C Clock / Echo', voltage: '3.3V – 5V', note: 'Use 1k/2k divider if 5V Echo -> 3.3V MCU' },
      ]
    : [
        { pin: 'VCC / 5V', name: 'Supply Input', functionName: 'Main Power', voltage: voltageSpec, note: 'Clean regulated DC input' },
        { pin: 'GND', name: 'Ground', functionName: 'Reference', voltage: '0V', note: 'Common system ground' },
        { pin: 'I/O BUS', name: 'Interface', functionName: 'GPIO / USB / UART', voltage: '3.3V / 5V', note: 'Refer to printed board silkscreen' },
      ];

  return {
    summary: `${product.name} (${product.sku}) — ${product.shortDesc}`,
    supplyVoltage: voltageSpec,
    logicLevel: specsText.toLowerCase().includes('3.3v') ? '3.3V Logic' : '3.3V / 5V Compatible',
    typicalCurrent: isMotor ? '500 mA – 5 A load dependent' : isPower ? 'High-efficiency DC stage' : '25 mA – 180 mA',
    safetyWarning:
      'Double-check VCC/GND polarity on the silkscreen before powering on. Isolate inductive motor rails from sensitive MCU ADCs.',
    pins: genericPins,
  };
}

export function downloadProductSpecSheet(product: Product): void {
  if (typeof document === 'undefined') return;
  const ds = getProductPinoutAndDatasheet(product);
  const lines = [
    `ROBOTERA BD — HARDWARE DATASHEET & PINOUT REFERENCE`,
    `====================================================`,
    `Product : ${product.name}`,
    `SKU     : ${product.sku}`,
    `Category: ${product.categoryLabel}`,
    `Price   : BDT ${product.price.toLocaleString()} (Bulk 5+: BDT ${getBulkUnitPrice(product.price, 5)}, 10+: BDT ${getBulkUnitPrice(product.price, 10)}, 25+: BDT ${getBulkUnitPrice(product.price, 25)})`,
    ``,
    `OVERVIEW`,
    `--------`,
    ds.summary,
    ``,
    `ELECTRICAL PARAMETERS`,
    `---------------------`,
    `Supply Voltage  : ${ds.supplyVoltage}`,
    `Logic Level     : ${ds.logicLevel}`,
    `Typical Current : ${ds.typicalCurrent}`,
    `Safety Warning  : ${ds.safetyWarning}`,
    ``,
    `SPECIFICATIONS`,
    `--------------`,
    ...product.specs.map((s) => `- ${s.label}: ${s.value}`),
    ``,
    `PINOUT REFERENCE`,
    `----------------`,
    ...ds.pins.map((p) => `${p.pin.padEnd(14)} | ${p.name.padEnd(16)} | ${p.voltage.padEnd(16)} | ${p.functionName} (${p.note})`),
    ``,
    `Support: Dhaka Lab · 7-Day Bench-Tested DOA Replacement`,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${product.sku}-Pinout-Spec-RoboteraBD.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// =============================================================================
// 5. SMART COMPATIBLE ACCESSORIES ("WORKS WITH THIS")
// =============================================================================
export function getSmartCompatibleAccessories(
  product: Product,
  allProducts: Product[]
): Array<{ product: Product; reason: string }> {
  const candidates = allProducts.filter((p) => p.id !== product.id && p.stock > 0);
  const results: Array<{ product: Product; reason: string }> = [];

  const pushIfFound = (idOrPred: string | ((p: Product) => boolean), reason: string) => {
    const found =
      typeof idOrPred === 'string'
        ? candidates.find((p) => p.id === idOrPred)
        : candidates.find(idOrPred);
    if (found && !results.some((r) => r.product.id === found.id)) {
      results.push({ product: found, reason });
    }
  };

  if (product.category === 'microcontrollers') {
    pushIfFound('oled-096-i2c', 'I2C Display');
    pushIfFound('hcsr04-ultrasonic', 'Obstacle Sensor');
    pushIfFound('mpu6050-bno085-imu', '9-DOF IMU');
    pushIfFound('usb-logic-analyzer-8ch', 'Bus Debug');
    pushIfFound('xl4015-buck-5a', '5V Power Rail');
  } else if (product.category === 'motors' || product.category === 'robotics-kits') {
    pushIfFound('3s-2200mah-lipo', '11.1V Power');
    pushIfFound('bts7960-43a-driver', '43A Driver');
    pushIfFound('xl4015-buck-5a', '5V Servo Rail');
    pushIfFound('esp32-s3-devkit', 'MCU Controller');
    pushIfFound('4s-40a-bms', 'Pack Protection');
  } else if (product.category === 'sensors') {
    pushIfFound('esp32-s3-devkit', '3.3V MCU Host');
    pushIfFound('arduino-mega-2560', '5V Controller');
    pushIfFound('oled-096-i2c', 'Live Readout');
    pushIfFound('usb-logic-analyzer-8ch', 'Signal Trace');
  } else if (product.category === 'power') {
    pushIfFound('xl4015-buck-5a', '5V Step-Down');
    pushIfFound('4s-40a-bms', 'BMS Guard');
    pushIfFound('bts7960-43a-driver', 'High-Amp Load');
    pushIfFound('ts101-smart-iron', 'XT60 Soldering');
  } else {
    pushIfFound('esp32-s3-devkit', 'Controller');
    pushIfFound('xl4015-buck-5a', 'Power Supply');
    pushIfFound('usb-logic-analyzer-8ch', 'Bench Debug');
  }

  for (const p of candidates) {
    if (results.length >= 4) break;
    if (!results.some((r) => r.product.id === p.id) && p.category !== product.category) {
      results.push({ product: p, reason: 'Lab Match' });
    }
  }

  return results.slice(0, 4);
}

// =============================================================================
// 5B. MICROCONTROLLER COMPATIBILITY FILTERING
// =============================================================================
export interface McuCompatibilityOption {
  id: McuCompatibilityId;
  label: string;
  shortLabel: string;
  voltageHint: string;
}

export const MCU_COMPATIBILITY_PLATFORMS: McuCompatibilityOption[] = [
  {
    id: 'esp32',
    label: 'ESP32 / ESP32-S3',
    shortLabel: 'ESP32',
    voltageHint: '3.3V Logic · WiFi/BLE',
  },
  {
    id: 'arduino',
    label: 'Arduino (Uno / Mega)',
    shortLabel: 'Arduino',
    voltageHint: '5V Logic · PWM/I2C',
  },
  {
    id: 'raspberry-pi',
    label: 'Raspberry Pi 4 / 5',
    shortLabel: 'Raspberry Pi',
    voltageHint: '3.3V GPIO · ROS2',
  },
  {
    id: 'stm32',
    label: 'STM32 (F4 / BlackPill)',
    shortLabel: 'STM32',
    voltageHint: '3.3V · CAN/SPI/FOC',
  },
  {
    id: 'jetson',
    label: 'NVIDIA Jetson',
    shortLabel: 'Jetson',
    voltageHint: 'USB / UART · Edge AI',
  },
];

export function isProductCompatibleWithMcu(
  product: Product,
  platformId: McuCompatibilityId
): boolean {
  const corpus = [
    product.id,
    product.sku,
    product.name,
    product.shortDesc,
    product.tag ?? '',
    ...product.specs.map((s) => `${s.label} ${s.value}`),
    ...(product.variants ?? []),
  ]
    .join(' ')
    .toLowerCase();

  // Microcontroller & SBC category items match their own ecosystem platform
  if (product.category === 'microcontrollers') {
    if (platformId === 'esp32') return corpus.includes('esp32');
    if (platformId === 'arduino') return corpus.includes('arduino') || corpus.includes('atmega');
    if (platformId === 'raspberry-pi') return corpus.includes('raspberry') || corpus.includes('rpi');
    if (platformId === 'stm32') return corpus.includes('stm32');
    if (platformId === 'jetson') return corpus.includes('jetson') || corpus.includes('orin');
    return false;
  }

  // Direct mention overrides generic heuristics
  if (platformId === 'esp32' && corpus.includes('esp32')) return true;
  if (platformId === 'arduino' && (corpus.includes('arduino') || corpus.includes('atmega'))) return true;
  if (platformId === 'raspberry-pi' && (corpus.includes('raspberry') || corpus.includes('ros2'))) return true;
  if (platformId === 'stm32' && (corpus.includes('stm32') || corpus.includes('simplefoc'))) return true;
  if (platformId === 'jetson' && (corpus.includes('jetson') || corpus.includes('ros2'))) return true;

  const supports33v =
    corpus.includes('3.3v') ||
    corpus.includes('3.0v') ||
    corpus.includes('3.3') ||
    corpus.includes('3.3v–5v') ||
    corpus.includes('3.3v-5v');
  const supports5v =
    corpus.includes('5v') ||
    corpus.includes('5.0v') ||
    corpus.includes('5.5v') ||
    corpus.includes('4.8v') ||
    corpus.includes('6v');
  const isStrict33vOnly = supports33v && !supports5v && !corpus.includes('usb');
  const isStrict5vOnly = corpus.includes('5v only') || (supports5v && !supports33v && corpus.includes('ttl'));

  if (product.category === 'wireless') {
    // 3.3V SPI radio modules (e.g. SX1278 LoRa) natively pair with 3.3V MCUs
    if (isStrict33vOnly) {
      return platformId === 'esp32' || platformId === 'raspberry-pi' || platformId === 'stm32';
    }
    return platformId !== 'jetson';
  }

  if (product.category === 'sensors') {
    if (isStrict5vOnly && (platformId === 'esp32' || platformId === 'raspberry-pi' || platformId === 'stm32')) {
      return false;
    }
    if (platformId === 'jetson') {
      // Jetson pairs natively with USB/UART LiDARs and sensor-fusion IMUs
      return corpus.includes('lidar') || corpus.includes('ros2') || corpus.includes('imu') || corpus.includes('usb');
    }
    return true;
  }

  if (product.category === 'displays') {
    return (
      corpus.includes('i2c') ||
      corpus.includes('spi') ||
      corpus.includes('uart') ||
      supports33v ||
      supports5v
    );
  }

  if (product.category === 'motors' || product.category === 'robotics-kits') {
    if (platformId === 'jetson') {
      // Jetson robotics builds use rovers, arms, and optical-isolated/high-current drivers
      return corpus.includes('rover') || corpus.includes('arm') || corpus.includes('bts7960') || corpus.includes('driver');
    }
    return true;
  }

  if (product.category === 'power' || product.category === 'tools') {
    return true;
  }

  return !isStrict33vOnly || platformId === 'esp32' || platformId === 'raspberry-pi' || platformId === 'stm32';
}

export function matchesCompatibilityFilter(
  product: Product,
  selectedMcus: McuCompatibilityId[]
): boolean {
  if (selectedMcus.length === 0) return true;
  return selectedMcus.some((mcu) => isProductCompatibleWithMcu(product, mcu));
}

// =============================================================================
// 6. SHAREABLE CART LINK ENCODER / DECODER
// =============================================================================
export function encodeSharedCartUrl(items: CartItem[]): string {
  if (typeof window === 'undefined') return '';
  const payload = items
    .filter((i) => i.quantity > 0)
    .map((item) => {
      const varIdx =
        item.variant && item.product.variants
          ? item.product.variants.indexOf(item.variant)
          : -1;
      return `${encodeURIComponent(item.product.sku)}:${item.quantity}${varIdx >= 0 ? `:${varIdx}` : ''}`;
    })
    .join(',');

  const url = new URL(window.location.href);
  url.searchParams.set('cart', payload);
  return url.toString();
}

export function decodeSharedCartParam(
  cartParam: string,
  catalog: Product[]
): CartItem[] {
  if (!cartParam.trim() || catalog.length === 0) return [];
  const entries = cartParam.split(',').filter(Boolean);
  const bySku = new Map(catalog.map((p) => [p.sku.toLowerCase(), p]));
  const byId = new Map(catalog.map((p) => [p.id.toLowerCase(), p]));
  const restored: CartItem[] = [];

  for (const entry of entries) {
    const [rawKey, rawQty, rawVarIdx] = entry.split(':');
    const key = decodeURIComponent(rawKey || '').trim().toLowerCase();
    const product = bySku.get(key) || byId.get(key);
    if (!product || product.stock <= 0) continue;

    const requestedQty = Math.max(1, parseInt(rawQty || '1', 10) || 1);
    const qty = Math.min(product.stock, requestedQty);
    const varIdx = rawVarIdx !== undefined ? parseInt(rawVarIdx, 10) : -1;
    const variant =
      product.variants && product.variants.length > 0
        ? product.variants[varIdx >= 0 && varIdx < product.variants.length ? varIdx : 0]
        : undefined;

    restored.push({ product, quantity: qty, variant });
  }
  return restored;
}

// =============================================================================
// 7. QUICK BOM / CSV PARSER
// =============================================================================
export interface BomMatchedRow {
  rawLine: string;
  requestedQty: number;
  product: Product | null;
  confidence: 'exact-sku' | 'name-match' | 'unmatched';
}

export function parseBomTextOrCsv(
  rawText: string,
  catalog: Product[]
): BomMatchedRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^sku\s*[,;\t]/i.test(l) && !/^#/.test(l));

  return lines.slice(0, 40).map((line) => {
    const parts = line.split(/[,;\t]+/).map((p) => p.trim()).filter(Boolean);
    let queryTerm = parts[0] || line;
    let qty = 1;

    if (parts.length >= 2) {
      const maybeQty = parseInt(parts[parts.length - 1], 10);
      if (!Number.isNaN(maybeQty) && maybeQty > 0) {
        qty = Math.min(100, maybeQty);
        queryTerm = parts.slice(0, parts.length - 1).join(' ');
      }
    } else {
      const trailingQty = line.match(/^(.*?)\s+(?:x|\*)?\s*(\d{1,3})$/i);
      if (trailingQty && trailingQty[1].trim().length >= 3) {
        queryTerm = trailingQty[1].trim();
        qty = Math.min(100, Math.max(1, parseInt(trailingQty[2], 10)));
      }
    }

    const qLower = queryTerm.toLowerCase();
    const exactSku = catalog.find(
      (p) => p.sku.toLowerCase() === qLower || p.id.toLowerCase() === qLower
    );
    if (exactSku) {
      return { rawLine: line, requestedQty: qty, product: exactSku, confidence: 'exact-sku' };
    }

    const nameMatch = catalog.find(
      (p) =>
        p.name.toLowerCase().includes(qLower) ||
        qLower
          .split(/\s+/)
          .filter((w) => w.length >= 3)
          .every((w) => p.name.toLowerCase().includes(w))
    );

    if (nameMatch) {
      return { rawLine: line, requestedQty: qty, product: nameMatch, confidence: 'name-match' };
    }

    return { rawLine: line, requestedQty: qty, product: null, confidence: 'unmatched' };
  });
}

// =============================================================================
// 8. UNIVERSITY / CAMPUS COMPETITION ROBOT BUILDS
// =============================================================================
export const CAMPUS_BOT_BUILDS: CampusBuildPreset[] = [
  {
    id: 'buet-ros2-slam-rover',
    title: 'ROS2 Autonomous SLAM Rover',
    university: 'BUET Robotics Society',
    competition: 'RoboCarnival Autonomous Nav',
    summary: '360° RPLIDAR mapping paired with a Raspberry Pi 5 brain, 9-DOF IMU odometry, and omnidirectional Mecanum chassis.',
    skus: [
      { sku: 'RBD-SEN-201', qty: 1, role: 'RPLIDAR A1M8 2D Scanner' },
      { sku: 'RBD-MCU-112', qty: 1, role: 'Raspberry Pi 5 8GB ROS2 Host' },
      { sku: 'RBD-KIT-409', qty: 1, role: '4WD Mecanum Rover Chassis' },
      { sku: 'RBD-SEN-214', qty: 1, role: 'BNO085 Sensor-Fusion IMU' },
      { sku: 'RBD-PWR-501', qty: 1, role: '3S 2200mAh 35C LiPo Battery' },
      { sku: 'RBD-PWR-512', qty: 1, role: 'XL4015 5A Regulated Logic Buck' },
    ],
  },
  {
    id: 'iut-soccer-bot',
    title: 'High-Torque RoboSoccer Striker',
    university: 'IUT Mechatronics & Robotics',
    competition: 'IUT Esonance / RoboSoccer',
    summary: 'Zero-latency ESP32-S3 BLE controller driving dual 43A H-bridge motor channels powered by a 35C XT60 LiPo pack.',
    skus: [
      { sku: 'RBD-MCU-104', qty: 1, role: 'ESP32-S3 Wi-Fi/BLE Receiver' },
      { sku: 'RBD-MTR-315', qty: 2, role: 'BTS7960 43A High-Amp Drivers' },
      { sku: 'RBD-KIT-409', qty: 1, role: 'Metal Mecanum Wheel Base' },
      { sku: 'RBD-PWR-501', qty: 1, role: '3S 2200mAh 35C LiPo Pack' },
      { sku: 'RBD-PWR-512', qty: 1, role: '5V Buck for Logic Isolation' },
    ],
  },
  {
    id: 'kuet-maze-arm',
    title: '6-DOF Pick & Place Manipulator',
    university: 'KUET Automation Lab',
    competition: 'Techfest Industrial Arm Task',
    summary: 'Arduino Mega inverse-kinematics controller coordinating six MG996R metal-gear servos with ultrasonic object detection.',
    skus: [
      { sku: 'RBD-KIT-401', qty: 1, role: '6-DOF CNC Aluminum Arm Frame' },
      { sku: 'RBD-MTR-302', qty: 6, role: 'MG996R High-Torque Servos (Bulk 5+ tier)' },
      { sku: 'RBD-MCU-108', qty: 1, role: 'Arduino Mega 2560 Controller' },
      { sku: 'RBD-SEN-205', qty: 1, role: 'HC-SR04 Object Distance Sensor' },
      { sku: 'RBD-PWR-512', qty: 2, role: 'Dual 5A Buck Regulators for Servo Rail' },
    ],
  },
  {
    id: 'bracu-bench-starter',
    title: 'Embedded Lab Bench & Debug Kit',
    university: 'BRACU / NSU EEE Lab',
    competition: 'Thesis & Capstone Prototyping',
    summary: 'Complete microcontroller prototyping station with ESP32-S3, OLED readout, 8-channel logic analyzer, and USB-C PD soldering iron.',
    skus: [
      { sku: 'RBD-MCU-104', qty: 2, role: 'ESP32-S3 Dual-Core DevKits' },
      { sku: 'RBD-DSP-601', qty: 2, role: '0.96" I2C OLED Telemetry Screens' },
      { sku: 'RBD-TLS-809', qty: 1, role: '24MHz 8-CH USB Logic Analyzer' },
      { sku: 'RBD-TLS-801', qty: 1, role: 'TS101 USB-C Smart Soldering Iron' },
    ],
  },
];

// =============================================================================
// 9. REAL-TIME CART HARDWARE COMPATIBILITY & POWER RAIL CHECK
// =============================================================================
export interface CartWiringDiagnostic {
  id: string;
  severity: 'warn' | 'tip' | 'ok';
  title: string;
  detail: string;
  recommendedProduct?: Product;
}

export interface CartWiringReport {
  status: 'verified' | 'attention';
  summary: string;
  diagnostics: CartWiringDiagnostic[];
}

export function analyzeCartWiringHealth(
  items: CartItem[],
  catalog: Product[]
): CartWiringReport | null {
  if (items.length === 0) return null;

  const cartIds = new Set(items.map((i) => i.product.id));
  const corpusFor = (p: Product) =>
    [p.id, p.sku, p.name, p.shortDesc, p.category, ...p.specs.map((s) => `${s.label} ${s.value}`)]
      .join(' ')
      .toLowerCase();

  const itemCorpora = items.map((i) => ({ item: i, text: corpusFor(i.product) }));

  const has33vMcu = itemCorpora.some(
    ({ item, text }) =>
      item.product.category === 'microcontrollers' &&
      (text.includes('esp32') || text.includes('raspberry') || text.includes('stm32') || text.includes('3.3v'))
  );
  const hasAnyMcu = itemCorpora.some(({ item }) => item.product.category === 'microcontrollers');
  const has5vActuatorOrServo = itemCorpora.some(
    ({ item, text }) =>
      text.includes('servo') ||
      text.includes('mg996') ||
      text.includes('5v') ||
      item.product.category === 'motors' ||
      item.product.category === 'robotics-kits'
  );
  const hasHeavyMotor = itemCorpora.some(
    ({ item, text }) =>
      item.product.category === 'motors' ||
      item.product.category === 'robotics-kits' ||
      text.includes('mecanum') ||
      text.includes('rover') ||
      text.includes('chassis')
  );
  const hasMotorDriver = itemCorpora.some(
    ({ text }) =>
      text.includes('driver') ||
      text.includes('bts7960') ||
      text.includes('h-bridge') ||
      text.includes('l298') ||
      text.includes('esc')
  );
  const hasBuckRegulator = itemCorpora.some(
    ({ text }) => text.includes('buck') || text.includes('xl4015') || text.includes('step-down') || text.includes('ubec')
  );
  const hasLipoPack = itemCorpora.some(
    ({ text }) =>
      (text.includes('lipo') || text.includes('3s') || text.includes('4s') || text.includes('battery')) &&
      !text.includes('bms')
  );
  const hasBmsGuard = itemCorpora.some(({ text }) => text.includes('bms') || text.includes('protection'));

  const findAvailable = (sku: string, fallbackPred: (p: Product) => boolean): Product | undefined => {
    const candidate =
      catalog.find((p) => p.sku === sku && p.stock > 0 && !cartIds.has(p.id)) ||
      catalog.find((p) => p.stock > 0 && !cartIds.has(p.id) && fallbackPred(p));
    return candidate;
  };

  const diagnostics: CartWiringDiagnostic[] = [];

  if ((has33vMcu || hasLipoPack) && has5vActuatorOrServo && !hasBuckRegulator) {
    diagnostics.push({
      id: 'missing-buck-rail',
      severity: 'warn',
      title: 'Isolate 5V Actuator Rail from Logic',
      detail: hasLipoPack
        ? 'Your LiPo pack runs above 5V. Add a 5A buck regulator to feed servos & MCU safely.'
        : '3.3V MCUs brown out when driving servos/motors from onboard pins. Power loads from a dedicated 5V buck.',
      recommendedProduct: findAvailable(
        'RBD-PWR-512',
        (p) => p.category === 'power' && /buck|xl4015|step/i.test(p.name)
      ),
    });
  }

  if (hasHeavyMotor && !hasMotorDriver && !itemCorpora.every(({ text }) => text.includes('servo') && !text.includes('rover'))) {
    diagnostics.push({
      id: 'missing-motor-driver',
      severity: 'warn',
      title: 'High-Current Motor Driver Recommended',
      detail: 'DC/rover motors draw surge currents beyond GPIO limits. Pair with an H-Bridge driver.',
      recommendedProduct: findAvailable(
        'RBD-MTR-315',
        (p) => p.category === 'motors' && /driver|bts7960|esc/i.test(p.name)
      ),
    });
  }

  if (hasLipoPack && !hasBmsGuard && !hasBuckRegulator) {
    diagnostics.push({
      id: 'lipo-safety',
      severity: 'tip',
      title: 'LiPo Over-Discharge Protection',
      detail: 'Guard lithium packs with a BMS board or voltage monitor to avoid below-cutoff cell damage.',
      recommendedProduct: findAvailable(
        'RBD-PWR-508',
        (p) => p.category === 'power' && /bms|monitor|meter/i.test(p.name)
      ),
    });
  }

  if (hasAnyMcu && !hasLipoPack && items.length >= 2 && !diagnostics.some((d) => d.id === 'missing-buck-rail')) {
    diagnostics.push({
      id: 'power-source-tip',
      severity: 'tip',
      title: 'Portable Power Source Check',
      detail: 'Running untethered? Pair a 3S XT60 LiPo pack if you are testing motors away from USB bench power.',
      recommendedProduct: findAvailable(
        'RBD-PWR-501',
        (p) => p.category === 'power' && /lipo|battery/i.test(p.name)
      ),
    });
  }

  if (diagnostics.length === 0) {
    return {
      status: 'verified',
      summary: 'Logic levels, power stages & selected SKUs look cleanly paired for bench testing.',
      diagnostics: [
        {
          id: 'all-clear',
          severity: 'ok',
          title: 'Rails & Interconnects Verified',
          detail: 'Share common GND across MCU, buck/power rails, and sensors before energizing.',
        },
      ],
    };
  }

  const hasWarn = diagnostics.some((d) => d.severity === 'warn');
  return {
    status: hasWarn ? 'attention' : 'verified',
    summary: hasWarn
      ? `${diagnostics.filter((d) => d.severity === 'warn').length} wiring safeguard suggestion for your build`
      : '1 helpful engineering bench tip for your cart',
    diagnostics: diagnostics.slice(0, 2),
  };
}


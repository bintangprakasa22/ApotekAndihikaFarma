export type TopsisCriterionCode =
  | 'K1'
  | 'K2'
  | 'K3'
  | 'K4'
  | 'K5'
  | 'K6'
  | 'K7'
  | 'K8'
  | 'K9'
  | 'K10';

export const TOPSIS_CRITERIA_CODES: TopsisCriterionCode[] = [
  'K1',
  'K2',
  'K3',
  'K4',
  'K5',
  'K6',
  'K7',
  'K8',
  'K9',
  'K10',
];

export function sortCriteriaByCode<T extends { code: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const na = parseInt(a.code.replace(/\D+/g, ''), 10) || 0;
    const nb = parseInt(b.code.replace(/\D+/g, ''), 10) || 0;
    return na - nb;
  });
}

export interface TopsisCriterionConfig {
  code: TopsisCriterionCode;
  name: string;
  type?: 'benefit' | 'cost';
  originalType: 'benefit' | 'cost';
  calculationType: 'benefit' | 'cost';
  weight: number;
  description: string;
}

export interface TopsisCandidateInput {
  medicineId: number;
  medicinePlu: string;
  medicineName: string;
  unit: string;
  rawSales: number;
  rawStock: number;
  rawLeadTime: number;
  rawExpiryMonths: number;
  rawPurchasePrice: number;
  rawStockRatio: number; // (%) stock / minStock * 100
  rawTxFrequency: number; // count of outgoing transactions
  rawMarginPercent: number; // (%) (selling - purchase) / selling * 100
  rawCategoryCriticality: number; // 1..5 derived from category code
  rawSalesValue: number; // (Rp) rawSales * sellingPrice
  // Optional manual score overrides (if null/undefined, auto-computed from raw values)
  overrideK1?: number;
  overrideK2?: number;
  overrideK3?: number;
  overrideK4?: number;
  overrideK5?: number;
  overrideK6?: number;
  overrideK7?: number;
  overrideK8?: number;
  overrideK9?: number;
  overrideK10?: number;
}

export interface TopsisAlternativeResult {
  medicineId: number;
  medicinePlu: string;
  medicineName: string;
  unit: string;
  rawSales: number;
  rawStock: number;
  rawLeadTime: number;
  rawExpiryMonths: number;
  rawPurchasePrice: number;
  rawStockRatio: number;
  rawTxFrequency: number;
  rawMarginPercent: number;
  rawCategoryCriticality: number;
  rawSalesValue: number;
  scoreK1: number;
  scoreK2: number;
  scoreK3: number;
  scoreK4: number;
  scoreK5: number;
  scoreK6: number;
  scoreK7: number;
  scoreK8: number;
  scoreK9: number;
  scoreK10: number;
  normK1: number;
  normK2: number;
  normK3: number;
  normK4: number;
  normK5: number;
  normK6: number;
  normK7: number;
  normK8: number;
  normK9: number;
  normK10: number;
  weightedK1: number;
  weightedK2: number;
  weightedK3: number;
  weightedK4: number;
  weightedK5: number;
  weightedK6: number;
  weightedK7: number;
  weightedK8: number;
  weightedK9: number;
  weightedK10: number;
  distancePositive: number;
  distanceNegative: number;
  preferenceValue: number;
  rank: number;
  priorityLabel: string;
}

export interface TopsisCalculationOutput {
  criteria: TopsisCriterionConfig[];
  divisors: Record<TopsisCriterionCode, number>;
  idealPositive: Record<TopsisCriterionCode, number>;
  idealNegative: Record<TopsisCriterionCode, number>;
  results: TopsisAlternativeResult[];
}

export interface CriterionScoreTier {
  score: 1 | 2 | 3 | 4 | 5;
  label: string;
  /** Lower bound (inclusive if minInclusive !== false) */
  min?: number;
  /** Upper bound (inclusive if maxInclusive !== false) */
  max?: number;
  minInclusive?: boolean;
  maxInclusive?: boolean;
  note?: string;
}

export interface CriterionScoreRuleConfig {
  code: TopsisCriterionCode;
  name: string;
  shortLabel: string;
  type: 'benefit' | 'cost';
  originalType: 'benefit' | 'cost';
  calculationType: 'benefit' | 'cost';
  defaultWeight: number;
  unit: string;
  description: string;
  directionNote: string;
  nullHandlingNote: string;
  allowNegative?: boolean;
  /** Ordered from score 1 to score 5 for documentation display */
  tiers: [
    CriterionScoreTier,
    CriterionScoreTier,
    CriterionScoreTier,
    CriterionScoreTier,
    CriterionScoreTier,
  ];
}

export interface CriterionScoreEvaluation {
  code: TopsisCriterionCode;
  shortLabel: string;
  rawValue: number;
  formattedValue: string;
  score: number;
  autoScore: number;
  tierLabel: string;
  isOverridden: boolean;
  explanation: string;
}

export const K9_CATEGORY_CRITICALITY_LEGEND: ReadonlyArray<{
  level: 1 | 2 | 3 | 4 | 5;
  label: string;
  categories: string;
}> = [
  { level: 5, label: 'Sangat Kritis', categories: 'Antibiotik (KAT-02) & Kronis/Metabolik (KAT-05)' },
  { level: 4, label: 'Kritis', categories: 'Analgesik (KAT-01) & Pernapasan/Flu (KAT-03)' },
  { level: 3, label: 'Sedang', categories: 'Saluran Pencernaan (KAT-04)' },
  { level: 2, label: 'Rendah', categories: 'Topikal (KAT-07) & Alkes/Ibu/Bayi (KAT-08)' },
  { level: 1, label: 'Sangat Rendah', categories: 'Vitamin, Suplemen, Herbal & Lainnya' },
];

/**
 * Konfigurasi terpusat aturan konversi nilai aktual -> skor 1–5 untuk seluruh kriteria K1–K10.
 * Kriteria Benefit (K1, K3, K7, K8, K9, K10) diproses sebagai BENEFIT (A+ = MAX, A- = MIN).
 * Kriteria Cost (K2, K4, K5, K6) diproses sebagai COST murni (A+ = MIN, A- = MAX) tanpa pembalikan skor.
 * Batas kontinu non-overlap digunakan agar nilai desimal maupun null/0 selalu tepat masuk ke 1 rentang.
 */
export const CRITERIA_SCORE_RULES: Record<TopsisCriterionCode, CriterionScoreRuleConfig> = {
  K1: {
    code: 'K1',
    name: 'Jumlah Penjualan',
    shortLabel: 'Jual',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 5,
    unit: 'unit',
    description: 'Benefit: volume penjualan/stok keluar obat pada periode analisis (makin tinggi makin baik).',
    directionNote: 'Benefit: makin banyak terjual → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0 dianggap 0 unit → Skor 1.',
    tiers: [
      { score: 1, label: '0–50', min: 0, max: 50, minInclusive: true, maxInclusive: true },
      { score: 2, label: '51–150', min: 50, max: 150, minInclusive: false, maxInclusive: true },
      { score: 3, label: '151–250', min: 150, max: 250, minInclusive: false, maxInclusive: true },
      { score: 4, label: '251–500', min: 250, max: 500, minInclusive: false, maxInclusive: true },
      { score: 5, label: '>500', min: 500, minInclusive: false },
    ],
  },
  K2: {
    code: 'K2',
    name: 'Sisa Stok Fisik',
    shortLabel: 'Stok',
    type: 'cost',
    originalType: 'cost',
    calculationType: 'cost',
    defaultWeight: 5,
    unit: 'unit',
    description: 'Cost murni: makin sedikit sisa stok fisik makin kecil skornya (diprioritaskan melalui A+ = MIN).',
    directionNote: 'Cost murni: makin kecil/habis stok → skor makin rendah (A+ = MIN).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0 dianggap 0 unit → Skor 1 (ideal A+).',
    tiers: [
      { score: 1, label: '0', max: 0, maxInclusive: true, note: 'Stok habis (ideal)' },
      { score: 2, label: '1–10', min: 0, max: 10, minInclusive: false, maxInclusive: true },
      { score: 3, label: '11–25', min: 10, max: 25, minInclusive: false, maxInclusive: true },
      { score: 4, label: '26–50', min: 25, max: 50, minInclusive: false, maxInclusive: true },
      { score: 5, label: '>50', min: 50, minInclusive: false },
    ],
  },
  K3: {
    code: 'K3',
    name: 'Lead Time',
    shortLabel: 'Lead Time',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 3,
    unit: 'hari',
    description: 'Benefit: lama waktu tunggu pengiriman supplier (makin lama makin perlu dipesan lebih awal).',
    directionNote: 'Benefit: makin lama waktu kirim → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0 dianggap 0 hari → Skor 1.',
    tiers: [
      { score: 1, label: '0–1', min: 0, max: 1, minInclusive: true, maxInclusive: true },
      { score: 2, label: '2–3', min: 1, max: 3, minInclusive: false, maxInclusive: true },
      { score: 3, label: '4–5', min: 3, max: 5, minInclusive: false, maxInclusive: true },
      { score: 4, label: '6–7', min: 5, max: 7, minInclusive: false, maxInclusive: true },
      { score: 5, label: '>7', min: 7, minInclusive: false },
    ],
  },
  K4: {
    code: 'K4',
    name: 'Masa Kedaluwarsa',
    shortLabel: 'ED',
    type: 'cost',
    originalType: 'cost',
    calculationType: 'cost',
    defaultWeight: 4,
    unit: 'bulan',
    description: 'Cost murni: makin pendek sisa masa kedaluwarsa batch terdekat makin kecil skornya (diprioritaskan melalui A+ = MIN).',
    directionNote: 'Cost murni: sisa ED makin pendek (≤3 bln) → skor makin rendah (A+ = MIN).',
    nullHandlingNote: 'Data tanggal ED kosong diestimasi 12 bln (Skor 3); nilai eksplisit 0 bln → Skor 1.',
    tiers: [
      { score: 1, label: '≤3', max: 3, maxInclusive: true, note: 'Mendekati ED (ideal)' },
      { score: 2, label: '4–6', min: 3, max: 6, minInclusive: false, maxInclusive: true },
      { score: 3, label: '7–12', min: 6, max: 12, minInclusive: false, maxInclusive: true },
      { score: 4, label: '13–24', min: 12, max: 24, minInclusive: false, maxInclusive: true },
      { score: 5, label: '>24', min: 24, minInclusive: false },
    ],
  },
  K5: {
    code: 'K5',
    name: 'Harga Beli',
    shortLabel: 'Harga Beli',
    type: 'cost',
    originalType: 'cost',
    calculationType: 'cost',
    defaultWeight: 2,
    unit: 'Rp',
    description: 'Cost murni: harga beli satuan lebih ekonomis bernilai skor lebih kecil (diprioritaskan melalui A+ = MIN).',
    directionNote: 'Cost murni: harga beli makin ekonomis (≤Rp5.000) → skor makin rendah (A+ = MIN).',
    nullHandlingNote: 'Nilai null/0 pada database diestimasi 78% harga jual; angka 0 murni → Skor 1.',
    tiers: [
      { score: 1, label: '≤5.000', max: 5_000, maxInclusive: true, note: 'Paling ekonomis (ideal)' },
      {
        score: 2,
        label: '5.001–20.000',
        min: 5_000,
        max: 20_000,
        minInclusive: false,
        maxInclusive: true,
      },
      {
        score: 3,
        label: '20.001–50.000',
        min: 20_000,
        max: 50_000,
        minInclusive: false,
        maxInclusive: true,
      },
      {
        score: 4,
        label: '50.001–100.000',
        min: 50_000,
        max: 100_000,
        minInclusive: false,
        maxInclusive: true,
      },
      { score: 5, label: '>100.000', min: 100_000, minInclusive: false },
    ],
  },
  K6: {
    code: 'K6',
    name: 'Rasio Stok vs Minimum',
    shortLabel: 'Rasio Stok',
    type: 'cost',
    originalType: 'cost',
    calculationType: 'cost',
    defaultWeight: 4,
    unit: '%',
    description: 'Cost murni: persentase stok terhadap batas minimum (makin defisit makin kecil skornya, diprioritaskan melalui A+ = MIN).',
    directionNote: 'Cost murni: makin defisit (<25%, termasuk 0%) → skor makin rendah (A+ = MIN).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0% dianggap 0% (defisit penuh) → Skor 1.',
    tiers: [
      { score: 1, label: '<25%', max: 25, maxInclusive: false, note: 'Termasuk 0% (ideal)' },
      { score: 2, label: '25–49.9%', min: 25, max: 50, minInclusive: true, maxInclusive: false },
      { score: 3, label: '50–74.9%', min: 50, max: 75, minInclusive: true, maxInclusive: false },
      { score: 4, label: '75–99.9%', min: 75, max: 100, minInclusive: true, maxInclusive: false },
      { score: 5, label: '≥100%', min: 100, minInclusive: true },
    ],
  },
  K7: {
    code: 'K7',
    name: 'Frekuensi Transaksi Keluar',
    shortLabel: 'Frekuensi',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 3,
    unit: 'kali',
    description:
      'Benefit: jumlah kejadian transaksi keluar pada periode analisis untuk mengukur konsistensi perputaran obat.',
    directionNote: 'Benefit: makin sering transaksi keluar → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0 dianggap 0 kali → Skor 1.',
    tiers: [
      { score: 1, label: '0–1', min: 0, max: 1, minInclusive: true, maxInclusive: true },
      { score: 2, label: '2–3', min: 1, max: 3, minInclusive: false, maxInclusive: true },
      { score: 3, label: '4–6', min: 3, max: 6, minInclusive: false, maxInclusive: true },
      { score: 4, label: '7–10', min: 6, max: 10, minInclusive: false, maxInclusive: true },
      { score: 5, label: '>10', min: 10, minInclusive: false },
    ],
  },
  K8: {
    code: 'K8',
    name: 'Margin Keuntungan',
    shortLabel: 'Margin',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 3,
    unit: '%',
    description:
      'Benefit: persentase margin harga jual terhadap harga beli untuk memprioritaskan obat bernilai tambah tinggi.',
    directionNote: 'Benefit: makin besar persentase margin → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/kosong → 0% (<5%) → Skor 1. Margin negatif tetap diproses → Skor 1.',
    allowNegative: true,
    tiers: [
      { score: 1, label: '<5%', max: 5, maxInclusive: false },
      { score: 2, label: '5–9.9%', min: 5, max: 10, minInclusive: true, maxInclusive: false },
      { score: 3, label: '10–14.9%', min: 10, max: 15, minInclusive: true, maxInclusive: false },
      { score: 4, label: '15–24.9%', min: 15, max: 25, minInclusive: true, maxInclusive: false },
      { score: 5, label: '≥25%', min: 25, minInclusive: true },
    ],
  },
  K9: {
    code: 'K9',
    name: 'Kekritisan Kategori Obat',
    shortLabel: 'Kekritisan',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 4,
    unit: 'level',
    description:
      'Benefit: tingkat urgensi klinis kategori obat (antibiotik & obat kronis mendapat skor tertinggi).',
    directionNote: 'Benefit: makin kritis kategori klinis → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/0 atau tidak dikenal dibulatkan ke Lv.1 → Skor 1.',
    tiers: [
      { score: 1, label: 'Lv.1', min: 1, max: 1, minInclusive: true, maxInclusive: true },
      { score: 2, label: 'Lv.2', min: 2, max: 2, minInclusive: true, maxInclusive: true },
      { score: 3, label: 'Lv.3', min: 3, max: 3, minInclusive: true, maxInclusive: true },
      { score: 4, label: 'Lv.4', min: 4, max: 4, minInclusive: true, maxInclusive: true },
      { score: 5, label: 'Lv.5', min: 5, max: 5, minInclusive: true, maxInclusive: true },
    ],
  },
  K10: {
    code: 'K10',
    name: 'Nilai Penjualan (Omzet)',
    shortLabel: 'Omzet',
    type: 'benefit',
    originalType: 'benefit',
    calculationType: 'benefit',
    defaultWeight: 2,
    unit: 'Rp',
    description:
      'Benefit: total nilai omzet stok keluar pada periode analisis (Rp) untuk mencegah kehilangan pendapatan akibat stockout.',
    directionNote: 'Benefit: makin tinggi omzet penjualan → skor makin tinggi (A+ = MAX).',
    nullHandlingNote: 'Nilai null/kosong atau ≤0 dianggap Rp 0 (<250.000) → Skor 1.',
    tiers: [
      { score: 1, label: '<250.000', max: 250_000, maxInclusive: false },
      {
        score: 2,
        label: '250.000–999.999',
        min: 250_000,
        max: 1_000_000,
        minInclusive: true,
        maxInclusive: false,
      },
      {
        score: 3,
        label: '1.000.000–2.999.999',
        min: 1_000_000,
        max: 3_000_000,
        minInclusive: true,
        maxInclusive: false,
      },
      {
        score: 4,
        label: '3.000.000–9.999.999',
        min: 3_000_000,
        max: 10_000_000,
        minInclusive: true,
        maxInclusive: false,
      },
      { score: 5, label: '≥10.000.000', min: 10_000_000, minInclusive: true },
    ],
  },
};

export const DEFAULT_TOPSIS_CRITERIA: TopsisCriterionConfig[] = TOPSIS_CRITERIA_CODES.map(
  (code) => {
    const r = CRITERIA_SCORE_RULES[code];
    return {
      code: r.code,
      name: r.name,
      type: r.type,
      originalType: r.type,
      calculationType: r.type,
      weight: r.defaultWeight,
      description: r.description,
    };
  },
);

const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

const numFmt0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const numFmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const numFmt2 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

function formatBoundarySafePercent(val: number, boundaries: number[]): string {
  if (Number.isInteger(val)) return `${val}%`;
  const nearBoundary = boundaries.some((b) => val >= b - 0.1 && val < b);
  return `${nearBoundary ? val.toFixed(2) : val.toFixed(1)}%`;
}

function normalizeRuleRawValue(code: TopsisCriterionCode, rawValue: number | null | undefined): number {
  const num = Number(rawValue ?? 0);
  if (!Number.isFinite(num)) return code === 'K9' ? 1 : 0;
  if (code === 'K9') return Math.max(1, Math.min(5, Math.round(num)));
  const rule = CRITERIA_SCORE_RULES[code];
  return rule.allowNegative ? num : Math.max(0, num);
}

/** Formatter tunggal untuk tampilan nilai aktual di tabel maupun tooltip konversi skor */
export function formatCriterionRawValue(
  code: TopsisCriterionCode,
  rawValue: number | null | undefined,
): string {
  const v = normalizeRuleRawValue(code, rawValue);
  switch (code) {
    case 'K1':
    case 'K2':
      return `${(Number.isInteger(v) ? numFmt0 : numFmt2).format(v)} unit`;
    case 'K3':
      return `${(Number.isInteger(v) ? numFmt0 : numFmt1).format(v)} hari`;
    case 'K4':
      return `${(Number.isInteger(v) ? numFmt0 : numFmt1).format(v)} bulan`;
    case 'K5':
    case 'K10':
      return idrFormatter.format(Math.round(v));
    case 'K6':
      return formatBoundarySafePercent(v, [25, 50, 75, 100]);
    case 'K7':
      return `${numFmt0.format(Math.round(v))} kali`;
    case 'K8':
      return formatBoundarySafePercent(v, [5, 10, 15, 25]);
    case 'K9':
      return `Lv.${Math.max(1, Math.min(5, Math.round(v)))}`;
  }
}

export function getCriterionRawValue(
  row: {
    rawSales?: number | null;
    rawStock?: number | null;
    rawLeadTime?: number | null;
    rawExpiryMonths?: number | null;
    rawPurchasePrice?: number | null;
    rawStockRatio?: number | null;
    rawTxFrequency?: number | null;
    rawMarginPercent?: number | null;
    rawCategoryCriticality?: number | null;
    rawSalesValue?: number | null;
  },
  code: TopsisCriterionCode,
): number {
  switch (code) {
    case 'K1':
      return normalizeRuleRawValue('K1', row.rawSales);
    case 'K2':
      return normalizeRuleRawValue('K2', row.rawStock);
    case 'K3':
      return normalizeRuleRawValue('K3', row.rawLeadTime);
    case 'K4':
      return normalizeRuleRawValue('K4', row.rawExpiryMonths);
    case 'K5':
      return normalizeRuleRawValue('K5', row.rawPurchasePrice);
    case 'K6':
      return normalizeRuleRawValue('K6', row.rawStockRatio);
    case 'K7':
      return normalizeRuleRawValue('K7', row.rawTxFrequency);
    case 'K8':
      return normalizeRuleRawValue('K8', row.rawMarginPercent);
    case 'K9':
      return normalizeRuleRawValue('K9', row.rawCategoryCriticality);
    case 'K10':
      return normalizeRuleRawValue('K10', row.rawSalesValue);
  }
}

function matchesTier(val: number, tier: CriterionScoreTier): boolean {
  const minOk =
    tier.min === undefined ? true : tier.minInclusive === false ? val > tier.min : val >= tier.min;
  const maxOk =
    tier.max === undefined ? true : tier.maxInclusive === false ? val < tier.max : val <= tier.max;
  return minOk && maxOk;
}

/**
 * Evaluasi tunggal nilai aktual -> skor 1–5 beserta label rentang dan teks penjelasan tooltip.
 * Sumber data ini digunakan bersama oleh perhitungan backend/frontend, tabel, dan tooltip.
 */
export function evaluateCriterionScore(
  code: TopsisCriterionCode,
  rawValue: number | null | undefined,
  overrideScore?: number | null,
): CriterionScoreEvaluation {
  const rule = CRITERIA_SCORE_RULES[code];
  const val = normalizeRuleRawValue(code, rawValue);
  const matched = rule.tiers.find((t) => matchesTier(val, t)) ?? rule.tiers[0];
  const formattedValue = formatCriterionRawValue(code, val);

  const hasValidOverride =
    typeof overrideScore === 'number' &&
    Number.isFinite(overrideScore) &&
    overrideScore >= 1 &&
    overrideScore <= 5;
  const finalOverride = hasValidOverride ? Math.round(overrideScore) : undefined;
  const isOverridden = finalOverride !== undefined && finalOverride !== matched.score;

  const explanation = isOverridden
    ? `${rule.shortLabel}: ${formattedValue} → otomatis ${matched.label} (Skor ${matched.score}) · diubah manual menjadi Skor ${code} = ${finalOverride}`
    : `${rule.shortLabel}: ${formattedValue} → masuk rentang ${matched.label} → Skor ${code} = ${matched.score}`;

  return {
    code,
    shortLabel: rule.shortLabel,
    rawValue: val,
    formattedValue,
    score: finalOverride ?? matched.score,
    autoScore: matched.score,
    tierLabel: matched.label,
    isOverridden,
    explanation,
  };
}

// Fungsi konversi skor 1–5 (seluruhnya terpusat di CRITERIA_SCORE_RULES)
export function scoreK1Sales(sales: number | null | undefined): number {
  return evaluateCriterionScore('K1', sales).score;
}

export function scoreK2Stock(stock: number | null | undefined): number {
  return evaluateCriterionScore('K2', stock).score;
}

export function scoreK3LeadTime(days: number | null | undefined): number {
  return evaluateCriterionScore('K3', days).score;
}

export function scoreK4ExpiryMonths(months: number | null | undefined): number {
  return evaluateCriterionScore('K4', months).score;
}

export function scoreK5PurchasePrice(price: number | null | undefined): number {
  return evaluateCriterionScore('K5', price).score;
}

export function scoreK6StockRatio(ratioPercent: number | null | undefined): number {
  return evaluateCriterionScore('K6', ratioPercent).score;
}

export function scoreK7TxFrequency(txCount: number | null | undefined): number {
  return evaluateCriterionScore('K7', txCount).score;
}

export function scoreK8MarginPercent(marginPercent: number | null | undefined): number {
  return evaluateCriterionScore('K8', marginPercent).score;
}

export function getCategoryCriticalityScore(categoryCode?: string | null): number {
  const code = (categoryCode || '').toUpperCase();
  if (code === 'KAT-02' || code === 'KAT-05') return 5; // Antibiotik & Kronis/Metabolik
  if (code === 'KAT-01' || code === 'KAT-03') return 4; // Analgesik & Pernapasan/Flu
  if (code === 'KAT-04') return 3; // Saluran Pencernaan
  if (code === 'KAT-07' || code === 'KAT-08') return 2; // Topikal & Alkes/Ibu/Bayi
  return 1; // Vitamin, Suplemen & Herbal / Lainnya
}

export function scoreK9CategoryCriticality(criticalityLevel: number | null | undefined): number {
  return evaluateCriterionScore('K9', criticalityLevel).score;
}

export function scoreK10SalesValue(salesValueRp: number | null | undefined): number {
  return evaluateCriterionScore('K10', salesValueRp).score;
}

export function getPriorityLabel(preferenceValue: number): string {
  if (preferenceValue >= 0.65) return 'Prioritas Tinggi (Segera Pesan)';
  if (preferenceValue >= 0.4) return 'Prioritas Sedang (Jadwalkan)';
  return 'Prioritas Rendah (Pantau)';
}

function round6(num: number): number {
  return Math.round(num * 1_000_000) / 1_000_000;
}

export function calculateTopsis(
  candidates: TopsisCandidateInput[],
  criteriaList: TopsisCriterionConfig[],
): TopsisCalculationOutput {
  if (candidates.length === 0) {
    throw new Error('Minimal diperlukan 1 obat kandidat untuk menjalankan perhitungan TOPSIS.');
  }

  const criteriaMap = new Map(criteriaList.map((c) => [c.code, c]));
  const orderedCriteria = DEFAULT_TOPSIS_CRITERIA.map(
    (def) => criteriaMap.get(def.code) || def,
  );

  // Tahap 1: Matriks Keputusan (X) - skor 1-5 untuk K1..K10
  const safeNum = (val: number, fallback = 0) => (Number.isFinite(val) ? val : fallback);
  const clampScore = (val: number) =>
    Number.isFinite(val) ? Math.max(1, Math.min(5, Math.round(val))) : 1;
  const hasOverride = (val?: number): val is number =>
    typeof val === 'number' && Number.isFinite(val) && val > 0;

  const scored = candidates.map((item) => {
    const rawSales = safeNum(item.rawSales, 0);
    const rawStock = safeNum(item.rawStock, 0);
    const rawLeadTime = safeNum(item.rawLeadTime, 0);
    const rawExpiryMonths = safeNum(item.rawExpiryMonths, 12);
    const rawPurchasePrice = safeNum(item.rawPurchasePrice, 0);
    const rawStockRatio = safeNum(item.rawStockRatio, 0);
    const rawTxFrequency = safeNum(item.rawTxFrequency, 0);
    const rawMarginPercent = safeNum(item.rawMarginPercent, 0);
    const rawCategoryCriticality = safeNum(item.rawCategoryCriticality, 1);
    const rawSalesValue = safeNum(item.rawSalesValue, 0);

    return {
      ...item,
      rawSales,
      rawStock,
      rawLeadTime,
      rawExpiryMonths,
      rawPurchasePrice,
      rawStockRatio,
      rawTxFrequency,
      rawMarginPercent,
      rawCategoryCriticality,
      rawSalesValue,
      scoreK1: hasOverride(item.overrideK1) ? clampScore(item.overrideK1) : scoreK1Sales(rawSales),
      scoreK2: hasOverride(item.overrideK2) ? clampScore(item.overrideK2) : scoreK2Stock(rawStock),
      scoreK3: hasOverride(item.overrideK3)
        ? clampScore(item.overrideK3)
        : scoreK3LeadTime(rawLeadTime),
      scoreK4: hasOverride(item.overrideK4)
        ? clampScore(item.overrideK4)
        : scoreK4ExpiryMonths(rawExpiryMonths),
      scoreK5: hasOverride(item.overrideK5)
        ? clampScore(item.overrideK5)
        : scoreK5PurchasePrice(rawPurchasePrice),
      scoreK6: hasOverride(item.overrideK6)
        ? clampScore(item.overrideK6)
        : scoreK6StockRatio(rawStockRatio),
      scoreK7: hasOverride(item.overrideK7)
        ? clampScore(item.overrideK7)
        : scoreK7TxFrequency(rawTxFrequency),
      scoreK8: hasOverride(item.overrideK8)
        ? clampScore(item.overrideK8)
        : scoreK8MarginPercent(rawMarginPercent),
      scoreK9: hasOverride(item.overrideK9)
        ? clampScore(item.overrideK9)
        : scoreK9CategoryCriticality(rawCategoryCriticality),
      scoreK10: hasOverride(item.overrideK10)
        ? clampScore(item.overrideK10)
        : scoreK10SalesValue(rawSalesValue),
    };
  });

  const scoreKey = (code: TopsisCriterionCode) =>
    `score${code}` as
      | 'scoreK1'
      | 'scoreK2'
      | 'scoreK3'
      | 'scoreK4'
      | 'scoreK5'
      | 'scoreK6'
      | 'scoreK7'
      | 'scoreK8'
      | 'scoreK9'
      | 'scoreK10';

  // Pembagi normalisasi: sqrt(sum(x_ij^2))
  const rawDivisors = {} as Record<TopsisCriterionCode, number>;
  for (const code of TOPSIS_CRITERIA_CODES) {
    const k = scoreKey(code);
    rawDivisors[code] = Math.sqrt(scored.reduce((acc, r) => acc + r[k] ** 2, 0)) || 1;
  }

  // Tahap 2 & 3: Normalisasi (R) dan Normalisasi Terbobot (Y)
  const weightByCode = Object.fromEntries(
    orderedCriteria.map((c) => [c.code, c.weight]),
  ) as Record<TopsisCriterionCode, number>;

  const weightedRows = scored.map((r) => {
    const norm = {} as Record<TopsisCriterionCode, number>;
    const weighted = {} as Record<TopsisCriterionCode, number>;
    for (const code of TOPSIS_CRITERIA_CODES) {
      const k = scoreKey(code);
      const nVal = r[k] / rawDivisors[code];
      norm[code] = nVal;
      weighted[code] = nVal * weightByCode[code];
    }

    return {
      ...r,
      normK1: round6(norm.K1),
      normK2: round6(norm.K2),
      normK3: round6(norm.K3),
      normK4: round6(norm.K4),
      normK5: round6(norm.K5),
      normK6: round6(norm.K6),
      normK7: round6(norm.K7),
      normK8: round6(norm.K8),
      normK9: round6(norm.K9),
      normK10: round6(norm.K10),
      weightedK1: round6(weighted.K1),
      weightedK2: round6(weighted.K2),
      weightedK3: round6(weighted.K3),
      weightedK4: round6(weighted.K4),
      weightedK5: round6(weighted.K5),
      weightedK6: round6(weighted.K6),
      weightedK7: round6(weighted.K7),
      weightedK8: round6(weighted.K8),
      weightedK9: round6(weighted.K9),
      weightedK10: round6(weighted.K10),
    };
  });

  // Tahap 4 & 5: Solusi Ideal Positif (A+) dan Negatif (A-) sesuai sifat murni masing-masing kriteria
  // Benefit (K1, K3, K7, K8, K9, K10): A+ = MAX(y), A- = MIN(y)
  // Cost    (K2, K4, K5, K6):          A+ = MIN(y), A- = MAX(y)
  const weightedKey = (code: TopsisCriterionCode) =>
    `weighted${code}` as
      | 'weightedK1'
      | 'weightedK2'
      | 'weightedK3'
      | 'weightedK4'
      | 'weightedK5'
      | 'weightedK6'
      | 'weightedK7'
      | 'weightedK8'
      | 'weightedK9'
      | 'weightedK10';

  const idealPositive = {} as Record<TopsisCriterionCode, number>;
  const idealNegative = {} as Record<TopsisCriterionCode, number>;

  for (const crit of orderedCriteria) {
    const wk = weightedKey(crit.code);
    const vals = weightedRows.map((r) => r[wk]);
    const maxVal = Math.max(...vals);
    const minVal = Math.min(...vals);
    const activeType = crit.type ?? crit.calculationType ?? crit.originalType;
    if (activeType === 'cost') {
      idealPositive[crit.code] = round6(minVal);
      idealNegative[crit.code] = round6(maxVal);
    } else {
      idealPositive[crit.code] = round6(maxVal);
      idealNegative[crit.code] = round6(minVal);
    }
  }

  // Tahap 6 & 7: Jarak D+, D- dan Nilai Preferensi (V)
  const evaluated = weightedRows.map((r) => {
    let sumPos = 0;
    let sumNeg = 0;
    for (const code of TOPSIS_CRITERIA_CODES) {
      const wk = weightedKey(code);
      sumPos += (r[wk] - idealPositive[code]) ** 2;
      sumNeg += (r[wk] - idealNegative[code]) ** 2;
    }
    const dPos = Math.sqrt(Math.max(0, sumPos));
    const dNeg = Math.sqrt(Math.max(0, sumNeg));
    const denom = dPos + dNeg;
    const pref = !Number.isFinite(denom) || denom <= 0 ? 0 : dNeg / denom;

    return {
      ...r,
      distancePositive: round6(Number.isFinite(dPos) ? dPos : 0),
      distanceNegative: round6(Number.isFinite(dNeg) ? dNeg : 0),
      preferenceValue: round6(Number.isFinite(pref) ? pref : 0),
    };
  });

  // Tahap 8: Ranking Prioritas Pengadaan (tertinggi ke terendah)
  // Tie-breaker: K2 (Cost murni) lebih kecil lebih prioritas, lalu K1 (Benefit) lebih besar lebih prioritas.
  evaluated.sort((a, b) => {
    if (b.preferenceValue !== a.preferenceValue) return b.preferenceValue - a.preferenceValue;
    if (a.scoreK2 !== b.scoreK2) return a.scoreK2 - b.scoreK2;
    return b.scoreK1 - a.scoreK1;
  });

  const results: TopsisAlternativeResult[] = evaluated.map((row, idx) => ({
    medicineId: row.medicineId,
    medicinePlu: row.medicinePlu,
    medicineName: row.medicineName,
    unit: row.unit,
    rawSales: row.rawSales,
    rawStock: row.rawStock,
    rawLeadTime: row.rawLeadTime,
    rawExpiryMonths: row.rawExpiryMonths,
    rawPurchasePrice: row.rawPurchasePrice,
    rawStockRatio: row.rawStockRatio,
    rawTxFrequency: row.rawTxFrequency,
    rawMarginPercent: row.rawMarginPercent,
    rawCategoryCriticality: row.rawCategoryCriticality,
    rawSalesValue: row.rawSalesValue,
    scoreK1: row.scoreK1,
    scoreK2: row.scoreK2,
    scoreK3: row.scoreK3,
    scoreK4: row.scoreK4,
    scoreK5: row.scoreK5,
    scoreK6: row.scoreK6,
    scoreK7: row.scoreK7,
    scoreK8: row.scoreK8,
    scoreK9: row.scoreK9,
    scoreK10: row.scoreK10,
    normK1: row.normK1,
    normK2: row.normK2,
    normK3: row.normK3,
    normK4: row.normK4,
    normK5: row.normK5,
    normK6: row.normK6,
    normK7: row.normK7,
    normK8: row.normK8,
    normK9: row.normK9,
    normK10: row.normK10,
    weightedK1: row.weightedK1,
    weightedK2: row.weightedK2,
    weightedK3: row.weightedK3,
    weightedK4: row.weightedK4,
    weightedK5: row.weightedK5,
    weightedK6: row.weightedK6,
    weightedK7: row.weightedK7,
    weightedK8: row.weightedK8,
    weightedK9: row.weightedK9,
    weightedK10: row.weightedK10,
    distancePositive: row.distancePositive,
    distanceNegative: row.distanceNegative,
    preferenceValue: row.preferenceValue,
    rank: idx + 1,
    priorityLabel: getPriorityLabel(row.preferenceValue),
  }));

  const divisors = {} as Record<TopsisCriterionCode, number>;
  for (const code of TOPSIS_CRITERIA_CODES) {
    divisors[code] = round6(rawDivisors[code]);
  }

  return {
    criteria: orderedCriteria,
    divisors,
    idealPositive,
    idealNegative,
    results,
  };
}

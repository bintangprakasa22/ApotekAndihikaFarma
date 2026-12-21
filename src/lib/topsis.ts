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

export const DEFAULT_TOPSIS_CRITERIA: TopsisCriterionConfig[] = [
  {
    code: 'K1',
    name: 'Jumlah Penjualan',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 5,
    description: 'Volume penjualan/stok keluar obat pada periode analisis.',
  },
  {
    code: 'K2',
    name: 'Sisa Stok Fisik',
    originalType: 'cost',
    calculationType: 'benefit',
    weight: 5,
    description:
      'Jenis asli Cost sesuai penelitian; skor konversi tertinggi (stok paling kritis) diproses sebagai nilai prioritas Benefit agar tidak terjadi pembalikan ganda.',
  },
  {
    code: 'K3',
    name: 'Lead Time',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 3,
    description: 'Lama waktu tunggu pengiriman dari supplier (hari).',
  },
  {
    code: 'K4',
    name: 'Masa Kedaluwarsa',
    originalType: 'cost',
    calculationType: 'benefit',
    weight: 4,
    description:
      'Jenis asli Cost; semakin pendek sisa masa kedaluwarsa batch terdekat (bulan), semakin tinggi skor konversi prioritas Benefit.',
  },
  {
    code: 'K5',
    name: 'Harga Beli',
    originalType: 'cost',
    calculationType: 'benefit',
    weight: 2,
    description:
      'Jenis asli Cost; harga beli satuan dari supplier (Rp) yang lebih ekonomis mendapat skor konversi prioritas Benefit lebih tinggi.',
  },
  {
    code: 'K6',
    name: 'Rasio Stok vs Minimum',
    originalType: 'cost',
    calculationType: 'benefit',
    weight: 4,
    description:
      'Jenis asli Cost; persentase sisa stok terhadap batas minimum (semakin defisit semakin tinggi skor prioritas Benefit).',
  },
  {
    code: 'K7',
    name: 'Frekuensi Transaksi Keluar',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 3,
    description:
      'Jumlah kejadian transaksi keluar pada periode analisis untuk mengukur konsistensi perputaran obat.',
  },
  {
    code: 'K8',
    name: 'Margin Keuntungan',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 3,
    description:
      'Persentase margin harga jual terhadap harga beli untuk memprioritaskan obat bernilai tambah tinggi.',
  },
  {
    code: 'K9',
    name: 'Kekritisan Kategori Obat',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 4,
    description:
      'Tingkat urgensi klinis kategori obat (antibiotik & obat kronis mendapat skor tertinggi).',
  },
  {
    code: 'K10',
    name: 'Nilai Penjualan (Omzet)',
    originalType: 'benefit',
    calculationType: 'benefit',
    weight: 2,
    description:
      'Total nilai omzet stok keluar pada periode analisis (Rp) untuk mencegah kehilangan pendapatan akibat stockout.',
  },
];

// Parameter skor 1-5 sesuai dokumen penelitian (K1-K5)
export function scoreK1Sales(sales: number): number {
  if (sales > 500) return 5;
  if (sales >= 301) return 4;
  if (sales >= 151) return 3;
  if (sales >= 51) return 2;
  return 1;
}

export function scoreK2Stock(stock: number): number {
  if (stock <= 5) return 5;
  if (stock <= 20) return 4;
  if (stock <= 50) return 3;
  if (stock <= 100) return 2;
  return 1;
}

export function scoreK3LeadTime(days: number): number {
  if (days > 5) return 5;
  if (days >= 4) return 4;
  if (days >= 2) return 3;
  if (days >= 1) return 2;
  return 1; // Hari yang sama atau < 12 jam
}

export function scoreK4ExpiryMonths(months: number): number {
  if (months <= 3) return 5;
  if (months <= 6) return 4;
  if (months <= 12) return 3;
  if (months <= 24) return 2;
  return 1;
}

export function scoreK5PurchasePrice(price: number): number {
  if (price <= 10000) return 5;
  if (price <= 25000) return 4;
  if (price <= 50000) return 3;
  if (price <= 100000) return 2;
  return 1;
}

// Parameter skor 1-5 untuk kriteria tambahan (K6-K10)
export function scoreK6StockRatio(ratioPercent: number): number {
  if (ratioPercent <= 25) return 5;
  if (ratioPercent <= 50) return 4;
  if (ratioPercent <= 100) return 3;
  if (ratioPercent <= 200) return 2;
  return 1;
}

export function scoreK7TxFrequency(txCount: number): number {
  if (txCount >= 10) return 5;
  if (txCount >= 6) return 4;
  if (txCount >= 4) return 3;
  if (txCount >= 2) return 2;
  return 1;
}

export function scoreK8MarginPercent(marginPercent: number): number {
  if (marginPercent >= 35) return 5;
  if (marginPercent >= 25) return 4;
  if (marginPercent >= 15) return 3;
  if (marginPercent >= 10) return 2;
  return 1;
}

export function getCategoryCriticalityScore(categoryCode?: string | null): number {
  const code = (categoryCode || '').toUpperCase();
  if (code === 'KAT-02' || code === 'KAT-05') return 5; // Antibiotik & Kronis/Metabolik
  if (code === 'KAT-01' || code === 'KAT-03') return 4; // Analgesik & Pernapasan/Flu
  if (code === 'KAT-04') return 3; // Saluran Pencernaan
  if (code === 'KAT-07' || code === 'KAT-08') return 2; // Topikal & Alkes/Ibu/Bayi
  return 1; // Vitamin, Suplemen & Herbal / Lainnya
}

export function scoreK9CategoryCriticality(criticalityLevel: number): number {
  const safe = Number.isFinite(criticalityLevel) ? criticalityLevel : 1;
  return Math.max(1, Math.min(5, Math.round(safe)));
}

export function scoreK10SalesValue(salesValueRp: number): number {
  if (salesValueRp >= 500_000) return 5;
  if (salesValueRp >= 200_000) return 4;
  if (salesValueRp >= 100_000) return 3;
  if (salesValueRp >= 25_000) return 2;
  return 1;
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

  // Tahap 4 & 5: Solusi Ideal Positif (A+) dan Negatif (A-)
  // K2, K4, K5, dan K6 mempertahankan jenis asli Cost pada metadata, namun calculationType-nya 'benefit'
  // karena konversi skor 1-5 sudah membalikkan nilai terkecil/paling kritis menjadi skor tertinggi (5).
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
    if (crit.calculationType === 'benefit') {
      idealPositive[crit.code] = round6(maxVal);
      idealNegative[crit.code] = round6(minVal);
    } else {
      idealPositive[crit.code] = round6(minVal);
      idealNegative[crit.code] = round6(maxVal);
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
  evaluated.sort((a, b) => {
    if (b.preferenceValue !== a.preferenceValue) return b.preferenceValue - a.preferenceValue;
    if (b.scoreK2 !== a.scoreK2) return b.scoreK2 - a.scoreK2;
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

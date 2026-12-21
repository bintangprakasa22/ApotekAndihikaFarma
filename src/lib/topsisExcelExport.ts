import type * as XLSXType from 'xlsx';
import {
  DEFAULT_TOPSIS_CRITERIA,
  sortCriteriaByCode,
  TOPSIS_CRITERIA_CODES,
  TopsisAlternativeResult,
  TopsisCriterionCode,
} from './topsis';
import { formatDate } from './format';

export interface TopsisExportCriterion {
  code: TopsisCriterionCode;
  name: string;
  originalType: 'benefit' | 'cost';
  calculationType: 'benefit' | 'cost';
  weight: number;
  description: string;
}

export interface TopsisExportRunInput {
  run: {
    id: number;
    title: string;
    periodStart: string;
    periodEnd: string;
    createdByName: string;
    weightsSnapshot: Record<string, number>;
    notes?: string;
    createdAt?: string;
  };
  results: TopsisAlternativeResult[];
  criteria?: TopsisExportCriterion[];
}

type ScoreField =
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

function colLetter(colIndex: number): string {
  let temp = colIndex;
  let letter = '';
  while (temp >= 0) {
    letter = String.fromCharCode((temp % 26) + 65) + letter;
    temp = Math.floor(temp / 26) - 1;
  }
  return letter;
}

function getScore(row: TopsisAlternativeResult, code: TopsisCriterionCode): number {
  return Number(row[`score${code}` as ScoreField] ?? 0);
}

function computePriorityText(pref: number): string {
  if (pref >= 0.65) return 'Prioritas Tinggi (Segera Pesan)';
  if (pref >= 0.4) return 'Prioritas Sedang (Jadwalkan)';
  return 'Prioritas Rendah (Pantau)';
}

/**
 * Builds an Excel workbook with live, auditable TOPSIS calculation formulas
 * across all 7 sequential stages using English OpenXML function names and
 * properly locked ($) cell references.
 */
export function buildTopsisWorkbook(
  XLSX: typeof XLSXType,
  input: TopsisExportRunInput,
): XLSXType.WorkBook {
  const { run, results } = input;
  if (!results || results.length === 0) {
    throw new Error('Tidak ada data alternatif TOPSIS untuk diekspor ke Excel.');
  }
  const criteriaMap = new Map(
    sortCriteriaByCode(input.criteria ?? []).map((c) => [c.code, c]),
  );

  // Merge criterion metadata with saved run weightsSnapshot so historical runs
  // always export the exact weights that were used at calculation time.
  const orderedCriteria: TopsisExportCriterion[] = DEFAULT_TOPSIS_CRITERIA.map((def) => {
    const matched = criteriaMap.get(def.code);
    const snapshotWeight = run.weightsSnapshot?.[def.code];
    const resolvedWeight =
      snapshotWeight !== undefined && Number.isFinite(Number(snapshotWeight))
        ? Number(snapshotWeight)
        : matched?.weight ?? def.weight;
    return {
      code: def.code,
      name: matched?.name ?? def.name,
      originalType: matched?.originalType ?? def.originalType,
      calculationType: matched?.calculationType ?? def.calculationType,
      weight: resolvedWeight,
      description: matched?.description ?? def.description,
    };
  });

  const n = results.length;
  const kCount = TOPSIS_CRITERIA_CODES.length; // 10 (K1..K10)
  const kColStart = 3; // Column D (0-indexed)
  const kColEnd = kColStart + kCount - 1; // Column M (0-indexed)
  const kStartLetter = colLetter(kColStart); // 'D'
  const kEndLetter = colLetter(kColEnd); // 'M'

  // Pre-compute unrounded cached values matching Excel formulas exactly
  const weights = orderedCriteria.map((c) => c.weight);
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const scoreMatrix: number[][] = results.map((r) =>
    TOPSIS_CRITERIA_CODES.map((code) => getScore(r, code)),
  );

  const divisors: number[] = TOPSIS_CRITERIA_CODES.map((_, j) => {
    const sumSq = scoreMatrix.reduce((acc, row) => acc + row[j] ** 2, 0);
    return Math.sqrt(sumSq);
  });

  const normMatrix: number[][] = scoreMatrix.map((row) =>
    row.map((val, j) => (divisors[j] === 0 ? 0 : val / divisors[j])),
  );

  const weightedMatrix: number[][] = normMatrix.map((row) =>
    row.map((val, j) => val * weights[j]),
  );

  const idealPos: number[] = orderedCriteria.map((crit, j) => {
    const colVals = weightedMatrix.map((row) => row[j]);
    if (colVals.length === 0) return 0;
    return crit.calculationType === 'cost' ? Math.min(...colVals) : Math.max(...colVals);
  });

  const idealNeg: number[] = orderedCriteria.map((crit, j) => {
    const colVals = weightedMatrix.map((row) => row[j]);
    if (colVals.length === 0) return 0;
    return crit.calculationType === 'cost' ? Math.max(...colVals) : Math.min(...colVals);
  });

  const dPosArr: number[] = weightedMatrix.map((row) =>
    Math.sqrt(row.reduce((acc, val, j) => acc + (val - idealPos[j]) ** 2, 0)),
  );

  const dNegArr: number[] = weightedMatrix.map((row) =>
    Math.sqrt(row.reduce((acc, val, j) => acc + (val - idealNeg[j]) ** 2, 0)),
  );

  const prefArr: number[] = dPosArr.map((dp, i) => {
    const denom = dp + dNegArr[i];
    return denom === 0 ? 0 : dNegArr[i] / denom;
  });

  // Excel RANK(val, range, 0) (descending, standard competition ranking 1,2,2,4)
  const rankArr: number[] = prefArr.map(
    (val) => 1 + prefArr.filter((other) => other > val).length,
  );

  // ==================== SHEET 1: Perhitungan_TOPSIS ====================
  const ws: XLSXType.WorkSheet = {};
  const merges: XLSXType.Range[] = [];
  let maxRowUsed = 1;
  const maxColUsed = kColEnd; // Column M (index 12)

  const setCell = (r1: number, c0: number, cell: XLSXType.CellObject) => {
    const addr = `${colLetter(c0)}${r1}`;
    ws[addr] = cell;
    if (r1 > maxRowUsed) maxRowUsed = r1;
  };

  const setText = (r1: number, c0: number, value: string) => {
    setCell(r1, c0, { t: 's', v: value });
  };

  const setNum = (r1: number, c0: number, value: number, z = '0') => {
    setCell(r1, c0, { t: 'n', v: value, z });
  };

  const setFormulaNum = (
    r1: number,
    c0: number,
    formula: string,
    cachedValue: number,
    z = '0.0000',
  ) => {
    setCell(r1, c0, { t: 'n', f: formula, v: cachedValue, z });
  };

  const setFormulaText = (
    r1: number,
    c0: number,
    formula: string,
    cachedValue: string,
  ) => {
    setCell(r1, c0, { t: 's', f: formula, v: cachedValue });
  };

  const addMerge = (r1Start: number, c0Start: number, r1End: number, c0End: number) => {
    merges.push({
      s: { r: r1Start - 1, c: c0Start },
      e: { r: r1End - 1, c: c0End },
    });
  };

  // Title Header (Rows 1–4)
  setText(1, 0, 'PERHITUNGAN MANUAL METODE TOPSIS — APOTEK ANDHIKA FARMA');
  addMerge(1, 0, 1, kColEnd);
  setText(2, 0, `Judul Analisis: ${run.title}  (Run #${run.id})`);
  addMerge(2, 0, 2, kColEnd);
  setText(
    3,
    0,
    `Periode Data: ${formatDate(run.periodStart)} s/d ${formatDate(run.periodEnd)}  |  Oleh: ${run.createdByName}  |  Alternatif: ${n} obat  |  Kriteria: ${kCount} (K1–K10)`,
  );
  addMerge(3, 0, 3, kColEnd);
  setText(
    4,
    0,
    'Panduan: Seluruh tabel di bawah menggunakan formula aktif Excel. Mengubah nilai Bobot (W) pada E8:E17 atau skor pada Matriks X akan otomatis menghitung ulang R, Y, A+, A-, D+, D-, V, dan Ranking.',
  );
  addMerge(4, 0, 4, kColEnd);

  // ---------- 1. TABEL BOBOT & KRITERIA (K1–K10) ----------
  const s1TitleRow = 6;
  setText(s1TitleRow, 0, '1. TABEL BOBOT & KRITERIA (K1–K10)');
  addMerge(s1TitleRow, 0, s1TitleRow, kColEnd);

  const s1HeaderRow = 7;
  setText(s1HeaderRow, 0, 'Kode');
  setText(s1HeaderRow, 1, 'Nama Kriteria');
  setText(s1HeaderRow, 2, 'Jenis Asli');
  setText(s1HeaderRow, 3, 'Sifat Perhitungan');
  setText(s1HeaderRow, 4, 'Bobot (W)');
  setText(s1HeaderRow, 5, 'Keterangan');
  addMerge(s1HeaderRow, 5, s1HeaderRow, kColEnd);

  const critStartRow = 8;
  orderedCriteria.forEach((c, idx) => {
    const r = critStartRow + idx;
    setText(r, 0, c.code);
    setText(r, 1, c.name);
    setText(r, 2, c.originalType === 'cost' ? 'Cost' : 'Benefit');
    setText(
      r,
      3,
      c.calculationType === 'benefit' ? 'Benefit (Skor Konversi)' : 'Cost',
    );
    setNum(r, 4, c.weight, '0');
    setText(r, 5, c.description);
    addMerge(r, 5, r, kColEnd);
  });
  const critEndRow = critStartRow + kCount - 1; // Row 17

  const critTotalRow = critEndRow + 1; // Row 18
  setText(critTotalRow, 0, 'Total');
  setText(critTotalRow, 3, 'Jumlah Bobot (ΣW)');
  setFormulaNum(critTotalRow, 4, `SUM(E${critStartRow}:E${critEndRow})`, totalWeight, '0');
  setText(
    critTotalRow,
    5,
    'Catatan: K2, K4, K5, dan K6 berjenis asli Cost, namun skor konversi 1–5 sudah membalik nilai paling kritis menjadi skor tertinggi (5), sehingga diproses sebagai Benefit.',
  );
  addMerge(critTotalRow, 5, critTotalRow, kColEnd);

  // Horizontal Weight Reference Row aligned to Columns D..M (for clean matrix Y multiplication)
  const wRefHeaderRow = critTotalRow + 2; // Row 20
  setText(wRefHeaderRow, 0, 'Referensi');
  setText(wRefHeaderRow, 2, 'Tautan Bobot Horizontal (dari kolom E)');
  addMerge(wRefHeaderRow, 0, wRefHeaderRow, 1);
  TOPSIS_CRITERIA_CODES.forEach((code, j) => {
    setText(wRefHeaderRow, kColStart + j, code);
  });

  const wRefRow = wRefHeaderRow + 1; // Row 21
  setText(wRefRow, 2, 'Bobot (W)');
  TOPSIS_CRITERIA_CODES.forEach((_, j) => {
    setFormulaNum(wRefRow, kColStart + j, `E${critStartRow + j}`, weights[j], '0');
  });

  // ---------- 2. MATRIKS KEPUTUSAN (X) ----------
  const xTitleRow = wRefRow + 2; // Row 23
  setText(xTitleRow, 0, '2. MATRIKS KEPUTUSAN (X) — SKOR KONVERSI (1–5)');
  addMerge(xTitleRow, 0, xTitleRow, kColEnd);

  const xHeaderRow = xTitleRow + 1; // Row 24
  setText(xHeaderRow, 0, 'No');
  setText(xHeaderRow, 1, 'Kode PLU');
  setText(xHeaderRow, 2, 'Nama Obat Alternatif');
  TOPSIS_CRITERIA_CODES.forEach((code, j) => {
    setText(xHeaderRow, kColStart + j, code);
  });

  const xStartRow = xHeaderRow + 1; // Row 25
  results.forEach((alt, i) => {
    const r = xStartRow + i;
    setNum(r, 0, i + 1, '0');
    setText(r, 1, alt.medicinePlu);
    setText(r, 2, alt.medicineName);
    TOPSIS_CRITERIA_CODES.forEach((_, j) => {
      setNum(r, kColStart + j, scoreMatrix[i][j], '0');
    });
  });
  const xEndRow = xStartRow + Math.max(n, 1) - 1;

  // Pembagi row √(Σx²)
  const divRow = xEndRow + 1;
  setText(divRow, 2, 'Pembagi Normalisasi √(Σx²)');
  TOPSIS_CRITERIA_CODES.forEach((_, j) => {
    const col = colLetter(kColStart + j);
    setFormulaNum(
      divRow,
      kColStart + j,
      `SQRT(SUMSQ($${col}$${xStartRow}:$${col}$${xEndRow}))`,
      divisors[j],
      '0.0000',
    );
  });

  // ---------- 3. MATRIKS TERNORMALISASI (R) ----------
  const rTitleRow = divRow + 2;
  setText(
    rTitleRow,
    0,
    '3. MATRIKS TERNORMALISASI (R) — r(ij) = x(ij) / √(Σx(ij)²)',
  );
  addMerge(rTitleRow, 0, rTitleRow, kColEnd);

  const rHeaderRow = rTitleRow + 1;
  setText(rHeaderRow, 0, 'No');
  setText(rHeaderRow, 1, 'Kode PLU');
  setText(rHeaderRow, 2, 'Nama Obat Alternatif');
  TOPSIS_CRITERIA_CODES.forEach((code, j) => {
    setText(rHeaderRow, kColStart + j, code);
  });

  const rStartRow = rHeaderRow + 1;
  results.forEach((alt, i) => {
    const r = rStartRow + i;
    const xRow = xStartRow + i;
    setFormulaNum(r, 0, `A${xRow}`, i + 1, '0');
    setFormulaText(r, 1, `B${xRow}`, alt.medicinePlu);
    setFormulaText(r, 2, `C${xRow}`, alt.medicineName);
    TOPSIS_CRITERIA_CODES.forEach((_, j) => {
      const col = colLetter(kColStart + j);
      setFormulaNum(
        r,
        kColStart + j,
        `IF(SUMSQ($${col}$${xStartRow}:$${col}$${xEndRow})=0,0,${col}${xRow}/SQRT(SUMSQ($${col}$${xStartRow}:$${col}$${xEndRow})))`,
        normMatrix[i][j],
        '0.0000',
      );
    });
  });

  // ---------- 4. MATRIKS TERNORMALISASI TERBOBOT (Y) ----------
  const yTitleRow = rStartRow + Math.max(n, 1) + 1;
  setText(
    yTitleRow,
    0,
    '4. MATRIKS TERNORMALISASI TERBOBOT (Y) — y(ij) = r(ij) × W(j)',
  );
  addMerge(yTitleRow, 0, yTitleRow, kColEnd);

  const yHeaderRow = yTitleRow + 1;
  setText(yHeaderRow, 0, 'No');
  setText(yHeaderRow, 1, 'Kode PLU');
  setText(yHeaderRow, 2, 'Nama Obat Alternatif');
  TOPSIS_CRITERIA_CODES.forEach((code, j) => {
    setText(yHeaderRow, kColStart + j, code);
  });

  const yStartRow = yHeaderRow + 1;
  results.forEach((alt, i) => {
    const r = yStartRow + i;
    const xRow = xStartRow + i;
    const rRow = rStartRow + i;
    setFormulaNum(r, 0, `A${xRow}`, i + 1, '0');
    setFormulaText(r, 1, `B${xRow}`, alt.medicinePlu);
    setFormulaText(r, 2, `C${xRow}`, alt.medicineName);
    TOPSIS_CRITERIA_CODES.forEach((_, j) => {
      const col = colLetter(kColStart + j);
      setFormulaNum(
        r,
        kColStart + j,
        `${col}${rRow}*${col}$${wRefRow}`,
        weightedMatrix[i][j],
        '0.0000',
      );
    });
  });
  const yEndRow = yStartRow + Math.max(n, 1) - 1;

  // ---------- 5. SOLUSI IDEAL POSITIF (A⁺) & NEGATIF (A⁻) ----------
  const aTitleRow = yEndRow + 2;
  setText(
    aTitleRow,
    0,
    '5. SOLUSI IDEAL POSITIF (A⁺) & NEGATIF (A⁻) — MAX/MIN per Kolom Kriteria',
  );
  addMerge(aTitleRow, 0, aTitleRow, kColEnd);

  const aHeaderRow = aTitleRow + 1;
  setText(aHeaderRow, 0, 'Simbol');
  setText(aHeaderRow, 1, 'Solusi Ideal');
  addMerge(aHeaderRow, 1, aHeaderRow, 2);
  TOPSIS_CRITERIA_CODES.forEach((code, j) => {
    setText(aHeaderRow, kColStart + j, code);
  });

  const aPosRow = aHeaderRow + 1;
  setText(aPosRow, 0, 'A+');
  setText(aPosRow, 1, 'Solusi Ideal Positif (MAX)');
  addMerge(aPosRow, 1, aPosRow, 2);
  orderedCriteria.forEach((crit, j) => {
    const col = colLetter(kColStart + j);
    const fn = crit.calculationType === 'cost' ? 'MIN' : 'MAX';
    setFormulaNum(
      aPosRow,
      kColStart + j,
      `${fn}($${col}$${yStartRow}:$${col}$${yEndRow})`,
      idealPos[j],
      '0.0000',
    );
  });

  const aNegRow = aPosRow + 1;
  setText(aNegRow, 0, 'A-');
  setText(aNegRow, 1, 'Solusi Ideal Negatif (MIN)');
  addMerge(aNegRow, 1, aNegRow, 2);
  orderedCriteria.forEach((crit, j) => {
    const col = colLetter(kColStart + j);
    const fn = crit.calculationType === 'cost' ? 'MAX' : 'MIN';
    setFormulaNum(
      aNegRow,
      kColStart + j,
      `${fn}($${col}$${yStartRow}:$${col}$${yEndRow})`,
      idealNeg[j],
      '0.0000',
    );
  });

  // ---------- 6. JARAK SOLUSI IDEAL (D⁺ & D⁻) ----------
  const dTitleRow = aNegRow + 2;
  setText(
    dTitleRow,
    0,
    '6. JARAK SOLUSI IDEAL POSITIF (D⁺) & NEGATIF (D⁻) — Euclidean Distance',
  );
  addMerge(dTitleRow, 0, dTitleRow, kColEnd);

  const dHeaderRow = dTitleRow + 1;
  setText(dHeaderRow, 0, 'No');
  setText(dHeaderRow, 1, 'Kode PLU');
  setText(dHeaderRow, 2, 'Nama Obat Alternatif');
  setText(dHeaderRow, 3, 'Jarak D⁺');
  setText(dHeaderRow, 4, 'Jarak D⁻');
  setText(dHeaderRow, 5, 'Metode Rumus');
  addMerge(dHeaderRow, 5, dHeaderRow, 8);

  const dStartRow = dHeaderRow + 1;
  results.forEach((alt, i) => {
    const r = dStartRow + i;
    const xRow = xStartRow + i;
    const yRow = yStartRow + i;
    setFormulaNum(r, 0, `A${xRow}`, i + 1, '0');
    setFormulaText(r, 1, `B${xRow}`, alt.medicinePlu);
    setFormulaText(r, 2, `C${xRow}`, alt.medicineName);
    setFormulaNum(
      r,
      3,
      `SQRT(SUMXMY2($${kStartLetter}${yRow}:$${kEndLetter}${yRow},$${kStartLetter}$${aPosRow}:$${kEndLetter}$${aPosRow}))`,
      dPosArr[i],
      '0.0000',
    );
    setFormulaNum(
      r,
      4,
      `SQRT(SUMXMY2($${kStartLetter}${yRow}:$${kEndLetter}${yRow},$${kStartLetter}$${aNegRow}:$${kEndLetter}$${aNegRow}))`,
      dNegArr[i],
      '0.0000',
    );
    setText(r, 5, 'Euclidean: SQRT(SUMXMY2(Y_i, A+/A-))');
    addMerge(r, 5, r, 8);
  });

  // ---------- 7. NILAI PREFERENSI (V) & RANKING ----------
  const vTitleRow = dStartRow + Math.max(n, 1) + 1;
  setText(
    vTitleRow,
    0,
    '7. NILAI PREFERENSI (V) & RANKING PRIORITAS PENGADAAN — V = D⁻ / (D⁺ + D⁻)',
  );
  addMerge(vTitleRow, 0, vTitleRow, kColEnd);

  const vHeaderRow = vTitleRow + 1;
  setText(vHeaderRow, 0, 'No');
  setText(vHeaderRow, 1, 'Kode PLU');
  setText(vHeaderRow, 2, 'Nama Obat Alternatif');
  setText(vHeaderRow, 3, 'Jarak D⁺');
  setText(vHeaderRow, 4, 'Jarak D⁻');
  setText(vHeaderRow, 5, 'Nilai Preferensi (V)');
  setText(vHeaderRow, 6, 'Ranking');
  setText(vHeaderRow, 7, 'Rekomendasi Prioritas');
  addMerge(vHeaderRow, 7, vHeaderRow, 10);

  const vStartRow = vHeaderRow + 1;
  const vEndRow = vStartRow + Math.max(n, 1) - 1;
  results.forEach((alt, i) => {
    const r = vStartRow + i;
    const dRow = dStartRow + i;
    const pref = prefArr[i];
    const rank = rankArr[i];
    const priority = computePriorityText(pref);

    setFormulaNum(r, 0, `A${dRow}`, i + 1, '0');
    setFormulaText(r, 1, `B${dRow}`, alt.medicinePlu);
    setFormulaText(r, 2, `C${dRow}`, alt.medicineName);
    setFormulaNum(r, 3, `D${dRow}`, dPosArr[i], '0.0000');
    setFormulaNum(r, 4, `E${dRow}`, dNegArr[i], '0.0000');
    setFormulaNum(
      r,
      5,
      `IF((D${r}+E${r})=0,0,E${r}/(D${r}+E${r}))`,
      pref,
      '0.0000',
    );
    setFormulaNum(r, 6, `RANK(F${r},$F$${vStartRow}:$F$${vEndRow},0)`, rank, '0');
    setFormulaText(
      r,
      7,
      `IF(F${r}>=0.65,"Prioritas Tinggi (Segera Pesan)",IF(F${r}>=0.4,"Prioritas Sedang (Jadwalkan)","Prioritas Rendah (Pantau)"))`,
      priority,
    );
    addMerge(r, 7, r, 10);
  });

  ws['!ref'] = `A1:${colLetter(maxColUsed)}${maxRowUsed}`;
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 8 },  // A: No / Kode
    { wch: 24 }, // B: PLU / Nama Kriteria
    { wch: 36 }, // C: Nama Obat / Jenis Asli
    { wch: 22 }, // D: K1 / Sifat Perhitungan / D+
    { wch: 13 }, // E: K2 / Bobot / D-
    { wch: 18 }, // F: K3 / Preferensi V
    { wch: 12 }, // G: K4 / Ranking
    { wch: 12 }, // H: K5 / Rekomendasi
    { wch: 12 }, // I: K6
    { wch: 12 }, // J: K7
    { wch: 12 }, // K: K8
    { wch: 12 }, // L: K9
    { wch: 12 }, // M: K10
  ];

  // ==================== SHEET 2: Data_Aktual_Obat ====================
  const rawRows = results.map((r, i) => ({
    No: i + 1,
    Ranking: r.rank,
    'Kode PLU': r.medicinePlu,
    'Nama Obat': r.medicineName,
    Satuan: r.unit,
    'Penjualan Periode (K1)': r.rawSales,
    'Sisa Stok (K2)': r.rawStock,
    'Lead Time Hari (K3)': r.rawLeadTime,
    'Masa ED Bulan (K4)': r.rawExpiryMonths,
    'Harga Beli Rp (K5)': r.rawPurchasePrice,
    'Rasio Stok % (K6)': r.rawStockRatio,
    'Frekuensi Transaksi (K7)': r.rawTxFrequency,
    'Margin % (K8)': r.rawMarginPercent,
    'Kekritisan Kategori (K9)': r.rawCategoryCriticality,
    'Nilai Penjualan Rp (K10)': r.rawSalesValue,
    'Skor K1': r.scoreK1,
    'Skor K2': r.scoreK2,
    'Skor K3': r.scoreK3,
    'Skor K4': r.scoreK4,
    'Skor K5': r.scoreK5,
    'Skor K6': r.scoreK6,
    'Skor K7': r.scoreK7,
    'Skor K8': r.scoreK8,
    'Skor K9': r.scoreK9,
    'Skor K10': r.scoreK10,
  }));

  const wsRaw = XLSX.utils.json_to_sheet(rawRows);
  wsRaw['!cols'] = [
    { wch: 5 },
    { wch: 8 },
    { wch: 14 },
    { wch: 34 },
    { wch: 10 },
    { wch: 20 },
    { wch: 15 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 22 },
    { wch: 14 },
    { wch: 22 },
    { wch: 22 },
    ...TOPSIS_CRITERIA_CODES.map(() => ({ wch: 9 })),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Perhitungan_TOPSIS');
  XLSX.utils.book_append_sheet(wb, wsRaw, 'Data_Aktual_Obat');
  return wb;
}

export async function exportTopsisWithFormulas(input: TopsisExportRunInput): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = buildTopsisWorkbook(XLSX, input);
  const fileName = `TOPSIS_Manual_Formula_Andhika_Farma_${input.run.id}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

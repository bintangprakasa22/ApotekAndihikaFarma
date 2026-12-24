import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Printer,
  FileSpreadsheet,
  Save,
  History,
  Trash2,
  Search,
  CheckSquare,
  Square,
  Info,
  X,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatDateTime, formatNumber, formatRupiah } from '../lib/format';
import { exportTopsisWithFormulas } from '../lib/topsisExcelExport';
import {
  CRITERIA_SCORE_RULES,
  evaluateCriterionScore,
  formatCriterionRawValue,
  getCriterionRawValue,
  sortCriteriaByCode,
  TOPSIS_CRITERIA_CODES,
  TopsisAlternativeResult,
  TopsisCriterionCode,
} from '../lib/topsis';
import { AnimatedHeading } from '../components/AnimatedHeading';
import { CriteriaScoreRulesModal } from '../components/CriteriaScoreRulesModal';
import { MotionCard } from '../components/MotionCard';
import { MotionModal } from '../components/MotionModal';
import { TableRowsSkeleton, TopsisDetailSkeleton } from '../components/PageSkeleton';
import { ScoreRuleTooltip } from '../components/ScoreRuleTooltip';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { useSmoothScroll } from '../components/SmoothScrollProvider';

type TopsisTab = 'analyze' | 'results' | 'history';

type OverrideScoreField = `override${TopsisCriterionCode}`;

interface CriterionRow {
  id: number;
  code: TopsisCriterionCode;
  name: string;
  type?: 'benefit' | 'cost';
  originalType: 'benefit' | 'cost';
  calculationType: 'benefit' | 'cost';
  weight: number;
  description: string;
}

interface CandidateRow {
  medicineId: number;
  medicinePlu: string;
  medicineName: string;
  unit: string;
  categoryName: string;
  supplierName: string;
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
  isEstimatedPrice?: boolean;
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

interface TopsisRunSummary {
  id: number;
  title: string;
  periodStart: string;
  periodEnd: string;
  createdByName: string;
  weightsSnapshot: Record<string, number>;
  idealPositive: Record<string, number>;
  idealNegative: Record<string, number>;
  totalAlternatives: number;
  notes: string;
  createdAt: string;
}

interface TopsisRunDetail {
  run: TopsisRunSummary;
  results: TopsisAlternativeResult[];
  divisors: Record<string, number>;
  idealPositive: Record<string, number>;
  idealNegative: Record<string, number>;
}

export function TopsisPage({ isActive = true }: { isActive?: boolean }) {
  const { apiFetch, getCached, profile, mutationVersion } = useAuth();
  const { refreshScrollTriggers } = useSmoothScroll();
  const isAdmin = profile?.role === 'admin';

  const [activeTab, setActiveTab] = useState<TopsisTab>('analyze');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const autoOpenedRef = useRef(false);
  const syncedMutationRef = useRef(mutationVersion);
  const prevActiveRef = useRef(isActive);
  const candidateReqIdRef = useRef(0);

  const initialCriteria = useMemo(() => {
    const cached = getCached<CriterionRow[]>('/api/topsis/criteria');
    return cached ? sortCriteriaByCode(cached) : null;
  }, [getCached]);
  const initialRuns = useMemo(() => getCached<TopsisRunSummary[]>('/api/topsis/runs'), [getCached]);

  // Criteria & weights
  const [criteria, setCriteria] = useState<CriterionRow[]>(initialCriteria ?? []);
  const [loadingCriteria, setLoadingCriteria] = useState(!initialCriteria);
  const [weightEdits, setWeightEdits] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (initialCriteria) {
      for (const c of initialCriteria) map[c.code] = String(c.weight);
    }
    return map;
  });
  const [savingWeights, setSavingWeights] = useState(false);

  // Analysis parameters & candidates
  const now = useMemo(() => new Date(), []);

  const [title, setTitle] = useState(
    `Prioritas Pengadaan Obat (${now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })})`,
  );
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [candidateMode, setCandidateMode] = useState<'featured' | 'critical' | 'search'>('featured');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [runningTopsis, setRunningTopsis] = useState(false);

  // Results & History
  const [runs, setRuns] = useState<TopsisRunSummary[]>(initialRuns ?? []);
  const [loadingRuns, setLoadingRuns] = useState(!initialRuns);
  const [activeDetail, setActiveDetail] = useState<TopsisRunDetail | null>(() =>
    initialRuns && initialRuns.length > 0
      ? getCached<TopsisRunDetail>(`/api/topsis/runs/${initialRuns[0].id}`)
      : null,
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [deleteRunTarget, setDeleteRunTarget] = useState<TopsisRunSummary | null>(null);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  const loadCriteria = useCallback(async () => {
    const cached = getCached<CriterionRow[]>('/api/topsis/criteria');
    if (cached) {
      const sorted = sortCriteriaByCode(cached);
      setCriteria(sorted);
      const map: Record<string, string> = {};
      for (const c of sorted) map[c.code] = String(c.weight);
      setWeightEdits(map);
      setLoadingCriteria(false);
      return;
    }
    setLoadingCriteria(true);
    try {
      const rows = sortCriteriaByCode(await apiFetch<CriterionRow[]>('/api/topsis/criteria'));
      setCriteria(rows);
      const map: Record<string, string> = {};
      for (const c of rows) map[c.code] = String(c.weight);
      setWeightEdits(map);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat kriteria TOPSIS.',
      });
    } finally {
      setLoadingCriteria(false);
    }
  }, [apiFetch, getCached]);

  const loadCandidates = useCallback(async () => {
    const params = new URLSearchParams({
      mode: candidateSearch.trim() ? 'search' : candidateMode,
      limit: '30',
    });
    if (periodStart) params.set('periodStart', periodStart);
    if (periodEnd) params.set('periodEnd', periodEnd);
    if (candidateSearch.trim()) params.set('search', candidateSearch.trim());
    const url = `/api/topsis/candidates?${params}`;

    const cached = getCached<{
      periodStart: string;
      periodEnd: string;
      candidates: CandidateRow[];
    }>(url);
    if (cached) {
      if (!periodStart && cached.periodStart) setPeriodStart(cached.periodStart);
      if (!periodEnd && cached.periodEnd) setPeriodEnd(cached.periodEnd);
      setCandidates(cached.candidates);
      setSelectedIds(new Set(cached.candidates.slice(0, 10).map((c) => c.medicineId)));
      setLoadingCandidates(false);
      return;
    }

    const reqId = ++candidateReqIdRef.current;
    setLoadingCandidates(true);
    try {
      const res = await apiFetch<{
        periodStart: string;
        periodEnd: string;
        candidates: CandidateRow[];
      }>(url);
      if (reqId !== candidateReqIdRef.current) return;
      if (!periodStart && res.periodStart) setPeriodStart(res.periodStart);
      if (!periodEnd && res.periodEnd) setPeriodEnd(res.periodEnd);
      setCandidates(res.candidates);
      setSelectedIds(new Set(res.candidates.slice(0, 10).map((c) => c.medicineId)));
    } catch (err: unknown) {
      if (reqId !== candidateReqIdRef.current) return;
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat kandidat obat.',
      });
    } finally {
      if (reqId === candidateReqIdRef.current) {
        setLoadingCandidates(false);
      }
    }
  }, [apiFetch, getCached, periodStart, periodEnd, candidateMode, candidateSearch]);

  const loadRunDetail = useCallback(
    async (runId: number, silent = false, retryCount = 0): Promise<void> => {
      const url = `/api/topsis/runs/${runId}`;
      const cached = getCached<TopsisRunDetail>(url);
      if (cached && retryCount === 0) {
        setActiveDetail(cached);
        setLoadingDetail(false);
        return;
      }
      setLoadingDetail(true);
      try {
        const detail = await apiFetch<TopsisRunDetail>(
          url,
          retryCount > 0 ? { cache: 'no-store' } : {},
        );
        setActiveDetail(detail);
      } catch (err: unknown) {
        if (retryCount < 1) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          return loadRunDetail(runId, silent, retryCount + 1);
        }
        if (!silent) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Gagal memuat detail TOPSIS.',
          });
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiFetch, getCached],
  );

  const loadRuns = useCallback(
    async (autoOpenLatest = false) => {
      const cached = getCached<TopsisRunSummary[]>('/api/topsis/runs');
      if (cached) {
        setRuns(cached);
        setLoadingRuns(false);
        if (autoOpenLatest && cached.length > 0 && !autoOpenedRef.current) {
          autoOpenedRef.current = true;
          await loadRunDetail(cached[0].id, true);
        }
        return;
      }
      setLoadingRuns(true);
      try {
        const list = await apiFetch<TopsisRunSummary[]>('/api/topsis/runs');
        setRuns(list);
        if (autoOpenLatest && list.length > 0 && !autoOpenedRef.current) {
          autoOpenedRef.current = true;
          await loadRunDetail(list[0].id, true);
        }
      } catch {
        // ignore
      } finally {
        setLoadingRuns(false);
      }
    },
    [apiFetch, getCached, loadRunDetail],
  );

  useEffect(() => {
    if (!getCached('/api/topsis/criteria')) {
      loadCriteria();
    }
    loadRuns(true);
  }, [getCached, loadCriteria, loadRuns]);

  useEffect(() => {
    if (isActive) {
      refreshScrollTriggers();
    }
  }, [isActive, activeTab, activeDetail, refreshScrollTriggers]);

  const prevSearchRef = useRef(candidateSearch);
  useEffect(() => {
    const searchChanged = prevSearchRef.current !== candidateSearch;
    prevSearchRef.current = candidateSearch;

    if (!searchChanged) {
      loadCandidates();
      return;
    }
    const t = setTimeout(() => {
      loadCandidates();
    }, 250);
    return () => clearTimeout(t);
  }, [candidateSearch, loadCandidates]);

  useEffect(() => {
    if (isActive && !prevActiveRef.current && syncedMutationRef.current !== mutationVersion) {
      syncedMutationRef.current = mutationVersion;
      if (!getCached('/api/topsis/criteria')) loadCriteria();
      loadCandidates();
      if (!getCached('/api/topsis/runs')) loadRuns(false);
    } else if (isActive) {
      syncedMutationRef.current = mutationVersion;
    }
    prevActiveRef.current = isActive;
  }, [isActive, mutationVersion, loadCriteria, loadCandidates, loadRuns]);

  const handleSaveWeights = async () => {
    if (!isAdmin) return;
    setFeedback(null);
    const payload = criteria.map((c) => ({
      code: c.code,
      weight: Number(weightEdits[c.code] ?? c.weight),
    }));
    const invalid = payload.find(
      (p) => !Number.isFinite(p.weight) || p.weight <= 0 || p.weight > 100,
    );
    if (invalid) {
      setFeedback({
        type: 'error',
        text: `Bobot untuk ${invalid.code} harus berupa angka antara 1 hingga 100.`,
      });
      return;
    }

    setSavingWeights(true);
    try {
      const updated = sortCriteriaByCode(
        await apiFetch<CriterionRow[]>('/api/topsis/criteria', {
          method: 'PUT',
          body: JSON.stringify({ criteria: payload }),
        }),
      );
      setCriteria(updated);
      const nextEdits: Record<string, string> = {};
      for (const c of updated) nextEdits[c.code] = String(c.weight);
      setWeightEdits(nextEdits);
      setFeedback({ type: 'success', text: 'Bobot kriteria TOPSIS (K1–K10) berhasil diperbarui.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan bobot kriteria.',
      });
    } finally {
      setSavingWeights(false);
    }
  };

  const toggleSelect = useCallback((id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allSelected = useMemo(
    () => candidates.length > 0 && selectedIds.size === candidates.length,
    [candidates.length, selectedIds.size],
  );

  const toggleAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.medicineId)));
    }
  }, [allSelected, candidates]);

  const updateOverrideScore = useCallback(
    (medicineId: number, field: OverrideScoreField, val: string) => {
      const num = Number(val);
      setCandidates((prev) =>
        prev.map((c) =>
          c.medicineId === medicineId
            ? {
                ...c,
                [field]:
                  val.trim() !== '' && Number.isFinite(num) && num >= 1 && num <= 5
                    ? Math.round(num)
                    : undefined,
              }
            : c,
        ),
      );
    },
    [],
  );

  const handleRunTopsis = async () => {
    const chosen = candidates.filter((c) => selectedIds.has(c.medicineId));
    if (chosen.length < 2) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal 2 obat kandidat agar perbandingan matriks TOPSIS dapat dihitung.',
      });
      return;
    }

    setRunningTopsis(true);
    setFeedback(null);
    try {
      const res = await apiFetch<TopsisRunDetail>('/api/topsis/run', {
        method: 'POST',
        body: JSON.stringify({
          title,
          periodStart,
          periodEnd,
          notes,
          candidates: chosen,
        }),
      });
      setActiveDetail(res);
      setActiveTab('results');
      setFeedback({
        type: 'success',
        text: `Perhitungan TOPSIS berhasil disimpan untuk ${res.results.length} obat kandidat.`,
      });
      await loadRuns(false);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menjalankan perhitungan TOPSIS.',
      });
    } finally {
      setRunningTopsis(false);
    }
  };

  const handleDeleteRun = async () => {
    if (!deleteRunTarget || !isAdmin) return;
    try {
      await apiFetch(`/api/topsis/runs/${deleteRunTarget.id}`, { method: 'DELETE' });
      const remaining = runs.filter((r) => r.id !== deleteRunTarget.id);
      setRuns(remaining);
      if (activeDetail?.run.id === deleteRunTarget.id) {
        if (remaining.length > 0) {
          await loadRunDetail(remaining[0].id);
        } else {
          setActiveDetail(null);
        }
      }
      setDeleteRunTarget(null);
      setFeedback({ type: 'success', text: 'Riwayat perhitungan TOPSIS berhasil dihapus.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus riwayat TOPSIS.',
      });
    }
  };

  const handleExportExcel = async () => {
    if (!activeDetail) return;
    try {
      await exportTopsisWithFormulas({
        run: activeDetail.run,
        results: activeDetail.results,
        criteria,
      });
      setFeedback({
        type: 'success',
        text: 'File Excel dengan rumus aktif TOPSIS berhasil diunduh (7 tahapan + data aktual).',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor file Excel TOPSIS.',
      });
    }
  };

  const handleRecalculateRun = async () => {
    if (!activeDetail || activeDetail.results.length < 2) return;
    setRunningTopsis(true);
    setFeedback(null);
    try {
      const baseTitle = activeDetail.run.title.replace(/\s*\(Hitung Ulang\)\s*$/i, '').trim();
      const recalcCandidates = activeDetail.results.map((r) => ({
        medicineId: r.medicineId,
        medicinePlu: r.medicinePlu,
        medicineName: r.medicineName,
        unit: r.unit,
        rawSales: r.rawSales,
        rawStock: r.rawStock,
        rawLeadTime: r.rawLeadTime,
        rawExpiryMonths: r.rawExpiryMonths,
        rawPurchasePrice: r.rawPurchasePrice,
        rawStockRatio: r.rawStockRatio ?? 0,
        rawTxFrequency: r.rawTxFrequency ?? 0,
        rawMarginPercent: r.rawMarginPercent ?? 0,
        rawCategoryCriticality: r.rawCategoryCriticality ?? 1,
        rawSalesValue: r.rawSalesValue ?? 0,
      }));
      const res = await apiFetch<TopsisRunDetail>('/api/topsis/run', {
        method: 'POST',
        body: JSON.stringify({
          title: `${baseTitle} (Hitung Ulang)`,
          periodStart: activeDetail.run.periodStart,
          periodEnd: activeDetail.run.periodEnd,
          notes: `Hitung ulang dari Run #${activeDetail.run.id} dengan aturan TOPSIS Cost/Benefit murni (snapshot lama tetap tersimpan).`,
          candidates: recalcCandidates,
        }),
      });
      setActiveDetail(res);
      setFeedback({
        type: 'success',
        text: `Hitung ulang selesai sebagai Run #${res.run.id} (${res.results.length} obat). Snapshot riwayat lama tidak ditimpa.`,
      });
      await loadRuns(false);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghitung ulang TOPSIS.',
      });
    } finally {
      setRunningTopsis(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <AnimatedHeading
            as="h1"
            text="Penentuan Prioritas Pengadaan Obat pada Apotek Andhika Farma Menggunakan Metode TOPSIS"
            className="text-xl font-bold text-slate-900 tracking-tight"
          />
          <p className="text-xs text-slate-500 mt-0.5">
            Sistem Pendukung Keputusan multi-kriteria dengan transparansi penuh 8 tahapan perhitungan
            matriks TOPSIS.
          </p>
        </div>

        <SegmentedTabs
          layoutId="topsis-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          className="self-start shrink-0"
          items={[
            { key: 'analyze', label: 'Analisis & Bobot', icon: Calculator },
            { key: 'results', label: 'Hasil & 8 Tahap', icon: FileSpreadsheet },
            { key: 'history', label: `Riwayat (${runs.length})`, icon: History },
          ]}
        />
      </div>

      {/* Methodological Note Banner */}
      <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 flex items-start gap-3 text-xs text-sky-950">
        <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Aturan TOPSIS 10 Kriteria: Cost &amp; Benefit Murni</p>
          <p className="leading-relaxed text-sky-900">
            Dari 10 kriteria (<strong>K1–K10</strong>), <strong>6 kriteria Benefit</strong>{' '}
            (K1, K3, K7, K8, K9, K10) diproses dengan <strong>A+ = MAX</strong> &amp;{' '}
            <strong>A− = MIN</strong> (skor 5 paling ideal), sedangkan{' '}
            <strong>4 kriteria Cost murni</strong>: <strong>K2 (Sisa Stok Fisik)</strong>,{' '}
            <strong>K4 (Masa Kedaluwarsa)</strong>, <strong>K5 (Harga Beli)</strong>, dan{' '}
            <strong>K6 (Rasio Stok vs Minimum)</strong> diproses langsung sebagai{' '}
            <strong>COST</strong> dengan <strong>A+ = MIN</strong> &amp; <strong>A− = MAX</strong>{' '}
            (skor 1 paling ideal) tanpa pembalikan skor.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: ANALISIS BARU & BOBOT ==================== */}
      {activeTab === 'analyze' && (
        <div className="space-y-6">
          {/* Criteria & Weights Panel */}
          <MotionCard index={0} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <AnimatedHeading
                  as="h2"
                  text="Kriteria & Pembobotan TOPSIS"
                  className="text-sm font-bold text-slate-900"
                />
                <p className="text-xs text-slate-500">
                  {isAdmin
                    ? 'Sebagai Admin, Anda dapat menyesuaikan bobot kepentingan kriteria K1–K10.'
                    : 'Mode Petugas/Apoteker: bobot kriteria hanya dapat diubah oleh Admin.'}
                </p>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setRulesModalOpen(true)}
                    className="px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>Lihat Tabel Konversi Skor (K1–K10)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveWeights}
                    disabled={savingWeights}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingWeights ? 'Menyimpan...' : 'Simpan Bobot'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                    <th className="py-2.5 px-4">Kode</th>
                    <th className="py-2.5 px-4">Nama Kriteria</th>
                    <th className="py-2.5 px-4">Jenis Asli</th>
                    <th className="py-2.5 px-4">Diproses pada Matriks</th>
                    <th className="py-2.5 px-4 text-right">Bobot (W)</th>
                    <th className="py-2.5 px-4">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingCriteria && criteria.length === 0 ? (
                    <TableRowsSkeleton cols={6} rows={10} />
                  ) : (
                    criteria.map((c) => {
                      const activeType = c.type ?? c.calculationType ?? c.originalType;
                      const isCost = activeType === 'cost';
                      return (
                        <tr key={c.code}>
                          <td className="py-2.5 px-4 font-mono font-bold text-sky-700">{c.code}</td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">{c.name}</td>
                          <td
                            className={`py-2.5 px-4 uppercase font-semibold ${
                              isCost ? 'text-amber-700' : 'text-sky-700'
                            }`}
                          >
                            {isCost ? 'Cost' : 'Benefit'}
                          </td>
                          <td
                            className={`py-2.5 px-4 uppercase font-semibold ${
                              isCost ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {isCost ? 'Cost (A+ = MIN)' : 'Benefit (A+ = MAX)'}
                          </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          {isAdmin ? (
                            <input
                              type="number"
                              min="1"
                              max="10"
                              step="1"
                              value={weightEdits[c.code] ?? String(c.weight)}
                              onChange={(e) =>
                                setWeightEdits((prev) => ({ ...prev, [c.code]: e.target.value }))
                              }
                              className="w-16 px-2 py-1 text-right border border-slate-200 rounded-md font-bold tabular-nums"
                            />
                          ) : (
                            <span className="font-bold text-slate-900">{c.weight}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 max-w-md">{c.description}</td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </MotionCard>

          {/* Analysis Period & Candidate Selection */}
          <MotionCard index={1} hoverLift={false} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Judul Analisis Pengadaan
                    </label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Periode Penjualan Mulai
                    </label>
                    <input
                      type="date"
                      value={periodStart}
                      onChange={(e) => setPeriodStart(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Periode Penjualan Akhir
                    </label>
                    <input
                      type="date"
                      value={periodEnd}
                      onChange={(e) => setPeriodEnd(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRunTopsis}
                  disabled={runningTopsis || selectedIds.size < 2}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-2 cursor-pointer disabled:opacity-50 shrink-0 self-start lg:self-auto"
                >
                  <Calculator className="w-4 h-4" />
                  <span>
                    {runningTopsis
                      ? 'Menghitung TOPSIS...'
                      : `Hitung & Simpan TOPSIS (${selectedIds.size} obat)`}
                  </span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => setCandidateSearch(e.target.value)}
                      placeholder="Cari obat kandidat..."
                      className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <select
                    value={candidateMode}
                    onChange={(e) =>
                      setCandidateMode(e.target.value as 'featured' | 'critical' | 'search')
                    }
                    className="px-3 py-1.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="featured">Obat Aktif &amp; Prioritas</option>
                    <option value="critical">Hanya Stok Menipis / Habis</option>
                    <option value="search">Semua Obat</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setRulesModalOpen(true)}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      title="Lihat Tabel Konversi Skor (K1–K10)"
                    >
                      <Info className="w-3.5 h-3.5" />
                      <span>Lihat Tabel Konversi Skor (K1–K10)</span>
                    </button>
                  )}
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Catatan analisis (opsional)..."
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-full sm:w-64"
                  />
                </div>
              </div>
            </div>

            {/* Candidate Table */}
            <div className="overflow-x-auto xl:overflow-x-visible">
              <table className="w-full min-w-[980px] xl:min-w-0 xl:table-fixed text-left border-collapse text-xs xl:text-[10.5px] 2xl:text-[11px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10.5px] xl:text-[9.5px] 2xl:text-[10px] font-semibold text-slate-500 uppercase tracking-tight leading-tight">
                    <th className="py-2 px-2 xl:px-1 w-9 xl:w-[28px] 2xl:w-[32px] text-center">
                      <button
                        type="button"
                        onClick={toggleAll}
                        className="text-slate-600 hover:text-sky-700 cursor-pointer inline-flex items-center justify-center"
                        title="Pilih Semua / Batal Semua"
                      >
                        {selectedIds.size === candidates.length && candidates.length > 0 ? (
                          <CheckSquare className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-sky-600" />
                        ) : (
                          <Square className="w-4 h-4 xl:w-3.5 xl:h-3.5" />
                        )}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 xl:px-2 min-w-[200px] xl:min-w-0">Obat Alternatif</th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[44px] 2xl:w-[52px] text-right whitespace-nowrap">
                      Jual
                      <span className="block text-[8.5px] font-bold text-slate-400">(K1)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[44px] 2xl:w-[52px] text-right whitespace-nowrap">
                      Stok
                      <span className="block text-[8.5px] font-bold text-slate-400">(K2)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[42px] 2xl:w-[48px] text-right whitespace-nowrap">
                      Lead
                      <span className="block text-[8.5px] font-bold text-slate-400">(K3)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[46px] 2xl:w-[54px] text-right whitespace-nowrap">
                      ED
                      <span className="block text-[8.5px] font-bold text-slate-400">(K4)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[78px] 2xl:w-[90px] text-right whitespace-nowrap">
                      Hrg
                      <span className="block text-[8.5px] font-bold text-slate-400">(K5)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[46px] 2xl:w-[52px] text-right whitespace-nowrap">
                      Rasio
                      <span className="block text-[8.5px] font-bold text-slate-400">(K6)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[40px] 2xl:w-[46px] text-right whitespace-nowrap">
                      Frek
                      <span className="block text-[8.5px] font-bold text-slate-400">(K7)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[48px] 2xl:w-[56px] text-right whitespace-nowrap">
                      Mgn
                      <span className="block text-[8.5px] font-bold text-slate-400">(K8)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[41px] 2xl:w-[48px] text-right whitespace-nowrap">
                      Kritis
                      <span className="block text-[8.5px] font-bold text-slate-400">(K9)</span>
                    </th>
                    <th className="py-2 px-1.5 xl:px-1 xl:w-[90px] 2xl:w-[104px] text-right whitespace-nowrap">
                      Omzet
                      <span className="block text-[8.5px] font-bold text-slate-400">(K10)</span>
                    </th>
                    <th className="py-2 px-2 xl:px-1.5 w-[172px] xl:w-[164px] 2xl:w-[186px] text-center whitespace-nowrap">
                      Skor K1–K10 (1–5)
                      <span className="block text-[8.5px] font-normal text-slate-400 normal-case">
                        K1–K5 / K6–K10
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingCandidates ? (
                    <TableRowsSkeleton cols={13} rows={6} />
                  ) : candidates.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="py-8 text-center text-slate-500">
                        Tidak ada kandidat obat ditemukan.
                      </td>
                    </tr>
                  ) : (
                    candidates.map((c) => {
                      const checked = selectedIds.has(c.medicineId);
                      return (
                        <tr
                          key={c.medicineId}
                          className={checked ? 'bg-sky-50/40' : 'hover:bg-slate-50/60'}
                        >
                          <td className="py-2 px-2 xl:px-1 text-center align-middle">
                            <button
                              type="button"
                              onClick={() => toggleSelect(c.medicineId)}
                              className="cursor-pointer text-slate-600 inline-flex items-center justify-center"
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 xl:w-3.5 xl:h-3.5 text-sky-600" />
                              ) : (
                                <Square className="w-4 h-4 xl:w-3.5 xl:h-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-2.5 xl:px-2 min-w-[200px] xl:min-w-0 align-middle">
                            <p
                              className="font-semibold text-slate-900 leading-snug break-words"
                              title={c.medicineName}
                            >
                              {c.medicineName}
                            </p>
                            <p className="text-[10px] xl:text-[9.5px] text-slate-500 leading-tight mt-0.5 truncate">
                              <span className="font-mono">{c.medicinePlu}</span> · {c.unit} ·{' '}
                              {c.categoryName}
                            </p>
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {formatNumber(c.rawSales, Number.isInteger(c.rawSales) ? 0 : 2)}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums font-semibold whitespace-nowrap align-middle">
                            {formatNumber(c.rawStock, Number.isInteger(c.rawStock) ? 0 : 2)}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {c.rawLeadTime} hr
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {c.rawExpiryMonths} bln
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap tracking-tighter xl:text-[10px] 2xl:text-[10.5px] align-middle">
                            {formatRupiah(c.rawPurchasePrice)}
                            {c.isEstimatedPrice ? ' *' : ''}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {formatCriterionRawValue('K6', c.rawStockRatio)}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {formatNumber(c.rawTxFrequency, 0)}x
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {formatCriterionRawValue('K8', c.rawMarginPercent)}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap align-middle">
                            {formatCriterionRawValue('K9', c.rawCategoryCriticality)}
                          </td>
                          <td className="py-2 px-1.5 xl:px-1 text-right tabular-nums whitespace-nowrap tracking-tighter xl:text-[10px] 2xl:text-[10.5px] align-middle">
                            {formatCriterionRawValue('K10', c.rawSalesValue)}
                          </td>
                          <td className="py-1.5 px-2 xl:px-1.5 align-middle">
                            <div className="grid grid-cols-5 gap-x-1 gap-y-1 xl:gap-x-0.5 2xl:gap-x-1 font-mono tabular-nums mx-auto w-fit">
                              {TOPSIS_CRITERIA_CODES.map((code) => {
                                const overrideKey = `override${code}` as OverrideScoreField;
                                const rule = CRITERIA_SCORE_RULES[code];
                                const rawVal = getCriterionRawValue(c, code);
                                const evalRes = evaluateCriterionScore(
                                  code,
                                  rawVal,
                                  c[overrideKey],
                                );
                                const inputEl = (
                                  <input
                                    type="number"
                                    min="1"
                                    max="5"
                                    value={evalRes.score}
                                    onChange={(e) =>
                                      updateOverrideScore(
                                        c.medicineId,
                                        overrideKey,
                                        e.target.value,
                                      )
                                    }
                                    aria-label={`Skor ${code} untuk ${c.medicineName}`}
                                    className={`w-7 2xl:w-[30px] h-5 py-0 px-0.5 text-center border rounded text-[10px] font-bold leading-none focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                      evalRes.isOverridden
                                        ? 'border-amber-400 bg-amber-50/70 text-amber-900'
                                        : 'border-slate-200 bg-white text-slate-900'
                                    }`}
                                  />
                                );
                                return (
                                  <div key={code} className="flex flex-col items-center gap-0.5">
                                    <span className="text-[8px] font-semibold text-slate-400 leading-none">
                                      {code}
                                    </span>
                                    {isAdmin ? (
                                      <ScoreRuleTooltip
                                        title={`${code} — ${rule.name}`}
                                        badgeText={rule.type === 'cost' ? 'COST' : 'BENEFIT'}
                                        content={evalRes.explanation}
                                        subtext={
                                          evalRes.isOverridden
                                            ? 'Kosongkan angka untuk kembali ke skor otomatis.'
                                            : rule.directionNote
                                        }
                                      >
                                        {inputEl}
                                      </ScoreRuleTooltip>
                                    ) : (
                                      inputEl
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
              * Harga beli bernilai 0 pada PDF awal diestimasi 78% dari harga jual agar penilaian K5
              dan margin K8 tetap akurat. Seluruh nilai K6–K10 dihitung otomatis dari database; Anda
              tetap dapat mengubah skor 1–5 secara manual sebelum menghitung TOPSIS.
            </div>
          </MotionCard>
        </div>
      )}

      {/* ==================== TAB 2: HASIL & 8 TAHAP PERHITUNGAN ==================== */}
      {activeTab === 'results' && (
        <div className="space-y-6">
          {loadingDetail ? (
            <TopsisDetailSkeleton />
          ) : !activeDetail ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Belum ada hasil perhitungan TOPSIS yang dipilih.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('analyze')}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 rounded-lg cursor-pointer"
              >
                Buat Analisis TOPSIS Baru
              </button>
            </div>
          ) : (
            <>
              {/* Summary Bar + Print/Export */}
              <MotionCard index={0} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-sky-700 uppercase tracking-wider">
                    Hasil Perhitungan TOPSIS #{activeDetail.run.id}
                  </p>
                  <AnimatedHeading
                    as="h2"
                    text={activeDetail.run.title}
                    className="text-base font-bold text-slate-900 mt-0.5"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Periode: {formatDate(activeDetail.run.periodStart)} s/d{' '}
                    {formatDate(activeDetail.run.periodEnd)} · Oleh:{' '}
                    {activeDetail.run.createdByName} · {activeDetail.results.length} Alternatif Obat
                  </p>
                </div>

                <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRecalculateRun}
                    disabled={runningTopsis}
                    className="px-3.5 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Buat perhitungan baru dari obat yang sama memakai aturan Cost/Benefit murni tanpa menimpa riwayat lama"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${runningTopsis ? 'animate-spin' : ''}`} />
                    <span>{runningTopsis ? 'Menghitung...' : 'Hitung Ulang'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Ekspor Excel</span>
                  </button>
                </div>
              </MotionCard>

              {/* Tahap 7 & 8: Nilai Preferensi & Ranking Prioritas */}
              <MotionCard index={1} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <AnimatedHeading
                    as="h3"
                    text="Tahap 6, 7 & 8: Jarak Ideal (D+ / D-), Nilai Preferensi (V) & Ranking Prioritas Pengadaan"
                    className="text-sm font-bold text-slate-900"
                  />
                  <p className="text-xs text-slate-500">
                    Diurutkan dari nilai preferensi (V = D- / (D+ + D-)) tertinggi ke terendah.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-4">Ranking</th>
                        <th className="py-2.5 px-4">Kode PLU</th>
                        <th className="py-2.5 px-4">Nama Obat</th>
                        <th className="py-2.5 px-4 text-right">D+</th>
                        <th className="py-2.5 px-4 text-right">D-</th>
                        <th className="py-2.5 px-4 text-right">Nilai V</th>
                        <th className="py-2.5 px-4">Rekomendasi Pengadaan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeDetail.results.map((r) => (
                        <tr key={r.medicineId} className={r.rank <= 3 ? 'bg-emerald-50/30' : ''}>
                          <td className="py-2.5 px-4 font-bold text-sky-700 tabular-nums">
                            #{r.rank}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">{r.medicinePlu}</td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {r.medicineName}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {r.distancePositive.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {r.distanceNegative.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                            {r.preferenceValue.toFixed(4)}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-800">
                            {r.priorityLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </MotionCard>

              {/* Tahap 1: Matriks Keputusan (X) */}
              <MotionCard index={2} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <AnimatedHeading
                      as="h3"
                      text="Tahap 1: Matriks Keputusan (X) — Data Aktual & Konversi Skor 1–5"
                      className="text-sm font-bold text-slate-900"
                    />
                    {isAdmin && (
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Klik atau arahkan kursor ke angka skor berwarna biru untuk melihat asal rentang konversinya.
                      </p>
                    )}
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setRulesModalOpen(true)}
                      className="no-print px-3 py-1.5 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0"
                    >
                      <Info className="w-3.5 h-3.5" />
                      <span>Lihat Tabel Konversi Skor (K1–K10)</span>
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-4 whitespace-nowrap">Alternatif Obat</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K1 Jual</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K2 Stok</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K3 Lead</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K4 ED</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K5 Harga</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K6 Rasio</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K7 Frek</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K8 Margin</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K9 Kritis</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">K10 Omzet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {activeDetail.results.map((r) => (
                        <tr key={r.medicineId}>
                          <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                            {r.medicineName}
                          </td>
                          {TOPSIS_CRITERIA_CODES.map((code) => {
                            const scoreKey = `score${code}` as keyof TopsisAlternativeResult;
                            const storedScore = Number(r[scoreKey] ?? 1);
                            const rule = CRITERIA_SCORE_RULES[code];
                            const rawVal = getCriterionRawValue(r, code);
                            const evalRes = evaluateCriterionScore(code, rawVal, storedScore);
                            const compactRaw =
                              code === 'K1'
                                ? formatNumber(rawVal, Number.isInteger(rawVal) ? 0 : 2)
                                : code === 'K2'
                                  ? formatNumber(rawVal, Number.isInteger(rawVal) ? 0 : 2)
                                  : code === 'K3'
                                    ? `${formatNumber(rawVal, Number.isInteger(rawVal) ? 0 : 1)} hr`
                                    : code === 'K4'
                                      ? `${formatNumber(rawVal, Number.isInteger(rawVal) ? 0 : 1)} bln`
                                      : code === 'K7'
                                        ? `${formatNumber(rawVal, 0)}x`
                                        : formatCriterionRawValue(code, rawVal);

                            return (
                              <td key={code} className="py-2.5 px-2 text-right whitespace-nowrap">
                                {compactRaw} (
                                {isAdmin ? (
                                  <ScoreRuleTooltip
                                    title={`${code} — ${rule.name}`}
                                    badgeText={rule.type === 'cost' ? 'COST' : 'BENEFIT'}
                                    content={
                                      evalRes.isOverridden
                                        ? `${rule.shortLabel}: ${evalRes.formattedValue} → aturan aktif ${evalRes.tierLabel} (Skor ${evalRes.autoScore}) · skor tersimpan = ${storedScore}`
                                        : evalRes.explanation
                                    }
                                    subtext={rule.directionNote}
                                  >
                                    <button
                                      type="button"
                                      className={`font-bold underline decoration-dotted underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 rounded px-0.5 ${
                                        evalRes.isOverridden
                                          ? 'text-amber-700 decoration-amber-500'
                                          : 'text-sky-700 decoration-sky-400'
                                      }`}
                                      aria-label={`Penjelasan skor ${code} untuk ${r.medicineName}`}
                                    >
                                      {storedScore}
                                    </button>
                                  </ScoreRuleTooltip>
                                ) : (
                                  <strong className="text-sky-700">{storedScore}</strong>
                                )}
                                )
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </MotionCard>

              {/* Tahap 2: Matriks Normalisasi (R) */}
              <MotionCard index={3} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <AnimatedHeading
                    as="h3"
                    text="Tahap 2: Matriks Normalisasi (R) — r(ij) = x(ij) / √Σx(ij)²"
                    className="text-sm font-bold text-slate-900"
                  />
                  <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums leading-relaxed">
                    Pembagi:{' '}
                    {TOPSIS_CRITERIA_CODES.map(
                      (code) => `${code}=${Number(activeDetail.divisors[code] ?? 0).toFixed(4)}`,
                    ).join(' · ')}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-4 whitespace-nowrap">Alternatif Obat</th>
                        {TOPSIS_CRITERIA_CODES.map((code) => (
                          <th key={code} className="py-2.5 px-2 text-right whitespace-nowrap">
                            R ({code})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {activeDetail.results.map((r) => (
                        <tr key={r.medicineId}>
                          <td className="py-2.5 px-4 font-sans font-semibold text-slate-900 whitespace-nowrap">
                            {r.medicineName}
                          </td>
                          {TOPSIS_CRITERIA_CODES.map((code) => {
                            const key = `norm${code}` as keyof TopsisAlternativeResult;
                            return (
                              <td key={code} className="py-2.5 px-2 text-right">
                                {Number(r[key] ?? 0).toFixed(4)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </MotionCard>

              {/* Tahap 3, 4 & 5: Matriks Terbobot (Y) + A+ & A- */}
              <MotionCard index={4} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <AnimatedHeading
                    as="h3"
                    text="Tahap 3, 4 & 5: Matriks Normalisasi Terbobot (Y) serta Solusi Ideal Positif (A+) & Negatif (A-)"
                    className="text-sm font-bold text-slate-900"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-4 whitespace-nowrap">Alternatif / Solusi Ideal</th>
                        {TOPSIS_CRITERIA_CODES.map((code) => (
                          <th key={code} className="py-2.5 px-2 text-right whitespace-nowrap">
                            Y ({code})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {activeDetail.results.map((r) => (
                        <tr key={r.medicineId}>
                          <td className="py-2.5 px-4 font-sans font-semibold text-slate-900 whitespace-nowrap">
                            {r.medicineName}
                          </td>
                          {TOPSIS_CRITERIA_CODES.map((code) => {
                            const key = `weighted${code}` as keyof TopsisAlternativeResult;
                            return (
                              <td key={code} className="py-2.5 px-2 text-right">
                                {Number(r[key] ?? 0).toFixed(4)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      <tr className="bg-emerald-50/70 font-bold text-emerald-800">
                        <td className="py-2.5 px-4 font-sans whitespace-nowrap">
                          Solusi Ideal Positif (A+)
                        </td>
                        {TOPSIS_CRITERIA_CODES.map((code) => (
                          <td key={code} className="py-2.5 px-2 text-right">
                            {Number(activeDetail.idealPositive[code] ?? 0).toFixed(4)}
                          </td>
                        ))}
                      </tr>
                      <tr className="bg-rose-50/60 font-bold text-rose-800">
                        <td className="py-2.5 px-4 font-sans whitespace-nowrap">
                          Solusi Ideal Negatif (A-)
                        </td>
                        {TOPSIS_CRITERIA_CODES.map((code) => (
                          <td key={code} className="py-2.5 px-2 text-right">
                            {Number(activeDetail.idealNegative[code] ?? 0).toFixed(4)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </MotionCard>
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 3: RIWAYAT PERHITUNGAN ==================== */}
      {activeTab === 'history' && (
        <MotionCard index={0} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <AnimatedHeading
              as="h2"
              text="Riwayat Perhitungan TOPSIS"
              className="text-sm font-bold text-slate-900"
            />
            <p className="text-xs text-slate-500">
              Pilih salah satu riwayat untuk melihat seluruh 8 tahap matriks dan mencetak hasil.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                  <th className="py-3 px-4">Tanggal Hitung</th>
                  <th className="py-3 px-4">Judul Analisis</th>
                  <th className="py-3 px-4">Periode Data</th>
                  <th className="py-3 px-4">Oleh</th>
                  <th className="py-3 px-4 text-right">Alternatif</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingRuns && runs.length === 0 ? (
                  <TableRowsSkeleton cols={6} rows={5} />
                ) : runs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Belum ada riwayat perhitungan tersimpan.
                    </td>
                  </tr>
                ) : (
                  runs.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTime(run.createdAt)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{run.title}</td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDate(run.periodStart)} – {formatDate(run.periodEnd)}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{run.createdByName}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold">
                        {formatNumber(run.totalAlternatives, 0)} obat
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={async () => {
                            await loadRunDetail(run.id);
                            setActiveTab('results');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-md cursor-pointer"
                        >
                          Buka Detail
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteRunTarget(run)}
                            className="p-1.5 text-slate-500 hover:text-rose-600 rounded-md ml-1 cursor-pointer"
                            title="Hapus Riwayat"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </MotionCard>
      )}

      <MotionModal
        open={Boolean(deleteRunTarget)}
        onClose={() => setDeleteRunTarget(null)}
        maxWidthClass="max-w-sm"
      >
        {deleteRunTarget && (
          <div className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Hapus Riwayat TOPSIS</h3>
            <p className="text-xs text-slate-600">
              Yakin ingin menghapus riwayat <strong>{deleteRunTarget.title}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteRunTarget(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteRun}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        )}
      </MotionModal>
      {isAdmin && (
        <CriteriaScoreRulesModal
          open={rulesModalOpen}
          onClose={() => setRulesModalOpen(false)}
          criteria={criteria}
        />
      )}
    </div>
  );
}

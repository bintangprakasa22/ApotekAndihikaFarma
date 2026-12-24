import React, { useMemo, useState } from 'react';
import { BookOpen, Info, X } from 'lucide-react';
import { MotionModal } from './MotionModal';
import {
  CRITERIA_SCORE_RULES,
  K9_CATEGORY_CRITICALITY_LEGEND,
  TOPSIS_CRITERIA_CODES,
  TopsisCriterionCode,
} from '../lib/topsis';

interface ActiveCriterionWeight {
  code: TopsisCriterionCode;
  weight: number;
}

interface CriteriaScoreRulesModalProps {
  open: boolean;
  onClose: () => void;
  criteria?: ActiveCriterionWeight[];
}

type FilterMode = 'all' | 'benefit' | 'cost';

export function CriteriaScoreRulesModal({
  open,
  onClose,
  criteria = [],
}: CriteriaScoreRulesModalProps) {
  const [filter, setFilter] = useState<FilterMode>('all');

  const weightMap = useMemo(() => {
    const map = new Map<TopsisCriterionCode, number>();
    for (const c of criteria) map.set(c.code, c.weight);
    return map;
  }, [criteria]);

  const rules = useMemo(() => {
    const all = TOPSIS_CRITERIA_CODES.map((code) => CRITERIA_SCORE_RULES[code]);
    if (filter === 'all') return all;
    return all.filter((r) => r.originalType === filter);
  }, [filter]);

  const benefitCount = TOPSIS_CRITERIA_CODES.filter(
    (code) => CRITERIA_SCORE_RULES[code].originalType === 'benefit',
  ).length;
  const costCount = TOPSIS_CRITERIA_CODES.length - benefitCount;

  return (
    <MotionModal open={open} onClose={onClose} maxWidthClass="max-w-6xl">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-white px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Tabel Dokumentasi &amp; Konversi Skor Kriteria (K1–K10)
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Sumber aturan terpusat <code className="font-mono text-sky-700">CRITERIA_SCORE_RULES</code>{' '}
              yang digunakan otomatis oleh perhitungan TOPSIS, tabel kandidat, tooltip skor, dan server.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer shrink-0"
          aria-label="Tutup modal konversi skor"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        {/* Methodological Callout */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-950">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-bold">Prinsip Anti-Pembalikan Ganda (Benefit Skor Konversi)</p>
            <p className="text-[11.5px] text-amber-900">
              Seluruh 10 kriteria diproses di matriks TOPSIS sebagai{' '}
              <strong>BENEFIT (SKOR KONVERSI)</strong>. Untuk 4 kriteria berjenis asli{' '}
              <strong>COST</strong> (K2, K4, K5, K6), arah penilaian telah dibalik saat konversi ke
              skala 1–5 sehingga <strong>skor 5 selalu mewakili kondisi paling mendesak/menguntungkan</strong>{' '}
              secara prioritas pengadaan.
            </p>
          </div>
        </div>

        {/* Filter Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({TOPSIS_CRITERIA_CODES.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('benefit')}
              className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                filter === 'benefit'
                  ? 'bg-white text-sky-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Benefit Asli ({benefitCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('cost')}
              className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                filter === 'cost'
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cost Asli ({costCount})
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Rentang dibuat kontinu tanpa tumpang tindih (overlap) dan aman terhadap nilai{' '}
            <code className="font-mono">null</code> atau <code className="font-mono">0</code>.
          </p>
        </div>

        {/* Rules Matrix Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wide">
                  <th className="py-2.5 px-3 w-[56px]">Kode</th>
                  <th className="py-2.5 px-3 w-[200px]">Kriteria &amp; Satuan</th>
                  <th className="py-2.5 px-2.5 w-[74px] text-center">Asli</th>
                  <th className="py-2.5 px-2.5 w-[86px] text-center">Matriks</th>
                  <th className="py-2.5 px-2 w-[56px] text-right">W</th>
                  <th className="py-2.5 px-2 text-center bg-slate-100/70">Skor 1</th>
                  <th className="py-2.5 px-2 text-center bg-slate-100/70">Skor 2</th>
                  <th className="py-2.5 px-2 text-center bg-slate-100/70">Skor 3</th>
                  <th className="py-2.5 px-2 text-center bg-sky-50/70 text-sky-800">Skor 4</th>
                  <th className="py-2.5 px-2 text-center bg-emerald-50/80 text-emerald-800">
                    Skor 5
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rules.map((r) => {
                  const activeWeight = weightMap.get(r.code) ?? r.defaultWeight;
                  const isCost = r.originalType === 'cost';
                  const isWeightChanged = activeWeight !== r.defaultWeight;
                  return (
                    <tr key={r.code} className="hover:bg-slate-50/60 align-top">
                      <td className="py-2.5 px-3 font-mono font-bold text-sky-700 whitespace-nowrap">
                        {r.code}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900 leading-tight">
                          {r.name}{' '}
                          <span className="font-normal text-slate-400">({r.unit})</span>
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                          {r.directionNote}
                        </p>
                        <p className="text-[9.5px] text-slate-400 mt-0.5 leading-snug">
                          {r.nullHandlingNote}
                        </p>
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded font-bold text-[10px] uppercase border ${
                            isCost
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-sky-50 text-sky-800 border-sky-200'
                          }`}
                        >
                          {isCost ? 'COST' : 'BENEFIT'}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-center">
                        <span className="inline-block px-2 py-0.5 rounded font-bold text-[10px] uppercase bg-emerald-50 text-emerald-800 border border-emerald-200">
                          BENEFIT
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-bold text-slate-900">{activeWeight}</span>
                        {isWeightChanged && (
                          <span className="block text-[9px] text-slate-400">
                            std: {r.defaultWeight}
                          </span>
                        )}
                      </td>
                      {r.tiers.map((tier) => (
                        <td
                          key={tier.score}
                          className={`py-2.5 px-2 text-center font-mono tabular-nums ${
                            tier.score === 5
                              ? 'bg-emerald-50/40 font-bold text-emerald-900'
                              : tier.score === 4
                                ? 'bg-sky-50/30 font-semibold text-sky-900'
                                : 'text-slate-700'
                          }`}
                        >
                          <span className="block whitespace-nowrap">{tier.label}</span>
                          {tier.note && (
                            <span className="block font-sans font-normal text-[9.5px] text-slate-500 mt-0.5">
                              {tier.note}
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* K9 Category Criticality Legend */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
          <p className="text-xs font-bold text-slate-800">
            Referensi Pemetaan Level Kekritisan Kategori Obat (K9)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
            {K9_CATEGORY_CRITICALITY_LEGEND.map((item) => (
              <div
                key={item.level}
                className="bg-white border border-slate-200 rounded-lg px-3 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-bold text-sky-700">Lv.{item.level}</span>
                  <span className="text-[10px] font-semibold text-slate-600">{item.label}</span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1 leading-snug">{item.categories}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </MotionModal>
  );
}

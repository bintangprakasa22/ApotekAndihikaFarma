-- Menyelaraskan metadata topsis_criteria agar K2, K4, K5, dan K6 diproses sebagai COST murni
-- (A+ = MIN, A- = MAX) tanpa pembalikan skor.
-- Catatan: Snapshot riwayat lama pada topsis_runs dan topsis_results tidak diubah.

UPDATE topsis_criteria
SET
  calculation_type = 'cost',
  description = 'Cost murni: makin sedikit sisa stok fisik makin kecil skornya (diprioritaskan melalui A+ = MIN).',
  updated_at = NOW()
WHERE code = 'K2';

UPDATE topsis_criteria
SET
  calculation_type = 'cost',
  description = 'Cost murni: makin pendek sisa masa kedaluwarsa batch terdekat makin kecil skornya (diprioritaskan melalui A+ = MIN).',
  updated_at = NOW()
WHERE code = 'K4';

UPDATE topsis_criteria
SET
  calculation_type = 'cost',
  description = 'Cost murni: harga beli satuan lebih ekonomis bernilai skor lebih kecil (diprioritaskan melalui A+ = MIN).',
  updated_at = NOW()
WHERE code = 'K5';

UPDATE topsis_criteria
SET
  calculation_type = 'cost',
  description = 'Cost murni: persentase stok terhadap batas minimum (makin defisit makin kecil skornya, diprioritaskan melalui A+ = MIN).',
  updated_at = NOW()
WHERE code = 'K6';

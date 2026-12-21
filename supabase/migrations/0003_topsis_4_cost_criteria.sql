-- Menetapkan 4 kriteria berjenis asli Cost (K2, K4, K5, K6) dan 6 Benefit (K1, K3, K7, K8, K9, K10).
-- K2 dan K6 sudah Cost; pembaruan ini mengubah K4 (Masa Kedaluwarsa) dan K5 (Harga Beli) menjadi Cost
-- tanpa mengubah bobot maupun perhitungan Benefit dari skor konversi 1-5 (menghindari pembalikan ganda).

UPDATE topsis_criteria
SET
  original_type = 'cost',
  calculation_type = 'benefit',
  description = 'Jenis asli Cost; semakin pendek sisa masa kedaluwarsa batch terdekat (bulan), semakin tinggi skor konversi prioritas Benefit.',
  updated_at = NOW()
WHERE code = 'K4';

UPDATE topsis_criteria
SET
  original_type = 'cost',
  calculation_type = 'benefit',
  description = 'Jenis asli Cost; harga beli satuan dari supplier (Rp) yang lebih ekonomis mendapat skor konversi prioritas Benefit lebih tinggi.',
  updated_at = NOW()
WHERE code = 'K5';

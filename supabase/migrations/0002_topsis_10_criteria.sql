-- Ekstensi SPK TOPSIS dari 5 kriteria (K1-K5) menjadi 10 kriteria (K1-K10)
-- Tanpa mengubah kriteria K1-K5 yang sudah ada.

ALTER TABLE topsis_results
  ADD COLUMN IF NOT EXISTS raw_stock_ratio DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS raw_tx_frequency DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS raw_margin_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS raw_category_criticality DOUBLE PRECISION NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS raw_sales_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS score_k6 INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS score_k7 INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS score_k8 INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS score_k9 INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS score_k10 INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS norm_k6 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS norm_k7 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS norm_k8 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS norm_k9 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS norm_k10 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weighted_k6 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weighted_k7 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weighted_k8 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weighted_k9 DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS weighted_k10 DOUBLE PRECISION NOT NULL DEFAULT 0;

INSERT INTO topsis_criteria (code, name, original_type, calculation_type, weight, description)
VALUES
  ('K6', 'Rasio Stok vs Minimum', 'cost', 'benefit', 4, 'Jenis asli Cost; persentase sisa stok terhadap batas minimum (semakin defisit semakin tinggi skor prioritas Benefit).'),
  ('K7', 'Frekuensi Transaksi Keluar', 'benefit', 'benefit', 3, 'Jumlah kejadian transaksi keluar pada periode analisis untuk mengukur konsistensi perputaran obat.'),
  ('K8', 'Margin Keuntungan', 'benefit', 'benefit', 3, 'Persentase margin harga jual terhadap harga beli untuk memprioritaskan obat bernilai tambah tinggi.'),
  ('K9', 'Kekritisan Kategori Obat', 'benefit', 'benefit', 4, 'Tingkat urgensi klinis kategori obat (antibiotik & obat kronis mendapat skor tertinggi).'),
  ('K10', 'Nilai Penjualan (Omzet)', 'benefit', 'benefit', 2, 'Total nilai omzet stok keluar pada periode analisis (Rp) untuk mencegah kehilangan pendapatan akibat stockout.')
ON CONFLICT (code) DO NOTHING;

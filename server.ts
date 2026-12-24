import 'dotenv/config';
import express from 'express';
import path from 'path';
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  categories,
  medicineBatches,
  medicines,
  notifications,
  profiles,
  stockMovements,
  suppliers,
  topsisCriteria,
  topsisResults,
  topsisRuns,
} from './src/db/schema.ts';
import { ensureDatabaseSeeded } from './src/db/seed.ts';
import { AuthRequest, requireAuth, requireRole } from './src/middleware/auth.ts';
import {
  calculateTopsis,
  CRITERIA_SCORE_RULES,
  DEFAULT_TOPSIS_CRITERIA,
  getCategoryCriticalityScore,
  scoreK1Sales,
  scoreK2Stock,
  scoreK3LeadTime,
  scoreK4ExpiryMonths,
  scoreK5PurchasePrice,
  scoreK6StockRatio,
  scoreK7TxFrequency,
  scoreK8MarginPercent,
  scoreK9CategoryCriticality,
  scoreK10SalesValue,
  sortCriteriaByCode,
  TOPSIS_CRITERIA_CODES,
  TopsisCandidateInput,
  TopsisCriterionCode,
  TopsisCriterionConfig,
} from './src/lib/topsis.ts';
import { processStockIn, processStockOut } from './src/services/inventory.ts';
import { recordAuditLog, syncMedicineNotifications } from './src/services/alerts.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const VALID_CRITERIA_SET = new Set<string>(TOPSIS_CRITERIA_CODES);

function parseDateBoundary(raw: unknown, endOfDay: boolean): Date | null {
  const str = String(raw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const d = new Date(`${str}T${endOfDay ? '23:59:59' : '00:00:00'}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseOptionalPositiveInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function toFiniteNumber(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function toOptionalScore(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n) : undefined;
}

// Health check (no eager DB probe)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Apotek Andhika Farma API' });
});

// Current user profile + lazy seed trigger
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const unreadRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(eq(notifications.isRead, false));

    res.json({
      profile: req.profile,
      unreadNotifications: unreadRes[0]?.count ?? 0,
    });
  } catch (error) {
    console.error('Error in GET /api/me:', error);
    res.status(500).json({ error: 'Gagal memuat profil pengguna.' });
  }
});

function parseTimestampSafe(raw: unknown, fallback: Date): Date {
  if (!raw) return new Date(fallback.getTime());
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? new Date(fallback.getTime()) : new Date(raw.getTime());
  }
  const str = String(raw).trim();
  if (!str) return new Date(fallback.getTime());
  // Normalize PostgreSQL "YYYY-MM-DD HH:mm:ss" strings to ISO UTC format for cross-runtime safety
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str) && !/[Z+-]\d{0,2}:?\d{0,2}$/.test(str)
      ? `${str.replace(' ', 'T')}Z`
      : str;
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  const fallbackParsed = new Date(str);
  return Number.isNaN(fallbackParsed.getTime()) ? new Date(fallback.getTime()) : fallbackParsed;
}

// Dashboard stats, 14-day chart, and recent activities
app.get('/api/dashboard', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();

    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const plus90Str = new Date(today.getTime() + 90 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const [
      statsRows,
      txCountRows,
      latestMvRows,
      recentMovements,
      urgentMedicines,
      latestTopsis,
    ] = await Promise.all([
      db
        .select({
          totalMedicines: sql<number>`count(*)::int`,
          totalStock: sql<number>`coalesce(sum(${medicines.stock}), 0)::double precision`,
          outOfStockCount: sql<number>`count(*) filter (where ${medicines.stock} <= 0)::int`,
          lowStockCount: sql<number>`count(*) filter (where ${medicines.stock} > 0 and ${medicines.stock} <= ${medicines.minStock})::int`,
          nearExpiryCount: sql<number>`count(*) filter (where ${medicines.nearestExpiredDate} is not null and ${medicines.nearestExpiredDate} <= ${plus90Str} and ${medicines.stock} > 0)::int`,
        })
        .from(medicines),
      db.select({ totalTransactions: sql<number>`count(*)::int` }).from(stockMovements),
      db
        .select({ maxDate: sql<string | null>`max(${stockMovements.movementDate})` })
        .from(stockMovements),
      db
        .select({
          id: stockMovements.id,
          medicineId: stockMovements.medicineId,
          medicinePlu: medicines.pluCode,
          medicineName: medicines.name,
          unit: medicines.unit,
          movementType: stockMovements.movementType,
          referenceType: stockMovements.referenceType,
          quantity: stockMovements.quantity,
          stockAfter: stockMovements.stockAfter,
          userName: stockMovements.userName,
          notes: stockMovements.notes,
          movementDate: stockMovements.movementDate,
        })
        .from(stockMovements)
        .innerJoin(medicines, eq(stockMovements.medicineId, medicines.id))
        .orderBy(desc(stockMovements.movementDate), desc(stockMovements.id))
        .limit(8),
      db
        .select({
          id: medicines.id,
          pluCode: medicines.pluCode,
          name: medicines.name,
          unit: medicines.unit,
          stock: medicines.stock,
          minStock: medicines.minStock,
          nearestExpiredDate: medicines.nearestExpiredDate,
        })
        .from(medicines)
        .where(
          or(
            lte(medicines.stock, medicines.minStock),
            and(
              sql`${medicines.nearestExpiredDate} is not null`,
              lte(medicines.nearestExpiredDate, plus90Str),
            ),
          ),
        )
        .orderBy(asc(medicines.stock), asc(medicines.nearestExpiredDate))
        .limit(8),
      db
        .select({
          id: topsisRuns.id,
          title: topsisRuns.title,
          periodStart: topsisRuns.periodStart,
          periodEnd: topsisRuns.periodEnd,
          createdByName: topsisRuns.createdByName,
          totalAlternatives: topsisRuns.totalAlternatives,
          createdAt: topsisRuns.createdAt,
        })
        .from(topsisRuns)
        .orderBy(desc(topsisRuns.createdAt))
        .limit(1)
        .catch((err) => {
          console.error('Warning loading latestTopsisRun in GET /api/dashboard:', err);
          return [];
        }),
    ]);

    const statsRow = statsRows[0];
    const txCountRow = txCountRows[0];
    const latestMvRow = latestMvRows[0];

    // Chart data: 14 hari terakhir berdasarkan tanggal transaksi terbaru di database
    // (otomatis bergeser ke hari ini begitu ada transaksi baru masuk)
    const anchorDate = parseTimestampSafe(latestMvRow?.maxDate, today);
    anchorDate.setUTCHours(0, 0, 0, 0);
    const since14 = new Date(anchorDate.getTime() - 13 * 24 * 60 * 60 * 1000);
    const until14 = new Date(anchorDate.getTime() + 24 * 60 * 60 * 1000 - 1);

    const [mvRows, topPriorities] = await Promise.all([
      db
        .select({
          movementType: stockMovements.movementType,
          quantity: stockMovements.quantity,
          movementDate: stockMovements.movementDate,
        })
        .from(stockMovements)
        .where(
          and(gte(stockMovements.movementDate, since14), lte(stockMovements.movementDate, until14)),
        ),
      latestTopsis.length > 0
        ? db
            .select({
              id: topsisResults.id,
              rank: topsisResults.rank,
              medicinePlu: topsisResults.medicinePlu,
              medicineName: topsisResults.medicineName,
              unit: topsisResults.unit,
              rawStock: topsisResults.rawStock,
              rawSales: topsisResults.rawSales,
              preferenceValue: topsisResults.preferenceValue,
              priorityLabel: topsisResults.priorityLabel,
            })
            .from(topsisResults)
            .where(eq(topsisResults.runId, latestTopsis[0].id))
            .orderBy(asc(topsisResults.rank))
            .limit(5)
            .catch((err) => {
              console.error('Warning loading topPriorities in GET /api/dashboard:', err);
              return [];
            })
        : Promise.resolve([]),
    ]);

    const dailyMap = new Map<string, { date: string; label: string; stockIn: number; stockOut: number }>();
    for (let i = 0; i < 14; i++) {
      const d = new Date(since14.getTime() + i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', timeZone: 'UTC' });
      dailyMap.set(key, { date: key, label, stockIn: 0, stockOut: 0 });
    }

    for (const mv of mvRows) {
      const key = parseTimestampSafe(mv.movementDate, anchorDate).toISOString().slice(0, 10);
      const bucket = dailyMap.get(key);
      if (bucket) {
        const qty = Number(mv.quantity) || 0;
        if (mv.movementType === 'in') bucket.stockIn += qty;
        else if (mv.movementType === 'out') bucket.stockOut += qty;
      }
    }

    res.json({
      stats: {
        totalMedicines: Number(statsRow?.totalMedicines ?? 0),
        totalStock: Math.round(Number(statsRow?.totalStock ?? 0) * 100) / 100,
        lowStockCount: Number(statsRow?.lowStockCount ?? 0),
        outOfStockCount: Number(statsRow?.outOfStockCount ?? 0),
        nearExpiryCount: Number(statsRow?.nearExpiryCount ?? 0),
        totalTransactions: Number(txCountRow?.totalTransactions ?? 0),
      },
      today: todayStr,
      chartData: Array.from(dailyMap.values()),
      recentMovements,
      urgentMedicines,
      latestTopsisRun: latestTopsis[0] ?? null,
      topPriorities,
    });
  } catch (error) {
    console.error('Error in GET /api/dashboard:', error);
    res.status(500).json({ error: 'Gagal memuat statistik dashboard.' });
  }
});

// ==================== CATEGORIES ====================
app.get('/api/categories', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const rows = await db
      .select({
        id: categories.id,
        code: categories.code,
        name: categories.name,
        description: categories.description,
        createdAt: categories.createdAt,
        medicineCount: sql<number>`count(${medicines.id})::int`,
      })
      .from(categories)
      .leftJoin(medicines, eq(medicines.categoryId, categories.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.code));

    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/categories:', error);
    res.status(500).json({ error: 'Gagal memuat data kategori.' });
  }
});

app.post('/api/categories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (!code || !name) {
      return res.status(400).json({ error: 'Kode dan nama kategori wajib diisi.' });
    }

    const [created] = await db
      .insert(categories)
      .values({ code, name, description })
      .returning();

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'CREATE_CATEGORY',
      entityType: 'category',
      entityId: created.id,
      details: { code, name },
    });

    res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Error in POST /api/categories:', error);
    const msg =
      error instanceof Error && error.message.includes('unique')
        ? 'Kode kategori sudah digunakan.'
        : 'Gagal menambahkan kategori.';
    res.status(400).json({ error: msg });
  }
});

app.put('/api/categories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (!Number.isInteger(id) || !code || !name) {
      return res.status(400).json({ error: 'Data kategori tidak valid.' });
    }

    const [updated] = await db
      .update(categories)
      .set({ code, name, description })
      .where(eq(categories.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'UPDATE_CATEGORY',
      entityType: 'category',
      entityId: updated.id,
      details: { code, name },
    });

    res.json(updated);
  } catch (error) {
    console.error('Error in PUT /api/categories/:id:', error);
    res.status(400).json({ error: 'Gagal memperbarui kategori.' });
  }
});

app.delete('/api/categories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });

    const [deleted] = await db.delete(categories).where(eq(categories.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'DELETE_CATEGORY',
      entityType: 'category',
      entityId: id,
      details: { name: deleted.name },
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Error in DELETE /api/categories/:id:', error);
    res.status(500).json({ error: 'Gagal menghapus kategori.' });
  }
});

// ==================== SUPPLIERS ====================
app.get('/api/suppliers', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const rows = await db
      .select({
        id: suppliers.id,
        name: suppliers.name,
        address: suppliers.address,
        phone: suppliers.phone,
        email: suppliers.email,
        leadTimeDays: suppliers.leadTimeDays,
        createdAt: suppliers.createdAt,
        medicineCount: sql<number>`count(${medicines.id})::int`,
      })
      .from(suppliers)
      .leftJoin(medicines, eq(medicines.supplierId, suppliers.id))
      .groupBy(suppliers.id)
      .orderBy(asc(suppliers.name));

    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/suppliers:', error);
    res.status(500).json({ error: 'Gagal memuat data supplier.' });
  }
});

app.post('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const address = String(req.body.address || '').trim();
    const phone = String(req.body.phone || '').trim();
    const email = String(req.body.email || '').trim();
    const leadTimeDays = Number(req.body.leadTimeDays ?? 2);

    if (!name) return res.status(400).json({ error: 'Nama supplier wajib diisi.' });
    if (!Number.isFinite(leadTimeDays) || leadTimeDays < 0) {
      return res.status(400).json({ error: 'Lead time pengiriman tidak boleh negatif.' });
    }

    const [created] = await db
      .insert(suppliers)
      .values({ name, address, phone, email, leadTimeDays: Math.round(leadTimeDays) })
      .returning();

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'CREATE_SUPPLIER',
      entityType: 'supplier',
      entityId: created.id,
      details: { name, leadTimeDays },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/suppliers:', error);
    res.status(400).json({ error: 'Gagal menambahkan supplier.' });
  }
});

app.put('/api/suppliers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const name = String(req.body.name || '').trim();
    const address = String(req.body.address || '').trim();
    const phone = String(req.body.phone || '').trim();
    const email = String(req.body.email || '').trim();
    const leadTimeDays = Number(req.body.leadTimeDays ?? 2);

    if (!Number.isInteger(id) || !name || !Number.isFinite(leadTimeDays) || leadTimeDays < 0) {
      return res.status(400).json({ error: 'Data supplier tidak valid.' });
    }

    const [updated] = await db
      .update(suppliers)
      .set({ name, address, phone, email, leadTimeDays: Math.round(leadTimeDays) })
      .where(eq(suppliers.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Supplier tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'UPDATE_SUPPLIER',
      entityType: 'supplier',
      entityId: updated.id,
      details: { name, leadTimeDays: updated.leadTimeDays },
    });

    res.json(updated);
  } catch (error) {
    console.error('Error in PUT /api/suppliers/:id:', error);
    res.status(400).json({ error: 'Gagal memperbarui supplier.' });
  }
});

app.delete('/api/suppliers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });

    const [deleted] = await db.delete(suppliers).where(eq(suppliers.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Supplier tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'DELETE_SUPPLIER',
      entityType: 'supplier',
      entityId: id,
      details: { name: deleted.name },
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Error in DELETE /api/suppliers/:id:', error);
    res.status(500).json({ error: 'Gagal menghapus supplier.' });
  }
});

// ==================== MEDICINES ====================
app.get('/api/medicines', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const search = String(req.query.search || '').trim();
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : null;
    const status = String(req.query.status || 'all');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(5, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;

    const plus90Str = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const conditions = [];
    if (search) {
      conditions.push(or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`)));
    }
    if (categoryId && Number.isInteger(categoryId)) {
      conditions.push(eq(medicines.categoryId, categoryId));
    }
    if (supplierId && Number.isInteger(supplierId)) {
      conditions.push(eq(medicines.supplierId, supplierId));
    }
    if (status === 'out') {
      conditions.push(lte(medicines.stock, 0));
    } else if (status === 'low') {
      conditions.push(and(sql`${medicines.stock} > 0`, lte(medicines.stock, medicines.minStock)));
    } else if (status === 'near_expiry') {
      conditions.push(
        and(
          sql`${medicines.nearestExpiredDate} is not null`,
          lte(medicines.nearestExpiredDate, plus90Str),
          sql`${medicines.stock} > 0`,
        ),
      );
    } else if (status === 'normal') {
      conditions.push(sql`${medicines.stock} > ${medicines.minStock}`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRes] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(medicines)
      .where(whereClause);

    const total = countRes?.total ?? 0;

    const items = await db
      .select({
        id: medicines.id,
        pluCode: medicines.pluCode,
        name: medicines.name,
        categoryId: medicines.categoryId,
        categoryName: categories.name,
        supplierId: medicines.supplierId,
        supplierName: suppliers.name,
        supplierLeadTime: suppliers.leadTimeDays,
        unit: medicines.unit,
        purchasePrice: medicines.purchasePrice,
        sellingPrice: medicines.sellingPrice,
        prescriptionPrice: medicines.prescriptionPrice,
        stock: medicines.stock,
        minStock: medicines.minStock,
        nearestExpiredDate: medicines.nearestExpiredDate,
        updatedAt: medicines.updatedAt,
      })
      .from(medicines)
      .leftJoin(categories, eq(medicines.categoryId, categories.id))
      .leftJoin(suppliers, eq(medicines.supplierId, suppliers.id))
      .where(whereClause)
      .orderBy(asc(medicines.name))
      .limit(limit)
      .offset(offset);

    res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error('Error in GET /api/medicines:', error);
    res.status(500).json({ error: 'Gagal memuat daftar obat.' });
  }
});

app.get('/api/medicines/:id/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID obat tidak valid.' });

    const rows = await db
      .select({
        id: medicineBatches.id,
        medicineId: medicineBatches.medicineId,
        supplierId: medicineBatches.supplierId,
        supplierName: suppliers.name,
        batchNumber: medicineBatches.batchNumber,
        expiredDate: medicineBatches.expiredDate,
        initialQty: medicineBatches.initialQty,
        remainingQty: medicineBatches.remainingQty,
        purchasePrice: medicineBatches.purchasePrice,
        receivedAt: medicineBatches.receivedAt,
      })
      .from(medicineBatches)
      .leftJoin(suppliers, eq(medicineBatches.supplierId, suppliers.id))
      .where(eq(medicineBatches.medicineId, id))
      .orderBy(asc(medicineBatches.expiredDate), asc(medicineBatches.id));

    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/medicines/:id/batches:', error);
    res.status(500).json({ error: 'Gagal memuat batch obat.' });
  }
});

app.post('/api/medicines', requireAuth, async (req: AuthRequest, res) => {
  try {
    const pluCode = String(req.body.pluCode || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const categoryId = parseOptionalPositiveInt(req.body.categoryId);
    const supplierId = parseOptionalPositiveInt(req.body.supplierId);
    const unit = String(req.body.unit || 'TABLET').trim().toUpperCase();
    const purchasePrice = Number(req.body.purchasePrice ?? 0);
    const sellingPrice = Number(req.body.sellingPrice ?? 0);
    const prescriptionPrice = Number(req.body.prescriptionPrice ?? sellingPrice);
    const stock = Number(req.body.stock ?? 0);
    const minStock = Number(req.body.minStock ?? 10);
    const nearestExpiredDate =
      req.body.nearestExpiredDate && /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.nearestExpiredDate))
        ? String(req.body.nearestExpiredDate)
        : null;

    if (!pluCode || !name) {
      return res.status(400).json({ error: 'Kode obat (PLU) dan nama obat wajib diisi.' });
    }
    if (
      !Number.isFinite(stock) ||
      !Number.isFinite(minStock) ||
      !Number.isFinite(purchasePrice) ||
      !Number.isFinite(sellingPrice) ||
      !Number.isFinite(prescriptionPrice) ||
      stock < 0 ||
      minStock < 0 ||
      purchasePrice < 0 ||
      sellingPrice < 0 ||
      prescriptionPrice < 0
    ) {
      return res.status(400).json({ error: 'Nilai stok dan harga harus angka valid dan tidak boleh negatif.' });
    }

    const created = await db.transaction(async (tx) => {
      const [med] = await tx
        .insert(medicines)
        .values({
          pluCode,
          name,
          categoryId,
          supplierId,
          unit,
          purchasePrice,
          sellingPrice,
          prescriptionPrice,
          stock,
          minStock,
          nearestExpiredDate,
        })
        .returning();

      if (stock > 0) {
        const expDate =
          nearestExpiredDate ||
          new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

        const [batch] = await tx
          .insert(medicineBatches)
          .values({
            medicineId: med.id,
            supplierId,
            batchNumber: `INIT-${pluCode}`,
            expiredDate: expDate,
            initialQty: stock,
            remainingQty: stock,
            purchasePrice,
          })
          .returning();

        await tx.insert(stockMovements).values({
          medicineId: med.id,
          batchId: batch.id,
          userUid: req.profile!.uid,
          userName: req.profile!.fullName,
          movementType: 'in',
          referenceType: 'awal',
          quantity: stock,
          stockBefore: 0,
          stockAfter: stock,
          unitPrice: purchasePrice,
          notes: 'Stok awal saat registrasi obat baru',
        });

        if (!nearestExpiredDate) {
          const [updatedMed] = await tx
            .update(medicines)
            .set({ nearestExpiredDate: expDate })
            .where(eq(medicines.id, med.id))
            .returning();
          return updatedMed ?? med;
        }
      }

      return med;
    });

    await syncMedicineNotifications(created.id);
    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'CREATE_MEDICINE',
      entityType: 'medicine',
      entityId: created.id,
      details: { pluCode, name, stock },
    });

    res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Error in POST /api/medicines:', error);
    const msg =
      error instanceof Error && error.message.includes('unique')
        ? 'Kode obat (PLU) sudah terdaftar.'
        : 'Gagal menambahkan data obat.';
    res.status(400).json({ error: msg });
  }
});

app.put('/api/medicines/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID obat tidak valid.' });

    const pluCode = String(req.body.pluCode || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const categoryId = parseOptionalPositiveInt(req.body.categoryId);
    const supplierId = parseOptionalPositiveInt(req.body.supplierId);
    const unit = String(req.body.unit || 'TABLET').trim().toUpperCase();
    const purchasePrice = Number(req.body.purchasePrice ?? 0);
    const sellingPrice = Number(req.body.sellingPrice ?? 0);
    const prescriptionPrice = Number(req.body.prescriptionPrice ?? sellingPrice);
    const minStock = Number(req.body.minStock ?? 10);
    const nearestExpiredDate =
      req.body.nearestExpiredDate && /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.nearestExpiredDate))
        ? String(req.body.nearestExpiredDate)
        : null;

    if (!pluCode || !name) {
      return res.status(400).json({ error: 'Kode obat dan nama obat wajib diisi.' });
    }
    if (
      !Number.isFinite(minStock) ||
      !Number.isFinite(purchasePrice) ||
      !Number.isFinite(sellingPrice) ||
      !Number.isFinite(prescriptionPrice) ||
      minStock < 0 ||
      purchasePrice < 0 ||
      sellingPrice < 0 ||
      prescriptionPrice < 0
    ) {
      return res.status(400).json({ error: 'Nilai harga dan stok minimum harus angka valid dan tidak boleh negatif.' });
    }

    const [updated] = await db
      .update(medicines)
      .set({
        pluCode,
        name,
        categoryId,
        supplierId,
        unit,
        purchasePrice,
        sellingPrice,
        prescriptionPrice,
        minStock,
        nearestExpiredDate,
        updatedAt: new Date(),
      })
      .where(eq(medicines.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Data obat tidak ditemukan.' });

    await syncMedicineNotifications(updated.id);
    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'UPDATE_MEDICINE',
      entityType: 'medicine',
      entityId: updated.id,
      details: { pluCode, name },
    });

    res.json(updated);
  } catch (error) {
    console.error('Error in PUT /api/medicines/:id:', error);
    res.status(400).json({ error: 'Gagal memperbarui data obat.' });
  }
});

app.delete('/api/medicines/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });

    const [deleted] = await db.delete(medicines).where(eq(medicines.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Obat tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'DELETE_MEDICINE',
      entityType: 'medicine',
      entityId: id,
      details: { pluCode: deleted.pluCode, name: deleted.name },
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Error in DELETE /api/medicines/:id:', error);
    res.status(500).json({ error: 'Gagal menghapus obat.' });
  }
});

// ==================== STOCK MOVEMENTS & FEFO ====================
app.get('/api/stock-movements', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const search = String(req.query.search || '').trim();
    const type = String(req.query.type || 'all');
    const startDate = req.query.startDate ? String(req.query.startDate) : null;
    const endDate = req.query.endDate ? String(req.query.endDate) : null;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(5, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;

    const conditions = [];
    if (type === 'in' || type === 'out' || type === 'adjustment') {
      conditions.push(eq(stockMovements.movementType, type));
    }
    if (search) {
      conditions.push(
        or(
          ilike(medicines.name, `%${search}%`),
          ilike(medicines.pluCode, `%${search}%`),
          ilike(stockMovements.notes, `%${search}%`),
        ),
      );
    }
    if (startDate) {
      const parsedStart = parseDateBoundary(startDate, false);
      if (parsedStart) conditions.push(gte(stockMovements.movementDate, parsedStart));
    }
    if (endDate) {
      const parsedEnd = parseDateBoundary(endDate, true);
      if (parsedEnd) conditions.push(lte(stockMovements.movementDate, parsedEnd));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRes] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(stockMovements)
      .innerJoin(medicines, eq(stockMovements.medicineId, medicines.id))
      .where(whereClause);

    const items = await db
      .select({
        id: stockMovements.id,
        medicineId: stockMovements.medicineId,
        medicinePlu: medicines.pluCode,
        medicineName: medicines.name,
        unit: medicines.unit,
        batchId: stockMovements.batchId,
        batchNumber: medicineBatches.batchNumber,
        batchExpiredDate: medicineBatches.expiredDate,
        movementType: stockMovements.movementType,
        referenceType: stockMovements.referenceType,
        quantity: stockMovements.quantity,
        stockBefore: stockMovements.stockBefore,
        stockAfter: stockMovements.stockAfter,
        unitPrice: stockMovements.unitPrice,
        userName: stockMovements.userName,
        notes: stockMovements.notes,
        movementDate: stockMovements.movementDate,
      })
      .from(stockMovements)
      .innerJoin(medicines, eq(stockMovements.medicineId, medicines.id))
      .leftJoin(medicineBatches, eq(stockMovements.batchId, medicineBatches.id))
      .where(whereClause)
      .orderBy(desc(stockMovements.movementDate), desc(stockMovements.id))
      .limit(limit)
      .offset(offset);

    const total = countRes?.total ?? 0;
    res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error('Error in GET /api/stock-movements:', error);
    res.status(500).json({ error: 'Gagal memuat riwayat pergerakan stok.' });
  }
});

app.post('/api/stock/in', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await processStockIn({
      medicineId: Number(req.body.medicineId),
      supplierId: req.body.supplierId ? Number(req.body.supplierId) : null,
      batchNumber: String(req.body.batchNumber || ''),
      expiredDate: String(req.body.expiredDate || ''),
      quantity: Number(req.body.quantity),
      purchasePrice: Number(req.body.purchasePrice || 0),
      notes: req.body.notes ? String(req.body.notes) : undefined,
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userName: req.profile!.fullName,
      userRole: req.profile!.role,
    });
    res.status(201).json(result);
  } catch (error: unknown) {
    console.error('Error in POST /api/stock/in:', error);
    const msg = getSafeErrorMessage(error, 'Gagal mencatat stok masuk.');
    res.status(400).json({ error: msg });
  }
});

app.post('/api/stock/out', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await processStockOut({
      medicineId: Number(req.body.medicineId),
      quantity: Number(req.body.quantity),
      referenceType: req.body.referenceType === 'penyesuaian' ? 'penyesuaian' : 'penjualan',
      notes: req.body.notes ? String(req.body.notes) : undefined,
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userName: req.profile!.fullName,
      userRole: req.profile!.role,
    });
    res.status(201).json(result);
  } catch (error: unknown) {
    console.error('Error in POST /api/stock/out:', error);
    const msg = getSafeErrorMessage(error, 'Gagal mencatat stok keluar.');
    res.status(400).json({ error: msg });
  }
});

// ==================== ALERTS & NOTIFICATIONS ====================
app.get('/api/alerts', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const plus90Str = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const lowStock = await db
      .select({
        id: medicines.id,
        pluCode: medicines.pluCode,
        name: medicines.name,
        unit: medicines.unit,
        stock: medicines.stock,
        minStock: medicines.minStock,
      })
      .from(medicines)
      .where(and(sql`${medicines.stock} > 0`, lte(medicines.stock, medicines.minStock)))
      .orderBy(asc(medicines.stock))
      .limit(100);

    const outOfStock = await db
      .select({
        id: medicines.id,
        pluCode: medicines.pluCode,
        name: medicines.name,
        unit: medicines.unit,
        stock: medicines.stock,
        minStock: medicines.minStock,
      })
      .from(medicines)
      .where(lte(medicines.stock, 0))
      .orderBy(asc(medicines.name))
      .limit(100);

    const expiringBatches = await db
      .select({
        batchId: medicineBatches.id,
        medicineId: medicines.id,
        pluCode: medicines.pluCode,
        medicineName: medicines.name,
        unit: medicines.unit,
        batchNumber: medicineBatches.batchNumber,
        expiredDate: medicineBatches.expiredDate,
        remainingQty: medicineBatches.remainingQty,
      })
      .from(medicineBatches)
      .innerJoin(medicines, eq(medicineBatches.medicineId, medicines.id))
      .where(and(sql`${medicineBatches.remainingQty} > 0`, lte(medicineBatches.expiredDate, plus90Str)))
      .orderBy(asc(medicineBatches.expiredDate))
      .limit(100);

    const notifList = await db
      .select()
      .from(notifications)
      .orderBy(asc(notifications.isRead), desc(notifications.createdAt))
      .limit(50);

    res.json({
      lowStock,
      outOfStock,
      expiringBatches,
      notifications: notifList,
    });
  } catch (error) {
    console.error('Error in GET /api/alerts:', error);
    res.status(500).json({ error: 'Gagal memuat peringatan stok.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ updated: true });
  } catch (error) {
    console.error('Error marking notification read:', error);
    res.status(500).json({ error: 'Gagal memperbarui notifikasi.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.isRead, false));
    res.json({ updated: true });
  } catch (error) {
    console.error('Error marking all notifications read:', error);
    res.status(500).json({ error: 'Gagal memperbarui notifikasi.' });
  }
});

// ==================== TOPSIS SPK ====================
app.get('/api/topsis/criteria', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const rawRows = sortCriteriaByCode(await db.select().from(topsisCriteria));
    const rows = rawRows.map((row) => {
      const rule = CRITERIA_SCORE_RULES[row.code as TopsisCriterionCode];
      if (!rule) return row;
      return {
        ...row,
        name: rule.name,
        type: rule.type,
        originalType: rule.originalType,
        calculationType: rule.calculationType,
        description: rule.description,
      };
    });
    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/topsis/criteria:', error);
    res.status(500).json({ error: 'Gagal memuat kriteria TOPSIS.' });
  }
});

// Pengaturan bobot hanya untuk Admin
app.put('/api/topsis/criteria', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body.criteria) ? req.body.criteria : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Data kriteria tidak valid.' });
    }

    const validated: { code: string; weight: number }[] = [];
    for (const item of items) {
      const code = String(item?.code || '').trim().toUpperCase();
      const weight = Number(item?.weight);
      if (!VALID_CRITERIA_SET.has(code)) {
        return res.status(400).json({ error: `Kode kriteria tidak valid: ${code || '(kosong)'}.` });
      }
      if (!Number.isFinite(weight) || weight <= 0 || weight > 100) {
        return res.status(400).json({ error: `Bobot untuk ${code} harus angka antara 1 hingga 100.` });
      }
      validated.push({ code, weight });
    }

    await db.transaction(async (tx) => {
      for (const entry of validated) {
        await tx
          .update(topsisCriteria)
          .set({ weight: entry.weight, updatedAt: new Date() })
          .where(eq(topsisCriteria.code, entry.code));
      }
    });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'UPDATE_TOPSIS_WEIGHTS',
      entityType: 'topsis_criteria',
      details: { criteria: items },
    });

    const updatedRaw = sortCriteriaByCode(await db.select().from(topsisCriteria));
    const updated = updatedRaw.map((row) => {
      const rule = CRITERIA_SCORE_RULES[row.code as TopsisCriterionCode];
      if (!rule) return row;
      return {
        ...row,
        name: rule.name,
        type: rule.type,
        originalType: rule.originalType,
        calculationType: rule.calculationType,
        description: rule.description,
      };
    });
    res.json(updated);
  } catch (error) {
    console.error('Error in PUT /api/topsis/criteria:', error);
    res.status(500).json({ error: 'Gagal menyimpan bobot kriteria.' });
  }
});

app.get('/api/topsis/candidates', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();

    const now = new Date();
    const [latestMvRow] = await db
      .select({ maxDate: sql<string | null>`max(${stockMovements.movementDate})` })
      .from(stockMovements);
    const anchor = latestMvRow?.maxDate ? new Date(latestMvRow.maxDate) : now;
    const defaultEnd = anchor.toISOString().slice(0, 10);
    const defaultStart = new Date(anchor.getTime() - 29 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const periodStart = req.query.periodStart ? String(req.query.periodStart) : defaultStart;
    const periodEnd = req.query.periodEnd ? String(req.query.periodEnd) : defaultEnd;
    const search = String(req.query.search || '').trim();
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const mode = String(req.query.mode || 'featured'); // 'featured' | 'critical' | 'search'
    const limit = Math.min(80, Math.max(5, Number(req.query.limit || 25)));

    const startBoundary = parseDateBoundary(periodStart, false) ?? parseDateBoundary(defaultStart, false)!;
    const endBoundary = parseDateBoundary(periodEnd, true) ?? parseDateBoundary(defaultEnd, true)!;
    const effectivePeriodStart = startBoundary.toISOString().slice(0, 10);
    const effectivePeriodEnd = endBoundary.toISOString().slice(0, 10);

    // Agregasi penjualan & frekuensi transaksi keluar pada periode yang dipilih
    const salesAgg = await db
      .select({
        medicineId: stockMovements.medicineId,
        totalOut: sql<number>`coalesce(sum(${stockMovements.quantity}), 0)::double precision`,
        txCount: sql<number>`count(*)::int`,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.movementType, 'out'),
          gte(stockMovements.movementDate, startBoundary),
          lte(stockMovements.movementDate, endBoundary),
        ),
      )
      .groupBy(stockMovements.medicineId);

    const salesMap = new Map(salesAgg.map((r) => [r.medicineId, r.totalOut]));
    const txCountMap = new Map(salesAgg.map((r) => [r.medicineId, r.txCount]));

    const conditions = [];
    if (search) {
      conditions.push(or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`)));
    }
    if (categoryId && Number.isInteger(categoryId)) {
      conditions.push(eq(medicines.categoryId, categoryId));
    }
    if (mode === 'critical') {
      conditions.push(lte(medicines.stock, medicines.minStock));
    } else if (mode === 'featured' && !search && !categoryId) {
      const activeIds = salesAgg.map((s) => s.medicineId);
      if (activeIds.length > 0) {
        conditions.push(
          or(inArray(medicines.id, activeIds.slice(0, 50)), lte(medicines.stock, medicines.minStock)),
        );
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const medRows = await db
      .select({
        id: medicines.id,
        pluCode: medicines.pluCode,
        name: medicines.name,
        unit: medicines.unit,
        stock: medicines.stock,
        minStock: medicines.minStock,
        purchasePrice: medicines.purchasePrice,
        sellingPrice: medicines.sellingPrice,
        nearestExpiredDate: medicines.nearestExpiredDate,
        leadTimeDays: suppliers.leadTimeDays,
        supplierName: suppliers.name,
        categoryCode: categories.code,
        categoryName: categories.name,
      })
      .from(medicines)
      .leftJoin(suppliers, eq(medicines.supplierId, suppliers.id))
      .leftJoin(categories, eq(medicines.categoryId, categories.id))
      .where(whereClause)
      .orderBy(asc(medicines.stock), asc(medicines.name))
      .limit(limit);

    const candidates = medRows.map((m) => {
      const rawSales = Number((salesMap.get(m.id) || 0).toFixed(2));
      const rawStock = m.stock;
      const rawLeadTime = m.leadTimeDays ?? 2;
      const rawExpiryMonths = m.nearestExpiredDate
        ? Math.max(
            1,
            Math.round(
              (new Date(m.nearestExpiredDate).getTime() - now.getTime()) /
                (30 * 24 * 60 * 60 * 1000),
            ),
          )
        : 12;
      const isEstimatedPrice = m.purchasePrice <= 0;
      const rawPurchasePrice =
        m.purchasePrice > 0 ? m.purchasePrice : Math.round(m.sellingPrice * 0.78);
      const rawStockRatio = Number(((m.stock / Math.max(1, m.minStock)) * 100).toFixed(2));
      const rawTxFrequency = txCountMap.get(m.id) || 0;
      const rawMarginPercent =
        m.sellingPrice > 0
          ? Number((((m.sellingPrice - rawPurchasePrice) / m.sellingPrice) * 100).toFixed(2))
          : 0;
      const rawCategoryCriticality = getCategoryCriticalityScore(m.categoryCode);
      const rawSalesValue = Number(
        (rawSales * Math.max(0, m.sellingPrice > 0 ? m.sellingPrice : rawPurchasePrice)).toFixed(2),
      );

      return {
        medicineId: m.id,
        medicinePlu: m.pluCode,
        medicineName: m.name,
        unit: m.unit,
        categoryName: m.categoryName || '-',
        supplierName: m.supplierName || '-',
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
        isEstimatedPrice,
        scoreK1: scoreK1Sales(rawSales),
        scoreK2: scoreK2Stock(rawStock),
        scoreK3: scoreK3LeadTime(rawLeadTime),
        scoreK4: scoreK4ExpiryMonths(rawExpiryMonths),
        scoreK5: scoreK5PurchasePrice(rawPurchasePrice),
        scoreK6: scoreK6StockRatio(rawStockRatio),
        scoreK7: scoreK7TxFrequency(rawTxFrequency),
        scoreK8: scoreK8MarginPercent(rawMarginPercent),
        scoreK9: scoreK9CategoryCriticality(rawCategoryCriticality),
        scoreK10: scoreK10SalesValue(rawSalesValue),
      };
    });

    // Sort by highest sales + lowest stock so most relevant appear first
    candidates.sort((a, b) => b.rawSales - a.rawSales || a.rawStock - b.rawStock);

    res.json({ periodStart: effectivePeriodStart, periodEnd: effectivePeriodEnd, candidates });
  } catch (error) {
    console.error('Error in GET /api/topsis/candidates:', error);
    res.status(500).json({ error: 'Gagal memuat kandidat obat untuk TOPSIS.' });
  }
});

app.post('/api/topsis/run', requireAuth, async (req: AuthRequest, res) => {
  try {
    const title =
      String(req.body.title || '').trim() ||
      `Analisis Prioritas Pengadaan (${new Date().toLocaleDateString('id-ID')})`;
    const periodStart = String(req.body.periodStart || new Date().toISOString().slice(0, 10));
    const periodEnd = String(req.body.periodEnd || new Date().toISOString().slice(0, 10));
    const notes = String(req.body.notes || '').trim();
    const rawCandidates = Array.isArray(req.body.candidates) ? req.body.candidates : [];

    if (rawCandidates.length < 2) {
      return res.status(400).json({
        error: 'Pilih minimal 2 obat kandidat agar perbandingan matriks TOPSIS bermakna.',
      });
    }

    const dbCriteria = sortCriteriaByCode(await db.select().from(topsisCriteria));
    const dbWeightMap = new Map(
      dbCriteria.map((c) => [c.code as TopsisCriterionCode, c.weight]),
    );
    const criteriaConfigs: TopsisCriterionConfig[] = DEFAULT_TOPSIS_CRITERIA.map((def) => {
      const rule = CRITERIA_SCORE_RULES[def.code];
      return {
        code: def.code,
        name: rule.name,
        type: rule.type,
        originalType: rule.originalType,
        calculationType: rule.calculationType,
        weight: dbWeightMap.get(def.code) ?? def.weight,
        description: rule.description,
      };
    });

    const seenMedIds = new Set<number>();
    const candidates: TopsisCandidateInput[] = [];
    for (const raw of rawCandidates) {
      const c = (raw || {}) as Record<string, unknown>;
      const medId = Number(c.medicineId);
      if (!Number.isInteger(medId) || medId <= 0 || seenMedIds.has(medId)) continue;
      seenMedIds.add(medId);
      candidates.push({
        medicineId: medId,
        medicinePlu: String(c.medicinePlu || '').trim(),
        medicineName: String(c.medicineName || '').trim(),
        unit: String(c.unit || 'TABLET').trim(),
        rawSales: Math.max(0, toFiniteNumber(c.rawSales, 0)),
        rawStock: Math.max(0, toFiniteNumber(c.rawStock, 0)),
        rawLeadTime: Math.max(0, toFiniteNumber(c.rawLeadTime, 2)),
        rawExpiryMonths: Math.max(0, toFiniteNumber(c.rawExpiryMonths, 12)),
        rawPurchasePrice: Math.max(0, toFiniteNumber(c.rawPurchasePrice, 0)),
        rawStockRatio: Math.max(0, toFiniteNumber(c.rawStockRatio, 0)),
        rawTxFrequency: Math.max(0, toFiniteNumber(c.rawTxFrequency, 0)),
        rawMarginPercent: toFiniteNumber(c.rawMarginPercent, 0),
        rawCategoryCriticality: Math.max(1, Math.min(5, Math.round(toFiniteNumber(c.rawCategoryCriticality, 1)))),
        rawSalesValue: Math.max(0, toFiniteNumber(c.rawSalesValue, 0)),
        overrideK1: toOptionalScore(c.overrideK1),
        overrideK2: toOptionalScore(c.overrideK2),
        overrideK3: toOptionalScore(c.overrideK3),
        overrideK4: toOptionalScore(c.overrideK4),
        overrideK5: toOptionalScore(c.overrideK5),
        overrideK6: toOptionalScore(c.overrideK6),
        overrideK7: toOptionalScore(c.overrideK7),
        overrideK8: toOptionalScore(c.overrideK8),
        overrideK9: toOptionalScore(c.overrideK9),
        overrideK10: toOptionalScore(c.overrideK10),
      });
    }

    if (candidates.length < 2) {
      return res.status(400).json({
        error: 'Pilih minimal 2 obat kandidat unik yang valid untuk perhitungan TOPSIS.',
      });
    }

    const output = calculateTopsis(candidates, criteriaConfigs);

    const saveTopsisRunTransaction = async (useFull10Cols: boolean) => {
      return await db.transaction(async (tx) => {
        const [run] = await tx
          .insert(topsisRuns)
          .values({
            title,
            periodStart,
            periodEnd,
            createdByUid: req.profile!.uid,
            createdByName: req.profile!.fullName,
            weightsSnapshot: Object.fromEntries(output.criteria.map((c) => [c.code, c.weight])),
            idealPositive: output.idealPositive,
            idealNegative: output.idealNegative,
            totalAlternatives: output.results.length,
            notes,
          })
          .returning();

        if (useFull10Cols) {
          await tx
            .insert(topsisResults)
            .values(
              output.results.map((r) => ({
                runId: run.id,
                medicineId: r.medicineId,
                medicinePlu: r.medicinePlu,
                medicineName: r.medicineName,
                unit: r.unit,
                rawSales: r.rawSales,
                rawStock: r.rawStock,
                rawLeadTime: r.rawLeadTime,
                rawExpiryMonths: r.rawExpiryMonths,
                rawPurchasePrice: r.rawPurchasePrice,
                rawStockRatio: r.rawStockRatio,
                rawTxFrequency: r.rawTxFrequency,
                rawMarginPercent: r.rawMarginPercent,
                rawCategoryCriticality: r.rawCategoryCriticality,
                rawSalesValue: r.rawSalesValue,
                scoreK1: r.scoreK1,
                scoreK2: r.scoreK2,
                scoreK3: r.scoreK3,
                scoreK4: r.scoreK4,
                scoreK5: r.scoreK5,
                scoreK6: r.scoreK6,
                scoreK7: r.scoreK7,
                scoreK8: r.scoreK8,
                scoreK9: r.scoreK9,
                scoreK10: r.scoreK10,
                normK1: r.normK1,
                normK2: r.normK2,
                normK3: r.normK3,
                normK4: r.normK4,
                normK5: r.normK5,
                normK6: r.normK6,
                normK7: r.normK7,
                normK8: r.normK8,
                normK9: r.normK9,
                normK10: r.normK10,
                weightedK1: r.weightedK1,
                weightedK2: r.weightedK2,
                weightedK3: r.weightedK3,
                weightedK4: r.weightedK4,
                weightedK5: r.weightedK5,
                weightedK6: r.weightedK6,
                weightedK7: r.weightedK7,
                weightedK8: r.weightedK8,
                weightedK9: r.weightedK9,
                weightedK10: r.weightedK10,
                distancePositive: r.distancePositive,
                distanceNegative: r.distanceNegative,
                preferenceValue: r.preferenceValue,
                rank: r.rank,
                priorityLabel: r.priorityLabel,
              })),
            )
            .returning({ id: topsisResults.id });
        } else {
          // Use explicit parameterized INSERT so Drizzle does not emit K6-K10 columns with DEFAULT.
          const rowChunks = output.results.map(
            (r) => sql`(
              ${run.id}, ${r.medicineId}, ${r.medicinePlu}, ${r.medicineName}, ${r.unit},
              ${r.rawSales}, ${r.rawStock}, ${r.rawLeadTime}, ${r.rawExpiryMonths}, ${r.rawPurchasePrice},
              ${r.scoreK1}, ${r.scoreK2}, ${r.scoreK3}, ${r.scoreK4}, ${r.scoreK5},
              ${r.normK1}, ${r.normK2}, ${r.normK3}, ${r.normK4}, ${r.normK5},
              ${r.weightedK1}, ${r.weightedK2}, ${r.weightedK3}, ${r.weightedK4}, ${r.weightedK5},
              ${r.distancePositive}, ${r.distanceNegative}, ${r.preferenceValue}, ${r.rank}, ${r.priorityLabel}
            )`,
          );
          await tx.execute(sql`
            INSERT INTO topsis_results (
              run_id, medicine_id, medicine_plu, medicine_name, unit,
              raw_sales, raw_stock, raw_lead_time, raw_expiry_months, raw_purchase_price,
              score_k1, score_k2, score_k3, score_k4, score_k5,
              norm_k1, norm_k2, norm_k3, norm_k4, norm_k5,
              weighted_k1, weighted_k2, weighted_k3, weighted_k4, weighted_k5,
              distance_positive, distance_negative, preference_value, rank, priority_label
            ) VALUES ${sql.join(rowChunks, sql`, `)}
          `);
        }

        return { run };
      });
    };

    let useFull10Cols = await hasTopsis10Columns();
    let savedRun: { run: typeof topsisRuns.$inferSelect };
    try {
      savedRun = await saveTopsisRunTransaction(useFull10Cols);
    } catch (txErr) {
      if (useFull10Cols && isUndefinedColumnError(txErr)) {
        topsis10ColumnsReady = false;
        useFull10Cols = false;
        console.warn('Retrying POST /api/topsis/run insert with core K1-K5 columns (missing K6-K10 columns).');
        savedRun = await saveTopsisRunTransaction(false);
      } else {
        throw txErr;
      }
    }

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'RUN_TOPSIS',
      entityType: 'topsis_run',
      entityId: savedRun.run.id,
      details: {
        title,
        totalAlternatives: output.results.length,
        topRankMedicine: output.results[0]?.medicineName,
        schemaMode: useFull10Cols ? '10-criteria' : 'legacy-k1-k5-fallback',
      },
    });

    res.status(201).json({
      run: savedRun.run,
      results: output.results,
      criteria: output.criteria,
      divisors: output.divisors,
      idealPositive: output.idealPositive,
      idealNegative: output.idealNegative,
    });
  } catch (error: unknown) {
    console.error('Error in POST /api/topsis/run:', error);
    const msg = getSafeErrorMessage(
      error,
      'Gagal menyimpan hasil perhitungan TOPSIS. Pastikan koneksi dan skema database sudah diperbarui.',
    );
    res.status(500).json({ error: msg });
  }
});

app.get('/api/topsis/runs', requireAuth, async (_req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const runs = await db
      .select()
      .from(topsisRuns)
      .orderBy(desc(topsisRuns.createdAt))
      .limit(50);
    res.json(runs);
  } catch (error) {
    console.error('Error in GET /api/topsis/runs:', error);
    res.status(500).json({ error: 'Gagal memuat riwayat perhitungan TOPSIS.' });
  }
});

function getSafeErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message || '';
  if (
    !msg ||
    /failed query:|insert into|select .* from|update .* set|delete from|relation .* does not exist|column .* does not exist|params:|econn|timeout|syntax error/i.test(
      msg,
    )
  ) {
    return fallback;
  }
  return msg.length > 220 ? fallback : msg;
}

function isUndefinedColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as {
    code?: unknown;
    cause?: { code?: unknown; message?: unknown };
    message?: unknown;
  };
  if (e.code === '42703' || e.cause?.code === '42703') return true;
  const combined = `${String(e.message || '')} ${String(e.cause?.message || '')}`;
  return /column .* does not exist/i.test(combined);
}

const TOPSIS_10_EXTRA_COLUMN_COUNT = 20;
let topsis10ColumnsReady = false;
let topsis10MigrationAttempted = false;

async function countTopsis10Columns(): Promise<number> {
  const result = await db.execute(sql`
    SELECT COUNT(*)::int AS col_count
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'topsis_results'
      AND column_name IN (
        'raw_stock_ratio', 'raw_tx_frequency', 'raw_margin_percent', 'raw_category_criticality', 'raw_sales_value',
        'score_k6', 'score_k7', 'score_k8', 'score_k9', 'score_k10',
        'norm_k6', 'norm_k7', 'norm_k8', 'norm_k9', 'norm_k10',
        'weighted_k6', 'weighted_k7', 'weighted_k8', 'weighted_k9', 'weighted_k10'
      )
  `);
  const rows = (result as { rows?: Array<{ col_count?: unknown }> }).rows ?? [];
  return Number(rows[0]?.col_count ?? 0);
}

async function hasTopsis10Columns(): Promise<boolean> {
  if (topsis10ColumnsReady) return true;
  try {
    const count = await countTopsis10Columns();
    if (count >= TOPSIS_10_EXTRA_COLUMN_COUNT) {
      topsis10ColumnsReady = true;
      return true;
    }

    if (!topsis10MigrationAttempted) {
      topsis10MigrationAttempted = true;
      try {
        await db.execute(sql`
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
            ADD COLUMN IF NOT EXISTS weighted_k10 DOUBLE PRECISION NOT NULL DEFAULT 0
        `);
        const afterCount = await countTopsis10Columns();
        if (afterCount >= TOPSIS_10_EXTRA_COLUMN_COUNT) {
          topsis10ColumnsReady = true;
          return true;
        }
      } catch (migrationErr) {
        console.warn('Auto-migration topsis_results K6-K10 skipped (using K1-K5 fallback):', migrationErr);
      }
    }
    return false;
  } catch (err) {
    console.warn('Failed to inspect topsis_results schema:', err);
    return false;
  }
}

async function queryTopsisResultsCompat(runId: number, search = '') {
  const conditions = [eq(topsisResults.runId, runId)];
  if (search) {
    conditions.push(
      or(
        ilike(topsisResults.medicineName, `%${search}%`),
        ilike(topsisResults.medicinePlu, `%${search}%`),
      )!,
    );
  }
  const whereClause = and(...conditions);

  try {
    return await db
      .select()
      .from(topsisResults)
      .where(whereClause)
      .orderBy(asc(topsisResults.rank));
  } catch (err) {
    if (!isUndefinedColumnError(err)) throw err;
    console.warn('Falling back to core K1-K5 columns for topsis_results (K6-K10 migration pending).');
    const legacyRows = await db
      .select({
        id: topsisResults.id,
        runId: topsisResults.runId,
        medicineId: topsisResults.medicineId,
        medicinePlu: topsisResults.medicinePlu,
        medicineName: topsisResults.medicineName,
        unit: topsisResults.unit,
        rawSales: topsisResults.rawSales,
        rawStock: topsisResults.rawStock,
        rawLeadTime: topsisResults.rawLeadTime,
        rawExpiryMonths: topsisResults.rawExpiryMonths,
        rawPurchasePrice: topsisResults.rawPurchasePrice,
        scoreK1: topsisResults.scoreK1,
        scoreK2: topsisResults.scoreK2,
        scoreK3: topsisResults.scoreK3,
        scoreK4: topsisResults.scoreK4,
        scoreK5: topsisResults.scoreK5,
        normK1: topsisResults.normK1,
        normK2: topsisResults.normK2,
        normK3: topsisResults.normK3,
        normK4: topsisResults.normK4,
        normK5: topsisResults.normK5,
        weightedK1: topsisResults.weightedK1,
        weightedK2: topsisResults.weightedK2,
        weightedK3: topsisResults.weightedK3,
        weightedK4: topsisResults.weightedK4,
        weightedK5: topsisResults.weightedK5,
        distancePositive: topsisResults.distancePositive,
        distanceNegative: topsisResults.distanceNegative,
        preferenceValue: topsisResults.preferenceValue,
        rank: topsisResults.rank,
        priorityLabel: topsisResults.priorityLabel,
      })
      .from(topsisResults)
      .where(whereClause)
      .orderBy(asc(topsisResults.rank));

    return legacyRows.map((row) => ({
      ...row,
      rawStockRatio: 0,
      rawTxFrequency: 0,
      rawMarginPercent: 0,
      rawCategoryCriticality: 1,
      rawSalesValue: 0,
      scoreK6: 1,
      scoreK7: 1,
      scoreK8: 1,
      scoreK9: 1,
      scoreK10: 1,
      normK6: 0,
      normK7: 0,
      normK8: 0,
      normK9: 0,
      normK10: 0,
      weightedK6: 0,
      weightedK7: 0,
      weightedK8: 0,
      weightedK9: 0,
      weightedK10: 0,
    }));
  }
}

app.get('/api/topsis/runs/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID run tidak valid.' });

    const [runRows, results] = await Promise.all([
      db.select().from(topsisRuns).where(eq(topsisRuns.id, id)).limit(1),
      queryTopsisResultsCompat(id),
    ]);
    if (runRows.length === 0) return res.status(404).json({ error: 'Riwayat TOPSIS tidak ditemukan.' });

    const run = runRows[0];
    const divisors = {} as Record<TopsisCriterionCode, number>;
    for (const code of TOPSIS_CRITERIA_CODES) {
      const key = `score${code}` as keyof (typeof results)[number];
      divisors[code] =
        Math.round(
          Math.sqrt(results.reduce((a, r) => a + Number(r[key] ?? 0) ** 2, 0)) * 1_000_000,
        ) / 1_000_000;
    }

    res.json({
      run,
      results,
      divisors,
      idealPositive: run.idealPositive,
      idealNegative: run.idealNegative,
    });
  } catch (error) {
    console.error('Error in GET /api/topsis/runs/:id:', error);
    res.status(500).json({ error: 'Gagal memuat detail hasil TOPSIS.' });
  }
});

app.delete('/api/topsis/runs/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });
    const [deleted] = await db.delete(topsisRuns).where(eq(topsisRuns.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Riwayat TOPSIS tidak ditemukan.' });

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'DELETE_TOPSIS_RUN',
      entityType: 'topsis_run',
      entityId: id,
      details: { title: deleted.title },
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Error in DELETE /api/topsis/runs/:id:', error);
    res.status(500).json({ error: 'Gagal menghapus riwayat TOPSIS.' });
  }
});

// ==================== REPORTS ====================
app.get('/api/reports/:type', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureDatabaseSeeded();
    const type = String(req.params.type);
    const search = String(req.query.search || '').trim();
    const startDate = req.query.startDate ? String(req.query.startDate) : null;
    const endDate = req.query.endDate ? String(req.query.endDate) : null;
    const runId = req.query.runId ? Number(req.query.runId) : null;

    if (type === 'medicines') {
      const whereClause = search
        ? or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`))
        : undefined;
      const rows = await db
        .select({
          id: medicines.id,
          pluCode: medicines.pluCode,
          name: medicines.name,
          categoryName: categories.name,
          supplierName: suppliers.name,
          unit: medicines.unit,
          purchasePrice: medicines.purchasePrice,
          sellingPrice: medicines.sellingPrice,
          stock: medicines.stock,
          minStock: medicines.minStock,
          nearestExpiredDate: medicines.nearestExpiredDate,
        })
        .from(medicines)
        .leftJoin(categories, eq(medicines.categoryId, categories.id))
        .leftJoin(suppliers, eq(medicines.supplierId, suppliers.id))
        .where(whereClause)
        .orderBy(asc(medicines.name));

      return res.json({ type, rows });
    }

    if (type === 'stock_in' || type === 'stock_out') {
      const mvType = type === 'stock_in' ? 'in' : 'out';
      const conditions = [eq(stockMovements.movementType, mvType)];
      if (search) {
        conditions.push(or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`))!);
      }
      if (startDate) {
        const parsedStart = parseDateBoundary(startDate, false);
        if (parsedStart) conditions.push(gte(stockMovements.movementDate, parsedStart));
      }
      if (endDate) {
        const parsedEnd = parseDateBoundary(endDate, true);
        if (parsedEnd) conditions.push(lte(stockMovements.movementDate, parsedEnd));
      }
      const rows = await db
        .select({
          id: stockMovements.id,
          movementDate: stockMovements.movementDate,
          pluCode: medicines.pluCode,
          medicineName: medicines.name,
          unit: medicines.unit,
          batchNumber: medicineBatches.batchNumber,
          referenceType: stockMovements.referenceType,
          quantity: stockMovements.quantity,
          stockBefore: stockMovements.stockBefore,
          stockAfter: stockMovements.stockAfter,
          unitPrice: stockMovements.unitPrice,
          userName: stockMovements.userName,
          notes: stockMovements.notes,
        })
        .from(stockMovements)
        .innerJoin(medicines, eq(stockMovements.medicineId, medicines.id))
        .leftJoin(medicineBatches, eq(stockMovements.batchId, medicineBatches.id))
        .where(and(...conditions))
        .orderBy(desc(stockMovements.movementDate));

      return res.json({ type, rows });
    }

    if (type === 'low_stock') {
      const conditions = [lte(medicines.stock, medicines.minStock)];
      if (search) {
        conditions.push(or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`))!);
      }
      const rows = await db
        .select({
          id: medicines.id,
          pluCode: medicines.pluCode,
          name: medicines.name,
          categoryName: categories.name,
          supplierName: suppliers.name,
          unit: medicines.unit,
          stock: medicines.stock,
          minStock: medicines.minStock,
          purchasePrice: medicines.purchasePrice,
        })
        .from(medicines)
        .leftJoin(categories, eq(medicines.categoryId, categories.id))
        .leftJoin(suppliers, eq(medicines.supplierId, suppliers.id))
        .where(and(...conditions))
        .orderBy(asc(medicines.stock), asc(medicines.name));

      return res.json({ type, rows });
    }

    if (type === 'expiring') {
      const plus120Str = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const conditions = [
        sql`${medicineBatches.remainingQty} > 0`,
        lte(medicineBatches.expiredDate, endDate || plus120Str),
      ];
      if (startDate) {
        conditions.push(gte(medicineBatches.expiredDate, startDate));
      }
      if (search) {
        conditions.push(or(ilike(medicines.name, `%${search}%`), ilike(medicines.pluCode, `%${search}%`))!);
      }
      const rows = await db
        .select({
          id: medicineBatches.id,
          pluCode: medicines.pluCode,
          medicineName: medicines.name,
          unit: medicines.unit,
          batchNumber: medicineBatches.batchNumber,
          expiredDate: medicineBatches.expiredDate,
          remainingQty: medicineBatches.remainingQty,
          supplierName: suppliers.name,
        })
        .from(medicineBatches)
        .innerJoin(medicines, eq(medicineBatches.medicineId, medicines.id))
        .leftJoin(suppliers, eq(medicineBatches.supplierId, suppliers.id))
        .where(and(...conditions))
        .orderBy(asc(medicineBatches.expiredDate));

      return res.json({ type, rows });
    }

    if (type === 'topsis') {
      let targetRunId = runId;
      if (!targetRunId) {
        const latest = await db
          .select()
          .from(topsisRuns)
          .orderBy(desc(topsisRuns.createdAt))
          .limit(1);
        targetRunId = latest[0]?.id ?? null;
      }
      if (!targetRunId) return res.json({ type, run: null, rows: [] });

      const [run] = await db.select().from(topsisRuns).where(eq(topsisRuns.id, targetRunId)).limit(1);
      const rows = await queryTopsisResultsCompat(targetRunId, search);

      return res.json({ type, run: run ?? null, rows });
    }

    return res.status(400).json({ error: 'Jenis laporan tidak dikenali.' });
  } catch (error) {
    console.error('Error in GET /api/reports/:type:', error);
    res.status(500).json({ error: 'Gagal memuat laporan.' });
  }
});

// ==================== USERS & AUDIT LOGS (ADMIN ONLY) ====================
app.get('/api/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(profiles).orderBy(asc(profiles.createdAt));
    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/users:', error);
    res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
  }
});

app.post('/api/users', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const fullName = String(req.body.fullName || '').trim();
    const role = req.body.role === 'admin' ? 'admin' : 'petugas';

    if (!email || !email.includes('@') || !fullName) {
      return res.status(400).json({ error: 'Email valid dan nama lengkap wajib diisi.' });
    }

    const existing = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (existing.length > 0) {
      return res.status(400).json({ error: 'Email pengguna sudah terdaftar.' });
    }

    const [created] = await db
      .insert(profiles)
      .values({
        uid: `pending:${email}`,
        email,
        fullName,
        role,
        isActive: true,
      })
      .returning();

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'INVITE_USER',
      entityType: 'profile',
      entityId: created.id,
      details: { email, role },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/users:', error);
    res.status(400).json({ error: 'Gagal mendaftarkan pengguna.' });
  }
});

app.patch('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID tidak valid.' });

    const targetRows = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
    if (targetRows.length === 0) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

    const target = targetRows[0];
    const role = req.body.role === 'admin' ? 'admin' : req.body.role === 'petugas' ? 'petugas' : target.role;
    const isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : target.isActive;

    if (target.id === req.profile!.id && (!isActive || role !== 'admin')) {
      return res.status(400).json({
        error: 'Anda tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.',
      });
    }

    const [updated] = await db
      .update(profiles)
      .set({ role, isActive, updatedAt: new Date() })
      .where(eq(profiles.id, id))
      .returning();

    await recordAuditLog({
      userUid: req.profile!.uid,
      userEmail: req.profile!.email,
      userRole: req.profile!.role,
      action: 'UPDATE_USER_ROLE',
      entityType: 'profile',
      entityId: id,
      details: { email: updated.email, role: updated.role, isActive: updated.isActive },
    });

    res.json(updated);
  } catch (error) {
    console.error('Error in PATCH /api/users/:id:', error);
    res.status(400).json({ error: 'Gagal memperbarui pengguna.' });
  }
});

app.get('/api/audit-logs', requireAuth, requireRole('admin'), async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(100, Math.max(10, Number(req.query.limit || 50)));
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    res.json(rows);
  } catch (error) {
    console.error('Error in GET /api/audit-logs:', error);
    res.status(500).json({ error: 'Gagal memuat audit log.' });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server Apotek Andhika Farma berjalan pada http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export { app };
export default app;

const express = require('express');
const router = express.Router();

const db = require('../config/database');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

const VALID_KONDISI = ['baik', 'rusak', 'perlu_perawatan'];
const VALID_STATUS_UNIT = ['aktif', 'perawatan', 'nonaktif'];

// GET semua unit PS
router.get('/', async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT
                u.id_unit,
                u.id_console,
                u.kode_unit,
                u.kondisi,
                u.status_unit,
                u.catatan,
                c.nama_ps
            FROM console_units u
            JOIN consoles c
                ON u.id_console = c.id_console
            ORDER BY u.id_unit ASC
        `);

        res.status(200).json({
            status: 'success',
            message: 'Data unit PS berhasil diambil',
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengambil data unit PS'
        });
    }
});

// GET pengecekan ketersediaan unit PS
router.get('/availability', async (req, res) => {
    try {
        const { mulai, selesai } = req.query;

        if (!mulai || !selesai) {
            return res.status(400).json({
                status: 'error',
                message: 'Tanggal mulai dan selesai wajib diisi'
            });
        }

        const formatTanggal = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

        const tanggalMulai = new Date(mulai.replace(' ', 'T'));
        const tanggalSelesai = new Date(selesai.replace(' ', 'T'));

        if (
            !formatTanggal.test(mulai) ||
            !formatTanggal.test(selesai) ||
            isNaN(tanggalMulai.getTime()) ||
            isNaN(tanggalSelesai.getTime()) ||
            tanggalSelesai <= tanggalMulai
        ) {
            return res.status(400).json({
                status: 'error',
                message: 'Format tanggal tidak valid atau waktu selesai harus setelah waktu mulai'
            });
        }

        const [rows] = await db.query(`
            SELECT
                u.id_unit,
                u.id_console,
                u.kode_unit,
                u.kondisi,
                u.status_unit,
                c.nama_ps
            FROM console_units u
            JOIN consoles c
                ON u.id_console = c.id_console
            WHERE u.kondisi = 'baik'
            AND u.status_unit = 'aktif'
            AND NOT EXISTS (
                SELECT 1
                FROM rental_details rd
                JOIN rentals r
                    ON rd.id_rental = r.id_rental
                WHERE rd.id_unit = u.id_unit
                AND (
                    r.status_pesanan IN (
                        'menunggu_konfirmasi',
                        'menunggu_pembayaran',
                        'diproses',
                        'berlangsung'
                    )
                    OR (
                        r.status_pesanan = 'selesai'
                        AND COALESCE(
                            rd.status_pengembalian,
                            'menunggu_pengambilan'
                        ) <> 'sudah_diambil'
                    )
                )
                AND rd.tanggal_mulai_sewa < ?
                AND (
                    CASE
                        WHEN rd.status_pengembalian = 'sudah_diambil'
                        AND rd.tanggal_pengembalian_aktual IS NOT NULL
                        THEN rd.tanggal_pengembalian_aktual

                        WHEN r.status_pesanan IN (
                            'berlangsung',
                            'selesai'
                        )
                        THEN '9999-12-31 23:59:59'

                        ELSE rd.tanggal_selesai_sewa
                    END
                ) > ?
            )
            ORDER BY u.id_unit ASC
        `, [selesai, mulai]);

        res.status(200).json({
            status: 'success',
            message: 'Pengecekan ketersediaan unit berhasil',
            periode: {
                mulai,
                selesai
            },
            jumlah_unit_tersedia: rows.length,
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengecek ketersediaan unit'
        });
    }
});

// POST (ADMIN): Tambah unit PS baru
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const {
            id_console,
            kode_unit,
            kondisi = 'baik',
            status_unit = 'aktif',
            catatan = null
        } = req.body;

        if (!id_console || !kode_unit || !String(kode_unit).trim()) {
            return res.status(400).json({
                status: 'error',
                message: 'Konsol dan kode unit wajib diisi'
            });
        }

        if (!VALID_KONDISI.includes(kondisi)) {
            return res.status(400).json({
                status: 'error',
                message: `Kondisi harus salah satu dari: ${VALID_KONDISI.join(', ')}`
            });
        }

        if (!VALID_STATUS_UNIT.includes(status_unit)) {
            return res.status(400).json({
                status: 'error',
                message: `Status unit harus salah satu dari: ${VALID_STATUS_UNIT.join(', ')}`
            });
        }

        const [result] = await db.execute(
            `INSERT INTO console_units (id_console, kode_unit, kondisi, status_unit, catatan)
             VALUES (?, ?, ?, ?, ?)`,
            [
                Number(id_console),
                String(kode_unit).trim(),
                kondisi,
                status_unit,
                catatan ? String(catatan).trim() : null
            ]
        );

        const [created] = await db.query(
            `SELECT u.id_unit, u.id_console, u.kode_unit, u.kondisi, u.status_unit, u.catatan, c.nama_ps
             FROM console_units u
             JOIN consoles c ON u.id_console = c.id_console
             WHERE u.id_unit = ?`,
            [result.insertId]
        );

        res.status(201).json({
            status: 'success',
            message: 'Unit PS berhasil ditambahkan',
            data: created[0]
        });

    } catch (error) {
        console.error('Error tambah unit:', error);

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                status: 'error',
                message: 'Kode unit sudah digunakan'
            });
        }

        res.status(500).json({
            status: 'error',
            message: 'Gagal menambahkan unit PS'
        });
    }
});

// PUT (ADMIN): Edit unit PS
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const idUnit = Number(req.params.id);
        const {
            id_console,
            kode_unit,
            kondisi,
            status_unit,
            catatan
        } = req.body;

        const [existing] = await db.execute(
            'SELECT * FROM console_units WHERE id_unit = ?',
            [idUnit]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Unit PS tidak ditemukan'
            });
        }

        const current = existing[0];
        const nextKondisi = kondisi ?? current.kondisi;
        const nextStatus = status_unit ?? current.status_unit;

        if (!VALID_KONDISI.includes(nextKondisi)) {
            return res.status(400).json({
                status: 'error',
                message: `Kondisi harus salah satu dari: ${VALID_KONDISI.join(', ')}`
            });
        }

        if (!VALID_STATUS_UNIT.includes(nextStatus)) {
            return res.status(400).json({
                status: 'error',
                message: `Status unit harus salah satu dari: ${VALID_STATUS_UNIT.join(', ')}`
            });
        }

        const nextConsole = id_console !== undefined ? Number(id_console) : current.id_console;
        const nextKode = kode_unit !== undefined ? String(kode_unit).trim() : current.kode_unit;
        const nextCatatan = catatan !== undefined
            ? (catatan ? String(catatan).trim() : null)
            : current.catatan;

        if (!nextKode) {
            return res.status(400).json({
                status: 'error',
                message: 'Kode unit tidak boleh kosong'
            });
        }

        await db.execute(
            `UPDATE console_units
             SET id_console = ?, kode_unit = ?, kondisi = ?, status_unit = ?, catatan = ?
             WHERE id_unit = ?`,
            [nextConsole, nextKode, nextKondisi, nextStatus, nextCatatan, idUnit]
        );

        const [updated] = await db.query(
            `SELECT u.id_unit, u.id_console, u.kode_unit, u.kondisi, u.status_unit, u.catatan, c.nama_ps
             FROM console_units u
             JOIN consoles c ON u.id_console = c.id_console
             WHERE u.id_unit = ?`,
            [idUnit]
        );

        res.status(200).json({
            status: 'success',
            message: 'Unit PS berhasil diperbarui',
            data: updated[0]
        });

    } catch (error) {
        console.error('Error edit unit:', error);

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                status: 'error',
                message: 'Kode unit sudah digunakan'
            });
        }

        res.status(500).json({
            status: 'error',
            message: 'Gagal memperbarui unit PS'
        });
    }
});

// DELETE (ADMIN): Hapus unit PS
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const idUnit = Number(req.params.id);

        const [existing] = await db.execute(
            'SELECT id_unit FROM console_units WHERE id_unit = ?',
            [idUnit]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Unit PS tidak ditemukan'
            });
        }

        const [used] = await db.execute(
            'SELECT id_detail FROM rental_details WHERE id_unit = ? LIMIT 1',
            [idUnit]
        );

        if (used.length > 0) {
            return res.status(409).json({
                status: 'error',
                message: 'Unit memiliki riwayat pesanan. Ubah status unit menjadi nonaktif sebagai gantinya.'
            });
        }

        await db.execute('DELETE FROM console_units WHERE id_unit = ?', [idUnit]);

        res.status(200).json({
            status: 'success',
            message: 'Unit PS berhasil dihapus'
        });

    } catch (error) {
        console.error('Error hapus unit:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal menghapus unit PS'
        });
    }
});

module.exports = router;

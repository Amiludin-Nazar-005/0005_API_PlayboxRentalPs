const express = require('express');
const router = express.Router();

const db = require('../config/database');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

const VALID_LAYANAN = ['ps_saja', 'psbox'];

// GET semua paket rental yang aktif (pelanggan)
router.get('/', async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT
                p.id_package,
                p.id_console,
                p.nama_paket,
                p.jenis_layanan,
                p.durasi_jam,
                p.harga,
                p.deskripsi,
                p.status_aktif,
                c.nama_ps
            FROM packages p
            JOIN consoles c
                ON p.id_console = c.id_console
            WHERE p.status_aktif = 1
            ORDER BY p.id_package ASC
        `);

        res.status(200).json({
            status: 'success',
            message: 'Data paket berhasil diambil',
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengambil data paket'
        });
    }
});

// GET (ADMIN): Semua paket termasuk yang nonaktif
router.get('/all', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const [rows] = await db.query(`
            SELECT
                p.id_package,
                p.id_console,
                p.nama_paket,
                p.jenis_layanan,
                p.durasi_jam,
                p.harga,
                p.deskripsi,
                p.status_aktif,
                c.nama_ps
            FROM packages p
            JOIN consoles c
                ON p.id_console = c.id_console
            ORDER BY p.id_package ASC
        `);

        res.status(200).json({
            status: 'success',
            message: 'Semua data paket berhasil diambil',
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengambil semua data paket'
        });
    }
});

// POST (ADMIN): Tambah paket rental baru
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const {
            id_console,
            nama_paket,
            jenis_layanan = 'ps_saja',
            durasi_jam,
            harga,
            deskripsi = null,
            status_aktif = 1
        } = req.body;

        if (!id_console || !nama_paket || !String(nama_paket).trim() || !durasi_jam || harga === undefined) {
            return res.status(400).json({
                status: 'error',
                message: 'Konsol, nama paket, durasi jam, dan harga wajib diisi'
            });
        }

        if (!VALID_LAYANAN.includes(jenis_layanan)) {
            return res.status(400).json({
                status: 'error',
                message: `Jenis layanan harus salah satu dari: ${VALID_LAYANAN.join(', ')}`
            });
        }

        const durasi = Number(durasi_jam);
        const nominal = Number(harga);

        if (!Number.isInteger(durasi) || durasi <= 0 || isNaN(nominal) || nominal <= 0) {
            return res.status(400).json({
                status: 'error',
                message: 'Durasi jam dan harga harus bernilai positif'
            });
        }

        const [result] = await db.execute(
            `INSERT INTO packages (id_console, nama_paket, jenis_layanan, durasi_jam, harga, deskripsi, status_aktif)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                Number(id_console),
                String(nama_paket).trim(),
                jenis_layanan,
                durasi,
                nominal,
                deskripsi ? String(deskripsi).trim() : null,
                status_aktif ? 1 : 0
            ]
        );

        const [created] = await db.query(
            `SELECT p.id_package, p.id_console, p.nama_paket, p.jenis_layanan, p.durasi_jam, p.harga, p.deskripsi, p.status_aktif, c.nama_ps
             FROM packages p
             JOIN consoles c ON p.id_console = c.id_console
             WHERE p.id_package = ?`,
            [result.insertId]
        );

        res.status(201).json({
            status: 'success',
            message: 'Paket rental berhasil ditambahkan',
            data: created[0]
        });

    } catch (error) {
        console.error('Error tambah paket:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal menambahkan paket rental'
        });
    }
});

// PUT (ADMIN): Edit paket rental
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const idPackage = Number(req.params.id);
        const {
            id_console,
            nama_paket,
            jenis_layanan,
            durasi_jam,
            harga,
            deskripsi,
            status_aktif
        } = req.body;

        const [existing] = await db.execute(
            'SELECT * FROM packages WHERE id_package = ?',
            [idPackage]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Paket rental tidak ditemukan'
            });
        }

        const current = existing[0];
        const nextConsole = id_console !== undefined ? Number(id_console) : current.id_console;
        const nextNama = nama_paket !== undefined ? String(nama_paket).trim() : current.nama_paket;
        const nextLayanan = jenis_layanan ?? current.jenis_layanan;
        const nextDurasi = durasi_jam !== undefined ? Number(durasi_jam) : Number(current.durasi_jam);
        const nextHarga = harga !== undefined ? Number(harga) : Number(current.harga);
        const nextDeskripsi = deskripsi !== undefined
            ? (deskripsi ? String(deskripsi).trim() : null)
            : current.deskripsi;
        const nextAktif = status_aktif !== undefined ? (status_aktif ? 1 : 0) : current.status_aktif;

        if (!nextNama) {
            return res.status(400).json({
                status: 'error',
                message: 'Nama paket tidak boleh kosong'
            });
        }

        if (!VALID_LAYANAN.includes(nextLayanan)) {
            return res.status(400).json({
                status: 'error',
                message: `Jenis layanan harus salah satu dari: ${VALID_LAYANAN.join(', ')}`
            });
        }

        if (!Number.isInteger(nextDurasi) || nextDurasi <= 0 || isNaN(nextHarga) || nextHarga <= 0) {
            return res.status(400).json({
                status: 'error',
                message: 'Durasi jam dan harga harus bernilai positif'
            });
        }

        await db.execute(
            `UPDATE packages
             SET id_console = ?, nama_paket = ?, jenis_layanan = ?, durasi_jam = ?, harga = ?, deskripsi = ?, status_aktif = ?
             WHERE id_package = ?`,
            [nextConsole, nextNama, nextLayanan, nextDurasi, nextHarga, nextDeskripsi, nextAktif, idPackage]
        );

        const [updated] = await db.query(
            `SELECT p.id_package, p.id_console, p.nama_paket, p.jenis_layanan, p.durasi_jam, p.harga, p.deskripsi, p.status_aktif, c.nama_ps
             FROM packages p
             JOIN consoles c ON p.id_console = c.id_console
             WHERE p.id_package = ?`,
            [idPackage]
        );

        res.status(200).json({
            status: 'success',
            message: 'Paket rental berhasil diperbarui',
            data: updated[0]
        });

    } catch (error) {
        console.error('Error edit paket:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal memperbarui paket rental'
        });
    }
});

// DELETE (ADMIN): Hapus atau nonaktifkan paket rental
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const idPackage = Number(req.params.id);

        const [existing] = await db.execute(
            'SELECT id_package FROM packages WHERE id_package = ?',
            [idPackage]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Paket rental tidak ditemukan'
            });
        }

        const [used] = await db.execute(
            'SELECT id_detail FROM rental_details WHERE id_package = ? LIMIT 1',
            [idPackage]
        );

        if (used.length > 0) {
            await db.execute(
                'UPDATE packages SET status_aktif = 0 WHERE id_package = ?',
                [idPackage]
            );
            return res.status(200).json({
                status: 'success',
                message: 'Paket memiliki riwayat pesanan sehingga dinonaktifkan'
            });
        }

        await db.execute('DELETE FROM packages WHERE id_package = ?', [idPackage]);

        res.status(200).json({
            status: 'success',
            message: 'Paket rental berhasil dihapus'
        });

    } catch (error) {
        console.error('Error hapus paket:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal menghapus paket rental'
        });
    }
});

module.exports = router;

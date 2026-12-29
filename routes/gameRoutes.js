const express = require('express');
const router = express.Router();

const db = require('../config/database');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

// GET semua game aktif berdasarkan konsol (pelanggan)
router.get('/console/:id_console', async (req, res) => {
    try {
        const { id_console } = req.params;

        const [rows] = await db.query(`
            SELECT
                g.id_game,
                g.nama_game,
                g.genre,
                g.deskripsi,
                g.foto,
                c.nama_ps
            FROM console_games cg
            JOIN games g
                ON cg.id_game = g.id_game
            JOIN consoles c
                ON cg.id_console = c.id_console
            WHERE cg.id_console = ?
            AND g.status_aktif = 1
            ORDER BY g.nama_game ASC
        `, [id_console]);

        res.status(200).json({
            status: 'success',
            message: 'Data game berhasil diambil',
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengambil data game'
        });
    }
});

// GET (ADMIN): Semua game beserta daftar konsolnya
router.get('/', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const [games] = await db.query(`
            SELECT
                id_game,
                nama_game,
                genre,
                deskripsi,
                foto,
                status_aktif
            FROM games
            ORDER BY nama_game ASC
        `);

        const [relations] = await db.query(`
            SELECT
                cg.id_game,
                cg.id_console,
                c.nama_ps
            FROM console_games cg
            JOIN consoles c ON cg.id_console = c.id_console
            ORDER BY c.id_console ASC
        `);

        const relMap = new Map();
        relations.forEach(r => {
            if (!relMap.has(r.id_game)) {
                relMap.set(r.id_game, { console_ids: [], consoles: [] });
            }
            relMap.get(r.id_game).console_ids.push(r.id_console);
            relMap.get(r.id_game).consoles.push(r.nama_ps);
        });

        const data = games.map(g => {
            const rel = relMap.get(g.id_game) || { console_ids: [], consoles: [] };
            return {
                ...g,
                console_ids: rel.console_ids,
                consoles: rel.consoles
            };
        });

        res.status(200).json({
            status: 'success',
            message: 'Semua data game berhasil diambil',
            data
        });

    } catch (error) {
        console.error('Error get all games:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal mengambil semua data game'
        });
    }
});

// POST (ADMIN): Tambah game baru beserta relasi konsol
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
    let connection;
    try {
        const {
            nama_game,
            genre = null,
            deskripsi = null,
            foto = null,
            status_aktif = 1,
            console_ids = []
        } = req.body;

        if (!nama_game || !String(nama_game).trim()) {
            return res.status(400).json({
                status: 'error',
                message: 'Nama game wajib diisi'
            });
        }

        const uniqueConsoleIds = Array.isArray(console_ids)
            ? [...new Set(console_ids.map(Number).filter(n => Number.isInteger(n) && n > 0))]
            : [];

        connection = await db.getConnection();
        await connection.beginTransaction();

        const [result] = await connection.execute(
            `INSERT INTO games (nama_game, genre, deskripsi, foto, status_aktif)
             VALUES (?, ?, ?, ?, ?)`,
            [
                String(nama_game).trim(),
                genre ? String(genre).trim() : null,
                deskripsi ? String(deskripsi).trim() : null,
                foto ? String(foto).trim() : null,
                status_aktif ? 1 : 0
            ]
        );

        const idGame = result.insertId;

        for (const idConsole of uniqueConsoleIds) {
            await connection.execute(
                'INSERT INTO console_games (id_console, id_game) VALUES (?, ?)',
                [idConsole, idGame]
            );
        }

        await connection.commit();

        res.status(201).json({
            status: 'success',
            message: 'Game berhasil ditambahkan',
            data: {
                id_game: idGame,
                nama_game: String(nama_game).trim(),
                genre: genre ? String(genre).trim() : null,
                deskripsi: deskripsi ? String(deskripsi).trim() : null,
                foto: foto ? String(foto).trim() : null,
                status_aktif: status_aktif ? 1 : 0,
                console_ids: uniqueConsoleIds
            }
        });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Error tambah game:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal menambahkan game'
        });
    } finally {
        if (connection) connection.release();
    }
});

// PUT (ADMIN): Edit game beserta relasi konsol
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    let connection;
    try {
        const idGame = Number(req.params.id);
        const {
            nama_game,
            genre,
            deskripsi,
            foto,
            status_aktif,
            console_ids
        } = req.body;

        const [existing] = await db.execute(
            'SELECT * FROM games WHERE id_game = ?',
            [idGame]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Game tidak ditemukan'
            });
        }

        const current = existing[0];
        const nextNama = nama_game !== undefined ? String(nama_game).trim() : current.nama_game;
        const nextGenre = genre !== undefined ? (genre ? String(genre).trim() : null) : current.genre;
        const nextDeskripsi = deskripsi !== undefined ? (deskripsi ? String(deskripsi).trim() : null) : current.deskripsi;
        const nextFoto = foto !== undefined ? (foto ? String(foto).trim() : null) : current.foto;
        const nextAktif = status_aktif !== undefined ? (status_aktif ? 1 : 0) : current.status_aktif;

        if (!nextNama) {
            return res.status(400).json({
                status: 'error',
                message: 'Nama game tidak boleh kosong'
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        await connection.execute(
            `UPDATE games
             SET nama_game = ?, genre = ?, deskripsi = ?, foto = ?, status_aktif = ?
             WHERE id_game = ?`,
            [nextNama, nextGenre, nextDeskripsi, nextFoto, nextAktif, idGame]
        );

        if (Array.isArray(console_ids)) {
            const uniqueConsoleIds = [...new Set(console_ids.map(Number).filter(n => Number.isInteger(n) && n > 0))];
            await connection.execute('DELETE FROM console_games WHERE id_game = ?', [idGame]);
            for (const idConsole of uniqueConsoleIds) {
                await connection.execute(
                    'INSERT INTO console_games (id_console, id_game) VALUES (?, ?)',
                    [idConsole, idGame]
                );
            }
        }

        await connection.commit();

        res.status(200).json({
            status: 'success',
            message: 'Game berhasil diperbarui'
        });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Error edit game:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal memperbarui game'
        });
    } finally {
        if (connection) connection.release();
    }
});

// DELETE (ADMIN): Hapus game beserta relasi konsolnya
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    let connection;
    try {
        const idGame = Number(req.params.id);

        const [existing] = await db.execute(
            'SELECT id_game FROM games WHERE id_game = ?',
            [idGame]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Game tidak ditemukan'
            });
        }

        connection = await db.getConnection();
        await connection.beginTransaction();

        await connection.execute('DELETE FROM console_games WHERE id_game = ?', [idGame]);
        await connection.execute('DELETE FROM games WHERE id_game = ?', [idGame]);

        await connection.commit();

        res.status(200).json({
            status: 'success',
            message: 'Game berhasil dihapus'
        });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Error hapus game:', error);

        res.status(500).json({
            status: 'error',
            message: 'Gagal menghapus game'
        });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;

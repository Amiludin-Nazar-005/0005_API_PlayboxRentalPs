
const express = require('express');
const router = express.Router();

const db = require('../config/database');

// GET semua game berdasarkan konsol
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

module.exports = router;

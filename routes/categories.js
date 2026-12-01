
const express = require('express');
const pool = require('../db');

const router = express.Router();

// Получение списка категорий
router.get('/categories', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, name, slug
             FROM categories
             ORDER BY name`
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки категорий:', error);

        res.status(500).json({
            error: 'Не удалось загрузить категории.'
        });
    }
});

module.exports = router;

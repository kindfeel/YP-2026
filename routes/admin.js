
const express = require('express');
const pool = require('../db');

const {
    requireAuth,
    requireAdmin
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const router = express.Router();

// Все маршруты этого файла доступны только администратору
router.use(requireAuth, requireAdmin);


// ==========================================
// СПИСОК ПОЛЬЗОВАТЕЛЕЙ
// ==========================================

router.get('/users', async (req, res) => {
    try {
        const q = String(req.query.q || '').slice(0, 100);

        const result = await pool.query(
            `SELECT
                u.id,
                u.username,
                u.email,
                u.avatar_url,
                u.role,
                u.created_at,
                u.deleted_at,

                (
                    SELECT COUNT(*)
                    FROM videos v
                    WHERE v.user_id = u.id
                ) AS video_count

             FROM users u

             WHERE u.username ILIKE $1
                OR u.email ILIKE $1

             ORDER BY u.created_at DESC

             LIMIT 100`,
            [`%${q}%`]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки пользователей:', error);

        res.status(500).json({
            error: 'Ошибка загрузки пользователей.'
        });
    }
});


// ==========================================
// ИНФОРМАЦИЯ О ПОЛЬЗОВАТЕЛЕ
// ==========================================

router.get('/users/:id', async (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
        return res.status(400).json({
            error: 'Некорректный ID пользователя.'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                u.id,
                u.username,
                u.email,
                u.avatar_url,
                u.role,
                u.created_at,
                u.deleted_at,
                u.description,

                (
                    SELECT COUNT(*)
                    FROM videos v
                    WHERE v.user_id = u.id
                ) AS video_count

             FROM users u

             WHERE u.id = $1`,
            [id]
        );

        if (!result.rowCount) {
            return res.status(404).json({
                error: 'Пользователь не найден.'
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.error('Ошибка получения пользователя:', error);

        res.status(500).json({
            error: 'Ошибка сервера.'
        });
    }
});


// ==========================================
// УДАЛЕНИЕ ПОЛЬЗОВАТЕЛЯ
// ==========================================

router.delete(
    '/users/:id',
    csrfSynchronisedProtection,
    async (req, res) => {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                error: 'Некорректный ID пользователя.'
            });
        }

        if (id === Number(req.user.id)) {
            return res.status(400).json({
                error: 'Нельзя удалить собственный аккаунт администратора.'
            });
        }

        try {
            const result = await pool.query(
                `UPDATE users
                 SET deleted_at = NOW()
                 WHERE id = $1
                   AND deleted_at IS NULL
                 RETURNING id`,
                [id]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Пользователь не найден или уже удалён.'
                });
            }

            res.json({
                message: 'Аккаунт пользователя удалён.'
            });

        } catch (error) {
            console.error('Ошибка удаления пользователя:', error);

            res.status(500).json({
                error: 'Ошибка удаления пользователя.'
            });
        }
    }
);


// ==========================================
// СПИСОК ВИДЕО
// ==========================================

router.get('/videos', async (req, res) => {
    try {
        const q = String(req.query.q || '')
            .trim()
            .slice(0, 100);

        const result = await pool.query(
            `SELECT
                v.id,
                v.title,
                v.thumbnail_url,
                v.status,
                v.visibility,
                v.created_at,
                u.username,

                (
                    SELECT COUNT(*)
                    FROM comments c
                    WHERE c.video_id = v.id
                ) AS comment_count

             FROM videos v

             JOIN users u ON u.id = v.user_id

             WHERE $1 = ''
                OR v.title ILIKE $2
                OR u.username ILIKE $2

             ORDER BY v.created_at DESC

             LIMIT 100`,
            [q, `%${q}%`]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки видео в админ-панели:', error);

        res.status(500).json({
            error: 'Не удалось загрузить видео.'
        });
    }
});


// ==========================================
// СПИСОК КОММЕНТАРИЕВ
// ==========================================

router.get('/comments', async (req, res) => {
    try {
        const q = String(req.query.q || '')
            .trim()
            .slice(0, 100);

        const result = await pool.query(
            `SELECT
                c.id,
                c.body,
                c.created_at,
                c.video_id,
                commenter.username AS username,
                v.title AS video_title

             FROM comments c

             JOIN users commenter
                ON commenter.id = c.user_id

             JOIN videos v
                ON v.id = c.video_id

             WHERE $1 = ''
                OR c.body ILIKE $2
                OR commenter.username ILIKE $2
                OR v.title ILIKE $2

             ORDER BY c.created_at DESC

             LIMIT 100`,
            [q, `%${q}%`]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки комментариев:', error);

        res.status(500).json({
            error: 'Не удалось загрузить комментарии.'
        });
    }
});


// ==========================================
// СТАТИСТИКА
// ==========================================

router.get('/stats', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM videos) AS videos,
                (SELECT COUNT(*) FROM comments) AS comments`
        );

        res.json(result.rows[0]);

    } catch (error) {
        console.error('Ошибка получения статистики:', error);

        res.status(500).json({
            error: 'Ошибка статистики.'
        });
    }
});


module.exports = router;

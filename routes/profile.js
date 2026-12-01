
const express = require('express');
const fs = require('fs');

const pool = require('../db');

const {
    requireAuth,
    getUser,
    cleanUser
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const {
    avatarUpload
} = require('../config/multer');

const router = express.Router();


// ==========================================
// ПОЛУЧЕНИЕ СВОЕГО ПРОФИЛЯ
// GET /api/profile
// ==========================================

router.get('/profile', requireAuth, async (req, res) => {
    try {
        const [profileUser, videos, stats] = await Promise.all([
            getUser(req.user.id),

            pool.query(
                `SELECT id, title, thumbnail_url, views, created_at
                 FROM videos
                 WHERE user_id = $1
                 ORDER BY created_at DESC`,
                [req.user.id]
            ),

            pool.query(
                `SELECT
                    (SELECT COUNT(*) FROM videos WHERE user_id = $1) AS videos,
                    (SELECT COUNT(*) FROM subscriptions WHERE channel_id = $1) AS subscribers`,
                [req.user.id]
            )
        ]);

        res.json({
            user: cleanUser(profileUser),
            videos: videos.rows,
            stats: stats.rows[0]
        });

    } catch (error) {
        console.error('Ошибка загрузки профиля:', error);

        res.status(500).json({
            error: 'Не удалось загрузить профиль.'
        });
    }
});


// ==========================================
// ПОЛУЧЕНИЕ ЧУЖОГО КАНАЛА
// GET /api/channels/:id
// ==========================================

router.get('/channels/:id', async (req, res) => {
    const channelId = Number(req.params.id);

    if (
        !Number.isSafeInteger(channelId) ||
        channelId <= 0 ||
        channelId > 2147483647
    ) {
        return res.status(400).json({
            error: 'Некорректный ID канала.'
        });
    }

    try {
        const [channelResult, videosResult, statsResult] = await Promise.all([
            pool.query(
                `SELECT
                    id,
                    username,
                    avatar_url,
                    description,
                    links,
                    created_at
                 FROM users
                 WHERE id = $1
                   AND deleted_at IS NULL`,
                [channelId]
            ),

            pool.query(
                `SELECT
                    v.id,
                    v.title,
                    v.thumbnail_url,
                    v.duration,
                    v.views,
                    v.created_at,
                    u.id AS author_id,
                    u.username,
                    u.avatar_url
                 FROM videos v
                 JOIN users u ON u.id = v.user_id
                 WHERE v.user_id = $1
                   AND v.status = 'published'
                   AND v.visibility = 'public'
                 ORDER BY v.created_at DESC`,
                [channelId]
            ),

            pool.query(
                `SELECT
                    COUNT(*) AS subscribers,
                    EXISTS(
                        SELECT 1
                        FROM subscriptions
                        WHERE channel_id = $1
                          AND subscriber_id = $2
                    ) AS subscribed
                 FROM subscriptions
                 WHERE channel_id = $1`,
                [channelId, req.user?.id || null]
            )
        ]);

        if (!channelResult.rowCount) {
            return res.status(404).json({
                error: 'Канал не найден.'
            });
        }

        res.json({
            channel: channelResult.rows[0],
            videos: videosResult.rows,

            stats: {
                videos: videosResult.rowCount,
                subscribers: statsResult.rows[0].subscribers
            },

            viewer: {
                isOwner: Number(req.user?.id) === channelId,
                isAuthenticated: Boolean(req.user),
                subscribed: statsResult.rows[0].subscribed
            }
        });

    } catch (error) {
        console.error('Ошибка загрузки канала:', error);

        res.status(500).json({
            error: 'Не удалось загрузить канал.'
        });
    }
});


// ==========================================
// РЕДАКТИРОВАНИЕ ПРОФИЛЯ
// PUT /api/profile
// ==========================================

router.put(
    '/profile',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {

        const username = typeof req.body.username === 'string'
            ? req.body.username.trim()
            : '';

        const description = typeof req.body.description === 'string'
            ? req.body.description.trim()
            : '';

        const links = Array.isArray(req.body.links)
            ? req.body.links
            : [];

        if (
            username.length < 3 ||
            username.length > 50 ||
            description.length > 500 ||
            links.length > 10
        ) {
            return res.status(400).json({
                error: 'Проверьте введённые данные.'
            });
        }

        const validLinks = [];

        for (const link of links) {
            if (typeof link !== 'string') {
                return res.status(400).json({
                    error: 'Некорректная ссылка.'
                });
            }

            const value = link.trim();

            if (!value) continue;

            if (value.length > 500) {
                return res.status(400).json({
                    error: 'Слишком длинная ссылка.'
                });
            }

            try {
                const url = new URL(value);

                if (!['http:', 'https:'].includes(url.protocol)) {
                    throw new Error();
                }

                validLinks.push(url.href);

            } catch {
                return res.status(400).json({
                    error: `Некорректная ссылка: ${value}`
                });
            }
        }

        try {
            const result = await pool.query(
                `UPDATE users
                 SET username = $1,
                     description = $2,
                     links = $3::jsonb,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $4
                 RETURNING
                    id,
                    username,
                    email,
                    avatar_url,
                    description,
                    links,
                    role,
                    created_at`,
                [
                    username,
                    description,
                    JSON.stringify(validLinks),
                    req.user.id
                ]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Пользователь не найден. Изменения не сохранены.'
                });
            }

            console.log('Профиль сохранён:', {
                userId: req.user.id,
                links: result.rows[0].links
            });

            res.json({
                user: result.rows[0]
            });

        } catch (error) {
            if (error.code === '23505') {
                return res.status(409).json({
                    error: 'Это имя уже занято.'
                });
            }

            console.error('Ошибка сохранения профиля:', error);

            res.status(500).json({
                error: 'Не удалось сохранить профиль.'
            });
        }
    }
);


// ==========================================
// ЗАГРУЗКА АВАТАРА
// POST /api/avatar
// ==========================================

router.post(
    '/avatar',
    requireAuth,
    csrfSynchronisedProtection,
    avatarUpload.single('avatar'),
    async (req, res) => {

        if (!req.file) {
            return res.status(400).json({
                error: 'Выберите изображение профиля.'
            });
        }

        try {
            const avatarUrl = `/uploads/avatars/${req.file.filename}`;

            const result = await pool.query(
                `UPDATE users
                 SET avatar_url = $1,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $2
                 RETURNING
                    id,
                    username,
                    email,
                    avatar_url,
                    description,
                    links,
                    role,
                    created_at`,
                [avatarUrl, req.user.id]
            );

            if (!result.rowCount) {
                fs.unlink(req.file.path, () => {});

                return res.status(404).json({
                    error: 'Пользователь не найден.'
                });
            }

            req.user.avatar_url = avatarUrl;

            res.json({
                message: 'Фото профиля обновлено.',
                user: result.rows[0]
            });

        } catch (error) {
            fs.unlink(req.file.path, () => {});

            console.error('Ошибка загрузки аватара:', error);

            res.status(500).json({
                error: 'Не удалось сохранить фото профиля.'
            });
        }
    }
);


// ==========================================
// УДАЛЕНИЕ АВАТАРА
// DELETE /api/avatar
// ==========================================

router.delete(
    '/avatar',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {

        try {
            const result = await pool.query(
                `UPDATE users
                 SET avatar_url = NULL,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1
                 RETURNING
                    id,
                    username,
                    email,
                    avatar_url,
                    description,
                    links,
                    role,
                    created_at`,
                [req.user.id]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Пользователь не найден.'
                });
            }

            req.user.avatar_url = null;

            res.json({
                message: 'Фото профиля удалено.',
                user: result.rows[0]
            });

        } catch (error) {
            console.error('Ошибка удаления аватара:', error);

            res.status(500).json({
                error: 'Не удалось удалить фото профиля.'
            });
        }
    }
);


// ==========================================
// УДАЛЕНИЕ АККАУНТА
// DELETE /api/account
// ==========================================

router.delete(
    '/account',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {

        try {
            await pool.query(
                `UPDATE users
                 SET deleted_at = NOW()
                 WHERE id = $1
                   AND deleted_at IS NULL`,
                [req.user.id]
            );

            req.logout((error) => {
                if (error) {
                    return res.status(500).json({
                        error: 'Не удалось завершить сессию.'
                    });
                }

                req.session.destroy((sessionError) => {
                    if (sessionError) {
                        return res.status(500).json({
                            error: 'Не удалось завершить сессию.'
                        });
                    }

                    res.clearCookie('connect.sid');

                    res.json({
                        message: 'Аккаунт удалён.'
                    });
                });
            });

        } catch (error) {
            console.error('Ошибка удаления аккаунта:', error);

            res.status(500).json({
                error: 'Не удалось удалить аккаунт.'
            });
        }
    }
);


module.exports = router;

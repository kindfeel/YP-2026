
const express = require('express');
const pool = require('../db');

const {
    requireAuth
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const historyStorageReady = require('../db/historyStorage');

const router = express.Router();


// ==========================================
// ИСТОРИЯ ПРОСМОТРОВ
// GET /api/history
// ==========================================

router.get('/history', requireAuth, async (req, res) => {
    if (!await historyStorageReady) {
        return res.status(503).json({
            error: 'История просмотров временно недоступна.'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                v.id,
                v.title,
                v.description,
                v.thumbnail_url,
                v.duration,
                v.views,
                v.created_at,
                h.progress_seconds,
                h.last_watched_at,
                u.id AS author_id,
                u.username,
                u.avatar_url
             FROM watch_history h
             JOIN videos v ON v.id = h.video_id
             JOIN users u ON u.id = v.user_id
             WHERE h.user_id = $1
               AND v.status = 'published'
               AND (v.visibility = 'public' OR v.user_id = $1)
             ORDER BY h.last_watched_at DESC`,
            [req.user.id]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки истории просмотров:', error);

        res.status(500).json({
            error: 'Не удалось загрузить историю просмотров.'
        });
    }
});


// ==========================================
// ПОНРАВИВШИЕСЯ ВИДЕО
// GET /api/liked
// ==========================================

router.get('/liked', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                v.id,
                v.title,
                v.description,
                v.thumbnail_url,
                v.duration,
                v.views,
                v.created_at,
                l.created_at AS liked_at,
                u.id AS author_id,
                u.username,
                u.avatar_url
             FROM video_likes l
             JOIN videos v ON v.id = l.video_id
             JOIN users u ON u.id = v.user_id
             WHERE l.user_id = $1
               AND l.reaction = 'like'
               AND v.status = 'published'
               AND (v.visibility = 'public' OR v.user_id = $1)
             ORDER BY l.created_at DESC`,
            [req.user.id]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки понравившихся видео:', error);

        res.status(500).json({
            error: 'Не удалось загрузить понравившиеся видео.'
        });
    }
});


// ==========================================
// СОХРАНЕНИЕ ПОЗИЦИИ ПРОСМОТРА
// PUT /api/history/:id/progress
// ==========================================

router.put(
    '/history/:id/progress',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {

        if (!await historyStorageReady) {
            return res.status(503).json({
                error: 'История просмотров временно недоступна.'
            });
        }

        const videoId = Number(req.params.id);

        const progressSeconds = req.body.progress_seconds;
        const durationSeconds = req.body.duration_seconds;

        if (
            !Number.isInteger(videoId) ||
            videoId <= 0 ||
            typeof progressSeconds !== 'number' ||
            !Number.isFinite(progressSeconds) ||
            progressSeconds < 0 ||
            (
                durationSeconds !== undefined &&
                (
                    typeof durationSeconds !== 'number' ||
                    !Number.isFinite(durationSeconds) ||
                    durationSeconds < 0
                )
            )
        ) {
            return res.status(400).json({
                error: 'Некорректная позиция видео.'
            });
        }

        try {
            const result = await pool.query(
                `UPDATE watch_history h
                 SET progress_seconds = CASE
                        WHEN v.duration > 0
                            THEN LEAST(
                                $1::double precision,
                                v.duration::double precision
                            )
                        ELSE $1::double precision
                    END,
                    last_watched_at = CURRENT_TIMESTAMP
                 FROM videos v
                 WHERE h.user_id = $2
                   AND h.video_id = $3
                   AND v.id = h.video_id
                 RETURNING h.progress_seconds`,
                [
                    progressSeconds,
                    req.user.id,
                    videoId
                ]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Видео отсутствует в истории просмотров.'
                });
            }

            if (
                durationSeconds > 0 &&
                durationSeconds <= 2147483647
            ) {
                await pool.query(
                    `UPDATE videos
                     SET duration = $1
                     WHERE id = $2
                       AND duration <= 0`,
                    [
                        Math.round(durationSeconds),
                        videoId
                    ]
                );
            }

            res.json({
                progress_seconds: result.rows[0].progress_seconds
            });

        } catch (error) {
            console.error('Ошибка сохранения позиции видео:', error);

            res.status(500).json({
                error: 'Не удалось сохранить позицию просмотра.'
            });
        }
    }
);


module.exports = router;


const express = require('express');
const fs = require('fs');
const path = require('path');

const pool = require('../db');

const {
    requireAuth
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const {
    uploadRoot,
    videoUpload
} = require('../config/multer');

const historyStorageReady = require('../db/historyStorage');

const router = express.Router();

// ==========================================
// СПИСОК ВИДЕО, ПОИСК И ФИЛЬТРАЦИЯ
// ==========================================

router.get('/', async (req, res) => {
    const {
        q = '',
        category = '',
        sort = 'new',
        limit = '24',
        offset = '0'
    } = req.query;

    const safeLimit = Math.min(
        Math.max(parseInt(limit, 10) || 24, 1),
        50
    );

    const safeOffset = Math.max(
        parseInt(offset, 10) || 0,
        0
    );

    const values = [];

    const where = [
        "v.status = 'published'",
        "v.visibility = 'public'"
    ];

    if (String(q).trim()) {
        values.push(
            `%${String(q).trim().slice(0, 100)}%`
        );

        where.push(
            `(v.title ILIKE $${values.length}
              OR v.description ILIKE $${values.length}
              OR u.username ILIKE $${values.length})`
        );
    }

    if (String(category).trim()) {
        values.push(String(category).slice(0, 100));
        where.push(`c.slug = $${values.length}`);
    }

    const order =
        sort === 'popular'
            ? 'v.views DESC'
            : sort === 'old'
                ? 'v.created_at ASC'
                : 'v.created_at DESC';

    values.push(safeLimit, safeOffset);

    try {
        const result = await pool.query(
            `SELECT
                v.id,
                v.title,
                v.description,
                v.video_url,
                v.thumbnail_url,
                v.duration,
                v.views,
                v.created_at,
                u.id AS author_id,
                u.username,
                u.avatar_url,
                c.name AS category_name,
                c.slug AS category_slug

             FROM videos v

             JOIN users u ON u.id = v.user_id

             LEFT JOIN categories c
                ON c.id = v.category_id

             WHERE ${where.join(' AND ')}

             ORDER BY ${order}

             LIMIT $${values.length - 1}
             OFFSET $${values.length}`,
            values
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки видео:', error);

        res.status(500).json({
            error: 'Не удалось загрузить видео.'
        });
    }
});


// ==========================================
// ПОЛУЧЕНИЕ ОДНОГО ВИДЕО
// ==========================================

router.get('/:id', async (req, res) => {
    const id = Number(req.params.id);

    if (
        !Number.isSafeInteger(id) ||
        id <= 0
    ) {
        return res.status(400).json({
            error: 'Некорректный ID.'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                v.*,
                u.username,
                u.avatar_url,
                u.id AS author_id,
                c.name AS category_name,

                (
                    SELECT l.reaction
                    FROM video_likes l
                    WHERE l.user_id = $2
                      AND l.video_id = v.id
                ) AS user_reaction,

                (
                    SELECT COUNT(*)
                    FROM video_likes l
                    WHERE l.video_id = v.id
                      AND l.reaction = 'like'
                ) AS likes,

                EXISTS(
                    SELECT 1
                    FROM subscriptions s
                    WHERE s.subscriber_id = $2
                      AND s.channel_id = u.id
                ) AS is_subscribed,

                (
                    SELECT COUNT(*)
                    FROM subscriptions s
                    WHERE s.channel_id = u.id
                ) AS subscribers

             FROM videos v

             JOIN users u ON u.id = v.user_id

             LEFT JOIN categories c
                ON c.id = v.category_id

             WHERE v.id = $1
               AND v.status = 'published'
               AND (
                    v.visibility = 'public'
                    OR v.user_id = $2
               )`,
            [id, req.user?.id || null]
        );

        if (!result.rows[0]) {
            return res.status(404).json({
                error: 'Видео не найдено.'
            });
        }

        const video = result.rows[0];

        video.resume_seconds = 0;

        // Записываем просмотр в историю
        if (req.user && await historyStorageReady) {
            try {
                const history = await pool.query(
                    `INSERT INTO watch_history (
                        user_id,
                        video_id,
                        progress_seconds,
                        last_watched_at
                    )

                    VALUES ($1, $2, 0, CURRENT_TIMESTAMP)

                    ON CONFLICT (user_id, video_id)

                    DO UPDATE SET
                        last_watched_at = CURRENT_TIMESTAMP

                    RETURNING progress_seconds`,
                    [req.user.id, id]
                );

                video.resume_seconds =
                    history.rows[0].progress_seconds;

            } catch (historyError) {
                console.error(
                    'Ошибка регистрации просмотра:',
                    historyError
                );
            }
        }

        // Увеличиваем количество просмотров
        await pool.query(
            'UPDATE videos SET views = views + 1 WHERE id = $1',
            [id]
        );

        res.json(video);

    } catch (error) {
        console.error('Ошибка получения видео:', error);

        res.status(500).json({
            error: 'Ошибка загрузки видео.'
        });
    }
});


// ==========================================
// КОММЕНТАРИИ К ВИДЕО
// ==========================================

router.get('/:id/comments', async (req, res) => {
    const videoId = Number(req.params.id);

    if (
        !Number.isSafeInteger(videoId) ||
        videoId <= 0
    ) {
        return res.status(400).json({
            error: 'Некорректный ID видео.'
        });
    }

    try {
        const result = await pool.query(
            `SELECT
                c.id,
                c.body,
                c.created_at,
                c.user_id,
                c.parent_id,
                u.username,
                u.avatar_url

             FROM comments c

             JOIN users u ON u.id = c.user_id

             WHERE c.video_id = $1

             ORDER BY c.created_at DESC

             LIMIT 100`,
            [videoId]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Ошибка загрузки комментариев:', error);

        res.status(500).json({
            error: 'Не удалось загрузить комментарии.'
        });
    }
});


// Добавление комментария
router.post(
    '/:id/comments',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {
        const videoId = Number(req.params.id);

        const body =
            typeof req.body.body === 'string'
                ? req.body.body.trim()
                : '';

        if (
            !Number.isSafeInteger(videoId) ||
            videoId <= 0
        ) {
            return res.status(400).json({
                error: 'Некорректный ID видео.'
            });
        }

        if (!body || body.length > 2000) {
            return res.status(400).json({
                error: 'Комментарий должен содержать от 1 до 2000 символов.'
            });
        }

        try {
            const result = await pool.query(
                `INSERT INTO comments (
                    video_id,
                    user_id,
                    body
                )

                VALUES ($1, $2, $3)

                RETURNING id, body, created_at, user_id`,
                [videoId, req.user.id, body]
            );

            res.status(201).json({
                ...result.rows[0],
                username: req.user.username,
                avatar_url: req.user.avatar_url
            });

        } catch (error) {
            console.error('Ошибка добавления комментария:', error);

            res.status(500).json({
                error: 'Не удалось добавить комментарий.'
            });
        }
    }
);


// ==========================================
// ЛАЙКИ И ДИЗЛАЙКИ
// ==========================================

router.post(
    '/:id/like',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {
        const videoId = Number(req.params.id);
        const reaction = req.body.reaction;

        if (
            !Number.isSafeInteger(videoId) ||
            videoId <= 0 ||
            ![null, 'like', 'dislike'].includes(reaction)
        ) {
            return res.status(400).json({
                error: 'Некорректная реакция.'
            });
        }

        try {
            // Удаление реакции
            if (reaction === null) {
                await pool.query(
                    `DELETE FROM video_likes
                     WHERE user_id = $1
                       AND video_id = $2`,
                    [req.user.id, videoId]
                );

                return res.json({
                    reaction: null
                });
            }

            // Добавление или изменение реакции
            const result = await pool.query(
                `INSERT INTO video_likes (
                    user_id,
                    video_id,
                    reaction
                )

                VALUES ($1, $2, $3)

                ON CONFLICT (user_id, video_id)

                DO UPDATE SET
                    reaction = EXCLUDED.reaction

                RETURNING reaction`,
                [req.user.id, videoId, reaction]
            );

            res.json(result.rows[0]);

        } catch (error) {
            console.error('Ошибка сохранения реакции:', error);

            res.status(500).json({
                error: 'Не удалось сохранить реакцию.'
            });
        }
    }
);


// ==========================================
// ЗАГРУЗКА НОВОГО ВИДЕО
// ==========================================

router.post(
    '/',
    requireAuth,
    csrfSynchronisedProtection,
    videoUpload.fields([
        { name: 'video', maxCount: 1 },
        { name: 'thumbnail', maxCount: 1 }
    ]),
    async (req, res) => {
        const videoFile = req.files?.video?.[0];

        const thumbnailFile =
            req.files?.thumbnail?.[0] || null;

        if (!videoFile) {
            return res.status(400).json({
                error: 'Выберите видеофайл.'
            });
        }

        // Ограничение размера превью — 10 МБ
        if (
            thumbnailFile &&
            thumbnailFile.size > 1024 * 1024 * 10
        ) {
            fs.unlink(videoFile.path, () => { });
            fs.unlink(thumbnailFile.path, () => { });

            return res.status(400).json({
                error: 'Превью не должно превышать 10 МБ.'
            });
        }

        const title =
            typeof req.body.title === 'string'
                ? req.body.title.trim()
                : '';

        const description =
            typeof req.body.description === 'string'
                ? req.body.description.trim()
                : '';

        const categoryId = req.body.category_id
            ? Number(req.body.category_id)
            : null;

        if (
            title.length < 2 ||
            title.length > 120 ||
            description.length > 2000
        ) {
            fs.unlink(videoFile.path, () => { });

            if (thumbnailFile) {
                fs.unlink(thumbnailFile.path, () => { });
            }

            return res.status(400).json({
                error: 'Название: 2–120 символов, описание: до 2000.'
            });
        }

        if (
            categoryId !== null &&
            (
                !Number.isSafeInteger(categoryId) ||
                categoryId <= 0
            )
        ) {
            fs.unlink(videoFile.path, () => { });

            if (thumbnailFile) {
                fs.unlink(thumbnailFile.path, () => { });
            }

            return res.status(400).json({
                error: 'Некорректная категория.'
            });
        }

        try {
            const thumbnailUrl = thumbnailFile
                ? `/uploads/thumbnails/${thumbnailFile.filename}`
                : null;

            const result = await pool.query(
                `INSERT INTO videos (
                    user_id,
                    category_id,
                    title,
                    description,
                    video_url,
                    thumbnail_url,
                    original_filename,
                    mime_type,
                    file_size
                )

                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)

                RETURNING id, title, video_url, created_at`,
                [
                    req.user.id,
                    categoryId,
                    title,
                    description,
                    `/uploads/videos/${videoFile.filename}`,
                    thumbnailUrl,
                    videoFile.originalname.slice(0, 255),
                    videoFile.mimetype,
                    videoFile.size
                ]
            );

            res.status(201).json({
                message: 'Видео загружено.',
                video: result.rows[0]
            });

        } catch (error) {
            fs.unlink(videoFile.path, () => { });

            if (thumbnailFile) {
                fs.unlink(thumbnailFile.path, () => { });
            }

            console.error('Ошибка сохранения видео:', error);

            res.status(500).json({
                error: 'Не удалось сохранить видео.'
            });
        }
    }
);


// ==========================================
// УДАЛЕНИЕ ВИДЕО
// ==========================================

router.delete(
    '/:id',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {
        const videoId = Number(req.params.id);

        if (
            !Number.isSafeInteger(videoId) ||
            videoId <= 0
        ) {
            return res.status(400).json({
                error: 'Некорректный ID видео.'
            });
        }

        try {
            const result = await pool.query(
                `DELETE FROM videos

                 WHERE id = $1
                   AND (
                        user_id = $2
                        OR $3 = 'admin'
                   )

                 RETURNING video_url, thumbnail_url`,
                [
                    videoId,
                    req.user.id,
                    req.user.role
                ]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Видео не найдено или нет прав.'
                });
            }

            // Удаляем локальные файлы
            const files = [
                result.rows[0].video_url,
                result.rows[0].thumbnail_url
            ];

            for (const fileUrl of files) {
                if (!fileUrl) continue;

                const localPath = path.resolve(
                    uploadRoot,
                    fileUrl.replace(/^\/uploads\//, '')
                );

                const relativePath = path.relative(
                    uploadRoot,
                    localPath
                );

                if (
                    relativePath &&
                    !relativePath.startsWith('..') &&
                    !path.isAbsolute(relativePath)
                ) {
                    fs.unlink(localPath, () => { });
                }
            }

            res.json({
                message: 'Видео удалено.'
            });

        } catch (error) {
            console.error('Ошибка удаления видео:', error);

            res.status(500).json({
                error: 'Ошибка удаления видео.'
            });
        }
    }
);


module.exports = router;

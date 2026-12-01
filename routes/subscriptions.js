
const express = require('express');
const pool = require('../db');

const {
    requireAuth
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const router = express.Router();

// Подписка / отписка от канала
router.post(
    '/:id/subscribe',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {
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

        if (channelId === Number(req.user.id)) {
            return res.status(400).json({
                error: 'Нельзя подписаться на себя.'
            });
        }

        try {
            const exists = await pool.query(
                `SELECT id
                 FROM subscriptions
                 WHERE subscriber_id = $1
                   AND channel_id = $2`,
                [req.user.id, channelId]
            );

            let subscribed;

            if (exists.rowCount > 0) {
                await pool.query(
                    `DELETE FROM subscriptions
                     WHERE subscriber_id = $1
                       AND channel_id = $2`,
                    [req.user.id, channelId]
                );

                subscribed = false;

            } else {
                await pool.query(
                    `INSERT INTO subscriptions
                        (subscriber_id, channel_id)
                     VALUES ($1, $2)`,
                    [req.user.id, channelId]
                );

                subscribed = true;
            }

            const count = await pool.query(
                `SELECT COUNT(*) AS subscribers
                 FROM subscriptions
                 WHERE channel_id = $1`,
                [channelId]
            );

            res.json({
                subscribed,
                subscribers: Number(count.rows[0].subscribers)
            });

        } catch (error) {
            console.error('Ошибка изменения подписки:', error);

            res.status(500).json({
                error: 'Не удалось изменить подписку.'
            });
        }
    }
);

module.exports = router;

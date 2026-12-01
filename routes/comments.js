
const express = require('express');
const pool = require('../db');

const {
    requireAuth
} = require('../middleware/auth');

const {
    csrfSynchronisedProtection
} = require('../config/security');

const router = express.Router();

// Удаление комментария
router.delete(
    '/comments/:id',
    requireAuth,
    csrfSynchronisedProtection,
    async (req, res) => {
        const commentId = Number(req.params.id);

        if (
            !Number.isSafeInteger(commentId) ||
            commentId <= 0
        ) {
            return res.status(400).json({
                error: 'Некорректный ID комментария.'
            });
        }

        try {
            const result = await pool.query(
                `DELETE FROM comments
                 WHERE id = $1
                   AND (user_id = $2 OR $3 = $4)
                 RETURNING id`,
                [
                    commentId,
                    req.user.id,
                    req.user.role,
                    'admin'
                ]
            );

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Комментарий не найден или нет прав.'
                });
            }

            res.json({
                message: 'Комментарий удалён.'
            });

        } catch (error) {
            console.error('Ошибка удаления комментария:', error);

            res.status(500).json({
                error: 'Ошибка удаления.'
            });
        }
    }
);

module.exports = router;

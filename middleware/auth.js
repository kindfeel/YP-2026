
const pool = require('../db');

// Получение пользователя из базы данных
async function getUser(id) {
    const result = await pool.query(
        `SELECT
            id,
            username,
            email,
            avatar_url,
            description,
            links,
            role,
            created_at
         FROM users
         WHERE id = $1
           AND deleted_at IS NULL`,
        [id]
    );

    return result.rows[0] || null;
}

// Удаление конфиденциальных данных перед отправкой клиенту
function cleanUser(user) {
    if (!user) return null;

    const {
        password_hash,
        google_id,
        ...safeUser
    } = user;

    return safeUser;
}

// Проверка авторизации
function requireAuth(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated() || !req.user) {
        return res.status(401).json({
            error: 'Необходимо войти в аккаунт.'
        });
    }

    next();
}

// Проверка прав администратора
function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            error: 'Недостаточно прав для выполнения этого действия.'
        });
    }

    next();
}

module.exports = {
    getUser,
    cleanUser,
    requireAuth,
    requireAdmin
};


const express = require('express');
const bcrypt = require('bcrypt');
const pool = require('../db');
const passport = require('../config/passport');

const {
    cleanUser
} = require('../middleware/auth');

const {
    authLimiter,
    csrfSynchronisedProtection
} = require('../config/security');

const router = express.Router();

// Проверка текущего пользователя
router.get('/api/me', (req, res) => {
    res.json({
        user: cleanUser(req.user)
    });
});

// Регистрация
router.post(
    '/api/register',
    authLimiter,
    csrfSynchronisedProtection,
    async (req, res) => {
        const { username, email, password } = req.body;

        if (
            typeof username !== 'string' ||
            username.trim().length < 3 ||
            username.trim().length > 50
        ) {
            return res.status(400).json({
                error: 'Имя пользователя должно содержать от 3 до 50 символов.'
            });
        }

        if (
            typeof email !== 'string' ||
            email.length > 255 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return res.status(400).json({
                error: 'Укажите корректный email.'
            });
        }

        if (
            typeof password !== 'string' ||
            password.length < 8 ||
            password.length > 72
        ) {
            return res.status(400).json({
                error: 'Пароль должен содержать от 8 до 72 символов.'
            });
        }

        try {
            const hash = await bcrypt.hash(password, 12);

            const result = await pool.query(
                `INSERT INTO users
                    (username, email, password_hash)
                 VALUES ($1, $2, $3)
                 RETURNING id, username, email, role`,
                [
                    username.trim(),
                    email.toLowerCase().trim(),
                    hash
                ]
            );

            req.login(result.rows[0], (err) => {
                if (err) {
                    return res.status(500).json({
                        error: 'Не удалось создать сессию.'
                    });
                }

                res.status(201).json({
                    message: 'Аккаунт создан.',
                    user: result.rows[0]
                });
            });

        } catch (error) {
            console.error('Ошибка регистрации:', error);

            if (error.code === '23505') {
                return res.status(409).json({
                    error: 'Такой username или email уже используется.'
                });
            }

            res.status(500).json({
                error: 'Ошибка регистрации.'
            });
        }
    }
);

// Вход
router.post(
    '/api/login',
    authLimiter,
    csrfSynchronisedProtection,
    async (req, res) => {
        const { email, password } = req.body;

        if (
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            email.length > 255 ||
            password.length > 72
        ) {
            return res.status(400).json({
                error: 'Проверьте введённые данные.'
            });
        }

        try {
            const result = await pool.query(
                'SELECT * FROM users WHERE email = $1',
                [email.toLowerCase().trim()]
            );

            const user = result.rows[0];

            if (!user || !user.password_hash) {
                return res.status(401).json({
                    error: 'Неверный email или пароль.'
                });
            }

            const passwordValid = await bcrypt.compare(
                password,
                user.password_hash
            );

            if (!passwordValid) {
                return res.status(401).json({
                    error: 'Неверный email или пароль.'
                });
            }

            if (user.deleted_at) {
                return res.status(403).json({
                    code: 'ACCOUNT_DELETED',
                    error: 'Ваш аккаунт удалён за нарушение внутренних правил VidTube.'
                });
            }

            req.login(user, (err) => {
                if (err) {
                    return res.status(500).json({
                        error: 'Не удалось создать сессию.'
                    });
                }

                res.json({
                    message: 'Вход выполнен.',
                    user: cleanUser(user)
                });
            });

        } catch (error) {
            console.error('Ошибка авторизации:', error);

            res.status(500).json({
                error: 'Ошибка авторизации.'
            });
        }
    }
);

// Выход
router.post(
    '/api/logout',
    csrfSynchronisedProtection,
    (req, res) => {
        req.logout((err) => {
            if (err) {
                return res.status(500).json({
                    error: 'Не удалось завершить сессию.'
                });
            }

            if (!req.session) {
                return res.json({
                    message: 'Вы вышли из аккаунта.'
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
                    message: 'Вы вышли из аккаунта.'
                });
            });
        });
    }
);

// Начало авторизации через Google
router.get('/auth/google', (req, res, next) => {
    if (!passport._strategy('google')) {
        return res.status(503).send(
            'Google OAuth не настроен. Проверьте Client ID и Client Secret в config/passport.js.'
        );
    }

    passport.authenticate('google', {
        scope: ['profile', 'email']
    })(req, res, next);
});

// Возврат после авторизации через Google
router.get('/auth/google/callback', (req, res, next) => {
    passport.authenticate(
        'google',
        (error, user, info) => {
            if (error) {
                return next(error);
            }

            if (!user) {
                return res.redirect(
                    info?.code === 'ACCOUNT_DELETED'
                        ? '/login.html?account=deleted'
                        : '/login.html'
                );
            }

            req.logIn(user, (loginError) => {
                if (loginError) {
                    return next(loginError);
                }

                res.redirect('/');
            });
        }
    )(req, res, next);
});

module.exports = router;


const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { csrfSync } = require('csrf-sync');

// Защита от CSRF-атак
const {
    generateToken,
    csrfSynchronisedProtection
} = csrfSync({
    getTokenFromRequest: (req) =>
        req.headers['x-csrf-token'] || req.body?._csrf
});

// Общий лимит запросов
const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false
});

// Лимит запросов авторизации
const authLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 15,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
        error: 'Слишком много попыток. Попробуйте позже.'
    }
});

// Настройка безопасности приложения
function securityMiddleware(app) {
    app.set('trust proxy', 1);

    app.use(helmet({
        crossOriginResourcePolicy: {
            policy: 'cross-origin'
        },

        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: [
                    "'self'",
                    'https://accounts.google.com'
                ],
                styleSrc: [
                    "'self'",
                    "'unsafe-inline'",
                    'https://fonts.googleapis.com'
                ],
                fontSrc: [
                    "'self'",
                    'https://fonts.gstatic.com',
                    'data:'
                ],
                imgSrc: [
                    "'self'",
                    'data:',
                    'https:'
                ],
                mediaSrc: [
                    "'self'",
                    'blob:'
                ],
                connectSrc: [
                    "'self'",
                    'https://accounts.google.com'
                ],
                frameSrc: [
                    "'self'",
                    'https://accounts.google.com'
                ],
                objectSrc: ["'none'"],
                upgradeInsecureRequests: null
            }
        }
    }));

    // Ограничение размера входящих данных
    app.use(express.json({
        limit: '1mb'
    }));

    app.use(express.urlencoded({
        extended: false,
        limit: '1mb'
    }));

    // Ограничение количества API-запросов
    app.use('/api', generalLimiter);
}

// Регистрация маршрута получения CSRF-токена
function csrfTokenRoute(app) {
    app.get('/api/csrf-token', (req, res) => {
        res.json({
            csrfToken: generateToken(req)
        });
    });
}

module.exports = {
    securityMiddleware,
    csrfTokenRoute,
    authLimiter,
    csrfSynchronisedProtection
};


const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const pool = require('../db');
const { getUser } = require('../middleware/auth');

// Сохранение ID пользователя в сессии
passport.serializeUser((user, done) => {
    done(null, user.id);
});

// Получение пользователя из базы при восстановлении сессии
passport.deserializeUser(async (id, done) => {
    try {
        const user = await getUser(id);
        done(null, user);
    } catch (error) {
        done(error);
    }
});

// Настройки Google OAuth
const GOOGLE_CLIENT_ID = '555908014174-g564gou25g1q5iefa2veaqmb1tma9t0e.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = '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';

const GOOGLE_CALLBACK_URL =
    'http://localhost:3000/auth/google/callback';

// Подключаем Google OAuth, только если заданы ключи
if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) {
    passport.use(new GoogleStrategy(
        {
            clientID: GOOGLE_CLIENT_ID,
            clientSecret: GOOGLE_CLIENT_SECRET,
            callbackURL: GOOGLE_CALLBACK_URL
        },

        async (accessToken, refreshToken, profile, done) => {
            try {
                const email = profile.emails?.[0]?.value;

                if (!email) {
                    return done(new Error('Google не вернул email.'));
                }

                let result = await pool.query(
                    `SELECT *
                     FROM users
                     WHERE google_id = $1 OR email = $2`,
                    [profile.id, email]
                );

                let user = result.rows[0];

                // Проверяем, не удалён ли аккаунт
                if (user?.deleted_at) {
                    return done(null, false, {
                        code: 'ACCOUNT_DELETED'
                    });
                }

                // Создаём нового пользователя
                if (!user) {
                    const username = (
                        profile.displayName || `user${Date.now()}`
                    )
                        .replace(/[^a-zA-Z0-9_]/g, '')
                        .slice(0, 40) || `user${Date.now()}`;

                    result = await pool.query(
                        `INSERT INTO users
                            (username, email, google_id, avatar_url)
                         VALUES ($1, $2, $3, $4)
                         RETURNING *`,
                        [
                            username,
                            email,
                            profile.id,
                            profile.photos?.[0]?.value || null
                        ]
                    );

                    user = result.rows[0];

                // Привязываем Google к существующему аккаунту
                } else if (!user.google_id) {
                    await pool.query(
                        'UPDATE users SET google_id = $1 WHERE id = $2',
                        [profile.id, user.id]
                    );
                }

                done(null, user);

            } catch (error) {
                done(error);
            }
        }
    ));

    console.log('Google OAuth настроен.');
} else {
    console.log('Google OAuth не настроен: отсутствуют ключи.');
}

module.exports = passport;

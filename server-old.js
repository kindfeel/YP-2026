const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { csrfSync } = require('csrf-sync');
const pool = require('./db');

const app = express();
const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://accounts.google.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: ["'self'", "https://accounts.google.com"],
      frameSrc: ["'self'", "https://accounts.google.com"],
      objectSrc: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

const sessionPool = pool;
app.use(session({
  store: new PgSession({ pool: sessionPool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: 'CHANGE_THIS_TO_A_LONG_RANDOM_SESSION_SECRET_BEFORE_DEPLOYMENT',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

app.use(passport.initialize());
app.use(passport.session());

const { generateToken, csrfSynchronisedProtection } = csrfSync({
  getTokenFromRequest: (req) => req.headers['x-csrf-token'] || req.body?._csrf
});
app.get('/api/csrf-token', (req, res) => {
  res.json({ csrfToken: generateToken(req) });
});

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});
const authLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Слишком много попыток. Попробуйте позже.' }
});
app.use('/api', generalLimiter);

const historyStorageReady = pool.query(`
  CREATE TABLE IF NOT EXISTS watch_history (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    progress_seconds DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (progress_seconds >= 0),
    last_watched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, video_id)
  )
`).then(() => pool.query(
  'CREATE INDEX IF NOT EXISTS idx_watch_history_user_watched ON watch_history(user_id, last_watched_at DESC)'
)).then(() => true).catch(error => {
  console.error('Не удалось подготовить таблицу истории просмотров:', error);
  return false;
});

const uploadRoot = path.join(__dirname, 'uploads');
for (const folder of ['videos', 'avatars', 'thumbnails']) {
  fs.mkdirSync(path.join(uploadRoot, folder), { recursive: true });
}
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const folder = file.fieldname === 'thumbnail' ? 'thumbnails' : 'videos';
    cb(null, path.join(uploadRoot, folder));
  },
  filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`)
});
const videoUpload = multer({
  storage,
  limits: { fileSize: 1024 * 1024 * 500 },
  fileFilter: (req, file, cb) => {
    if (file.fieldname === 'thumbnail') {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        return cb(new Error('Превью должно быть JPG, PNG или WEBP.'));
      }
      return cb(null, true);
    }
    if (!['video/mp4', 'video/webm', 'video/ogg'].includes(file.mimetype)) {
      return cb(new Error('Разрешены только MP4, WebM и OGG.'));
    }
    cb(null, true);
  }
});

const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(uploadRoot, 'avatars')),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`)
});
const avatarUpload = multer({
  storage: avatarStorage,
  limits: { fileSize: 1024 * 1024 * 10 },
  fileFilter: (req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
      return cb(new Error('Разрешены только JPG, PNG, WEBP или GIF.'));
    }
    cb(null, true);
  }
});

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Необходимо войти в аккаунт.' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Доступ только для администратора.' });
  next();
}
function cleanUser(user) {
  if (!user) return null;
  const { password_hash, google_id, ...safe } = user;
  return safe;
}
async function getUser(id) {
  const result = await pool.query(
    'SELECT id, username, email, avatar_url, description, links, role, created_at FROM users WHERE id = $1 AND deleted_at IS NULL',
    [id]
  );

  return result.rows[0] || null;
}

passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
  try { done(null, await getUser(id)); } catch (e) { done(e); }
});

// Google OAuth: заполнить CLIENT_ID и CLIENT_SECRET из Google Cloud Console.
// Callback URL: http://localhost:3000/auth/google/callback
const GOOGLE_CLIENT_ID = '555908014174-g564gou25g1q5iefa2veaqmb1tma9t0e.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = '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';
if (!GOOGLE_CLIENT_ID.startsWith('PASTE_') && !GOOGLE_CLIENT_SECRET.startsWith('PASTE_')) {
  passport.use(new GoogleStrategy({
    clientID: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    callbackURL: 'http://localhost:3000/auth/google/callback'
  }, async (accessToken, refreshToken, profile, done) => {
    try {
      const email = profile.emails?.[0]?.value;
      if (!email) return done(new Error('Google не вернул email.'));
      let result = await pool.query('SELECT * FROM users WHERE google_id = $1 OR email = $2', [profile.id, email]);
      let user = result.rows[0];

      if (user?.deleted_at) {
        return done(null, false, { code: 'ACCOUNT_DELETED' });
      }

      if (!user) {
        const username = (profile.displayName || `user${Date.now()}`).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) || `user${Date.now()}`;
        result = await pool.query(
          `INSERT INTO users (username, email, google_id, avatar_url)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [username, email, profile.id, profile.photos?.[0]?.value || null]
        );
        user = result.rows[0];
      } else if (!user.google_id) {
        await pool.query('UPDATE users SET google_id = $1 WHERE id = $2', [profile.id, user.id]);
      }
      done(null, user);
    } catch (e) { done(e); }
  }));
}
app.get('/auth/google', (req, res, next) => {
  if (!passport._strategy('google')) return res.status(503).send('Google OAuth не настроен. Добавьте Client ID и Secret в server.js.');
  passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});
app.get('/auth/google/callback', (req, res, next) => {
  passport.authenticate('google', (error, user, info) => {
    if (error) return next(error);

    if (!user) {
      return res.redirect(
        info?.code === 'ACCOUNT_DELETED'
          ? '/login.html?account=deleted'
          : '/login.html'
      );
    }

    req.logIn(user, loginError => {
      if (loginError) return next(loginError);
      res.redirect('/');
    });
  })(req, res, next);
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadRoot));

app.get('/admin', requireAuth, requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/api/me', (req, res) => res.json({ user: cleanUser(req.user) }));

app.post('/api/register', authLimiter, csrfSynchronisedProtection, async (req, res) => {
  const { username, email, password } = req.body;
  if (typeof username !== 'string' || username.trim().length < 3 || username.trim().length > 50)
    return res.status(400).json({ error: 'Имя пользователя должно содержать от 3 до 50 символов.' });
  if (typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: 'Укажите корректный email.' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 72)
    return res.status(400).json({ error: 'Пароль должен содержать от 8 до 72 символов.' });
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      'INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id, username, email, role',
      [username.trim(), email.toLowerCase().trim(), hash]
    );
    req.login(result.rows[0], (err) => {
      if (err) return res.status(500).json({ error: 'Не удалось создать сессию.' });
      res.status(201).json({ message: 'Аккаунт создан.', user: result.rows[0] });
    });
  } catch (e) {
    console.error('ОШИБКА РЕГИСТРАЦИИ:');
    console.error('Код:', e.code);
    console.error('Сообщение:', e.message);
    console.error('Таблица:', e.table);
    console.error('Столбец:', e.column);
    console.error('Детали:', e.detail);

    if (e.code === '23505') {
      return res.status(409).json({
        error: 'Такой username или email уже используется.'
      });
    }

    res.status(500).json({
      error: 'Ошибка регистрации.',
      details: e.message
    });
  }
});


app.post('/api/login', authLimiter, csrfSynchronisedProtection, async (req, res) => {
  const { email, password } = req.body;

  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    email.length > 255 ||
    password.length > 72
  ) {
    return res.status(400).json({ error: 'Проверьте введённые данные.' });
  }

  try {
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );

    const user = result.rows[0];

    if (!user || !user.password_hash) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    if (!(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    if (user.deleted_at) {
      return res.status(403).json({
        code: 'ACCOUNT_DELETED',
        error: 'Ваш аккаунт удалён за нарушение внутренних правил VidTube.'
      });
    }

    req.login(user, (err) => {
      if (err) {
        return res.status(500).json({ error: 'Не удалось создать сессию.' });
      }

      res.json({
        message: 'Вход выполнен.',
        user: cleanUser(user)
      });
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Ошибка авторизации.' });
  }
});


app.post('/api/logout', csrfSynchronisedProtection, (req, res) => {
  req.logout(() => {
    req.session.destroy(() => res.json({ message: 'Вы вышли из аккаунта.' }));
  });
});

app.get('/api/categories', async (req, res) => {
  try { const r = await pool.query('SELECT id, name, slug FROM categories ORDER BY name'); res.json(r.rows); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Не удалось загрузить категории.' }); }
});

app.get('/api/history', requireAuth, async (req, res) => {
  if (!await historyStorageReady) {
    return res.status(503).json({ error: 'История просмотров временно недоступна.' });
  }

  try {
    const r = await pool.query(
      `SELECT v.id, v.title, v.description, v.thumbnail_url, v.duration, v.views, v.created_at,
              h.progress_seconds, h.last_watched_at, u.id AS author_id, u.username, u.avatar_url
       FROM watch_history h
       JOIN videos v ON v.id = h.video_id
       JOIN users u ON u.id = v.user_id
       WHERE h.user_id = $1
         AND v.status = 'published'
         AND (v.visibility = 'public' OR v.user_id = $1)
       ORDER BY h.last_watched_at DESC`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (e) {
    console.error('Ошибка загрузки истории просмотров:', e);
    res.status(500).json({ error: 'Не удалось загрузить историю просмотров.' });
  }
});

app.get('/api/liked', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT v.id, v.title, v.description, v.thumbnail_url, v.duration, v.views, v.created_at,
              l.created_at AS liked_at, u.id AS author_id, u.username, u.avatar_url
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
    res.json(r.rows);
  } catch (e) {
    console.error('Ошибка загрузки понравившихся видео:', e);
    res.status(500).json({ error: 'Не удалось загрузить понравившиеся видео.' });
  }
});

app.put('/api/history/:id/progress', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  if (!await historyStorageReady) {
    return res.status(503).json({ error: 'История просмотров временно недоступна.' });
  }

  const videoId = Number(req.params.id);
  const progressSeconds = req.body.progress_seconds;
  const durationSeconds = req.body.duration_seconds;
  if (!Number.isInteger(videoId) || videoId <= 0 ||
      typeof progressSeconds !== 'number' || !Number.isFinite(progressSeconds) || progressSeconds < 0 ||
      (durationSeconds !== undefined &&
        (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds < 0))) {
    return res.status(400).json({ error: 'Некорректная позиция видео.' });
  }

  try {
    const r = await pool.query(
      `UPDATE watch_history h
       SET progress_seconds = CASE
             WHEN v.duration > 0 THEN LEAST($1::double precision, v.duration::double precision)
             ELSE $1::double precision
           END,
           last_watched_at = CURRENT_TIMESTAMP
       FROM videos v
       WHERE h.user_id = $2 AND h.video_id = $3 AND v.id = h.video_id
       RETURNING h.progress_seconds`,
      [progressSeconds, req.user.id, videoId]
    );
    if (!r.rowCount) {
      return res.status(404).json({ error: 'Видео отсутствует в истории просмотров.' });
    }

    if (durationSeconds > 0 && durationSeconds <= 2147483647) {
      await pool.query(
        'UPDATE videos SET duration = $1 WHERE id = $2 AND duration <= 0',
        [Math.round(durationSeconds), videoId]
      );
    }

    res.json({ progress_seconds: r.rows[0].progress_seconds });
  } catch (e) {
    console.error('Ошибка сохранения позиции видео:', e);
    res.status(500).json({ error: 'Не удалось сохранить позицию просмотра.' });
  }
});

app.get('/api/videos', async (req, res) => {
  const { q = '', category = '', sort = 'new', limit = '24', offset = '0' } = req.query;
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 24, 1), 50);
  const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);
  const values = [];
  const where = ["v.status = 'published'", "v.visibility = 'public'"];
  if (String(q).trim()) { values.push(`%${String(q).trim().slice(0, 100)}%`); where.push(`(v.title ILIKE $${values.length} OR v.description ILIKE $${values.length} OR u.username ILIKE $${values.length})`); }
  if (String(category).trim()) { values.push(String(category).slice(0, 100)); where.push(`c.slug = $${values.length}`); }
  const order = sort === 'popular' ? 'v.views DESC' : sort === 'old' ? 'v.created_at ASC' : 'v.created_at DESC';
  values.push(safeLimit, safeOffset);
  try {
    const r = await pool.query(
      `SELECT v.id, v.title, v.description, v.video_url, v.thumbnail_url, v.duration, v.views, v.created_at,
              u.id AS author_id, u.username, u.avatar_url, c.name AS category_name, c.slug AS category_slug
       FROM videos v JOIN users u ON u.id = v.user_id
       LEFT JOIN categories c ON c.id = v.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY ${order} LIMIT $${values.length - 1} OFFSET $${values.length}`, values
    );
    res.json(r.rows);
  } catch (e) {
    fs.unlink(req.file.path, () => { });

    console.error('ОШИБКА СОХРАНЕНИЯ ВИДЕО:');
    console.error('Код:', e.code);
    console.error('Сообщение:', e.message);
    console.error('Детали:', e.detail);
    console.error('Таблица:', e.table);
    console.error('Столбец:', e.column);

    res.status(500).json({
      error: 'Не удалось сохранить видео.',
      details: e.message
    });
  }
})


app.get('/api/videos/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Некорректный ID.' });
  try {
    const r = await pool.query(
      `SELECT v.*, u.username, u.avatar_url, u.id AS author_id, c.name AS category_name,
       (SELECT l.reaction FROM video_likes l WHERE l.user_id = $2 AND l.video_id = v.id) AS user_reaction,
       (SELECT COUNT(*) FROM video_likes l WHERE l.video_id = v.id AND l.reaction = 'like') AS likes,
       EXISTS(SELECT 1 FROM subscriptions s WHERE s.subscriber_id = $2 AND s.channel_id = u.id) AS is_subscribed,
       (SELECT COUNT(*) FROM subscriptions s WHERE s.channel_id = u.id) AS subscribers
       FROM videos v JOIN users u ON u.id = v.user_id LEFT JOIN categories c ON c.id = v.category_id
       WHERE v.id = $1 AND v.status = 'published' AND (v.visibility = 'public' OR v.user_id = $2)`,
      [id, req.user?.id || null]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Видео не найдено.' });
    const video = r.rows[0];
    video.resume_seconds = 0;
    if (req.user && await historyStorageReady) {
      try {
        const history = await pool.query(
          `INSERT INTO watch_history (user_id, video_id, progress_seconds, last_watched_at)
           VALUES ($1, $2, 0, CURRENT_TIMESTAMP)
           ON CONFLICT (user_id, video_id)
           DO UPDATE SET last_watched_at = CURRENT_TIMESTAMP
           RETURNING progress_seconds`,
          [req.user.id, id]
        );
        video.resume_seconds = history.rows[0].progress_seconds;
      } catch (historyError) {
        console.error('Ошибка регистрации просмотра в истории:', historyError);
      }
    }
    await pool.query('UPDATE videos SET views = views + 1 WHERE id = $1', [id]);
    res.json(video);
  }
  catch (e) {
    console.error('ОШИБКА ПОЛУЧЕНИЯ ВИДЕО:');
    console.error('Код:', e.code);
    console.error('Сообщение:', e.message);
    console.error('Таблица:', e.table);
    console.error('Столбец:', e.column);

    res.status(500).json({
      error: 'Ошибка загрузки видео.',
      details: e.message
    });
  }
});

app.get('/api/videos/:id/comments', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT c.id, c.body, c.created_at, c.user_id, c.parent_id, u.username, u.avatar_url
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.video_id = $1 ORDER BY c.created_at DESC LIMIT 100`, [Number(req.params.id)]
    );
    res.json(r.rows);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Не удалось загрузить комментарии.' }); }
});
app.post('/api/videos/:id/comments', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 2000) return res.status(400).json({ error: 'Комментарий должен содержать от 1 до 2000 символов.' });
  try {
    const r = await pool.query(
      'INSERT INTO comments (video_id, user_id, body) VALUES ($1, $2, $3) RETURNING id, body, created_at, user_id',
      [Number(req.params.id), req.user.id, body]
    );
    res.status(201).json({ ...r.rows[0], username: req.user.username, avatar_url: req.user.avatar_url });
  } catch (e) {
    console.error('ОШИБКА ДОБАВЛЕНИЯ КОММЕНТАРИЯ:');
    console.error('Код:', e.code);
    console.error('Сообщение:', e.message);
    console.error('Таблица:', e.table);
    console.error('Столбец:', e.column);
    console.error('Детали:', e.detail);

    res.status(500).json({
      error: 'Не удалось добавить комментарий.',
      details: e.message
    });
  }
});
app.delete('/api/comments/:id', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  try {
    const r = await pool.query('DELETE FROM comments WHERE id = $1 AND (user_id = $2 OR $3 = $4) RETURNING id',
      [Number(req.params.id), req.user.id, req.user.role, 'admin']);
    if (!r.rowCount) return res.status(404).json({ error: 'Комментарий не найден или нет прав.' });
    res.json({ message: 'Комментарий удалён.' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка удаления.' }); }
});

app.post('/api/videos/:id/like', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  const reaction = req.body.reaction;
  const videoId = Number(req.params.id);
  if (!Number.isInteger(videoId) || videoId <= 0 ||
      ![null, 'like', 'dislike'].includes(reaction)) {
    return res.status(400).json({ error: 'Некорректная реакция.' });
  }

  try {
    if (reaction === null) {
      await pool.query(
        'DELETE FROM video_likes WHERE user_id = $1 AND video_id = $2',
        [req.user.id, videoId]
      );
      return res.json({ reaction: null });
    }

    const r = await pool.query(
      `INSERT INTO video_likes (user_id, video_id, reaction) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, video_id) DO UPDATE SET reaction = EXCLUDED.reaction
       RETURNING reaction`, [req.user.id, videoId, reaction]
    );
    res.json(r.rows[0]);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Не удалось сохранить реакцию.' }); }
});

app.post('/api/users/:id/subscribe', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isSafeInteger(channelId) || channelId <= 0 || channelId > 2147483647) {
    return res.status(400).json({ error: 'Некорректный ID канала.' });
  }
  if (channelId === Number(req.user.id)) {
    return res.status(400).json({ error: 'Нельзя подписаться на себя.' });
  }

  try {
    const exists = await pool.query('SELECT id FROM subscriptions WHERE subscriber_id = $1 AND channel_id = $2', [req.user.id, channelId]);
    let subscribed;

    if (exists.rowCount) {
      await pool.query('DELETE FROM subscriptions WHERE subscriber_id = $1 AND channel_id = $2', [req.user.id, channelId]);
      subscribed = false;
    } else {
      await pool.query('INSERT INTO subscriptions (subscriber_id, channel_id) VALUES ($1, $2)', [req.user.id, channelId]);
      subscribed = true;
    }

    const count = await pool.query(
      'SELECT COUNT(*) AS subscribers FROM subscriptions WHERE channel_id = $1',
      [channelId]
    );

    res.json({
      subscribed,
      subscribers: Number(count.rows[0].subscribers)
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Не удалось изменить подписку.' }); }
});

app.get('/api/profile', requireAuth, async (req, res) => {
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

  } catch (e) {
    console.error(e);
    res.status(500).json({
      error: 'Не удалось загрузить профиль.'
    });
  }
});

app.get('/api/channels/:id', async (req, res) => {
  const channelId = Number(req.params.id);
  if (!Number.isSafeInteger(channelId) || channelId <= 0 || channelId > 2147483647) {
    return res.status(400).json({ error: 'Некорректный ID канала.' });
  }

  try {
    const [channelResult, videosResult, statsResult] = await Promise.all([
      pool.query(
        `SELECT id, username, avatar_url, description, links, created_at
         FROM users
         WHERE id = $1 AND deleted_at IS NULL`,
        [channelId]
      ),
      pool.query(
        `SELECT v.id, v.title, v.thumbnail_url, v.duration, v.views, v.created_at,
                u.id AS author_id, u.username, u.avatar_url
         FROM videos v
         JOIN users u ON u.id = v.user_id
         WHERE v.user_id = $1
           AND v.status = 'published'
           AND v.visibility = 'public'
         ORDER BY v.created_at DESC`,
        [channelId]
      ),
      pool.query(
        `SELECT COUNT(*) AS subscribers,
                EXISTS(
                  SELECT 1 FROM subscriptions
                  WHERE channel_id = $1 AND subscriber_id = $2
                ) AS subscribed
         FROM subscriptions
         WHERE channel_id = $1`,
        [channelId, req.user?.id || null]
      )
    ]);

    if (!channelResult.rowCount) {
      return res.status(404).json({ error: 'Канал не найден.' });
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
    res.status(500).json({ error: 'Не удалось загрузить канал.' });
  }
});

app.put('/api/profile', requireAuth, csrfSynchronisedProtection, async (req, res) => {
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
      return res.status(400).json({ error: 'Некорректная ссылка.' });
    }

    const value = link.trim();

    if (!value) continue;

    if (value.length > 500) {
      return res.status(400).json({ error: 'Слишком длинная ссылка.' });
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
             RETURNING id, username, email, avatar_url, description, links, role, created_at`,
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

    res.json({ user: result.rows[0] });

  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({
        error: 'Это имя уже занято.'
      });
    }

    console.error(e);

    res.status(500).json({
      error: 'Не удалось сохранить профиль.'
    });
  }
});

app.post('/api/avatar', requireAuth, csrfSynchronisedProtection, avatarUpload.single('avatar'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Выберите изображение профиля.' });

  try {
    const avatarUrl = `/uploads/avatars/${req.file.filename}`;
    const r = await pool.query(
      `UPDATE users SET avatar_url = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, username, email, avatar_url, description, links, role, created_at`,
      [avatarUrl, req.user.id]
    );

    if (!r.rowCount) {
      fs.unlink(req.file.path, () => {});
      return res.status(404).json({ error: 'Пользователь не найден.' });
    }

    req.user.avatar_url = avatarUrl;
    res.json({ message: 'Фото профиля обновлено.', user: r.rows[0] });
  } catch (e) {
    fs.unlink(req.file.path, () => {});
    console.error(e);
    res.status(500).json({ error: 'Не удалось сохранить фото профиля.' });
  }
});

app.delete('/api/avatar', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  try {
    const r = await pool.query(
      `UPDATE users SET avatar_url = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, username, email, avatar_url, description, links, role, created_at`,
      [req.user.id]
    );

    if (!r.rowCount) {
      return res.status(404).json({ error: 'Пользователь не найден.' });
    }

    req.user.avatar_url = null;
    res.json({ message: 'Фото профиля удалено.', user: r.rows[0] });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Не удалось удалить фото профиля.' });
  }
});

app.post('/api/videos', requireAuth, csrfSynchronisedProtection, videoUpload.fields([
  { name: 'video', maxCount: 1 },
  { name: 'thumbnail', maxCount: 1 }
]), async (req, res) => {
  if (!req.files?.video?.[0]) return res.status(400).json({ error: 'Выберите видеофайл.' });
  const videoFile = req.files.video[0];
  const thumbnailFile = req.files.thumbnail?.[0] || null;
  if (thumbnailFile && thumbnailFile.size > 1024 * 1024 * 10) {
    fs.unlink(videoFile.path, () => {});
    fs.unlink(thumbnailFile.path, () => {});
    return res.status(400).json({ error: 'Превью не должно превышать 10 МБ.' });
  }
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const categoryId = req.body.category_id ? Number(req.body.category_id) : null;
  if (title.length < 2 || title.length > 120 || description.length > 2000) {
    fs.unlink(videoFile.path, () => { });
    if (thumbnailFile) fs.unlink(thumbnailFile.path, () => {});
    return res.status(400).json({ error: 'Название: 2–120 символов, описание: до 2000.' });
  }
  try {
    let thumbnailUrl = null;
    if (thumbnailFile) {
      thumbnailUrl = `/uploads/thumbnails/${thumbnailFile.filename}`;
    }
    const r = await pool.query(
      `INSERT INTO videos (user_id, category_id, title, description, video_url, thumbnail_url, original_filename, mime_type, file_size)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, title, video_url, created_at`,
      [req.user.id, categoryId, title, description, `/uploads/videos/${videoFile.filename}`, thumbnailUrl, videoFile.originalname.slice(0, 255), videoFile.mimetype, videoFile.size]
    );
    res.status(201).json({ message: 'Видео загружено.', video: r.rows[0] });
  } catch (e) {
    fs.unlink(videoFile.path, () => { });
    if (thumbnailFile) fs.unlink(thumbnailFile.path, () => {});
    console.error(e); res.status(500).json({ error: 'Не удалось сохранить видео.' });
  }
});

app.delete('/api/videos/:id', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  try {
    const r = await pool.query(
      `DELETE FROM videos WHERE id = $1 AND (user_id = $2 OR $3 = 'admin') RETURNING video_url`,
      [Number(req.params.id), req.user.id, req.user.role]
    );
    if (!r.rowCount) return res.status(404).json({ error: 'Видео не найдено или нет прав.' });
    const localPath = path.join(__dirname, r.rows[0].video_url.replace(/^\//, ''));
    if (localPath.startsWith(uploadRoot)) fs.unlink(localPath, () => { });
    res.json({ message: 'Видео удалено.' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка удаления видео.' }); }
});


app.delete('/api/account', requireAuth, csrfSynchronisedProtection, async (req, res) => {
  try {
    await pool.query(
      `UPDATE users
       SET deleted_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL`,
      [req.user.id]
    );

    req.logout((err) => {
      if (err) {
        return res.status(500).json({ error: 'Не удалось завершить сессию.' });
      }

      req.session.destroy((sessionErr) => {
        if (sessionErr) {
          return res.status(500).json({ error: 'Не удалось завершить сессию.' });
        }

        res.clearCookie('connect.sid');
        res.json({ message: 'Аккаунт удалён.' });
      });
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Не удалось удалить аккаунт.' });
  }
});


app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').slice(0, 100);
    const r = await pool.query(
      `SELECT u.id, u.username, u.email, u.avatar_url, u.role, u.created_at, u.deleted_at,
       (SELECT COUNT(*) FROM videos v WHERE v.user_id = u.id) AS video_count
       FROM users u WHERE u.username ILIKE $1 OR u.email ILIKE $1
       ORDER BY u.created_at DESC LIMIT 100`, [`%${q}%`]
    );
    res.json(r.rows);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка загрузки пользователей.' }); }
});

app.get('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Некорректный ID пользователя.' });
    }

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
      return res.status(404).json({ error: 'Пользователь не найден.' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Ошибка получения пользователя:', error);
    res.status(500).json({ error: 'Ошибка сервера.' });
  }
});



app.delete('/api/admin/users/:id', requireAuth, requireAdmin, csrfSynchronisedProtection, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Некорректный ID пользователя.' });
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
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [id]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        error: 'Пользователь не найден или уже удалён.'
      });
    }

    res.json({ message: 'Аккаунт пользователя удалён.' });
  } catch (error) {
    console.error('Ошибка удаления пользователя:', error);
    res.status(500).json({ error: 'Ошибка удаления пользователя.' });
  }
});

app.get('/api/admin/videos', requireAuth, requireAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const result = await pool.query(
      `SELECT v.id, v.title, v.thumbnail_url, v.status, v.visibility, v.created_at,
              u.username,
              (SELECT COUNT(*) FROM comments c WHERE c.video_id = v.id) AS comment_count
       FROM videos v
       JOIN users u ON u.id = v.user_id
       WHERE $1 = '' OR v.title ILIKE $2 OR u.username ILIKE $2
       ORDER BY v.created_at DESC
       LIMIT 100`,
      [q, `%${q}%`]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Ошибка загрузки видео в админ-панели:', error);
    res.status(500).json({ error: 'Не удалось загрузить видео.' });
  }
});

app.get('/api/admin/comments', requireAuth, requireAdmin, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const result = await pool.query(
      `SELECT c.id, c.body, c.created_at, c.video_id,
              commenter.username AS username,
              v.title AS video_title
       FROM comments c
       JOIN users commenter ON commenter.id = c.user_id
       JOIN videos v ON v.id = c.video_id
       WHERE $1 = '' OR c.body ILIKE $2 OR commenter.username ILIKE $2 OR v.title ILIKE $2
       ORDER BY c.created_at DESC
       LIMIT 100`,
      [q, `%${q}%`]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Ошибка загрузки комментариев в админ-панели:', error);
    res.status(500).json({ error: 'Не удалось загрузить комментарии.' });
  }
});


app.get('/api/admin/stats', requireAuth, requireAdmin, async (req, res) => {
  try {
    const r = await pool.query(`SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM videos) AS videos,
      (SELECT COUNT(*) FROM comments) AS comments`);
    res.json(r.rows[0]);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка статистики.' }); }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: 'Файл слишком большой или некорректный.' });
  if (err) {
    console.error(err);
    return res.status(400).json({ error: err.message || 'Ошибка запроса.' });
  }
  next();
});

pool.query('SELECT 1')
  .then(() => console.log('PostgreSQL подключён через Pool.'))
  .catch((e) => console.error('Не удалось подключиться к PostgreSQL:', e.message));

app.listen(PORT, () => console.log(`VidTube запущен: http://localhost:${PORT}`));

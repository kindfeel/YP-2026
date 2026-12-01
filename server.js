
const express = require('express');
const path = require('path');

const app = express();
const PORT = 80;

// Конфигурации
const {
  securityMiddleware,
  csrfTokenRoute
} = require('./config/security');

const sessionMiddleware = require('./config/session');
const passport = require('./config/passport');
const { uploadRoot } = require('./config/multer');

// Middleware
const errorHandler = require('./middleware/errorHandler');

// Настройка безопасности
securityMiddleware(app);

// Сессии
sessionMiddleware(app);

// Passport
app.use(passport.initialize());
app.use(passport.session());

// CSRF-токен
csrfTokenRoute(app);

// Статические файлы
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadRoot));

// Маршруты авторизации и Google OAuth
app.use('/', require('./routes/auth'));

// Основные API-маршруты
app.use('/api', require('./routes/categories'));
app.use('/api', require('./routes/history'));
app.use('/api', require('./routes/profile'));

app.use('/api/users', require('./routes/subscriptions'));

app.use('/api/videos', require('./routes/videos'));

app.use('/api', require('./routes/comments'));

app.use('/api/admin', require('./routes/admin'));

// Страницы сайта
app.use('/', require('./routes/pages'));

// Обработка ошибок — в самом конце
app.use(errorHandler);

// Запуск сервера
app.listen(PORT, () => {
  console.log(`VidTube запущен: http://192.168.145.6:18012`);
});

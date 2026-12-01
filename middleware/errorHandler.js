
const multer = require('multer');

// Единый обработчик ошибок
function errorHandler(err, req, res, next) {
    console.error('Ошибка сервера:', err);

    // Ошибки загрузки файлов
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                error: 'Размер файла превышает допустимый лимит.'
            });
        }

        if (err.code === 'LIMIT_FILE_COUNT') {
            return res.status(400).json({
                error: 'Превышено допустимое количество файлов.'
            });
        }

        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({
                error: 'Передан файл с недопустимым именем поля.'
            });
        }

        return res.status(400).json({
            error: 'Ошибка загрузки файла.'
        });
    }

    // Ошибки проверки формата файла
    if (
        err.message &&
        (
            err.message.includes('Разрешены только') ||
            err.message.includes('Превью должно быть')
        )
    ) {
        return res.status(400).json({
            error: err.message
        });
    }

    // Ошибка CSRF
    if (err.code === 'EBADCSRFTOKEN') {
        return res.status(403).json({
            error: 'Недействительный CSRF-токен. Обновите страницу.'
        });
    }

    // Общая ошибка сервера
    const status = Number(err.status || err.statusCode) || 500;

    res.status(status).json({
        error: status >= 500
            ? 'Внутренняя ошибка сервера.'
            : err.message || 'Произошла ошибка.'
    });
}

module.exports = errorHandler;

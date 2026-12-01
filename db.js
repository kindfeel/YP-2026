// PostgreSQL connection pool. Укажи свои параметры подключения ниже.
const { Pool } = require('pg');

const pool = new Pool({
  host: 'localhost',
  port: 5432,
  database: 'vidtube_db',
  user: 'postgres',
  password: '1234',
  max: 10
});

pool.on('error', (err) => {
  console.error('Неожиданная ошибка PostgreSQL Pool:', err);
});

module.exports = pool;

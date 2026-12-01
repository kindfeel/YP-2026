
const express = require('express');
const path = require('path');

const {
  requireAuth,
  requireAdmin
} = require('../middleware/auth');

const router = express.Router();

// Страница администратора
router.get('/admin', requireAuth, requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

module.exports = router;

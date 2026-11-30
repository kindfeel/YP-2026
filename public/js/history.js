document.addEventListener('DOMContentLoaded', async () => {
  const grid = document.getElementById('historyGrid');

  try {
    const videos = await api('/api/history');
    grid.innerHTML = videos.length
      ? videos.map(videoCard).join('')
      : '<div class="empty-state">Здесь появятся видео, которые вы смотрели.</div>';
  } catch (error) {
    grid.innerHTML = error.message === 'Необходимо войти в аккаунт.'
      ? `<div class="empty-state">Войдите в аккаунт, чтобы сохранять историю просмотра.<br>${loginButtonMarkup()}</div>`
      : `<div class="empty-state">${escapeHTML(error.message)}</div>`;
  }
});

document.addEventListener('DOMContentLoaded', async () => {
  const grid = document.getElementById('likedGrid');

  try {
    const videos = await api('/api/liked');
    grid.innerHTML = videos.length
      ? videos.map(videoCard).join('')
      : '<div class="empty-state">Вы ещё не отметили видео как понравившиеся.</div>';
  } catch (error) {
    grid.innerHTML = error.message === 'Необходимо войти в аккаунт.'
      ? `<div class="empty-state">Войдите в аккаунт, чтобы сохранять понравившиеся видео.<br>${loginButtonMarkup()}</div>`
      : `<div class="empty-state">${escapeHTML(error.message)}</div>`;
  }
});

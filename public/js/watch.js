let currentVideo = null;
let currentReaction = null;

const videoId = new URLSearchParams(window.location.search).get('id');

function initDescription(description) {
  const box = document.getElementById('descriptionBox');
  const text = document.getElementById('watchDescription');
  const toggle = document.getElementById('descriptionToggle');

  text.textContent = description || 'Описание отсутствует.';

  box.classList.remove('collapsed');
  toggle.hidden = true;
  toggle.textContent = 'Развернуть';

  // Проверяем, превышает ли описание четыре строки
  requestAnimationFrame(() => {
    if (text.scrollHeight > box.clientHeight + 2) {
      box.classList.add('collapsed');
      toggle.hidden = false;
    }
  });

  toggle.onclick = () => {
    const isCollapsed = box.classList.toggle('collapsed');

    toggle.textContent = isCollapsed
      ? 'Развернуть'
      : 'Свернуть';
  };
}

function formatPlayerTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = String(total % 60).padStart(2, '0');
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}`
    : `${minutes}:${remainder}`;
}

function initVideoPlayer(player) {
  const wrap = document.getElementById('playerWrap');
  const playButton = document.getElementById('playPauseButton');
  const centerPlayButton = document.getElementById('centerPlayButton');
  const muteButton = document.getElementById('muteButton');
  const volumeSlider = document.getElementById('volumeSlider');
  const seekBar = document.getElementById('seekBar');
  const currentTime = document.getElementById('currentTime');
  const durationTime = document.getElementById('durationTime');
  const status = document.getElementById('playerStatus');
  let lastVolume = player.volume || 1;
  let statusTimer;
  let lastProgressSaveAt = 0;
  let progressSaveInFlight = false;
  let pendingProgressSave = false;

  function showStatus(message) {
    status.textContent = message;
    status.hidden = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status.hidden = true;
    }, 3500);
  }

  function togglePlayState() {
    const playing = !player.paused && !player.ended;
    wrap.classList.toggle('is-playing', playing);
    playButton.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
    playButton.querySelector('.play-icon').hidden = playing;
    playButton.querySelector('.pause-icon').hidden = !playing;
    centerPlayButton.setAttribute('aria-label', playing ? 'Пауза' : 'Воспроизвести');
    if (playing) status.hidden = true;
  }

  function updateTime() {
    const duration = Number.isFinite(player.duration) ? player.duration : 0;
    const progress = duration ? (player.currentTime / duration) * 100 : 0;
    seekBar.value = String(progress);
    seekBar.style.setProperty('--progress', `${progress}%`);
    currentTime.textContent = formatPlayerTime(player.currentTime);
    durationTime.textContent = formatPlayerTime(duration);
  }

  function updateVolume() {
    const muted = player.muted || player.volume === 0;
    volumeSlider.value = String(muted ? 0 : player.volume);
    volumeSlider.style.setProperty('--volume', `${Number(volumeSlider.value) * 100}%`);
    muteButton.querySelector('.volume-icon').hidden = muted;
    muteButton.querySelector('.muted-icon').hidden = !muted;
    muteButton.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
  }

  function togglePlayback() {
    if (player.paused || player.ended) {
      const playRequest = player.play();
      if (playRequest && typeof playRequest.catch === 'function') {
        playRequest.catch(() => showStatus('Не удалось запустить воспроизведение.'));
      }
    } else {
      player.pause();
    }
  }

  async function saveProgress(force = false) {
    if (!window.currentUserId || !Number.isFinite(player.currentTime)) return;
    if (!force && Date.now() - lastProgressSaveAt < 5000) return;
    if (progressSaveInFlight) {
      if (force) pendingProgressSave = true;
      return;
    }

    lastProgressSaveAt = Date.now();
    progressSaveInFlight = true;

    try {
      await api(`/api/history/${encodeURIComponent(videoId)}/progress`, {
        method: 'PUT',
        body: JSON.stringify({
          progress_seconds: player.currentTime,
          duration_seconds: Number.isFinite(player.duration) ? player.duration : 0
        }),
        keepalive: force
      });
    } catch (error) {
      console.error('Не удалось сохранить позицию просмотра:', error);
      showStatus('Не удалось сохранить позицию просмотра.');
    } finally {
      progressSaveInFlight = false;
      if (pendingProgressSave) {
        pendingProgressSave = false;
        saveProgress(true);
      }
    }
  }

  playButton.addEventListener('click', togglePlayback);
  centerPlayButton.addEventListener('click', togglePlayback);
  player.addEventListener('click', togglePlayback);

  player.addEventListener('play', togglePlayState);
  player.addEventListener('pause', () => {
    togglePlayState();
    saveProgress(true);
  });
  player.addEventListener('ended', togglePlayState);
  player.addEventListener('ended', () => saveProgress(true));
  player.addEventListener('timeupdate', () => {
    updateTime();
    saveProgress();
  });
  player.addEventListener('durationchange', updateTime);
  player.addEventListener('loadedmetadata', updateTime);
  player.addEventListener('volumechange', updateVolume);
  player.addEventListener('waiting', () => wrap.classList.add('is-buffering'));
  player.addEventListener('playing', () => wrap.classList.remove('is-buffering'));
  player.addEventListener('canplay', () => wrap.classList.remove('is-buffering'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveProgress(true);
  });
  window.addEventListener('pagehide', () => saveProgress(true), { once: true });

  seekBar.addEventListener('input', () => {
    if (!Number.isFinite(player.duration)) return;
    player.currentTime = player.duration * (Number(seekBar.value) / 100);
    updateTime();
  });

  volumeSlider.addEventListener('input', () => {
    player.volume = Number(volumeSlider.value);
    player.muted = player.volume === 0;
    if (player.volume > 0) lastVolume = player.volume;
    updateVolume();
  });

  muteButton.addEventListener('click', () => {
    if (player.muted || player.volume === 0) {
      player.muted = false;
      if (player.volume === 0) player.volume = lastVolume || 1;
    } else {
      lastVolume = player.volume;
      player.muted = true;
    }
    updateVolume();
  });

  document.getElementById('fullscreenButton').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await wrap.requestFullscreen();
      }
    } catch (error) {
      console.error('Ошибка полноэкранного режима:', error);
      showStatus('Не удалось включить полноэкранный режим.');
    }
  });

  wrap.addEventListener('keydown', event => {
    if (event.target.closest('button, input, select')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayback();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const step = event.key === 'ArrowLeft' ? -5 : 5;
      player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + step));
      updateTime();
    } else if (event.key.toLowerCase() === 'm') {
      player.muted = !player.muted;
    } else if (event.key.toLowerCase() === 'f') {
      document.getElementById('fullscreenButton').click();
    }
  });

  updateTime();
  updateVolume();
  togglePlayState();
}

async function loadWatch() {
  if (!videoId || !/^\d+$/.test(videoId)) {
    throw new Error('Некорректный ID видео.');
  }

  currentVideo = await api('/api/videos/' + videoId);

  document.title = currentVideo.title + ' — VidTube';

  document.getElementById('watchTitle').textContent = currentVideo.title;
  document.getElementById('authorName').textContent = currentVideo.username;
  document.getElementById('authorChannelLink').href = channelUrl(currentVideo.author_id);
  const authorAvatar = document.getElementById('authorAvatar');
  authorAvatar.className = `avatar avatar-color-${getAvatarColor(currentVideo.username || 'V')}`;
  authorAvatar.innerHTML = avatarMarkup(currentVideo.username || 'V', currentVideo.avatar_url);

  document.getElementById('subscriberCount').textContent =
    Number(currentVideo.subscribers) + ' подписчиков';

  initDescription(currentVideo.description);

  document.getElementById('likeCount').textContent = currentVideo.likes;

  // Загрузка видеоплеера
  const player = document.getElementById('videoPlayer');

  player.poster = currentVideo.thumbnail_url || '';
  initVideoPlayer(player);
  player.addEventListener('loadedmetadata', () => {
    const resumeAt = Number(currentVideo.resume_seconds);
    if (resumeAt > 0 && resumeAt < player.duration - 5) {
      player.currentTime = resumeAt;
      document.getElementById('playerStatus').textContent =
        `Продолжаем с ${formatPlayerTime(resumeAt)}`;
      document.getElementById('playerStatus').hidden = false;
    }
  }, { once: true });
  player.addEventListener('error', () => {
    console.error('Ошибка воспроизведения:', player.error);
    const status = document.getElementById('playerStatus');
    status.textContent = 'Не удалось воспроизвести видео. Проверьте формат файла.';
    status.hidden = false;
    document.getElementById('watchTitle').textContent =
      'Не удалось воспроизвести видео. Проверьте формат файла.';
  });
  player.src = currentVideo.video_url;
  player.load();

  // Выбор качества
  document.getElementById('qualitySelect').addEventListener('change', (e) => {
    const quality = e.target.value;

    const qualityUrls = {
      '1080': currentVideo.video_1080_url,
      '720': currentVideo.video_720_url,
      '480': currentVideo.video_480_url
    };

    const newSource = qualityUrls[quality] || currentVideo.video_url;

    const time = player.currentTime;
    const wasPlaying = !player.paused;

    player.src = newSource;

    player.addEventListener('loadedmetadata', function restoreTime() {
      player.currentTime = time;

      if (wasPlaying) {
        player.play().catch(() => { });
      }

      player.removeEventListener('loadedmetadata', restoreTime);
    });

    player.load();
  });

  // Подписка
  // Подписка / переход в профиль
  const subscribeButton = document.getElementById('subscribeButton');
  const buttonText = subscribeButton.querySelector('.profile-button-text');

  const isOwner =
    Number(window.currentUserId) === Number(currentVideo.author_id);

  if (isOwner) {
    buttonText.textContent = 'В профиль';

    subscribeButton.onclick = () => {
      window.location.href = '/profile.html';
    };

  } else {
    buttonText.textContent = currentVideo.is_subscribed ? 'Вы подписаны' : 'Подписаться';
    subscribeButton.setAttribute('aria-pressed', String(Boolean(currentVideo.is_subscribed)));

    subscribeButton.onclick = async () => {
      if (subscribeButton.disabled) return;
      subscribeButton.disabled = true;

      try {
        const result = await api(
          '/api/users/' + currentVideo.author_id + '/subscribe',
          {
            method: 'POST',
            body: JSON.stringify({})
          }
        );

        buttonText.textContent =
          result.subscribed ? 'Вы подписаны' : 'Подписаться';
        currentVideo.is_subscribed = result.subscribed;
        subscribeButton.setAttribute('aria-pressed', String(Boolean(result.subscribed)));
        currentVideo.subscribers = Number(result.subscribers);
        document.getElementById('subscriberCount').textContent =
          `${currentVideo.subscribers} подписчиков`;
      } catch (e) {
        alert(e.message);
      } finally {
        subscribeButton.disabled = false;
      }
    };
  }

  // Лайки
  document.getElementById('likeButton').onclick = () => react('like');
  document.getElementById('dislikeButton').onclick = () => react('dislike');

  // Комментарии — независимо от видео
  try {
    await loadComments();
  } catch (e) {
    console.error('Ошибка комментариев:', e);
    document.getElementById('commentsList').textContent =
      'Не удалось загрузить комментарии.';
  }

  // Рекомендации — независимо от видео
  try {
    const recommendations = await api('/api/videos?sort=popular&limit=6');

    document.getElementById('recommendationsList').innerHTML =
      recommendations
        .filter(v => Number(v.id) !== Number(currentVideo.id))
        .map(v => `
            <a href="/watch.html?id=${Number(v.id)}"
               class="recommendation">

                <div class="thumb">
                    <div class="thumb-placeholder">▶</div>
                </div>

                <div>
                    <b>${escapeHTML(v.title)}</b>
                    <small>
                        ${escapeHTML(v.username)} · ${formatViews(v.views)}
                    </small>
                </div>

            </a>
        `).join('');

  } catch (e) {
    console.error('Ошибка рекомендаций:', e);
  }

  currentReaction = currentVideo.user_reaction || null;

  updateReactionUI();
}

let shareNotificationTimer = null;

function initShareButton() {
  const button = document.getElementById('shareButton');
  const notification = document.getElementById('shareCopied');

  if (!button || !notification) {
    console.error('Не найдена кнопка Share или уведомление ShareCopied');
    return;
  }

  button.addEventListener('click', async () => {
    try {
      const videoUrl = new URL(
        '/watch.html?id=' + encodeURIComponent(videoId),
        window.location.origin
      ).href;

      if (navigator.clipboard && window.isSecureContext) {
    // Современный метод (работает на HTTPS или localhost)
    await navigator.clipboard.writeText(videoUrl);
} else {
    // Запасной метод для HTTP (создаем скрытый input)
    const textArea = document.createElement("textarea");
    textArea.value = videoUrl;
    
    // Делаем элемент невидимым
    textArea.style.position = "absolute";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    document.body.appendChild(textArea);
    
    textArea.focus();
    textArea.select();
    
    try {
        // Выполняем копирование
        document.execCommand('copy');
    } catch (error) {
        console.error('Ошибка копирования:', error);
    }
    
    // Удаляем временный элемент
    textArea.remove();
}

      notification.hidden = false;

      clearTimeout(shareNotificationTimer);

      notification.classList.remove('hiding');
      notification.hidden = false;

      shareNotificationTimer = setTimeout(() => {
        notification.classList.add('hiding');

        setTimeout(() => {
          notification.hidden = true;
          notification.classList.remove('hiding');
        }, 300);

      }, 1500);

    } catch (error) {
      console.error('Ошибка копирования ссылки:', error);
      alert('Не удалось скопировать ссылку. Проверьте разрешение браузера.');
    }
  });
}

function updateReactionUI() {
  const likeButton = document.getElementById('likeButton');
  const dislikeButton = document.getElementById('dislikeButton');
  const likeCount = document.getElementById('likeCount');

  likeButton.classList.toggle('active', currentReaction === 'like');
  dislikeButton.classList.toggle('active', currentReaction === 'dislike');

  likeCount.textContent = currentVideo.likes;
}

async function react(reaction) {
  const previousReaction = currentReaction;
  const previousLikes = Number(currentVideo.likes);

  // Мгновенное обновление интерфейса
  if (currentReaction === reaction) {
    currentReaction = null;

    if (reaction === 'like') {
      currentVideo.likes = Math.max(0, previousLikes - 1);
    }
  } else {
    currentReaction = reaction;

    if (reaction === 'like') {
      currentVideo.likes = previousLikes + 1;
    } else if (previousReaction === 'like') {
      currentVideo.likes = Math.max(0, previousLikes - 1);
    }
  }

  updateReactionUI();

  try {
    await api('/api/videos/' + videoId + '/like', {
      method: 'POST',
      body: JSON.stringify({ reaction: currentReaction })
    });

  } catch (e) {
    // Если сервер не принял реакцию — возвращаем прежнее состояние
    currentReaction = previousReaction;
    currentVideo.likes = previousLikes;

    updateReactionUI();

    alert(e.message);
  }
}

async function loadComments() {
  const rows = await api('/api/videos/' + videoId + '/comments');

  document.getElementById('commentCount').textContent =
    rows.length + ' комментариев';

  document.getElementById('commentsList').innerHTML =
    rows.map(c => `
            <div class="comment">
                <a class="comment-channel-avatar" href="${channelUrl(c.user_id)}"
                   aria-label="Канал: ${escapeHTML(c.username || 'Пользователь')}">
                    <div class="avatar avatar-color-${getAvatarColor(c.username || 'U')}">
                        ${avatarMarkup(c.username || 'U', c.avatar_url)}
                    </div>
                </a>

                <div>
                    <a class="comment-channel-name" href="${channelUrl(c.user_id)}">${escapeHTML(c.username)}</a>

                    <small>
                        ${new Date(c.created_at).toLocaleString('ru-RU')}
                    </small>

                    <p>${escapeHTML(c.body)}</p>

                    ${Number(window.currentUserId) === Number(c.user_id)
        ? `<button type="button"
                                   class="delete-comment-btn"
                                   data-comment-id="${Number(c.id)}">
                                   Удалить
                               </button>`
        : ''}
                </div>
            </div>
        `).join('') || '<p class="muted">Комментариев пока нет.</p>';
}

async function deleteComment(id) {
  try {
    await api('/api/comments/' + id, { method: 'DELETE' });
    await loadComments();
  } catch (e) {
    alert(e.message);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const me = await api('/api/me');
    window.currentUserId = me.user?.id || null;

    await loadWatch();

    initShareButton();

  } catch (e) {
    console.error('Ошибка страницы просмотра:', e);
    document.getElementById('watchTitle').textContent = e.message;
  }

  document.getElementById('commentForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const body = new FormData(e.target).get('body');

    try {
      await api('/api/videos/' + videoId + '/comments', {
        method: 'POST',
        body: JSON.stringify({ body })
      });

      e.target.reset();

      document.getElementById('commentMessage').textContent =
        'Комментарий добавлен.';

      await loadComments();

    } catch (err) {
      document.getElementById('commentMessage').textContent = err.message;
    }
  });
});

document.addEventListener('click', async (e) => {
  const button = e.target.closest('.delete-comment-btn');

  if (!button) return;

  const commentId = button.dataset.commentId;

  if (!confirm('Удалить этот комментарий?')) return;

  button.disabled = true;

  try {
    await api('/api/comments/' + commentId, {
      method: 'DELETE'
    });

    await loadComments();

  } catch (error) {
    alert(error.message);
    button.disabled = false;
  }
});

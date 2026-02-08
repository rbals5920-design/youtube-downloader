const urlInput = document.getElementById('urlInput');
const searchBtn = document.getElementById('searchBtn');
const errorDiv = document.getElementById('error');
const loadingDiv = document.getElementById('loading');
const videoInfo = document.getElementById('videoInfo');
const thumbnail = document.getElementById('thumbnail');
const videoTitle = document.getElementById('videoTitle');
const videoAuthor = document.getElementById('videoAuthor');
const videoDuration = document.getElementById('videoDuration');
const qualitySelect = document.getElementById('qualitySelect');
const downloadBtn = document.getElementById('downloadBtn');
const downloadProgress = document.getElementById('downloadProgress');

let currentUrl = '';
let bestAudioItag = null;

function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function showError(msg) {
  errorDiv.textContent = msg;
  errorDiv.classList.remove('hidden');
}

function hideError() {
  errorDiv.classList.add('hidden');
}

function showLoading() {
  loadingDiv.classList.remove('hidden');
  videoInfo.classList.add('hidden');
  downloadProgress.classList.add('hidden');
}

function hideLoading() {
  loadingDiv.classList.add('hidden');
}

async function searchVideo() {
  const url = urlInput.value.trim();
  if (!url) {
    showError('YouTube URL을 입력해주세요.');
    return;
  }

  hideError();
  showLoading();
  currentUrl = url;

  try {
    const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || '오류가 발생했습니다.');
    }

    thumbnail.src = data.thumbnail;
    videoTitle.textContent = data.title;
    videoAuthor.textContent = data.author;
    videoDuration.textContent = formatDuration(parseInt(data.duration));
    bestAudioItag = data.bestAudioItag;

    qualitySelect.innerHTML = '<option value="">화질을 선택하세요</option>';

    // 고화질 (영상+오디오 합성) 옵션
    if (data.videoOnlyFormats.length > 0 && bestAudioItag) {
      const group1 = document.createElement('optgroup');
      group1.label = '고화질 (영상+오디오 합성)';
      data.videoOnlyFormats.forEach(f => {
        const option = document.createElement('option');
        option.value = `merge:${f.itag}`;
        option.textContent = `${f.qualityLabel} (${f.container})`;
        group1.appendChild(option);
      });
      qualitySelect.appendChild(group1);
    }

    // 일반 (영상+오디오 포함) 옵션
    if (data.formats.length > 0) {
      const group2 = document.createElement('optgroup');
      group2.label = '일반 (영상+오디오 포함)';
      data.formats.forEach(f => {
        const option = document.createElement('option');
        option.value = `combined:${f.itag}`;
        option.textContent = `${f.qualityLabel} (${f.container})`;
        group2.appendChild(option);
      });
      qualitySelect.appendChild(group2);
    }

    // 영상만 다운로드 옵션
    if (data.videoOnlyFormats.length > 0) {
      const group3 = document.createElement('optgroup');
      group3.label = '영상만 (소리 없음)';
      data.videoOnlyFormats.forEach(f => {
        const option = document.createElement('option');
        option.value = `video_only:${f.itag}`;
        option.textContent = `${f.qualityLabel} (${f.container})`;
        group3.appendChild(option);
      });
      qualitySelect.appendChild(group3);
    }

    // 오디오만 다운로드 옵션
    if (data.audioOnlyFormats && data.audioOnlyFormats.length > 0) {
      const group4 = document.createElement('optgroup');
      group4.label = '오디오만 (MP3)';
      data.audioOnlyFormats.forEach(f => {
        const option = document.createElement('option');
        option.value = `audio_only:${f.itag}`;
        option.textContent = `${f.audioBitrate}kbps (${f.container})`;
        group4.appendChild(option);
      });
      qualitySelect.appendChild(group4);
    }

    videoInfo.classList.remove('hidden');
    downloadBtn.disabled = true;
  } catch (err) {
    showError(err.message);
  } finally {
    hideLoading();
  }
}

qualitySelect.addEventListener('change', () => {
  downloadBtn.disabled = !qualitySelect.value;
});

downloadBtn.addEventListener('click', () => {
  const val = qualitySelect.value;
  if (!val || !currentUrl) return;

  downloadProgress.classList.remove('hidden');

  const [type, itag] = val.split(':');
  const link = document.createElement('a');

  if (type === 'merge') {
    link.href = `/api/download-merge?url=${encodeURIComponent(currentUrl)}&videoItag=${itag}&audioItag=${bestAudioItag}`;
  } else if (type === 'audio_only') {
    link.href = `/api/download-audio?url=${encodeURIComponent(currentUrl)}&itag=${itag}`;
  } else {
    link.href = `/api/download?url=${encodeURIComponent(currentUrl)}&itag=${itag}`;
  }

  link.click();

  setTimeout(() => {
    downloadProgress.classList.add('hidden');
  }, 5000);
});

searchBtn.addEventListener('click', searchVideo);

urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchVideo();
});

const express = require('express');
const ytdl = require('@distube/ytdl-core');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// 영상 정보 조회
app.get('/api/info', async (req, res) => {
  try {
    const url = req.query.url;
    if (!url || !ytdl.validateURL(url)) {
      return res.status(400).json({ error: '유효하지 않은 YouTube URL입니다.' });
    }

    const info = await ytdl.getInfo(url);

    // 영상+오디오 포맷
    const combined = info.formats
      .filter(f => f.hasVideo && f.hasAudio && f.qualityLabel)
      .map(f => ({
        itag: f.itag,
        qualityLabel: f.qualityLabel,
        container: f.container,
        type: 'combined',
      }));

    const combinedSeen = new Set();
    const uniqueCombined = combined.filter(f => {
      if (combinedSeen.has(f.qualityLabel)) return false;
      combinedSeen.add(f.qualityLabel);
      return true;
    });

    // 고화질 비디오 전용 포맷 (ffmpeg로 오디오 합성 가능)
    const videoOnly = info.formats
      .filter(f => f.hasVideo && !f.hasAudio && f.qualityLabel)
      .map(f => ({
        itag: f.itag,
        qualityLabel: f.qualityLabel,
        container: f.container,
        type: 'video_only',
      }));

    const videoOnlySeen = new Set();
    const uniqueVideoOnly = videoOnly.filter(f => {
      if (videoOnlySeen.has(f.qualityLabel)) return false;
      videoOnlySeen.add(f.qualityLabel);
      return true;
    });

    // 오디오 전용 포맷
    const audioOnly = info.formats
      .filter(f => f.hasAudio && !f.hasVideo)
      .map(f => ({
        itag: f.itag,
        audioBitrate: f.audioBitrate,
        container: f.container,
        type: 'audio_only',
      }))
      .sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));

    const audioSeen = new Set();
    const uniqueAudio = audioOnly.filter(f => {
      const key = f.audioBitrate;
      if (audioSeen.has(key)) return false;
      audioSeen.add(key);
      return true;
    });

    const bestAudioItag = uniqueAudio[0]?.itag || null;

    res.json({
      title: info.videoDetails.title,
      thumbnail: info.videoDetails.thumbnails.pop()?.url,
      duration: info.videoDetails.lengthSeconds,
      author: info.videoDetails.author.name,
      formats: uniqueCombined,
      videoOnlyFormats: uniqueVideoOnly,
      audioOnlyFormats: uniqueAudio,
      bestAudioItag,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '영상 정보를 가져올 수 없습니다.' });
  }
});

// 일반 다운로드 (영상+오디오 포함된 포맷)
app.get('/api/download', async (req, res) => {
  try {
    const { url, itag } = req.query;
    if (!url || !ytdl.validateURL(url)) {
      return res.status(400).json({ error: '유효하지 않은 YouTube URL입니다.' });
    }

    const info = await ytdl.getInfo(url);
    const title = info.videoDetails.title.replace(/[^\w\sㄱ-힣-]/g, '');

    res.header('Content-Disposition', `attachment; filename="${encodeURIComponent(title)}.mp4"`);
    res.header('Content-Type', 'video/mp4');

    const options = itag ? { quality: parseInt(itag) } : { quality: 'highest' };
    ytdl(url, options).pipe(res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '다운로드에 실패했습니다.' });
  }
});

// 고화질 다운로드 (비디오+오디오를 ffmpeg로 합성)
app.get('/api/download-merge', async (req, res) => {
  try {
    const { url, videoItag, audioItag } = req.query;
    if (!url || !ytdl.validateURL(url)) {
      return res.status(400).json({ error: '유효하지 않은 YouTube URL입니다.' });
    }

    const info = await ytdl.getInfo(url);
    const title = info.videoDetails.title.replace(/[^\w\sㄱ-힣-]/g, '');

    res.header('Content-Disposition', `attachment; filename="${encodeURIComponent(title)}.mp4"`);
    res.header('Content-Type', 'video/mp4');

    const videoStream = ytdl(url, { quality: parseInt(videoItag) });
    const audioStream = ytdl(url, { quality: parseInt(audioItag) });

    // ffmpeg로 비디오+오디오 합성 후 스트리밍
    const ffmpeg = spawn('ffmpeg', [
      '-i', 'pipe:3',   // 비디오 입력
      '-i', 'pipe:4',   // 오디오 입력
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-movflags', 'frag_keyframe+empty_moov+faststart',
      '-f', 'mp4',
      'pipe:1',         // stdout으로 출력
    ], {
      stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
    });

    videoStream.pipe(ffmpeg.stdio[3]);
    audioStream.pipe(ffmpeg.stdio[4]);

    ffmpeg.stdout.pipe(res);

    ffmpeg.stderr.on('data', (data) => {
      // ffmpeg 로그 (디버깅용)
    });

    ffmpeg.on('error', (err) => {
      console.error('ffmpeg error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: '영상 합성에 실패했습니다.' });
      }
    });

    ffmpeg.on('close', (code) => {
      if (code !== 0) {
        console.error(`ffmpeg exited with code ${code}`);
      }
    });

    req.on('close', () => {
      ffmpeg.kill('SIGTERM');
      videoStream.destroy();
      audioStream.destroy();
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '다운로드에 실패했습니다.' });
  }
});

// 오디오 전용 다운로드 (ffmpeg로 mp3 변환)
app.get('/api/download-audio', async (req, res) => {
  try {
    const { url, itag } = req.query;
    if (!url || !ytdl.validateURL(url)) {
      return res.status(400).json({ error: '유효하지 않은 YouTube URL입니다.' });
    }

    const info = await ytdl.getInfo(url);
    const title = info.videoDetails.title.replace(/[^\w\sㄱ-힣-]/g, '');

    res.header('Content-Disposition', `attachment; filename="${encodeURIComponent(title)}.mp3"`);
    res.header('Content-Type', 'audio/mpeg');

    const audioStream = ytdl(url, { quality: parseInt(itag) });

    const ffmpeg = spawn('ffmpeg', [
      '-i', 'pipe:0',
      '-vn',
      '-ab', '192k',
      '-f', 'mp3',
      'pipe:1',
    ], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    audioStream.pipe(ffmpeg.stdin);
    ffmpeg.stdout.pipe(res);

    ffmpeg.stderr.on('data', () => {});

    ffmpeg.on('error', (err) => {
      console.error('ffmpeg error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: '오디오 변환에 실패했습니다.' });
      }
    });

    req.on('close', () => {
      ffmpeg.kill('SIGTERM');
      audioStream.destroy();
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '다운로드에 실패했습니다.' });
  }
});

app.listen(PORT, () => {
  console.log(`서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
});

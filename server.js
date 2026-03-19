require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.FRONTEND_URL || '*', credentials: true }));
app.use(compression());
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100 });
app.use('/api/', limiter);
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.get('/', (req, res) => res.json({ status: 'ok', message: 'VeoPlay API is running' }));
app.get('/api/health', (req, res) => res.json({
  status: 'ok', message: 'VeoPlay API running',
  mongodb: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  uptime: Math.floor(process.uptime()) + 's',
}));

function loadRoute(routePath, label) {
  try { return require(routePath); }
  catch (e) {
    console.warn('Route missing: ' + label);
    const r = express.Router();
    r.all('*', (req, res) => res.status(503).json({ success: false, message: label + ' not available' }));
    return r;
  }
}

app.use('/api/auth',      loadRoute('./routes/auth',      'auth'));
app.use('/api/videos',    loadRoute('./routes/videos',    'videos'));
app.use('/api/admin',     loadRoute('./routes/admin',     'admin'));
app.use('/api/share',     loadRoute('./routes/share',     'share'));
app.use('/api/converter', loadRoute('./routes/converter', 'converter'));

// ── DEEP LINK PAGE ──
app.get('/play/:videoId', async (req, res) => {
  const { videoId } = req.params;
  const appScheme   = 'veoplay://play?videoId=' + videoId;
  const playStore   = 'https://play.google.com/store/apps/details?id=com.veoplay.app';
  const appUrl      = process.env.APP_URL || ('http://localhost:' + (process.env.PORT || 5000));

  let videoTitle = 'VeoPlay Video';
  let streamUrl  = '';
  let thumbnail  = '';
  let source     = '';

  try {
    const Video = require('./models/Video');
    const video = await Video.findOne({ shareId: videoId });
    if (video) {
      videoTitle = video.title  || 'VeoPlay Video';
      streamUrl  = video.fileUrl || '';
      thumbnail  = video.thumbnailUrl || '';
      source     = video.source || '';
    }
  } catch (e) { /* no DB, continue */ }

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${videoTitle} — VeoPlay</title>
<meta property="og:title" content="${videoTitle}">
<meta property="og:description" content="Watch on VeoPlay">
${thumbnail ? `<meta property="og:image" content="${thumbnail}">` : ''}
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{background:#0a0a0a;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;min-height:100vh;display:flex;flex-direction:column;align-items:center}
.topbar{width:100%;background:#111;border-bottom:1px solid #222;padding:14px 20px;display:flex;align-items:center;gap:10px}
.topbar-logo{font-size:22px;font-weight:800;color:#fff}.topbar-logo span{color:#6C63FF}
.topbar-sub{font-size:12px;color:#666;margin-left:auto}

/* ANDROID PAGE */
.android-page{display:none;flex-direction:column;align-items:center;justify-content:center;flex:1;padding:40px 20px;text-align:center;max-width:420px;width:100%}
.app-icon{width:90px;height:90px;background:linear-gradient(135deg,#6C63FF,#03DAC6);border-radius:22px;display:flex;align-items:center;justify-content:center;font-size:42px;margin-bottom:20px;box-shadow:0 8px 32px rgba(108,99,255,.4)}
.android-title{font-size:22px;font-weight:700;margin-bottom:8px}
.android-sub{font-size:14px;color:#888;margin-bottom:28px;line-height:1.6}
.video-card{background:#1a1a1a;border:1px solid #2a2a2a;border-radius:16px;padding:16px;width:100%;margin-bottom:24px;display:flex;align-items:center;gap:14px;text-align:left}
.video-thumb{width:64px;height:64px;background:#2a2a2a;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;overflow:hidden}
.video-thumb img{width:100%;height:100%;object-fit:cover;border-radius:10px}
.vtitle{font-size:14px;font-weight:600;color:#fff;margin-bottom:4px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.vsource{font-size:12px;color:#6C63FF}
.btn-dl{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:16px;background:linear-gradient(135deg,#6C63FF,#03DAC6);color:#fff;font-size:16px;font-weight:700;border-radius:14px;text-decoration:none;margin-bottom:12px;box-shadow:0 4px 20px rgba(108,99,255,.35)}
.btn-open{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:14px;background:#1a1a1a;color:#fff;font-size:15px;font-weight:600;border-radius:14px;text-decoration:none;border:1px solid #333}

/* WEB PLAYER PAGE */
.web-page{display:none;flex-direction:column;align-items:center;width:100%;flex:1}
.player-wrap{width:100%;max-width:900px;padding:20px 16px 0}
.player-box{width:100%;background:#000;border-radius:14px;overflow:hidden;position:relative;aspect-ratio:16/9;box-shadow:0 8px 40px rgba(0,0,0,.6)}
.player-box video{width:100%;height:100%;object-fit:contain;background:#000}
.player-loading{position:absolute;inset:0;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px}
.spinner{width:40px;height:40px;border:3px solid rgba(255,255,255,.1);border-top-color:#6C63FF;border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.loading-text{color:#888;font-size:14px}
.player-nourl{position:absolute;inset:0;background:#111;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px}
.player-nourl .icon{font-size:48px}
.player-nourl .msg{color:#888;font-size:14px;text-align:center;padding:0 20px}
.video-info{max-width:900px;width:100%;padding:16px 16px 0}
.video-info-title{font-size:18px;font-weight:700;color:#fff;margin-bottom:6px}
.video-info-meta{font-size:13px;color:#666;margin-bottom:16px}
.divider{width:100%;max-width:900px;height:1px;background:#222;margin:0 0 16px}
.app-banner{max-width:900px;width:100%;padding:0 16px 24px}
.app-banner-inner{background:linear-gradient(135deg,rgba(108,99,255,.15),rgba(3,218,198,.1));border:1px solid rgba(108,99,255,.3);border-radius:14px;padding:14px 16px;display:flex;align-items:center;gap:12px}
.app-banner-icon{width:44px;height:44px;background:linear-gradient(135deg,#6C63FF,#03DAC6);border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0}
.app-banner-text{flex:1}
.app-banner-text strong{font-size:14px;font-weight:700;color:#fff}
.app-banner-text p{font-size:12px;color:#888;margin-top:2px}
.app-banner-btn{background:#6C63FF;color:#fff;font-size:13px;font-weight:700;padding:8px 16px;border-radius:8px;text-decoration:none;white-space:nowrap;flex-shrink:0}
@media(max-width:480px){.video-info-title{font-size:15px}}
</style>
</head>
<body>

<div class="topbar">
  <div class="topbar-logo">Veo<span>Play</span></div>
  <div class="topbar-sub">Video Streaming</div>
</div>

<!-- ANDROID: Download prompt only -->
<div class="android-page" id="androidPage">
  <div class="app-icon">🎬</div>
  <div class="android-title">Open in VeoPlay App</div>
  <div class="android-sub">Get the best experience with the VeoPlay app — faster streaming, downloads &amp; more.</div>
  <div class="video-card">
    <div class="video-thumb">
      ${thumbnail ? `<img src="${thumbnail}" alt="" onerror="this.parentElement.innerHTML='🎬'">` : '🎬'}
    </div>
    <div>
      <div class="vtitle">${videoTitle}</div>
      <div class="vsource">${source || 'VeoPlay'}</div>
    </div>
  </div>
  <a href="${playStore}" class="btn-dl">📱 Download VeoPlay App</a>
  <a href="${appScheme}" class="btn-open" id="openAppBtn">▶️ Already have the app? Open it</a>
</div>

<!-- NON-ANDROID: Full web player -->
<div class="web-page" id="webPage">
  <div class="player-wrap">
    <div class="player-box">
      <div class="player-loading" id="playerLoading">
        <div class="spinner"></div>
        <div class="loading-text">Loading video...</div>
      </div>
      <div class="player-nourl" id="playerNoUrl">
        <div class="icon">⚠️</div>
        <div class="msg">Video stream not available.<br>Download the VeoPlay app to watch.</div>
      </div>
      <video id="mainVideo" controls playsinline preload="metadata"
        style="display:none" poster="${thumbnail || ''}"></video>
    </div>
  </div>
  <div class="video-info">
    <div class="video-info-title">${videoTitle}</div>
    <div class="video-info-meta">${source ? source + ' · ' : ''}Shared via VeoPlay</div>
  </div>
  <div class="divider"></div>
  <div class="app-banner">
    <div class="app-banner-inner">
      <div class="app-banner-icon">🎬</div>
      <div class="app-banner-text">
        <strong>Get VeoPlay App</strong>
        <p>Better quality, downloads &amp; more</p>
      </div>
      <a href="${playStore}" class="app-banner-btn">Get App</a>
    </div>
  </div>
</div>

<script>
var streamUrl = '${streamUrl}';
var appScheme = '${appScheme}';
var videoId   = '${videoId}';
var apiBase   = '${appUrl}/api';

var isAndroid = /android/i.test(navigator.userAgent);

if (isAndroid) {
  document.getElementById('androidPage').style.display = 'flex';
  // Try opening app silently
  setTimeout(function() { window.location.href = appScheme; }, 1500);
} else {
  document.getElementById('webPage').style.display = 'flex';
  initPlayer();
}

function initPlayer() {
  var video   = document.getElementById('mainVideo');
  var loading = document.getElementById('playerLoading');
  var noUrl   = document.getElementById('playerNoUrl');

  function playUrl(url) {
    if (!url || !url.startsWith('http')) {
      loading.style.display = 'none';
      noUrl.style.display = 'flex';
      return;
    }
    video.src = url;
    video.style.display = 'block';
    loading.style.display = 'none';
    video.addEventListener('error', function() {
      video.style.display = 'none';
      noUrl.style.display = 'flex';
    });
    video.load();
  }

  if (streamUrl && streamUrl.startsWith('http')) {
    playUrl(streamUrl);
  } else {
    fetch(apiBase + '/converter/resolve/' + videoId)
      .then(function(r) { return r.json(); })
      .then(function(d) { playUrl(d.success ? d.streamUrl : ''); })
      .catch(function() {
        loading.style.display = 'none';
        noUrl.style.display = 'flex';
      });
  }
}
</script>
</body>
</html>`);
});

app.use((err, req, res, next) => {
  console.error('Error:', err.stack);
  res.status(err.status || 500).json({ success: false, message: err.message || 'Internal server error' });
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found: ' + req.method + ' ' + req.path });
});

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/veoplay';

app.listen(PORT, () => {
  console.log('');
  console.log('🚀 VeoPlay API: http://localhost:' + PORT);
  console.log('📋 Health:      http://localhost:' + PORT + '/api/health');
  console.log('');
});

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ MongoDB connected'))
  .catch(err => {
    console.error('❌ MongoDB failed:', err.message);
    console.log('👉 Run: net start MongoDB');
  });

module.exports = app;

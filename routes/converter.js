var express = require('express');
var router = express.Router();
var axios = require('axios');
var crypto = require('crypto');

// Load video model safely
var Video;
try {
  Video = require('../models/Video');
} catch (e) {
  console.warn('Video model not found:', e.message);
}

// Load extractors safely
var diskwalaExtractor = { extractDiskwala: null, isDiskwalaUrl: function() { return false; } };
var teraboxExtractor = { extractTerabox: null, isTeraboxUrl: function() { return false; } };

try {
  diskwalaExtractor = require('../extractors/diskwala');
} catch (e) {
  console.warn('DiskWala extractor not found');
}

try {
  teraboxExtractor = require('../extractors/terabox');
} catch (e) {
  console.warn('TeraBox extractor not found');
}

// ── Helpers ──
function generateShareId() {
  return crypto.randomBytes(6).toString('hex');
}

function detectSource(url) {
  if (diskwalaExtractor.isDiskwalaUrl(url)) return 'DiskWala';
  if (teraboxExtractor.isTeraboxUrl(url)) return 'TeraBox';
  if (url.includes('drive.google.com')) return 'Google Drive';
  if (url.includes('dropbox.com')) return 'Dropbox';
  if (url.includes('t.me') || url.includes('telegram.me')) return 'Telegram';
  if (/\.(mp4|mkv|avi|mov|webm|m3u8)(\?.*)?$/i.test(url)) return 'Direct Link';
  return 'Unknown';
}

async function processUrl(url, title) {
  var source = detectSource(url);
  var streamUrl = url;
  var filename = title || 'video.mp4';
  var filesize = 0;
  var thumbnail = null;
  var useWebView = false;

  // DiskWala
  if (diskwalaExtractor.isDiskwalaUrl(url) && diskwalaExtractor.extractDiskwala) {
    var dResult = await diskwalaExtractor.extractDiskwala(url);
    if (!dResult.success) throw new Error(dResult.error || 'DiskWala extraction failed');
    streamUrl = dResult.streamUrl;
    filename = title || dResult.title || dResult.filename;
    filesize = dResult.filesize || 0;
    thumbnail = dResult.thumbnail || null;
    useWebView = dResult.useWebView || false;
  }

  // TeraBox
  else if (teraboxExtractor.isTeraboxUrl(url) && teraboxExtractor.extractTerabox) {
    var tResult = await teraboxExtractor.extractTerabox(url);
    if (!tResult.success) throw new Error(tResult.error || 'TeraBox extraction failed');
    streamUrl = tResult.streamUrl;
    filename = title || tResult.filename;
    filesize = tResult.filesize || 0;
    thumbnail = tResult.thumbnail || null;
  }

  // Google Drive
  else if (url.includes('drive.google.com')) {
    var match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (match) {
      streamUrl = 'https://drive.google.com/uc?export=download&id=' + match[1];
    }
    filename = title || 'Google Drive Video';
  }

  // Dropbox
  else if (url.includes('dropbox.com')) {
    streamUrl = url
      .replace('www.dropbox.com', 'dl.dropboxusercontent.com')
      .replace('?dl=0', '?raw=1')
      .replace('?dl=1', '?raw=1');
    filename = title || 'Dropbox Video';
  }

  // Direct link
  else {
    streamUrl = url;
    var parts = url.split('/').pop();
    filename = title || (parts ? parts.split('?')[0] : 'video.mp4');
  }

  return {
    streamUrl: streamUrl,
    filename: filename,
    filesize: filesize,
    thumbnail: thumbnail,
    source: source,
    useWebView: useWebView,
  };
}

// ────────────────────────────────────────
// POST /api/converter/convert
// ────────────────────────────────────────
router.post('/convert', async function(req, res) {
  try {
    var url = req.body.url;
    var title = req.body.title;

    if (!url) {
      return res.status(400).json({ success: false, message: 'URL is required' });
    }

    url = url.trim();
    var processed = await processUrl(url, title);
    var shareId = generateShareId();
    var appUrl = process.env.APP_URL || ('http://localhost:' + (process.env.PORT || 5000));
    var shareLink = appUrl + '/play/' + shareId;

    // Save to database if Video model available
    if (Video) {
      try {
        var video = new Video({
          title: processed.filename,
          filename: shareId,
          originalName: url,
          storageType: 'external',
          fileUrl: processed.streamUrl,
          originalUrl: url,
          shareId: shareId,
          shareLink: shareLink,
          isPublic: true,
          source: processed.source,
          thumbnailUrl: processed.thumbnail,
          fileSize: processed.filesize,
        });
        await video.save();
      } catch (dbErr) {
        console.warn('DB save failed (continuing):', dbErr.message);
      }
    }

    return res.json({
      success: true,
      shareId: shareId,
      shareLink: shareLink,
      appLink: 'veoplay://play?videoId=' + shareId,
      streamUrl: processed.streamUrl,
      source: processed.source,
      title: processed.filename,
      thumbnail: processed.thumbnail,
      useWebView: processed.useWebView,
    });

  } catch (err) {
    console.error('Convert error:', err.message);
    res.status(500).json({ success: false, message: err.message || 'Conversion failed' });
  }
});

// ────────────────────────────────────────
// GET /api/converter/resolve/:shareId
// ────────────────────────────────────────
router.get('/resolve/:shareId', async function(req, res) {
  try {
    if (!Video) {
      return res.status(503).json({ success: false, message: 'Database not available' });
    }

    var video = await Video.findOne({ shareId: req.params.shareId });
    if (!video) {
      return res.status(404).json({ success: false, message: 'Link not found' });
    }

    // Re-extract TeraBox links (they expire)
    if (video.source === 'TeraBox' && video.originalUrl && teraboxExtractor.extractTerabox) {
      try {
        var fresh = await teraboxExtractor.extractTerabox(video.originalUrl);
        if (fresh.success) {
          video.fileUrl = fresh.streamUrl;
          await video.save();
        }
      } catch (e) {
        console.warn('TeraBox re-extract failed:', e.message);
      }
    }

    // Re-extract DiskWala links
    if (video.source === 'DiskWala' && video.originalUrl && diskwalaExtractor.extractDiskwala) {
      try {
        var freshD = await diskwalaExtractor.extractDiskwala(video.originalUrl);
        if (freshD.success) {
          video.fileUrl = freshD.streamUrl;
          await video.save();
        }
      } catch (e) {
        console.warn('DiskWala re-extract failed:', e.message);
      }
    }

    video.views = (video.views || 0) + 1;
    await video.save();

    res.json({
      success: true,
      title: video.title,
      streamUrl: video.fileUrl,
      shareLink: video.shareLink,
      source: video.source,
      thumbnail: video.thumbnailUrl,
      views: video.views,
      fileSize: video.fileSize,
    });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ────────────────────────────────────────
// POST /api/converter/batch
// ────────────────────────────────────────
router.post('/batch', async function(req, res) {
  try {
    var urls = req.body.urls;

    if (!urls || !Array.isArray(urls)) {
      return res.status(400).json({ success: false, message: 'urls array required' });
    }

    if (urls.length > 10) urls = urls.slice(0, 10);

    var appUrl = process.env.APP_URL || ('http://localhost:' + (process.env.PORT || 5000));
    var results = [];

    for (var i = 0; i < urls.length; i++) {
      try {
        var url = urls[i].trim();
        var processed = await processUrl(url, null);
        var shareId = generateShareId();
        var shareLink = appUrl + '/play/' + shareId;

        if (Video) {
          try {
            var video = new Video({
              title: processed.filename,
              filename: shareId,
              originalName: url,
              storageType: 'external',
              fileUrl: processed.streamUrl,
              originalUrl: url,
              shareId: shareId,
              shareLink: shareLink,
              isPublic: true,
              source: processed.source,
            });
            await video.save();
          } catch (dbErr) {
            console.warn('DB save failed for batch item:', dbErr.message);
          }
        }

        results.push({
          originalUrl: url,
          shareLink: shareLink,
          shareId: shareId,
          source: processed.source,
          title: processed.filename,
          success: true,
        });

      } catch (e) {
        results.push({
          originalUrl: urls[i],
          success: false,
          error: e.message,
        });
      }
    }

    res.json({
      success: true,
      results: results,
      total: results.length,
    });

  } catch (err) {
    res.status(500).json({ success: false, message: 'Batch conversion failed' });
  }
});

module.exports = router;

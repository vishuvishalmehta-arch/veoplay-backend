const axios = require('axios');

const DISKWALA_DOMAINS = ['diskwala.com', 'www.diskwala.com'];

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Referer': 'https://www.diskwala.com/',
  'Origin': 'https://www.diskwala.com',
};

function isDiskwalaUrl(url) {
  return DISKWALA_DOMAINS.some(function(d) { return url.includes(d); });
}

function extractFileId(url) {
  var match = url.match(/\/(app|share|file|v|video|watch)\/([a-zA-Z0-9]+)/);
  return match ? match[2] : null;
}

function findStreamUrl(data) {
  if (!data || typeof data !== 'object') return null;

  var streamFields = [
    'streamUrl', 'stream_url', 'videoUrl', 'video_url',
    'downloadUrl', 'download_url', 'fileUrl', 'file_url',
    'url', 'src', 'source', 'link', 'dlink', 'directLink',
    'direct_link', 'playUrl', 'play_url', 'mp4Url', 'mp4_url',
    'hlsUrl', 'hls_url', 'cdnUrl', 'cdn_url', 'mediaUrl', 'media_url',
  ];

  for (var i = 0; i < streamFields.length; i++) {
    var field = streamFields[i];
    if (data[field] && typeof data[field] === 'string') {
      if (isVideoUrl(data[field])) return data[field];
    }
  }

  // Search nested objects
  var keys = Object.keys(data);
  for (var j = 0; j < keys.length; j++) {
    var val = data[keys[j]];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      var found = findStreamUrl(val);
      if (found) return found;
    }
    if (Array.isArray(val)) {
      for (var k = 0; k < val.length; k++) {
        var found2 = findStreamUrl(val[k]);
        if (found2) return found2;
      }
    }
  }

  return null;
}

function isVideoUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (!url.startsWith('http')) return false;
  return (
    /\.(mp4|mkv|avi|mov|webm|m3u8|ts)(\?.*)?$/i.test(url) ||
    url.includes('/stream/') ||
    url.includes('/video/') ||
    url.includes('/download/') ||
    url.includes('cdn.') ||
    url.includes('media.')
  );
}

function findField(data, fields) {
  for (var i = 0; i < fields.length; i++) {
    if (data[fields[i]] && typeof data[fields[i]] === 'string') {
      return data[fields[i]];
    }
  }
  return null;
}

async function extractDiskwala(url) {
  try {
    var fileId = extractFileId(url);
    if (!fileId) throw new Error('Invalid DiskWala URL');

    console.log('Extracting DiskWala ID:', fileId);

    var endpoints = [
      'https://www.diskwala.com/api/file/' + fileId,
      'https://www.diskwala.com/api/v1/file/' + fileId,
      'https://www.diskwala.com/api/app/' + fileId,
      'https://www.diskwala.com/api/v1/app/' + fileId,
      'https://www.diskwala.com/api/share/' + fileId,
      'https://www.diskwala.com/api/video/' + fileId,
      'https://www.diskwala.com/api/stream/' + fileId,
      'https://www.diskwala.com/api/download/' + fileId,
    ];

    for (var i = 0; i < endpoints.length; i++) {
      try {
        console.log('Trying:', endpoints[i]);
        var res = await axios.get(endpoints[i], {
          headers: HEADERS,
          timeout: 10000,
        });

        var data = res.data;
        var streamUrl = findStreamUrl(data);

        if (streamUrl) {
          return {
            success: true,
            streamUrl: streamUrl,
            filename: findField(data, ['filename', 'file_name', 'name', 'title']) || ('diskwala_' + fileId + '.mp4'),
            filesize: data.filesize || data.file_size || data.size || 0,
            thumbnail: findField(data, ['thumbnail', 'thumb', 'poster', 'preview']) || null,
            title: findField(data, ['title', 'name', 'filename']) || ('DiskWala Video ' + fileId),
            source: 'DiskWala',
            fileId: fileId,
          };
        }
      } catch (e) {
        continue;
      }
    }

    // Fallback: scrape page HTML
    return await scrapePageForVideo(url, fileId);

  } catch (err) {
    console.error('DiskWala extraction error:', err.message);
    return { success: false, error: err.message };
  }
}

async function scrapePageForVideo(url, fileId) {
  try {
    var res = await axios.get(url, {
      headers: Object.assign({}, HEADERS, { 'Accept': 'text/html' }),
      timeout: 15000,
    });

    var html = res.data;

    var patterns = [
      /"streamUrl"\s*:\s*"([^"]+)"/,
      /"videoUrl"\s*:\s*"([^"]+)"/,
      /"fileUrl"\s*:\s*"([^"]+)"/,
      /"url"\s*:\s*"(https:\/\/[^"]+\.mp4[^"]*)"/,
      /<source[^>]+src="([^"]+\.mp4[^"]*)"/i,
      /<video[^>]+src="([^"]+)"/i,
      /"dlink"\s*:\s*"([^"]+)"/,
      /"download_url"\s*:\s*"([^"]+)"/,
      /"cdnUrl"\s*:\s*"([^"]+)"/,
      /"mediaUrl"\s*:\s*"([^"]+)"/,
    ];

    for (var i = 0; i < patterns.length; i++) {
      var match = html.match(patterns[i]);
      if (match && match[1]) {
        var streamUrl = match[1].replace(/\\/g, '');
        if (streamUrl.startsWith('http')) {
          return {
            success: true,
            streamUrl: streamUrl,
            filename: 'diskwala_' + fileId + '.mp4',
            filesize: 0,
            thumbnail: null,
            title: 'DiskWala Video',
            source: 'DiskWala',
            fileId: fileId,
          };
        }
      }
    }

    // Last resort — return embed URL to play in WebView
    return {
      success: true,
      streamUrl: 'https://www.diskwala.com/embed/' + fileId,
      filename: 'diskwala_' + fileId + '.mp4',
      filesize: 0,
      thumbnail: null,
      title: 'DiskWala Video',
      source: 'DiskWala',
      fileId: fileId,
      useWebView: true,
    };

  } catch (err) {
    return { success: false, error: 'Page scraping failed: ' + err.message };
  }
}

module.exports = { extractDiskwala: extractDiskwala, isDiskwalaUrl: isDiskwalaUrl };

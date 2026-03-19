const axios = require('axios');

const TERABOX_DOMAINS = [
  '1024terabox.com', 'terabox.com', 'freeterabox.com',
  'www.terabox.com', '4funbox.com', 'teraboxapp.com',
  'mirrobox.com', 'nephobox.com',
];

function isTeraboxUrl(url) {
  return TERABOX_DOMAINS.some(function(d) { return url.includes(d); });
}

function getShortCode(url) {
  var match = url.match(/\/s\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function getBrowserHeaders(referer) {
  return {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': referer || 'https://www.terabox.com/',
    'Origin': 'https://www.terabox.com',
    'Connection': 'keep-alive',
  };
}

async function getSessionData(shareUrl) {
  try {
    var res = await axios.get(shareUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeout: 20000,
      maxRedirects: 5,
    });

    var html = res.data;
    var cookies = '';
    var setCookie = res.headers['set-cookie'];
    if (setCookie) {
      if (Array.isArray(setCookie)) {
        cookies = setCookie.map(function(c) { return c.split(';')[0]; }).join('; ');
      } else {
        cookies = setCookie.split(';')[0];
      }
    }

    var jsToken = '';
    var jsTokenMatch = html.match(/window\.jsToken\s*=\s*["']([^"']+)["']/);
    if (!jsTokenMatch) jsTokenMatch = html.match(/jsToken['"]\s*:\s*['"]([^'"]+)['"]/);
    if (!jsTokenMatch) jsTokenMatch = html.match(/fn\(["']([a-zA-Z0-9]+)["']\)/);
    if (jsTokenMatch) jsToken = jsTokenMatch[1];

    var logid = '';
    var logidMatch = html.match(/dp-logid=([a-zA-Z0-9]+)/);
    if (logidMatch) logid = logidMatch[1];

    return { cookies: cookies, jsToken: jsToken, logid: logid, html: html };
  } catch (err) {
    console.error('Session fetch error:', err.message);
    return { cookies: '', jsToken: '', logid: '', html: '' };
  }
}

async function getFileList(shortCode, session) {
  var params = new URLSearchParams({
    app_id: '250528',
    web: '1',
    channel: 'dubox',
    clienttype: '0',
    jsToken: session.jsToken || '',
    dp_logid: session.logid || '',
    shorturl: shortCode,
    root: '1',
  });

  try {
    var res = await axios.get('https://www.terabox.com/api/shorturlinfo?' + params.toString(), {
      headers: Object.assign({}, getBrowserHeaders(), { 'Cookie': session.cookies }),
      timeout: 15000,
    });
    return res.data;
  } catch (err) {
    console.error('File list error:', err.message);
    return null;
  }
}

async function getDownloadLink(fsId, shortCode, session) {
  var params = new URLSearchParams({
    app_id: '250528',
    web: '1',
    channel: 'dubox',
    clienttype: '0',
    jsToken: session.jsToken || '',
    dp_logid: session.logid || '',
    sign: session.sign || '',
    timestamp: session.timestamp || '',
    fs_ids: JSON.stringify([fsId]),
    shorturl: shortCode,
  });

  try {
    var res = await axios.get('https://www.terabox.com/api/sharedownload?' + params.toString(), {
      headers: Object.assign({}, getBrowserHeaders(), { 'Cookie': session.cookies }),
      timeout: 15000,
    });
    return res.data;
  } catch (err) {
    console.error('Download link error:', err.message);
    return null;
  }
}

function extractFromHtml(html, shortCode) {
  var patterns = [
    /"dlink"\s*:\s*"(https?:\\\/\\\/[^"]+)"/,
    /"downloadUrl"\s*:\s*"(https?:[^"]+)"/,
    /"download_url"\s*:\s*"(https?:[^"]+)"/,
    /<source[^>]+src="(https?:[^"]+\.mp4[^"]*)"/i,
    /"streamUrl"\s*:\s*"(https?:[^"]+)"/,
    /src\s*:\s*["'](https?:[^"']+\.mp4[^"']*)['"]/i,
  ];

  for (var i = 0; i < patterns.length; i++) {
    var match = html.match(patterns[i]);
    if (match && match[1]) {
      var foundUrl = match[1].replace(/\\\//g, '/').replace(/\\/g, '');
      if (foundUrl.startsWith('http')) {
        return {
          success: true,
          streamUrl: foundUrl,
          filename: 'terabox_' + shortCode + '.mp4',
          filesize: 0,
          thumbnail: null,
          title: 'TeraBox Video',
          source: 'TeraBox',
          useWebView: false,
        };
      }
    }
  }
  return null;
}

async function extractTerabox(url) {
  console.log('Extracting TeraBox URL:', url);

  var shortCode = getShortCode(url);
  if (!shortCode) {
    return { success: false, error: 'Invalid TeraBox URL - no short code found' };
  }

  console.log('Short code:', shortCode);

  try {
    // Step 1: Get session + scrape HTML
    console.log('Step 1: Getting session...');
    var session = await getSessionData(url);

    if (session.html) {
      var htmlResult = extractFromHtml(session.html, shortCode);
      if (htmlResult) {
        console.log('Found URL in HTML');
        return htmlResult;
      }
    }

    // Step 2: Get file list
    console.log('Step 2: Getting file list...');
    var fileList = await getFileList(shortCode, session);

    if (fileList && fileList.errno === 0 && fileList.list && fileList.list.length > 0) {
      var file = fileList.list[0];
      console.log('File found:', file.server_filename);

      session.sign = fileList.sign;
      session.timestamp = fileList.timestamp;

      // Step 3: Get download link
      console.log('Step 3: Getting download link...');
      var dlData = await getDownloadLink(file.fs_id, shortCode, session);

      if (dlData && dlData.errno === 0) {
        var dlink = dlData.dlink || (dlData.list && dlData.list[0] && dlData.list[0].dlink);
        if (dlink) {
          return {
            success: true,
            streamUrl: dlink,
            filename: file.server_filename || ('terabox_' + shortCode + '.mp4'),
            filesize: file.size || 0,
            thumbnail: (file.thumbs && file.thumbs.url3) ? file.thumbs.url3 : null,
            title: file.server_filename || 'TeraBox Video',
            source: 'TeraBox',
          };
        }
      }
    }

    // Step 4: Try alternate domain
    if (!url.includes('1024terabox.com')) {
      var altUrl = 'https://1024terabox.com/s/' + shortCode;
      console.log('Trying alternate domain:', altUrl);
      var altSession = await getSessionData(altUrl);
      if (altSession.html) {
        var altResult = extractFromHtml(altSession.html, shortCode);
        if (altResult) return altResult;
      }
    }

    // Step 5: Fallback — embed WebView
    console.log('Falling back to embed URL');
    return {
      success: true,
      streamUrl: 'https://www.terabox.com/sharing/embed?surl=' + shortCode,
      filename: 'TeraBox Video',
      filesize: 0,
      thumbnail: null,
      title: 'TeraBox Video',
      source: 'TeraBox',
      useWebView: true,
    };

  } catch (err) {
    console.error('TeraBox extraction failed:', err.message);
    return {
      success: true,
      streamUrl: 'https://www.terabox.com/sharing/embed?surl=' + shortCode,
      filename: 'TeraBox Video',
      filesize: 0,
      thumbnail: null,
      title: 'TeraBox Video',
      source: 'TeraBox',
      useWebView: true,
    };
  }
}

module.exports = { extractTerabox: extractTerabox, isTeraboxUrl: isTeraboxUrl };

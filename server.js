// server.js - RTMP to Radio.co Audio Bridge
const express = require('express');
const NodeMediaServer = require('node-media-server');
const { spawn } = require('child_process');
const app = express();

// Configuration
const CONFIG = {
  rtmpPort: 1935,
  httpPort: process.env.PORT || 3000,
  streamKey: process.env.STREAM_KEY || 'mystream', // Change this to a secret key
  radioco: {
    host: 's3ec20c9a3.dj.radio.co',
    port: 80,
    password: 'czNlYzIwYzlhMy0yODdhMDdlYWQ5ZjM=',
    mount: '/stream',
  }
};

let ffmpegProcess = null;
let isStreaming = false;

// RTMP Server Configuration
const nmsConfig = {
  rtmp: {
    port: CONFIG.rtmpPort,
    chunk_size: 60000,
    gop_cache: true,
    ping: 30,
    ping_timeout: 60
  },
  http: {
    port: 8000,
    allow_origin: '*'
  }
};

const nms = new NodeMediaServer(nmsConfig);

// RTMP Events
nms.on('prePublish', (id, StreamPath, args) => {
  console.log('[RTMP] Stream connected:', StreamPath);
  
  // Simple stream key validation
  if (StreamPath === `/live/${CONFIG.streamKey}`) {
    console.log('[RTMP] Valid stream key, accepting connection');
    // Start streaming to radio.co after a short delay
    setTimeout(() => startRadioStream(), 2000);
  } else {
    console.log('[RTMP] Invalid stream key, rejecting connection');
    let session = nms.getSession(id);
    session.reject();
  }
});

nms.on('donePublish', (id, StreamPath, args) => {
  console.log('[RTMP] Stream ended:', StreamPath);
  stopRadioStream();
});

// Middleware
app.use(express.json());

// Health check endpoint
app.get('/', (req, res) => {
  res.json({
    status: 'running',
    streaming: isStreaming,
    rtmpUrl: `rtmp://YOUR_RAILWAY_URL:${CONFIG.rtmpPort}/live/stream`,
    message: 'RTMP to Radio.co Bridge'
  });
});

// Webhook endpoint for Restream
app.post('/webhook/stream-start', (req, res) => {
  console.log('Stream start webhook received:', req.body);
  startRadioStream();
  res.json({ success: true, message: 'Radio stream started' });
});

app.post('/webhook/stream-stop', (req, res) => {
  console.log('Stream stop webhook received:', req.body);
  stopRadioStream();
  res.json({ success: true, message: 'Radio stream stopped' });
});

// Manual controls (for testing)
app.post('/start', (req, res) => {
  startRadioStream();
  res.json({ success: true, message: 'Manually started radio stream' });
});

app.post('/stop', (req, res) => {
  stopRadioStream();
  res.json({ success: true, message: 'Manually stopped radio stream' });
});

// Start streaming to radio.co
function startRadioStream() {
  if (isStreaming) {
    console.log('Already streaming to radio.co');
    return;
  }

  console.log('Starting FFmpeg process to stream to radio.co...');
  
  // FFmpeg command to:
  // 1. Accept RTMP input
  // 2. Extract audio
  // 3. Encode to MP3
  // 4. Send to radio.co via Icecast
  const ffmpegArgs = [
    '-i', `rtmp://localhost:${CONFIG.rtmpPort}/live/${CONFIG.streamKey}`,
    '-vn', // No video
    '-acodec', 'libmp3lame',
    '-ar', '44100',
    '-ab', '128k',
    '-f', 'mp3',
    '-content_type', 'audio/mpeg',
    `icecast://source:${CONFIG.radioco.password}@${CONFIG.radioco.host}:${CONFIG.radioco.port}${CONFIG.radioco.mount}`
  ];

  ffmpegProcess = spawn('ffmpeg', ffmpegArgs);
  
  ffmpegProcess.stdout.on('data', (data) => {
    console.log(`FFmpeg stdout: ${data}`);
  });
  
  ffmpegProcess.stderr.on('data', (data) => {
    console.log(`FFmpeg: ${data}`);
  });
  
  ffmpegProcess.on('close', (code) => {
    console.log(`FFmpeg process exited with code ${code}`);
    isStreaming = false;
    ffmpegProcess = null;
  });

  isStreaming = true;
  console.log('Now streaming to radio.co!');
}

// Stop streaming to radio.co
function stopRadioStream() {
  if (!isStreaming || !ffmpegProcess) {
    console.log('Not currently streaming');
    return;
  }

  console.log('Stopping radio.co stream...');
  ffmpegProcess.kill('SIGTERM');
  
  setTimeout(() => {
    if (ffmpegProcess) {
      console.log('Force killing FFmpeg process...');
      ffmpegProcess.kill('SIGKILL');
    }
  }, 5000);

  isStreaming = false;
}

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  stopRadioStream();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  stopRadioStream();
  process.exit(0);
});

// Start HTTP server
app.listen(CONFIG.httpPort, () => {
  console.log(`HTTP server running on port ${CONFIG.httpPort}`);
  console.log(`\n📺 RTMP Server Configuration:`);
  console.log(`Stream URL: rtmp://YOUR_RAILWAY_URL/live`);
  console.log(`Stream Key: ${CONFIG.streamKey}`);
  console.log(`\n🎵 Radio.co: Will auto-stream when RTMP connection is detected`);
  console.log(`\n⚠️  Set STREAM_KEY environment variable for security!`);
});

// Start RTMP Server
nms.run();
console.log(`RTMP server started on port ${CONFIG.rtmpPort}`);

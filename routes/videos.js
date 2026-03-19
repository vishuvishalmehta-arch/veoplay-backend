const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const Video = require('../models/Video');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const router = express.Router();

// Configure storage
const uploadDir = path.join(__dirname, '../uploads/videos');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // 2GB max
  fileFilter: (req, file, cb) => {
    const allowed = /mp4|mkv|avi|mov|wmv|flv|webm/;
    const ext = allowed.test(path.extname(file.originalname).toLowerCase());
    const mime = file.mimetype.startsWith('video/');
    if (ext && mime) cb(null, true);
    else cb(new Error('Only video files allowed'));
  },
});

// Upload video
router.post('/upload', auth, upload.single('video'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No video file' });
    
    const { title, description, isPublic, tags } = req.body;
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const fileUrl = `${baseUrl}/uploads/videos/${req.file.filename}`;
    
    const video = await Video.create({
      title: title || req.file.originalname,
      description: description || '',
      owner: req.user._id,
      ownerName: req.user.name,
      filename: req.file.filename,
      originalName: req.file.originalname,
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      format: path.extname(req.file.originalname).replace('.', '').toLowerCase(),
      fileUrl,
      storageType: 'local',
      isPublic: isPublic === 'true',
      tags: tags ? tags.split(',').map(t => t.trim()) : [],
    });
    
    // Set share link
    video.shareLink = `${baseUrl}/play/${video.shareId}`;
    await video.save();
    
    // Update user storage
    await User.findByIdAndUpdate(req.user._id, {
      $inc: { storageUsed: req.file.size }
    });
    
    res.status(201).json({ success: true, video });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get my videos
router.get('/my', auth, async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const videos = await Video.find({ owner: req.user._id, isActive: true })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));
    const total = await Video.countDocuments({ owner: req.user._id, isActive: true });
    res.json({ success: true, videos, total, page: Number(page) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get single video
router.get('/:id', async (req, res) => {
  try {
    const video = await Video.findById(req.params.id).populate('owner', 'name avatar');
    if (!video || !video.isActive) return res.status(404).json({ success: false, message: 'Video not found' });
    
    // Increment views
    await Video.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } });
    
    res.json({ success: true, video });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get video by shareId
router.get('/share/:shareId', async (req, res) => {
  try {
    const video = await Video.findOne({ shareId: req.params.shareId, isActive: true })
      .populate('owner', 'name avatar');
    if (!video) return res.status(404).json({ success: false, message: 'Video not found' });
    
    await Video.findByIdAndUpdate(video._id, { $inc: { views: 1 } });
    res.json({ success: true, video });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Update video
router.patch('/:id', auth, async (req, res) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, owner: req.user._id });
    if (!video) return res.status(404).json({ success: false, message: 'Not found' });
    
    const { title, description, isPublic, tags } = req.body;
    if (title) video.title = title;
    if (description !== undefined) video.description = description;
    if (isPublic !== undefined) video.isPublic = isPublic;
    if (tags) video.tags = tags.split(',').map(t => t.trim());
    await video.save();
    
    res.json({ success: true, video });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Delete video
router.delete('/:id', auth, async (req, res) => {
  try {
    const video = await Video.findOne({ _id: req.params.id, owner: req.user._id });
    if (!video) return res.status(404).json({ success: false, message: 'Not found' });
    
    // Delete file
    const filePath = path.join(uploadDir, video.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    
    await User.findByIdAndUpdate(req.user._id, { $inc: { storageUsed: -video.fileSize } });
    await Video.findByIdAndUpdate(req.params.id, { isActive: false });
    
    res.json({ success: true, message: 'Video deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Stream video (range requests for mobile)
router.get('/stream/:filename', (req, res) => {
  const filePath = path.join(uploadDir, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'File not found' });
  
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = end - start + 1;
    
    const file = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
    });
    file.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

module.exports = router;

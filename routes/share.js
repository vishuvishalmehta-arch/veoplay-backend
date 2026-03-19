const express = require('express');
const Video = require('../models/Video');
const router = express.Router();

// Get share link for a video
router.get('/:shareId', async (req, res) => {
  try {
    const video = await Video.findOne({ shareId: req.params.shareId, isActive: true })
      .populate('owner', 'name');
    if (!video) return res.status(404).json({ success: false, message: 'Video not found or link expired' });
    
    await Video.findByIdAndUpdate(video._id, { $inc: { views: 1 } });
    
    res.json({
      success: true,
      video: {
        _id: video._id,
        title: video.title,
        fileUrl: video.fileUrl,
        fileSize: video.fileSize,
        format: video.format,
        ownerName: video.ownerName,
        views: video.views,
        shareLink: video.shareLink,
        duration: video.duration,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;

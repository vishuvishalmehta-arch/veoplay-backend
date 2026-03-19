const express = require('express');
const User = require('../models/User');
const Video = require('../models/Video');
const { adminAuth, masterAdminAuth } = require('../middleware/auth');
const router = express.Router();

// Get all users (admin)
router.get('/users', adminAuth, async (req, res) => {
  try {
    const { page = 1, limit = 20, search } = req.query;
    const query = {};
    if (search) query.$or = [
      { name: { $regex: search, $options: 'i' } },
      { email: { $regex: search, $options: 'i' } },
    ];
    
    const users = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));
    const total = await User.countDocuments(query);
    
    res.json({ success: true, users, total });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Suspend/activate user
router.patch('/users/:id/toggle', masterAdminAuth, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    
    user.isActive = !user.isActive;
    await user.save();
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Change user role
router.patch('/users/:id/role', masterAdminAuth, async (req, res) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role' });
    }
    const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true, select: '-password' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Update user storage limit
router.patch('/users/:id/storage', adminAuth, async (req, res) => {
  try {
    const { storageLimit } = req.body;
    const user = await User.findByIdAndUpdate(req.params.id, 
      { storageLimit: storageLimit * 1024 * 1024 * 1024 }, // GB to bytes
      { new: true, select: '-password' }
    );
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get all videos (admin)
router.get('/videos', adminAuth, async (req, res) => {
  try {
    const { page = 1, limit = 20, userId } = req.query;
    const query = { isActive: true };
    if (userId) query.owner = userId;
    
    const videos = await Video.find(query)
      .populate('owner', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));
    const total = await Video.countDocuments(query);
    
    res.json({ success: true, videos, total });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Delete any video (admin)
router.delete('/videos/:id', adminAuth, async (req, res) => {
  try {
    await Video.findByIdAndUpdate(req.params.id, { isActive: false });
    res.json({ success: true, message: 'Video removed' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Dashboard stats
router.get('/stats', adminAuth, async (req, res) => {
  try {
    const [totalUsers, totalVideos, activeUsers, storageData] = await Promise.all([
      User.countDocuments(),
      Video.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: true }),
      User.aggregate([{ $group: { _id: null, total: { $sum: '$storageUsed' } } }]),
    ]);
    
    const recentUsers = await User.find().sort({ createdAt: -1 }).limit(5).select('-password');
    const recentVideos = await Video.find({ isActive: true }).sort({ createdAt: -1 }).limit(5);
    
    res.json({
      success: true,
      stats: {
        totalUsers,
        totalVideos,
        activeUsers,
        totalStorage: storageData[0]?.total || 0,
        recentUsers,
        recentVideos,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;

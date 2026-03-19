// middleware/auth.js
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) throw new Error('No token');
    
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (!user || !user.isActive) throw new Error('User not found');
    
    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({ success: false, message: 'Unauthorized' });
  }
};

const adminAuth = async (req, res, next) => {
  await auth(req, res, () => {
    if (!['admin', 'master_admin'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Admin access required' });
    }
    next();
  });
};

const masterAdminAuth = async (req, res, next) => {
  await auth(req, res, () => {
    if (req.user.role !== 'master_admin') {
      return res.status(403).json({ success: false, message: 'Master admin access required' });
    }
    next();
  });
};

module.exports = { auth, adminAuth, masterAdminAuth };

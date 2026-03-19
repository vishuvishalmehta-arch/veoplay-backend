const mongoose = require('mongoose');

const VideoSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    default: '',
  },
  filename: {
    type: String,
    required: true,
  },
  originalName: {
    type: String,
    default: '',
  },
  fileSize: {
    type: Number,
    default: 0,
  },
  mimeType: {
    type: String,
    default: 'video/mp4',
  },
  storageType: {
    type: String,
    enum: ['local', 's3', 'external'],
    default: 'local',
  },
  fileUrl: {
    type: String,
    default: '',
  },
  originalUrl: {
    type: String,
    default: null,
  },
  thumbnailUrl: {
    type: String,
    default: null,
  },
  shareId: {
    type: String,
    unique: true,
    sparse: true,
  },
  shareLink: {
    type: String,
    default: '',
  },
  isPublic: {
    type: Boolean,
    default: true,
  },
  views: {
    type: Number,
    default: 0,
  },
  downloads: {
    type: Number,
    default: 0,
  },
  duration: {
    type: Number,
    default: 0,
  },
  source: {
    type: String,
    default: null,
  },
  linkType: {
    type: String,
    default: 'direct',
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  ownerName: {
    type: String,
    default: 'VeoPlay',
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  tags: [{
    type: String,
  }],
}, {
  timestamps: true,
});

// Auto generate shareId before saving
VideoSchema.pre('save', function(next) {
  if (!this.shareId) {
    this.shareId = require('crypto').randomBytes(6).toString('hex');
  }
  next();
});

module.exports = mongoose.model('Video', VideoSchema);

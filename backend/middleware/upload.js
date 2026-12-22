/**
 * Image upload (multer). The file is saved on disk in backend/uploads/<folder>/ and
 * only its URL ("/uploads/players/abc.png") is stored in MongoDB.
 *
 *   router.patch('/:id/image', protect, uploadImage('players'), ctrl.uploadImage);
 *   // in the controller: req.file.url
 *
 * Rules: one file in the field "image", JPG / PNG / WebP only, at most 2 MB.
 * SVG is refused on purpose: an SVG can contain JavaScript.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const MAX_BYTES = 2 * 1024 * 1024;

function uploadImage(folder) {
  const dir = path.join(UPLOAD_ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });

  const upload = multer({
    storage: multer.diskStorage({
      destination: dir,
      // random file name: never trust the name sent by the browser
      filename: (req, file, cb) => cb(null, `${req.params.id}-${crypto.randomBytes(6).toString('hex')}${TYPES[file.mimetype]}`),
    }),
    limits: { fileSize: MAX_BYTES, files: 1 },
    fileFilter: (req, file, cb) => {
      if (TYPES[file.mimetype]) cb(null, true);
      else cb(new ApiError(400, 'Only JPG, PNG or WebP images are allowed'));
    },
  }).single('image');

  return (req, res, next) => {
    upload(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(400, 'Image is too large - maximum 2 MB'));
        if (err instanceof multer.MulterError) return next(new ApiError(400, `Upload failed: ${err.message}`));
        return next(err);
      }
      if (!req.file) return next(new ApiError(400, 'Please choose an image file (field name "image")'));
      req.file.url = `/uploads/${folder}/${req.file.filename}`;
      next();
    });
  };
}

/** Deletes a previously uploaded file. Default images (/assets/...) are never touched. */
function removeUpload(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const file = path.join(UPLOAD_ROOT, url.replace(/^\/uploads\//, ''));
  if (!file.startsWith(UPLOAD_ROOT)) return; // safety: stay inside the uploads folder
  fs.promises.unlink(file).catch(() => {});
}

module.exports = { uploadImage, removeUpload };

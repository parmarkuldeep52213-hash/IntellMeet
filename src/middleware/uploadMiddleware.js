import multer from 'multer';
import HttpError from '../utils/httpError.js';

// Memory storage keeps file buffers in RAM instead of persisting to disk
const storage = multer.memoryStorage();

/**
 * Filter to validate image MIME types strictly.
 */
const fileFilter = (req, file, cb) => {
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];

  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new HttpError(
        'Invalid file type. Only JPG, PNG, and WEBP image formats are allowed.',
        400
      ),
      false
    );
  }
};

export const uploadAvatar = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB maximum file size
  },
});

/**
 * Filter to validate plain text (.txt) files only for meeting transcripts.
 */
const transcriptFilter = (_req, file, cb) => {
  const isTxtExt = file.originalname?.toLowerCase().endsWith('.txt');
  const isTxtMime =
    file.mimetype === 'text/plain' ||
    file.mimetype === 'application/octet-stream' ||
    file.mimetype.startsWith('text/');

  if (isTxtExt && isTxtMime) {
    cb(null, true);
  } else {
    cb(
      new HttpError(
        'Invalid file type. Only plain text (.txt) files are allowed for transcript upload.',
        400
      ),
      false
    );
  }
};

export const uploadTranscript = multer({
  storage,
  fileFilter: transcriptFilter,
  limits: {
    fileSize: 1 * 1024 * 1024, // 1 MB maximum file size
  },
});

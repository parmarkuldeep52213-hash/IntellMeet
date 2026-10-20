import { Router } from 'express';
import {
  getMe,
  updateMe,
  updateAvatar,
} from '../controllers/userController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadAvatar } from '../middleware/uploadMiddleware.js';

const router = Router();

// Protect all user profile endpoints
router.use(protect);

router.route('/me').get(getMe).patch(updateMe);
router.patch('/me/avatar', uploadAvatar.single('avatar'), updateAvatar);

export default router;

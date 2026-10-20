import { Router } from 'express';
import {
  getMyTasks,
  updateTask,
  deleteTask,
} from '../controllers/taskController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

// Protect all task endpoints
router.use(protect);

// Register '/mine' explicitly before '/:id' to avoid route parameter collision
router.get('/mine', getMyTasks);

router.route('/:id').patch(updateTask).delete(deleteTask);

export default router;

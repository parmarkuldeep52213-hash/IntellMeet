import { Router } from 'express';
import {
  createMeeting,
  getMyMeetings,
  getMeetingById,
  joinMeeting,
  updateMeeting,
  deleteMeeting,
  getMeetingMessages,
  updateTranscript,
  uploadTranscriptFile,
  getTranscript,
  generateMeetingSummary,
  getMeetingSummary,
  getMeetingOverview,
} from '../controllers/meetingController.js';
import { createTask, getMeetingTasks } from '../controllers/taskController.js';
import { protect } from '../middleware/authMiddleware.js';
import { requireMember } from '../middleware/meetingGuards.js';
import { uploadTranscript } from '../middleware/uploadMiddleware.js';
import { aiSummaryLimiter } from '../middleware/rateLimiters.js';

const router = Router();

// Protect all meeting endpoints
router.use(protect);

router.route('/').post(createMeeting).get(getMyMeetings);
router.post('/join', joinMeeting);

// Transcript routes (Host only)
router.route('/:id/transcript').put(updateTranscript).get(getTranscript);
router
  .route('/:id/transcript/upload')
  .post(uploadTranscript.single('file'), uploadTranscriptFile);

// AI Summary routes
router
  .route('/:id/summary')
  .post(aiSummaryLimiter, generateMeetingSummary)
  .get(getMeetingSummary);

// Meeting Overview (Post-meeting analytics and counts)
router.get('/:id/overview', requireMember, getMeetingOverview);

// Messages and tasks sub-resources
router.get('/:id/messages', getMeetingMessages);
router.route('/:id/tasks').post(createTask).get(getMeetingTasks);

router
  .route('/:id')
  .get(getMeetingById)
  .patch(updateMeeting)
  .delete(deleteMeeting);

export default router;

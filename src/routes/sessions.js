import express from 'express';
import { requireAuthApi } from '../middleware/auth.js';
import {
  cancelSession,
  createSession,
  listSessions,
  rescheduleSession,
} from '../../services/sessions.js';

const router = express.Router();

router.get('/api/groups/:groupId/sessions', requireAuthApi, async (req, res, next) => {
  try {
    const sessions = await listSessions(req.params.groupId);
    return res.json({ sessions });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/groups/:groupId/sessions', requireAuthApi, async (req, res, next) => {
  try {
    const { title, startsAt, endsAt } = req.body ?? {};
    const session = await createSession(req.user.id, req.params.groupId, title, startsAt, endsAt);
    return res.status(201).json({ session });
  } catch (err) {
    return next(err);
  }
});

router.patch('/api/sessions/:id', requireAuthApi, async (req, res, next) => {
  try {
    const session = await rescheduleSession(req.user.id, req.params.id, req.body ?? {});
    return res.json({ session });
  } catch (err) {
    return next(err);
  }
});

router.delete('/api/sessions/:id', requireAuthApi, async (req, res, next) => {
  try {
    await cancelSession(req.user.id, req.params.id);
    return res.status(204).send();
  } catch (err) {
    return next(err);
  }
});

export default router;
